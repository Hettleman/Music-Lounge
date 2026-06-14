// audio.js — Acoustic + Electric guitar samplers
import * as Tone from 'https://esm.sh/tone@14.7.77';

// Open string MIDI notes (standard tuning)
const OPEN_STRING_MIDI = {
    "1": 40, // E2
    "2": 45, // A2
    "3": 50, // D3
    "4": 55, // G3
    "5": 59, // B3
    "6": 64  // E4
};

const CHROMATIC = ["c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"];

// ── Acoustic sampler (CDN samples) ──────────────────────────────
const acousticSampler = new Tone.Sampler({
    urls: {
        "E2": "E2.mp3", "A2": "A2.mp3", "D3": "D3.mp3",
        "G3": "G3.mp3", "B3": "B3.mp3", "E4": "E4.mp3",
        "G4": "G4.mp3", "A4": "A4.mp3",
    },
    baseUrl: "https://nbrosowsky.github.io/tonejs-instruments/samples/guitar-acoustic/",
    onload: () => console.log("Acoustic samples loaded ✓"),
    onerror: (err) => console.error("Acoustic load error:", err),
}).toDestination();

// ── Electric sampler (your recordings) ──────────────────────────
const electricSampler = new Tone.Sampler({
    urls: {
        "A2": "A2.wav",  "A3": "A3.wav",  "A4": "A4.wav",
        "A#2": "As2.wav","A#3": "As3.wav","A#4": "As4.wav",
        "B2": "B2.wav",  "B3": "B3.wav",  "B4": "B4.wav",
        "C3": "C3.wav",  "C4": "C4.wav",  "C5": "C5.wav",
        "C#3": "Cs3.wav","C#4": "Cs4.wav","C#5": "Cs5.wav",
        "D3": "D3.wav",  "D4": "D4.wav",  "D5": "D5.wav",
        "D#3": "Ds3.wav","D#4": "Ds4.wav","D#5": "Ds5.wav",
        "E2": "E2.wav",  "E3": "E3.wav",  "E4": "E4.wav",  "E5": "E5.wav",
        "F2": "F2.wav",  "F3": "F3.wav",  "F4": "F4.wav",  "F5": "F5.wav",
        "F#2": "Fs2.wav","F#3": "Fs3.wav","F#4": "Fs4.wav","F#5": "Fs5.wav",
        "G2": "G2.wav",  "G3": "G3.wav",  "G4": "G4.wav",  "G5": "G5.wav",
        "G#2": "Gs2.wav","G#3": "Gs3.wav","G#4": "Gs4.wav",
    },
    baseUrl: "/samples/electric/",
    onload: () => console.log("Electric samples loaded ✓"),
    onerror: (err) => console.error("Electric load error:", err),
}).toDestination();

// ── Mode state ───────────────────────────────────────────────────
let currentMode = 'acoustic';

export function setGuitarMode(mode) {
    currentMode = mode;
}

// ── Helpers ──────────────────────────────────────────────────────
function midiToNote(midi) {
    const names = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
    return names[midi % 12] + (Math.floor(midi / 12) - 1);
}

function noteObjToMidi(noteObj) {
    const openMidi = OPEN_STRING_MIDI[String(noteObj.string)];
    if (noteObj.fret !== null && noteObj.fret !== undefined) {
        return openMidi + noteObj.fret;
    }
    const noteIdx = CHROMATIC.indexOf(noteObj.note.toLowerCase());
    const openIdx = openMidi % 12;
    let semitones = noteIdx - openIdx;
    if (semitones < 0) semitones += 12;
    return openMidi + semitones;
}

function activeSampler() {
    return currentMode === 'electric' ? electricSampler : acousticSampler;
}

// ── Public API ───────────────────────────────────────────────────
export async function playNote(stringNum, fret) {
    await Tone.start();
    const midi = OPEN_STRING_MIDI[String(stringNum)] + fret;
    activeSampler().triggerAttackRelease(midiToNote(midi), "2n");
}

export async function playStrum(usersNotes) {
    await Tone.start();
    const now = Tone.now();
    const sorted = [...usersNotes].sort((a, b) => parseInt(a.string) - parseInt(b.string));
    sorted.forEach((noteObj, i) => {
        const midi = noteObjToMidi(noteObj);
        activeSampler().triggerAttackRelease(midiToNote(midi), "2n", now + i * 0.05);
    });
}
