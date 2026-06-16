/**
 * pedalboard/main.js — PedalBoard app bootstrap
 */
import { AudioEngine } from './audio/AudioEngine.js';
import { PedalBoard } from './ui/PedalBoard.js';
import { PEDAL_TYPES } from './ui/Pedal.js';
import { supabase } from '../supabase.js';
import { listPedalboards, getPedalboard, savePedalboard, updatePedalboard, renamePedalboard, deletePedalboard } from '../db.js';

const engine = new AudioEngine();

const statusText = document.getElementById('status-text');
const latencyText = document.getElementById('latency-text');
const setStatus = (msg) => { statusText.textContent = msg; };

const board = new PedalBoard(document.getElementById('pedal-board'), engine, setStatus);

/* ---------------- pedal tray ---------------- */

const tray = document.getElementById('pedal-tray');

for (const [type, def] of Object.entries(PEDAL_TYPES)) {
  const thumb = document.createElement('div');
  thumb.className = 'tray-pedal';
  thumb.dataset.type = type;
  thumb.draggable = true;
  thumb.title = `Drag ${def.fullName} onto the board`;

  const knobs = document.createElement('div');
  knobs.className = 'mini-knobs';
  for (let i = 0; i < def.knobs.length; i++) {
    const k = document.createElement('div');
    k.className = 'mini-knob';
    knobs.appendChild(k);
  }
  const sw = document.createElement('div');
  sw.className = 'mini-switch';
  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = def.label;

  thumb.append(knobs, sw, name);

  thumb.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/x-pedal', `new:${type}`);
    e.dataTransfer.effectAllowed = 'move';
  });

  thumb.addEventListener('dblclick', () => board.addPedal(type));

  // Touch: a tap adds the pedal (HTML5 drag-and-drop doesn't fire on touch).
  // touchend only exists on touch devices, so desktop's mouse path is
  // untouched. A small movement guard distinguishes a tap from a tray swipe,
  // and preventDefault stops the synthetic click so we never double-add.
  let touchStartX = 0, touchStartY = 0;
  thumb.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (t) { touchStartX = t.clientX; touchStartY = t.clientY; }
  }, { passive: true });
  thumb.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    const moved = Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY);
    if (moved < 12) {          // a tap, not a scroll
      e.preventDefault();
      board.addPedal(type);
    }
  });

  tray.appendChild(thumb);
}

/* ---------------- save / load boards ----------------
 * Persistence is per-user and enforced by Supabase Row Level Security (see
 * supabase/migrations/0001_saved_features.sql + db.js). The controls below live
 * inside the members-only gate, but the *real* protection is RLS: every read and
 * write is scoped to auth.uid(), so a signed-out or other user can never reach
 * this data even if they bypass the cosmetic gate. Saved names are user text and
 * are only ever written to the DOM via textContent (never innerHTML).
 */

const saveForm   = document.getElementById('pb-save-form');
const nameInput  = document.getElementById('pb-board-name');
const loadRow    = document.getElementById('pb-load-row');
const boardSelect = document.getElementById('pb-board-select');
const renameBtn  = document.getElementById('pb-rename-btn');
const deleteBtn  = document.getElementById('pb-delete-btn');
const boardMsg   = document.getElementById('pb-board-msg');

let savedBoards = [];

function setBoardMsg(text, isError = false) {
  boardMsg.textContent = text;
  boardMsg.classList.toggle('error', isError);
}

function renderBoardOptions(selectId = '') {
  // Rebuild the dropdown from scratch. textContent keeps user-supplied names
  // inert — no HTML is ever parsed from saved data.
  boardSelect.textContent = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = savedBoards.length ? 'Load saved board…' : 'No saved boards yet';
  boardSelect.appendChild(placeholder);

  for (const b of savedBoards) {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = b.name;
    boardSelect.appendChild(opt);
  }

  loadRow.classList.toggle('hidden', savedBoards.length === 0);
  boardSelect.value = savedBoards.some((b) => b.id === selectId) ? selectId : '';
  deleteBtn.disabled = renameBtn.disabled = !boardSelect.value;
}

