import React, { useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  ExternalLink,
  FileImage,
  ListChecks,
  MapPin,
  Maximize2,
  Play,
  Rows2,
  ShieldAlert,
  Ticket,
  Video,
  X,
} from 'lucide-react';
import { MachineStudio3D } from './MachineStudio3D';
import type { HazardCard, HazardWindow } from '../types/saathi';

interface Props {
  windows: HazardWindow[];
  allHazards: HazardCard[];
  onOpenHazard: (card: HazardCard, view?: HazardWindow['activeView']) => void;
  onCloseWindow: (windowId: string) => void;
  onToggleMinimize: (windowId: string) => void;
  onChangeSeverity: (windowId: string, severity: 'minor_kit' | 'major_abrupt') => void;
  onChangeView: (windowId: string, view: HazardWindow['activeView']) => void;
  onRaiseTicket: (win: HazardWindow) => Promise<void>;
  onLaunchStory?: (prompt: string) => void;
  compactHeader?: boolean;
}

export const HazardWindowStack: React.FC<Props> = ({
  windows,
  allHazards,
  onOpenHazard,
  onCloseWindow,
  onToggleMinimize,
  onChangeSeverity,
  onChangeView,
  onRaiseTicket,
  onLaunchStory,
  compactHeader = false,
}) => {
  const [layout, setLayout] = useState<'grid' | 'stack'>('grid');
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [videoSource, setVideoSource] = useState<Record<string, 'lms' | 'veo'>>({});
  const [ticketSending, setTicketSending] = useState<Record<string, boolean>>({});
  const [ticketSent, setTicketSent] = useState<Record<string, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  const handleRaise = async (win: HazardWindow) => {
    setTicketSending((p) => ({ ...p, [win.windowId]: true }));
    try {
      await onRaiseTicket(win);
      setTicketSent((p) => ({ ...p, [win.windowId]: true }));
    } finally {
      setTicketSending((p) => ({ ...p, [win.windowId]: false }));
    }
  };

  const useSideBySide = layout === 'grid' && windows.filter((w) => !w.minimized).length >= 2;

  return (
    <div className="h-full flex flex-col bg-[#f8fafc] overflow-hidden">
      {/* Multi-Window Console Top Bar */}
      <div className={`bg-white border-b border-[#e2e8f0] shrink-0 ${compactHeader ? 'px-3 py-2' : 'px-4 py-3'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00A651] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#0f172a] tracking-tight flex items-center gap-2">
                <span>Multi-Window Hazard Console</span>
                <span className="px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[10px] font-bold">
                  {windows.length} {windows.length === 1 ? 'window' : 'windows'} open
                </span>
              </div>
              <div className="text-[10.5px] text-[#64748b] truncate">
                Each hazard opens in its own dedicated window (3D Hands · Blueprint · Video · SOP) without overwriting earlier windows.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {windows.length >= 2 && (
              <div className="inline-flex items-center bg-[#f1f5f9] p-0.5 rounded-full border border-[#e2e8f0]">
                <button
                  onClick={() => setLayout('grid')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                    layout === 'grid' ? 'bg-white text-[#1a73e8] shadow-2xs' : 'text-[#64748b]'
                  }`}
                  title="Side-by-side windows"
                >
                  <Columns2 className="w-3 h-3" /> Side-by-side
                </button>
                <button
                  onClick={() => setLayout('stack')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                    layout === 'stack' ? 'bg-white text-[#1a73e8] shadow-2xs' : 'text-[#64748b]'
                  }`}
                  title="Stacked full-width windows"
                >
                  <Rows2 className="w-3 h-3" /> Stacked
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Open Window Pills + 5-Hazard Quick Launcher */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {windows.map((w) => (
            <div
              key={w.windowId}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full bg-[#eef4ff] border border-[#bfdbfe] text-[#0b3d91] text-[10.5px] font-bold"
            >
              <button
                onClick={() => {
                  if (w.minimized) onToggleMinimize(w.windowId);
                  document.getElementById(`hazard-win-${w.windowId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                className="inline-flex items-center gap-1 cursor-pointer"
              >
                <span className="px-1.5 py-0.2 rounded-full bg-[#1a73e8] text-white text-[9px]">#{w.windowNumber}</span>
                <span>{w.card.short_title}</span>
              </button>
              <button
                onClick={() => onCloseWindow(w.windowId)}
                className="w-4 h-4 rounded-full hover:bg-[#dbeafe] flex items-center justify-center cursor-pointer"
                aria-label={`Close ${w.card.short_title} window`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {allHazards.length > 0 && (
            <>
              {windows.length > 0 && <span className="text-[10px] text-[#94a3b8] mx-0.5">|</span>}
              <span className="text-[10px] font-bold text-[#64748b]">Open hazard:</span>
              {allHazards.map((hz) => {
                const already = windows.find((w) => w.card.hazard_id === hz.hazard_id);
                return (
                  <button
                    key={hz.hazard_id}
                    onClick={() => onOpenHazard(hz, '3d')}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                      already
                        ? 'bg-[#e6f4ea] border-[#a7f3d0] text-[#137333]'
                        : 'bg-white border-[#dadce0] text-[#334155] hover:border-[#1a73e8] hover:text-[#1a73e8]'
                    }`}
                    title={`Open ${hz.title} in its own visual window`}
                  >
                    {already ? `✓ #${already.windowNumber} ` : '+ '}
                    {hz.short_title}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Windows Body */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {windows.length === 0 ? (
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 text-center space-y-4 max-w-2xl mx-auto mt-4 shadow-2xs">
            <div className="text-sm font-extrabold text-[#0f172a]">
              Deterministic Multi-Window Visual Safety Studio
            </div>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Ask Vi by voice, chat, or camera about any industrial hazard — or click one of the 5 hazard playbooks below.
              Talking about an <strong>Oil Spill</strong> opens <strong>Window #1</strong>; talking next about a <strong>Fire Extinguisher</strong> opens <strong>Window #2</strong> right beside it without overwriting Window #1.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
              {allHazards.map((hz) => (
                <div
                  key={hz.hazard_id}
                  className="p-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] hover:border-[#1a73e8] transition space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0f172a]">{hz.title}</span>
                    <span className="text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full bg-white border border-[#e2e8f0] text-[#1a73e8]">
                      {hz.sop_id}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#64748b]">{hz.subtitle}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      onClick={() => onOpenHazard(hz, '3d')}
                      className="px-2.5 py-1 rounded-full bg-[#1a73e8] text-white text-[10px] font-bold cursor-pointer hover:bg-[#1557b0]"
                    >
                      Open Window
                    </button>
                    {onLaunchStory && hz.story?.prompt_minor && (
                      <button
                        onClick={() => onLaunchStory(hz.story!.prompt_minor)}
                        className="px-2.5 py-1 rounded-full bg-white border border-[#dadce0] text-[#334155] text-[10px] font-bold cursor-pointer hover:border-[#1a73e8] hover:text-[#1a73e8]"
                      >
                        ▶ Kit Story
                      </button>
                    )}
                    {onLaunchStory && hz.story?.prompt_major && (
                      <button
                        onClick={() => onLaunchStory(hz.story!.prompt_major)}
                        className="px-2.5 py-1 rounded-full bg-[#fef2f2] border border-[#fecaca] text-[#b91c1c] text-[10px] font-bold cursor-pointer hover:bg-[#fee2e2]"
                      >
                        🚨 Abrupt Story
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={`grid gap-3.5 ${useSideBySide ? 'grid-cols-1 2xl:grid-cols-2' : 'grid-cols-1'}`}>
            {windows.map((win) => {
              const branch = win.severity === 'major_abrupt' ? win.card.major_abrupt : win.card.minor_kit;
              const isMajor = win.severity === 'major_abrupt';
              const sending = !!ticketSending[win.windowId];
              const sent = !!ticketSent[win.windowId];

              return (
                <section
                  key={win.windowId}
                  id={`hazard-win-${win.windowId}`}
                  data-hazard-id={win.card.hazard_id}
                  data-window-number={win.windowNumber}
                  className="vi-hazard-window bg-white rounded-2xl border border-[#dadce0] shadow-xs overflow-hidden flex flex-col"
                  style={{ borderTopWidth: '3px', borderTopColor: isMajor ? '#dc2626' : win.card.accent_color || '#1a73e8' }}
                >
                  {/* Window Title Bar */}
                  <div className="px-3.5 py-2.5 bg-[#fcfdff] border-b border-[#e8eaed] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-extrabold text-white shrink-0"
                        style={{ backgroundColor: isMajor ? '#dc2626' : win.card.accent_color || '#1a73e8' }}
                      >
                        Window #{win.windowNumber}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#0f172a] truncate">{win.card.title}</div>
                        <div className="text-[10px] text-[#64748b] truncate">
                          {win.card.sop_id} · {win.card.category} · Deterministic asset binding
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onToggleMinimize(win.windowId)}
                        className="w-7 h-7 rounded-full bg-[#f1f5f9] hover:bg-[#e2e8f0] text-[#475569] flex items-center justify-center cursor-pointer"
                        title={win.minimized ? 'Expand window' : 'Minimize window'}
                      >
                        {win.minimized ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => onCloseWindow(win.windowId)}
                        className="w-7 h-7 rounded-full bg-[#f1f5f9] hover:bg-[#fee2e2] text-[#475569] hover:text-[#dc2626] flex items-center justify-center cursor-pointer"
                        title="Close window"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {!win.minimized && (
                    <>
                      {/* Severity Triage Switcher + Active Branch Alert */}
                      <div className={`px-3.5 py-2.5 border-b border-[#e8eaed] space-y-2 ${isMajor ? 'bg-[#fef2f2]' : 'bg-[#f8fafc]'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded-full border border-[#dadce0]">
                            <button
                              onClick={() => onChangeSeverity(win.windowId, 'minor_kit')}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition cursor-pointer ${
                                !isMajor
                                  ? 'bg-[#e6f4ea] text-[#137333]'
                                  : 'text-[#64748b] hover:text-[#0f172a]'
                              }`}
                            >
                              ✓ Contained · Kit Available
                            </button>
                            <button
                              onClick={() => onChangeSeverity(win.windowId, 'major_abrupt')}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition cursor-pointer ${
                                isMajor
                                  ? 'bg-[#dc2626] text-white'
                                  : 'text-[#64748b] hover:text-[#dc2626]'
                              }`}
                            >
                              🚨 Abrupt / Major · Evacuate
                            </button>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              isMajor
                                ? 'bg-[#fee2e2] text-[#991b1b] border border-[#fca5a5]'
                                : 'bg-[#fef3c7] text-[#92400e] border border-[#fde68a]'
                            }`}
                          >
                            {isMajor ? <ShieldAlert className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                            {branch.badge}
                          </span>
                        </div>

                        <div className={`text-[11px] leading-snug font-medium ${isMajor ? 'text-[#991b1b]' : 'text-[#334155]'}`}>
                          {branch.summary}
                        </div>
                      </div>

                      {/* 4 Deterministic View Tabs */}
                      <div className="px-3.5 pt-2.5 pb-2 bg-white border-b border-[#f1f5f9] flex flex-wrap items-center gap-1.5">
                        {[
                          { id: '3d' as const, label: '3D Hands Guide', icon: Box },
                          { id: 'blueprint' as const, label: 'Equipment Blueprint', icon: FileImage },
                          { id: 'video' as const, label: 'Hazard Video', icon: Video },
                          { id: 'kit' as const, label: 'Steps & Kit', icon: ListChecks },
                        ].map((tab) => {
                          const Icon = tab.icon;
                          const active = win.activeView === tab.id;
                          return (
                            <button
                              key={tab.id}
                              onClick={() => onChangeView(win.windowId, tab.id)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10.5px] font-bold transition cursor-pointer ${
                                active
                                  ? 'bg-[#1a73e8] text-white shadow-2xs'
                                  : 'bg-[#f1f5f9] text-[#475569] hover:bg-[#e2e8f0]'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Active View Surface */}
                      <div className="p-3.5 bg-white">
                        {win.activeView === '3d' && (
                          <div className="space-y-2">
                            <MachineStudio3D
                              key={`${win.windowId}-${win.card.scene_3d_key}`}
                              presetKeyOverride={win.card.scene_3d_key}
                              dynamicScene={{
                                title: win.card.title,
                                subtitle: win.card.subtitle,
                                sop_reference: win.card.sop_id,
                                parts: [],
                              }}
                              compact
                            />
                          </div>
                        )}

                        {win.activeView === 'blueprint' && (
                          <div className="space-y-3">
                            <div className={`grid gap-2.5 ${win.card.kit_photo_url ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
                              {win.card.kit_photo_url && (
                                <div className="relative rounded-xl overflow-hidden border border-[#e2e8f0] bg-[#f8fafc]">
                                  <div className="px-2.5 py-1 bg-[#f8fafc] border-b border-[#e2e8f0] text-[10px] font-extrabold text-[#005298]">
                                    Real Equipment / Kit Reference Photo
                                  </div>
                                  <img
                                    src={win.card.kit_photo_url}
                                    alt={`${win.card.title} field kit photo`}
                                    className="w-full h-[250px] object-cover bg-white block cursor-zoom-in"
                                    onClick={() => setLightbox({ url: win.card.kit_photo_url!, title: `${win.card.title} — Field Kit Photo` })}
                                  />
                                  <button
                                    onClick={() => setLightbox({ url: win.card.kit_photo_url!, title: `${win.card.title} — Field Kit Photo` })}
                                    className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/95 border border-[#dadce0] text-[9.5px] font-bold text-[#0f172a] shadow-xs cursor-pointer"
                                  >
                                    <Maximize2 className="w-2.5 h-2.5" /> Zoom
                                  </button>
                                </div>
                              )}
                              <div className="relative rounded-xl overflow-hidden border border-[#e2e8f0] bg-[#f8fafc]">
                                <div className="px-2.5 py-1 bg-[#f8fafc] border-b border-[#e2e8f0] text-[10px] font-extrabold text-[#0f172a]">
                                  Labeled Technical Blueprint
                                </div>
                                <img
                                  src={win.card.blueprint_url}
                                  alt={`${win.card.title} technical blueprint`}
                                  className="w-full h-[250px] object-contain bg-white block mx-auto cursor-zoom-in"
                                  onClick={() => setLightbox({ url: win.card.blueprint_url, title: `${win.card.title} — Technical Blueprint` })}
                                />
                                <button
                                  onClick={() => setLightbox({ url: win.card.blueprint_url, title: `${win.card.title} — Technical Blueprint` })}
                                  className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/95 border border-[#dadce0] text-[9.5px] font-bold text-[#0f172a] shadow-xs cursor-pointer"
                                >
                                  <Maximize2 className="w-2.5 h-2.5" /> Zoom
                                </button>
                              </div>
                            </div>

                            <div className="rounded-xl bg-[#f8fafc] border border-[#e2e8f0] p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1a73e8]">
                                  {win.card.kit_name} — Verified Components
                                </span>
                                <a
                                  href={win.card.blueprint_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1a73e8] hover:underline"
                                >
                                  Full image <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {win.card.kit_items.map((item, idx) => (
                                  <div key={idx} className="bg-white rounded-lg border border-[#e2e8f0] px-2.5 py-1.5">
                                    <div className="text-[11px] font-bold text-[#0f172a]">{item.name}</div>
                                    <div className="text-[10px] text-[#64748b]">{item.purpose}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        {win.activeView === 'video' && (() => {
                          const hasYt = !!win.card.youtube_id;
                          const mode = videoSource[win.windowId] || (hasYt ? 'lms' : 'veo');
                          return (
                            <div className="space-y-2.5">
                              {/* Branded Internal Vedanta Training Library Header */}
                              <div className="rounded-xl bg-[#f0f6ff] border border-[#bfdbfe] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#005298]">
                                    Vedanta Safety Training Library · {win.card.training_module_code || win.card.sop_id}
                                  </div>
                                  <div className="text-[11px] font-bold text-[#0f172a] truncate">
                                    {win.card.training_title || `${win.card.title} — Field Demonstration`}
                                  </div>
                                </div>
                                {hasYt && (
                                  <div className="inline-flex items-center bg-white p-0.5 rounded-full border border-[#bfdbfe] shrink-0">
                                    <button
                                      onClick={() => setVideoSource((p) => ({ ...p, [win.windowId]: 'lms' }))}
                                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold cursor-pointer ${
                                        mode === 'lms' ? 'bg-[#005298] text-white' : 'text-[#475569]'
                                      }`}
                                    >
                                      Training Module ({win.card.training_duration || 'HD'})
                                    </button>
                                    <button
                                      onClick={() => setVideoSource((p) => ({ ...p, [win.windowId]: 'veo' }))}
                                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold cursor-pointer ${
                                        mode === 'veo' ? 'bg-[#00A651] text-white' : 'text-[#475569]'
                                      }`}
                                    >
                                      Offline Clip
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div className="rounded-xl overflow-hidden border border-[#e2e8f0] bg-black">
                                {mode === 'lms' && hasYt ? (
                                  <iframe
                                    key={`yt-${win.card.youtube_id}`}
                                    src={`https://www.youtube-nocookie.com/embed/${win.card.youtube_id}?rel=0&modestbranding=1`}
                                    title={win.card.training_title || win.card.title}
                                    className="w-full h-[300px] border-0"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                  />
                                ) : (
                                  <video
                                    key={win.card.video_url}
                                    src={win.card.video_url}
                                    poster={win.card.poster_url}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="w-full max-h-[320px] bg-black"
                                  />
                                )}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#475569] bg-[#f8fafc] rounded-xl px-3 py-2 border border-[#e2e8f0]">
                                <span className="font-semibold flex items-center gap-1.5">
                                  <Play className="w-3 h-3 text-[#005298]" />
                                  Approved Vedanta LMS training module ({win.card.sop_id})
                                </span>
                                <span className="text-[10px] text-[#188038] font-bold">
                                  ✓ 100% matched to {win.card.short_title}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {win.activeView === 'kit' && (
                          <div className="space-y-3">
                            <div className="rounded-xl bg-[#f8fafc] border border-[#e2e8f0] p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0f172a]">
                                  {branch.label}
                                </span>
                                <span className="text-[10px] font-semibold text-[#64748b]">
                                  Clearance: {branch.evacuation_distance}
                                </span>
                              </div>
                              <div className="space-y-1.5">
                                {branch.steps.map((st, si) => {
                                  const key = `${win.windowId}-${win.severity}-${si}`;
                                  return (
                                    <label
                                      key={key}
                                      className="flex items-start gap-2 text-[11.5px] text-[#1e293b] bg-white rounded-lg border border-[#e2e8f0] px-2.5 py-2 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={!!checkedSteps[key]}
                                        onChange={() => setCheckedSteps((p) => ({ ...p, [key]: !p[key] }))}
                                        className="mt-0.5 accent-[#188038]"
                                      />
                                      <span className={checkedSteps[key] ? 'line-through text-[#94a3b8]' : ''}>
                                        <strong>{si + 1}.</strong> {st}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            {Array.isArray(win.card.verified_sop_lines) && win.card.verified_sop_lines.length > 0 && (
                              <div className="rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] p-3 space-y-1">
                                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#166534]">
                                  Verified Vedanta SOP Reference ({win.card.sop_id})
                                </div>
                                {win.card.verified_sop_lines.slice(0, 4).map((ln) => (
                                  <div key={ln.lineId} className="text-[10.5px] text-[#14532d]">
                                    <span className="font-mono font-bold">L{ln.n}</span> · {ln.text}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Persistent Action Footer (Kit Location + 1-Tap Ticket) */}
                      <div className="px-3.5 py-2.5 bg-[#f8fafc] border-t border-[#e8eaed] flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[10.5px] text-[#334155] min-w-0">
                          <MapPin className="w-3.5 h-3.5 text-[#005298] shrink-0" />
                          <span className="truncate">
                            <strong>Nearest Kit:</strong> {win.card.kit_location}
                          </span>
                        </div>

                        <button
                          disabled={sending || sent}
                          onClick={() => handleRaise(win)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[10.5px] font-bold transition cursor-pointer shrink-0 ${
                            sent
                              ? 'bg-[#e6f4ea] text-[#137333] border border-[#a7f3d0]'
                              : isMajor
                                ? 'bg-[#dc2626] hover:bg-[#b91c1c] text-white'
                                : 'bg-[#005298] hover:bg-[#004078] text-white'
                          }`}
                        >
                          {sent ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Ticket Logged ({branch.ticket.priority})
                            </>
                          ) : (
                            <>
                              <Ticket className="w-3.5 h-3.5" /> {sending ? 'Raising…' : branch.cta_label}
                            </>
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Screen Blueprint Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setLightbox(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#e2e8f0] flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-[#0f172a]">{lightbox.title}</div>
              <button
                onClick={() => setLightbox(null)}
                className="w-8 h-8 rounded-full bg-[#f1f5f9] hover:bg-[#e2e8f0] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 bg-[#f8fafc] flex items-center justify-center">
              <img src={lightbox.url} alt={lightbox.title} className="max-w-full max-h-[76vh] object-contain rounded-lg bg-white" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
