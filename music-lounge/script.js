import * as chords from './chords.js';
import { playNote, playStrum } from './audio.js';
import { registerTool } from '../state-store.js';
var chromaticScale = ["a", "as", "b", "c", "cs", "d", "ds", "e", "f", "fs", "g", "gs"];
const defaultOpenNotes = {
    "1": "e",
    "2": "a",
    "3": "d",
    "4": "g",
    "5": "b",
    "6": "e"
};
let usersNotes = [];
let capoState = {}; // { stringNum: note } for strings currently under the capo
let capoFret = null; // current capo fret number, or null if not on any strings
let mutedStrings = new Set();

export function setCapoState(state) {
    capoState = state;
}

export function setCapoFret(fret) {
    capoFret = fret;
}

export function isStringMuted(stringNum) {
    return mutedStrings.has(stringNum);
}
let chordObject = {
    usersNotes: [],
    root: "",
    mood: "",
    chordLength: 0
};
let chordLabelText = document.getElementById("chord-label-text");
let String1Note = document.querySelector('.String-1-Note');
let String2Note = document.querySelector('.String-2-Note');
let String3Note = document.querySelector('.String-3-Note');
let String4Note = document.querySelector('.String-4-Note');
let String5Note = document.querySelector('.String-5-Note');
let String6Note = document.querySelector('.String-6-Note');

function getFretFromNoteTop(top) {
    if (top < 18) return 0;
    if (top < 63) return 1;
    if (top < 119) return 2;
    if (top < 176) return 3;
    if (top < 233) return 4;
    if (top < 285) return 5;
    if (top < 335) return 6;
    if (top < 383) return 7;
    if (top < 423) return 8;
    if (top < 455) return 9;
    if (top < 485) return 10;
    if (top < 515) return 11;
    if (top < 545) return 12;
    if (top < 575) return 13;
    if (top < 605) return 14;
    return 15;
}

export function getUserNote(stringNum) {
    return usersNotes.find(n => n.string === stringNum && n.source === "user") || null;
}

function toggleMute(stringNum) {
    const btn = document.querySelector(`.mute-btn[data-string="${stringNum}"]`);
    const displayBox = document.querySelector(`.String-${stringNum}-Note`);

    if (mutedStrings.has(stringNum)) {
        // Unmute — restore capo or open note
        mutedStrings.delete(stringNum);
        if (btn) btn.classList.remove('muted');
        const capoNote = capoState[stringNum];
        const note = capoNote ? capoNote : defaultOpenNotes[stringNum];
        const source = capoNote ? "capo" : "default";
        if (displayBox) displayBox.textContent = note.toUpperCase();
        updateUsersNotes(note, stringNum, source);
    } else {
        // Mute — deselect any user note visually, clear display, remove from usersNotes
        const existingNote = usersNotes.find(n => n.string === stringNum && n.source === "user");
        if (existingNote) {
            const elements = document.getElementsByClassName(existingNote.note);
            for (let el of elements) {
                if (el.getAttribute('data-string') === stringNum) {
                    el.style.backgroundColor = "silver";
                    el.classList.remove('note-active');
                }
            }
        }
        mutedStrings.add(stringNum);
        if (btn) btn.classList.add('muted');
        if (displayBox) displayBox.textContent = "";
        usersNotes = usersNotes.filter(n => n.string !== stringNum);
    }
}

