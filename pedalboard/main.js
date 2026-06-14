/**
 * pedalboard/main.js — PedalBoard app bootstrap
 */
import { AudioEngine } from './audio/AudioEngine.js';
import { PedalBoard } from './ui/PedalBoard.js';
import { PEDAL_TYPES } from './ui/Pedal.js';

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

  tray.appendChild(thumb);
}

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
