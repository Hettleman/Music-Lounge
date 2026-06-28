/**
 * DISTORTION — hard-clipping waveshaper.
 *
 * Signal flow:   in → pre-gain (drive) → hard clip → tone (one-pole low-pass) → level → out
 *
 * DSP notes
 * ---------
 * Hard clipping applies the transfer function
 *
 *     f(x) = clamp(x * drive, -threshold, +threshold)
 *
 * which is a memoryless non-linearity. Flattening the wave peaks adds odd
 * harmonics (the clipped wave approaches a square wave as drive → ∞), which
 * is what we hear as "distortion". Because clipping spreads energy upward in
 * the spectrum, a post-clip low-pass ("tone") tames the harsh top end.
 *
 * The tone control is a one-pole IIR low-pass:
 *
 *     y[n] = y[n-1] + a * (x[n] - y[n-1]),   a = 1 - e^(-2π * fc / fs)
 *
 * `a` is the standard exponential-smoothing coefficient that places the
 * filter's -3 dB point at cutoff frequency fc.
 */
class DistortionProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      // pre-clip gain: 1x .. 40x
      { name: 'drive', defaultValue: 8, minValue: 1, maxValue: 40, automationRate: 'k-rate' },
      // tone 0..1 maps to a low-pass cutoff (see process)
      { name: 'tone', defaultValue: 0.6, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      // output level 0..1.5
      { name: 'level', defaultValue: 0.6, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      // 0 = active, 1 = bypassed (pass audio through untouched)
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    // clip ceiling: clipped wave peaks at ±threshold, then we normalise by
    // 1/threshold so the level knob has a consistent range
    this.threshold = 0.8;
    // per-channel low-pass state (y[n-1]); allocated lazily per channel count
    this.lpState = [];
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];

    // No input connected yet — keep the processor alive.
    if (!input || input.length === 0 || !input[0]) return true;

    const bypass = parameters.bypass[0] >= 0.5;
    const drive = parameters.drive[0];
    const tone = parameters.tone[0];
    const level = parameters.level[0];
    const t = this.threshold;

    // Map tone 0..1 → cutoff 500 Hz..8 kHz on a log scale, so the knob feels
    // musically even (each step is a constant pitch interval, not Hz).
    const fc = 500 * Math.pow(16, tone); // 500 * 16^1 = 8000 Hz
    const a = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate);

    for (let ch = 0; ch < output.length; ch++) {
      const inCh = input[ch] || input[0];
      const outCh = output[ch];
      if (this.lpState[ch] === undefined) this.lpState[ch] = 0;
      let lp = this.lpState[ch];

      for (let i = 0; i < outCh.length; i++) {
        const x = inCh[i];

        if (bypass) {
          outCh[i] = x;
          continue;
        }

        // --- hard clip: f(x) = clamp(x * drive, -t, +t) ---
        let y = x * drive;
        if (y > t) y = t;
        else if (y < -t) y = -t;

        // --- tone: one-pole low-pass smooths the clipped edges ---
        lp += a * (y - lp);

        // normalise by threshold so full-scale clip ≈ ±1, then apply level
        outCh[i] = (lp / t) * level;
      }

      this.lpState[ch] = lp;
    }

    return true;
  }
}

registerProcessor('distortion-processor', DistortionProcessor);
