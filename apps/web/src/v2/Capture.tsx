import { useEffect, useRef, useState } from 'react';
import { blobToBase64, toWav } from './api2';
import { useV2 } from './store2';
import { recordSpeech, stopSpeaking, type Recorder } from './voice2';
import { startLive, type LiveHandle } from './live';

type Mode = 'idle' | 'camera' | 'recording-video' | 'recording-audio';

/** When the live camera is on, asking a question (voice or text) automatically attaches the current frame. */
let frameGrabber: (() => string | null) | null = null;

/** Talk/Show bar: mic (voice question), record video+sound, record sound, photo, upload, type. */
export function TalkBar({ big = false, onStart }: { big?: boolean; onStart?: () => void }) {
  const { ask, busy, talk } = useV2();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const recRef = useRef<Recorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => recRef.current?.cancel(), []);

  // typed question -> conversation (any language); with the camera on, the current frame goes along for a deep check
  const submit = async (t: string) => {
    if (busy) return;
    onStart?.();
    setText('');
    await talk({ text: t, frame: frameGrabber?.() ?? null });
  };

  // D27: tap to speak in ANY language (Punjabi, Hindi, Odia …): the recording goes to Gemini, not the browser speech engine.
  // Stops by itself after a short pause, or tap again to send.
  const mic = async () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    if (busy) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      useV2.getState().notify('The microphone needs HTTPS. Type your question instead.');
      return;
    }
    stopSpeaking();
    setListening(true);
    recRef.current = await recordSpeech(setLevel, (wav, err) => {
      setListening(false);
      setLevel(0);
      recRef.current = null;
      if (err) useV2.getState().notify(err);
      if (!wav) return;
      onStart?.();
      void talk({ audio: wav, frame: frameGrabber?.() ?? null });
    });
  };

  const onFile = async (f?: File) => {
    if (!f) return;
    onStart?.();
    let blob: Blob = f;
    let mime = f.type || 'application/octet-stream';
    if (mime.startsWith('audio/') && !/wav|mpeg|mp3|ogg|flac|aac/.test(mime)) {
      blob = await toWav(f);
      mime = 'audio/wav';
    }
    await ask({ text, media: [{ mimeType: mime, data: await blobToBase64(blob) }], mediaLabel: `📎 ${f.name}` });
    setText('');
  };

  return (
    <div className={`talkbar${big ? ' big' : ''}`}>
      <button type="button" className={`tb-btn mic${listening ? ' on' : ''}`} onClick={() => void mic()} title="Speak in any language (tap again to send)"
        aria-label={listening ? 'Stop and send' : 'Speak'} style={listening ? { boxShadow: `0 0 0 ${2 + Math.round(level * 10)}px rgba(26,115,232,.25)` } : undefined}>
        {listening ? '■' : '🎙'}
      </button>
      <input
        className="tb-input"
        value={text}
        placeholder={listening ? 'Listening… speak in any language' : big ? 'Ask V-SI anything, in any language, or show it a machine…' : 'Ask or speak in any language…'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && text.trim() && void submit(text)}
      />
      <button type="button" className="tb-btn" onClick={() => fileRef.current?.click()} title="Upload photo, video, sound or PDF" aria-label="Upload">⇪</button>
      <input ref={fileRef} type="file" hidden accept="image/*,video/*,audio/*,application/pdf" onChange={(e) => void onFile(e.target.files?.[0])} />
      <button type="button" className="tb-send" disabled={busy || !text.trim()} onClick={() => void submit(text)}>
        {busy ? 'V-SI is thinking…' : 'Ask'}
      </button>
    </div>
  );
}

