import { useEffect, useRef, useState } from 'react';
import { Button } from '../../design-system/components';

/**
 * Live rear-camera capture (Mobile view only). Requires a secure context (HTTPS or localhost).
 * Returns a base64 JPEG via onCapture.
 */
export function Camera({ onCapture, onClose }: { onCapture: (b64: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera needs HTTPS (or localhost). Use a preset scene or upload instead.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => {
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch((e: Error) => setError(`Camera unavailable: ${e.message}`));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    onCapture(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
  };

  return (
    <div className="stack">
      <div className="lens-frame">
        {error ? (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 20, color: '#fff', textAlign: 'center' }}>
            {error}
          </div>
        ) : (
          <video ref={videoRef} autoPlay playsInline muted />
        )}
        <span className="scan-grid" />
      </div>
      <div className="row">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="gradient" block onClick={capture} disabled={!!error}>◎ Capture &amp; analyse</Button>
      </div>
    </div>
  );
}
