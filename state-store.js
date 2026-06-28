// state-store.js — preserve which tool you're on + your unsaved work across a
// full-page auth redirect (Google OAuth returns to the site origin, which
// reloads the page and would otherwise reset every tool to its defaults).
//
// Security model is UNCHANGED by this file:
//   * The snapshot is written ONLY to sessionStorage — this tab, this session,
//     wiped automatically when the tab closes. It is never sent to the server,
//     the database, or any third party, and it is read back exactly once.
//   * It holds NO personal data — just UI choices (selected scale, knob values,
//     which tab was open, etc.). Each tool clamps/validates its own restore
//     input (e.g. PedalBoard.loadBoard skips unknown pedal types and clamps
//     knob ranges; the fretboard only accepts notes from its fixed allow-list).
//   * No CSP, auth, RLS, or network behavior changes.

const SNAPSHOT_KEY = 'gl_pending_state';

// name -> { capture: () => any, restore: (value) => void | Promise }
const tools = new Map();

/** A tool registers how to snapshot and restore its own UI state. */
export function registerTool(name, { capture, restore }) {
  tools.set(name, { capture, restore });
}

/** Build a snapshot of the active tab + every registered tool's state. */
function captureState(activeApp) {
  const toolState = {};
  for (const [name, t] of tools) {
    try { toolState[name] = t.capture(); } catch (_) { /* skip a flaky tool */ }
  }
  return { activeApp, tools: toolState };
}

/** Persist a snapshot right before a redirect that will reload the page. */
export function saveSnapshot(activeApp) {
  try {
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(captureState(activeApp)));
  } catch (_) { /* storage unavailable — silently skip, nothing breaks */ }
}

/** Read and remove the snapshot (one-shot). Returns null if none/invalid. */
export function takeSnapshot() {
  let raw = null;
  try {
    raw = sessionStorage.getItem(SNAPSHOT_KEY);
    sessionStorage.removeItem(SNAPSHOT_KEY);
  } catch (_) { return null; }
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}

/** Restore every registered tool from a captured tool-state map. */
export async function restoreTools(toolState) {
  if (!toolState || typeof toolState !== 'object') return;
  for (const [name, t] of tools) {
    if (toolState[name] === undefined) continue;
    try { await t.restore(toolState[name]); } catch (_) { /* skip a bad slice */ }
  }
}
