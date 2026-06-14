// tuner.js — Guitar tuner. Pitch detection via the pitchy library (loaded on demand).

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const IN_TUNE_CENTS = 5;          // within ±5 cents counts as "in tune"
const CLARITY_THRESHOLD = 0.92;   // pitchy clarity needed to trust a reading

// Pitch class (0 = C … 11 = B) for any note spelling, sharp or flat.
const PITCH_CLASS = {
  "C": 0,  "C♯": 1,  "C#": 1,  "D♭": 1,  "Db": 1,
  "D": 2,  "D♯": 3,  "D#": 3,  "E♭": 3,  "Eb": 3,
  "E": 4,  "F": 5,   "F♯": 6,  "F#": 6,  "G♭": 6,  "Gb": 6,
  "G": 7,  "G♯": 8,  "G#": 8,  "A♭": 8,  "Ab": 8,
  "A": 9,  "A♯": 10, "A#": 10, "B♭": 10, "Bb": 10,
  "B": 11,
};

// Each tuning lists its six string notes from low (6th string) to high (1st).
const TUNINGS = [
  { id: "standard",  name: "Standard (E)",        notes: ["E", "A", "D", "G", "B", "E"] },
  { id: "eb",        name: "E♭ / Half-Step Down", notes: ["E♭", "A♭", "D♭", "G♭", "B♭", "E♭"] },
  { id: "dropd",     name: "Drop D",              notes: ["D", "A", "D", "G", "B", "E"] },
  { id: "dstandard", name: "D Standard",          notes: ["D", "G", "C", "F", "A", "D"] },
  { id: "dropc",     name: "Drop C",              notes: ["C", "G", "C", "F", "A", "D"] },
  { id: "cstandard", name: "C Standard",          notes: ["C", "F", "B♭", "E♭", "G", "C"] },
  { id: "dadgad",    name: "DADGAD",              notes: ["D", "A", "D", "G", "A", "D"] },
  { id: "openg",     name: "Open G",              notes: ["D", "G", "D", "G", "B", "D"] },
  { id: "opend",     name: "Open D",              notes: ["D", "A", "D", "F♯", "A", "D"] },
  { id: "opene",     name: "Open E",              notes: ["E", "B", "E", "G♯", "B", "E"] },
];

let currentTuning = TUNINGS[0];   // active tuning (drives peg labels + highlights)

const toggleBtn = document.getElementById("tuner-toggle");
const statusEl  = document.getElementById("tuner-status");
const noteEl    = document.getElementById("tuner-note");
const centsEl   = document.getElementById("tuner-cents");
const needleEl  = document.getElementById("tuner-needle");
const meterEl   = document.querySelector("#tuner-app .tuner-meter");
const pegs      = [...document.querySelectorAll("#tuner-app .tuner-peg")];   // DOM order = strings 6→1 (low→high)
const tuningSelect = document.getElementById("tuner-tuning-select");

// Relabel the six headstock pegs and set each peg's target pitch class.
function applyTuning(tuning) {
    currentTuning = tuning;
    pegs.forEach((peg, i) => {
        const label = tuning.notes[i];
        const span = peg.querySelector("span");
        if (span) span.textContent = label;
        peg.dataset.pc = String(PITCH_CLASS[label]);
        peg.classList.remove("active");
    });
}

if (tuningSelect) {
    TUNINGS.forEach(t => {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.name;
        tuningSelect.appendChild(opt);
    });
    tuningSelect.addEventListener("change", () => {
        applyTuning(TUNINGS.find(t => t.id === tuningSelect.value) || TUNINGS[0]);
    });
    applyTuning(TUNINGS[0]);   // default: Standard
}

let audioCtx = null, analyser = null, detector = null, buffer = null, stream = null;
let rafId = null, running = false;
let smoothCents = 0;       // smoothed needle position (cents)
let silentFrames = 0;      // frames since a clear pitch
let needleMax = 150;       // px of travel that maps to ±50 cents

