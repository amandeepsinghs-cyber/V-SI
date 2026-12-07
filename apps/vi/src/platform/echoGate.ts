/**
 * Echo gate for Live (merge.md P3, idea from Zuhaib's micCapture.ts, re-implemented).
 * While Vi is speaking, the phone speaker leaks into the mic; browser echo cancellation does not always remove it, and the
 * leaked audio can make Live think the worker interrupted. The gate drops QUIET mic chunks while Vi is speaking, and lets
 * chunks through once the worker is clearly talking (loud for 2 chunks in a row ≈ 200 ms), so the worker can still
 * interrupt. When Vi is silent nothing is ever dropped.
 */
export interface EchoGateOptions {
  /** RMS (0..1) a chunk must reach while Vi speaks to count as the worker talking. */
  speechRms?: number;
  /** Consecutive loud chunks needed before audio passes while Vi speaks. */
  hotChunks?: number;
}

export function rmsOf(pcm: Int16Array): number {
  if (!pcm.length) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i] / 0x8000;
    sum += v * v;
  }
  return Math.sqrt(sum / pcm.length);
}

/** Returns a function: (chunk, viSpeaking) → true if the chunk should be sent to Live. */
export function createEchoGate(opts: EchoGateOptions = {}): (pcm: Int16Array, viSpeaking: boolean) => boolean {
  const speechRms = opts.speechRms ?? 0.16;
  const hotChunks = opts.hotChunks ?? 5;
  let hot = 0;
  return (pcm, viSpeaking) => {
    if (!viSpeaking) {
      hot = 0;
      return true;
    }
    if (rmsOf(pcm) >= speechRms) hot += 1;
    else hot = 0;
    return hot >= hotChunks;
  };
}
