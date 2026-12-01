/** Gemini 3.8 Live client: mic (PCM16 16 kHz) + camera frames (1 fps) up, model audio (PCM16 24 kHz) + transcripts down. */

const WORKLET = `
class Pcm16 extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      const out = new Int16Array(ch.length);
      for (let i = 0; i < ch.length; i++) { const s = Math.max(-1, Math.min(1, ch[i])); out[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
      this.buf.push(out); this.n += out.length;
      if (this.n >= 1600) { // ~100 ms at 16 kHz
        const all = new Int16Array(this.n); let o = 0;
        for (const b of this.buf) { all.set(b, o); o += b.length; }
        this.port.postMessage(all.buffer, [all.buffer]); this.buf = []; this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16', Pcm16);`;

export interface LiveHandle {
  stop: () => void;
  /** Send a typed message (or a [system update] context line) into the live conversation; queued until the session is ready. */
  sendText: (text: string) => void;
  /** Mute the mic stream to Live (e.g. while the worker records a clip). */
  muteMic: (muted: boolean) => void;
}

export async function startLive(opts: {
  demoId: string;
  grabFrame: () => string | null;
  onState: (s: 'connecting' | 'live' | 'speaking' | 'closed' | 'error', info?: string) => void;
  /** Running transcript of the current turn (what the worker said / what Vi is saying). */
  onTranscript: (role: 'user' | 'model', text: string) => void;
  /** The turn is over (or was interrupted): the transcripts so far form one exchange. */
  onTurnEnd: () => void;
  /** Vi raised a request by voice. */
  onRequest?: (request: any) => void;
  onReport?: (report: any) => void;
  /** Vi is running a deep check of the camera view (check_scene). */
  onChecking?: () => void;
  /** Result of a Live camera check: shown as a full answer card. */
  onFinding?: (finding: any) => void;
}): Promise<LiveHandle> {
  const code = ''; // no access code in the Vi front end (Google sign-in only)
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/v2/live/ws?demoId=${encodeURIComponent(opts.demoId)}&ui=vi&code=${encodeURIComponent(code)}`);
  ws.binaryType = 'arraybuffer';
  opts.onState('connecting');
  // Attach failure handlers immediately: a fast refusal (IAP 403, network) during mic setup must not be lost (it hung on
  // "Connecting…" forever). The real handlers below take over once setup is done.
  let earlyFail: string | null = null;
  ws.onclose = () => { earlyFail = earlyFail ?? 'could not connect'; };
  ws.onerror = () => { earlyFail = earlyFail ?? 'connection failed'; };

  let mic: MediaStream;
  let inCtx: AudioContext;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    inCtx = new AudioContext({ sampleRate: 16000 });
    await inCtx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
  } catch (err) {
    // No microphone (permission denied or no device): never leave the socket open behind a mic that is off.
    try { ws.close(); } catch { /* ignore */ }
    throw err;
  }
  const src = inCtx.createMediaStreamSource(mic);
  const node = new AudioWorkletNode(inCtx, 'pcm16');
  src.connect(node);
  let micMuted = false;
  node.port.onmessage = (e) => !micMuted && ws.readyState === WebSocket.OPEN && ws.send(e.data as ArrayBuffer);
  let ready = false;
  const queue: string[] = [];

  const outCtx = new AudioContext({ sampleRate: 24000 });
  let playAt = 0;
  const playing: AudioBufferSourceNode[] = [];
  const play = (buf: ArrayBuffer) => {
    const pcm = new Int16Array(buf);
    const ab = outCtx.createBuffer(1, pcm.length, 24000);
    const ch = ab.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const s = outCtx.createBufferSource();
    s.buffer = ab;
    s.connect(outCtx.destination);
    playAt = Math.max(playAt, outCtx.currentTime + 0.02);
    s.start(playAt);
    playAt += ab.duration;
    playing.push(s);
    s.onended = () => {
      playing.splice(playing.indexOf(s), 1);
      if (!playing.length) opts.onState('live');
    };
    opts.onState('speaking');
  };
  const flush = () => {
    playing.splice(0).forEach((s) => {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    });
    playAt = 0;
  };

  const frameTimer = window.setInterval(() => {
    const f = opts.grabFrame();
    if (f && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'frame', data: f }));
  }, 1000);

  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return play(e.data as ArrayBuffer);
    const m = JSON.parse(e.data) as { type: string; role?: 'user' | 'model'; text?: string; message?: string; connectMs?: number; request?: any; finding?: any; report?: any };
    if (m.type === 'ready') {
      ready = true;
      window.clearTimeout(connectTimer);
      queue.splice(0).forEach((t) => ws.send(JSON.stringify({ type: 'text', text: t })));
      opts.onState('live', `${m.connectMs} ms`);
    }
    else if (m.type === 'transcript' && m.text) opts.onTranscript(m.role === 'user' ? 'user' : 'model', m.text);
    else if (m.type === 'turn_complete') opts.onTurnEnd();
    else if (m.type === 'request' && m.request) opts.onRequest?.(m.request);
    else if (m.type === 'report' && m.report) opts.onReport?.(m.report);
    else if (m.type === 'checking') opts.onChecking?.();
    else if (m.type === 'finding' && m.finding) opts.onFinding?.(m.finding);
    else if (m.type === 'interrupted') {
      flush();
      opts.onTurnEnd();
    } else if (m.type === 'error') opts.onState('error', m.message);
  };
  let stopped = false;
  const connectTimer = window.setTimeout(() => {
    if (!ready && !stopped) fail('no answer from the live service');
  }, 15000);
  const fail = (why: string) => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(frameTimer);
    window.clearTimeout(connectTimer);
    try { ws.close(); } catch { /* ignore */ }
    mic.getTracks().forEach((t) => t.stop());
    if (inCtx.state !== 'closed') void inCtx.close();
    flush();
    if (outCtx.state !== 'closed') void outCtx.close();
    opts.onState('error', why);
  };
  const stop = () => {
    if (stopped) return; // idempotent: unmount + button + socket close may all call it
    stopped = true;
    window.clearInterval(frameTimer);
    window.clearTimeout(connectTimer);
    try {
      ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: 'end' }));
      ws.close();
    } catch {
      /* ignore */
    }
    mic.getTracks().forEach((t) => t.stop());
    if (inCtx.state !== 'closed') void inCtx.close();
    flush();
    if (outCtx.state !== 'closed') void outCtx.close();
    opts.onTurnEnd();
    opts.onState('closed');
  };
  ws.onclose = () => {
    if (stopped) return;
    if (!ready) return fail('could not connect'); // never connected: a failure, not a normal end
    stop(); // the server ended the session (time limit, restart): release the mic and audio
  };
  ws.onerror = () => fail(ready ? 'connection lost' : 'connection failed');
  if (earlyFail) setTimeout(() => fail(earlyFail!), 0); // refused while the mic was being set up
  const sendText = (text: string) => {
    if (stopped || !text.trim()) return;
    if (ready && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'text', text }));
    else queue.push(text);
  };
  const muteMic = (muted: boolean) => {
    micMuted = muted;
  };
  return { stop, sendText, muteMic };
}
