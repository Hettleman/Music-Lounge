// The real quota + circuit-breaker enforcement is a single atomic SQL statement
// in supabase/migrations/0005_tone_lookup.sql (INSERT ... ON CONFLICT DO UPDATE
// ... WHERE used < cap), which cannot be unit-tested without a live Postgres.
//
// What we CAN pin down here is the algorithm that statement implements, so a
// future edit to the SQL can be checked against these invariants:
//   - concurrent requests serialize on the row lock and never overshoot a cap;
//   - a tripped global breaker rolls back the user increment (no silent loss);
//   - a zero/garbage cap denies everything.
//
// consumeQuota below is a faithful JS model of consume_tone_quota: the row lock
// is modeled by the single-threaded event loop (Postgres serializes writers to
// one row exactly as one JS call runs to completion before the next), and the
// WHERE-guarded increment is the `used < cap` check.
import { describe, it, expect, beforeEach } from 'vitest';

function makeStore() {
  return { user: new Map(), global: 0 };
}

// Mirrors consume_tone_quota(p_user, p_user_cap, p_global_cap): check the user
// counter first, then the global breaker; if the breaker trips, undo the user
// increment (the SQL does this via the inner block's EXCEPTION rollback).
function consumeQuota(store, userId, userCap, globalCap) {
  const uCap = Math.min(Number.isFinite(userCap) ? userCap : 0, 100);
  const gCap = Math.min(Number.isFinite(globalCap) ? globalCap : 0, 5000);
  if (uCap <= 0 || gCap <= 0) return { allowed: false, reason: 'user_quota', remaining: 0 };

  const used = store.user.get(userId) ?? 0;
  if (used >= uCap) return { allowed: false, reason: 'user_quota', remaining: 0 };
  store.user.set(userId, used + 1);          // conditional user increment

  if (store.global >= gCap) {
    store.user.set(userId, used);            // rollback (EXCEPTION clause)
    return { allowed: false, reason: 'breaker', remaining: null };
  }
  store.global += 1;                          // conditional global increment
  return { allowed: true, remaining: Math.max(uCap - (used + 1), 0) };
}

describe('per-user daily cap [Req 4]', () => {
  let store;
  beforeEach(() => { store = makeStore(); });

  it('allows exactly cap lookups then denies', () => {
    const results = [];
    for (let i = 0; i < 18; i++) results.push(consumeQuota(store, 'u1', 15, 1000));
    expect(results.filter((r) => r.allowed)).toHaveLength(15);
    expect(results.slice(15).every((r) => !r.allowed && r.reason === 'user_quota')).toBe(true);
  });

  it('reports a correct decreasing remaining count', () => {
    expect(consumeQuota(store, 'u1', 15, 1000).remaining).toBe(14);
    expect(consumeQuota(store, 'u1', 15, 1000).remaining).toBe(13);
  });

  it('200 concurrent requests never exceed the cap (the row-lock invariant)', () => {
    // 200 requests fired "at once": in the model they run to completion one at
    // a time, exactly as Postgres serializes writers on the conflicting row.
    const results = Array.from({ length: 200 }, () => consumeQuota(store, 'u1', 15, 5000));
    expect(results.filter((r) => r.allowed)).toHaveLength(15);
    expect(store.user.get('u1')).toBe(15);
  });

  it('separate users have independent counters', () => {
    for (let i = 0; i < 15; i++) consumeQuota(store, 'u1', 15, 5000);
    expect(consumeQuota(store, 'u1', 15, 5000).allowed).toBe(false);
    expect(consumeQuota(store, 'u2', 15, 5000).allowed).toBe(true);
  });
});

describe('global circuit breaker [Req 5]', () => {
  let store;
  beforeEach(() => { store = makeStore(); });

  it('denies once the site-wide ceiling is hit, regardless of user quota', () => {
    // 5 distinct users, global cap 3: only 3 lookups site-wide should succeed.
    const results = [];
    for (let u = 0; u < 5; u++) results.push(consumeQuota(store, `u${u}`, 15, 3));
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => r.reason === 'breaker')).toHaveLength(2);
  });

  it('rolls back the user increment when the breaker trips (no silent loss)', () => {
    store.global = 3;                          // breaker already at its ceiling
    const before = store.user.get('u1') ?? 0;
    const r = consumeQuota(store, 'u1', 15, 3);
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('breaker');
    expect(store.user.get('u1') ?? 0).toBe(before);  // user quota untouched
  });
});

describe('fail-closed caps [Req 19]', () => {
  let store;
  beforeEach(() => { store = makeStore(); });

  it('a zero or NaN cap denies everything', () => {
    expect(consumeQuota(store, 'u1', 0, 1000).allowed).toBe(false);
    expect(consumeQuota(store, 'u1', NaN, 1000).allowed).toBe(false);
    expect(consumeQuota(store, 'u1', 15, 0).allowed).toBe(false);
  });

  it('caps are clamped to hard ceilings (defense against a bad caller)', () => {
    // Ask for 10000 user lookups; the ceiling is 100.
    const results = Array.from({ length: 150 }, () => consumeQuota(store, 'u1', 10000, 5000));
    expect(results.filter((r) => r.allowed)).toHaveLength(100);
  });
});
