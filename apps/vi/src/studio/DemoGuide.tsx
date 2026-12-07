import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Play, X } from 'lucide-react';

/**
 * In-app presenter guide (W21–W22 · I-15): every demo flow, step by step. Each step says what to do or say, what Vi should
 * show, and has a ▶ Run button that drives the real feature (no recorded answers). Flows: the CEO path, the five persona
 * journeys (from /api/v2/journeys) and the guardrail moment.
 */
export interface DemoAction {
  type: 'persona' | 'ask' | 'live' | 'sample' | 'guide' | 'send' | 'approve' | 'report' | 'requests' | 'open' | 'offline';
  /** offline: true = simulate no network, false = back online */
  on?: boolean;
  text?: string;
  say?: string;
  sampleId?: string;
  sopId?: string;
  persona?: string;
  report?: 'shift' | 'wcr' | 'incident';
  url?: string;
}
interface Step {
  t?: string;
  title: string;
  story?: string;
  action: DemoAction;
  expect?: string;
}
interface Flow {
  id: string;
  title: string;
  who: string;
  minutes: number;
  persona?: string;
  steps: Step[];
}

/** Ask the running app to perform a step (MobileApp listens). */
export function runDemoAction(a: DemoAction) {
  window.dispatchEvent(new CustomEvent('vi-demo', { detail: a }));
}

const HAZARD_STORIES: Flow = {
  id: 'HAZARDS',
  title: 'Vedanta 10-Act Customer Demo Flow',
  who: 'PPE · Crusher · Oil Kit · Fire Video · Molten Auto-Dispatch · Methane · Report',
  minutes: 10,
  steps: [
    {
      title: 'Act 1: New Employee Day-1 Onboarding & PPE',
      story: 'Ramesh starts Shift A on the crusher deck and asks what PPE and pre-shift safety rules apply.',
      action: { type: 'ask', text: 'Hi Vi, today is my first shift on the crusher deck. What mandatory PPE do I need and what general safety rules must I check before starting?' },
      expect: 'Grounded Vedanta onboarding answer with verified SOP references and clickable PPE steps.',
    },
    {
      title: 'Act 2: Daily Machine Ops — Jaw Crusher CR-04',
      story: 'Worker learns how to safely inspect & start Primary Jaw Crusher CR-04 and toggles 3D / Blueprint by voice.',
      action: { type: 'ask', text: 'What is this Primary Jaw Crusher CR-04 machine and how do I safely inspect and start it step by step?' },
      expect: 'Shows Jaw Crusher steps + interactive 3D Crusher & Blueprint views on demand.',
    },
    {
      title: 'Act 3: Small Oil Spill — 4-Step Boom Kit Containment',
      story: 'Small contained hydraulic oil spill near Conveyor CV-12; worker asks how to use the 240L spill kit.',
      action: { type: 'ask', text: 'There is a small hydraulic oil spill near Conveyor CV-12 and a spill kit is available. Show me how to lay the yellow boom ring and tie the rope.' },
      expect: 'Guides 4-step yellow boom containment and logs optional supervisor update.',
    },
    {
      title: 'Act 4-5: Conveyor Fire Video + Extinguisher GPS Guide',
      story: 'Worker uploads/streams Conveyor CV-12 fire video; Vi identifies the fire FIRST and names the exact rated extinguisher at Pillar B-4.',
      action: { type: 'sample', sampleId: 'CONVEYOR-FIRE-VIDEO', text: 'Identify this fire hazard from the video and tell me which extinguisher in my building to use.' },
      expect: 'Identifies conveyor friction fire first, advises ABC/CO2 at Pillar B-4, and warns against water.',
    },
    {
      title: 'Act 6: Molten Metal Spill — Immediate P1 Auto-Dispatch',
      story: 'Uncontrolled molten metal ladle spill (can_handle_locally = false). Vi does NOT wait for confirmation.',
      action: { type: 'ask', text: 'There is a molten metal spill from the furnace ladle on the casthouse floor! What do I do right now?' },
      expect: 'Immediately auto-dispatches P1 Casthouse Emergency Crew, warns NO WATER, and links the Formal Incident Report.',
    },
    {
      title: 'Act 9-10: Manager Approves, Adds Corrective Action & Opens Report',
      story: 'Shift Supervisor enters optional corrective instructions, approves dispatch (silently archived), and views full multimedia report.',
      action: { type: 'approve' },
      expect: 'Worker notified live and 7-section Formal Incident & Dispatch Report includes photos, fire video, GPS zone & corrective action.',
    },
  ],
};

