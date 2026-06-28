import { updateUsersNotes, displayChord, clearCapoNotes, getUserNote, setCapoState, setCapoFret, isStringMuted } from './script.js';

const box = document.getElementById('capo');
const fretboard = document.querySelector('.fretboard');

let isDragging = false;
let startX = 0;
let startY = 0;
let startWidth = 0;
let startLeft = 0;
let startTop = 0;

const capoOneNotes = ["F", "AS", "DS", "GS", "C", "F"];
const capoTwoNotes = ["FS", "B", "E", "A", "CS", "FS"];
const capoThreeNotes = ["G", "C", "F", "AS", "D", "G"];
const capoFourNotes = ["GS", "CS", "FS", "B", "DS", "GS"];
const capoFiveNotes = ["A", "D", "G", "C", "E", "A"];
const capoSixNotes = ["AS", "DS", "GS", "CS", "F", "AS"];
const capoSevenNotes = ["B", "E", "A", "D", "FS", "B"];
const capoEightNotes = ["C", "F", "AS", "DS", "G", "C"];
const capoNineNotes = ["CS", "FS", "B", "E", "GS", "CS"];
const capoTenNotes = ["D", "G", "C", "F", "A", "D"];
const capoElevenNotes = ["DS", "GS", "CS", "FS", "AS", "DS"];

const capoTwelveNotes = ["E", "A", "D", "G", "B", "E"];

const capoNotesMap = {
  1: capoOneNotes,
  2: capoTwoNotes,
  3: capoThreeNotes,
  4: capoFourNotes,
  5: capoFiveNotes,
  6: capoSixNotes,
  7: capoSevenNotes,
  8: capoEightNotes,
  9: capoNineNotes,
  10: capoTenNotes,
  11: capoElevenNotes,
  12: capoTwelveNotes,
  13: capoOneNotes,
  14: capoTwoNotes,
  15: capoThreeNotes,
};

function getFretNumberFromTop(top) {
  if (top <= 48) return 1;
  if (top <= 105) return 2;
  if (top <= 162) return 3;
  if (top <= 219) return 4;
  if (top <= 267) return 5;
  if (top <= 314) return 6;
  if (top <= 361) return 7;
  if (top <= 399) return 8;
  if (top <= 428) return 9;
  if (top <= 456) return 10;
  if (top <= 485) return 11;
  if (top <= 513) return 12;
  if (top <= 542) return 13;
  if (top <= 570) return 14;
  if (top <= 590) return 15;
  return null;
}

function getTouchedStringsByWidth(width) {
  if (width < 41) return [];
  if (width < 63) return [6];
  if (width < 85) return [6, 5];
  if (width < 107) return [6, 5, 4];
  if (width < 129) return [6, 5, 4, 3];
  if (width < 151) return [6, 5, 4, 3, 2];
  return [6, 5, 4, 3, 2, 1];
}

// Drag logic is shared between mouse (desktop) and touch (mobile) via these
// helpers, so the desktop behavior is identical — touch just feeds the same
// functions the finger's coordinates.
function beginDrag(clientX, clientY) {
  isDragging = true;
  startX = clientX;
  startY = clientY;
  startWidth = box.offsetWidth;
  startLeft = box.offsetLeft;
  startTop = box.offsetTop;
  document.body.style.userSelect = 'none';
}

function endDrag() {
  isDragging = false;
  document.body.style.userSelect = '';
}

function moveDrag(clientX, clientY) {
  if (!isDragging) return;

  const deltaX = clientX - startX;
  const deltaY = clientY - startY;

  const newWidth = startWidth - deltaX;
  const newLeft = startLeft + deltaX;
  const newTop = startTop + deltaY;

  if (newWidth > 15 && newWidth < 191) {
    box.style.width = newWidth + 'px';
    box.style.left = newLeft + 'px';
  }

  const minTop = 35;
  const maxTop = 620;
  const clampedTop = Math.min(Math.max(newTop, minTop), maxTop);
  box.style.top = clampedTop + 'px';

  const capoRect = box.getBoundingClientRect();
  const fretboardRect = fretboard.getBoundingClientRect();
  const capoTopRelativeToFretboard = capoRect.top - fretboardRect.top;

  const fretNumber = getFretNumberFromTop(capoTopRelativeToFretboard);
  const touchedStrings = getTouchedStringsByWidth(newWidth);
  const notes = capoNotesMap[fretNumber];

  clearCapoNotes();

  // Track which notes the capo covers (regardless of user overrides)
  const newCapoState = {};
  if (notes && touchedStrings.length > 0) {
    touchedStrings.forEach((stringNumber) => {
      if (notes[stringNumber - 1]) {
        newCapoState[String(stringNumber)] = notes[stringNumber - 1].toLowerCase();
      }
    });
  }
  setCapoState(newCapoState);
  setCapoFret((notes && touchedStrings.length > 0) ? fretNumber : null);

  if (notes && touchedStrings.length > 0) {
    touchedStrings.forEach((stringNumber) => {
      const userNote = getUserNote(String(stringNumber));
      const userFret = userNote ? userNote.fret : null;

      // Skip muted strings
      if (isStringMuted(String(stringNumber))) return;

      // If user has a note selected below the capo (higher fret number), keep it
      if (userFret !== null && userFret > fretNumber) return;

      // If capo is hitting or passing a user-selected note, deselect it visually
      if (userNote) {
        const elements = document.getElementsByClassName(userNote.note);
        for (let el of elements) {
          if (el.getAttribute('data-string') === String(stringNumber)) {
            el.style.backgroundColor = "silver";
          }
        }
      }

      const note = notes[stringNumber - 1];
      const displayBox = document.querySelector(`.String-${stringNumber}-Note`);

      if (displayBox) {
        displayBox.textContent = note;
      }

      updateUsersNotes(note.toLowerCase(), String(stringNumber), "capo");
    });
  }
}

// Mouse (desktop) — unchanged behavior, routed through the shared helpers.
box.addEventListener('mousedown', (e) => beginDrag(e.clientX, e.clientY));
document.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
document.addEventListener('mouseup', endDrag);

// Touch (mobile) — mirrors the mouse drag. preventDefault during an active
// drag stops the page scrolling out from under the capo.
box.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  if (t) beginDrag(t.clientX, t.clientY);
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!isDragging) return;
  const t = e.touches[0];
  if (!t) return;
  e.preventDefault();
  moveDrag(t.clientX, t.clientY);
}, { passive: false });
document.addEventListener('touchend', endDrag);
document.addEventListener('touchcancel', endDrag);