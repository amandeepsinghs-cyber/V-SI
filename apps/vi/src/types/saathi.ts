export interface UserProfile {
  user_id: string;
  email: string;
  full_name: string;
  role: 'ground_worker' | 'shift_supervisor' | 'senior_manager';
  site_id: string;
  site_name: string;
  contractor_agency: string;
  primary_language: string;
  sso_groups: string[];
  certifications: string[];
  skill_gaps: string[];
  demo_id?: string | null;
  asset_id?: string | null;
  job_title?: string;
  shift_schedule?: string;
  approver?: string;
  avatar_url?: string | null;
}

export interface TicketRecord {
  ticket_id: string;
  ticket_type: string;
  user_id: string;
  reporter_name: string;
  site_id: string;
  asset_id: string;
  severity: string;
  status: string;
  title: string;
  summary: string;
  sop_reference: string;
  photo_url?: string;
  report_html_url: string;
  email_dispatched_to: string;
  created_at: string;
  raw_status?: string;
  approver?: string;
  decided_by?: string;
  next?: string;
  done_label?: string;
  closure?: { fix: string; minutes?: number | null; dronaId?: string } | null;
  demo_id?: string | null;
  timeline?: { at: string; status: string; by?: string; note?: string }[];
}

export interface SchematicPart {
  id: string;
  label: string;
  action: string;
  color: string;
  pos: [number, number, number];
  size: [number, number, number];
  instruction: string;
}

export interface Schematic3D {
  asset_id: string;
  name: string;
  zone: string;
  sop_reference: string;
  parts: SchematicPart[];
}

export interface VisualGuideBundle {
  micro_gif: {
    cache_key: string;
    file_url: string;
    hit_count: number;
    reused_from_cache: boolean;
    payload: {
      title: string;
      subtitle: string;
      highlight_part: string;
      sop_reference: string;
      duration_sec: number;
    };
  };
  schematic_3d: Schematic3D;
}

export interface SopItem {
  sop_id: string;
  title: string;
  category: string;
  asset_id: string;
  default_action: string;
  steps: string[];
}

export interface McpCatalogItem {
  mcp_id: string;
  system: string;
  sub_agent: string;
  tools: string[];
  description: string;
}

export interface TraceEvent {
  trace_id: number;
  session_id: string;
  user_id: string;
  agent_name: string;
  tool_name: string;
  system_name: string;
  latency_ms: number;
  cached: boolean;
  summary: string;
  created_at: string;
}

export interface ChatMessage {
  msg_id?: number;
  sender: 'user' | 'assistant';
  text: string;
  language: string;
  intent: string;
  metadata?: Record<string, any>;
  created_at?: string;
}

export interface ChatSession {
  session_id: string;
  user_id?: string;
  site_id?: string;
  updated_at?: string;
  messages: ChatMessage[];
}

export interface DirectoryProfile {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  site_id: string;
  site_name: string;
  contractor_agency: string;
  primary_language: string;
  employee_id: string;
  job_title: string;
  department: string;
  manager_name: string;
  manager_title: string;
  manager_email: string;
  shift_schedule: string;
  phone: string;
  ad_upn: string;
  directory_source: string;
  emergency_contact: string;
  ad_groups: string[];
  certifications: string[];
  skill_gaps: string[];
}

export interface AndroidNotification {
  app: string;
  title: string;
  body: string;
}

export interface MineSite {
  site_id: string;
  name: string;
  vertical: string;
  state: string;
  lat: number;
  lon: number;
  nearest_assembly: string;
  maps_url: string;
}

export interface GeoContext extends MineSite {
  gps_source: string;
  distance_to_site_km: number;
  weather: {
    source: string;
    temp_c: number | null;
    wind_kmh: number | null;
    rain_mm_hr: number | null;
    humidity_pct: number | null;
    advisory: string;
  };
}
