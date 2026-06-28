/**
 * Pedal - a pedal instance on the board: DOM (name, LED, knobs, remove
 * button, footswitch) + its AudioWorkletNode. Knobs write straight to the
 * node's AudioParams; the LED/footswitch toggles the `bypass` param.
 */
import { KnobControl } from './KnobControl.js';

const fmt1 = (v) => v.toFixed(1);
const fmtPct = (v) => `${Math.round(v * 100)}%`;
const fmtMs = (v) => `${Math.round(v)}ms`;
const fmtHz = (v) => `${v.toFixed(2)}Hz`;

/** Display name + knob definitions per pedal type (param = AudioParam name). */
export const PEDAL_TYPES = {
  distortion: {
    label: 'DIST',
    fullName: 'Distortion',
    knobs: [
      { param: 'drive', label: 'DRIVE', min: 1, max: 40, value: 8, format: fmt1 },
      { param: 'tone', label: 'TONE', min: 0, max: 1, value: 0.6, format: fmtPct },
      { param: 'level', label: 'LEVEL', min: 0, max: 1.5, value: 0.6, format: fmtPct },
    ],
  },
  overdrive: {
    label: 'DRIVE',
    fullName: 'Overdrive',
    knobs: [
      { param: 'gain', label: 'GAIN', min: 1, max: 30, value: 5, format: fmt1 },
      { param: 'tone', label: 'TONE', min: 0, max: 1, value: 0.65, format: fmtPct },
      { param: 'volume', label: 'VOL', min: 0, max: 1.5, value: 0.7, format: fmtPct },
    ],
  },
  delay: {
    label: 'DELAY',
    fullName: 'Delay',
    knobs: [
      { param: 'time', label: 'TIME', min: 20, max: 1500, value: 350, format: fmtMs },
      { param: 'feedback', label: 'FDBK', min: 0, max: 0.95, value: 0.35, format: fmtPct },
      { param: 'mix', label: 'MIX', min: 0, max: 1, value: 0.35, format: fmtPct },
    ],
  },
  reverb: {
    label: 'VERB',
    fullName: 'Reverb (WASM)',
    knobs: [
      { param: 'roomSize', label: 'ROOM', min: 0, max: 1, value: 0.6, format: fmtPct },
      { param: 'damping', label: 'DAMP', min: 0, max: 1, value: 0.4, format: fmtPct },
      { param: 'mix', label: 'MIX', min: 0, max: 1, value: 0.35, format: fmtPct },
    ],
  },
  chorus: {
    label: 'CHORUS',
    fullName: 'Chorus',
    knobs: [
      { param: 'rate', label: 'RATE', min: 0.05, max: 8, value: 1.2, format: fmtHz },
      { param: 'depth', label: 'DEPTH', min: 0, max: 1, value: 0.5, format: fmtPct },
      { param: 'mix', label: 'MIX', min: 0, max: 1, value: 0.5, format: fmtPct },
    ],
  },
};

let nextId = 1;

export class Pedal {
  /**
   * @param {string} type   key into PEDAL_TYPES
   * @param {AudioWorkletNode} node  the pedal's worklet node
   * @param {(pedal: Pedal) => void} onRemove
   */
  constructor(type, node, onRemove) {
    this.id = `pedal-${nextId++}`;
    this.type = type;
    this.node = node;
    this.bypassed = false;

    const def = PEDAL_TYPES[type];

    this.el = document.createElement('div');
    this.el.className = 'pedal';
    this.el.dataset.type = type;
    this.el.dataset.pedalId = this.id;
    this.el.draggable = true;

    // header: LED + remove
    const head = document.createElement('div');
    head.className = 'head';
    this.led = document.createElement('div');
    this.led.className = 'led on';
    this.led.title = 'Toggle bypass';
    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove';
    removeBtn.textContent = '✕';
    removeBtn.title = 'Remove from board';
    head.append(this.led, removeBtn);

    // name
    const name = document.createElement('div');
    name.className = 'pedal-name';
    name.textContent = def.label;

    // knobs
    const knobRow = document.createElement('div');
    knobRow.className = 'knobs';
    this.knobs = def.knobs.map((k) => {
      const knob = new KnobControl({
        label: k.label,
        min: k.min,
        max: k.max,
        value: k.value,
        format: k.format,
        onChange: (v) => {
          // setTargetAtTime gives a short exponential glide → no zipper noise
          const p = this.node.parameters.get(k.param);
          p.setTargetAtTime(v, this.node.context.currentTime, 0.01);
        },
      });
      knobRow.appendChild(knob.el);
      return knob;
    });

    // footswitch
    const sw = document.createElement('div');
    sw.className = 'switch';
    sw.title = 'Stomp! (toggle bypass)';

    this.el.append(head, name, knobRow, sw);

    const toggle = () => this.setBypassed(!this.bypassed);
    sw.addEventListener('click', toggle);
    this.led.addEventListener('click', toggle);
    removeBtn.addEventListener('click', () => onRemove(this));
  }

  setBypassed(bypassed) {
    this.bypassed = bypassed;
    this.node.parameters.get('bypass').value = bypassed ? 1 : 0;
    this.led.classList.toggle('on', !bypassed);
  }

  /**
   * Snapshot this pedal for saving: its type, bypass state, and every knob
   * value keyed by AudioParam name. Knob order matches PEDAL_TYPES[type].knobs.
   */
  serialize() {
    const def = PEDAL_TYPES[this.type];
    const params = {};
    def.knobs.forEach((k, i) => { params[k.param] = this.knobs[i].value; });
    return { type: this.type, bypassed: this.bypassed, params };
  }

  /**
   * Restore knob values + bypass from a saved snapshot. Defensive by design:
   * only finite numbers are applied, and KnobControl.setValue clamps each one
   * to that knob's [min, max] - so a stale or tampered payload can never push a
   * param out of its safe range. Unknown param keys are ignored.
   */
  applyState(state) {
    const params = state && typeof state.params === 'object' && state.params !== null
      ? state.params : {};
    const def = PEDAL_TYPES[this.type];
    def.knobs.forEach((k, i) => {
      const v = params[k.param];
      if (typeof v === 'number' && Number.isFinite(v)) {
        // setValue clamps to [min, max] and fires onChange → writes the AudioParam.
        this.knobs[i].setValue(v, true);
      }
    });
    this.setBypassed(!!(state && state.bypassed));
  }
}
