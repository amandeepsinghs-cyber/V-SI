import React, { useState } from 'react';
import { Battery, Bell, ChevronLeft, Circle, Mic, Signal, Square, Wifi, X } from 'lucide-react';
import type { AndroidNotification } from '../types/saathi';

interface Props {
  children: React.ReactNode;
  micActive?: boolean;
  cameraActive?: boolean;
  notification?: AndroidNotification | null;
  onDismissNotification?: () => void;
  onBack?: () => void;
  onOpenFullScreen?: () => void;
  appName?: string;
}

/** Matte-Graphite Flagship Android Device Frame with Liquid Siri/Gemini Screen-Border Glow when listening. */
export const AndroidFrame: React.FC<Props> = ({
  children,
  micActive = false,
  cameraActive = false,
  notification,
  onDismissNotification,
  onBack,
  onOpenFullScreen,
  appName = 'Vi',
}) => {
  const [onHomeScreen, setOnHomeScreen] = useState(false);

  return (
    <div className="flex flex-col items-center">
      <div className="mb-3 inline-flex items-center gap-1 bg-white/90 backdrop-blur border border-[#e2e8f0] rounded-full p-1 shadow-xs">
        <button
          onClick={() => setOnHomeScreen(false)}
          className={`px-3.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
            !onHomeScreen ? 'bg-[#005298] text-white' : 'text-[#64748b] hover:text-[#0f172a]'
          }`}
        >
          {appName}
        </button>
        <button
          onClick={() => setOnHomeScreen(true)}
          className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
            onHomeScreen ? 'bg-[#005298] text-white' : 'text-[#64748b] hover:text-[#0f172a]'
          }`}
        >
          Android Home
        </button>
        {onOpenFullScreen && (
          <button
            onClick={onOpenFullScreen}
            className="px-3 py-1 rounded-full text-xs font-semibold text-[#1a73e8] hover:bg-[#e8f0fe] transition cursor-pointer"
          >
            Full App ↗
          </button>
        )}
      </div>

      {/* Flagship Matte-Graphite Titanium Bezel */}
      <div className="relative w-[392px] h-[786px] rounded-[46px] bg-[#16181d] p-[11px] shadow-[0_28px_70px_rgba(15,23,42,0.28)] ring-1 ring-white/15">
        <div className="relative w-full h-full rounded-[36px] bg-[#f8fafc] overflow-hidden flex flex-col">
          {/* Glowing Liquid Rainbow Screen Border while Mic is Active */}
          {micActive && <div className="liquid-screen-glow" />}

          {/* Android Status Bar */}
          <div className="h-9 px-5 bg-white/90 backdrop-blur flex items-center justify-between text-[11px] font-semibold text-[#0f172a] shrink-0 relative z-20">
            <span>12:04</span>
            <div className="w-3.5 h-3.5 rounded-full bg-[#16181d] absolute left-1/2 -translate-x-1/2" />
            <div className="flex items-center gap-1.5">
              {(micActive || cameraActive) && (
                <span className="inline-flex items-center gap-0.5 bg-[#34a853] text-white text-[9px] px-1.5 py-0.5 rounded-full shadow-xs">
                  <Mic className="w-2.5 h-2.5" />
                  LIVE
                </span>
              )}
              <Signal className="w-3 h-3 text-[#334155]" />
              <Wifi className="w-3 h-3 text-[#334155]" />
              <Battery className="w-3.5 h-3.5 text-[#334155]" />
            </div>
          </div>

          {/* Push Notification Banner */}
          {notification && (
            <div className="absolute top-11 left-3 right-3 z-40 bg-white/95 backdrop-blur-md text-[#0f172a] rounded-2xl p-3 shadow-2xl border border-[#e2e8f0] flow-card">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#fbbc04] to-[#ea4335] flex items-center justify-center shrink-0 mt-0.5">
                    <Bell className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div>
                    <div className="text-[10px] font-bold tracking-wider uppercase text-[#b06000]">{notification.app}</div>
                    <div className="text-xs font-semibold leading-snug">{notification.title}</div>
                    <div className="text-[11px] text-[#475569] mt-0.5 leading-snug">{notification.body}</div>
                  </div>
                </div>
                <button onClick={onDismissNotification} className="text-[#94a3b8] hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Screen Viewport */}
          <div className="flex-1 overflow-hidden relative">
            {onHomeScreen ? (
              <div className="h-full bg-gradient-to-b from-[#e8f0fe] via-[#f8fafc] to-[#f3e8ff] p-6 flex flex-col justify-between">
                <div className="mt-10">
                  <div className="text-5xl font-light tracking-tight text-[#0f172a]">12:04</div>
                  <div className="text-xs font-medium text-[#475569] mt-1">Odisha Site • Zone A • 31°C</div>
                </div>
                <div className="grid grid-cols-4 gap-4 mb-10">
                  <button
                    onClick={() => setOnHomeScreen(false)}
                    className="flex flex-col items-center gap-1.5 group cursor-pointer"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-white border border-[#cbd5e1] flex items-center justify-center shadow-lg group-hover:scale-105 transition p-1.5">
                      <img src="/vedanta-vi-logo.svg" alt="Vi" className="w-full h-full object-contain" />
                    </div>
                    <span className="text-[11px] font-semibold text-[#0f172a] text-center leading-tight">Vedanta VI</span>
                  </button>
                </div>
              </div>
            ) : (
              children
            )}
          </div>

          {/* Functional Android System Navigation Bar (Back, Home, Recents) */}
          <div className="h-9 bg-white/95 backdrop-blur border-t border-[#f1f5f9] flex items-center justify-around text-[#64748b] shrink-0 z-20">
            <button
              onClick={() => {
                if (onHomeScreen) {
                  setOnHomeScreen(false);
                } else {
                  onBack?.();
                  window.dispatchEvent(new CustomEvent('saathi-android-nav', { detail: 'back' }));
                }
              }}
              title="Back"
              className="px-6 py-2 rounded-full hover:bg-[#f1f5f9] hover:text-[#0f172a] active:scale-90 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                if (onHomeScreen) {
                  setOnHomeScreen(false);
                } else {
                  window.dispatchEvent(new CustomEvent('saathi-android-nav', { detail: 'home' }));
                }
              }}
              title="Voice Home"
              className="px-6 py-2 rounded-full hover:bg-[#f1f5f9] hover:text-[#0f172a] active:scale-90 transition cursor-pointer"
            >
              <Circle className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setOnHomeScreen(false);
                window.dispatchEvent(new CustomEvent('saathi-android-nav', { detail: 'recents' }));
              }}
              title="Recent Conversations"
              className="px-6 py-2 rounded-full hover:bg-[#f1f5f9] hover:text-[#0f172a] active:scale-90 transition cursor-pointer"
            >
              <Square className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
