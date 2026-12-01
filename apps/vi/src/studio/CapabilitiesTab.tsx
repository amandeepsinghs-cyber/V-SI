import React from 'react';

/**
 * Capabilities tab (I-21–I-27): what Vi supports, for a CEO / executive audience.
 * Capability · Product offering (the exact model or service in use) · Description · ✓, plus the language strip.
 * Honest: every ticked row works in the demo today; demo-data rows are marked; next phase is listed separately.
 */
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
  ['Live approvals', 'Cloud Firestore real-time + Cloud Run', "The worker's request reaches the boss within a second"],
  ['Automatic reports', 'Gemini 4 Argon + Cloud Firestore', 'Work completion, incident and shift reports with SOP citations'],
  ['Document checks (back office)', 'Gemini 4 Argon + Vi rules engine', 'Checks rate, quantity, PF/ESI and duplicates on an invoice', 'synthetic invoices'],
  ['Visual guides', 'Gemini 3.1 Flash Image · Gemini 3.8 Flash', '3D view and illustration, labelled AI-generated'],
  ['Executive MIS & analytics', 'Cloud Firestore + BigQuery', 'Live counts per business vertical: waiting, approved, P1 open, decision time'],
  ['Secure hosting & access', 'Cloud Run + Identity-Aware Proxy', "Google sign-in only, inside Vedanta's Google Cloud"],
];
const LANGS = ['हिन्दी', 'Hinglish', 'ਪੰਜਾਬੀ', 'ଓଡ଼ିଆ', 'বাংলা', 'मराठी', 'ગુજરાતી', 'தமிழ்', 'తెలుగు', 'ಕನ್ನಡ', 'മലയാളം', 'मारवाड़ी', 'English'];

export const CapabilitiesTab: React.FC = () => (
  <div className="vi-capabilities-tab h-full overflow-y-auto bg-[#f4f6f9] py-6 px-4">
    <div className="max-w-[1200px] mx-auto bg-white border border-[#e2e8f0] rounded-[24px] shadow-sm overflow-hidden">
      <div className="h-1.5 bg-gradient-to-r from-[#005298] via-[#2FD3C6] to-[#71B32F]" />
      <div className="px-7 pt-5 pb-3 flex items-center gap-4 flex-wrap">
        <div className="flex flex-col items-center leading-none shrink-0">
          <img src="/vi-mark.svg" alt="Vi" className="h-11 w-auto" />
          <span className="text-[8.5px] font-extrabold tracking-[0.14em] text-[#00A651] mt-1">VEDANTA INTELLIGENCE</span>
        </div>
        <div className="flex-1 min-w-[260px]">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#0f172a] m-0">Vi supports all of this, today</h1>
          <p className="text-sm text-[#64748b] m-0">Every capability below is working in the demo, on these Google models and services.</p>
        </div>
        <span className="text-xs font-extrabold text-[#188038] bg-[#e6f4ea] rounded-full px-3 py-1.5">✓ Running live on Google Cloud</span>
      </div>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="bg-[#f6f9fc] text-left text-[11px] uppercase tracking-wider text-[#64748b]">
            <th className="pl-7 pr-3 py-2.5 font-semibold">Capability</th>
            <th className="px-3 py-2.5 font-semibold">Product offering</th>
            <th className="px-3 py-2.5 font-semibold">Description</th>
            <th className="pr-7 pl-3 py-2.5 font-semibold text-center">Vi</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([cap, prod, desc, note]) => (
            <tr key={cap} className="vi-cap-row border-t border-[#f1f5f9] even:bg-[#fcfdff]">
              <td className="pl-7 pr-3 py-2.5 font-extrabold text-[#0f172a] w-[22%]">{cap}</td>
              <td className="px-3 py-2.5 font-bold text-[#005298] w-[26%]">{prod}</td>
              <td className="px-3 py-2.5 text-[#334155]">
                {desc}
                {note && <span className="ml-1 text-[11px] font-bold text-[#b06000]">· {note}</span>}
              </td>
              <td className="pr-7 pl-3 py-2.5 text-center">
                <span className="inline-flex w-7 h-7 rounded-full bg-[#e6f4ea] text-[#188038] font-black items-center justify-center">✓</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-7 py-3 border-t border-[#eef2f7] flex items-center gap-2 flex-wrap text-[13px]">
        <b className="text-[#005298] mr-1">Languages</b>
        {LANGS.map((l) => (
          <span key={l} className="px-2.5 py-1 rounded-full bg-[#f6f9fc] border border-[#e2e8f0]">{l}</span>
        ))}
        <span className="px-2.5 py-1 rounded-full bg-[#e6f4ea] border border-[#ceead6] text-[#188038] font-bold">+ any Indian language by voice</span>
      </div>
      <div className="px-7 py-3 border-t border-[#eef2f7] flex justify-between gap-3 flex-wrap text-[11.5px] text-[#64748b]">
        <span>Demo environment: synthetic Vedanta-style records; AI-generated samples are labelled on screen. Weather: Open-Meteo (non-Google).</span>
        <span>
          Next phase: SAP PM / EHS and SCADA connectors, automatic email, audit log ·{' '}
          <a className="text-[#1a73e8] underline" href="/product/" target="_blank" rel="noreferrer">Product page ↗</a> ·{' '}
          <a className="text-[#1a73e8] underline" href="/product/spec_sheet.html" target="_blank" rel="noreferrer">Spec sheet ↗</a>
        </span>
      </div>
    </div>
  </div>
);
