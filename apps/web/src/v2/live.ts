/** Gemini 3.8 Live client: mic (PCM16 16 kHz) + camera frames (1 fps) up, model audio (PCM16 24 kHz) + transcripts down. */
import { useV2 } from './store2';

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
}

export async function startLive(opts: {
  demoId: string;
  grabFrame: () => string | null;
  onState: (s: 'connecting' | 'live' | 'speaking' | 'closed' | 'error', info?: string) => void;
}): Promise<LiveHandle> {
  const code = (() => {
    try {
      return localStorage.getItem('vsi_access_code') ?? '';
    } catch {
      return '';
    }
  })();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/v2/live/ws?demoId=${encodeURIComponent(opts.demoId)}&code=${encodeURIComponent(code)}`);
  ws.binaryType = 'arraybuffer';
  opts.onState('connecting');

  const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const inCtx = new AudioContext({ sampleRate: 16000 });
  await inCtx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
  const src = inCtx.createMediaStreamSource(mic);
  const node = new AudioWorkletNode(inCtx, 'pcm16');
  src.connect(node);
  node.port.onmessage = (e) => ws.readyState === WebSocket.OPEN && ws.send(e.data as ArrayBuffer);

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

  const st = useV2.getState();
  const frameTimer = window.setInterval(() => {
    const f = opts.grabFrame();
    if (f && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'frame', data: f }));
  }, 1000);

  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return play(e.data as ArrayBuffer);
    const m = JSON.parse(e.data) as { type: string; role?: 'user' | 'model'; text?: string; message?: string; connectMs?: number; request?: import('./api2').ReqRecord; finding?: import('./api2').Finding; report?: import('./api2').Report };
    if (m.type === 'ready') opts.onState('live', `${m.connectMs} ms`);
    else if (m.type === 'transcript' && m.text) st.liveText(m.role === 'user' ? 'worker' : 'vsi', m.text);
    else if (m.type === 'turn_complete') st.liveTurnEnd();
    else if (m.type === 'request' && m.request) st.addMyRequest(m.request);
    else if (m.type === 'checking') useV2.setState({ busy: true });
    else if (m.type === 'finding' && m.finding) st.liveFinding(m.finding);
    else if (m.type === 'report' && m.report) st.addReport(m.report);
    else if (m.type === 'tool') useV2.setState({ busy: false });
    else if (m.type === 'interrupted') {
      flush();
      st.liveTurnEnd();
    } else if (m.type === 'error') opts.onState('error', m.message);
  };
  let stopped = false;
  const stop = () => {
    if (stopped) return; // idempotent: unmount + button + socket close may all call it
    stopped = true;
    window.clearInterval(frameTimer);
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
    st.liveTurnEnd();
    opts.onState('closed');
  };
  ws.onclose = () => {
    if (!stopped) opts.onState('closed');
  };
  ws.onerror = () => opts.onState('error', 'connection failed');
  return { stop };
}
