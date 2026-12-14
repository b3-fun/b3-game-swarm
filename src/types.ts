export type GameGenre =
  | "cyber_drift"
  | "asteroid_siege"
  | "citadel_defense"
  | "abyssal_run"
  | "pirate_voyage";

export type DepartmentId = "world" | "assets" | "physics" | "audio" | "qa";

export type SwarmSize = 40 | 60;

export type RunKind = "build40" | "build60" | "mod16";

export type RunMode = "live" | "demo";

export type ExecutionMode = "pending" | "cow_fork_pipelined" | "cow_fork_adaptive" | "demo";

export type RunStatus =
  | "queued"
  | "booting"
  | "building"
  | "playtesting"
  | "completed"
  | "failed";

export type AgentStatus = "queued" | "vm_ready" | "running" | "done" | "failed";

export type WeatherKind = "none" | "neon_rain" | "dust_storm" | "embers" | "bubbles" | "snow";

export type ScaleKind = "cyber_minor" | "pentatonic" | "phrygian" | "lydian" | "dorian";

export type WaveKind = "sawtooth" | "triangle" | "square" | "sine";

export interface ServerTimingPhase {
  name: string;
  dur_ms: number;
}

export interface ForkWaveTelemetry {
  wave_index: number;
  count: number;
  duration_ms: number;
  server_timing: ServerTimingPhase[];
  sandbox_ids: string[];
  cleaned_ms: number | null;
}

export interface WorldSpec {
  biome_name: string;
  sky_top: string;
  sky_horizon: string;
  sky_bottom: string;
  fog_color: string;
  fog_density: number;
  ground_primary: string;
  ground_secondary: string;
  grid_color: string;
  landmark_color: string;
  landmark_emissive: string;
  ambient_color: string;
  ambient_intensity: number;
  sun_color: string;
  sun_intensity: number;
  weather: WeatherKind;
  elevation_amp: number;
  track_curve: number;
  landmark_density: number;
}

export interface HeroAssetSpec {
  name: string;
  shape: "cyber_wedge" | "mars_rover" | "citadel_drone" | "abyssal_sub" | "sailing_ship";
  body_color: string;
  accent_color: string;
  emissive_color: string;
  thruster_color: string;
  scale: number;
  wing_span: number;
  thruster_count: number;
}

export interface EnemyArchetypeSpec {
  id: string;
  name: string;
  shape: "interceptor" | "heavy_tank" | "crystal_drone" | "golem" | "airship" | "leviathan_drone" | "corsair";
  body_color: string;
  emissive_color: string;
  scale: number;
  speed_mult: number;
  hp: number;
  score_value: number;
}

export interface BossAssetSpec {
  name: string;
  armor_color: string;
  core_color: string;
  emissive_color: string;
  scale: number;
  ring_count: number;
  hp: number;
}

export interface CollectibleSpec {
  name: string;
  shape: "ring" | "orb" | "crystal" | "relic" | "chest" | "coin";
  color: string;
  emissive_color: string;
  value: number;
}

export interface ObstacleSpec {
  name: string;
  shape: "pylon" | "boulder" | "spire" | "coral";
  color: string;
  emissive_color: string;
  scale: number;
}

export interface AssetsSpec {
  hero: HeroAssetSpec;
  enemies: EnemyArchetypeSpec[];
  boss: BossAssetSpec;
  collectible: CollectibleSpec;
  obstacle: ObstacleSpec;
  triangle_estimate: number;
}

export interface PhysicsSpec {
  player_speed: number;
  turn_rate: number;
  gravity: number;
  boost_multiplier: number;
  fire_rate: number;
  enemy_speed: number;
  enemy_hp: number;
  spawn_rate: number;
  boss_hp: number;
  boss_trigger_score: number;
  shield_max: number;
  shield_regen: number;
  qa_calibrated: boolean;
  calibration_note: string;
}

export interface AudioVfxSpec {
  bpm: number;
  scale: ScaleKind;
  root_hz: number;
  lead_wave: WaveKind;
  bass_wave: WaveKind;
  laser_hz: number;
  pickup_hz: number;
  explosion_decay: number;
  trail_color: string;
  spark_color: string;
  explosion_color: string;
  hud_accent: string;
  particle_density: number;
  bloom_strength: number;
}

