/**
 * PedalBoard - board drop zone, pedal ordering, and audio-chain sync.
 *
 * Owns the ordered list of Pedal instances. Any mutation (add, remove,
 * reorder) re-renders the DOM row and calls `engine.setChain()` with the
 * worklet nodes in left→right order, so the visual order on the board IS
 * the signal chain order.
 *
 * Drag and drop uses the native HTML5 DnD API:
 *  - tray thumbnails carry `new:<type>` in the dataTransfer payload
 *  - pedals on the board carry `move:<pedalId>`
 *  - while dragging over the board, the insertion index is computed from the
 *    pointer's X position relative to each pedal's horizontal midpoint, and
 *    a glowing marker shows where the pedal will land.
 */
import { Pedal, PEDAL_TYPES } from './Pedal.js';

export class PedalBoard {
  /**
   * @param {HTMLElement} boardEl  the #pedal-board container
   * @param {import('../audio/AudioEngine.js').AudioEngine} engine
   * @param {(msg: string) => void} setStatus
   */
  constructor(boardEl, engine, setStatus) {
    this.boardEl = boardEl;
    this.engine = engine;
    this.setStatus = setStatus;
    this.pedals = []; // ordered left → right = signal chain order

    this.marker = document.createElement('div');
    this.marker.className = 'drop-marker';

    this.attachBoardEvents();
  }

  /* ---------------- chain sync ---------------- */

  syncChain() {
    this.engine.setChain(this.pedals.map((p) => p.node));
    this.boardEl.classList.toggle('empty', this.pedals.length === 0);
    if (this.pedals.length) {
      this.setStatus(`chain: in → ${this.pedals.map((p) => p.type).join(' → ')} → out`);
    } else {
      this.setStatus('board empty - signal passes straight through');
    }
  }

  render() {
    // re-append in order (moves existing elements, no rebuild needed)
    for (const p of this.pedals) this.boardEl.appendChild(p.el);
  }

  /* ---------------- mutations ---------------- */

  async addPedal(type, index) {
    await this.engine.init(); // ensure context + worklet modules exist
    const node = this.engine.createPedalNode(type);
    const pedal = new Pedal(type, node, (p) => this.removePedal(p));
    this.attachPedalDrag(pedal);

    const i = index === undefined ? this.pedals.length : index;
    this.pedals.splice(i, 0, pedal);
    this.render();
    this.syncChain();
    return pedal;
  }

  removePedal(pedal) {
    const i = this.pedals.indexOf(pedal);
    if (i === -1) return;
    this.pedals.splice(i, 1);
    pedal.el.remove();
    this.syncChain();
    // free the worklet node - disconnect and let GC reclaim the processor
    try { pedal.node.disconnect(); } catch (_) {}
  }

  /* ---------------- save / restore ---------------- */

  /**
   * Serialize the whole board (ordered pedals + their settings) into a small,
   * plain JSON object suitable for storing in saved_pedalboards.board. Versioned
   * so the loader can stay backward-compatible if the shape ever changes.
   */
  serialize() {
    return { version: 1, pedals: this.pedals.map((p) => p.serialize()) };
  }

  /** Remove every pedal from the board (and free its worklet node). */
  clear() {
    for (const p of [...this.pedals]) this.removePedal(p);
  }

