import type { DirectoryProfile, GeoContext, HazardCard, McpCatalogItem, MineSite, Schematic3D, SopItem, TicketRecord, TraceEvent, UserProfile, VisualGuideBundle } from '../types/saathi';

const TOKEN_KEY = 'vi_persona';

// The persona is kept per browser tab (sessionStorage) so a worker tab and a supervisor tab can run side by side (W20);
// localStorage only remembers the last choice for new tabs.
export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as Record<string, string> | undefined),
  };
  if (token) headers['X-Vi-Persona'] = token;

  const res = await fetch(path, { ...opts, headers });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getConfig: () =>
    apiFetch<{
      brand: { app_name: string; tagline: string; default_ui_tier: string };
      sops: SopItem[];
      schematics_3d: Record<string, Schematic3D>;
      mcp_catalog: McpCatalogItem[];
      sub_agents: { id: string; label: string; mcps: string[] }[];
    }>('/api/config'),

  getDemoPersonas: () =>
    apiFetch<{ personas: UserProfile[]; demo_password_hint: string }>('/api/auth/demo-personas'),

  login: async (email: string, password: string) => {
    const data = await apiFetch<{ access_token: string; user: UserProfile; auth_provider: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.access_token);
    return data;
  },

  me: () => apiFetch<{ user: UserProfile; auth_provider: string }>('/api/auth/me'),

  interact: (
    session_id: string,
    message: string,
    photo_label = '',
    photo_url = '',
    asset_id = '',
    signal?: AbortSignal
  ) =>
    apiFetch<any>('/api/interact', {
      method: 'POST',
      body: JSON.stringify({ session_id, message, photo_label, photo_url, asset_id }),
      signal,
    }),

  getTickets: () =>
    apiFetch<{ rbac_scope: string; role: string; count: number; tickets: TicketRecord[] }>('/api/tickets'),

  confirmTicket: (body: {
    session_id: string;
    title: string;
    summary: string;
    asset_id?: string;
    severity?: string;
    sop_reference?: string;
    photo_url?: string;
    attachments?: string[];
    ticket_type?: string;
    queue_name?: string;
    completed_steps?: string[];
    corrective_action?: string;
    can_handle_locally?: boolean;
    hazard_id?: string;
    geo?: any;
  }) =>
    apiFetch<any>('/api/tickets/confirm', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  uploadMediaFast: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers['X-Vi-Persona'] = token;
    const res = await fetch('/api/uploads', { method: 'POST', headers, body: fd });
    if (!res.ok) throw new Error(await res.text());
    return res.json() as Promise<{ media_url: string; filename: string; mime_type: string }>;
  },

  getChats: () => apiFetch<{ sessions: any[] }>('/api/chats'),

  deleteChat: (sessionId: string) =>
    apiFetch<{ deleted: boolean; session_id: string }>(`/api/chats/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  getDirectoryProfile: () => apiFetch<{ profile: DirectoryProfile }>('/api/directory/me'),

  getDomainSkills: () => apiFetch<{ count: number; skills: any[] }>('/api/skills'),

  getShiftHandovers: () => apiFetch<{ handovers: any[] }>('/api/shift-handover'),

  createShiftHandover: (body: { from_shift: string; to_shift: string; summary: string; loto_tags?: string }) =>
    apiFetch<{ handover: any }>('/api/shift-handover', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getAssetCache: () => apiFetch<{ count: number; assets: any[] }>('/api/assets/cache'),

  getVisualGuide: (assetId: string, actionIntent: string, language = 'English') =>
    apiFetch<VisualGuideBundle>(`/api/assets/guide/${assetId}/${actionIntent}?language=${encodeURIComponent(language)}`),

  generateDynamicGif: (body: {
    asset_id: string;
    target_label: string;
    action_verb: string;
    subtitle: string;
    sop_reference: string;
    language: string;
  }) =>
    apiFetch<any>('/api/assets/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateDynamic3D: (body: { machine_name: string; focus_action: string; context_summary?: string; blueprint_url?: string }) =>
    apiFetch<{ cache_key: string; reused_from_cache: boolean; hit_count: number; scene: any }>('/api/assets/generate-3d', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateDynamicBlueprint: (body: { machine_name: string; focus_action: string; context_summary?: string }) =>
    apiFetch<{
      cache_key: string;
      reused_from_cache: boolean;
      hit_count: number;
      title: string;
      caption: string;
      file_url?: string;
      image_url?: string;
      svg_markup?: string;
    }>('/api/assets/generate-blueprint', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getHazards: () => apiFetch<{ count: number; hazards: HazardCard[] }>('/api/hazards'),

  getHazard: (hazardId: string, severity: 'minor_kit' | 'major_abrupt' = 'minor_kit') =>
    apiFetch<HazardCard>(`/api/hazards/${encodeURIComponent(hazardId)}?severity=${encodeURIComponent(severity)}`),

  /** Stores one Gemini Live exchange (what was said, what Vi answered, optional uploaded photo & checklist) in chat history. */
  saveLiveTurn: (
    session_id: string,
    user_text: string,
    assistant_text: string,
    report_id = '',
    finding: any = null,
    hazard_card: HazardCard | null = null,
    extra?: { photo_url?: string; photo_label?: string; checklist?: any; ready_for_ticket?: boolean },
  ) =>
    apiFetch<{ saved: boolean; language?: string; hazard_card?: HazardCard | null }>('/api/live/turn', {
      method: 'POST',
      body: JSON.stringify({
        session_id,
        user_text,
        assistant_text,
        report_id,
        finding,
        hazard_card,
        photo_url: extra?.photo_url || '',
        photo_label: extra?.photo_label || '',
        checklist: extra?.checklist || null,
        ready_for_ticket: !!extra?.ready_for_ticket,
      }),
    }),

  /** merge.md P5: approver has seen an urgent request (timeline only; nothing is dispatched). */
  acknowledgeTicket: (ticketId: string) =>
    apiFetch<{ ticket: TicketRecord }>(`/api/tickets/${encodeURIComponent(ticketId)}/ack`, { method: 'POST', body: '{}' }),

  decideTicket: (
    ticketId: string,
    decision: 'approve' | 'reject',
    role = '',
    corrective_action = '',
    dispatched_team = '',
  ) =>
    apiFetch<{ ticket: TicketRecord }>(`/api/tickets/${encodeURIComponent(ticketId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, role, corrective_action, dispatched_team }),
    }),

  closeTicket: (ticketId: string, fix: string, minutes?: number) =>
    apiFetch<{ ticket: TicketRecord; past_fix: any }>(`/api/tickets/${encodeURIComponent(ticketId)}/close`, { method: 'POST', body: JSON.stringify({ fix, minutes }) }),

  triggerProactiveAlert: (body?: {
    site_id?: string;
    zone_id?: string;
    sensor_id?: string;
    gas_type?: string;
    reading_ppm?: number;
    message?: string;
  }) =>
    apiFetch<any>('/api/alerts/proactive', {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  makeReport: (type: 'shift' | 'wcr' | 'incident', ticketId?: string) =>
    apiFetch<{ report_id: string; title: string; kind: string; summary: string; url: string }>('/api/reports/new', { method: 'POST', body: JSON.stringify({ type, ticket_id: ticketId }) }),

  getTraces: () =>
    apiFetch<{ traces: TraceEvent[]; call_counts: Record<string, number>; last_latency_ms: Record<string, number> }>('/api/traces'),

  resetDemo: () => apiFetch<{ status: string }>('/api/reset', { method: 'POST' }),

  getGeoSites: () => apiFetch<{ sites: MineSite[] }>('/api/geo/sites'),

  getGeoContext: (opts: { lat?: number; lon?: number; site_id?: string; zone_id?: string; source?: string }) => {
    const q = new URLSearchParams();
    if (opts.lat !== undefined) q.set('lat', String(opts.lat));
    if (opts.lon !== undefined) q.set('lon', String(opts.lon));
    if (opts.site_id) q.set('site_id', opts.site_id);
    if (opts.zone_id) q.set('zone_id', opts.zone_id);
    if (opts.source) q.set('source', opts.source);
    return apiFetch<GeoContext>(`/api/geo/context?${q.toString()}`);
  },

  interactMedia: async (
    file: File,
    message: string,
    sessionId: string,
    geo?: GeoContext | null,
    assetId = '',
    signal?: AbortSignal,
    audioBlob?: Blob | null,
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('message', message);
    fd.append('session_id', sessionId);
    fd.append('asset_id', assetId);
    if (audioBlob && audioBlob.size > 400) {
      fd.append('audio', audioBlob, 'voice.webm');
    }
    if (geo) {
      fd.append('site_id', geo.site_id);
      if (geo.zone_id) fd.append('zone_id', geo.zone_id);
      fd.append('lat', String(geo.lat));
      fd.append('lon', String(geo.lon));
      fd.append('gps_source', geo.gps_source);
    }
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers['X-Vi-Persona'] = token;
    const res = await fetch('/api/interact/media', { method: 'POST', headers, body: fd, signal });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },

  /** An AI-generated sample from the scenario library (analysed as itself, labelled as a sample). */
  interactSample: async (sampleId: string, message: string, sessionId: string, signal?: AbortSignal) => {
    const fd = new FormData();
    fd.append('sample_id', sampleId);
    fd.append('message', message);
    fd.append('session_id', sessionId);
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers['X-Vi-Persona'] = token;
    const res = await fetch('/api/interact/media', { method: 'POST', headers, body: fd, signal });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },

  getSamples: () => apiFetch<{ demo_id: string; samples: any[] }>('/api/samples'),

  getDetails: (msgId: number, detailsId: string) =>
    apiFetch<{ metadata: Record<string, any> }>(`/api/interact/details/${msgId}?details_id=${encodeURIComponent(detailsId)}`),

  interactVoiceAudio: async (audioBlob: Blob, sessionId: string, assetId = '', signal?: AbortSignal) => {
    const fd = new FormData();
    fd.append('audio', audioBlob, 'voice.webm');
    fd.append('session_id', sessionId);
    fd.append('asset_id', assetId);
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers['X-Vi-Persona'] = token;
    const res = await fetch('/api/interact/voice', { method: 'POST', headers, body: fd, signal });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
};

export function requestBrowserGPS(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Geolocation not supported'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

/** Client-side HTML5 Canvas JPEG compressor (<=1280px, <250KB) for fast 3G/4G uploads. */
export async function compressImageFile(file: File, maxWidth = 1280, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
