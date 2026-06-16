// db.js — secure, efficient data-access helpers for the "save" features.
//
// Security model (unchanged): every read/write goes through the anon key +
// Postgres RLS, scoped to auth.uid() (see supabase/migrations/0001..0003).
//   * The client never sends user_id — the column DEFAULT auth.uid() stamps it
//     in the DB and the INSERT policy's WITH CHECK still forces it to match.
//   * Inputs are validated/clamped client-side too (defense in depth; the DB
//     has the real CHECK constraints).
//
// Efficiency notes:
//   * List queries select only the light columns (never the heavy `board`
//     JSON) and are bounded with .limit() — the heavy payload is fetched on
//     demand via getPedalboard().
//   * Inserts/updates RETURN the affected row (.select().single()) so callers
//     can update their in-memory cache without a second round-trip.
//   * ensureSignedIn() uses getSession() (local, no network) instead of
//     getUser() (which hits the Auth server) — RLS re-verifies ownership
//     server-side regardless.
//
// Apply supabase/migrations/0001..0003 before using any of this.

import { supabase } from './supabase.js';

// Local, no-network signed-in check. Only here to surface a friendly error
// before we make a request; the DB (RLS + user_id default) is the real gate.
async function ensureSignedIn() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('You must be signed in.');
}

function cleanName(name) {
  const n = String(name ?? '').trim();
  if (n.length < 1 || n.length > 120) throw new Error('Name must be 1–120 characters.');
  return n;
}

// ---------------- Pedal boards ----------------

// Light list for the dropdown — deliberately omits the (up to 64 KB) `board`
// payload. Bounded by the per-user row cap; the limit is belt-and-suspenders.
export async function listPedalboards() {
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .select('id, name, updated_at')
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data ?? [];
}

// Fetch a single board's heavy payload only when the user actually loads it.
export async function getPedalboard(id) {
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .select('board')
    .eq('id', id)        // RLS still restricts this to the owner's row
    .single();
  if (error) throw error;
  return data.board;
}

export async function savePedalboard(name, board) {
  await ensureSignedIn();
  if (typeof board !== 'object' || board === null) throw new Error('Invalid board.');
  // No user_id sent: the column DEFAULT auth.uid() stamps it server-side.
  // Return the new list row so the caller can update its cache in place.
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .insert({ name: cleanName(name), board })
    .select('id, name, updated_at')
    .single();
  if (error) throw error;
  return data;
}

// Full save: overwrite an existing board's name + payload.
export async function updatePedalboard(id, name, board) {
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .update({ name: cleanName(name), board })
    .eq('id', id) // RLS still restricts this to the owner's row
    .select('id, name, updated_at')
    .single();
  if (error) throw error;
  return data;
}

// Rename only — never resends the heavy board payload.
export async function renamePedalboard(id, name) {
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .update({ name: cleanName(name) })
    .eq('id', id)
    .select('id, name, updated_at')
    .single();
  if (error) throw error;
  return data;
}

export async function deletePedalboard(id) {
  const { error } = await supabase.from('saved_pedalboards').delete().eq('id', id);
  if (error) throw error;
}

// ---------------- Custom tunings ----------------

// `notes` is small (capped at 4 KB), so it's cheap to include in the list —
// no separate on-demand fetch needed for tunings.
export async function listTunings() {
  const { data, error } = await supabase
    .from('saved_tunings')
    .select('id, name, notes, updated_at')
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data ?? [];
}

function cleanNotes(notes) {
  if (!Array.isArray(notes) || notes.length < 1 || notes.length > 12) {
    throw new Error('A tuning needs 1–12 notes.');
  }
  return notes.map((n) => String(n).trim().slice(0, 8));
}

export async function saveTuning(name, notes) {
  await ensureSignedIn();
  const { data, error } = await supabase
    .from('saved_tunings')
    .insert({ name: cleanName(name), notes: cleanNotes(notes) })
    .select('id, name, notes, updated_at')
    .single();
  if (error) throw error;
  return data;
}

export async function updateTuning(id, name, notes) {
  const { data, error } = await supabase
    .from('saved_tunings')
    .update({ name: cleanName(name), notes: cleanNotes(notes) })
    .eq('id', id) // RLS still restricts this to the owner's row
    .select('id, name, notes, updated_at')
    .single();
  if (error) throw error;
  return data;
}

// Rename only — keeps the existing notes untouched.
export async function renameTuning(id, name) {
  const { data, error } = await supabase
    .from('saved_tunings')
    .update({ name: cleanName(name) })
    .eq('id', id)
    .select('id, name, notes, updated_at')
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTuning(id) {
  const { error } = await supabase.from('saved_tunings').delete().eq('id', id);
  if (error) throw error;
}

// ---------------- Account ----------------

// Permanently delete the signed-in user's own account. Runs the RLS-safe
// SECURITY DEFINER function from supabase/migrations/0002_account_deletion.sql,
// which deletes only auth.uid()'s row (cascading to their saved data). No
// service-role key is ever exposed client-side.
export async function deleteOwnAccount() {
  await ensureSignedIn();
  const { error } = await supabase.rpc('delete_own_account');
  if (error) throw error;
}
