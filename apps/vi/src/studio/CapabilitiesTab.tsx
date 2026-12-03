import React from 'react';

/**
 * Capabilities tab (I-63): the demo ladder. One incident, told in ten steps (owner's "Demoflow Vedanta" sheet): each step
 * shows what the worker does, why the old way fails there, and what Vi changes. Every step carries an honest status:
 *   live    = works in the demo today
 *   content = the capability works, the demo content for this scenario is not in yet (no claim it is grounded)
 *   next    = not built
 * The exact models and services stay underneath as "Technical detail".
 */
// The owner's 10-act demo flow ("Demoflow Vedanta" sheet), word for word. build: true = being built for the next release (marked "!").
interface Act { n: number; cap: string; scenario: string; friction: string; upgrade: string; build?: boolean }

export const ACTS: Act[] = [
  { n: 1, cap: 'Text Input', scenario: 'New worker types a simple query into the mobile web interface: "Report safety issue."', friction: 'Physical impossibility: Workers wear heavy mining gloves, operate vibrating machinery, and work in dusty, outdoor pit environments where typing is impractical.', upgrade: 'Establishes the baseline software foundation and chat capability.' },
  { n: 2, cap: 'Voice / Audio Interaction', scenario: 'Worker taps the microphone to speak hands-free: "There is a liquid leak near conveyor belt 3."', friction: 'Visual ambiguity: Voice alone cannot convey color, viscosity, rate of leak, or exact chemical risk.', upgrade: 'Enables hands-free, eyes-up communication while handling tools.' },
  { n: 3, cap: 'Still Image Upload', scenario: 'Worker clicks and uploads a photo of the liquid pool on the ground. AI identifies it as an oil spill.', friction: 'Lack of dynamics: A static photo cannot capture live motion, progression, smoke, or active chemical reactions.', upgrade: 'Visual confirmation and hazard classification without manual descriptions.' },
  { n: 4, cap: 'Recorded Video Clip', build: true, scenario: 'A spark ignites the area into a localized metallic fire (e.g., zinc/aluminum). The worker captures a 10-second video clip.', friction: "Asynchronous delay: Sending a clip and waiting for an answer doesn't help in an active, time-critical emergency where every second counts.", upgrade: 'Captures behavior, fire intensity, and material combustion dynamics.' },
  { n: 5, cap: 'Live Video (Gemini Live)', build: true, scenario: 'Worker is in panic. Standing before 5 different fire extinguishers, they switch to Live Mode, point the camera, and ask: "Which extinguisher do I grab, and how do I use it?"', friction: 'Unstructured generic advice: Public AI models might suggest water or standard CO₂, which causes an explosion on metallic fires.', upgrade: 'Real-time computer vision highlights the specific Class D extinguisher and gives step-by-step operating instructions.' },
  { n: 6, cap: 'Grounded Enterprise Knowledge (SOP RAG)', scenario: 'Worker queries: "What does our site protocol say about reporting this?" AI quotes Vedanta\'s verified Standard Operating Procedure.', friction: 'Hallucination risk: High-risk industrial operations require verified corporate SOPs, not web-scraped guesses.', upgrade: 'Directly grounds guidance in Vedanta’s internal safety manuals, equipment registries, and incident workflows.' },
  { n: 7, cap: 'Vernacular Language Support', scenario: 'Under panic, the contractual worker reverts to their native tongue (e.g., Odia, Assamese, or Urdu). The AI seamlessly continues the conversation in that language.', friction: 'Information asymmetry: 96% of Vedanta\'s workers are contract (BRSR FY26, Section A Q20(a), p.370), while SOPs are written in technical English or formal Hindi.', upgrade: 'Zero manual settings; fluid, multi-turn code-switching tailored to the regional workforce demographic.' },
  { n: 8, cap: 'Proactive Triggers & Alerts', build: true, scenario: 'A methane spike is detected in an adjacent sector by telemetry/CCTV. The assistant interrupts unprompted: "Immediate evacuation alert for Sector 4."', friction: "Passive waiting: Critical accidents happen when workers don't know a threat has emerged elsewhere on site.", upgrade: 'Shifts the agent from a reactive Q&A chatbot to an active, real-time safety monitor.' },
  { n: 9, cap: 'Formal Approval / MOC Gate', scenario: 'The worker asks the system to trigger a sector-wide fire foam suppression system. The AI blocks unilateral execution and routes an urgent dispatch ticket to the shift manager.', friction: 'Uncontrolled authority: High-impact operational changes must not be executed via accidental or unauthorized voice prompts.', upgrade: 'Enforces a human-in-the-loop Management of Change (MOC) workflow where supervisors review and sign off.' },
  { n: 10, cap: 'Governance, IAM & Immutable Audit', build: true, scenario: 'Manager logs into a dedicated view to approve dispatch. Every photo, voice log, SOP citation, and timestamp is locked into an immutable decision ledger.', friction: 'Compliance & liability exposure: Unaudited actions create legal and safety vulnerabilities during post-incident investigations.', upgrade: 'Role-Based Access Control (workers see personal tickets; managers see site dispatch) paired with a verifiable audit log.' },
];

