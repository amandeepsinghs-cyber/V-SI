import React from 'react';
import { Cpu, Play, Radio, ShieldAlert, Wrench, Activity, Users, Compass } from 'lucide-react';
import type { McpCatalogItem, TraceEvent } from '../types/saathi';
import { ServicesBom } from './ServicesBom';

interface Props {
  traces: TraceEvent[];
  callCounts: Record<string, number>;
  lastLatencyMs: Record<string, number>;
  mcpCatalog: McpCatalogItem[];
  onSimulateFlow: (kind: 'hazard' | 'equipment') => void;
  onStartVoice: () => void;
}

// Vi's real building blocks. Each trace event names the system that was actually called.
const SUB_AGENTS = [
  { id: 'live_agent', title: 'Live voice', desc: 'Real-time voice in any Indian language', color: '#d93025', icon: ShieldAlert, tools: ['gemini_live'] },
  { id: 'knowledge_agent', title: 'Knowledge', desc: 'Safety-verified SOP lines, past fixes, asset register', color: '#1a73e8', icon: Wrench, tools: ['knowledge_base', 'asset_register'] },
  { id: 'workflow_agent', title: 'Requests and reports', desc: 'Raise, approve, close; reports from the log', color: '#188038', icon: Users, tools: ['request_log', 'reports'] },
  { id: 'context_agent', title: 'Site context', desc: 'Site from GPS or selection, live weather', color: '#e37400', icon: Activity, tools: ['site_weather'] },
  { id: 'visual_agent', title: 'Visual guides', desc: '3D view, illustration and animated guide (AI-generated)', color: '#7627bb', icon: Compass, tools: ['visual_guides'] },
];

