/**
 * pedalboard/main.js - PedalBoard app bootstrap
 */
import { AudioEngine } from './audio/AudioEngine.js';
import { PedalBoard } from './ui/PedalBoard.js';
import { PEDAL_TYPES } from './ui/Pedal.js';
import { supabase } from '../supabase.js';
import { listPedalboards, getPedalboard, savePedalboard, updatePedalboard, renamePedalboard, deletePedalboard } from '../db.js';
import { registerTool } from '../state-store.js';
import { initToneLookup } from './tone-lookup.js';

const engine = new AudioEngine();

const statusText = document.getElementById('status-text');
const latencyText = document.getElementById('latency-text');
const setStatus = (msg) => { statusText.textContent = msg; };

const board = new PedalBoard(document.getElementById('pedal-board'), engine, setStatus);

// Preserve the dragged pedals + their settings across a sign-in page reload.
// Reuses the same serialize()/loadBoard() used for saving boards, so the same
// hardening applies: loadBoard skips unknown pedal types and clamps every knob.
registerTool('pedalboard', {
  capture: () => board.serialize(),
  restore: (data) => board.loadBoard(data),
});

// AI tone lookup (search box + preview). All server responses it renders are
// validated server-side AND re-filtered client-side, and applied through the
// same hardened loadBoard() path as saved boards.
initToneLookup(board);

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
  // inert - no HTML is ever parsed from saved data.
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
    const row = await renamePedalboard(id, name);  // name only - board payload untouched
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
// load - no separate getSession() fetch needed (avoids a duplicate list query
// on every page load). Signing out clears the in-memory list.
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) refreshBoards();
  else { savedBoards = []; renderBoardOptions(); setBoardMsg(''); }
});

/* ---------------- input sources ---------------- */

const micBtn = document.getElementById('mic-btn');
const stopBtn = document.getElementById('stop-btn');
const inputLabel = document.getElementById('input-label');

function updateSourceUI() {
  micBtn.classList.toggle('live', engine.sourceKind === 'mic');
  // Lock the input controls while a take is recording or playing back so the
  // mic can't be pulled out from under an active recording.
  micBtn.disabled = isRecording || isPlaying;
  stopBtn.disabled = engine.sourceKind === null || isRecording || isPlaying;
  inputLabel.textContent = engine.sourceKind === 'mic' ? 'live input' : 'no input';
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
    setStatus('mic live - plug in and play (use headphones to avoid feedback)');
  } catch (err) {
    setStatus(`mic error: ${err.message}`);
  }
  updateSourceUI();
});

stopBtn.addEventListener('click', () => {
  engine.stopSources();
  setStatus('input stopped');
  updateSourceUI();
});

/* Input monitoring toggle - hear yourself live or not. Off by default; the
 * engine remembers the flag even before the audio context exists, and recording
 * is unaffected by it (the record tap sits before the monitor gain). */
const monitorToggle = document.getElementById('monitor-toggle');
engine.setMonitor(monitorToggle.checked);   // sync engine to the control's initial state
monitorToggle.addEventListener('change', () => {
  engine.setMonitor(monitorToggle.checked);
  setStatus(monitorToggle.checked
    ? 'monitoring on - you can hear yourself (use headphones to avoid feedback)'
    : "monitoring off - you won't hear yourself live, but recording still captures everything");
});

/* ---------------- record / playback (wet, post-effects) ----------------
 * Captures the master output AFTER the pedal chain, so the chosen effects are
 * baked into the recording, then plays it back BYPASSING the chain (so it is
 * never re-processed). The recording is stored only as one in-RAM Blob.
 *
 * Privacy / security model:
 *   - Never persisted: no Supabase/DB write, no file download, no localStorage,
 *     no network request. It exists only in this tab's memory.
 *   - Therefore only the person at this session can hear it; nothing leaves the
 *     browser for anyone else to fetch.
 *   - Wiped on sign-out, on page close/hide, and whenever a new take starts.
 *   - Playback uses a short-lived object URL (`URL.createObjectURL`) on an
 *     HTMLAudioElement, revoked the instant playback ends. This is required on
 *     iOS: after getUserMedia, the AudioContext output is routed to the silent
 *     earpiece, so a media element (loud media route) is the only reliable way
 *     to hear a take back. The object URL is same-origin and tab-scoped - it is
 *     just an in-memory handle to the Blob, not a copy on disk or network - so
 *     the take still never leaves this tab. The strict CSP carries `media-src
 *     blob:` for exactly (and only) this.
 *   - Recording is capped to bound memory and auto-stops at the cap.
 *   - We can't defend against malware/devtools/extensions already running on the
 *     user's own machine - no website can - but nothing here widens that surface.
 */