const ROWS: [string, string, string, string?][] = [
  ['Multimodal understanding', 'Gemini 4 Argon on Vertex AI', "Reads a photo, a video with sound, a machine's noise or a PDF in one request"],
  ['Vision', 'Gemini 4 Argon · vision', 'Recognises the machine and the faulty component, reads nameplates and QR tags, spots hazards'],
  ['Sound diagnosis', 'Gemini 4 Argon · audio', 'Hears grinding, knocking or squealing and links it to the part'],
  ['Vernacular, any Indian language', 'Gemini 4 Argon', "Answers in the worker's own language and script, by voice or text; 12 languages with checked SOP translations"],
  ['Real-time voice conversation', 'Gemini 3.8 Live · Vertex AI Live API', 'First word in about 1 s, interrupt anytime, looks through the camera on request'],
  ['Natural spoken answers', 'Gemini 3.8 Flash TTS · voice Achernar', "Reads every answer aloud in the worker's language"],
  ['Safety-verified answers', 'Vertex AI Vector Search + Gemini Embedding 2', 'Only reviewed Vedanta SOP lines, each tappable to open at that line'],
  ['SOP safety review', 'Gemini 4 Carbon (verifier)', 'Every SOP line passed a safety review before Vi may cite it'],
  ['Step-by-step guidance', 'Gemini 4 Argon + verified SOP lines', 'Safety rules first, then one step at a time, spoken'],
  ['Institutional memory', 'Cloud Firestore + Vector Search', 'Shows how it was fixed before; saves new fixes when a job closes'],
  ['Live approvals', 'Cloud Firestore real-time + Cloud Run', "The worker's request reaches the supervisor within a second"],
  ['Automatic reports', 'Gemini 4 Argon + Cloud Firestore', 'Work completion, incident and shift reports with SOP citations'],
  ['Document checks (back office)', 'Gemini 4 Argon + Vi rules engine', 'Checks rate, quantity, PF/ESI and duplicates on an invoice', 'synthetic invoices'],
  ['Visual guides', 'Gemini 3.1 Flash Image · Gemini 3.8 Flash', '3D view and illustration, labelled AI-generated'],
  ['Executive MIS & analytics', 'Cloud Firestore + BigQuery', 'Live counts per business vertical: waiting, approved, P1 open, decision time'],
  ['Secure hosting & access', 'Cloud Run + Identity-Aware Proxy', "Google sign-in only, inside Vedanta's Google Cloud"],
];
const LANGS = ['हिन्दी', 'Hinglish', 'ਪੰਜਾਬੀ', 'ଓଡ଼ିଆ', 'বাংলা', 'मराठी', 'ગુજરાતી', 'தமிழ்', 'తెలుగు', 'ಕನ್ನಡ', 'മലയാളം', 'मारवाड़ी', 'English'];

