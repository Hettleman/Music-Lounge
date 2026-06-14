/**
 * AudioEngine — owns the AudioContext, input sources, and the pedal chain.
 *
 * Graph layout:
 *
 *   mic / file source ─► inputBus ─► [pedal worklet nodes, in board order] ─► masterGain ─► destination
 *                            │
 *                            └─► analyser (input VU meter — UI only, not in the signal path)
 *
 * Chain management strategy: pedals are AudioWorkletNodes kept alive for the
 * lifetime of the pedal instance. Whenever the board changes (add / remove /
 * reorder), `setChain()` disconnects every hop and rewires
 * inputBus → n1 → n2 → … → masterGain in the new order. With at most a
 * handful of nodes, a full rewire is simpler and just as fast as surgical
 * splicing, and it can never leave a dangling connection.
 */

const PEDAL_DEFS = {
  distortion: { processor: 'distortion-processor', module: new URL('./worklets/distortion.worklet.js', import.meta.url) },
  overdrive:  { processor: 'overdrive-processor',  module: new URL('./worklets/overdrive.worklet.js', import.meta.url) },
  delay:      { processor: 'delay-processor',      module: new URL('./worklets/delay.worklet.js', import.meta.url) },
  reverb:     { processor: 'reverb-processor',     module: new URL('./worklets/reverb.worklet.js', import.meta.url) },
  chorus:     { processor: 'chorus-processor',     module: new URL('./worklets/chorus.worklet.js', import.meta.url) },
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.inputBus = null;
    this.masterGain = null;
    this.analyser = null;
    this.wasmBytes = null;     // reverb.wasm binary, fetched once at init
    this.chain = [];           // current ordered list of pedal worklet nodes
    this.micStream = null;
    this.micSource = null;
    this.fileSource = null;
    this.fileBuffer = null;
    this.sourceKind = null;    // 'mic' | 'file' | null
  }

  /** Lazily create the context and load all worklet modules + wasm binary. */
  async init() {
    if (this.ctx) return;

    // 'interactive' asks the UA for the smallest stable render quantum
    // scheduling — the right hint for live instrument processing.
    this.ctx = new AudioContext({ latencyHint: 'interactive' });

    this.inputBus = this.ctx.createGain();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.9;

    // Input level meter tap (parallel — does not affect the signal path)
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.inputBus.connect(this.analyser);

    // Fetch the reverb wasm binary on the main thread; AudioWorkletGlobalScope
    // has no fetch(), so the bytes are handed to the processor at construction.
    const wasmResp = await fetch(new URL('./wasm/reverb.wasm', import.meta.url));
    if (!wasmResp.ok) throw new Error('failed to load reverb.wasm — run `npm run build:wasm`');
    this.wasmBytes = await wasmResp.arrayBuffer();

    // Register every pedal's AudioWorkletProcessor
    await Promise.all(
      Object.values(PEDAL_DEFS).map((def) => this.ctx.audioWorklet.addModule(def.module))
    );

    this.setChain([]); // wire inputBus straight to output
  }

  /**
   * Create the worklet node for a pedal type. One node per pedal instance;
   * the node survives reorders and is discarded on removal.
   */
  createPedalNode(type) {
    const def = PEDAL_DEFS[type];
    if (!def) throw new Error(`unknown pedal type: ${type}`);

    const node = new AudioWorkletNode(this.ctx, def.processor, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      // the reverb processor instantiates this binary on the audio thread
      processorOptions: type === 'reverb' ? { wasmBytes: this.wasmBytes } : {},
    });

    if (type === 'reverb') {
      node.port.onmessage = (e) => {
        if (e.data?.type === 'wasm-error') {
          console.error('[reverb] WASM failed to instantiate:', e.data.message);
        }
      };
    }
    return node;
  }

  /**
   * Rewire the chain: inputBus → nodes[0] → … → nodes[n-1] → masterGain.
   * Called on every add / remove / reorder. Leftmost pedal = first in chain.
   */
  setChain(nodes) {
    if (!this.ctx) return;

    // tear down existing hops (keep the analyser tap)
    this.inputBus.disconnect();
    this.inputBus.connect(this.analyser);
    for (const n of this.chain) {
      try { n.disconnect(); } catch (_) { /* already disconnected */ }
    }
    this.masterGain.disconnect();

    // rebuild in order
    let prev = this.inputBus;
    for (const n of nodes) {
      prev.connect(n);
      prev = n;
    }
    prev.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.chain = [...nodes];
  }

  /** Live guitar/mic input. Disables browser voice processing — those
   *  "helpers" (echo cancellation, AGC, noise suppression) mangle guitar. */
  async enableMic() {
    await this.init();
    this.stopSources();

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this.micSource.connect(this.inputBus);
    this.sourceKind = 'mic';
    await this.ctx.resume();
  }

  /** Decode an audio file and loop it through the chain. */
  async loadFile(file) {
    await this.init();
    const arrayBuf = await file.arrayBuffer();
    const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
    this.stopSources();

    this.fileBuffer = audioBuf;
    this.fileSource = this.ctx.createBufferSource();
    this.fileSource.buffer = audioBuf;
    this.fileSource.loop = true;
    this.fileSource.connect(this.inputBus);
    this.fileSource.start();
    this.sourceKind = 'file';
    await this.ctx.resume();
  }

  stopSources() {
    if (this.micSource) {
      this.micSource.disconnect();
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micSource = null;
      this.micStream = null;
    }
    if (this.fileSource) {
      try { this.fileSource.stop(); } catch (_) {}
      this.fileSource.disconnect();
      this.fileSource = null;
    }
    this.sourceKind = null;
  }

  /** Read the input level for the VU meter: returns { rms, peak } 0..1. */
  getInputLevel() {
    if (!this.analyser) return { rms: 0, peak: 0 };
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      sum += v * v;
      const abs = v < 0 ? -v : v;
      if (abs > peak) peak = abs;
    }
    return { rms: Math.sqrt(sum / buf.length), peak };
  }

  /** Output latency estimate for the status bar, in ms. */
  getLatencyMs() {
    if (!this.ctx) return null;
    const base = this.ctx.baseLatency || 0;
    const out = this.ctx.outputLatency || 0;
    return Math.round((base + out) * 1000 * 10) / 10;
  }
}
