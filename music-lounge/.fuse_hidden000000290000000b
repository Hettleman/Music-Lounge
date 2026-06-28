// scale.js — Scale Practice page: light up the notes of a chosen scale on the fretboard.
// Display-only: notes are not clickable and make no sound.

import { registerTool } from '../state-store.js';

// Chromatic order (standard, sharps).
const CHROMATIC = ["c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"];

// Pretty labels for display.
const NOTE_LABELS = {
    c: "C", cs: "C♯", d: "D", ds: "D♯", e: "E", f: "F",
    fs: "F♯", g: "G", gs: "G♯", a: "A", as: "A♯", b: "B"
};

// Scale-degree labels by semitone distance from the root (0..11).
const DEGREE_LABELS = ["1", "♭2", "2", "♭3", "3", "4", "♭5", "5", "♭6", "6", "♭7", "7"];

// Open-string notes left-to-right (string 1 = low E ... string 6 = high E),
// matching the fretboard's string dot positions.
const OPEN_NOTES = ["e", "a", "d", "g", "b", "e"];

// Fretboard geometry — must match the note positions in styles.css.
const STRING_LEFT = [13, 35, 57, 79, 101, 123];                 // index 0..5 -> string 1..6
const FRET_TOP = [0, 35, 90, 147, 205, 260, 310, 360, 405,      // index = fret 0..15
                  440, 470, 500, 530, 560, 590, 620];

// Scale definitions — semitone offsets from the root.
const SCALES = {
    major:          { label: "Major (Ionian)",     steps: [0, 2, 4, 5, 7, 9, 11] },
    natural_minor:  { label: "Natural Minor",       steps: [0, 2, 3, 5, 7, 8, 10] },
    major_pent:     { label: "Major Pentatonic",    steps: [0, 2, 4, 7, 9] },
    minor_pent:     { label: "Minor Pentatonic",    steps: [0, 3, 5, 7, 10] },
    blues:          { label: "Blues",               steps: [0, 3, 5, 6, 7, 10] },
    harmonic_minor: { label: "Harmonic Minor",      steps: [0, 2, 3, 5, 7, 8, 11] },
    melodic_minor:  { label: "Melodic Minor",       steps: [0, 2, 3, 5, 7, 9, 11] },
    dorian:         { label: "Dorian",              steps: [0, 2, 3, 5, 7, 9, 10] },
    mixolydian:     { label: "Mixolydian",          steps: [0, 2, 4, 5, 7, 9, 10] },
};

const rootSelect = document.getElementById("sp-root");
const scaleSelect = document.getElementById("sp-scale");
const labelSelect = document.getElementById("sp-label");
const notesLayer = document.querySelector("#scale-practice-app .sp-notes");

// Roots listed starting at E, wrapping through the chromatic scale (E, F, F#, ... D#).
function buildRootOrder() {
    const start = CHROMATIC.indexOf("e");
    const order = [];
    for (let i = 0; i < 12; i++) {
        order.push(CHROMATIC[(start + i) % 12]);
    }
    return order;
}

function populateSelects() {
    // Placeholder option so notes only appear once both are chosen.
    rootSelect.innerHTML = '<option value="" selected disabled>Root…</option>';
    buildRootOrder().forEach(note => {
        const opt = document.createElement("option");
        opt.value = note;
        opt.textContent = NOTE_LABELS[note];
        rootSelect.appendChild(opt);
    });

    scaleSelect.innerHTML = '<option value="" selected disabled>Scale…</option>';
    Object.keys(SCALES).forEach(key => {
        const opt = document.createElement("option");
        opt.value = key;
        opt.textContent = SCALES[key].label;
        scaleSelect.appendChild(opt);
    });
}

// Returns the set of note keys (e.g. {"e","fs",...}) that belong to the scale.
function notesInScale(rootKey, scaleKey) {
    const rootIdx = CHROMATIC.indexOf(rootKey);
    const set = new Set();
    SCALES[scaleKey].steps.forEach(step => {
        set.add(CHROMATIC[(rootIdx + step) % 12]);
    });
    return set;
}

function noteAt(stringIdx, fret) {
    const openIdx = CHROMATIC.indexOf(OPEN_NOTES[stringIdx]);
    return CHROMATIC[(openIdx + fret) % 12];
}

function render() {
    notesLayer.innerHTML = "";

    const rootKey = rootSelect.value;
    const scaleKey = scaleSelect.value;
    if (!rootKey || !scaleKey) return;

    const scaleSet = notesInScale(rootKey, scaleKey);
    const useDegrees = labelSelect.value === "degrees";
    const rootIdx = CHROMATIC.indexOf(rootKey);

    for (let s = 0; s < STRING_LEFT.length; s++) {
        for (let fret = 0; fret < FRET_TOP.length; fret++) {
            const note = noteAt(s, fret);
            if (!scaleSet.has(note)) continue;

            const dot = document.createElement("span");
            dot.className = "sp-note" + (note === rootKey ? " sp-root" : "");
            dot.style.left = STRING_LEFT[s] + "px";
            dot.style.top = FRET_TOP[fret] + "px";
            const semitones = (CHROMATIC.indexOf(note) - rootIdx + 12) % 12;
            dot.textContent = useDegrees ? DEGREE_LABELS[semitones] : NOTE_LABELS[note];
            notesLayer.appendChild(dot);
        }
    }
}

if (rootSelect && scaleSelect && labelSelect && notesLayer) {
    populateSelects();
    rootSelect.addEventListener("change", render);
    scaleSelect.addEventListener("change", render);
    labelSelect.addEventListener("change", render);

    // Preserve the chosen scale across a sign-in page reload. Each value is only
    // applied if it's still a valid <option>, so a stale snapshot can't inject
    // anything the dropdowns don't already offer.
    const setIfValid = (sel, val) => {
        if (val && [...sel.options].some(o => o.value === val)) sel.value = val;
    };
    registerTool("scale", {
        capture: () => ({ root: rootSelect.value, scale: scaleSelect.value, label: labelSelect.value }),
        restore: (s) => {
            if (!s || typeof s !== "object") return;
            setIfValid(rootSelect, s.root);
            setIfValid(scaleSelect, s.scale);
            setIfValid(labelSelect, s.label);
            render();
        },
    });
}
