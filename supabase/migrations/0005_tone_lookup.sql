-- =============================================================================
-- Guitar Lounge - AI Tone Lookup: shared cache + spend quotas
--
-- The tone lookup feature calls a paid API (Anthropic) from a Cloudflare Pages
-- Function. The database's job here is cost control and cache integrity:
--
--   1. tone_presets       - shared cache of past lookups. Readable and writable
--                           ONLY by the server (the Pages Function reads it with
--                           the service-role key, so the browser never touches
--                           this table directly). If a browser could write a row,
--                           one user could poison the result every other user
--                           sees for a famous song. [Req 16]
--                           Note: Req 16 described this cache as "world-readable".
--                           We tightened it to server-only reads because the
--                           browser never reads it directly - world-readable
--                           would only have let anyone with the public anon key
--                           enumerate every song title users typed, for no
--                           functional gain. See SECURITY.md for the rationale.
--   2. tone_quota         - per-user daily counter of UNCACHED lookups. [Req 4]
--   3. tone_quota_global  - site-wide daily counter, the circuit breaker that
--                           bounds the worst-case daily API bill no matter how
--                           many accounts an attacker creates. [Req 5]
--
-- How the server-only access path is enforced (three independent layers):
--   * RLS is enabled AND forced with NO policies on any of the three tables,
--     so select/insert/update/delete are default-denied for anon and
--     authenticated even if grants drift.
--   * Table privileges are revoked from anon/authenticated (belt and braces,
--     same as 0001), so the browser roles have no table access at all.
--   * The cache is READ by the Pages Function using the service-role key
--     (BYPASSRLS), and WRITTEN only through the functions below, whose EXECUTE
--     is revoked from public/anon/authenticated and granted only to
--     service_role. The Pages Function holds the service-role key as a
--     Cloudflare secret; the browser only ever has the anon key, which can
--     neither read these tables nor execute anything here.
--
-- Why the functions are SECURITY INVOKER, not DEFINER: these tables have
-- FORCE row level security, which subjects even the table owner (postgres,
-- who would be the effective role of a DEFINER function) to RLS - and with no
-- write policies, a DEFINER function would be denied. service_role carries
-- BYPASSRLS, so calling the functions AS service_role (which is exactly what
-- the Pages Function does via PostgREST) works, while every other role is
-- stopped twice: no EXECUTE on the function, and no policy on the table.
--
-- Run this in the Supabase Dashboard -> SQL Editor (same as 0001..0004).
-- Safe to re-run.
-- =============================================================================