function createEventListeners() {
    for (let i = 0; i < chromaticScale.length; i++) {
        let currentNoteName = chromaticScale[i];
        let currentNoteGroup = document.getElementsByClassName(currentNoteName);

        for (let j = 0; j < currentNoteGroup.length; j++) {
            currentNoteGroup[j].addEventListener('click', function () {
                const stringNum = currentNoteGroup[j].getAttribute('data-string');
                const fret = getFretFromNoteTop(currentNoteGroup[j].offsetTop);

                // Block clicks at or above the capo fret on capo-covered strings
                if (capoFret !== null && capoState[stringNum] && fret <= capoFret) {
                    return;
                }

                // If string is muted, clicking a note unmutes it first
                if (mutedStrings.has(stringNum)) {
                    mutedStrings.delete(stringNum);
                    const btn = document.querySelector(`.mute-btn[data-string="${stringNum}"]`);
                    if (btn) btn.classList.remove('muted');
                }

                // Check if the clicked note is already selected (by the user, not a default/capo entry)
                let existingNote = usersNotes.find(n => n.string === stringNum && n.note === currentNoteName && n.source === 'user');

                if (existingNote) {
                    currentNoteGroup[j].style.backgroundColor = "silver";
                    currentNoteGroup[j].classList.remove('note-active');
                
                    // Remove the clicked note
                    usersNotes = usersNotes.filter(n => !(n.string === stringNum && n.note === currentNoteName));
                
                    // Look for capo note (in usersNotes or capoState), or revert to default
                    const fallbackCapo = usersNotes.find(n => n.string === stringNum && n.source === "capo");
                    const capoStatNote = capoState[stringNum];
                    const fallbackNote = fallbackCapo
                        ? fallbackCapo.note
                        : capoStatNote
                            ? capoStatNote
                            : defaultOpenNotes[stringNum];

                    const fallbackSource = (fallbackCapo || capoStatNote) ? "capo" : "default";
                
                    // Update display
                    const displayBox = document.querySelector(`.String-${stringNum}-Note`);
                    if (displayBox) {
                        displayBox.textContent = fallbackNote.toUpperCase();
                    }
                
                    // Add it back as original note
                    updateUsersNotes(fallbackNote, stringNum, fallbackSource);
                    return;
                }
                
                

                // Play the note audio (only on selection, not deselection)
                playNote(stringNum, fret);

                // Deselect any previous note on the same string
                let oldNote = usersNotes.find(n => n.string === stringNum);
                if (oldNote) {
                    let oldElements = document.getElementsByClassName(oldNote.note);
                    for (let k = 0; k < oldElements.length; k++) {
                        if (oldElements[k].getAttribute('data-string') === stringNum) {
                            oldElements[k].style.backgroundColor = "silver";
                            oldElements[k].classList.remove('note-active');
                        }
                    }
                }

                // Highlight the newly selected note
                currentNoteGroup[j].style.backgroundColor = "#ffaa00";
                currentNoteGroup[j].classList.add('note-active');

                // Update display box
                const displayBox = document.querySelector(`.String-${stringNum}-Note`);
                if (displayBox) {
                    displayBox.textContent = currentNoteName.toUpperCase();
                }

                // Update usersNotes
                updateUsersNotes(currentNoteName, stringNum, "user", fret);
            });
        }
    }
}


export function clearCapoNotes() {
    // Remove only capo-sourced notes
    usersNotes = usersNotes.filter(n => n.source !== "capo");

    // Restore open string defaults for any string with no note
    for (let i = 1; i <= 6; i++) {
        const strNum = String(i);
        const hasNote = usersNotes.find(n => n.string === strNum);
        if (!hasNote && !mutedStrings.has(strNum)) {
            const defaultNote = defaultOpenNotes[strNum];
            const box = document.querySelector(`.String-${strNum}-Note`);
            if (box) box.textContent = defaultNote.toUpperCase();
            updateUsersNotes(defaultNote, strNum, "default");
        }
    }
}

export function updateUsersNotes(note, stringNum, source = "user", fret = null) {
    // Remove old note on this string, if any
    usersNotes = usersNotes.filter(n => n.string !== stringNum);

    let newNote = {
        note: note,
        string: stringNum,
        fret: fret,
        source: source
    };

    usersNotes.push(newNote);
}



export function displayChord() {
    const result = chords.findChord(usersNotes);
    chordLabelText.textContent = result.label;
}

// Initialize usersNotes with all open string defaults on load
for (let i = 1; i <= 6; i++) {
    const s = String(i);
    updateUsersNotes(defaultOpenNotes[s], s, 'default', 0);
}

createEventListeners();

document.querySelectorAll('.mute-btn').forEach(btn => {
    btn.addEventListener('click', function () {
        toggleMute(btn.getAttribute('data-string'));
    });
});

document.querySelector('.strum').addEventListener('click', function () {
    displayChord();
    playStrum(usersNotes);
});

