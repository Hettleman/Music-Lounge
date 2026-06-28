/**
 * DELAY — hand-rolled ring-buffer delay line with feedback.
 *
 * Signal flow:
 *
 *        in ──┬──────────────────────────────► (dry) ──┐
 *             │                                        + ──► out
 *             ▼                                        │
 *      [+] ─► ring buffer ─► read tap ────► (wet) ─────┘
 *       ▲                        │
 *       └──── feedback · wet ◄───┘
 *
 * DSP notes
 * ---------
 * A delay line is a circular (ring) buffer: we write the current sample at
 * `writeIdx` and read the delayed sample from `writeIdx - delaySamples`,
 * both modulo the buffer length. Each frame advances `writeIdx` by one.
 *
 * Two refinements that matter for sound quality:
 *
 * 1. FRACTIONAL READ — `delaySamples` is rarely an integer, so we read with
 *    linear interpolation between the two neighbouring samples:
 *        y = s[i] · (1-frac) + s[i+1] · frac
 *    Without this, changing the time knob produces stair-step pitch jumps.
 *
 * 2. PARAMETER SMOOTHING — the time knob is smoothed with a one-pole filter
 *    so the read tap glides to its new position instead of jumping. Jumping
 *    would cause clicks; gliding produces the (musically pleasing) tape-style
 *    pitch bend while the knob is turned.
 *
 * Feedback writes `input + feedback · delayed` back into the buffer, giving
 * exponentially decaying repeats. Feedback is clamped < 1 so the loop is
 * guaranteed stable (each pass multiplies by < 1 → geometric decay).
 */
const MAX_DELAY_SECONDS = 2.0;

class DelayProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'time', defaultValue: 350, minValue: 20, maxValue: 1500, automationRate: 'k-rate' }, // ms
      { name: 'feedback', defaultValue: 0.35, minValue: 0, maxValue: 0.95, automationRate: 'k-rate' },
      { name: 'mix', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.bufLen = Math.ceil(MAX_DELAY_SECONDS * sampleRate) + 2; // +2 for interpolation headroom
    this.buffers = [];   // one ring buffer per channel
    this.writeIdx = 0;
    this.smoothedDelay = null; // smoothed delay length in samples
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const bypass = parameters.bypass[0] >= 0.5;
    const feedback = parameters.feedback[0];
    const mix = parameters.mix[0];

    // target delay in samples, clamped to the buffer
    const targetDelay = Math.min(
      (parameters.time[0] / 1000) * sampleRate,
      this.bufLen - 2
    );
    if (this.smoothedDelay === null) this.smoothedDelay = targetDelay;

    // Smoothing coefficient: reaches ~63% of a change in about 50 ms.
    // Applied per sample below so knob moves glide instead of click.
    const smooth = 1 - Math.exp(-1 / (0.05 * sampleRate));

    // lazily allocate one ring buffer per channel
    for (let ch = 0; ch < output.length; ch++) {
      if (!this.buffers[ch]) this.buffers[ch] = new Float32Array(this.bufLen);
    }

    const blockLen = output[0].length;
    let smoothedDelay = this.smoothedDelay;
    let writeIdx = this.writeIdx;

    for (let i = 0; i < blockLen; i++) {
      // glide the delay time toward the knob value (zipper-noise prevention)
      smoothedDelay += smooth * (targetDelay - smoothedDelay);

      for (let ch = 0; ch < output.length; ch++) {
        const inCh = input[ch] || input[0];
        const buf = this.buffers[ch];
        const x = inCh[i];

        if (bypass) {
          // keep writing while bypassed so echoes are coherent on re-engage
          buf[writeIdx] = x;
          output[ch][i] = x;
          continue;
        }

        // --- fractional ring-buffer read with linear interpolation ---
        let readPos = writeIdx - smoothedDelay;
        if (readPos < 0) readPos += this.bufLen;       // wrap (modulo)
        const i0 = readPos | 0;                         // integer part
        const frac = readPos - i0;                      // fractional part
        const i1 = i0 + 1 < this.bufLen ? i0 + 1 : 0;   // next sample, wrapped
        const delayed = buf[i0] * (1 - frac) + buf[i1] * frac;

        // --- write input + feedback into the line ---
        buf[writeIdx] = x + delayed * feedback;

        // --- equal-mix dry/wet ---
        output[ch][i] = x * (1 - mix) + delayed * mix;
      }

      writeIdx++;
      if (writeIdx >= this.bufLen) writeIdx = 0;
    }

    this.smoothedDelay = smoothedDelay;
    this.writeIdx = writeIdx;
    return true;
  }
}

registerProcessor('delay-processor', DelayProcessor);
