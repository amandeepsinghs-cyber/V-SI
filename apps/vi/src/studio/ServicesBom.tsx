import React from 'react';

/**
 * Services used by Vi and why (bill of materials, I-27). Shown underneath the live architecture.
 * Logos are the official Google Cloud product icons; Gemini models run on Vertex AI, so they carry the Vertex AI icon.
 * Every row is what the build actually runs (docs/architecture/ARCHITECTURE_CHECK.md).
 */
interface Svc {
  name: string;
  id?: string;
  icon: string | null;
  use: string;
  why: string;
  status?: 'live' | 'offline' | 'planned' | 'external';
}
interface Group {
  title: string;
  note: string;
  items: Svc[];
}

const G = (n: string) => `/gcp/${n}.svg`;

export const BOM: Group[] = [
  {
    title: 'AI models · Vertex AI',
    note: 'All Gemini models are called through Vertex AI in the Vi project (no API keys in the app).',
    items: [
      { name: 'Gemini 4 Argon', id: 'gemini-4-argon', icon: G('vertex_ai'), use: 'Deep check of photo, video, sound and PDF; chat; translation; language detection; invoice reading', why: 'One multimodal model for everything the worker shows or says; strongest reasoning tier; regional endpoint (asia-southeast1) hedged to global for steady latency' },
      { name: 'Gemini 3.8 Live', id: 'gemini-3.8-live', icon: G('vertex_ai'), use: 'Real-time two-way voice with the camera, tools: check the scene, search knowledge, raise a request, write a report', why: 'Native audio in and out: first word in about 1 s, interruptions, any Indian language; runs in asia-south1 (Mumbai) close to the sites' },
      { name: 'Gemini 3.8 Flash TTS', id: 'gemini-3.8-flash-tts', icon: G('vertex_ai'), use: "Vi's spoken answers (Listen button, voice-note replies, guided steps)", why: 'Natural, calm voice (Aoede, the same voice as Sagar Drishti) in the language of the text; replaces the robotic browser voice' },
      { name: 'Gemini Embedding 2', id: 'gemini-embedding-2', icon: G('vertex_ai'), use: 'Turns SOP lines, past fixes and the worker\'s question into 3072-d vectors', why: 'Multimodal embeddings (text, image, PDF, audio, video) so any input can find the right verified line' },
      { name: 'Vertex AI Vector Search 2.0', id: 'collection vsi-knowledge', icon: G('vertex_ai'), use: 'Finds the verified SOP lines and past fixes behind every answer', why: 'Filtered search in about 47 ms (p50) over 369 knowledge objects; returns the line id so every step can be cited' },
      { name: 'Gemini 4 Carbon', id: 'gemini-4-carbon', icon: G('vertex_ai'), use: 'Independent safety review of every SOP line before Vi may cite it', why: 'A second, separate model as the verifier: nothing unreviewed reaches a worker', status: 'offline' },
      { name: 'Gemini 3.1 Flash Image', id: 'gemini-3.1-flash-image', icon: G('vertex_ai'), use: 'Technical-style illustration of a machine with the part highlighted', why: 'Fast image generation for on-demand visuals; always labelled AI-generated' },
      { name: 'Gemini 3.8 Flash', id: 'gemini-3.8-flash', icon: G('vertex_ai'), use: '3D scene for the machine view (parts, positions, highlight)', why: 'Fast structured output, grounded in the asset register' },
    ],
  },
  {
    title: 'Serving & real time · asia-south1',
    note: 'One service in Mumbai serves the app, the API and the Live voice bridge.',
    items: [
      { name: 'Cloud Run', id: 'service vsi', icon: G('cloud_run'), use: 'Hosts the Vi app (phone, web, demo guide), the API and the Live WebSocket bridge', why: 'HTTPS and WebSockets out of the box (needed for the phone camera and mic); one instance with session affinity and a 60-minute timeout for Live calls; preview revisions with 0% traffic' },
      { name: 'Identity-Aware Proxy', id: 'IAP', icon: G('identity-aware_proxy'), use: 'Google sign-in in front of the app, deck and APIs', why: 'Only approved organisation accounts get in; no passwords to manage' },
      { name: 'Cloud Firestore', id: 'vsi-ops (live) · vsi-ops-preview', icon: G('firestore'), use: 'Requests, approvals, reports and newly saved past fixes', why: 'Real-time listener: the boss\'s decision reaches the worker within a second, across instances' },
    ],
  },
  {
    title: 'Data & governance',
    note: 'The knowledge base is a governed lakehouse (demo data today, synthetic and labelled).',
    items: [
      { name: 'BigQuery', id: 'vsi_bronze · vsi_silver · vsi_gold', icon: G('bigquery'), use: 'Medallion lakehouse for assets, SOPs, parts, past fixes; request events and timing analytics', why: 'One place for structured data, KPIs and the source of the vectors' },
      { name: 'Cloud Storage', id: 'landing · processed · archive · vi-state', icon: G('cloud_storage'), use: 'Landing zone for files, parsed chunks, media library, project archive; vi-state keeps chat snapshots across restarts (mounted at /state)', why: 'Versioned, cheap object storage for documents and media' },
      { name: 'Dataplex', id: 'lake vsi-lakehouse', icon: G('dataplex'), use: 'Raw and curated zones, discovery, data quality gates', why: 'Governance over the lakehouse from day one' },
      { name: 'Identity and Access Management', id: 'least privilege', icon: G('identity_and_access_management'), use: 'Service accounts per layer', why: 'Least privilege for the pipeline and the app' },
    ],
  },
  {
    title: 'Build & operations',
    note: 'Repeatable builds and deploys; code in GitHub, infrastructure in Terraform.',
    items: [
      { name: 'Cloud Build', icon: G('cloud_build'), use: 'Builds the container image from the repository', why: 'No local Docker needed; the same build every time' },
      { name: 'Artifact Registry', icon: G('artifact_registry'), use: 'Stores the images (vsi:latest for live, vsi:merge-preview for the preview)', why: 'Versioned images that Cloud Run deploys from' },
      { name: 'Cloud Logging & Monitoring', icon: G('cloud_logging'), use: 'Service logs, latency and errors', why: 'See what happened in any demo or test run' },
    ],
  },
  {
    title: 'Outside Google',
    note: '',
    items: [{ name: 'Open-Meteo', icon: null, use: 'Current weather at the site (temperature, wind, rain)', why: 'Free, no key; shown as "not available" if it cannot be reached', status: 'external' }],
  },
  {
    title: 'Next phase (not used yet)',
    note: 'Planned when real enterprise feeds are connected.',
    items: [
      { name: 'Document AI', icon: G('document_ai'), use: 'Layout parsing of large document sets', why: 'Scale-out of manuals and drawings', status: 'planned' },
      { name: 'Eventarc · Pub/Sub', icon: G('pubsub'), use: 'On-arrival ingestion from SAP, historian / SCADA, e-PTW', why: 'Event-driven feeds instead of batch loads', status: 'planned' },
      { name: 'Looker', icon: G('looker'), use: 'Executive dashboards over the gold marts', why: 'Self-serve MIS beyond the in-app view', status: 'planned' },
    ],
  },
];

