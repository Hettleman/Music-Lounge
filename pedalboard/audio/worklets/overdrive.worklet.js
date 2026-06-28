/**
 * OVERDRIVE - asymmetric soft-clipping waveshaper (tube-style).
 *
 * Signal flow:  in → soft clip (asymmetric) → DC blocker → tone (low-pass) → volume → out
 *
 * DSP notes
 * ---------
 * Soft clipping uses a smooth saturating curve instead of a hard ceiling, so
 * harmonics are added gradually as the signal gets louder - the classic
 * "warm" overdrive sound.
 *
 *   positive half:  f(x) = (2/π) · atan(x · gain)
 *   negative half:  f(x) = tanh(x · gain · 0.7) · 1.15   (saturates earlier/softer)
 *
 * Using a *different* curve for each polarity mimics the asymmetric transfer
 * of a single-ended tube stage. Asymmetry generates EVEN harmonics (2nd,
 * 4th, ...) in addition to the odd ones - even harmonics are an octave-ish
 * above the fundamental and are perceived as musically "sweet".
 *
 * Side effect of asymmetry: the average of the waveform is no longer zero,
 * i.e. the non-linearity introduces a DC offset that varies with signal
 * level. We remove it with a DC-blocking filter (a one-zero/one-pole
 * high-pass at a few Hz):
 *
 *     y[n] = x[n] - x[n-1] + R · y[n-1],   R = 0.995
 *
 * Without this, the offset would eat headroom and thump when the pedal is
 * toggled.
 */
class OverdriveProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'gain', defaultValue: 5, minValue: 1, maxValue: 30, automationRate: 'k-rate' },
      { name: 'tone', defaultValue: 0.65, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'volume', defaultValue: 0.7, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.TWO_OVER_PI = 2 / Math.PI;
    // per-channel filter state
    this.dcX = []; // DC blocker: previous input  x[n-1]
    this.dcY = []; // DC blocker: previous output y[n-1]
    this.lp = [];  // tone low-pass: y[n-1]
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const bypass = parameters.bypass[0] >= 0.5;
    const gain = parameters.gain[0];
    const tone = parameters.tone[0];
    const volume = parameters.volume[0];

    // tone 0..1 → low-pass cutoff 600 Hz..10 kHz (log mapping)
    const fc = 600 * Math.pow(10000 / 600, tone);
    const a = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate);

    for (let ch = 0; ch < output.length; ch++) {
      const inCh = input[ch] || input[0];
      const outCh = output[ch];
      if (this.dcX[ch] === undefined) {
        this.dcX[ch] = 0; this.dcY[ch] = 0; this.lp[ch] = 0;
      }
      let dcX = this.dcX[ch], dcY = this.dcY[ch], lp = this.lp[ch];

      for (let i = 0; i < outCh.length; i++) {
        const x = inCh[i];

        if (bypass) {
          outCh[i] = x;
          continue;
        }

        // --- asymmetric soft clip ---
        let y;
        if (x >= 0) {
          // atan compresses smoothly toward +1 (scaled by 2/π so f(∞)=1)
          y = this.TWO_OVER_PI * Math.atan(x * gain);
        } else {
          // tanh with lower drive saturates the negative lobe differently,
          // emulating tube plate-current asymmetry → even harmonics
          y = Math.tanh(x * gain * 0.7) * 1.15;
        }

        // --- DC blocker (high-pass ~3 Hz) removes the offset the
        //     asymmetric curve introduces ---
        const blocked = y - dcX + 0.995 * dcY;
        dcX = y;
        dcY = blocked;

        // --- tone: one-pole low-pass ---
        lp += a * (blocked - lp);

        outCh[i] = lp * volume;
      }

      this.dcX[ch] = dcX; this.dcY[ch] = dcY; this.lp[ch] = lp;
    }

    return true;
  }
}

registerProcessor('overdrive-processor', OverdriveProcessor);
