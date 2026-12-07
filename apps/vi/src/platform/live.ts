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
  /** Inject an uploaded photo directly into Gemini 3.8 Live for instant sub-second voice + vision conversation. */
  sendImage: (base64Jpeg: string, caption?: string, mediaUrl?: string, respond?: boolean) => void;
  /** Seed resumed chat history into the Live session without forcing a reply. */
  sendContext: (text: string) => void;
  /** Pause/resume listening in the SAME live conversation (zero reconnect latency). */
  muteMic: (muted: boolean) => void;
  isMuted: () => boolean;
}

export async function startLive(opts: {
  demoId: string;
  userId?: string;
  userName?: string;
  siteId?: string;
  /** Skip the initial "Hello I am Vi..." greeting when resuming an existing chat or immediately analyzing an uploaded photo. */
  skipGreeting?: boolean;
  grabFrame: () => string | null;
  /** info: 'reconnecting' / 'resumed' while Live recovers from a dropped connection (merge.md P1). */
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
  /** merge.md S4 + Progressive Safety Flow: SOP / machine / past fixes / hazard window / live CAD 3D / safety checklist / manager alert. */
  onShow?: (show: {
    what:
      | 'sop'
      | 'machine'
      | 'past_fixes'
      | 'hazard'
      | 'live_3d'
      | 'live_3d_request'
      | 'checklist'
      | 'manager_notified'
      | 'camera_cta'
      | 'close_visual';
    sopId?: string;
    n?: number | null;
    assetId?: string;
    hazard_card?: any;
    scene?: any;
    blueprint_url?: string;
    grounding_sources?: Array<{ title?: string; url?: string }>;
    machine_name?: string;
    focus_action?: string;
    auto_open_view?: '3d' | 'blueprint' | '3d_and_blueprint' | 'video' | 'kit';
    checklist?: any;
    alert?: any;
    camera_cta?: { mode: string; hazard_id?: string; prompt: string };
  }) => void;
  /** I-77: the conversation so far (text, photos, findings) — Live continues it instead of starting over. */
  context?: string;
  /** I-77: greet only when the conversation is new. */
  greet?: boolean;
}): Promise<LiveHandle> {
  const code = ''; // no access code in the Vi front end (Google sign-in only)
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = (resume?: string | null, reconnect = false) =>
    `${proto}://${location.host}/api/v2/live/ws?demoId=${encodeURIComponent(opts.demoId)}&ui=vi&code=${encodeURIComponent(code)}` +
    (opts.userId ? `&userId=${encodeURIComponent(opts.userId)}` : '') +
    (opts.userName ? `&userName=${encodeURIComponent(opts.userName)}` : '') +
    (opts.siteId ? `&siteId=${encodeURIComponent(opts.siteId)}` : '') +
    (resume ? `&resume=${encodeURIComponent(resume)}` : '') +
    (reconnect || opts.skipGreeting || opts.greet === false ? '&greet=0' : '');
  let ws = new WebSocket(url());
  ws.binaryType = 'arraybuffer';
  let resumeHandle: string | null = null; // P1: the server's session-resumption handle (sent as it changes)
  let reconnects = 0;
  const MAX_RECONNECTS = 3;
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
  let viSpokeUntil = 0; // Half-duplex + 500 ms hangover so Vi finishes every sentence cleanly without echo interruption
  node.port.onmessage = (e) => {
    if (micMuted || ws.readyState !== WebSocket.OPEN) return;
    if (playing.length > 0 || Date.now() < viSpokeUntil) return;
    ws.send(e.data as ArrayBuffer);
  };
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
    viSpokeUntil = Date.now() + Math.max(0, Math.ceil((playAt - outCtx.currentTime) * 1000)) + 650;
    playing.push(s);
    s.onended = () => {
      playing.splice(playing.indexOf(s), 1);
      if (!playing.length) {
        viSpokeUntil = Math.max(viSpokeUntil, Date.now() + 650);
        opts.onState('live');
      }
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

  // P2 (merge.md): Vi is told when the camera goes on or off (frames only flow while the camera screen is open)
  let cameraOn: boolean | null = null;
  let noFrameTicks = 0;
  const frameTimer = window.setInterval(() => {
    const f = opts.grabFrame();
    if (ws.readyState !== WebSocket.OPEN || !ready) return;
    if (f) {
      noFrameTicks = 0;
      if (cameraOn !== true) { cameraOn = true; ws.send(JSON.stringify({ type: 'camera', on: true })); }
      ws.send(JSON.stringify({ type: 'frame', data: f }));
    } else if (cameraOn === true && ++noFrameTicks >= 2) {
      cameraOn = false; // closed for ~2 s (not a single missed frame)
      ws.send(JSON.stringify({ type: 'camera', on: false }));
    }
  }, 1000);

  const onMessage = (e: MessageEvent) => {
    if (typeof e.data !== 'string') return play(e.data as ArrayBuffer);
    const m = JSON.parse(e.data) as { type: string; role?: 'user' | 'model'; text?: string; message?: string; connectMs?: number; request?: any; finding?: any; report?: any; handle?: string; status?: string; resumed?: boolean };
    if (m.type === 'ready') {
      const wasReady = ready;
      ready = true;
      reconnects = 0;
      window.clearTimeout(connectTimer);
      if (!wasReady && !m.resumed && opts.context) ws.send(JSON.stringify({ type: 'context', text: opts.context }));
      queue.splice(0).forEach((payload) => ws.send(payload));
      opts.onState('live', wasReady || m.resumed ? 'resumed' : `${m.connectMs} ms`);
    }
    else if (m.type === 'resume_handle' && m.handle) resumeHandle = m.handle;
    else if (m.type === 'status' && m.status === 'reconnecting') opts.onState('connecting', 'reconnecting');
    else if (m.type === 'status' && m.status === 'resumed') opts.onState('live', 'resumed');
    else if (m.type === 'transcript' && m.text) opts.onTranscript(m.role === 'user' ? 'user' : 'model', m.text);
    else if (m.type === 'turn_complete') opts.onTurnEnd();
    else if (m.type === 'request' && m.request) opts.onRequest?.(m.request);
    else if (m.type === 'report' && m.report) opts.onReport?.(m.report);
    else if (m.type === 'checking') opts.onChecking?.();
    else if (m.type === 'finding' && m.finding) opts.onFinding?.(m.finding);
    else if (m.type === 'show' && (m as any).show) opts.onShow?.((m as any).show);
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
  const attach = (sock: WebSocket) => {
    sock.binaryType = 'arraybuffer';
    sock.onmessage = onMessage;
    sock.onclose = () => {
      if (stopped || sock !== ws) return;
      if (!ready) return fail('could not connect'); // never connected: a failure, not a normal end
      // P1: the phone lost its connection mid-conversation → reconnect with the resumption handle (no second greeting)
      // (before the first handle arrives — about the first answer — it reconnects to a fresh session, still without a second greeting)
      if (reconnects < MAX_RECONNECTS) {
        reconnects += 1;
        opts.onState('connecting', 'reconnecting');
        flush();
        window.setTimeout(() => {
          if (stopped) return;
          ws = new WebSocket(url(resumeHandle, true));
          attach(ws);
        }, 600 * reconnects);
        return;
      }
      stop(); // the server ended the session (time limit, restart) or reconnecting failed: release the mic and audio
    };
    sock.onerror = () => {
      if (sock !== ws) return;
      if (!ready) fail('connection failed'); // after ready, onclose decides whether to reconnect
    };
  };
  attach(ws);
  if (earlyFail) setTimeout(() => fail(earlyFail!), 0); // refused while the mic was being set up
  // e2e only (merge.md P1): lets a test ask the server to drop this socket; enabled by localStorage vi_test_hooks=1
  if (localStorage.getItem('vi_test_hooks') === '1') (window as any).__viLiveTest = { send: (o: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(o)) };
  const enqueueJson = (obj: Record<string, unknown>) => {
    if (stopped) return;
    const raw = JSON.stringify(obj);
    if (ready && ws.readyState === WebSocket.OPEN) ws.send(raw);
    else queue.push(raw);
  };
  const sendText = (text: string) => {
    if (!text.trim()) return;
    enqueueJson({ type: 'text', text });
  };
  const sendImage = (base64Jpeg: string, caption = '', mediaUrl = '', respond = true) => {
    if (!base64Jpeg) return;
    enqueueJson({ type: 'image', data: base64Jpeg, caption, media_url: mediaUrl, respond });
  };
  const sendContext = (text: string) => {
    if (!text.trim()) return;
    enqueueJson({ type: 'context', text });
  };
  const muteMic = (muted: boolean) => {
    micMuted = muted;
  };
  const isMuted = () => micMuted;
  return { stop, sendText, sendImage, sendContext, muteMic, isMuted };
}
