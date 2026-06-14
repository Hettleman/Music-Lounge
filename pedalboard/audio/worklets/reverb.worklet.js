/**
 * REVERB — AudioWorklet host for the WebAssembly Schroeder reverb kernel.
 *
 * The DSP itself (4 parallel damped comb filters → 2 series allpass
 * filters) lives in audio/wasm/reverb.c, compiled with Emscripten to a
 * standalone reverb.wasm with NO imports. See reverb.c for the algorithm
 * commentary.
 *
 * ARCHITECTURE NOTES
 * ------------------
 * - `fetch()` is not available inside AudioWorkletGlobalScope, so the main
 *   thread (AudioEngine.js) fetches the .wasm bytes and hands them to this
 *   processor via `processorOptions.wasmBytes` at construction time.
 * - We instantiate with `WebAssembly.instantiate(bytes)` here, on the audio
 *   rendering thread. Instantiation is async; until it resolves, process()
 *   passes audio through dry so the graph never glitches or blocks.
 * - The wasm is a WASI "reactor" module: `_initialize()` must be called
 *   once before any exported function (it runs C static initialisers).
 * - Per-sample calls (reverb_process) cross the JS↔WASM boundary 128 times
 *   per block per channel. That boundary is cheap in modern engines
 *   (~nanoseconds — no copying, floats pass in registers), and it keeps the
 *   C API exactly as specified. A production version would process whole
 *   blocks through linear memory instead.
 * - The C kernel holds ONE state (static buffers), so we run it mono:
 *   channels are averaged before the kernel and the wet result is mixed
 *   back into each output channel. Reverb tails are largely uncorrelated
 *   with source panning, so mono-summed reverb is a common, sound choice.
 */
class ReverbProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'roomSize', defaultValue: 0.6, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'damping', defaultValue: 0.4, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'mix', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    this.wasm = null; // exports of the instantiated module, once ready

    const bytes = options?.processorOptions?.wasmBytes;
    if (bytes) {
      WebAssembly.instantiate(bytes)
        .then(({ instance }) => {
          const ex = instance.exports;
          // WASI reactor init (runs C runtime setup) before first use
          if (typeof ex._initialize === 'function') ex._initialize();
          ex.reverb_init(sampleRate);
          this.wasm = ex;
          this.port.postMessage({ type: 'wasm-ready' });
        })
        .catch((err) => {
          this.port.postMessage({ type: 'wasm-error', message: String(err) });
        });
    } else {
      this.port.postMessage({ type: 'wasm-error', message: 'no wasmBytes passed in processorOptions' });
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const bypass = parameters.bypass[0] >= 0.5;
    const roomSize = parameters.roomSize[0];
    const damping = parameters.damping[0];
    const mix = parameters.mix[0];
    const wasm = this.wasm;
    const blockLen = input[0].length;

    // Bypassed, or wasm still instantiating: pass through untouched.
    if (bypass || !wasm) {
      for (let ch = 0; ch < output.length; ch++) {
        output[ch].set(input[ch] || input[0]);
      }
      return true;
    }

    const nIn = input.length;
    for (let i = 0; i < blockLen; i++) {
      // mono-sum the input channels for the (single-state) C kernel
      let mono = 0;
      for (let ch = 0; ch < nIn; ch++) mono += input[ch][i];
      mono /= nIn;

      // one sample through comb bank + allpass chain, 100% wet
      const wet = wasm.reverb_process(mono, roomSize, damping);

      // dry/wet mix per output channel (dry keeps its stereo image)
      for (let ch = 0; ch < output.length; ch++) {
        const dry = (input[ch] || input[0])[i];
        output[ch][i] = dry * (1 - mix) + wet * mix;
      }
    }

    return true;
  }
}

registerProcessor('reverb-processor', ReverbProcessor);
