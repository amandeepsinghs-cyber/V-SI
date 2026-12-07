// Full-screen Live mode (merge.md P7, owner requests I-47/I-48) — like Gemini Live. The mic starts it with the camera OFF (voice
// only); camera menu → Live (or the camera button here) turns the camera on. Vi listens and talks, and with the camera on
// Vi watches continuously (one small frame a second goes to Live; Vi is told when the camera goes on or off, P2).
// Light screen when the camera is off (CR1); only the camera viewfinder is dark.
import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Image as ImageIcon, MessageSquare, PhoneOff, Radio, SwitchCamera, Video } from 'lucide-react';
import { cameraBus } from '../platform/media';

export const LiveMode: React.FC<{
  caption: string;
  speaking: boolean;
  onEnd: () => void;
  onMinimise: () => void;
  /** I-48: the mic starts Live with the camera OFF; camera menu → Live bumps this to turn the camera on. */
  cameraRequest?: number;
  /** I-49: the current exchange as text — what the worker said and what Vi says */
  turn?: { user: string; model: string };
  firstName?: string;
  /** I-74: the camera button offers Photo · Video · Upload · Live camera; photo / video / upload leave Live mode for the normal capture (Live keeps running). */
  onCapture?: (kind: 'photo' | 'video' | 'upload') => void;
}> = ({ caption, speaking, onEnd, onMinimise, cameraRequest = 0, turn = { user: '', model: '' }, firstName = 'You', onCapture }) => {
  const [pickOpen, setPickOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turn.user, turn.model]);
  const [cameraOn, setCameraOn] = useState(cameraRequest > 0);
  useEffect(() => {
    if (cameraRequest > 0) setCameraOn(true);
  }, [cameraRequest]);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [camError, setCamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let cancelled = false;
    const stop = () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      cameraBus.grab = null; // frames stop → Live is told the camera is off (P2)
    };
    if (!cameraOn) {
      stop();
      return;
    }
    setCamError(null);
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        streamRef.current = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play().catch(() => undefined);
        }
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
      })
      .catch(() => {
        if (!cancelled) {
          setCamError('The camera could not be opened. Vi can still hear you.');
          setCameraOn(false);
        }
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, [cameraOn, facing]);

  const btn = 'w-12 h-12 rounded-full flex items-center justify-center shadow-sm cursor-pointer transition';
  return (
    <div className="vi-live-mode absolute inset-0 z-40 flex flex-col overflow-hidden" data-camera={cameraOn ? 'on' : 'off'} data-facing={facing}>
      {cameraOn ? (
        <video ref={videoRef} className="vi-live-preview absolute inset-0 w-full h-full object-cover bg-black" muted playsInline autoPlay
          style={facing === 'user' ? { transform: 'scaleX(-1)' } : undefined} />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-[#ffffff] via-[#f3f7ff] to-[#e8f0fe]" />
      )}

      {/* top: status */}
      <div className="relative z-10 px-4 pt-4 flex items-center justify-between gap-2">
        <span className="vi-live-badge inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/90 text-[#0b2545] text-[11px] font-bold shadow-sm">
          <span className="w-2 h-2 rounded-full bg-[#d93025] animate-pulse" /> Live{cameraOn ? ' · Vi can see' : ''}
        </span>
        <span className="px-2.5 py-1 rounded-full bg-white/90 text-[10px] font-semibold text-[#475569] shadow-sm">
          {speaking ? 'Vi is speaking' : 'Listening…'}
        </span>
      </div>

      {/* centre: orb (smaller over the camera so the view stays clear) */}
      <div className="relative z-10 flex-1 flex items-center justify-center">
        <div className={`vi-live-orb vi-vedanta-orb transition-all duration-300 ${cameraOn ? 'w-20 h-20 opacity-95' : 'w-40 h-40'} ${speaking ? 'speaking' : ''}`} />
      </div>

      {/* I-49: both sides as text — what the worker said (right) and what Vi says (left) */}
      <div ref={scrollRef} className="vi-live-transcript relative z-10 px-4 pb-3 max-h-[38%] overflow-y-auto flex flex-col gap-2">
        {(camError || (caption && !turn.user && !turn.model)) && (
          <div className="vi-live-caption self-center max-w-[92%] text-center text-[12.5px] leading-snug font-semibold text-[#0b2545] bg-white/92 rounded-2xl px-4 py-2 shadow-sm">
            {camError || caption}
          </div>
        )}
        {turn.user && (
          <div className="vi-live-you self-end max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 bg-[#e8f0fe]/95 text-[#0b2545] shadow-sm">
            <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#00529B]">{firstName}</div>
            <div className="text-[13px] leading-snug font-medium">{turn.user}</div>
          </div>
        )}
        {turn.model && (
          <div className="vi-live-vi self-start max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2 bg-white/95 text-[#0b2545] shadow-sm border border-[#d5ecdf]">
            <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#008a43]">Vi</div>
            <div className="text-[13px] leading-snug font-medium">{turn.model}</div>
          </div>
        )}
      </div>

      {/* I-74: what the camera button offers when the camera is off — a photo first, Live camera only when the worker wants it */}
      {pickOpen && !cameraOn && (
        <div className="vi-live-pick relative z-20 mx-6 mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-white/95 p-3 shadow-lg border border-[#dbe7f3]">
          {([
            ['photo', 'Take a photo', Camera, 'bg-[#e8f0fe] text-[#1a73e8]'],
            ['video', 'Record a clip', Video, 'bg-[#fce8e6] text-[#d93025]'],
            ['upload', 'Upload', ImageIcon, 'bg-[#e6f4ea] text-[#188038]'],
          ] as const).map(([k, label, Icon, tone]) => (
            <button key={k} onClick={() => { setPickOpen(false); onCapture?.(k); }}
              className={`vi-live-pick-${k} py-2.5 rounded-xl ${tone} text-[12px] font-bold flex flex-col items-center gap-1 cursor-pointer`}>
              <Icon className="w-5 h-5" /> {label}
            </button>
          ))}
          <button onClick={() => { setPickOpen(false); setCameraOn(true); }}
            className="vi-live-pick-live py-2.5 rounded-xl bg-[#f3e8fd] text-[#8430ce] text-[12px] font-bold flex flex-col items-center gap-1 cursor-pointer">
            <Radio className="w-5 h-5" /> Live camera
          </button>
        </div>
      )}

      {/* controls */}
      <div className="relative z-10 px-6 pb-6 flex items-center justify-center gap-4">
        <button onClick={() => { if (cameraOn) setCameraOn(false); else if (onCapture) setPickOpen((v) => !v); else setCameraOn(true); }} title={cameraOn ? 'Turn camera off' : 'Camera: photo, video, upload or live'}
          className={`vi-live-cam ${btn} ${cameraOn ? 'bg-white text-[#0b2545]' : 'bg-[#e8f0fe] text-[#1a56db]'}`}>
          {cameraOn ? <CameraOff className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
        </button>
        <button onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} disabled={!cameraOn} title="Flip camera"
          className={`vi-live-flip ${btn} bg-white text-[#0b2545] disabled:opacity-40`}>
          <SwitchCamera className="w-5 h-5" />
        </button>
        <button onClick={onMinimise} title="Back to chat (Live keeps running)" className={`vi-live-min ${btn} bg-white text-[#0b2545]`}>
          <MessageSquare className="w-5 h-5" />
        </button>
        <button onClick={onEnd} title="End live voice" className={`vi-live-end ${btn} bg-[#d93025] text-white`}>
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
