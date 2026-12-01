import React, { useEffect, useRef, useState } from 'react';
import { Camera, Mic, RefreshCw, RotateCcw, Send, Square, Upload, Video, X } from 'lucide-react';
import { cameraBus, toWav } from '../platform/media';

/**
 * In-app camera (build.md §V9 · D61), as in the previous Vi: live rear-camera viewfinder, photo, video with sound
 * (timer, auto-stop at 30 s) and sound only (auto-stop at 20 s); then a preview with Retake / Send to Vi and an optional
 * question in any language. If the camera or microphone cannot be opened, the device's own picker is offered instead.
 */
export type CaptureMode = 'photo' | 'video' | 'sound';
const MAX_S = { video: 30, sound: 20 } as const;

interface Draft {
  file: File;
  url: string;
  kind: CaptureMode;
}

interface Props {
  mode: CaptureMode;
  onClose: () => void;
  onSend: (file: File, question: string) => void;
}

const fmt = (s: number) => `0:${String(s).padStart(2, '0')}`;

export const CameraSheet: React.FC<Props> = ({ mode: initialMode, onClose, onSend }) => {
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [question, setQuestion] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const fallbackRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef(0);
  const rafRef = useRef(0);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    cameraBus.grab = null;
    setReady(false);
  };

  // Open the camera (photo / video) or the microphone (sound) whenever the mode or the camera side changes.
  useEffect(() => {
    if (draft) return;
    let cancelled = false;
    setError(null);
    setReady(false);
    stopStream();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('The camera needs a secure (https) page here. You can use your phone camera or choose a file instead.');
      return;
    }
    const constraints: MediaStreamConstraints =
      mode === 'sound'
        ? { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } } // machine sound as it is
        : { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: mode === 'video' };
    navigator.mediaDevices
      .getUserMedia(constraints)
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        streamRef.current = s;
        if (mode !== 'sound' && videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play().catch(() => undefined);
          // Live (if on) can look through the camera while this screen is open: one small frame on request.
          cameraBus.grab = () => {
            const v = videoRef.current;
            if (!v || !v.videoWidth) return null;
            const scale = Math.min(1, 640 / v.videoWidth);
            const c = document.createElement('canvas');
            c.width = Math.round(v.videoWidth * scale);
            c.height = Math.round(v.videoHeight * scale);
            c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
            return c.toDataURL('image/jpeg', 0.7).split(';base64,')[1] || null;
          };
        }
        setReady(true);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setError(
          /denied|NotAllowed/i.test(String(e?.name) + String(e?.message))
            ? `Permission for the ${mode === 'sound' ? 'microphone' : 'camera'} was not given. You can allow it in the browser, or use your phone camera / a file instead.`
            : `The ${mode === 'sound' ? 'microphone' : 'camera'} could not be opened on this device. You can use your phone camera or choose a file instead.`,
        );
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, facing, draft]);

  // Release everything when the sheet closes.
  useEffect(
    () => () => {
      window.clearInterval(timerRef.current);
      cancelAnimationFrame(rafRef.current);
      if (recRef.current?.state === 'recording') recRef.current.stop();
      cameraBus.muteLive(false);
      stopStream();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const takePhoto = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob(
      (b) => {
        if (!b) return;
        const file = new File([b], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopStream();
        setDraft({ file, url: URL.createObjectURL(file), kind: 'photo' });
      },
      'image/jpeg',
      0.88,
    );
  };

  const startRecording = () => {
    const s = streamRef.current;
    if (!s || recording) return;
    const audioOnly = mode === 'sound';
    const types = audioOnly ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'] : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), ...(audioOnly ? {} : { videoBitsPerSecond: 2_500_000 }) });
    } catch {
      setError('Recording is not supported in this browser. You can use your phone camera or choose a file instead.');
      return;
    }
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      window.clearInterval(timerRef.current);
      cancelAnimationFrame(rafRef.current);
      setRecording(false);
      setLevel(0);
      cameraBus.muteLive(false); // Live listens again
      const type = (rec.mimeType || mime || (audioOnly ? 'audio/webm' : 'video/webm')).split(';')[0];
      let blob = new Blob(chunks, { type });
      let name = `${audioOnly ? 'sound' : 'video'}_${Date.now()}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      if (audioOnly) {
        try {
          blob = await toWav(blob);
          name = name.replace(/\.(webm|mp4)$/, '.wav');
        } catch {
          /* keep the original recording */
        }
      }
      stopStream();
      const file = new File([blob], name, { type: blob.type });
      setDraft({ file, url: URL.createObjectURL(file), kind: audioOnly ? 'sound' : 'video' });
    };
    cameraBus.muteLive(true); // Live must not answer while the worker records
    recRef.current = rec;
    rec.start(500);
    setRecording(true);
    setSecs(0);
    const t0 = Date.now();
    const max = audioOnly ? MAX_S.sound : MAX_S.video;
    timerRef.current = window.setInterval(() => {
      const el = Math.round((Date.now() - t0) / 1000);
      setSecs(el);
      if (el >= max && rec.state === 'recording') rec.stop();
    }, 250);
    if (audioOnly) {
      try {
        const ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(s).connect(an);
        const buf = new Float32Array(an.fftSize);
        const loop = () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 8));
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        /* the level meter is optional */
      }
    }
  };

  const stopRecording = () => {
    if (recRef.current?.state === 'recording') recRef.current.stop();
  };

  const retake = () => {
    if (draft) URL.revokeObjectURL(draft.url);
    setDraft(null);
    setQuestion('');
  };

  const send = () => {
    if (!draft) return;
    onSend(draft.file, question.trim());
  };

  const onFallbackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    stopStream();
    setDraft({ file: f, url: URL.createObjectURL(f), kind: f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'sound' : 'photo' });
  };

  const fallbackAccept = mode === 'photo' ? 'image/*' : mode === 'video' ? 'video/*' : 'audio/*';
  const max = mode === 'sound' ? MAX_S.sound : MAX_S.video;

  return (
    <div className="vi-camera absolute inset-0 z-[60] bg-white text-[#0f172a] flex flex-col" role="dialog" aria-label="Camera">
      <input ref={fallbackRef} type="file" accept={fallbackAccept} {...(mode !== 'sound' ? { capture: 'environment' as const } : {})} className="hidden" onChange={onFallbackFile} />

      {/* Header: mode tabs + close */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-1 bg-[#f1f5f9] rounded-full p-1">
          {(
            [
              ['photo', 'Photo', Camera],
              ['video', 'Video', Video],
              ['sound', 'Sound', Mic],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              disabled={recording}
              onClick={() => {
                if (draft) retake();
                setMode(m);
              }}
              className={`vi-cam-mode px-3 py-1.5 rounded-full text-[11.5px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                mode === m ? 'bg-[#005298] text-white' : 'text-[#475569]'
              }`}
              data-mode={m}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="vi-cam-close w-9 h-9 rounded-full bg-[#f1f5f9] flex items-center justify-center cursor-pointer" aria-label="Close camera">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Stage */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center mx-3 rounded-2xl bg-[#0b1120] text-white overflow-hidden">
        {draft ? (
          draft.kind === 'video' ? (
            <video key={draft.url} src={draft.url} controls playsInline className="vi-draft max-h-full max-w-full rounded-2xl bg-black" />
          ) : draft.kind === 'sound' ? (
            <div className="w-full max-w-sm space-y-3 text-center">
              <div className="text-sm font-bold">Sound recording · {fmt(Math.min(secs || 0, MAX_S.sound))}</div>
              <audio key={draft.url} src={draft.url} controls className="vi-draft w-full" />
            </div>
          ) : (
            <img src={draft.url} alt="Your photo" className="vi-draft max-h-full max-w-full rounded-2xl object-contain" />
          )
        ) : error ? (
          <div className="max-w-sm text-center space-y-3 px-4">
            <div className="text-sm font-semibold leading-snug">{error}</div>
            <button
              onClick={() => fallbackRef.current?.click()}
              className="vi-cam-fallback inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white text-[#0b1120] text-xs font-bold cursor-pointer"
            >
              <Upload className="w-4 h-4" /> {mode === 'sound' ? 'Choose a sound file' : 'Use phone camera or choose a file'}
            </button>
          </div>
        ) : mode === 'sound' ? (
          <div className="text-center space-y-4">
            <div
              className="mx-auto w-28 h-28 rounded-full bg-gradient-to-br from-[#4285f4] to-[#34a853] flex items-center justify-center transition-transform"
              style={{ transform: `scale(${1 + level * 0.35})` }}
            >
              <Mic className="w-10 h-10" />
            </div>
            <div className="text-xs text-white/80 max-w-[260px] mx-auto">
              {recording ? `Recording the machine sound… ${fmt(secs)} / ${fmt(max)}` : 'Hold the phone close to the machine (not touching moving parts), then tap record.'}
            </div>
          </div>
        ) : (
          <video ref={videoRef} muted playsInline autoPlay className="vi-viewfinder max-h-full max-w-full rounded-2xl bg-black object-contain" />
        )}
        {recording && mode === 'video' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#d93025] text-[11.5px] font-bold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" /> {fmt(secs)} / {fmt(max)}
          </div>
        )}
        {!ready && !error && !draft && mode !== 'sound' && <div className="absolute text-xs text-white/70">Opening the camera…</div>}
      </div>

      {/* Controls */}
      <div className="shrink-0 px-3 pt-3 pb-4 space-y-2.5">
        {draft ? (
          <>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
              dir="auto"
              placeholder="Add a question in any language (optional)…"
              className="vi-cam-question w-full rounded-full bg-[#f8fafc] border border-[#e2e8f0] px-4 py-2.5 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#005298]"
            />
            <div className="flex gap-2">
              <button onClick={retake} className="vi-cam-retake flex-1 py-2.5 rounded-full bg-[#f1f5f9] text-[#334155] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <RotateCcw className="w-4 h-4" /> Retake
              </button>
              <button onClick={send} className="vi-cam-send flex-[2] py-2.5 rounded-full bg-[#005298] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <Send className="w-4 h-4" /> Send to Vi
              </button>
            </div>
          </>
        ) : !error ? (
          <div className="flex items-center justify-center gap-6">
            <button
              onClick={() => fallbackRef.current?.click()}
              disabled={recording}
              className="w-11 h-11 rounded-full bg-[#f1f5f9] text-[#334155] flex items-center justify-center cursor-pointer disabled:opacity-40"
              aria-label="Choose a file instead"
              title="Choose a file instead"
            >
              <Upload className="w-4 h-4" />
            </button>
            {mode === 'photo' ? (
              <button onClick={takePhoto} disabled={!ready} className="vi-cam-shutter w-16 h-16 rounded-full bg-white border-4 border-[#005298] cursor-pointer disabled:opacity-40" aria-label="Take photo" />
            ) : recording ? (
              <button onClick={stopRecording} className="vi-cam-stop w-16 h-16 rounded-full bg-[#d93025] flex items-center justify-center cursor-pointer" aria-label="Stop recording">
                <Square className="w-6 h-6 fill-white" />
              </button>
            ) : (
              <button onClick={startRecording} disabled={!ready} className="vi-cam-record w-16 h-16 rounded-full bg-white border-4 border-[#e2e8f0] flex items-center justify-center cursor-pointer disabled:opacity-40" aria-label="Start recording">
                <span className="w-7 h-7 rounded-full bg-[#d93025]" />
              </button>
            )}
            <button
              onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
              disabled={recording || mode === 'sound'}
              className="vi-cam-flip w-11 h-11 rounded-full bg-[#f1f5f9] text-[#334155] flex items-center justify-center cursor-pointer disabled:opacity-40"
              aria-label="Switch camera"
              title="Switch camera"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        ) : null}
        {!draft && !error && (
          <div className="text-center text-[10.5px] text-[#64748b]">
            {mode === 'photo' ? 'Tap the white button to take a photo.' : mode === 'video' ? `Video with sound, up to ${MAX_S.video} seconds.` : `Machine sound, up to ${MAX_S.sound} seconds.`}
          </div>
        )}
      </div>
    </div>
  );
};
