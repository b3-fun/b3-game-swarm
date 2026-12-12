import type { DepartmentId, GameGenre, SwarmSize } from "./types.ts";

export interface GamePreset {
  id: string;
  genre: GameGenre;
  genre_label: string;
  label: string;
  short_label: string;
  prompt: string;
  tagline: string;
  accent_hex: string;
}

export interface LiveModChip {
  id: string;
  label: string;
  prompt: string;
}

export interface DepartmentMeta {
  id: DepartmentId;
  name: string;
  short_name: string;
  description: string;
  color: string;
}

export interface AgentRoleDef {
  agent_index: number;
  dept_id: DepartmentId;
  dept_name: string;
  role_id: string;
  role_title: string;
  focus_hint: string;
  wave_index: number;
  qa_profile?: QaProfileDef;
}

export interface QaProfileDef {
  bot_index: number;
  profile_name: string;
  strategy: "casual" | "speedrunner" | "striker" | "evasive" | "boss_hunter" | "purist" | "collector" | "chaos";
  reaction_skill: number;
  aggression: number;
  boost_freq: number;
  dodge_bias: number;
}

export const PRESETS: readonly GamePreset[] = [
  {
    id: "neon-tokyo-drift",
    genre: "cyber_drift",
    genre_label: "3D Arcade Drift Racer",
    label: "Neon Tokyo Cyber-Drift",
    short_label: "Neon Tokyo Drift",
    prompt:
      "Neon Tokyo Cyber-Drift — high-speed 3D hovercar drift racer down a glowing cyberpunk expressway past towering neon skyscrapers, rival hover-traffic, turbo boost rings, and a Shogun Interceptor boss",
    tagline: "High-speed cyber-highway racer with neon skyscrapers, boost gates & drift sparks",
    accent_hex: "#06b6d4",
  },
  {
    id: "mars-asteroid-siege",
    genre: "asteroid_siege",
    genre_label: "3D Arena Survivor",
    label: "Mars Rover Asteroid Siege",
    short_label: "Mars Rover Siege",
    prompt:
      "Mars Rover Asteroid Siege — 3D twin-stick red-canyon arena survivor piloting an armored 6-wheel plasma rover against crystal alien drone swarms, glowing energy craters, and a hovering Monolith Dreadnought boss",
    tagline: "Twin-stick red-canyon rover blasting crystal swarms & a hovering Monolith boss",
    accent_hex: "#f97316",
  },
  {
    id: "skyline-citadel-defense",
    genre: "citadel_defense",
    genre_label: "3D Tactical Turret Defense",
    label: "Skyline Citadel Defense",
    short_label: "Skyline Citadel",
    prompt:
      "Skyline Citadel Defense — 3D floating sky-fortress tactical defense with 4 railgun bastions, a patrolling command drone calling orbital ion strikes on siege golems and dreadnought airships",
    tagline: "Floating sky-island fortress with railgun bastions & orbital ion strikes",
    accent_hex: "#3b82f6",
  },
  {
    id: "abyssal-sub-run",
    genre: "abyssal_run",
    genre_label: "3D Bioluminescent Explorer",
    label: "Abyssal Sub Treasure Run",
    short_label: "Abyssal Sub Run",
    prompt:
      "Abyssal Sub Treasure Run — 3D deep-ocean bioluminescent explorer piloting a submarine through ancient glowing ruins, pulsing sonar waves to collect golden relics while escaping angler stalkers and the Abyssal Leviathan",
    tagline: "Deep-sea submarine weaving through glowing ruins with sonar pulse & Leviathan chase",
    accent_hex: "#10b981",
  },
  {
    id: "pirate-voyage",
    genre: "pirate_voyage",
    genre_label: "Pirate sailing",
    label: "Corsair Cove",
    short_label: "Pirate Voyage",
    prompt: "Sail a pirate ship through tropical islands. Dodge rival ships and collect floating treasure chests.",
    tagline: "Steer between islands and bring home the treasure",
    accent_hex: "#0891b2",
  },
] as const;

export const LIVE_MOD_CHIPS: readonly LiveModChip[] = [
  {
    id: "moon-neon-rain-boss",
    label: "Moon low-gravity + neon rain + giant boss",
    prompt: "Moon low-gravity + neon rain + giant boss",
  },
  {
    id: "sunset-turbo-2x",
    label: "Sunset golden hour + 2× turbo speed",
    prompt: "Sunset golden hour + 2x turbo speed",
  },
  {
    id: "volcanic-lava-swarms",
    label: "Volcanic lava arena + explosive swarms",
    prompt: "Volcanic lava arena + explosive swarms",
  },
] as const;

