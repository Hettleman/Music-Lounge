/**
 * CHORUS — LFO-modulated delay line.
 *
 * Signal flow:
 *
 *     in ──┬───────────────────────► (dry) ──┐
 *          │                                 + ──► out
 *          ▼                                 │
 *     ring buffer ─► moving read tap ─► (wet)┘
 *                         ▲
 *                  sine LFO (rate, depth)
 *
 * DSP notes
 * ---------
 * Chorus simulates a second player who is slightly late and slightly out of
 * tune. We get "slightly late" from a short base delay (~25 ms) and
 * "slightly out of tune" from *moving* the read tap: when the tap moves
 * toward the write head the delayed signal plays back faster (pitch up),
 * away — slower (pitch down). This is the Doppler effect in a buffer.
 *
 * The tap position is modulated by a sine LFO implemented from scratch with
 * a phase accumulator:
 *
 *     phase += 2π · rate / fs   (wrapped to 2π)
 *     delay  = base + depth · sin(phase)
 *
 * Typical values: base delay 25 ms, modulation depth up to ±10 ms.
 * The fractional tap position is read with linear interpolation — essential
 * here, because the tap moves continuously and rounding it would add gritty
 * quantisation noise on top of the pitch modulation.
 *
 * For stereo width, the right channel's LFO is 90° out of phase with the
 * left, so the two ears get opposite pitch deviations.
 */
const BASE_DELAY_MS = 25;
const MAX_DEPTH_MS = 10;

class ChorusProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rate', defaultValue: 1.2, minValue: 0.05, maxValue: 8, automationRate: 'k-rate' },  // LFO Hz
      { name: 'depth', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },    // 0..1 → 0..±10 ms
      { name: 'mix', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    // buffer must hold base delay + max depth, plus interpolation headroom
    const maxMs = BASE_DELAY_MS + MAX_DEPTH_MS + 5;
    this.bufLen = Math.ceil((maxMs / 1000) * sampleRate) + 2;
    this.buffers = [];
    this.writeIdx = 0;
    this.lfoPhase = 0; // radians, wrapped to [0, 2π)
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const bypass = parameters.bypass[0] >= 0.5;
    const rate = parameters.rate[0];
    const depth = parameters.depth[0];
    const mix = parameters.mix[0];

    const baseDelay = (BASE_DELAY_MS / 1000) * sampleRate;
    const depthSamples = depth * (MAX_DEPTH_MS / 1000) * sampleRate;
    // LFO phase increment per sample: ω = 2π f / fs
    const phaseInc = (2 * Math.PI * rate) / sampleRate;

    for (let ch = 0; ch < output.length; ch++) {
      if (!this.buffers[ch]) this.buffers[ch] = new Float32Array(this.bufLen);
    }

    const blockLen = output[0].length;
    let writeIdx = this.writeIdx;
    let phase = this.lfoPhase;

    for (let i = 0; i < blockLen; i++) {
      for (let ch = 0; ch < output.length; ch++) {
        const inCh = input[ch] || input[0];
        const buf = this.buffers[ch];
        const x = inCh[i];

        // always write so the line stays primed across bypass toggles
        buf[writeIdx] = x;

        if (bypass) {
          output[ch][i] = x;
          continue;
        }

        // --- sine LFO; right channel offset 90° for stereo movement ---
        const chPhase = phase + (ch === 1 ? Math.PI / 2 : 0);
        const delaySamples = baseDelay + depthSamples * Math.sin(chPhase);

        // --- fractional read with linear interpolation ---
        let readPos = writeIdx - delaySamples;
        if (readPos < 0) readPos += this.bufLen;
        const i0 = readPos | 0;
        const frac = readPos - i0;
        const i1 = i0 + 1 < this.bufLen ? i0 + 1 : 0;
        const wet = buf[i0] * (1 - frac) + buf[i1] * frac;

        output[ch][i] = x * (1 - mix) + wet * mix;
      }

      // advance LFO phase accumulator, wrap to avoid precision loss over time
      phase += phaseInc;
      if (phase >= 2 * Math.PI) phase -= 2 * Math.PI;

      writeIdx++;
      if (writeIdx >= this.bufLen) writeIdx = 0;
    }

    this.writeIdx = writeIdx;
    this.lfoPhase = phase;
    return true;
  }
}

registerProcessor('chorus-processor', ChorusProcessor);