async function refreshBoards(selectId = '') {
  try {
    savedBoards = await listPedalboards();
  } catch {
    savedBoards = [];
  }
  renderBoardOptions(selectId);
}

// Update the in-memory list from a row returned by an insert/update, so we
// never re-fetch the whole list after a mutation. Keeps it sorted newest-first
// to match the server's order().
function upsertLocalBoard(row) {
  const i = savedBoards.findIndex((b) => b.id === row.id);
  if (i >= 0) savedBoards[i] = { ...savedBoards[i], ...row };
  else savedBoards.push(row);
  savedBoards.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
}

saveForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = nameInput.value.trim();
  if (!name) {
    setBoardMsg('Give the board a name first.', true);
    nameInput.focus();
    return;
  }
  // If a board with this name already exists, offer to overwrite it instead of
  // piling up duplicates against the 200-row cap.
  const existing = savedBoards.find((b) => b.name.toLowerCase() === name.toLowerCase());
  if (existing && !window.confirm(`A board called “${existing.name}” already exists. Overwrite it?`)) {
    setBoardMsg('Save cancelled.');
    return;
  }
  setBoardMsg('Saving…');
  const saveBtn = document.getElementById('pb-save-btn');
  saveBtn.disabled = true;
  try {
    const row = existing
      ? await updatePedalboard(existing.id, name, board.serialize())
      : await savePedalboard(name, board.serialize());
    upsertLocalBoard(row);
    nameInput.value = '';
    renderBoardOptions(row.id);
    setBoardMsg(existing ? `Updated “${name}”.` : `Saved “${name}”.`);
  } catch (err) {
    setBoardMsg(err.message || 'Could not save the board.', true);
  } finally {
    saveBtn.disabled = false;
  }
});

boardSelect.addEventListener('change', async () => {
  const id = boardSelect.value;
  deleteBtn.disabled = renameBtn.disabled = !id;
  if (!id) return;
  const entry = savedBoards.find((b) => b.id === id);
  if (!entry) return;
  setBoardMsg(`Loading “${entry.name}”…`);
  try {
    const boardData = await getPedalboard(id);   // heavy payload fetched on demand
    await board.loadBoard(boardData);
    setBoardMsg(`Loaded “${entry.name}”.`);
  } catch (err) {
    setBoardMsg(err.message || 'Could not load that board.', true);
  }
});

renameBtn.addEventListener('click', async () => {
  const id = boardSelect.value;
  const entry = savedBoards.find((b) => b.id === id);
  if (!entry) return;
  const next = window.prompt('Rename board to:', entry.name);
  if (next === null) return;                       // cancelled
  const name = next.trim();
  if (!name || name === entry.name) return;
  const clash = savedBoards.find((b) => b.id !== id && b.name.toLowerCase() === name.toLowerCase());
  if (clash && !window.confirm(`A board called “${clash.name}” already exists. Use this name anyway?`)) return;
  renameBtn.disabled = true;
  try {
    const row = await renamePedalboard(id, name);  // name only — board payload untouched
    upsertLocalBoard(row);
    renderBoardOptions(id);
    setBoardMsg(`Renamed to “${name}”.`);
  } catch (err) {
    setBoardMsg(err.message || 'Could not rename the board.', true);
    renameBtn.disabled = false;
  }
});

deleteBtn.addEventListener('click', async () => {
  const id = boardSelect.value;
  const entry = savedBoards.find((b) => b.id === id);
  if (!entry) return;
  if (!window.confirm(`Delete saved board “${entry.name}”? This can't be undone.`)) return;
  deleteBtn.disabled = true;
  try {
    await deletePedalboard(id);
    savedBoards = savedBoards.filter((b) => b.id !== id);
    renderBoardOptions();
    setBoardMsg(`Deleted “${entry.name}”.`);
  } catch (err) {
    setBoardMsg(err.message || 'Could not delete that board.', true);
    deleteBtn.disabled = false;
  }
});