export const DEPARTMENTS: readonly DepartmentMeta[] = [
  {
    id: "world",
    name: "World & Terrain Architects",
    short_name: "World & Terrain",
    description: "Biome terrain mesh, skybox gradient, lighting, fog, weather & skyline landmarks",
    color: "#2563eb",
  },
  {
    id: "assets",
    name: "3D Asset Sculptors",
    short_name: "3D Asset Sculptors",
    description: "Composite PBR hero craft, 3 enemy models, boss rig, relics & cover meshes",
    color: "#7c3aed",
  },
  {
    id: "physics",
    name: "Gameplay, Physics & AI",
    short_name: "Physics & AI",
    description: "Steering/gravity feel, weapon cooldowns, enemy flank AI, waves & boss phases",
    color: "#0891b2",
  },
  {
    id: "audio",
    name: "Audio, Particles & VFX",
    short_name: "Audio & VFX",
    description: "Procedural Web Audio synth soundtrack, SFX recipes, particle trails & HUD glow",
    color: "#d97706",
  },
  {
    id: "qa",
    name: "Automated QA Playtest Swarm",
    short_name: "QA Playtest Swarm",
    description: "500-tick headless physics simulations in isolated egress-deny Firecracker microVMs",
    color: "#10b981",
  },
] as const;

export const QA_PROFILES: readonly QaProfileDef[] = [
  { bot_index: 0, profile_name: "Casual Newcomer", strategy: "casual", reaction_skill: 0.62, aggression: 0.45, boost_freq: 0.35, dodge_bias: 0.55 },
  { bot_index: 1, profile_name: "Arcade Speedrunner", strategy: "speedrunner", reaction_skill: 0.91, aggression: 0.65, boost_freq: 0.95, dodge_bias: 0.82 },
  { bot_index: 2, profile_name: "Aggressive Striker", strategy: "striker", reaction_skill: 0.84, aggression: 0.96, boost_freq: 0.68, dodge_bias: 0.58 },
  { bot_index: 3, profile_name: "Evasive Survivor", strategy: "evasive", reaction_skill: 0.88, aggression: 0.42, boost_freq: 0.52, dodge_bias: 0.96 },
  { bot_index: 4, profile_name: "Boss Hunter", strategy: "boss_hunter", reaction_skill: 0.89, aggression: 0.92, boost_freq: 0.78, dodge_bias: 0.74 },
  { bot_index: 5, profile_name: "No-Boost Purist", strategy: "purist", reaction_skill: 0.79, aggression: 0.64, boost_freq: 0.05, dodge_bias: 0.76 },
  { bot_index: 6, profile_name: "Precision Collector", strategy: "collector", reaction_skill: 0.86, aggression: 0.55, boost_freq: 0.64, dodge_bias: 0.84 },
  { bot_index: 7, profile_name: "Chaos Stress-Tester", strategy: "chaos", reaction_skill: 0.72, aggression: 0.88, boost_freq: 0.99, dodge_bias: 0.48 },
  { bot_index: 8, profile_name: "Pro Tournament Ace", strategy: "speedrunner", reaction_skill: 0.96, aggression: 0.88, boost_freq: 0.90, dodge_bias: 0.92 },
  { bot_index: 9, profile_name: "Edge-Case Fuzzer", strategy: "chaos", reaction_skill: 0.68, aggression: 0.95, boost_freq: 0.95, dodge_bias: 0.35 },
  { bot_index: 10, profile_name: "Endurance Marathon", strategy: "evasive", reaction_skill: 0.85, aggression: 0.50, boost_freq: 0.45, dodge_bias: 0.90 },
  { bot_index: 11, profile_name: "Combo Min-Maxer", strategy: "collector", reaction_skill: 0.93, aggression: 0.76, boost_freq: 0.82, dodge_bias: 0.86 },
] as const;

