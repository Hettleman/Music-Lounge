/**
 * KnobControl - canvas-drawn rotary knob.
 *
 * Interaction: drag vertically to adjust (up = increase), double-click to
 * reset to default. The knob sweeps 270° from 7:30 (min) to 4:30 (max),
 * like a real pot.
 */
const SIZE = 44;
const START_ANGLE = 0.75 * Math.PI;  // 7:30 position
const SWEEP = 1.5 * Math.PI;          // 270° of travel

export class KnobControl {
  /**
   * @param {object} opts
   *   label     - text under the knob
   *   min, max  - value range
   *   value     - initial value
   *   format    - value → display string
   *   onChange  - called with the new value while dragging
   */
  constructor({ label, min, max, value, format, onChange }) {
    this.min = min;
    this.max = max;
    this.value = value;
    this.defaultValue = value;
    this.format = format || ((v) => v.toFixed(2));
    this.onChange = onChange;

    this.el = document.createElement('div');
    this.el.className = 'knob';

    this.canvas = document.createElement('canvas');
    // crisp rendering on retina displays
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = SIZE * dpr;
    this.canvas.height = SIZE * dpr;
    this.canvas.style.width = `${SIZE}px`;
    this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d');
    this.ctx.scale(dpr, dpr);

    const labelEl = document.createElement('div');
    labelEl.className = 'knob-label';
    labelEl.textContent = label;

    this.valueEl = document.createElement('div');
    this.valueEl.className = 'knob-value';

    this.el.append(this.canvas, labelEl, this.valueEl);

    this.attachDrag();
    this.draw();
  }

  attachDrag() {
    let dragStartY = 0;
    let dragStartValue = 0;

    const onMove = (e) => {
      const dy = dragStartY - e.clientY; // up = positive = increase
      // full range over ~150px of vertical travel
      const next = dragStartValue + (dy / 150) * (this.max - this.min);
      this.setValue(next, true);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation(); // don't start a pedal drag from a knob
      dragStartY = e.clientY;
      dragStartValue = this.value;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    // knobs shouldn't initiate HTML5 drag of the parent pedal
    this.canvas.addEventListener('dragstart', (e) => e.preventDefault());
    this.canvas.addEventListener('mousedown', (e) => e.stopPropagation());

    this.canvas.addEventListener('dblclick', () => this.setValue(this.defaultValue, true));
  }

  setValue(v, fireChange = false) {
    this.value = Math.min(this.max, Math.max(this.min, v));
    this.draw();
    if (fireChange && this.onChange) this.onChange(this.value);
  }

  draw() {
    const ctx = this.ctx;
    const c = SIZE / 2;
    const r = SIZE / 2 - 4;
    const norm = (this.value - this.min) / (this.max - this.min);
    const angle = START_ANGLE + norm * SWEEP;

    ctx.clearRect(0, 0, SIZE, SIZE);

    // body
    const grad = ctx.createRadialGradient(c - 4, c - 5, 2, c, c, r);
    grad.addColorStop(0, '#3a3a3e');
    grad.addColorStop(1, '#121214');
    ctx.beginPath();
    ctx.arc(c, c, r, 0, 2 * Math.PI);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();

    // value arc
    ctx.beginPath();
    ctx.arc(c, c, r + 2.5, START_ANGLE, angle);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffd462';
    ctx.stroke();

    // pointer line
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * (r * 0.35), c + Math.sin(angle) * (r * 0.35));
    ctx.lineTo(c + Math.cos(angle) * (r * 0.9), c + Math.sin(angle) * (r * 0.9));
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#f4f4f4';
    ctx.stroke();

    this.valueEl.textContent = this.format(this.value);
  }
}