const recBtn = document.getElementById('rec-btn');
const playBtn = document.getElementById('play-btn');
const recLabel = document.getElementById('rec-label');
const recText = recBtn.querySelector('.rec-text');

const MAX_RECORD_SECONDS = 180;   // hard cap so a take can't grow RAM without bound
const RECORD_SUPPORTED = typeof window.MediaRecorder !== 'undefined';

let mediaRecorder = null;
let recChunks = [];
let recordedBlob = null;          // the ONLY retained copy of a take (compressed, in RAM)
let isRecording = false;
let isPlaying = false;
let recTimerId = null;
let recCapId = null;
let recStartedAt = 0;
let playbackAudioEl = null;       // HTMLAudioElement used for playback (iOS-safe route)
let playbackObjectUrl = null;     // object URL backing it; revoked the moment playback ends

function pickRecorderMime() {
  const prefs = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const m of prefs) {
    if (window.MediaRecorder?.isTypeSupported?.(m)) return m;
  }
  return '';                       // let the browser pick its own default container
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function updateRecUI() {
  recBtn.classList.toggle('live', isRecording);
  recText.textContent = isRecording ? 'STOP' : 'REC';
  playBtn.textContent = isPlaying ? '■ STOP' : '▶ PLAY';
  recBtn.disabled = !RECORD_SUPPORTED || isPlaying;
  playBtn.disabled = isRecording || (!isPlaying && !recordedBlob);
  updateSourceUI();   // keep MIC/STOP locked while recording or playing back
}