const WORLD_ROLES: ReadonlyArray<[string, string, string]> = [
  ["biome_director", "Biome & Terrain Director", "biome name, ground primary/secondary tones, elevation amplitude"],
  ["sky_architect", "Skybox & Horizon Architect", "sky zenith/horizon/bottom gradient hex colors"],
  ["skyline_sculptor", "Skyline & Landmarks Sculptor", "architectural tower/landmark color, emissive window glow, density"],
  ["layout_planner", "Track & Arena Layout Planner", "arena curvature, lane rhythm, sightline openness"],
  ["pbr_lighting", "PBR Lighting Mood Director", "ambient and directional sun light colors & intensities"],
  ["fog_weather", "Fog & Weather Artist", "volumetric fog color/density and weather particle system"],
  ["surface_shader", "Surface & Grid Material Tuner", "reflective grid/road accent lines and surface contrast"],
  ["hazard_planner", "Environmental Hazard Designer", "environmental obstacle silhouette & glow palette"],
  ["horizon_vista", "Horizon Vista Director", "distant skyline backdrop & horizon contrast"],
  ["micro_prop", "Micro-Prop Scatterer", "perimeter prop cadence and depth markers"],
  ["ambient_glow", "Ambient Bounce Architect", "indirect fill light warmth and shadow lift"],
  ["camera_framing", "Camera Framing Director", "horizon pitch balance and spatial scale"],
];

const ASSET_ROLES: ReadonlyArray<[string, string, string]> = [
  ["hero_chassis", "Hero Craft Chassis Sculptor", "hero vehicle/craft name, primary body color & scale"],
  ["hero_trim", "Hero Trim & Thruster Artist", "hero accent metal, emissive canopy & thruster flame color"],
  ["enemy_scout", "Scout Enemy 3D Sculptor", "fast flanker enemy name, hull color, emissive core & scale"],
  ["enemy_heavy", "Heavy Enemy 3D Sculptor", "armored heavy enemy name, armor color, core glow & scale"],
  ["enemy_swarm", "Interceptor Swarm Sculptor", "agile interceptor name, hull color & glow accent"],
  ["boss_sculptor", "Mega-Boss 3D Sculptor", "towering boss name, armor color, energy core color, ring count & scale"],
  ["relic_sculptor", "Collectible Relic Sculptor", "pickup/ring name, metallic gold/cyan hue & emissive glow"],
  ["obstacle_sculptor", "Obstacle & Cover Sculptor", "cover/pylon name, material color & emissive edge"],
  ["weapon_module", "Turret & Boost Module Sculptor", "thruster count, wing span & hero silhouette proportions"],
  ["rim_light", "Emissive Rim-Light Artist", "high-contrast emissive readability across all silhouettes"],
  ["hero_cockpit", "Hero Cockpit Detailer", "canopy visor specular contrast and trim hue"],
  ["boss_armor", "Boss Armor Finisher", "boss outer plating hue and silhouette scale"],
  ["debris_artist", "Destruction Debris Sculptor", "shatter shard tones and impact visibility"],
  ["shield_aura", "Shield Aura Artist", "hero defensive field tint and pulse clarity"],
  ["beacon_artist", "Waypoint & Beacon Sculptor", "goal beacon color and vertical sightline accent"],
  ["specular_polish", "PBR Specular Polisher", "balanced metalness contrast across hero & enemies"],
];

const PHYSICS_ROLES: ReadonlyArray<[string, string, string]> = [
  ["movement_tuner", "Movement & Velocity Tuner", "responsive player base speed and boost multiplier"],
  ["steering_drift", "Steering & Drift Engineer", "snappy turn rate and crisp lateral handling"],
  ["gravity_feel", "Gravity & Suspension Engineer", "gravity constant and hover/bounce feel"],
  ["weapon_balance", "Weapon & Cooldown Balancer", "weapon fire rate / pulse cooldown and crisp rhythm"],
  ["enemy_ai", "Enemy Patrol & Flank AI", "enemy speed and flanking aggression balance"],
  ["wave_director", "Wave Escalation Designer", "spawn cadence, enemy HP and escalating tension"],
  ["boss_phases", "Boss Attack Pattern Engineer", "boss HP and score threshold to trigger boss arrival"],
  ["mission_architect", "Mission & HUD Architect", "punchy game title, subtitle, tagline & mission objective"],
  ["combo_designer", "Combo Multiplier Designer", "pickup score value and streak reward pacing"],
  ["hitbox_forgive", "Hitbox & Forgiveness Tuner", "shield capacity and regeneration recovery curve"],
  ["juice_engineer", "Camera Shake & Juice Engineer", "impact feedback feel and boost surge energy"],
  ["autopilot_ai", "Autopilot Pathing Engineer", "smart demo AI evasion, pickup seeking & target lead"],
];

