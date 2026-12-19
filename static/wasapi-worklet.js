class CattyWasapiSourceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._cap = 16384; // ~341ms @ 48kHz
    this._mask = this._cap - 1;
    this._left = new Float32Array(this._cap);
    this._right = new Float32Array(this._cap);
    this._writeIdx = 0;
    this._readIdx = 0;
    this._count = 0;
    this._prebuffering = true;
    this._prebufferFrames = 960; // 20ms
    this._maxLagFrames = 5760;   // 120ms

    this.port.onmessage = (ev) => {
      const data = ev.data;
      if (!data) return;
      if (data.cmd === 'reset') {
        this._writeIdx = 0;
        this._readIdx = 0;
        this._count = 0;
        this._prebuffering = true;
        return;
      }
      if (data instanceof ArrayBuffer) {
        this._pushInt16Stereo(new Int16Array(data));
      } else if (ArrayBuffer.isView(data)) {
        this._pushInt16Stereo(new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2)));
      }
    };
  }

  _pushInt16Stereo(pcm) {
    const frames = Math.floor(pcm.length / 2);
    if (frames <= 0) return;

    // Trim oldest samples if lag exceeds ceiling so A/V stays tight
    if (this._count + frames > this._maxLagFrames) {
      const keep = Math.max(0, this._prebufferFrames);
      const drop = Math.max(0, this._count - keep);
      if (drop > 0) {
        this._readIdx = (this._readIdx + drop) & this._mask;
        this._count -= drop;
      }
    }

    const scale = 1.0 / 32768.0;
    for (let i = 0; i < frames; i++) {
      if (this._count >= this._cap - 1) {
        this._readIdx = (this._readIdx + 1) & this._mask;
        this._count--;
      }
      this._left[this._writeIdx] = pcm[i * 2] * scale;
      this._right[this._writeIdx] = pcm[i * 2 + 1] * scale;
      this._writeIdx = (this._writeIdx + 1) & this._mask;
      this._count++;
    }
    if (this._prebuffering && this._count >= this._prebufferFrames) {
      this._prebuffering = false;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;

    if (this._prebuffering || this._count < n) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      if (this._count === 0) {
        this._prebuffering = true;
      }
      return true;
    }

    for (let i = 0; i < n; i++) {
      const l = this._left[this._readIdx];
      const r = this._right[this._readIdx];
      outL[i] = l;
      if (outR !== outL) outR[i] = r;
      this._readIdx = (this._readIdx + 1) & this._mask;
    }
    this._count -= n;
    return true;
  }
}

registerProcessor('catty-wasapi-source', CattyWasapiSourceProcessor);
