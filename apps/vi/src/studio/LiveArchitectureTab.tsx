import React, { useEffect, useMemo, useState } from 'react';
import type { McpCatalogItem, TraceEvent } from '../types/saathi';
import { getStoredToken } from '../platform/api';
import { ServicesBom } from './ServicesBom';

/**
 * Architecture tab (I-52/I-53). Two views of one source of truth, both read from GET /api/architecture:
 *  - Target: the architecture Vedanta would run, every box with an honest status (Live today · Next · Simulated in the demo).
 *  - Technical (as built): the Live tools, models, routes and guardrails read from the code, with call counts from this session.
 * Nothing here is hard-coded in the UI, so the picture cannot drift from what runs.
 */
interface Props {
  traces: TraceEvent[];
  callCounts: Record<string, number>;
  lastLatencyMs: Record<string, number>;
  mcpCatalog: McpCatalogItem[];
  onSimulateFlow: (kind: 'hazard' | 'equipment') => void;
  onStartVoice: () => void;
}

type Status = 'live' | 'next' | 'simulated';
interface Item { name: string; status: Status; icon: string; detail: string }
interface TodayItem { name: string; icon: string; detail: string; tools?: string[]; simulated?: boolean }
interface TodayLayer { id: string; title: string; subtitle: string; items: TodayItem[] }
interface Layer { id: string; title: string; subtitle: string; items: Item[] }
interface Arch {
  target: Layer[];
  today: TodayLayer[];
  today_flow: string[];
  today_batch: string;
  target_flow: string[];
  counts: Record<Status, number>;
  as_built: {
    live_tools: { name: string; description: string; where: string }[];
    routes: { path: string; methods: string }[];
    models: { model: string; use: string }[];
    guardrails: string[];
  };
}

const STATUS: Record<Status, { label: string; cls: string; dot: string }> = {
  live: { label: 'Live today', cls: 'bg-[#e6f6ed] text-[#007a3d] border-[#b7e4c7]', dot: '#00A651' },
  next: { label: 'Next', cls: 'bg-[#e8f1fa] text-[#003d73] border-[#c4dbf0]', dot: '#0066b3' },
  simulated: { label: 'Simulated in the demo', cls: 'bg-[#fff6e0] text-[#8a5a00] border-[#f3dca0]', dot: '#e3a008' },
};

const Badge: React.FC<{ s: Status }> = ({ s }) => (
  <span className={`vi-arch-badge inline-flex items-center gap-1 shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${STATUS[s].cls}`}>
    <i className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS[s].dot }} />
    {STATUS[s].label}
  </span>
);

/** Columns left → right with an arrow between them (wraps on narrow screens; no sideways scroll). */
const Columns: React.FC<{ children: React.ReactNode[]; cls: string }> = ({ children, cls }) => (
  <div className={`${cls} flex flex-wrap gap-x-6 gap-y-4`}>
    {children.map((c, i) => (
      <div key={i} className="relative flex-1 min-w-[200px] flex">
        {c}
        {i < children.length - 1 && (
          <span aria-hidden className="absolute -right-[19px] top-1/2 -translate-y-1/2 text-[#0066b3] text-lg font-bold select-none">›</span>
        )}
      </div>
    ))}
  </div>
);

const Flow: React.FC<{ steps: string[]; cls: string; title: string }> = ({ steps, cls, title }) => (
  <div className={`${cls} mt-4 rounded-2xl bg-white border border-[#e1e6ee] p-4`}>
    <div className="text-[11px] font-bold uppercase tracking-wider text-[#0066b3] mb-2">{title}</div>
    <ol className="grid gap-x-6 gap-y-1.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
      {steps.map((st, i) => (
        <li key={i} className="vi-arch-step flex gap-2 text-[12px] text-[#3c4043] leading-snug">
          <span className="shrink-0 w-5 h-5 rounded-full text-[10.5px] font-bold text-white flex items-center justify-center" style={{ background: 'linear-gradient(135deg,#0066b3,#00A651)' }}>{i + 1}</span>
          <span>{st}</span>
        </li>
      ))}
    </ol>
  </div>
);