const AUDIO_ROLES: ReadonlyArray<[string, string, string]> = [
  ["synth_composer", "Synth Soundtrack Composer", "musical BPM, scale mode and root frequency"],
  ["bass_architect", "Bassline & Rhythm Architect", "lead and bass oscillator waveforms"],
  ["sfx_weapons", "Weapon & Boost SFX Designer", "laser/sonar/turbo synth pitch and punch"],
  ["sfx_impacts", "Explosion & Impact SFX Artist", "pickup chime frequency and explosion decay curve"],
  ["particle_vfx", "Particle Trail & Sparks Director", "thruster trail, spark and explosion particle hex colors"],
  ["hud_bloom", "HUD Palette & Bloom Director", "HUD accent hex color, particle density & emissive glow"],
  ["ambient_drone", "Ambient Atmosphere Designer", "background harmonic warmth and low-end presence"],
  ["fanfare_artist", "Boss & Victory Cue Designer", "boss arrival tension and combo chime energy"],
];

const DEPT_NAME_MAP: Record<DepartmentId, string> = {
  world: "World & Terrain Architects",
  assets: "3D Asset Sculptors",
  physics: "Gameplay, Physics & AI",
  audio: "Audio, Particles & VFX",
  qa: "Automated QA Playtest Swarm",
};

export function findPreset(idOrPrompt?: string | null): GamePreset | undefined {
  if (!idOrPrompt) return undefined;
  const norm = idOrPrompt.trim().toLowerCase();
  return PRESETS.find(
    (p) => p.id === norm || p.label.toLowerCase() === norm || p.short_label.toLowerCase() === norm,
  );
}

export function wantsSailing(prompt: string): boolean {
  return /\b(pirates?|pirate[- ]?ships?|buccaneers?|corsairs?|galleons?|schooners?|sloops?|sailboats?|sailing|sails?(?=.{0,50}\b(?:ships?|boats?|sea|seas|islands?|ocean)\b)|tall ships?|naval|nautical|treasure island|sea of thieves)\b/i.test(prompt)
    && !/\b(space pirates?|spaceships?|starships?|submarines?)\b/i.test(prompt);
}

export class UnsupportedGamePrompt extends Error {
  constructor() {
    super("Try a pirate ship, drift race, Mars rover, fortress defense or submarine game. You can customize any of the five styles below.");
  }
}

