// metronome.js - Web Audio scheduler-based metronome

import { registerTool } from '../state-store.js';

const SCHEDULES_AHEAD = 0.1;   // seconds to schedule ahead
const TICK_INTERVAL   = 25;    // ms between scheduler checks

let audioCtx   = null;
let isRunning  = false;
let bpm        = 100;
let beatsPerBar = 4;
let currentBeat = 0;           // 0-indexed
let nextBeatTime = 0;
let schedulerTimer = null;
let tapTimes = [];

// ---- DOM refs ----
const startBtn    = document.getElementById('metro-start');
const bpmDisplay  = document.getElementById('metro-bpm-display');
const bpmSlider   = document.getElementById('metro-bpm-slider');
const tapBtn      = document.getElementById('metro-tap');
const sigBtns     = document.querySelectorAll('.metro-sig-btn');
const beatDots    = document.getElementById('metro-beat-dots');
const pendulum    = document.getElementById('metro-pendulum');

// ---- Audio click synthesis ----
function ensureCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function scheduleClick(time, accent) {
  const freq = accent ? 1200 : 800;
  const gain = accent ? 0.9  : 0.6;
  const dur  = 0.04;

  const osc = audioCtx.createOscillator();
  const env = audioCtx.createGain();
  osc.connect(env);
  env.connect(audioCtx.destination);

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, time);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.4, time + dur);

  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(gain, time + 0.002);
  env.gain.exponentialRampToValueAtTime(0.001, time + dur);

  osc.start(time);
  osc.stop(time + dur + 0.01);
}

// ---- Scheduler ----
function scheduler() {
  const lookAhead = audioCtx.currentTime + SCHEDULES_AHEAD;
  while (nextBeatTime < lookAhead) {
    const accent = (currentBeat === 0);
    scheduleClick(nextBeatTime, accent);
    flashBeat(currentBeat, nextBeatTime - audioCtx.currentTime);
    currentBeat = (currentBeat + 1) % beatsPerBar;
    nextBeatTime += 60 / bpm;
  }
}

// ---- Visual beat flash ----
function flashBeat(beat, delay) {
  const dots = beatDots.querySelectorAll('.metro-dot');
  const delayMs = Math.max(0, delay * 1000);
  setTimeout(() => {
    dots.forEach((d, i) => d.classList.toggle('active', i === beat));
    // pendulum
    const maxAngle = 28;
    const dir = (beat % 2 === 0) ? -1 : 1;
    pendulum.style.transform = `rotate(${dir * maxAngle}deg)`;
  }, delayMs);
}

// ---- Start / Stop ----
function start() {
  ensureCtx();
  isRunning = true;
  currentBeat = 0;
  nextBeatTime = audioCtx.currentTime + 0.05;
  schedulerTimer = setInterval(scheduler, TICK_INTERVAL);
  startBtn.textContent = 'STOP';
  startBtn.classList.add('running');
  pendulum.classList.add('swinging');
}

function stop() {
  isRunning = false;
  clearInterval(schedulerTimer);
  schedulerTimer = null;
  startBtn.textContent = 'START';
  startBtn.classList.remove('running');
  pendulum.style.transform = 'rotate(0deg)';
  pendulum.classList.remove('swinging');
  beatDots.querySelectorAll('.metro-dot').forEach(d => d.classList.remove('active'));
}

startBtn.addEventListener('click', () => {
  if (isRunning) stop(); else start();
});

// ---- BPM controls ----
function setBpm(val) {
  bpm = Math.min(240, Math.max(40, Math.round(val)));
  bpmDisplay.textContent = bpm;
  bpmSlider.value = bpm;
}

bpmSlider.addEventListener('input', () => setBpm(Number(bpmSlider.value)));

bpmDisplay.addEventListener('click', () => {
  const val = prompt('Enter BPM (40-240):', bpm);
  if (val !== null) setBpm(Number(val));
});

// ---- Tap tempo ----
tapBtn.addEventListener('click', () => {
  const now = performance.now();
  tapTimes.push(now);
  // keep only last 8 taps, discard if gap > 3 s
  tapTimes = tapTimes.filter(t => now - t < 3000).slice(-8);
  if (tapTimes.length >= 2) {
    const intervals = [];
    for (let i = 1; i < tapTimes.length; i++) {
      intervals.push(tapTimes[i] - tapTimes[i - 1]);
    }
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    setBpm(60000 / avg);
  }
  // Pulse the button
  tapBtn.classList.add('tapped');
  setTimeout(() => tapBtn.classList.remove('tapped'), 80);
});

// ---- Time signature ----
function buildDots() {
  beatDots.innerHTML = '';
  for (let i = 0; i < beatsPerBar; i++) {
    const d = document.createElement('div');
    d.className = 'metro-dot' + (i === 0 ? ' accent' : '');
    beatDots.appendChild(d);
  }
}

sigBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    sigBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    beatsPerBar = Number(btn.dataset.beats);
    currentBeat = 0;
    buildDots();
  });
});

// ---- BPM +/- buttons ----
document.getElementById('metro-minus').addEventListener('click', () => setBpm(bpm - 1));
document.getElementById('metro-plus' ).addEventListener('click', () => setBpm(bpm + 1));

// ---- Init ----
setBpm(100);
buildDots();

// ---- State capture / restore (survive a sign-in page reload) ----
// Only the BPM and time signature are preserved; playback never auto-resumes
// (audio requires a fresh user gesture). setBpm clamps to 40-240.
registerTool('metronome', {
  capture: () => ({ bpm, beats: beatsPerBar }),
  restore: (s) => {
    if (!s || typeof s !== 'object') return;
    if (typeof s.bpm === 'number' && Number.isFinite(s.bpm)) setBpm(s.bpm);
    if (typeof s.beats === 'number') {
      const btn = [...sigBtns].find(b => Number(b.dataset.beats) === s.beats);
      if (btn) {
        sigBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        beatsPerBar = s.beats;
        currentBeat = 0;
        buildDots();
      }
    }
  },
});
