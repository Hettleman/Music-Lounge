// db.js — secure data-access helpers for the planned "save" features (TODO.txt).
//
// NOT YET WIRED INTO THE UI. This is scaffolding so the future features are built
// the safe way from day one. Security notes baked in:
//   * Never trust the client to set user_id — Postgres RLS forces auth.uid() to
//     match, and we additionally stamp it from the live session here.
//   * All reads/writes go through the anon key + RLS (see supabase/migrations).
//   * Inputs are validated/clamped client-side too (defense in depth; the DB has
//     the real CHECK constraints).
//
// Apply supabase/migrations/0001_saved_features.sql before using any of this.

import { supabase } from './supabase.js';

async function requireUserId() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('You must be signed in.');
  return user.id;
}

function cleanName(name) {
  const n = String(name ?? '').trim();
  if (n.length < 1 || n.length > 120) throw new Error('Name must be 1–120 characters.');
  return n;
}

// ---------------- Pedal boards ----------------

export async function listPedalboards() {
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .select('id, name, board, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function savePedalboard(name, board) {
  const user_id = await requireUserId();
  if (typeof board !== 'object' || board === null) throw new Error('Invalid board.');
  const { data, error } = await supabase
    .from('saved_pedalboards')
    .insert({ user_id, name: cleanName(name), board })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

export async function updatePedalboard(id, name, board) {
  const { error } = await supabase
    .from('saved_pedalboards')
    .update({ name: cleanName(name), board })
    .eq('id', id); // RLS still restricts this to the owner's row
  if (error) throw error;
}

export async function deletePedalboard(id) {
  const { error } = await supabase.from('saved_pedalboards').delete().eq('id', id);
  if (error) throw error;
}

// ---------------- Custom tunings ----------------

export async function listTunings() {
  const { data, error } = await supabase
    .from('saved_tunings')
    .select('id, name, notes, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function saveTuning(name, notes) {
  const user_id = await requireUserId();
  if (!Array.isArray(notes) || notes.length < 1 || notes.length > 12) {
    throw new Error('A tuning needs 1–12 notes.');
  }
  const clean = notes.map((n) => String(n).trim().slice(0, 8));
  const { data, error } = await supabase
    .from('saved_tunings')
    .insert({ user_id, name: cleanName(name), notes: clean })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

export async function deleteTuning(id) {
  const { error } = await supabase.from('saved_tunings').delete().eq('id', id);
  if (error) throw error;
}
