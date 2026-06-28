// tuner.js - Guitar tuner. Pitch detection via the pitchy library (loaded on demand).

import { supabase } from "../supabase.js";
import { listTunings, saveTuning, updateTuning, renameTuning, deleteTuning } from "../db.js";
import { registerTool } from "../state-store.js";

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
        if (label == null) return;           // guard against short/odd saved data
        const span = peg.querySelector("span");
        if (span) span.textContent = label;  // textContent → user data stays inert
        peg.dataset.pc = String(PITCH_CLASS[label] ?? "");
        peg.classList.remove("active");
    });
}

// ---------------- Custom / saved tunings ----------------
// Per-user, persisted through Supabase Row Level Security (db.js +
// supabase/migrations/0001_saved_features.sql). The dropdown lives behind the
// members-only gate, but RLS is the real boundary: every read/write is scoped to
// auth.uid(), so no one can see or change another user's tunings. Saved names
// and notes are only ever written to the DOM via textContent.

// Notes offered in the editor. Every entry is a valid PITCH_CLASS key, so this
// fixed allow-list doubles as the client-side validation for saved tunings.
const EDITOR_NOTES = ["C", "C♯", "D♭", "D", "D♯", "E♭", "E", "F", "F♯", "G♭", "G", "G♯", "A♭", "A", "A♯", "B♭", "B"];
const STRING_LABELS = ["6 (low)", "5", "4", "3", "2", "1 (high)"];
const STRING_COUNT = 6;

let savedTunings = [];                 // [{ id, name, notes }]
let lastSelectedValue = "preset:standard";

const tuningDeleteBtn = document.getElementById("tuner-tuning-delete");
const tuningRenameBtn = document.getElementById("tuner-tuning-rename");
const editor          = document.getElementById("tuner-editor");
const editStringsEl   = document.getElementById("tuner-edit-strings");
const editNameEl      = document.getElementById("tuner-edit-name");
const editMsgEl       = document.getElementById("tuner-edit-msg");
const editSaveBtn     = document.getElementById("tuner-edit-save");
const editCancelBtn   = document.getElementById("tuner-edit-cancel");

function tuningFromValue(value) {
    if (value.startsWith("preset:")) return TUNINGS.find(t => t.id === value.slice(7)) || null;
    if (value.startsWith("saved:"))  return savedTunings.find(t => t.id === value.slice(6)) || null;
    return null;
}

function updateDeleteBtn() {
    const isSaved = tuningSelect.value.startsWith("saved:");
    if (tuningDeleteBtn) tuningDeleteBtn.classList.toggle("hidden", !isSaved);
    if (tuningRenameBtn) tuningRenameBtn.classList.toggle("hidden", !isSaved);
}

// Rebuild the dropdown: Presets group, My Tunings group (if any), then “New…”.
function populateSelect() {
    tuningSelect.textContent = "";

    const presetGroup = document.createElement("optgroup");
    presetGroup.label = "Presets";
    TUNINGS.forEach(t => {
        const opt = document.createElement("option");
        opt.value = "preset:" + t.id;
        opt.textContent = t.name;
        presetGroup.appendChild(opt);
    });
    tuningSelect.appendChild(presetGroup);

    if (savedTunings.length) {
        const savedGroup = document.createElement("optgroup");
        savedGroup.label = "My Tunings";
        savedTunings.forEach(t => {
            const opt = document.createElement("option");
            opt.value = "saved:" + t.id;
            opt.textContent = t.name;   // user text → textContent (XSS-safe)
            savedGroup.appendChild(opt);
        });
        tuningSelect.appendChild(savedGroup);
    }

    const newOpt = document.createElement("option");
    newOpt.value = "__new__";
    newOpt.textContent = "＋ New custom tuning…";
    tuningSelect.appendChild(newOpt);

    const exists = [...tuningSelect.options].some(o => o.value === lastSelectedValue);
    if (!exists) lastSelectedValue = "preset:standard";
    tuningSelect.value = lastSelectedValue;
    updateDeleteBtn();
}