// Load the signed-in user's boards whenever auth state changes. supabase-js
// emits an INITIAL_SESSION event on startup, so this also covers the initial
// load — no separate getSession() fetch needed (avoids a duplicate list query
// on every page load). Signing out clears the in-memory list.
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) refreshBoards();
  else { savedBoards = []; renderBoardOptions(); setBoardMsg(''); }
});

/* ---------------- input sources ---------------- */

const micBtn = document.getElementById('mic-btn');
const fileInput = document.getElementById('file-input');
const stopBtn = document.getElementById('stop-btn');
const inputLabel = document.getElementById('input-label');

function updateSourceUI() {
  micBtn.classList.toggle('live', engine.sourceKind === 'mic');
  stopBtn.disabled = engine.sourceKind === null;
  inputLabel.textContent =
    engine.sourceKind === 'mic' ? 'live input' :
    engine.sourceKind === 'file' ? 'file (looping)' : 'no input';
  const ms = engine.getLatencyMs();
  latencyText.textContent = ms != null ? `latency ≈ ${ms} ms · ${engine.ctx.sampleRate} Hz` : '';
}

micBtn.addEventListener('click', async () => {
  if (engine.sourceKind === 'mic') {
    engine.stopSources();
    setStatus('mic stopped');
    updateSourceUI();
    return;
  }
  try {
    await engine.enableMic();
    setStatus('mic live — plug in and play (use headphones to avoid feedback)');
  } catch (err) {
    setStatus(`mic error: ${err.message}`);
  }
  updateSourceUI();
});

async function loadFile(file) {
  if (!file) return;
  try {
    await engine.loadFile(file);
    setStatus(`playing ${file.name} on loop`);
  } catch (err) {
    setStatus(`could not decode ${file.name}: ${err.message}`);
  }
  updateSourceUI();
}

fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));

stopBtn.addEventListener('click', () => {
  engine.stopSources();
  setStatus('input stopped');
  updateSourceUI();
});

/* Stop mic automatically when user switches away from PedalBoard tab */
const pbAppEl = document.getElementById('pedalboard-app');
new MutationObserver(() => {
  if (pbAppEl.classList.contains('hidden') && engine.sourceKind !== null) {
    engine.stopSources();
    setStatus('input stopped');
    updateSourceUI();
  }
}).observe(pbAppEl, { attributes: true, attributeFilter: ['class'] });

/* drag an audio file anywhere onto the page */
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    e.preventDefault();
    pbAppEl.classList.add('file-drag');
  }
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) pbAppEl.classList.remove('file-drag');
});
window.addEventListener('drop', (e) => {
  pbAppEl.classList.remove('file-drag');
  if (e.dataTransfer?.files?.length) {
    e.preventDefault();
    loadFile(e.dataTransfer.files[0]);
  }
});

/* ---------------- VU meter ---------------- */

const vu = document.getElementById('vu-meter');
const vuCtx = vu.getContext('2d');
let peakHold = 0;

function drawMeter() {
  const { rms, peak } = engine.getInputLevel();
  const w = vu.width, h = vu.height;

  peakHold = Math.max(peak, peakHold * 0.96);

  vuCtx.clearRect(0, 0, w, h);

  const segs = 24;
  const lit = Math.round(Math.min(1, rms * 2.5) * segs);
  for (let i = 0; i < segs; i++) {
    const x = (i / segs) * w;
    vuCtx.fillStyle = i < lit
      ? (i < segs * 0.6 ? '#3ddc5a' : i < segs * 0.85 ? '#e8d23a' : '#e84a3a')
      : '#1d1d20';
    vuCtx.fillRect(x + 1, 2, w / segs - 2, h - 4);
  }

  const px = Math.min(1, peakHold * 2.5) * w;
  vuCtx.fillStyle = '#fff';
  vuCtx.fillRect(Math.max(0, px - 2), 1, 2, h - 2);

  requestAnimationFrame(drawMeter);
}
requestAnimationFrame(drawMeter);