async function startRecording() {
  if (isRecording || isPlaying || !RECORD_SUPPORTED) return;
  isRecording = true;              // claim synchronously so a fast double-click can't double-start
  updateRecUI();

  // Recording always uses the mic, so turn it on automatically - you can't
  // record without it. Clicking REC is a user gesture, so getUserMedia may
  // prompt for permission here; if it's denied/unavailable, abort the take.
  if (engine.sourceKind !== 'mic') {
    try {
      await engine.enableMic();
      updateSourceUI();
    } catch (err) {
      isRecording = false;
      setStatus(`can't record without the mic: ${err.message}`);
      updateRecUI();
      return;
    }
  }

  try {
    if (engine.ctx.state !== 'running') await engine.ctx.resume();
  } catch (_) { /* fall through; tap will fail loudly below if truly broken */ }

  const stream = engine.startRecordTap();
  if (!stream) { isRecording = false; setStatus('could not start recording'); updateRecUI(); return; }

  recChunks = [];
  recordedBlob = null;             // drop any earlier take from memory before a new one
  const mimeType = pickRecorderMime();
  try {
    mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (err) {
    engine.stopRecordTap();
    isRecording = false;
    setStatus(`recording unavailable: ${err.message}`);
    updateRecUI();
    return;
  }

  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
  mediaRecorder.onstop = () => {
    engine.stopRecordTap();
    recordedBlob = recChunks.length
      ? new Blob(recChunks, { type: mediaRecorder.mimeType || 'audio/webm' })
      : null;
    recChunks = [];
    isRecording = false;
    if (recTimerId) { clearInterval(recTimerId); recTimerId = null; }
    if (recCapId) { clearTimeout(recCapId); recCapId = null; }
    recLabel.textContent = recordedBlob ? 'recording ready' : 'no recording';
    setStatus(recordedBlob ? 'recording captured with your effects - press play' : 'nothing was recorded');
    updateRecUI();
  };

  recStartedAt = performance.now();
  mediaRecorder.start();
  setStatus('recording… your sound with effects (use headphones to avoid feedback)');
  recLabel.textContent = '● 0:00';
  recTimerId = setInterval(() => {
    recLabel.textContent = `● ${fmtTime((performance.now() - recStartedAt) / 1000)}`;
  }, 250);
  // Auto-stop at the cap (immediate, no tail) so memory stays bounded.
  recCapId = setTimeout(() => { if (isRecording) stopRecording(); }, MAX_RECORD_SECONDS * 1000);
  updateRecUI();
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  // Stop is immediate: any reverb/delay tail still ringing out is intentionally
  // NOT captured. onstop() finalizes the Blob and UI.
  try {
    mediaRecorder.stop();
  } catch (_) {
    engine.stopRecordTap();
    isRecording = false;
    updateRecUI();
  }
}

/* Tear down the playback element and revoke its object URL. Idempotent, so it's
 * safe to call from onended, stop, clear, or an error path. */
function teardownPlaybackEl() {
  if (playbackAudioEl) {
    const el = playbackAudioEl;
    playbackAudioEl = null;
    el.onended = null;
    el.onerror = null;
    try { el.pause(); } catch (_) {}
    try { el.removeAttribute('src'); el.load(); } catch (_) {}
  }
  if (playbackObjectUrl) {
    try { URL.revokeObjectURL(playbackObjectUrl); } catch (_) {}
    playbackObjectUrl = null;
  }
}

async function startPlayback() {
  if (!recordedBlob || isRecording || isPlaying) return;
  // Turn the mic (or file) OFF during playback so live input isn't heard over it.
  if (engine.sourceKind) { engine.stopSources(); updateSourceUI(); }

  // Play through an HTMLAudioElement (object URL) rather than the Web Audio
  // graph. On iOS, once a page has used getUserMedia the AudioContext output is
  // routed to the quiet earpiece, so a buffer played via ctx.destination is
  // silent; a media element uses the normal (loud) media route and is immune to
  // this. The object URL is same-origin, tab-scoped, and revoked the instant
  // playback ends - the take still lives only in this tab's RAM (never disk or
  // network). This is why the CSP carries `media-src blob:`.
  teardownPlaybackEl();
  try {
    playbackObjectUrl = URL.createObjectURL(recordedBlob);
    const el = new Audio();
    el.preload = 'auto';
    el.setAttribute('playsinline', '');   // iOS: don't yank playback into fullscreen
    playbackAudioEl = el;

    el.onended = () => {
      if (playbackAudioEl !== el) return; // superseded by a newer take/action
      teardownPlaybackEl();
      isPlaying = false;
      recLabel.textContent = 'recording ready';
      setStatus('playback finished');
      updateRecUI();
    };
    el.onerror = () => {
      if (playbackAudioEl !== el) return;
      teardownPlaybackEl();
      isPlaying = false;
      setStatus('could not play recording');
      updateRecUI();
    };

    el.src = playbackObjectUrl;
    isPlaying = true;
    recLabel.textContent = '▶ playing…';
    setStatus('playing your recording (effects already baked in)');
    updateRecUI();
    await el.play();                       // PLAY tap is a user gesture, so iOS allows this
  } catch (err) {
    teardownPlaybackEl();
    isPlaying = false;
    setStatus(`could not play recording: ${err.message}`);
    updateRecUI();
  }
}

function stopPlayback() {
  if (!isPlaying) return;
  teardownPlaybackEl();
  isPlaying = false;
  recLabel.textContent = 'recording ready';
  setStatus('playback stopped');
  updateRecUI();
}

// Fully erase any take + stop activity. Used on sign-out and page close so a
// recording can never outlive the session that made it.
function clearRecording() {
  if (mediaRecorder) {
    // Detach handlers FIRST so a late onstop can't repopulate recordedBlob after
    // we've wiped it (e.g. signing out mid-take).
    mediaRecorder.ondataavailable = null;
    mediaRecorder.onstop = null;
    if (mediaRecorder.state !== 'inactive') { try { mediaRecorder.stop(); } catch (_) {} }
  }
  teardownPlaybackEl();
  engine.stopPlayback();
  engine.stopRecordTap();
  if (recTimerId) { clearInterval(recTimerId); recTimerId = null; }
  if (recCapId) { clearTimeout(recCapId); recCapId = null; }
  recChunks = [];
  recordedBlob = null;
  mediaRecorder = null;
  isRecording = false;
  isPlaying = false;
  recLabel.textContent = RECORD_SUPPORTED ? 'no recording' : 'recording unavailable';
  updateRecUI();
}

recBtn.addEventListener('click', () => { isRecording ? stopRecording() : startRecording(); });
playBtn.addEventListener('click', () => { isPlaying ? stopPlayback() : startPlayback(); });

if (!RECORD_SUPPORTED) {
  recBtn.disabled = true;
  recBtn.title = 'Recording is not supported in this browser';
  recLabel.textContent = 'recording unavailable';
}

// Clear any in-memory recording when the user signs out (privacy hygiene).
supabase.auth.onAuthStateChange((_event, session) => { if (!session?.user) clearRecording(); });
// Erase it when the page is closed/backgrounded for unload.
window.addEventListener('pagehide', clearRecording);

/* Stop mic + recording/playback automatically when user leaves the PedalBoard tab */
const pbAppEl = document.getElementById('pedalboard-app');
new MutationObserver(() => {
  if (!pbAppEl.classList.contains('hidden')) return;
  if (engine.sourceKind !== null) {
    engine.stopSources();
    setStatus('input stopped');
    updateSourceUI();
  }
  if (isRecording) stopRecording();   // finalizes the partial take (kept until logout/close)
  if (isPlaying) stopPlayback();
}).observe(pbAppEl, { attributes: true, attributeFilter: ['class'] });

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