async function start() {
    toggleBtn.disabled = true;
    statusEl.textContent = "Requesting microphone…";
    statusEl.className = "tuner-status";

    let PitchDetector;
    try {
        ({ PitchDetector } = await import("https://esm.sh/pitchy@4"));
    } catch (e) {
        statusEl.textContent = "Couldn't load the tuner library";
        toggleBtn.disabled = false;
        return;
    }

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false }
        });
    } catch (e) {
        statusEl.textContent = "Microphone access denied";
        statusEl.className = "tuner-status off";
        toggleBtn.disabled = false;
        return;
    }

    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") await audioCtx.resume();

    const src = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    src.connect(analyser);

    detector = PitchDetector.forFloat32Array(analyser.fftSize);
    buffer = new Float32Array(detector.inputLength);

    // map ±50 cents to half the meter width
    const w = meterEl.getBoundingClientRect().width;
    needleMax = Math.max(70, w / 2 - 34);

    running = true;
    toggleBtn.disabled = false;
    toggleBtn.textContent = "Stop";
    toggleBtn.classList.add("on");
    statusEl.textContent = "Play a string…";
    loop();
}

function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (audioCtx) audioCtx.close();
    audioCtx = analyser = detector = buffer = stream = null;
    toggleBtn.textContent = "Start Tuner";
    toggleBtn.classList.remove("on");
    resetDisplay("Press start, then play a string");
}

function resetDisplay(msg) {
    statusEl.textContent = msg;
    statusEl.className = "tuner-status";
    noteEl.textContent = "—";
    noteEl.className = "tuner-note";
    centsEl.textContent = "";
    smoothCents = 0;
    needleEl.style.transform = "translateX(-50%)";
    needleEl.className = "tuner-needle";
    pegs.forEach(p => p.classList.remove("active"));
}

function moveNeedle() {
    const x = (smoothCents / 50) * needleMax;
    needleEl.style.transform = `translateX(calc(-50% + ${x}px))`;
}

function loop() {
    if (!running) return;
    analyser.getFloatTimeDomainData(buffer);
    const [pitch, clarity] = detector.findPitch(buffer, audioCtx.sampleRate);

    if (clarity > CLARITY_THRESHOLD && pitch > 55 && pitch < 1200) {
        silentFrames = 0;
        const midiFloat = 69 + 12 * Math.log2(pitch / 440);
        const midi = Math.round(midiFloat);
        const cents = (midiFloat - midi) * 100;
        updateDisplay(NOTE_NAMES[((midi % 12) + 12) % 12], cents);
    } else {
        // No clear note: ease the needle back to center; reset after a moment of silence
        silentFrames++;
        smoothCents += (0 - smoothCents) * 0.15;
        moveNeedle();
        if (silentFrames === 25) {
            noteEl.textContent = "—";
            noteEl.className = "tuner-note";
            centsEl.textContent = "";
            needleEl.className = "tuner-needle";
            statusEl.textContent = "Play a string…";
            statusEl.className = "tuner-status";
            pegs.forEach(p => p.classList.remove("active"));
        }
    }
    rafId = requestAnimationFrame(loop);
}

function updateDisplay(name, cents) {
    smoothCents += (cents - smoothCents) * 0.25;
    const shown = Math.round(smoothCents);

    // Show the note in the current tuning's spelling when it matches a string
    // (e.g. "E♭" rather than "D♯" in a half-step-down tuning).
    const pc = PITCH_CLASS[name];
    const targetIdx = currentTuning.notes.findIndex(n => PITCH_CLASS[n] === pc);
    noteEl.textContent = targetIdx >= 0 ? currentTuning.notes[targetIdx] : name;
    centsEl.textContent = (shown > 0 ? "+" : "") + shown + "¢";

    const inTune = Math.abs(smoothCents) <= IN_TUNE_CENTS;
    if (inTune) {
        statusEl.textContent = "IN TUNE";
        statusEl.className = "tuner-status in";
        noteEl.className = "tuner-note in";
        needleEl.className = "tuner-needle in";
    } else if (smoothCents < 0) {
        statusEl.textContent = "FLAT — tune up";
        statusEl.className = "tuner-status off";
        noteEl.className = "tuner-note";
        needleEl.className = "tuner-needle off";
    } else {
        statusEl.textContent = "SHARP — tune down";
        statusEl.className = "tuner-status off";
        noteEl.className = "tuner-note";
        needleEl.className = "tuner-needle off";
    }

    moveNeedle();

    // Light every headstock peg whose target note matches the played pitch class.
    pegs.forEach(p => p.classList.toggle("active", Number(p.dataset.pc) === pc));
}

if (toggleBtn) {
    toggleBtn.addEventListener("click", () => (running ? stop() : start()));

    // Release the microphone when leaving the Tuner tab
    document.querySelectorAll(".nav-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            if (tab.dataset.app !== "tuner" && running) stop();
        });
    });
}
