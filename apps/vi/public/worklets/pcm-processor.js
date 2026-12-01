// AudioWorklet: downsamples browser mic (44.1/48kHz Float32) to 16kHz Int16 PCM for Gemini Live
class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    const ratio = sampleRate / 16000;
    let rms = 0;
    for (let i = 0; i < channel.length; i++) {
      rms += channel[i] * channel[i];
    }
    rms = Math.sqrt(rms / channel.length);

    const outLen = Math.floor(channel.length / ratio);
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.floor(i * ratio);
      const s = Math.max(-1, Math.min(1, channel[idx] || 0));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    this.port.postMessage({ pcm: pcm.buffer, rms }, [pcm.buffer]);
    return true;
  }
}

registerProcessor('pcm-16k-processor', Pcm16kProcessor);