// Build the six string note-pickers once.
function buildEditorStrings() {
    editStringsEl.textContent = "";
    for (let i = 0; i < STRING_COUNT; i++) {
        const row = document.createElement("label");
        row.className = "tuner-edit-string";
        const lab = document.createElement("span");
        lab.textContent = STRING_LABELS[i];
        const sel = document.createElement("select");
        sel.className = "tuner-edit-note";
        sel.dataset.index = String(i);
        sel.setAttribute("aria-label", "String " + STRING_LABELS[i] + " note");
        EDITOR_NOTES.forEach(n => {
            const o = document.createElement("option");
            o.value = n;
            o.textContent = n;
            sel.appendChild(o);
        });
        row.append(lab, sel);
        editStringsEl.appendChild(row);
    }
}

function setEditMsg(text, isError = false) {
    editMsgEl.textContent = text;
    editMsgEl.classList.toggle("error", isError);
}

function openEditor() {
    const base = tuningFromValue(lastSelectedValue) || TUNINGS[0];
    editStringsEl.querySelectorAll(".tuner-edit-note").forEach((sel, i) => {
        const note = base.notes[i];
        sel.value = EDITOR_NOTES.includes(note) ? note : "E";
    });
    editNameEl.value = "";
    setEditMsg("");
    editor.classList.remove("hidden");
    editNameEl.focus();
}

function closeEditor() {
    editor.classList.add("hidden");
    setEditMsg("");
}

async function refreshSavedTunings() {
    try { savedTunings = await listTunings(); }
    catch { savedTunings = []; }
    populateSelect();
}

// Update the in-memory list from a row returned by an insert/update, so we
// never re-fetch the whole list after a mutation. Kept sorted newest-first to
// match the server's order().
function upsertLocalTuning(row) {
    const i = savedTunings.findIndex(t => t.id === row.id);
    if (i >= 0) savedTunings[i] = { ...savedTunings[i], ...row };
    else savedTunings.push(row);
    savedTunings.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
}

async function saveCustomTuning() {
    const name = editNameEl.value.trim();
    if (!name) { setEditMsg("Name your tuning first.", true); editNameEl.focus(); return; }
    const notes = [...editStringsEl.querySelectorAll(".tuner-edit-note")].map(s => s.value);
    // Defense in depth: every note must be in the allow-list (the DB also caps
    // count and size). Guards against a tampered <option> sneaking bad data in.
    if (notes.length !== STRING_COUNT || !notes.every(n => EDITOR_NOTES.includes(n))) {
        setEditMsg("Pick a valid note for each string.", true);
        return;
    }
    // Overwrite a same-named tuning rather than stacking duplicates.
    const existing = savedTunings.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing && !window.confirm(`A tuning called “${existing.name}” already exists. Overwrite it?`)) {
        setEditMsg("Save cancelled.");
        return;
    }
    setEditMsg("Saving…");
    editSaveBtn.disabled = true;
    try {
        const row = existing
            ? await updateTuning(existing.id, name, notes)
            : await saveTuning(name, notes);
        upsertLocalTuning(row);
        lastSelectedValue = "saved:" + row.id;
        populateSelect();
        tuningSelect.value = lastSelectedValue;
        applyTuning({ name: row.name, notes: row.notes });
        updateDeleteBtn();
        closeEditor();
    } catch (err) {
        setEditMsg(err.message || "Could not save the tuning.", true);
    } finally {
        editSaveBtn.disabled = false;
    }
}

async function renameSavedTuning() {
    if (!tuningSelect.value.startsWith("saved:")) return;
    const id = tuningSelect.value.slice(6);
    const entry = savedTunings.find(t => t.id === id);
    if (!entry) return;
    const next = window.prompt("Rename tuning to:", entry.name);
    if (next === null) return;                      // cancelled
    const name = next.trim();
    if (!name || name === entry.name) return;
    const clash = savedTunings.find(t => t.id !== id && t.name.toLowerCase() === name.toLowerCase());
    if (clash && !window.confirm(`A tuning called “${clash.name}” already exists. Use this name anyway?`)) return;
    try {
        const row = await renameTuning(id, name);  // name only - notes untouched
        upsertLocalTuning(row);
        lastSelectedValue = "saved:" + id;
        populateSelect();
    } catch (err) {
        window.alert(err.message || "Could not rename that tuning.");
    }
}