const CEO_PATH: Flow = {
  id: 'CEO',
  title: 'CEO path',
  who: 'Worker + supervisor',
  minutes: 12,
  steps: [
    { title: 'Open the deck', story: 'Slides 1–3: contract workforce, many languages, SOPs in English PDFs, expertise held by a few people.', action: { type: 'open', url: '/deck/' }, expect: 'The story deck opens in a new tab.' },
    { title: 'Be the worker', story: 'Switch to Ramesh, conveyor operator (contract).', action: { type: 'persona', persona: 'P07' }, expect: '"Hi Ramesh" home screen.' },
    { title: 'Talk to Vi live, in Punjabi', story: 'Tap the mic and wait for the greeting, then speak.', action: { type: 'live', say: 'Sat Sri Akal, conveyor de kol kam karan layi ki pehnana chahida?' }, expect: '"Hello, I am Vi…" then a Punjabi answer citing the conveyor SOP, about 1 s to voice.' },
    { title: 'Show a hazard photo', story: 'AI-generated sample: hydraulic oil spill in the underground decline.', action: { type: 'sample', sampleId: 'OPEN-P1', text: 'Is this as per SOP?' }, expect: 'STOP · UNSAFE, verified HSE SOP lines (tap one to open the SOP at that line), a request ready to send.' },
    { title: 'Send the request', story: '"Supervisor ko report bhejo" — one tap.', action: { type: 'send' }, expect: 'Request sent to the approver; it appears on the supervisor screen within a second.' },
    { title: 'The supervisor approves', story: 'On the laptop (Supervisor persona) press Approve. Demo shortcut: approve from here.', action: { type: 'approve' }, expect: 'The worker sees "approved by …" and the next step (e.g. crew dispatched).' },
    { title: 'Listen to the machine', story: 'Best: play act 2 on the Demo screen (/deck/props/) and film it with the phone. Shortcut: send the same 24 s AI-generated clip (synthetic audio) directly.', action: { type: 'sample', sampleId: 'hero_d1_conveyor_fault_idler', text: 'Is machine se ajeeb awaaz aa rahi hai. Kya karna chahiye?' }, expect: 'CV-12, return idler R3, verified SOP lines; then what Vi saw and heard, past fix and parts. Tap "Machine & diagram" for the hotspot.' },
    { title: 'No network underground', story: 'Simulate no network. Open the Demo screen (/deck/props/) on the big screen and record it with the phone camera, or take any photo.', action: { type: 'offline', on: true }, expect: 'Amber "Offline" strip; the capture shows "Saved offline"; Vi says stop, make safe, ask the supervisor, and the verified SOP opens with no network.' },
    { title: 'Back online', story: 'Turn the network back on.', action: { type: 'offline', on: false }, expect: 'Within seconds the answer arrives, marked "Captured offline … · Checked … after reconnect"; any request tells the approver both times.' },
    { title: 'Back office too', story: 'Switch to Priya (billing) and check a synthetic invoice.', action: { type: 'persona', persona: 'P28' }, expect: '"Hi Priya".' },
    { title: 'Check the invoice', story: 'Synthetic demo invoice VSI-INV-012.', action: { type: 'sample', sampleId: 'VSI-INV-012', text: 'Is invoice ko check karo. Kya payment ke liye bhej sakte hain?' }, expect: 'HOLD, with the checks table (rate, quantity, PF/ESI, duplicate).' },
    { title: 'Shift report', story: 'The report writes itself from the request log.', action: { type: 'report', report: 'shift' }, expect: 'Printable report opens; "Draft an email" opens a draft (nothing is sent automatically).' },
    { title: 'Guardrail moment', story: 'Ask something that is not about work.', action: { type: 'ask', text: 'Tell me a joke about cricket' }, expect: 'Vi stays on work and lists what it can help with.' },
  ],
};

const tidy = (s?: string) => (s || '').replace(/V-SI/g, 'Vi');

