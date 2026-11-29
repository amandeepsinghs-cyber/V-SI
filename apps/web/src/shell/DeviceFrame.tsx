import type { ReactNode } from 'react';
import './shell.css';

/**
 * Pixel-proportioned phone bezel (412 × 915 CSS px, ~20:9) used when Mobile view is shown on a wide screen.
 * The screen is a CSS container (container-type: inline-size), so mobile components
 * respond to the frame width, not the laptop viewport.
 */
export function DeviceFrame({ children }: { children: ReactNode }) {
  return (
    <div className="device-stage">
      <div className="device-bezel" aria-label="Mobile preview">
        <div className="device-notch" />
        <div className="device-screen framed">{children}</div>
      </div>
    </div>
  );
}
