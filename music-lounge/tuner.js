// tuner.js — Guitar tuner. Pitch detection via the pitchy library (loaded on demand).

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const IN_TUNE_CENTS = 5;          // within ±5 cents counts as "in tune"
const CLARITY_THRESHOLD = 0.92;   // pitchy clarity needed to trust a reading

const toggleBtn = document.getElementById("tuner-toggle");
const statusEl  = document.getElementById("tuner-status");
const noteEl    = document.getElementById("tuner-note");
const centsEl   = document.getElementById("tuner-cents");
const needleEl  = document.getElementById("tuner-needle");
const meterEl   = document.querySelector("#tuner-app .tuner-meter");
const pegs      = [...document.querySelectorAll("#tuner-app .tuner-peg")];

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

    noteEl.textContent = name;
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

    // Light up the matching headstock peg (naturals only — guitar strings are all naturals)
    const isNatural = name.length === 1;
    const letter = name[0].toLowerCase();
    pegs.forEach(p => p.classList.toggle("active", isNatural && p.dataset.note === letter));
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