const LayerCard: React.FC<{ id: string; title: string; subtitle: string; children: React.ReactNode }> = ({ id, title, subtitle, children }) => (
  <section data-layer={id} className="vi-arch-layer w-full rounded-2xl bg-white border border-[#e1e6ee] overflow-hidden flex flex-col">
    <div className="px-4 py-3 border-b border-[#eef1f5]" style={{ background: 'linear-gradient(90deg, rgba(0,102,179,0.08), rgba(0,166,81,0.06))' }}>
      <div className="text-[13px] font-bold text-[#003d73]">{title}</div>
      <div className="text-[11px] text-[#5f6368]">{subtitle}</div>
    </div>
    <div className="p-3 space-y-2 flex-1">{children}</div>
  </section>
);

const Diagram: React.FC<{ src: string; cls: string; alt: string }> = ({ src, cls, alt }) => (
  <figure className={`${cls} rounded-2xl bg-white border border-[#e1e6ee] p-3`}>
    <img src={src} alt={alt} className="vi-arch-diagram-img block w-full h-auto" />
  </figure>
);

const SubHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="mt-6 mb-2 text-[11px] font-bold uppercase tracking-wider text-[#0066b3]">{children}</div>
);

export const LiveArchitectureTab: React.FC<Props> = ({ traces }) => {
  const [arch, setArch] = useState<Arch | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<'today' | 'target'>('today');

  useEffect(() => {
    const token = getStoredToken();
    fetch('/api/architecture', { headers: token ? { 'X-Vi-Persona': token } : {} })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setArch)
      .catch((e) => setErr(String(e?.message || e)));
  }, []);

  // Calls made in this session, per Live tool / system name (from the trace stream).
  const toolCalls = useMemo(() => {
    const m: Record<string, { n: number; ms: number }> = {};
    for (const t of traces) {
      for (const k of [t.tool_name, t.system_name]) {
        if (!k) continue;
        m[k] = m[k] || { n: 0, ms: 0 };
        m[k].n += 1;
        m[k].ms = t.latency_ms;
      }
    }
    return m;
  }, [traces]);

  return (
    <div className="vi-arch h-full overflow-y-auto overflow-x-hidden bg-[#f6f8fb]">
      <div className="px-6 py-3 bg-white border-b border-[#e8eaed] flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
        <div className="min-w-0">
          <div className="text-[11px] font-bold tracking-wider uppercase text-[#0066b3]">Vi · architecture</div>
          <div className="text-[15px] font-bold text-[#202124] leading-tight">
            {view === 'today' ? 'Architecture today · as built and running on Google Cloud' : 'Target architecture · Vedanta production, with what runs today'}
          </div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {arch && view === 'target' && (
            <div className="vi-arch-legend flex items-center gap-2 flex-wrap">
              {(['live', 'next', 'simulated'] as Status[]).map((s) => (
                <span key={s} className="flex items-center gap-1"><Badge s={s} /><b className="text-[11px] text-[#3c4043]">{arch.counts[s]}</b></span>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-full border border-[#dadce0] bg-[#f1f3f4] p-0.5" role="tablist">
            {(['today', 'target'] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                data-view={v}
                onClick={() => setView(v)}
                className={`vi-arch-toggle px-3.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${view === v ? 'bg-[#0066b3] text-white shadow-sm' : 'text-[#3c4043] hover:text-[#0066b3]'}`}
              >
                {v === 'today' ? 'Today · as built' : 'Target · Vedanta production'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {err && <div className="m-6 p-4 rounded-xl border border-[#f3dca0] bg-[#fff6e0] text-sm text-[#8a5a00]">Architecture could not be loaded ({err}).</div>}
      {!arch && !err && <div className="m-6 text-sm text-[#5f6368]">Loading…</div>}

      {arch && view === 'target' && (
        <div className="vi-arch-target px-6 py-5">
          <Diagram src="/arch/target.svg" cls="vi-arch-target-diagram" alt="Target architecture diagram for Vedanta production" />
          <Flow cls="vi-arch-target-flow" title="How a request flows in the target (numbers match the diagram)" steps={arch.target_flow} />
          <SubHead>Components · every box and its status</SubHead>
          <Columns cls="vi-arch-diagram">
            {arch.target.map((layer) => (
              <LayerCard key={layer.id} id={layer.id} title={layer.title} subtitle={layer.subtitle}>
                {layer.items.map((it) => (
                  <div key={it.name} data-status={it.status} className={`vi-arch-item rounded-xl border p-2.5 ${it.status === 'next' ? 'border-dashed border-[#c4dbf0] bg-[#fbfdff]' : 'border-[#e8eaed] bg-white'}`}>
                    <div className="flex items-start gap-2">
                      <img src={`/gcp/${it.icon}.svg`} alt="" className={`w-6 h-6 shrink-0 ${it.status === 'next' ? 'opacity-60' : ''}`} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-[#202124] leading-snug">{it.name}</div>
                        <div className="text-[11px] text-[#5f6368] leading-snug mt-0.5">{it.detail}</div>
                        <div className="mt-1.5"><Badge s={it.status} /></div>
                      </div>
                    </div>
                  </div>
                ))}
              </LayerCard>
            ))}
          </Columns>
          <p className="mt-3 text-[11px] text-[#5f6368]">
            "Live today" = built in this repository and covered by a test, running on Google Cloud (project v-si-516005, asia-south1).
            "Next" = in the target design, not built. "Simulated in the demo" = synthetic, labelled stand-in data.
          </p>
        </div>
      )}

      {arch && view === 'today' && (
        <div className="vi-arch-today px-6 pt-5">
          <Diagram src="/arch/today.svg" cls="vi-arch-today-diagram" alt="Architecture diagram of what runs today" />
          <Flow cls="vi-arch-today-flow" title="How a request flows today (numbers match the diagram)" steps={arch.today_flow} />
          <p className="mt-2 text-[11px] text-[#5f6368]">{arch.today_batch}</p>
          <SubHead>Components · what each box does</SubHead>
          <Columns cls="vi-arch-diagram">
            {arch.today.map((layer) => (
              <LayerCard key={layer.id} id={layer.id} title={layer.title} subtitle={layer.subtitle}>
                {layer.items.map((it) => (
                  <div key={it.name} data-sim={it.simulated ? '1' : '0'} className={`vi-arch-node rounded-xl border p-2.5 ${it.simulated ? 'border-[#f3dca0] bg-[#fffbf0]' : 'border-[#e8eaed] bg-white'}`}>
                    <div className="flex items-start gap-2">
                      <img src={`/gcp/${it.icon}.svg`} alt="" className="w-6 h-6 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-[#202124] leading-snug">{it.name}</div>
                        <div className="text-[11px] text-[#5f6368] leading-snug mt-0.5">{it.detail}</div>
                        {it.tools && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {it.tools.map((t) => <code key={t} data-tool={t} className="vi-arch-node-tool text-[10px] px-1.5 py-0.5 rounded bg-[#e8f1fa] text-[#003d73]">{t}</code>)}
                          </div>
                        )}
                        {it.simulated && <div className="mt-1.5"><Badge s="simulated" /></div>}
                      </div>
                    </div>
                  </div>
                ))}
              </LayerCard>
            ))}
          </Columns>
          <div className="mt-5 text-[11px] font-bold uppercase tracking-wider text-[#0066b3]">Technical detail · read from the code</div>
        </div>
      )}

      {arch && view === 'today' && (
        <div className="vi-arch-technical px-6 pt-2 pb-5 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))' }}>
          <section className="rounded-2xl bg-white border border-[#e1e6ee] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e8eaed] text-[12px] font-bold text-[#202124]">
              Live voice tools <span className="font-normal text-[#5f6368]">· Gemini Live can call these (app/v2/live.py)</span>
            </div>
            <table className="w-full text-[12px] table-fixed">
              <colgroup><col style={{ width: 175 }} /><col /><col style={{ width: 70 }} /></colgroup>
              <tbody>
                {arch.as_built.live_tools.map((t) => (
                  <tr key={t.name} data-tool={t.name} className="vi-arch-tool border-b border-[#f1f3f4] last:border-0">
                    <td className="px-4 py-2 align-top font-mono text-[11.5px] text-[#003d73] break-all">{t.name}</td>
                    <td className="px-2 py-2 align-top text-[#3c4043]">{t.description}</td>
                    <td className="px-4 py-2 align-top text-right text-[11px] text-[#5f6368]">{toolCalls[t.name] ? `${toolCalls[t.name].n} call${toolCalls[t.name].n > 1 ? 's' : ''}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-2xl bg-white border border-[#e1e6ee] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e8eaed] text-[12px] font-bold text-[#202124]">Models <span className="font-normal text-[#5f6368]">· all on Vertex AI</span></div>
            <table className="w-full text-[12px] table-fixed">
              <colgroup><col style={{ width: 190 }} /><col /></colgroup>
              <tbody>
                {arch.as_built.models.map((m) => (
                  <tr key={m.model} className="vi-arch-model border-b border-[#f1f3f4] last:border-0">
                    <td className="px-4 py-2 align-top font-mono text-[11.5px] text-[#003d73] break-all">{m.model}</td>
                    <td className="px-2 py-2 align-top text-[#3c4043]">{m.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-2xl bg-white border border-[#e1e6ee] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e8eaed] text-[12px] font-bold text-[#202124]">API routes <span className="font-normal text-[#5f6368]">· Cloud Run service vsi</span></div>
            <table className="w-full text-[12px] table-fixed">
              <colgroup><col style={{ width: 110 }} /><col /></colgroup>
              <tbody>
                {arch.as_built.routes.map((r) => (
                  <tr key={r.methods + r.path} className="vi-arch-route border-b border-[#f1f3f4] last:border-0">
                    <td className="px-4 py-1.5 align-top text-[10.5px] font-bold text-[#007a3d]">{r.methods}</td>
                    <td className="px-2 py-1.5 align-top font-mono text-[11.5px] text-[#3c4043] break-all">{r.path}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-2xl bg-white border border-[#e1e6ee] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e8eaed] text-[12px] font-bold text-[#202124]">Guardrails <span className="font-normal text-[#5f6368]">· enforced in the code and tested</span></div>
            <ul className="p-4 space-y-1.5 text-[12px] text-[#3c4043] list-disc pl-8">
              {arch.as_built.guardrails.map((g) => <li key={g} className="vi-arch-guardrail">{g}</li>)}
            </ul>
            <div className="px-4 pb-4">
              <div className="text-[11px] font-bold uppercase text-[#5f6368] mb-1">Recent calls (this session)</div>
              {traces.length === 0 ? (
                <div className="text-[11.5px] text-[#5f6368]">None yet. Ask Vi something on the phone and the calls appear here.</div>
              ) : (
                <ul className="space-y-1">
                  {traces.slice(0, 6).map((t) => (
                    <li key={t.trace_id} className="text-[11.5px] text-[#3c4043] flex gap-2 min-w-0">
                      <span className="font-mono text-[#003d73] shrink-0">{t.tool_name || t.system_name}</span>
                      <span className="truncate">{t.summary}</span>
                      <span className="ml-auto shrink-0 text-[#5f6368]">{t.latency_ms} ms</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      <ServicesBom />
    </div>
  );
};
