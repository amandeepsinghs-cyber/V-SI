import { useEffect, useRef, useState } from 'react';
import { setLiveFrameSource, useV2, type CaptureKind, type Draft } from './store2';
import { recordSpeech, stopSpeaking, type Recorder } from './voice2';

type Mode = 'idle' | 'camera' | 'recording-video' | 'recording-audio';
const MAX_S = { video: 30, audio: 20 } as const; // D32
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** When the live camera is on, asking a question (voice or text) automatically attaches the current frame. */
let frameGrabber: (() => string | null) | null = null;

/** Talk/Show bar: mic (voice question), record video+sound, record sound, photo, upload, type. */
export function TalkBar({ big = false, onStart }: { big?: boolean; onStart?: () => void }) {
  // D50: the text box is UNCONTROLLED and the bar subscribes only to what it shows — typing never fights re-renders
  // (Live timers, captions, level meters re-rendered the box many times a second; with some keyboards / IMEs the caret
  // jumped back and text appeared reversed).
  const busy = useV2((st) => st.busy);
  const draft = useV2((st) => !!st.draft);
  const liveState = useV2((st) => st.live?.state ?? null);
  const liveDown = useV2((st) => st.liveDown);
  const { talk, sendDraft, setDraft, liveStart, liveStop } = useV2.getState();
  const inputRef = useRef<HTMLInputElement>(null);
  const [hasText, setHasText] = useState(false);
  const readText = () => inputRef.current?.value ?? '';
  const clearText = () => {
    if (inputRef.current) inputRef.current.value = '';
    setHasText(false);
  };
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const recRef = useRef<Recorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => recRef.current?.cancel(), []);

  // typed question -> conversation (any language); with the camera on, the current frame goes along for a deep check
  const submit = async (t: string) => {
    if (busy) return;
    onStart?.();
    clearText();
    if (useV2.getState().draft) return sendDraft({ text: t }); // D32: the question goes WITH the clip
    await talk({ text: t, frame: frameGrabber?.() ?? null });
  };

  // D27: tap to speak in ANY language (Punjabi, Hindi, Odia …): the recording goes to Gemini, not the browser speech engine.
  // Stops by itself after a short pause, or tap again to send.
  // D34: the mic IS Gemini Live — tap to start a continuous conversation, tap again to end. With a clip waiting for
  // review, the mic records a spoken question for that clip instead. If Live cannot connect: record-and-reply (D36).
  const mic = async () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    if (useV2.getState().live) {
      liveStop();
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      useV2.getState().notify('The microphone needs HTTPS. Type your question instead.');
      return;
    }
    if (!useV2.getState().draft && !useV2.getState().liveDown) {
      onStart?.();
      if (await liveStart()) return;
    }
    if (busy) return;
    stopSpeaking();
    setListening(true);
    recRef.current = await recordSpeech(setLevel, (wav, err) => {
      setListening(false);
      setLevel(0);
      recRef.current = null;
      if (err) useV2.getState().notify(err);
      if (!wav) return;
      onStart?.();
      if (useV2.getState().draft) void sendDraft({ questionAudio: wav }); // spoken question about the clip, any language
      else void talk({ audio: wav, frame: frameGrabber?.() ?? null });
    });
  };

  // M4: attaching a file makes a draft (preview + optional question), it is not sent blindly
  const onFile = (f?: File) => {
    if (!f) return;
    onStart?.();
    attachFile(f, setDraft);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className={`talkbar${big ? ' big' : ''}`}>
      <button type="button" className={`tb-btn mic${listening ? ' on' : ''}${liveState ? ` live-${liveState}` : ''}`} onClick={() => void mic()}
        title={liveState ? 'End the live conversation' : draft ? 'Speak your question about this clip' : 'Talk to Vi live, in any language'}
        aria-label={liveState ? 'End live' : listening ? 'Stop and send' : 'Talk live'} style={listening ? { boxShadow: `0 0 0 ${2 + Math.round(level * 10)}px rgba(26,115,232,.25)` } : undefined}>
        {liveState ? (liveState === 'connecting' ? '…' : '■') : listening ? '■' : '🎙'}
      </button>
      <input
        ref={inputRef}
        className="tb-input"
        dir="auto"
        autoComplete="off"
        placeholder={liveState ? (liveState === 'connecting' ? 'Connecting to Vi live…' : '● Live · just talk, or type here · ■ ends')
          : listening ? 'Listening… speak in any language' : liveDown && !draft ? 'Live unavailable · 🎙 records a voice message' : draft ? 'Add a question about it (optional)…' : big ? 'Ask Vi anything, in any language, or show it a machine…' : 'Ask or speak in any language…'}
        onInput={(e) => { const h = !!(e.target as HTMLInputElement).value.trim(); if (h !== hasText) setHasText(h); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && (readText().trim() || draft)) void submit(readText()); }}
      />
      <button type="button" className="tb-btn" onClick={() => fileRef.current?.click()} title="Attach a photo, video, sound or PDF" aria-label="Attach">📎</button>
      <input ref={fileRef} type="file" hidden accept="image/*,video/*,audio/*,application/pdf" onChange={(e) => onFile(e.target.files?.[0])} />
      <button type="button" className="tb-send" disabled={busy || (!hasText && !draft)} onClick={() => void submit(readText())}>
        {busy ? 'Vi is thinking…' : draft ? 'Send' : 'Ask'}
      </button>
    </div>
  );
}