function resetBoard() {
    // Deselect all highlighted user note dots
    usersNotes.forEach(n => {
        if (n.source === 'user') {
            const elements = document.getElementsByClassName(n.note);
            for (let el of elements) {
                if (el.getAttribute('data-string') === n.string) {
                    el.style.backgroundColor = 'silver';
                    el.classList.remove('note-active');
                }
            }
        }
    });

    // Unmute all strings
    mutedStrings.forEach(s => {
        const btn = document.querySelector(`.mute-btn[data-string="${s}"]`);
        if (btn) btn.classList.remove('muted');
    });
    mutedStrings.clear();

    // Reset capo state
    capoState = {};
    capoFret = null;

    // Reset capo element to initial position
    const capoEl = document.getElementById('capo');
    if (capoEl) {
        capoEl.style.left = '158px';
        capoEl.style.top = '35px';
        capoEl.style.width = '15px';
    }

    // Reset usersNotes and displays to open strings
    usersNotes = [];
    for (let i = 1; i <= 6; i++) {
        const s = String(i);
        const note = defaultOpenNotes[s];
        const box = document.querySelector(`.String-${s}-Note`);
        if (box) box.textContent = note.toUpperCase();
        updateUsersNotes(note, s, 'default');
    }

    // Clear chord display
    chordLabelText.textContent = '';
}

document.querySelector('.clear-btn').addEventListener('click', resetBoard);

// ===== State capture / restore (used to survive a sign-in page reload) =====
// Snapshot only the user's choices; the open-string defaults are rebuilt on
// restore. See state-store.js for the (unchanged) security model.
function captureBoardState() {
    return {
        notes: usersNotes
            .filter(n => n.source === 'user')
            .map(n => ({ string: n.string, note: n.note, fret: n.fret })),
        muted: [...mutedStrings],
        capoState: { ...capoState },
        capoFret,
        capo: (() => {
            const el = document.getElementById('capo');
            return el ? { left: el.style.left, top: el.style.top, width: el.style.width } : null;
        })(),
    };
}

function restoreBoardState(s) {
    if (!s || typeof s !== 'object') return;
    resetBoard();

    // Capo element position (cosmetic — keeps the silver bar where it was).
    const el = document.getElementById('capo');
    if (el && s.capo && typeof s.capo === 'object') {
        if (s.capo.left)  el.style.left = s.capo.left;
        if (s.capo.top)   el.style.top = s.capo.top;
        if (s.capo.width) el.style.width = s.capo.width;
    }

    // Capo logical state + apply the capo's notes to the strings it covers.
    capoState = (s.capoState && typeof s.capoState === 'object') ? { ...s.capoState } : {};
    capoFret = (typeof s.capoFret === 'number') ? s.capoFret : null;
    for (const [strNum, note] of Object.entries(capoState)) {
        if (!chromaticScale.includes(String(note).toLowerCase())) continue;  // allow-list
        const box = document.querySelector(`.String-${strNum}-Note`);
        if (box) box.textContent = String(note).toUpperCase();
        updateUsersNotes(String(note).toLowerCase(), strNum, 'capo');
    }

    // Muted strings.
    (Array.isArray(s.muted) ? s.muted : []).forEach(raw => {
        const strNum = String(raw);
        if (!['1', '2', '3', '4', '5', '6'].includes(strNum)) return;
        if (mutedStrings.has(strNum)) return;
        mutedStrings.add(strNum);
        const btn = document.querySelector(`.mute-btn[data-string="${strNum}"]`);
        if (btn) btn.classList.add('muted');
        const box = document.querySelector(`.String-${strNum}-Note`);
        if (box) box.textContent = '';
        usersNotes = usersNotes.filter(n => n.string !== strNum);
    });

    // User-selected notes (only notes from the fixed chromatic allow-list).
    (Array.isArray(s.notes) ? s.notes : []).forEach(item => {
        if (!item || typeof item !== 'object') return;
        const strNum = String(item.string);
        const note = String(item.note).toLowerCase();
        if (!['1', '2', '3', '4', '5', '6'].includes(strNum)) return;
        if (!chromaticScale.includes(note)) return;
        if (mutedStrings.has(strNum)) return;

        const elements = document.getElementsByClassName(note);
        for (let dot of elements) {
            if (dot.getAttribute('data-string') === strNum) {
                dot.style.backgroundColor = '#ffaa00';
                dot.classList.add('note-active');
            }
        }
        const box = document.querySelector(`.String-${strNum}-Note`);
        if (box) box.textContent = note.toUpperCase();
        updateUsersNotes(note, strNum, 'user', typeof item.fret === 'number' ? item.fret : null);
    });
}

registerTool('fretboard', { capture: captureBoardState, restore: restoreBoardState });


/////////// capo.js ///////////