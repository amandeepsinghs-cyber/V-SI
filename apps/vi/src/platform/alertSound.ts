/**
 * Real Web Audio API safety alert tones for Worker <-> Manager live demonstrations.
 * Plays an unmistakable 3-pulse urgent safety pager beep on the Manager's phone
 * and a warm 2-note confirmation chime on the Worker's phone when approved.
 */

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function playUrgentBeep(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + 0.02;
    // 3 urgent dual-tone safety alert pulses (beep-beep! beep-beep! beep-beep!)
    const pattern = [
      { t: 0.0, f: 980, d: 0.14 },
      { t: 0.17, f: 1320, d: 0.16 },
      { t: 0.42, f: 980, d: 0.14 },
      { t: 0.59, f: 1320, d: 0.16 },
      { t: 0.84, f: 980, d: 0.14 },
      { t: 1.01, f: 1320, d: 0.22 },
    ];
    for (const step of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(step.f, now + step.t);
      gain.gain.setValueAtTime(0.001, now + step.t);
      gain.gain.linearRampToValueAtTime(0.22, now + step.t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + step.t + step.d);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + step.t);
      osc.stop(now + step.t + step.d + 0.02);
    }
  } catch {
    /* audio optional */
  }
}

export function playApprovalChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + 0.02;
    [
      { t: 0.0, f: 587.33, d: 0.16 },
      { t: 0.15, f: 880.0, d: 0.28 },
    ].forEach((step) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(step.f, now + step.t);
      gain.gain.setValueAtTime(0.001, now + step.t);
      gain.gain.linearRampToValueAtTime(0.16, now + step.t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + step.t + step.d);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + step.t);
      osc.stop(now + step.t + step.d + 0.02);
    });
  } catch {
    /* audio optional */
  }
}