async function deleteSavedTuning() {
    if (!tuningSelect.value.startsWith("saved:")) return;
    const id = tuningSelect.value.slice(6);
    const entry = savedTunings.find(t => t.id === id);
    if (!entry) return;
    if (!window.confirm(`Delete custom tuning “${entry.name}”?`)) return;
    try {
        await deleteTuning(id);
        savedTunings = savedTunings.filter(t => t.id !== id);
        lastSelectedValue = "preset:standard";
        populateSelect();
        applyTuning(TUNINGS[0]);
    } catch (err) {
        window.alert(err.message || "Could not delete that tuning.");
    }
}

if (tuningSelect) {
    buildEditorStrings();
    populateSelect();
    applyTuning(TUNINGS[0]);   // default: Standard

    tuningSelect.addEventListener("change", () => {
        const value = tuningSelect.value;
        if (value === "__new__") {
            openEditor();
            tuningSelect.value = lastSelectedValue;   // don't leave the box on “New…”
            updateDeleteBtn();
            return;
        }
        const tuning = tuningFromValue(value);
        if (tuning) {
            lastSelectedValue = value;
            applyTuning(tuning);
        }
        updateDeleteBtn();
    });

    if (tuningDeleteBtn) tuningDeleteBtn.addEventListener("click", deleteSavedTuning);
    if (tuningRenameBtn) tuningRenameBtn.addEventListener("click", renameSavedTuning);
    if (editSaveBtn)     editSaveBtn.addEventListener("click", saveCustomTuning);
    if (editCancelBtn)   editCancelBtn.addEventListener("click", closeEditor);

    // Preserve the selected tuning across a sign-in page reload. We also stash
    // the six note names so the headstock is relabeled immediately on restore,
    // even before a saved (custom) tuning has been re-fetched from the DB; if
    // the value is a "saved:" id, populateSelect() reselects it once the user's
    // tunings load. Notes are only applied if every one is a known pitch class.
    registerTool("tuner", {
        capture: () => ({ value: lastSelectedValue, notes: currentTuning?.notes || null }),
        restore: (s) => {
            if (!s || typeof s !== "object") return;
            if (typeof s.value === "string") lastSelectedValue = s.value;
            const notesOk = Array.isArray(s.notes) && s.notes.length === STRING_COUNT
                && s.notes.every(n => n in PITCH_CLASS);
            if (notesOk) {
                applyTuning({ name: "", notes: s.notes });
            } else {
                const t = tuningFromValue(lastSelectedValue);
                if (t) applyTuning(t);
            }
            if ([...tuningSelect.options].some(o => o.value === lastSelectedValue)) {
                tuningSelect.value = lastSelectedValue;
                updateDeleteBtn();
            }
        },
    });

    // Load the signed-in user's tunings on every auth change. supabase-js emits
    // an INITIAL_SESSION event on startup, so this also covers the initial load
    // - no separate getSession() fetch needed (avoids a duplicate list query on
    // every page load).
    supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
            refreshSavedTunings();
        } else {
            savedTunings = [];
            if (lastSelectedValue.startsWith("saved:")) {
                lastSelectedValue = "preset:standard";
                applyTuning(TUNINGS[0]);
            }
            populateSelect();
            closeEditor();
        }
    });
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
        ({ PitchDetector } = await import("pitchy"));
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
    noteEl.textContent = "-";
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
            noteEl.textContent = "-";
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
        statusEl.textContent = "FLAT - tune up";
        statusEl.className = "tuner-status off";
        noteEl.className = "tuner-note";
        needleEl.className = "tuner-needle off";
    } else {
        statusEl.textContent = "SHARP - tune down";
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
