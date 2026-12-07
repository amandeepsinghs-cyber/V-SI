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
  priority?: string;
  severity: string;
  status: string;
  title: string;
  summary: string;
  sop_reference: string;
  photo_url?: string;
  attachments?: string[];
  completed_steps?: string[];
  queue_name?: string;
  report_id?: string;
  report_html_url: string;
  continuous_learning_id?: string;
  email_dispatched_to: string;
  created_at: string;
  raw_status?: string;
  approver?: string;
  decided_by?: string;
  acknowledged_by?: string;
  acknowledged_at?: string;
  next?: string;
  done_label?: string;
  corrective_action?: string;
  can_handle_locally?: boolean;
  hazard_id?: string;
  geo?: any;
  closure?: { fix: string; minutes?: number | null; dronaId?: string } | null;
  demo_id?: string | null;
  timeline?: { at: string; status: string; by?: string; note?: string }[];
}

export interface SafetyChecklist {
  hazard_id: string;
  sop_id?: string;
  is_hazard?: boolean;
  stage: 'assess' | 'equipment' | 'operate' | 'complete';
  title: string;
  steps: string[];
  checked_indices: number[];
  next_step_index?: number | null;
}

export interface CameraActionPrompt {
  mode: string;
  hazard_id?: string;
  prompt: string;
}

export interface EarlyManagerAlert {
  alert_id: string;
  hazard_id: string;
  title: string;
  summary: string;
  severity: string;
  reporter_name: string;
  site_id: string;
  photo_url?: string;
  created_at: string;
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

export interface HazardTicketTemplate {
  title: string;
  finding: string;
  priority: 'P1' | 'P2' | 'P3';
  action_type: string;
  approver: string;
}

export interface HazardBranch {
  mode: 'minor_kit' | 'major_abrupt';
  label: string;
  badge: string;
  summary: string;
  can_handle_locally: boolean;
  evacuation_distance: string;
  steps: string[];
  cta_label: string;
  ticket: HazardTicketTemplate;
}

export interface HazardCard {
  hazard_id:
    | 'ppe_safety_gear'
    | 'caustic_acid_spill'
    | 'molten_metal_spill'
    | 'pit_ramp_flooding'
    | 'oil_spill'
    | 'fire_extinguisher'
    | 'loto_isolation'
    | 'gas_leak'
    | 'working_at_height'
    | 'jaw_crusher_ops'
    | 'overhead_jib_crane'
    | 'hydraulic_torque_wrench';
  title: string;
  short_title: string;
  subtitle: string;
  category: string;
  sop_id: string;
  scene_3d_key:
    | 'ppe_safety_gear'
    | 'caustic_acid_spill'
    | 'molten_metal_spill'
    | 'pit_ramp_flooding'
    | 'oil_spill'
    | 'fire_extinguisher'
    | 'loto_panel'
    | 'gas_leak'
    | 'working_at_height'
    | 'jaw_crusher'
    | 'overhead_jib_crane'
    | 'hydraulic_torque_wrench';
  video_url: string;
  poster_url: string;
  blueprint_url: string;
  kit_photo_url?: string;
  youtube_id?: string;
  training_module_code?: string;
  training_title?: string;
  training_duration?: string;
  accent_color: string;
  kit_name: string;
  kit_location: string;
  kit_items: { name: string; purpose: string }[];
  severity: 'minor_kit' | 'major_abrupt';
  minor_kit: HazardBranch;
  major_abrupt: HazardBranch;
  active_branch: HazardBranch;
  initial_view?: '3d' | 'blueprint' | 'video' | 'kit';
  verified_sop_lines?: { lineId: string; n: number; kind: string; text: string }[];
  story?: {
    persona_hint: string;
    scenario_blurb: string;
    prompt_minor: string;
    prompt_major: string;
  };
}

export interface HazardWindow {
  windowId: string;
  windowNumber: number;
  openedAt: string;
  card: HazardCard;
  severity: 'minor_kit' | 'major_abrupt';
  activeView: '3d' | 'blueprint' | 'video' | 'kit';
  minimized: boolean;
}

export interface ExtinguisherStation {
  id: string;
  type: string;
  band: string;
  location: string;
  safe_for: string;
  prohibited_for?: string;
}

export interface FloorZone {
  zone_id: string;
  label?: string;
  building?: string;
  assembly?: string;
  nearest_assembly?: string;
  extinguishers?: string[];
  critical_hazards?: string[];
}

export interface MineSite {
  site_id: string;
  name: string;
  vertical: string;
  state: string;
  lat: number;
  lon: number;
  building?: string;
  zone_id?: string;
  nearest_assembly: string;
  maps_url: string;
  extinguisher_stations?: ExtinguisherStation[];
  floor_zones?: FloorZone[];
  facility_summary?: string;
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
