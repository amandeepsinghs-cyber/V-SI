// Full-screen Live mode (merge.md P7, owner requests I-47/I-48) — like Gemini Live. The mic starts it with the camera OFF (voice
// only); camera menu → Live (or the camera button here) turns the camera on. Vi listens and talks, and with the camera on
// Vi watches continuously (one small frame a second goes to Live; Vi is told when the camera goes on or off, P2).
// Light screen when the camera is off (CR1); only the camera viewfinder is dark.
import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, MessageSquare, PhoneOff, SwitchCamera } from 'lucide-react';
import { cameraBus } from '../platform/media';

export const LiveMode: React.FC<{
  caption: string;
  speaking: boolean;
  onEnd: () => void;
  onMinimise: () => void;
  /** I-48: the mic starts Live with the camera OFF; camera menu → Live bumps this to turn the camera on. */
  cameraRequest?: number;
}> = ({ caption, speaking, onEnd, onMinimise, cameraRequest = 0 }) => {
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
        <div
          className={`vi-live-orb rounded-full transition-all duration-300 ${cameraOn ? 'w-20 h-20 opacity-90' : 'w-40 h-40'} ${speaking ? 'scale-110' : 'scale-100'}`}
          style={{ background: 'radial-gradient(circle at 35% 30%, #8ab4f8, #4285f4 45%, #a142f4 75%, #24c1e0)', boxShadow: speaking ? '0 0 60px rgba(66,133,244,0.55)' : '0 0 28px rgba(66,133,244,0.35)', animation: 'pulse 2.4s ease-in-out infinite' }}
        />
      </div>

      {/* captions */}
      <div className="relative z-10 px-4 pb-3 min-h-[64px] flex items-end justify-center">
        {(caption || camError) && (
          <div className="vi-live-caption max-w-[92%] text-center text-[13px] leading-snug font-semibold text-[#0b2545] bg-white/92 rounded-2xl px-4 py-2 shadow-sm">
            {camError || caption}
          </div>
        )}
      </div>

      {/* controls */}
      <div className="relative z-10 px-6 pb-6 flex items-center justify-center gap-4">
        <button onClick={() => setCameraOn((v) => !v)} title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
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