-- ============================== tone_presets =================================
-- One row per normalized "artist|song" key. A cache hit costs zero API calls,
-- which matters because real traffic clusters hard on famous songs. Unknown
-- songs are cached too (unknown = true, board null) so repeated junk lookups
-- of the same string also cost nothing. [Req 3]
create table if not exists public.tone_presets (
  -- Normalized lookup key, built server-side in functions/api/tone.js
  -- (trim, collapse whitespace, casefold, strip punctuation, joined with '|').
  cache_key   text primary key check (char_length(cache_key) between 3 and 250),
  -- Display forms as the first asker typed them (server-validated to 100 chars
  -- before they get here; the CHECKs are the DB's own backstop). [Req 8]
  artist      text not null check (char_length(artist) between 1 and 100),
  song        text not null check (char_length(song) between 1 and 100),
  -- The model's explicit "I don't know this song" flag. A cached shrug is
  -- better than a confident fabrication. [Req 15]
  unknown     boolean not null default false,
  -- The validated, clamped pedal chain. Small by construction (max 8 pedals,
  -- 3 knobs each); the size CHECK blocks payload abuse if the server-side
  -- validation ever regresses. [Req 12]
  board       jsonb check (board is null or pg_column_size(board) <= 4096),
  note        text check (note is null or char_length(note) <= 300),
  -- Which model produced the row - lets us invalidate stale entries when the
  -- model constant in tone.js changes.
  model       text not null check (char_length(model) between 1 and 100),
  created_at  timestamptz not null default now()
);

alter table public.tone_presets enable row level security;
alter table public.tone_presets force row level security;

-- No policies at all: with forced RLS this is default-deny for anon and
-- authenticated on every operation. The browser never reads or writes this
-- table - the Pages Function reads it with the service-role key (BYPASSRLS)
-- and writes it only through record_tone_preset below. [Req 16]
--
-- (Req 16 suggested making this cache "world-readable" since the data is
-- non-personal. We deliberately did NOT, because the browser reads the cache
-- via the server, not directly: a public SELECT grant would only have let
-- anyone with the anon key enumerate every song title users ever typed - a
-- small leak for zero functional gain. Server-only reads close that surface
-- and keep all three tables under one simple rule: nothing browser-facing
-- touches them. See SECURITY.md.)
drop policy if exists "tone presets: anyone can read" on public.tone_presets;

-- Privilege layer under the RLS layer: even a future policy mistake can't
-- grant browser access while these revokes stand.
revoke all on public.tone_presets from anon, authenticated;

-- ============================ quota counters =================================
-- Nobody browses these via PostgREST - not even reads. All access goes through
-- the two functions below, executed by service_role only. Zero policies on a
-- forced-RLS table means default-deny for everything except BYPASSRLS roles.
create table if not exists public.tone_quota (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null,
  used     integer not null default 0 check (used >= 0),
  primary key (user_id, day)
);

alter table public.tone_quota enable row level security;
alter table public.tone_quota force row level security;
revoke all on public.tone_quota from anon, authenticated;

create table if not exists public.tone_quota_global (
  day   date primary key,
  used  integer not null default 0 check (used >= 0)
);

alter table public.tone_quota_global enable row level security;
alter table public.tone_quota_global force row level security;
revoke all on public.tone_quota_global from anon, authenticated;

-- ========================== consume_tone_quota ===============================
-- Atomically spend one uncached lookup for a user, checking BOTH the per-user
-- cap and the site-wide circuit breaker. The caps arrive as arguments so the
-- owner can tune them by editing constants in tone.js and redeploying - no
-- migration needed. [Req 5]
--
-- Concurrency: each counter bump is a single INSERT ... ON CONFLICT DO UPDATE
-- with the cap check inside the UPDATE's WHERE clause. Postgres takes a row
-- lock on the conflicting row, so 200 simultaneous requests serialize on it
-- and the cap can never be overshot. There is no read-then-write window for
-- a race to exploit. [Req 4]
--
-- Ordering: the user counter is checked first, so an account that already
-- burned its quota can't even cause lock contention on the shared global row.
-- If the user increment succeeds but the breaker is tripped, we RAISE inside
-- the inner block; its EXCEPTION clause rolls back both increments, so a
-- breaker denial never silently eats someone's personal quota.
create or replace function public.consume_tone_quota(
  p_user uuid,
  p_user_cap integer,
  p_global_cap integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  -- Quota days are UTC on purpose: one unambiguous rollover for everyone,
  -- and it matches the "per UTC day" contract in tone.js. [Req 4]
  v_day date := (now() at time zone 'utc')::date;
  v_user_used integer;
  v_global_used integer;
  -- Hard ceilings, a backstop against a compromised or buggy caller passing
  -- absurd caps. Tune here only if the legitimate caps in tone.js ever need
  -- to exceed them.
  user_cap_ceiling   integer := 100;
  global_cap_ceiling integer := 5000;
begin
  p_user_cap   := least(coalesce(p_user_cap, 0), user_cap_ceiling);
  p_global_cap := least(coalesce(p_global_cap, 0), global_cap_ceiling);

  -- A cap of zero (or garbage) means "deny everything" - checked up front
  -- because the INSERT branch below would otherwise let the first request of
  -- the day slip through before the WHERE-guarded UPDATE path kicks in.
  if p_user_cap <= 0 or p_global_cap <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'user_quota', 'remaining', 0);
  end if;

  begin
    -- Per-user counter. If the WHERE guard fails, no row comes back and
    -- FOUND is false: the user is out of lookups for today.
    insert into public.tone_quota as q (user_id, day, used)
      values (p_user, v_day, 1)
      on conflict (user_id, day) do update
        set used = q.used + 1
        where q.used < p_user_cap
      returning used into v_user_used;
    if not found then
      return jsonb_build_object('allowed', false, 'reason', 'user_quota', 'remaining', 0);
    end if;

    -- Site-wide breaker: the last line of defense on the daily bill. [Req 5]
    insert into public.tone_quota_global as g (day, used)
      values (v_day, 1)
      on conflict (day) do update
        set used = g.used + 1
        where g.used < p_global_cap
      returning used into v_global_used;
    if not found then
      -- Roll back BOTH increments (this block's EXCEPTION clause undoes the
      -- user bump too) and report the breaker.
      raise exception 'tone lookup circuit breaker tripped'
        using errcode = 'P0001';
    end if;

    return jsonb_build_object(
      'allowed', true,
      'remaining', greatest(p_user_cap - v_user_used, 0)
    );
  exception
    when raise_exception then
      return jsonb_build_object('allowed', false, 'reason', 'breaker', 'remaining', null);
  end;
end;
$$;

-- =========================== peek_tone_quota =================================
-- Read-only "how many lookups does this user have left today". Used on cache
-- hits so the UI can always show the count without spending quota. [Req 3]
create or replace function public.peek_tone_quota(
  p_user uuid,
  p_user_cap integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_used integer;
begin
  select used into v_used
    from public.tone_quota
    where user_id = p_user and day = v_day;
  return jsonb_build_object(
    'remaining', greatest(coalesce(p_user_cap, 0) - coalesce(v_used, 0), 0)
  );
end;
$$;

-- ========================== record_tone_preset ===============================
-- The cache's single write path. ON CONFLICT DO NOTHING means first write
-- wins: an existing entry can never be overwritten, so even a compromised
-- caller can't rewrite what other users already see for a popular song -
-- at worst it seeds new keys, bounded by the circuit breaker. [Req 16]
create or replace function public.record_tone_preset(
  p_cache_key text,
  p_artist text,
  p_song text,
  p_unknown boolean,
  p_board jsonb,
  p_note text,
  p_model text
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.tone_presets (cache_key, artist, song, unknown, board, note, model)
    values (p_cache_key, p_artist, p_song, coalesce(p_unknown, false), p_board, p_note, p_model)
    on conflict (cache_key) do nothing;
end;
$$;

-- ============================ execute hygiene ================================
-- Functions are callable by service_role only. The anon key a browser holds
-- cannot execute any of these, which is what makes the cache poison-proof
-- and the quota tamper-proof from the client side. [Req 16]
revoke all on function public.consume_tone_quota(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.peek_tone_quota(uuid, integer)             from public, anon, authenticated;
revoke all on function public.record_tone_preset(text, text, text, boolean, jsonb, text, text) from public, anon, authenticated;

grant execute on function public.consume_tone_quota(uuid, integer, integer) to service_role;
grant execute on function public.peek_tone_quota(uuid, integer)             to service_role;
grant execute on function public.record_tone_preset(text, text, text, boolean, jsonb, text, text) to service_role;

-- ============================ table access ==================================
-- Explicit table privileges for service_role. This project's default
-- privileges do NOT auto-grant new tables to service_role, so without these
-- the Pages Function's own cache read (a direct SELECT on tone_presets) and
-- the SECURITY INVOKER quota functions (which touch the quota tables AS
-- service_role) get "permission denied for table" (a 403 from PostgREST) -
-- even though service_role carries BYPASSRLS. Granting here is safe: the anon
-- and authenticated roles remain fully revoked with no policies (browser can't
-- touch these tables), and only the server holds a service_role key.
grant select, insert         on public.tone_presets      to service_role;
grant select, insert, update on public.tone_quota        to service_role;
grant select, insert, update on public.tone_quota_global to service_role;
