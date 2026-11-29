/** V-SI voice (build.md §G · D26/D27): natural speech out via Gemini TTS (/api/v2/tts) and any-language speech in via
 *  recorded audio sent to Gemini (/api/v2/assist). The browser speech engine is never used (robotic voice, one language). */
import { toWav, blobToBase64 } from './api2';

let current: HTMLAudioElement | null = null;
let seq = 0;

export function stopSpeaking() {
  seq++;
  if (current) {
    current.pause();
    current = null;
  }
}

/** Split a reply into short sentences (Latin, Devanagari danda, Gurmukhi/Odia punctuation) so the first one plays sooner. */
function sentences(t: string): string[] {
  const parts = t.match(/[^.!?।॥\n]+[.!?।॥]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && (out[out.length - 1].length < 25 || p.length < 12)) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

const tts = (text: string) =>
  fetch('/api/v2/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
    .then((r) => (r.ok ? r.blob() : null))
    .catch(() => null);

/** Speak text in V-SI's soft voice (Gemini TTS). All sentences are synthesised in parallel and played in order, so the
 *  voice starts as soon as the first sentence is ready. Fails silently: the text is always on screen. */
export async function speak(text: string): Promise<void> {
  const t = text.trim();
  if (!t) return;
  stopSpeaking();
  const my = ++seq;
  const clips = sentences(t).map(tts);
  for (const c of clips) {
    const blob = await c;
    if (my !== seq) return;
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    current = a;
    await new Promise<void>((resolve) => {
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
    if (my !== seq) return;
  }
}

export interface Recorder {
  stop: () => void;
  cancel: () => void;
}

/** Push-to-talk: records the mic until stop() or ~1.4 s of silence after speech (max 20 s), then returns 16 kHz WAV base64. */
export async function recordSpeech(onLevel: (v: number) => void, onDone: (wavB64: string | null, err?: string) => void): Promise<Recorder> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    onDone(null, `Microphone unavailable: ${(e as Error).message}`);
    return { stop: () => undefined, cancel: () => undefined };
  }
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let cancelled = false;
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  const t0 = performance.now();
  let spoke = false;
  let lastLoud = t0;
  let raf = 0;
  const loop = () => {
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const rms = Math.sqrt(sum / buf.length);
    onLevel(Math.min(1, rms * 8));
    const now = performance.now();
    if (rms > 0.02) {
      spoke = true;
      lastLoud = now;
    }
    if ((spoke && now - lastLoud > 1400) || now - t0 > 20000) {
      if (rec.state === 'recording') rec.stop();
      return;
    }
    raf = requestAnimationFrame(loop);
  };
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = async () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
    if (cancelled) return onDone(null);
    try {
      const wav = await toWav(new Blob(chunks, { type: rec.mimeType }));
      onDone(await blobToBase64(wav));
    } catch (e) {
      onDone(null, (e as Error).message);
    }
  };
  rec.start();
  raf = requestAnimationFrame(loop);
  return {
    stop: () => rec.state === 'recording' && rec.stop(),
    cancel: () => {
      cancelled = true;
      if (rec.state === 'recording') rec.stop();
    },
  };
}