export function attachFile(f: File, setDraft: (d: Draft | null) => void) {
  const mime = f.type || 'application/octet-stream';
  const kind: Draft['kind'] = mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('image/') ? 'photo' : 'file';
  const icon = { video: '🎥', audio: '🔊', photo: '📷', file: '📄' }[kind];
  setDraft({ kind, blob: f, url: URL.createObjectURL(f), mime, label: `${icon} ${f.name}` });
}

/** Capture stage (D31/D32): live camera, video+sound and sound recording with tap start / tap stop, photo, then a
 *  preview with Send to Vi / Retake; the question can be typed or spoken in the talk bar and goes with the clip. */
export function CaptureStage({ sampleUrl, sampleImage }: { sampleUrl?: string | null; sampleImage?: string | null }) {
  const { busy, draft, setDraft, sendDraft } = useV2();
  const videoRef = useRef<HTMLVideoElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const [level, setLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [secs, setSecs] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    frameGrabber = null;
    setLiveFrameSource(null);
  }, []);
  useEffect(() => {
    setLiveFrameSource(mode === 'camera' || mode === 'recording-video' ? () => {
      const v = videoRef.current;
      if (!v || !v.videoWidth || !v.srcObject) return null;
      const c = document.createElement('canvas');
      const scale = Math.min(1, 768 / v.videoWidth);
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7).split(',')[1];
    } : null);
    useV2.getState().liveMute(mode === 'recording-video' || mode === 'recording-audio'); // the clip's sound is not a question to Live
    frameGrabber = mode === 'camera' ? () => {
      const v = videoRef.current;
      if (!v || !v.videoWidth) return null;
      const c = document.createElement('canvas');
      const scale = Math.min(1, 1280 / v.videoWidth);
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    } : null;
  }, [mode]);
  useEffect(() => setPreview(null), [sampleUrl, sampleImage]);

  const startCamera = async () => {
    setErr(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErr('Camera and microphone need HTTPS or localhost. Use upload or a sample clip.');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: true });
      streamRef.current = s;
      setMode('camera');
      setPreview(null);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play();
        }
      });
    } catch (e) {
      setErr(`Camera/mic unavailable: ${(e as Error).message}`);
    }
  };

  const record = async (audioOnly: boolean) => {
    if (recRef.current && recRef.current.state === 'recording') { // tap again = stop
      recRef.current.stop();
      return;
    }
    setErr(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErr('Camera and microphone need HTTPS or localhost. Use 📎 attach or a sample.');
      return;
    }
    setDraft(null);
    let s = streamRef.current;
    if (s && !audioOnly && !s.getVideoTracks().length) s = null;
    if (!s) {
      try {
        s = await navigator.mediaDevices.getUserMedia(audioOnly ? { audio: true } : { video: { facingMode: { ideal: 'environment' } }, audio: true });
        streamRef.current = s;
        if (!audioOnly) {
          setMode('camera');
          requestAnimationFrame(() => {
            if (videoRef.current) {
              videoRef.current.srcObject = s;
              void videoRef.current.play();
            }
          });
        }
      } catch (e) {
        setErr(`Microphone unavailable: ${(e as Error).message}`);
        return;
      }
    }
    const tracks = audioOnly ? s.getAudioTracks() : s.getTracks();
    const vmime = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(new MediaStream(tracks), audioOnly ? undefined : vmime ? { mimeType: vmime } : undefined);
    recRef.current = rec;
    const chunks: Blob[] = [];
    // level meter (both modes have sound)
    let ctx: AudioContext | null = null;
    let raf = 0;
    if (s.getAudioTracks().length) {
      ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(an);
      const buf = new Float32Array(an.fftSize);
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 8));
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    const t0 = Date.now();
    const max = audioOnly ? MAX_S.audio : MAX_S.video;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      cancelAnimationFrame(raf);
      void ctx?.close().catch(() => undefined);
      setLevel(0);
      window.clearInterval(iv);
      recRef.current = null;
      const secsTaken = Math.max(1, Math.round((Date.now() - t0) / 1000));
      const raw = new Blob(chunks, { type: rec.mimeType });
      if (audioOnly) {
        streamRef.current?.getVideoTracks().length ? setMode('camera') : (streamRef.current?.getTracks().forEach((t) => t.stop()), streamRef.current = null, setMode('idle'));
      } else setMode('camera');
      setDraft({ kind: audioOnly ? 'audio' : 'video', blob: raw, url: URL.createObjectURL(raw), mime: rec.mimeType || (audioOnly ? 'audio/webm' : 'video/webm'),
        label: audioOnly ? `🔊 Sound recording · ${fmt(secsTaken)}` : `🎥 Video with sound · ${fmt(secsTaken)}` });
    };
    setMode(audioOnly ? 'recording-audio' : 'recording-video');
    setSecs(0);
    rec.start(500);
    const iv = window.setInterval(() => {
      const el = Math.round((Date.now() - t0) / 1000);
      setSecs(el);
      if (el >= max && rec.state === 'recording') rec.stop();
    }, 250);
  };

  const photo = async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return startCamera();
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => b && setDraft({ kind: 'photo', blob: b, url: URL.createObjectURL(b), mime: 'image/jpeg', label: '📷 Photo' }), 'image/jpeg', 0.88);
  };

  // M1: a capture requested from Home starts as soon as the session opens
  const pending = useV2((st) => st.pendingCapture);
  useEffect(() => {
    if (!pending) return;
    useV2.getState().setPendingCapture(null);
    if (pending === 'video') void record(false);
    else if (pending === 'audio') void record(true);
    else if (mode === 'idle') void startCamera(); // 'photo' and 'camera' (Live sees what the worker sees)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  // G6 (V07 phone sensors, light): hold the phone on the guard / bearing housing for 8 s; the accelerometer summary goes to Vi.
  const canVibe = typeof window !== 'undefined' && 'DeviceMotionEvent' in window && navigator.maxTouchPoints > 0;
  const [vibe, setVibe] = useState(0);
  const vibration = async () => {
    const DM = (window as unknown as { DeviceMotionEvent: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
    if (DM.requestPermission && (await DM.requestPermission().catch(() => 'denied')) !== 'granted') {
      setErr('Motion sensor permission denied.');
      return;
    }
    const xs: number[] = [];
    const t0 = performance.now();
    const on = (e: DeviceMotionEvent) => {
      const a = e.acceleration ?? e.accelerationIncludingGravity;
      if (a && a.x != null && a.y != null && a.z != null) xs.push(Math.hypot(a.x, a.y, a.z));
    };
    window.addEventListener('devicemotion', on);
    setVibe(8);
    const iv = window.setInterval(() => setVibe((v) => Math.max(0, v - 1)), 1000);
    await new Promise((r) => setTimeout(r, 8000));
    window.removeEventListener('devicemotion', on);
    window.clearInterval(iv);
    setVibe(0);
    const secs = (performance.now() - t0) / 1000;
    if (xs.length < 40) {
      setErr('No motion-sensor data on this device. Use 🔊 Sound or 🎥 Record instead.');
      return;
    }
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const d = xs.map((v) => v - mean);
    const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length);
    const peak = Math.max(...d.map(Math.abs));
    const fs = xs.length / secs;
    let best = { f: 0, p: 0 };
    for (let f = 1; f < fs / 2; f += 0.5) {
      let re = 0, im = 0;
      d.forEach((v, i) => { re += v * Math.cos((2 * Math.PI * f * i) / fs); im -= v * Math.sin((2 * Math.PI * f * i) / fs); });
      const pw = re * re + im * im;
      if (pw > best.p) best = { f, p: pw };
    }
    await useV2.getState().talk({ text: `Phone vibration reading (accelerometer held against the machine for ${secs.toFixed(0)} s, ${fs.toFixed(0)} Hz sampling): ` +
      `RMS ${rms.toFixed(2)} m/s², peak ${peak.toFixed(2)} m/s², dominant ${best.f.toFixed(1)} Hz. Phone sensors are indicative only, not a calibrated vibration probe. ` +
      `Is this normal for this machine and what should I do?` });
  };

  const liveState = useV2((st) => st.live?.state);
  const recording = mode === 'recording-video' || mode === 'recording-audio';
  const showLive = mode !== 'idle' && !draft && !preview;
  const kindOf = (k: CaptureKind) => (k === 'video' ? mode === 'recording-video' : k === 'audio' ? mode === 'recording-audio' : false);
  return (
    <div className="stage">
      <div className={`stage-frame${recording ? ' rec' : ''}${busy ? ' scanning' : ''}${showLive ? ' live' : ''}`}>
        {draft ? (
          draft.kind === 'video' ? <video key={draft.url} src={draft.url} controls playsInline className="draft-media" />
          : draft.kind === 'audio' ? (
            <div className="draft-audio"><div className="draft-audio-icon">🔊</div><audio key={draft.url} src={draft.url} controls /></div>
          ) : draft.kind === 'photo' ? <img key={draft.url} src={draft.url} alt="Captured" className="scene-img" />
          : <div className="stage-empty"><div className="stage-empty-icon">📄</div><div>{draft.label}</div></div>
        ) : showLive ? (
          <video ref={videoRef} muted playsInline />
        ) : preview?.startsWith('data:image') ? (
          <img src={preview} alt="Captured" />
        ) : preview ? (
          <video src={preview} controls playsInline />
        ) : sampleImage ? (
          <img key={sampleImage} src={sampleImage} alt="Sample" className={sampleImage.includes('/commercial/') ? 'doc-img' : 'scene-img'} />
        ) : sampleUrl ? (
          <video key={sampleUrl} src={sampleUrl} controls playsInline loop />
        ) : mode === 'recording-audio' ? (
          <div className="draft-audio"><div className="draft-audio-icon rec-pulse">🔊</div><div className="level-bar"><i style={{ width: `${Math.round(level * 100)}%` }} /></div></div>
        ) : (
          <div className="stage-empty">
            <div className="stage-empty-icon">◎</div>
            <div>Record a video or a sound, take a photo, or talk to Vi in any language</div>
          </div>
        )}
        {showLive && !recording && <div className="live-badge">● CAMERA{liveState ? ' · Vi SEES THIS' : ''}</div>}
        {liveState && <div className={`live-pill ${liveState}`}>{liveState === 'connecting' ? 'Connecting to Vi live…' : liveState === 'speaking' ? '🔊 Vi is speaking' : '🎙 Live · listening'}</div>}
        {!draft && !showLive && !preview && sampleImage && <div className="sample-badge">{sampleImage.includes('/commercial/') ? 'Synthetic demo invoice' : 'AI-generated sample photo · not a real site'}</div>}
        {!draft && !showLive && !preview && !sampleImage && sampleUrl && <div className="sample-badge">AI-generated sample · not a real recording</div>}
        {recording && (
          <div className="rec-badge">● REC {fmt(secs)} / {fmt(mode === 'recording-audio' ? MAX_S.audio : MAX_S.video)} · {mode === 'recording-audio' ? 'sound' : 'video + sound'}
            <span className="rec-level"><i style={{ width: `${Math.round(level * 100)}%` }} /></span></div>
        )}
        {draft && !busy && (
          <div className="draft-bar">
            <span className="draft-lbl">{draft.label} · add a question below (optional)</span>
            <button type="button" className="ghost-btn" onClick={() => setDraft(null)}>↺ Retake</button>
            <button type="button" className="send-btn" onClick={() => void sendDraft({})}>Send to Vi ▶</button>
          </div>
        )}
        {busy && <span className="scan-line" />}
        {busy && <div className="stage-status">Vi is looking and listening…</div>}
      </div>
      {err && <div className="stage-err">{err}</div>}
      <div className="stage-controls">
        <button type="button" className="cap-btn cam-btn" onClick={() => void startCamera()} disabled={busy || recording}><span className="ci">◎</span><span className="cl">Camera</span></button>
        <button type="button" className={`cap-btn cap-video${kindOf('video') ? ' recording' : ''}`} onClick={() => void record(false)} disabled={busy || mode === 'recording-audio'}
          title={`Record video with sound (tap again to stop, max ${MAX_S.video} s)`}>
          <span className="ci">{kindOf('video') ? '■' : '🎥'}</span><span className="cl">{kindOf('video') ? `Stop ${fmt(secs)}` : 'Video'}</span>
        </button>
        <button type="button" className={`cap-btn cap-sound${kindOf('audio') ? ' recording' : ''}`} onClick={() => void record(true)} disabled={busy || mode === 'recording-video'}
          title={`Record a sound (tap again to stop, max ${MAX_S.audio} s)`}>
          <span className="ci">{kindOf('audio') ? '■' : '🔊'}</span><span className="cl">{kindOf('audio') ? `Stop ${fmt(secs)}` : 'Sound'}</span>
        </button>
        <button type="button" className={`cap-btn cap-photo${mode === 'camera' && !draft ? ' ready' : ''}`} onClick={() => void photo()} disabled={busy || recording}
          title={mode === 'camera' ? 'Take the photo' : 'Open the camera'}>
          <span className="ci">📷</span><span className="cl">{mode === 'camera' && !draft ? 'Snap' : 'Photo'}</span>
        </button>
        {canVibe && (
          <button type="button" className="cap-btn cap-vibe" onClick={() => void vibration()} disabled={busy || recording || vibe > 0} title="Hold the phone on the machine for 8 s">
            <span className="ci">📳</span><span className="cl">{vibe > 0 ? `${vibe}s` : 'Vibration'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