export function classifyPromptToGenre(
  prompt: string,
  presetId?: string | null,
): { genre: GameGenre; preset: GamePreset | null; inferredTitle: string } {
  const lower = prompt.trim().toLowerCase();
  const preset = findPreset(prompt) ?? findPreset(presetId);
  if (preset && (!lower || findPreset(prompt) || lower === preset.prompt.toLowerCase())) {
    return { genre: preset.genre, preset, inferredTitle: preset.label };
  }

  // Match the requested game, not an incidental adjective or a hash of unknown text.
  if (/\b(chess|checkers|puzzle|sudoku|solitaire|casino|blackjack|poker|platformer|soccer|football|basketball|golf|tennis|pinball|farming|trivia|rpg|dating sim|city builder|flight simulator|space pirates?|spaceships?|starships?)\b/.test(lower)) {
    throw new UnsupportedGamePrompt();
  }
  let genre: GameGenre;
  if (wantsSailing(prompt)) {
    return { genre: "pirate_voyage", preset: null, inferredTitle: "Corsair Cove" };
  } else if (/\b(sub|submarines?|ocean|abyss|abyssal|deep sea|underwater|coral|kraken|leviathan|reef|trench|sharks?)\b/.test(lower)) {
    genre = "abyssal_run";
  } else if (/\b(citadel|tower defen[cs]e|turrets?|fortress|castle|sky island|bastion|siege golem|airship)\b/.test(lower)) {
    genre = "citadel_defense";
  } else if (/\b(drift|drifting|races?|racers?|racing|highway|hovercars?|rally|f1|karts?|go-kart|expressway|cars?)\b/.test(lower)) {
    genre = "cyber_drift";
  } else if (/\b(mars|rovers?|asteroids?|survivor|shooter|twin-stick|mechs?|alien swarms?|space battle|arena survival)\b/.test(lower)) {
    genre = "asteroid_siege";
  } else {
    throw new UnsupportedGamePrompt();
  }

  const cleanWords = prompt
    .replace(/[^a-zA-Z0-9\s\-+']/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  const inferredTitle =
    cleanWords.length > 0
      ? cleanWords
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ")
      : PRESETS.find((p) => p.genre === genre)?.label ?? "Game Forge 3D";

  return { genre, preset: null, inferredTitle };
}

export function buildStudioRoster(size: SwarmSize): AgentRoleDef[] {
  const counts: Record<DepartmentId, number> =
    size === 60
      ? { world: 12, assets: 16, physics: 12, audio: 8, qa: 12 }
      : { world: 8, assets: 10, physics: 8, audio: 6, qa: 8 };

  const defs: AgentRoleDef[] = [];
  let idx = 0;

  const pushRoles = (
    deptId: DepartmentId,
    source: ReadonlyArray<[string, string, string]>,
    count: number,
  ) => {
    for (let i = 0; i < count; i += 1) {
      const [roleId, roleTitle, focusHint] = source[i % source.length];
      defs.push({
        agent_index: idx,
        dept_id: deptId,
        dept_name: DEPT_NAME_MAP[deptId],
        role_id: roleId,
        role_title: roleTitle,
        focus_hint: focusHint,
        wave_index: Math.floor(idx / 10),
      });
      idx += 1;
    }
  };

  pushRoles("world", WORLD_ROLES, counts.world);
  pushRoles("assets", ASSET_ROLES, counts.assets);
  pushRoles("physics", PHYSICS_ROLES, counts.physics);
  pushRoles("audio", AUDIO_ROLES, counts.audio);

  for (let i = 0; i < counts.qa; i += 1) {
    const profile = QA_PROFILES[i % QA_PROFILES.length];
    defs.push({
      agent_index: idx,
      dept_id: "qa",
      dept_name: DEPT_NAME_MAP.qa,
      role_id: `qa_bot_${i + 1}`,
      role_title: `QA Bot · ${profile.profile_name}`,
      focus_hint: `500-tick headless physics playtest (${profile.strategy})`,
      wave_index: Math.floor(idx / 10),
      qa_profile: { ...profile, bot_index: i },
    });
    idx += 1;
  }

  return defs;
}

export function buildModRoster(): AgentRoleDef[] {
  const defs: AgentRoleDef[] = [];
  let idx = 0;

  const pick = (deptId: DepartmentId, source: ReadonlyArray<[string, string, string]>, count: number) => {
    for (let i = 0; i < count; i += 1) {
      const [roleId, roleTitle, focusHint] = source[i % source.length];
      defs.push({
        agent_index: idx,
        dept_id: deptId,
        dept_name: DEPT_NAME_MAP[deptId],
        role_id: `mod_${roleId}`,
        role_title: `Mod · ${roleTitle}`,
        focus_hint: focusHint,
        wave_index: Math.floor(idx / 8),
      });
      idx += 1;
    }
  };

  pick("world", [WORLD_ROLES[0], WORLD_ROLES[1], WORLD_ROLES[4], WORLD_ROLES[5]], 4);
  pick("assets", [ASSET_ROLES[0], ASSET_ROLES[2], ASSET_ROLES[5], ASSET_ROLES[6]], 4);
  pick("physics", [PHYSICS_ROLES[0], PHYSICS_ROLES[2], PHYSICS_ROLES[5], PHYSICS_ROLES[6]], 4);
  pick("audio", [AUDIO_ROLES[0], AUDIO_ROLES[4]], 2);

  for (let i = 0; i < 2; i += 1) {
    const profile = QA_PROFILES[i === 0 ? 1 : 7]; // Speedrunner + Chaos Stress-Tester
    defs.push({
      agent_index: idx,
      dept_id: "qa",
      dept_name: DEPT_NAME_MAP.qa,
      role_id: `mod_qa_${i + 1}`,
      role_title: `Hot-Patch QA · ${profile.profile_name}`,
      focus_hint: `500-tick regression physics verification (${profile.strategy})`,
      wave_index: Math.floor(idx / 8),
      qa_profile: { ...profile, bot_index: i },
    });
    idx += 1;
  }

  return defs;
}