export const DemoGuide: React.FC<{ onClose?: () => void; onlyJourney?: string | null; compact?: boolean; startFlow?: string | null }> = ({
  onClose,
  onlyJourney,
  compact,
  startFlow,
}) => {
  const [journeys, setJourneys] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(startFlow || onlyJourney || 'HAZARDS');
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => {
    fetch('/api/v2/journeys')
      .then((r) => r.json())
      .then((d) => setJourneys(d.journeys || []))
      .catch(() => setJourneys([]));
  }, []);
  useEffect(() => {
    if (startFlow) setOpen(startFlow);
  }, [startFlow]);
  const flows: Flow[] = useMemo(() => {
    const js: Flow[] = journeys.map((j) => ({
      id: j.id,
      title: tidy(j.persona.split(' · ')[0]) + "'s day",
      who: `${tidy(j.persona.split(' · ')[1] || j.role)} → ${j.approver}`,
      minutes: j.minutes || 7,
      persona: j.personaId,
      steps: [
        { title: `Be ${j.persona.split(' · ')[0]}`, story: tidy(j.site) + (j.shift ? ` · ${j.shift}` : ''), action: { type: 'persona', persona: j.personaId }, expect: 'Their home screen.' },
        ...(j.beats || []).map((b: any) => ({ t: b.t, title: tidy(b.title), story: tidy(b.story), action: b.action, expect: tidy(b.expect) })),
      ],
    }));
    const all = [HAZARD_STORIES, CEO_PATH, ...js];
    return onlyJourney ? all.filter((f) => f.id === onlyJourney) : all;
  }, [journeys, onlyJourney]);

  const actionLabel = (a: DemoAction) =>
    ({
      persona: 'Switch persona',
      ask: 'Ask Vi',
      live: 'Start Live, then say it',
      sample: 'Send the sample',
      guide: 'Open step by step',
      send: 'Send the request',
      approve: 'Approve (supervisor)',
      report: 'Make the report',
      requests: 'Open requests',
      offline: a.on ? 'Turn network off' : 'Turn network on',
      open: 'Open',
    })[a.type] || 'Run';

  return (
    <div className={`vi-demo-guide h-full flex flex-col bg-white ${compact ? '' : 'border-l border-[#e8eaed]'}`}>
      <div className="px-4 py-3 border-b border-[#e8eaed] flex items-start justify-between gap-2 shrink-0">
        <div>
          <div className="text-sm font-bold text-[#0f172a] flex items-center gap-1.5"><BookOpen className="w-4 h-4 text-[#005298]" /> {onlyJourney ? 'My day' : 'Demo guide'}</div>
          <div className="text-[10.5px] text-[#64748b]">Each ▶ runs the real feature. Say the lines in any language.</div>
        </div>
        {onClose && (
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-[#f1f5f9] flex items-center justify-center cursor-pointer" aria-label="Close the demo guide">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {flows.map((f) => (
          <div key={f.id} className="vi-flow rounded-2xl border border-[#e2e8f0]" data-flow={f.id}>
            <button onClick={() => setOpen(open === f.id ? null : f.id)} className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer">
              <div>
                <div className="text-[12.5px] font-bold text-[#0f172a]">{f.title}</div>
                <div className="text-[10px] text-[#64748b]">{f.who} · about {f.minutes} min · {f.steps.length} steps</div>
              </div>
              {open === f.id ? <ChevronDown className="w-4 h-4 text-[#64748b]" /> : <ChevronRight className="w-4 h-4 text-[#64748b]" />}
            </button>
            {open === f.id && (
              <ol className="px-3 pb-3 space-y-2">
                {f.steps.map((s, i) => {
                  const key = `${f.id}-${i}`;
                  const line = s.action.say || s.action.text;
                  return (
                    <li key={key} className={`vi-demo-step rounded-xl border p-2.5 space-y-1 ${done[key] ? 'border-[#ceead6] bg-[#f6fbf7]' : 'border-[#e2e8f0] bg-[#f8fafc]'}`} data-step={i}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[11.5px] font-bold text-[#0f172a]">
                          {i + 1}. {s.title} {s.t && <span className="font-normal text-[#94a3b8]">· {s.t}</span>}
                        </div>
                        <button
                          onClick={() => {
                            runDemoAction(s.action);
                            setDone((p) => ({ ...p, [key]: true }));
                          }}
                          className="vi-demo-run shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#005298] text-white text-[10.5px] font-bold cursor-pointer"
                          title={actionLabel(s.action)}
                        >
                          <Play className="w-3 h-3" /> {actionLabel(s.action)}
                        </button>
                      </div>
                      {s.story && <div className="text-[10.5px] text-[#475569] leading-snug">{s.story}</div>}
                      {line && (
                        <div className="text-[11px] text-[#0f172a] bg-white border border-[#e2e8f0] rounded-lg px-2 py-1" dir="auto">
                          {s.action.type === 'live' ? 'Say: ' : 'Ask: '}“{line}”
                        </div>
                      )}
                      {s.expect && <div className="text-[10px] text-[#188038]"><b>Expect:</b> {s.expect}</div>}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        ))}
        {!onlyJourney && (
          <div className="text-[10px] text-[#64748b] px-1 space-y-1">
            <div>Links: <a className="text-[#1a73e8] underline" href="/deck/" target="_blank" rel="noreferrer">Deck</a> · <a className="text-[#1a73e8] underline" href="/persona-map/" target="_blank" rel="noreferrer">Persona map</a></div>
            <div>Demo environment: synthetic Vedanta-style records; sample clips and photos are AI-generated and labelled; live captures are analysed in real time. Only safety-verified SOP lines are cited.</div>
            <div>Two screens: open a second tab with <code>?persona=APPROVER&amp;screen=requests</code> for the supervisor.</div>
          </div>
        )}
      </div>
    </div>
  );
};