/** Capture stage: live camera preview + record 8 s video with sound, record sound only, take photo. */
export function CaptureStage({ sampleUrl, sampleImage }: { sampleUrl?: string | null; sampleImage?: string | null }) {
  const { ask, busy } = useV2();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [secs, setSecs] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    frameGrabber = null;
  }, []);
  useEffect(() => {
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
    let s = streamRef.current;
    if (!s) {
      try {
        s = await navigator.mediaDevices.getUserMedia(audioOnly ? { audio: true } : { video: { facingMode: { ideal: 'environment' } }, audio: true });
        streamRef.current = s;
      } catch (e) {
        setErr(`Microphone unavailable: ${(e as Error).message}`);
        return;
      }
    }
    const tracks = audioOnly ? s.getAudioTracks() : s.getTracks();
    const rec = new MediaRecorder(new MediaStream(tracks), audioOnly ? undefined : { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      const raw = new Blob(chunks, { type: rec.mimeType });
      setMode(streamRef.current?.getVideoTracks().length ? 'camera' : 'idle');
      if (audioOnly) {
        const wav = await toWav(raw);
        await ask({ text: '', media: [{ mimeType: 'audio/wav', data: await blobToBase64(wav) }], mediaLabel: '🔊 8 s sound recording' });
      } else {
        setPreview(URL.createObjectURL(raw));
        await ask({ text: '', media: [{ mimeType: 'video/webm', data: await blobToBase64(raw) }], mediaLabel: '🎥 8 s video with sound' });
      }
    };
    setMode(audioOnly ? 'recording-audio' : 'recording-video');
    setSecs(8);
    rec.start();
    const iv = setInterval(() => setSecs((x) => x - 1), 1000);
    setTimeout(() => {
      clearInterval(iv);
      rec.stop();
    }, 8000);
  };

  const photo = async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return startCamera();
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    const data = c.toDataURL('image/jpeg', 0.88);
    setPreview(data);
    await ask({ text: '', media: [{ mimeType: 'image/jpeg', data: data.split(',')[1] }], mediaLabel: '📷 Photo' });
  };

  const [live, setLive] = useState<{ h: LiveHandle | null; state: string; info?: string; t0: number } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const iv = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(iv);
  }, [live]);
  // stop the live session only when the stage unmounts (not on every live-state change: that looped — React #185)
  const liveRef = useRef<LiveHandle | null>(null);
  useEffect(() => () => liveRef.current?.stop(), []);
  const toggleLive = async () => {
    if (live) {
      liveRef.current?.stop();
      liveRef.current = null;
      setLive(null);
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErr('Live voice needs HTTPS or localhost.');
      return;
    }
    const demoId = useV2.getState().demoId ?? 'OPEN';
    if (mode === 'idle') await startCamera(); // Live-first: V-SI should see what the worker sees
    setLive({ h: null, state: 'connecting', t0: Date.now() });
    try {
      const h = await startLive({
        demoId,
        grabFrame: () => {
          const v = videoRef.current;
          if (!v || !v.videoWidth || !v.srcObject) return null;
          const c = document.createElement('canvas');
          const scale = Math.min(1, 768 / v.videoWidth);
          c.width = Math.round(v.videoWidth * scale);
          c.height = Math.round(v.videoHeight * scale);
          c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
          return c.toDataURL('image/jpeg', 0.7).split(',')[1];
        },
        onState: (state, info) => setLive((cur) => (cur && (cur.state !== state || cur.info !== info) ? { ...cur, state, info } : cur)),
      });
      liveRef.current = h;
      setLive((cur) => (cur ? { ...cur, h } : { h, state: 'live', t0: Date.now() }));
    } catch (e) {
      setErr(`Live voice unavailable: ${(e as Error).message}`);
      setLive(null);
    }
  };

  const autoLive = useV2((st) => st.autoLive);
  useEffect(() => {
    if (autoLive && !live) {
      useV2.getState().setAutoLive(false);
      void toggleLive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLive]);

  // G6 (V07 phone sensors, light): hold the phone on the guard / bearing housing for 8 s; the accelerometer summary goes to V-SI.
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

  const recording = mode === 'recording-video' || mode === 'recording-audio';
  return (
    <div className="stage">
      <div className={`stage-frame${recording ? ' rec' : ''}${busy ? ' scanning' : ''}${mode !== 'idle' && !preview ? ' live' : ''}`}>
        {mode !== 'idle' && !preview ? (
          <video ref={videoRef} muted playsInline />
        ) : preview?.startsWith('data:image') ? (
          <img src={preview} alt="Captured" />
        ) : preview ? (
          <video src={preview} controls playsInline />
        ) : sampleImage ? (
          <img key={sampleImage} src={sampleImage} alt="Sample" className={sampleImage.includes('/commercial/') ? 'doc-img' : 'scene-img'} />
        ) : sampleUrl ? (
          <video key={sampleUrl} src={sampleUrl} controls playsInline loop />
        ) : (
          <div className="stage-empty">
            <div className="stage-empty-icon">◎</div>
            <div>Talk to V-SI in any language · show it a machine, a sound or a document</div>
          </div>
        )}
        {mode !== 'idle' && !preview && !recording && <div className="live-badge">● LIVE</div>}
        {!(mode !== 'idle' && !preview) && !preview && sampleImage && <div className="sample-badge">{sampleImage.includes('/commercial/') ? 'Synthetic demo invoice' : 'AI-generated sample photo · not a real site'}</div>}
        {!(mode !== 'idle' && !preview) && !preview && !sampleImage && sampleUrl && <div className="sample-badge">AI-generated sample · not a real recording</div>}
        {recording && <div className="rec-badge">● REC {secs}s · {mode === 'recording-audio' ? 'sound' : 'video + sound'}</div>}
        {busy && <span className="scan-line" />}
        {busy && <div className="stage-status">V-SI is looking and listening…</div>}
      </div>
      {err && <div className="stage-err">{err}</div>}
      {live?.state === 'error' && <div className="stage-err">Live: {live.info}</div>}
      <div className="stage-controls">
        <button type="button" className={`cap-btn live-btn primary-live${live ? ' on' : ''}`} onClick={() => void toggleLive()} disabled={recording}
          title="Talk with V-SI in real time (Gemini Live): it sees through the camera, answers by voice, checks and raises requests when you say so.">
          {live ? `■ Stop live ${live.state === 'speaking' ? '· speaking' : live.state === 'connecting' ? '· connecting' : live.state === 'error' ? '· error' : ''} ${Math.floor((Date.now() - live.t0) / 1000)}s` : '🎙 Talk live'}
        </button>
        <button type="button" className="cap-btn" onClick={() => void startCamera()} disabled={busy || recording}>◎<span className="lbl"> Camera</span></button>
        <button type="button" className="cap-btn primary" onClick={() => void record(false)} disabled={busy || recording}>🎥<span className="lbl"> Record 8 s</span></button>
        <button type="button" className="cap-btn" onClick={() => void record(true)} disabled={busy || recording}>🔊<span className="lbl"> Sound 8 s</span></button>
        <button type="button" className="cap-btn" onClick={() => void photo()} disabled={busy || recording}>📷<span className="lbl"> Photo</span></button>
        {canVibe && (
          <button type="button" className="cap-btn" onClick={() => void vibration()} disabled={busy || recording || vibe > 0} title="Hold the phone on the machine for 8 s">
            📳<span className="lbl">{vibe > 0 ? ` ${vibe}s` : ' Vibration'}</span>
          </button>
        )}

      </div>
    </div>
  );
}