export const CapabilitiesTab: React.FC = () => {
  return (
    <div className="vi-capabilities-tab h-full overflow-y-auto bg-[#f4f6f9] py-6 px-4">
      <div className="max-w-[1200px] mx-auto bg-white border border-[#e2e8f0] rounded-[24px] shadow-sm overflow-hidden">
        <div className="h-1.5" style={{ background: 'linear-gradient(90deg,#0066b3,#00A651)' }} />
        <div className="px-7 pt-5 pb-3 flex items-center gap-4 flex-wrap">
          <div className="flex flex-col items-center leading-none shrink-0">
            <img src="/vi-mark.svg" alt="Vi" className="h-11 w-auto" />
            <span className="text-[8.5px] font-extrabold tracking-[0.14em] text-[#00A651] mt-1">VEDANTA INTELLIGENCE</span>
          </div>
          <div className="flex-1 min-w-[260px]">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#003d73] m-0">Demo flow · ten acts</h1>
            <p className="text-sm text-[#64748b] m-0">One escalating incident: each act shows the capability, the worker scenario, why the previous approach fails, and the upgrade.</p>
          </div>
          <span className="vi-ladder-legend text-xs font-bold text-[#8a5a00] bg-[#fff6e0] border border-[#f3dca0] rounded-full px-3 py-1.5"><b className="mr-1">!</b>being built for the next release</span>
        </div>

        <div className="px-7 pb-5">
          <table className="vi-ladder w-full text-[12.5px] border-separate" style={{ borderSpacing: 0 }}>
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-[#64748b]">
                <th className="py-2 pr-2 font-semibold w-[44px]">Act</th>
                <th className="py-2 px-3 font-semibold w-[17%]">Capability Demonstrated</th>
                <th className="py-2 px-3 font-semibold w-[27%]">Mining Worker Scenario</th>
                <th className="py-2 px-3 font-semibold w-[24%]">The Operational Friction (Why Previous Fails)</th>
                <th className="py-2 pl-3 font-semibold">The Upgrade / Enterprise Impact</th>
              </tr>
            </thead>
            <tbody>
              {ACTS.map((a) => (
                <tr key={a.n} data-build={a.build ? '1' : '0'} className="vi-ladder-step align-top">
                  <td className="py-2.5 pr-2 border-t border-[#eef2f7]">
                    <span className="w-6 h-6 rounded-full text-white text-[11px] font-black inline-flex items-center justify-center" style={{ background: 'linear-gradient(135deg,#0066b3,#00A651)' }}>{a.n}</span>
                  </td>
                  <td className="py-2.5 px-3 border-t border-[#eef2f7] font-extrabold text-[#003d73]">
                    {a.cap}
                    {a.build && <span className="vi-ladder-bang ml-1.5 inline-flex w-5 h-5 rounded-full bg-[#fff6e0] border border-[#f3dca0] text-[#8a5a00] text-[12px] font-black items-center justify-center align-middle" title="Being built for the next release">!</span>}
                  </td>
                  <td className="py-2.5 px-3 border-t border-[#eef2f7] text-[#202124]">{a.scenario}</td>
                  <td className="py-2.5 px-3 border-t border-[#eef2f7] text-[#5f6368]">{a.friction}</td>
                  <td className="py-2.5 pl-3 border-t border-[#eef2f7] text-[#3c4043]">{a.upgrade}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-7 py-3 border-t border-[#eef2f7] flex items-center gap-2 flex-wrap text-[13px]">
          <b className="text-[#003d73] mr-1">Languages</b>
          {LANGS.map((l) => (
            <span key={l} className="px-2.5 py-1 rounded-full bg-[#f6f9fc] border border-[#e2e8f0]">{l}</span>
          ))}
          <span className="px-2.5 py-1 rounded-full bg-[#e6f6ed] border border-[#b7e4c7] text-[#007a3d] font-bold">+ any Indian language by voice</span>
        </div>

        <details className="vi-cap-tech border-t border-[#eef2f7]">
          <summary className="px-7 py-3 cursor-pointer text-[13px] font-bold text-[#003d73]">Technical detail · the Google models and services behind each capability</summary>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[#f6f9fc] text-left text-[11px] uppercase tracking-wider text-[#64748b]">
                <th className="pl-7 pr-3 py-2.5 font-semibold">Capability</th>
                <th className="px-3 py-2.5 font-semibold">Product offering</th>
                <th className="pr-7 px-3 py-2.5 font-semibold">Description</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([cap, prod, desc, note]) => (
                <tr key={cap} className="vi-cap-row border-t border-[#f1f5f9] even:bg-[#fcfdff]">
                  <td className="pl-7 pr-3 py-2 font-extrabold text-[#0f172a] w-[22%]">{cap}</td>
                  <td className="px-3 py-2 font-bold text-[#0066b3] w-[26%]">{prod}</td>
                  <td className="pr-7 px-3 py-2 text-[#334155]">{desc}{note && <span className="ml-1 text-[11px] font-bold text-[#8a5a00]">· {note}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>

        <div className="px-7 py-3 border-t border-[#eef2f7] flex justify-between gap-3 flex-wrap text-[11.5px] text-[#64748b]">
          <span>Demo environment: synthetic Vedanta-style records; AI-generated samples are labelled on screen.</span>
          <span>
            <a className="text-[#0066b3] underline" href="/product/" target="_blank" rel="noreferrer">Product page ↗</a> ·{' '}
            <a className="text-[#0066b3] underline" href="/product/spec_sheet.html" target="_blank" rel="noreferrer">Spec sheet ↗</a>
          </span>
        </div>
      </div>
    </div>
  );
};