const badge = (s?: Svc['status']) =>
  s === 'planned' ? (
    <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#f1f3f4] text-[#5f6368]">NEXT PHASE</span>
  ) : s === 'offline' ? (
    <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8]">OFFLINE STEP</span>
  ) : s === 'external' ? (
    <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000]">NON-GOOGLE</span>
  ) : (
    <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038]">IN USE</span>
  );

export const ServicesBom: React.FC = () => (
  <div className="vi-bom px-6 py-5 bg-white border-t border-[#e8eaed]">
    <div className="flex items-end justify-between gap-3 mb-3">
      <div>
        <div className="text-[11px] font-bold tracking-wider uppercase text-[#1a73e8]">Bill of materials</div>
        <div className="text-lg font-bold text-[#202124]">Services Vi uses, and why</div>
        <div className="text-xs text-[#5f6368]">What the build actually runs today (project v-si-516005). Official Google Cloud product icons; Gemini models run on Vertex AI.</div>
      </div>
      <a href="/product/capabilities.html" target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#1a73e8] underline shrink-0">Capabilities sheet ↗</a>
    </div>
    <div className="space-y-4">
      {BOM.map((g) => (
        <div key={g.title} className="rounded-2xl border border-[#e8eaed] overflow-hidden">
          <div className="px-4 py-2 bg-[#f8f9fa] border-b border-[#e8eaed] flex items-center justify-between gap-3">
            <div className="text-[12px] font-bold text-[#202124]">{g.title}</div>
            {g.note && <div className="text-[11px] text-[#5f6368] text-right">{g.note}</div>}
          </div>
          <table className="w-full text-[12.5px] table-fixed">
            <colgroup><col style={{ width: 250 }} /><col style={{ width: '38%' }} /><col /><col style={{ width: 120 }} /></colgroup>
            <tbody>
              {g.items.map((s) => (
                <tr key={s.name} className={`vi-bom-row border-b border-[#f1f3f4] last:border-0 ${s.status === 'planned' ? 'opacity-60' : ''}`}>
                  <td className="px-4 py-2.5 align-top">
                    <div className="flex items-start gap-2.5">
                      {s.icon ? (
                        <img src={s.icon} alt="" className="w-8 h-8 shrink-0" />
                      ) : (
                        <span className="w-8 h-8 shrink-0 rounded-lg bg-[#fef7e0] text-[#b06000] text-[10px] font-extrabold flex items-center justify-center">OM</span>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-[#202124] leading-tight">{s.name}</div>
                        {s.id && <div className="text-[10.5px] font-mono text-[#5f6368] break-all">{s.id}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top text-[#3c4043]"><span className="text-[10px] font-bold uppercase text-[#5f6368] block">Used for</span>{s.use}</td>
                  <td className="px-3 py-2.5 align-top text-[#3c4043]"><span className="text-[10px] font-bold uppercase text-[#5f6368] block">Why</span>{s.why}</td>
                  <td className="px-4 py-2.5 align-top text-right">{badge(s.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  </div>
);
