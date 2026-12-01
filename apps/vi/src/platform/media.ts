/** Shared capture helpers for the Vi front end (build.md §V9 · D61). */

/** Live and the camera share the microphone and the camera view through this small bus (no global store). */
export const cameraBus: {
  /** Latest camera frame as base64 JPEG (no data: prefix), or null when the camera is closed. */
  grab: (() => string | null) | null;
  /** Pause / resume Live's microphone while a clip is being recorded. */
  muteLive: (muted: boolean) => void;
} = {
  grab: null,
  muteLive: () => undefined,
};

/** Any recorded sound -> 16 kHz mono WAV (what the model reads reliably; same as the previous Vi). */
export async function toWav(blob: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = buf;
  src.connect(offline.destination);
  src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  void ctx.close();
  return new Blob([out], { type: 'audio/wav' });
}

export type MediaKind = 'photo' | 'video' | 'sound' | 'file';

export function kindOf(mime: string): MediaKind {
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'sound';
  return 'file';
}

// ---------------------------------------------------------------------------------------------- Vi's voice (D26)
// Vi speaks with Gemini TTS (/api/v2/tts, voice Achernar), in whatever language the text is in. The browser speech
// engine is never used (robotic, one language). Sentences are synthesised in parallel and played in order.
let currentAudio: HTMLAudioElement | null = null;
let speakSeq = 0;

export function stopSpeaking() {
  speakSeq++;
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
}

function sentences(t: string): string[] {
  const parts = t.match(/[^.!?।॥\n]+[.!?।॥]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && (out[out.length - 1].length < 25 || p.length < 12)) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

const ttsClip = (text: string) =>
  fetch('/api/v2/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
    .then((r) => (r.ok ? r.blob() : null))
    .catch(() => null);

export async function speak(text: string): Promise<void> {
  const t = text.replace(/[*#`>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return;
  stopSpeaking();
  const my = ++speakSeq;
  const clips = sentences(t).map(ttsClip);
  for (const c of clips) {
    const blob = await c;
    if (my !== speakSeq) return;
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    currentAudio = a;
    await new Promise<void>((resolve) => {
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
    if (my !== speakSeq) return;
  }
}