export interface QaBotResult {
  bot_index: number;
  profile_name: string;
  strategy: string;
  sandbox_id: string | null;
  ticks_simulated: number;
  survived_ticks: number;
  survival_pct: number;
  win: boolean;
  score: number;
  enemies_defeated: number;
  pickups_collected: number;
  max_combo: number;
  avg_frame_ms: number;
  collision_checks: number;
  crash_count: number;
  nan_errors: number;
  verdict: "pass" | "tuned" | "fail";
  note: string;
  sha256: string | null;
}

export interface QaSummarySpec {
  total_bots: number;
  passed_bots: number;
  total_ticks: number;
  crash_count: number;
  avg_survival_pct: number;
  win_rate_pct: number;
  avg_score: number;
  balance_grade: "A+" | "A" | "A-" | "B+";
  calibration_applied: string;
  bots: QaBotResult[];
}

export interface ModHistoryEntry {
  mod_run_id: string;
  prompt: string;
  applied_at: string;
  duration_ms: number;
  vms_used: number;
  summary: string;
  changes: string[];
}

export interface CompiledGameSpec {
  genre: GameGenre;
  genre_label: string;
  title: string;
  subtitle: string;
  tagline: string;
  mission_objective: string;
  controls_hint: string;
  action_label: string;
  assembly_stage: "blueprint" | "world" | "assets" | "live" | "verified";
  world: WorldSpec;
  assets: AssetsSpec;
  physics: PhysicsSpec;
  audio: AudioVfxSpec;
  qa: QaSummarySpec;
  mod_history: ModHistoryEntry[];
  voyage?: {
    swell: number;
    treasure_spacing: number;
    treasure_goal?: number;
    time_limit_s?: number;
    islands?: number;
    kraken?: boolean;
    rivals: number;
  };
}

export interface AgentTaskRecord {
  id: string;
  run_id: string;
  agent_index: number;
  dept_id: DepartmentId;
  dept_name: string;
  role_id: string;
  role_title: string;
  wave_index: number;
  sandbox_id: string | null;
  status: AgentStatus;
  served_model?: string;
  infer_ms: number | null;
  exec_ms: number | null;
  total_ms: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  output_summary: string | null;
  payload: Record<string, unknown> | null;
  qa_result: QaBotResult | null;
  sha256: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface DepartmentSummary {
  dept_id: DepartmentId;
  name: string;
  short_name: string;
  target_count: number;
  done_count: number;
  status: "pending" | "running" | "done";
  elapsed_ms: number | null;
  summary: string | null;
}

export interface GameRunRecord {
  id: string;
  kind: RunKind;
  parent_run_id: string | null;
  preset_id: string | null;
  prompt: string;
  mod_prompt: string | null;
  genre: GameGenre;
  display_title: string;
  swarm_size: number;
  mode: RunMode;
  execution_mode: ExecutionMode;
  fallback_reason: string | null;
  status: RunStatus;
  model: string;
  parent_sandbox_id: string | null;
  boot_ms: number | null;
  seed_ms: number | null;
  fork_ms: number | null;
  fork_waves: ForkWaveTelemetry[];
  peak_active_vms: number;
  total_ms: number | null;
  cleanup_ms: number | null;
  vms_spawned: number;
  vms_cleaned: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  legacy_est_s: number;
  legacy_est_cost_usd: number;
  completed_count: number;
  qa_passed_count: number;
  qa_total_count: number;
  departments: DepartmentSummary[];
  spec: CompiledGameSpec;
  error_message: string | null;
  created_at: string;
  finished_at: string | null;
  agents: AgentTaskRecord[];
}

export type GameRunSummary = Omit<GameRunRecord, "agents">;

export type RunEventType =
  | "run_snapshot"
  | "parent_booted"
  | "wave_forked"
  | "wave_cleaned"
  | "agent_done"
  | "dept_done"
  | "mod_applied"
  | "run_done"
  | "run_error";

export interface RunEvent {
  type: RunEventType;
  run_id: string;
  ts: string;
  payload: Record<string, unknown>;
}