/** Tab 5: Live Animated Interactive Google Cloud Multi-Agent Architecture Canvas (inspired by Agent of Change). */
export const LiveArchitectureTab: React.FC<Props> = ({
  traces,
  callCounts,
  lastLatencyMs,
  mcpCatalog,
  onSimulateFlow,
  onStartVoice,
}) => {
  const latest = traces[0];

  return (
    <div className="vi-arch h-full overflow-y-auto">
    <div className="min-h-full flex flex-col dot-grid-bg">
      {/* Control & Legend Header */}
      <div className="px-6 py-3 bg-white/90 backdrop-blur border-b border-[#e8eaed] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[11px] font-bold tracking-wider uppercase px-3 py-1 rounded-full bg-[#e8f0fe] text-[#1a73e8] border border-[#d2e3fc]">
            Vi · how each answer is put together (live)
          </span>
          <div className="flex items-center gap-3 text-[11px] text-[#5f6368] font-medium">
            <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-[#1a73e8]" /> Vi agent</span>
            <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-[#188038]" /> 5 service areas</span>
            <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-[#e37400]" /> Systems called (1 simulated)</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onSimulateFlow('hazard')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#dadce0] bg-white text-xs font-semibold text-[#202124] hover:border-[#d93025] hover:text-[#d93025] transition cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Ask about a hazard
          </button>
          <button
            onClick={() => onSimulateFlow('equipment')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#dadce0] bg-white text-xs font-semibold text-[#202124] hover:border-[#1a73e8] hover:text-[#1a73e8] transition cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Ask about a machine
          </button>
          <button
            onClick={onStartVoice}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1a73e8] text-white text-xs font-semibold hover:bg-[#1557b0] transition cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5" /> Start Live Voice
          </button>
        </div>
      </div>

      {/* Interactive Layered Canvas */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-[1380px] mx-auto w-full">
        {/* Root Orchestrator Hub */}
        <div className="flex justify-center">
          <div className="bg-white border-2 border-[#7627bb]/40 rounded-2xl px-6 py-4 shadow-md max-w-xl w-full relative">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#4f46e5] text-white text-[10px] font-bold px-3 py-0.5 rounded-full whitespace-nowrap">
              All-Language Auto-Detection • Context &amp; Cache Guardrails
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#4f46e5] text-white flex items-center justify-center shrink-0">
                  <Cpu className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#5f6368]">Vertex AI · Gemini</div>
                  <div className="text-base font-bold text-[#202124]">Vi agent</div>
                  <div className="text-xs text-[#5f6368]">Gemini on Vertex AI · understands photo, video, sound and text in any language</div>
                </div>
              </div>
              <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-[#f3e8fd] text-[#7627bb]">
                {callCounts['vi_agent'] || 0}x
              </span>
            </div>
          </div>
        </div>

        {/* 5 Specialist Sub-Agents */}
        <div className="border border-dashed border-[#188038]/40 rounded-2xl p-4 bg-white/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#188038] mb-3">
            Service areas
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {SUB_AGENTS.map((ag) => {
              const Icon = ag.icon;
              const count = callCounts[ag.id] || 0;
              const isHot = latest?.agent_name === ag.id;
              return (
                <div
                  key={ag.id}
                  style={{ borderTopColor: ag.color }}
                  className={`bg-white border border-[#e8eaed] border-t-[3px] rounded-xl p-3.5 transition ${
                    isHot ? 'ring-2 ring-[#1a73e8] shadow-md' : 'shadow-2xs'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <Icon className="w-4 h-4" style={{ color: ag.color }} />
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038]">
                      {count}x
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#202124]">{ag.title}</div>
                  <div className="text-[11px] text-[#5f6368] mt-0.5 leading-snug">{ag.desc}</div>
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {ag.tools.map((t) => (
                      <span key={t} className="text-[10px] font-mono bg-[#fef7e0] text-[#b06000] border border-[#fbbc04]/40 px-1.5 py-0.5 rounded">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Systems Vi calls */}
        <div className="border border-dashed border-[#1a73e8]/40 rounded-2xl p-4 bg-white/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#1a73e8] mb-3">
            Systems Vi calls (live counts; SAP / SCADA is simulated)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {mcpCatalog.map((mcp) => {
              const lat = lastLatencyMs[mcp.system];
              const isHot = latest?.system_name === mcp.system;
              return (
                <div
                  key={mcp.mcp_id}
                  className={`bg-white border border-[#dadce0] rounded-xl p-3 transition ${
                    isHot ? 'border-[#1a73e8] ring-2 ring-[#1a73e8]/30 shadow-md' : 'shadow-2xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#202124]">{mcp.system}</div>
                    {lat !== undefined && (
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038]">
                        {lat}ms
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-[#1a73e8] mt-0.5">{mcp.mcp_id}</div>
                  <div className="text-[11px] text-[#5f6368] mt-1 leading-snug">{mcp.description}</div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {mcp.tools.map((fn) => (
                      <span key={fn} className="text-[9.5px] font-mono bg-[#f8f9fa] border border-[#e8eaed] text-[#3c4043] px-1.5 py-0.5 rounded">
                        {fn}()
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Bottom Telemetry Ticker (Agent of Change style) */}
      <div className="px-6 py-2.5 bg-white border-t border-[#e8eaed] flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-2 truncate">
          <span className="w-2 h-2 rounded-full bg-[#188038] shrink-0" />
          {latest ? (
            <span className="truncate text-[#202124]">
              <strong className="text-[#1a73e8]">{latest.agent_name}</strong> →{' '}
              <strong className="text-[#7627bb]">{latest.system_name}</strong> →{' '}
              <span className="text-[#b06000]">{latest.tool_name}()</span> • {latest.summary}
              {latest.cached ? ' [CACHE HIT]' : ''} ({latest.latency_ms}ms)
            </span>
          ) : (
            <span className="text-[#5f6368]">Waiting for the next question. Ask Vi something, or use the buttons above.</span>
          )}
        </div>
        <span className="text-[11px] text-[#5f6368] shrink-0 ml-4">{traces.length} events recorded</span>
      </div>
    </div>
      <ServicesBom />
    </div>
  );
};