  /**
   * Rebuild the board from a saved snapshot. Hardened against bad input:
   *   - accepts either {pedals:[…]} or a bare array;
   *   - silently skips anything that isn't a recognized PEDAL_TYPES key, so a
   *     tampered or outdated payload can never instantiate an unknown node;
   *   - per-pedal knob values are clamped on restore (see Pedal.applyState).
   */
  async loadBoard(data) {
    const list = Array.isArray(data?.pedals) ? data.pedals
      : Array.isArray(data) ? data : [];
    this.clear();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      if (!Object.prototype.hasOwnProperty.call(PEDAL_TYPES, item.type)) continue;
      const pedal = await this.addPedal(item.type);
      pedal.applyState(item);
    }
    this.syncChain();
  }

  movePedal(pedal, toIndex) {
    const from = this.pedals.indexOf(pedal);
    if (from === -1) return;
    this.pedals.splice(from, 1);
    // removing an earlier element shifts the target index left by one
    if (from < toIndex) toIndex--;
    this.pedals.splice(toIndex, 0, pedal);
    this.render();
    this.syncChain();
  }

  /** Move a pedal one slot left (dir = -1) or right (dir = +1). Used by the
   *  touch reorder buttons; no-ops at the ends of the chain. */
  nudgePedal(pedal, dir) {
    const i = this.pedals.indexOf(pedal);
    if (i === -1) return;
    const j = i + dir;
    if (j < 0 || j >= this.pedals.length) return;
    [this.pedals[i], this.pedals[j]] = [this.pedals[j], this.pedals[i]];
    this.render();
    this.syncChain();
  }

  /* ---------------- drag & drop ---------------- */

  /** Insertion index from pointer X: count pedals whose midpoint is left of it. */
  insertionIndexAt(clientX) {
    let idx = 0;
    for (const p of this.pedals) {
      const r = p.el.getBoundingClientRect();
      if (clientX > r.left + r.width / 2) idx++;
    }
    return idx;
  }

  showMarkerAt(index) {
    const next = this.pedals[index];
    if (next) this.boardEl.insertBefore(this.marker, next.el);
    else this.boardEl.appendChild(this.marker);
  }

  hideMarker() {
    this.marker.remove();
  }

  attachBoardEvents() {
    this.boardEl.addEventListener('dragover', (e) => {
      // only react to pedal payloads, not e.g. audio files
      if (!e.dataTransfer.types.includes('text/x-pedal')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      this.boardEl.classList.add('drag-over');
      this.showMarkerAt(this.insertionIndexAt(e.clientX));
    });

    this.boardEl.addEventListener('dragleave', (e) => {
      if (e.target === this.boardEl) {
        this.boardEl.classList.remove('drag-over');
        this.hideMarker();
      }
    });

    this.boardEl.addEventListener('drop', async (e) => {
      const payload = e.dataTransfer.getData('text/x-pedal');
      if (!payload) return;
      e.preventDefault();
      this.boardEl.classList.remove('drag-over');
      this.hideMarker();

      const index = this.insertionIndexAt(e.clientX);
      const [action, value] = payload.split(':');

      if (action === 'new') {
        await this.addPedal(value, index);
      } else if (action === 'move') {
        const pedal = this.pedals.find((p) => p.id === value);
        if (pedal) this.movePedal(pedal, index);
      }
    });
  }

  attachPedalDrag(pedal) {
    pedal.el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-pedal', `move:${pedal.id}`);
      e.dataTransfer.effectAllowed = 'move';
      pedal.el.classList.add('dragging');
    });
    pedal.el.addEventListener('dragend', () => {
      pedal.el.classList.remove('dragging');
      this.hideMarker();
      this.boardEl.classList.remove('drag-over');
    });

    // Touch-friendly reorder controls. Hidden on desktop via CSS (desktop
    // reorders by dragging); shown only when the primary pointer is coarse,
    // so this adds no visible UI and no behavior change on desktop.
    const group = document.createElement('div');
    group.className = 'pb-reorder-group';
    const left = document.createElement('button');
    left.type = 'button';
    left.className = 'pb-reorder pb-reorder-left';
    left.setAttribute('aria-label', 'Move pedal earlier in the chain');
    left.textContent = '‹';
    const right = document.createElement('button');
    right.type = 'button';
    right.className = 'pb-reorder pb-reorder-right';
    right.setAttribute('aria-label', 'Move pedal later in the chain');
    right.textContent = '›';
    left.addEventListener('click', (e) => { e.stopPropagation(); this.nudgePedal(pedal, -1); });
    right.addEventListener('click', (e) => { e.stopPropagation(); this.nudgePedal(pedal, +1); });
    group.append(left, right);
    pedal.el.appendChild(group);
  }
}
