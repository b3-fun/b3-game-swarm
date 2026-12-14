const embedded = !!window.frameElement && new URLSearchParams(location.search).has("embedded");
if (embedded) document.body.classList.add("embedded");
function notifyForge(type, message = "") {
  if (!embedded) return;
  const run = appState.activeRun;
  window.frameElement?.dispatchEvent(new CustomEvent("forge-event", {
    detail: { type, message, id: run?.id, title: run?.spec?.title, voyage: !!run?.spec?.voyage, controls: run?.spec?.controls_hint },
  }));
}

import { GameAudioSynth } from "/audio.js";
import { GameForge3DEngine } from "/engine3d.js";

B3UI.mount();

const $ = (id) => document.getElementById(id);

const STUDIO_TEAMS = {
  world: { name: "World design", task: "Terrain, lighting and sky", shape: "M2 19 9 6l4 7 3-5 6 11zM7 10h4" },
  assets: { name: "3D assets", task: "Models and materials", shape: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10M8 5l9 5" },
  physics: { name: "Gameplay", task: "Movement, physics and AI", shape: "M5 6h14l3 13h-4l-4-4h-4l-4 4H2zM6 11h4m-2-2v4m7-1h.1m2-2h.1" },
  audio: { name: "Sound and effects", task: "Music, particles and effects", shape: "M3 10v4m4-8v12m5-16v20m5-14v8m4-6v4" },
  qa: { name: "Playtesting", task: "Physics and stability checks", shape: "M20 12a8 8 0 1 1-8-8h4M9 11l4 4 9-10" },
};

// Activity is owned by the composer when the 3D player is embedded.
// Only enumerated team descriptions and numeric telemetry enter the feed.
const countOf = n => Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
function studioActivity(isMod) {
  const feed = embedded ? window.frameElement?.activity : window.B3Activity?.start({
    title: isMod ? "Changing a 3D game" : "Building a 3D game",
    mode: appState.meta?.demo_mode ? "demo" : "live",
  });
  const sent = new Set();
  function log(id, section, title, detail, tone = "info") {
    if (!feed || sent.has(id)) return;
    sent.add(id);
    feed.log(section, title, {detail, tone});
  }
  function finish(title, tone) {
    if (!embedded) feed?.end(title, {tone});
    else if (tone !== "success") log("issue", "Studio", title, "", tone);
  }
  log("prepare","Studio",isMod ? "Requested a 3D change" : "Requested a 3D build",
    `${isMod ? 16 : countOf(appState.swarmSize)} roles across five teams`);
  return { log, finish, feed };
}

const appState = {
  meta: null,
  runs: [],
  activeRun: null,
  activePresetId: "pirate-voyage",
  swarmSize: 40,
  isBuilding: false,
  isModding: false,
  eventSource: null,
  agentStates: new Map(), // agent_index -> "queued" | "running" | "done"
  engine: null,
  audio: new GameAudioSynth(),
};

function fmtSec(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtCost(usd) {
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "—";
  if (usd < 0.001) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

function fmtMinSec(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initTheme() {
  const system = matchMedia("(prefers-color-scheme: dark)");
  // Embedded controls follow the composer's theme. Do not overwrite a
  // visitor's standalone studio preference when they open Game Forge.
  let saved;
  if (!embedded) {
    try { saved = localStorage.getItem("gf_theme"); } catch {}
  }
  const sync = () => applyTheme(saved ? saved === "dark" : system.matches);
  sync();
  system.addEventListener("change", sync);
  $("theme-toggle").addEventListener("click", () => {
    saved = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    if (!embedded) {
      try { localStorage.setItem("gf_theme", saved); } catch {}
    }
    sync();
  });
}

function applyTheme(dark) {
  if (dark) document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
  $("theme-icon-moon").hidden = dark;
  $("theme-icon-sun").hidden = !dark;
}

function setSwarmSize(size) {
  appState.swarmSize = size === 60 ? 60 : 40;
  $("mode-40").classList.toggle("active", appState.swarmSize === 40);
  $("mode-40").setAttribute("aria-selected", String(appState.swarmSize === 40));
  $("mode-60").classList.toggle("active", appState.swarmSize === 60);
  $("mode-60").setAttribute("aria-selected", String(appState.swarmSize === 60));

  $("topbar-sub").textContent = "3D studio";
  const shown = appState.activeRun;
  renderDepartments(shown?.swarm_size === appState.swarmSize ? shown : null);
}

function renderPresets() {
  const list = $("preset-list");
  const presets = [...(appState.meta?.presets || [])].sort((a,b) => Number(b.id === "pirate-voyage") - Number(a.id === "pirate-voyage"));
  list.innerHTML = presets
    .map(
      (p) => `
      <button type="button" class="gf-preset-btn ${p.id === appState.activePresetId ? "active" : ""}" data-preset-id="${escapeHtml(p.id)}">
        <span>${escapeHtml(p.short_label || p.label)}</span>
      </button>`,
    )
    .join("");

  list.querySelectorAll(".gf-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (appState.isBuilding || appState.isModding) return;
      const id = btn.getAttribute("data-preset-id");
      const preset = presets.find((p) => p.id === id);
      if (!preset) return;
      showExample(preset);
      if (!embedded && window.B3Activity) {
        const sample = window.B3Activity.start({title:"Exploring a 3D example", mode:"sample"});
        sample.log("Browser","Opened a prebuilt game",{detail:"Rendered with WebGL · No live job"});
        sample.end("Example ready", {tone:"success"});
      }
    });
  });
}

function renderModChips() {
  const wrap = $("mod-chips");
  const coins = appState.activeRun?.spec?.assets.collectible.shape === "coin";
  const chips = appState.activeRun?.spec?.voyage ? [
    { label: "Red sails at sunset", prompt: "Red sails at sunset" },
    { label: "Rough seas and a kraken", prompt: "Night storm, rough seas and a kraken" },
    { label: "More treasure", prompt: "Double treasure" },
    { label: "Time trial", prompt: coins ? "Collect 10 gold coins in 45 seconds" : "Collect 10 gold chests in 45 seconds" },
    { label: "Calm voyage", prompt: "Sunny daylight, calm seas, no kraken and no rivals" },
  ] : appState.meta?.mod_chips || [];
  wrap.innerHTML = chips
    .map(
      (c) => `
      <button type="button" class="gf-mod-chip" data-mod-prompt="${escapeHtml(c.prompt)}" ${!appState.activeRun || appState.isBuilding || appState.isModding ? "disabled" : ""}>
        + ${escapeHtml(c.label)}
      </button>`,
    )
    .join("");

  wrap.querySelectorAll(".gf-mod-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prompt = btn.getAttribute("data-mod-prompt");
      if (!prompt) return;
      $("mod-input").value = prompt;
      void startLiveMod(prompt);
    });
  });
}

function renderHistorySelect() {
  const select = $("history-select");
  const saved = appState.runs.filter(r => r.kind !== "mod16" && r.status === "completed");
  B3UI.setOptions(select, [
    { value: "", label: saved.length ? "Saved builds" : "No saved builds" },
    ...saved.map(run => ({ value: String(run.id), label: run.display_title })),
  ], appState.activeRun?.id || "");
}

function showExample(preset) {
  if (!preset || !appState.meta.examples?.[preset.id]) return;
  const spec = appState.meta.examples[preset.id];
  closeEventSource();
  appState.activeRun = null;
  appState.activePresetId = preset.id;
  if (!embedded) sessionStorage.removeItem("gf_last");
  $("prompt-input").value = preset.prompt;
  $("build-feedback").hidden = true;
  renderPresets();
  renderHistorySelect();
  renderDepartments(null);
  $("hud-title").textContent = spec.title;
  $("hud-genre").textContent = spec.genre_label;
  $("combo-label").textContent = spec.voyage ? (spec.assets.collectible.shape === "coin" ? "Coins" : "Chests") : "Combo";
  $("special-btn").textContent = spec.voyage ? "Wind" : "Action";
  $("wind-status").hidden = !spec.voyage;
  $("hud-controls-hint").textContent = spec.controls_hint;
  $("save-game").href = `/api/examples/${encodeURIComponent(preset.id)}/game.html`;
  $("save-game").hidden = false;
  $("sample-badge").hidden = false;
  $("sample-tip").hidden = false;
  $("proof-drawer").hidden = $("kpi-inline").hidden = true;
  setPlayable(true);
  $("mod-card").hidden = true;
  appState.engine.enterBlueprintMode();
  appState.engine.loadSpec(spec, "verified");
  appState.engine.setAutopilot(true);
  appState.audio.updateSpec(spec.audio);
}

let crew = [];
let displayedAgents = [];

let displayedRun = null;

// Show the compiled settings related to an assignment separately from the worker's raw response.
function roleSettings(agent, spec) {
  if (agent.qa_result) {
    const q = agent.qa_result;
    return {Result: q.verdict, Score: q.score, "Ticks survived": `${q.survived_ticks} / ${q.ticks_simulated}`,
      "Collision checks": q.collision_checks, Crashes: q.crash_count};
  }
  if (!spec || agent.status !== "done") return {};
  const {world:w, assets:a, physics:p, audio:s, voyage:v} = spec;
  const role = agent.role_id?.replace(/^mod_/, "");
  const part = (obj, fields) => Object.fromEntries(fields.split(" ").filter(k=>obj?.[k]!=null).map(k=>{
    const label = k.charAt(0).toUpperCase()+k.slice(1).replaceAll("_"," ");
    const value = obj[k];
    return [label, typeof value==="string" ? value.replaceAll("_"," ") : value];
  }));
  if (agent.dept_id==="world") {
    const fields = {
      sky_architect:"sky_top sky_horizon sky_bottom", skyline_sculptor:"landmark_color landmark_emissive landmark_density",
      layout_planner:"track_curve elevation_amp", pbr_lighting:"ambient_intensity sun_color sun_intensity",
      fog_weather:"weather fog_color fog_density", surface_shader:"ground_primary ground_secondary grid_color",
      horizon_vista:"sky_horizon fog_density", ambient_glow:"ambient_color ambient_intensity",
      camera_framing:"sky_horizon track_curve", micro_prop:"landmark_density landmark_color"
    };
    if (role==="hazard_planner") return v ? part(v,"swell rivals") : part(a.obstacle,"name shape scale");
    if (role?.endsWith("layout_planner") && v) return part(v,"islands treasure_spacing treasure_goal time_limit_s rivals");
    return part(w,fields[role] || "biome_name ground_primary ground_secondary weather");
  }
  if (agent.dept_id==="assets") {
    if (role?.startsWith("enemy_")) {
      const index=["enemy_scout","enemy_heavy","enemy_swarm"].indexOf(role);
      return part(a.enemies[index] || a.enemies[0],"name body_color scale speed_mult");
    }
    if (role?.startsWith("boss_")) return part(a.boss,"name scale armor_color core_color");
    if (role==="relic_sculptor" || role==="beacon_artist") return part(a.collectible,"name value color");
    if (role==="obstacle_sculptor") return part(a.obstacle,"name color scale");
    if (role==="debris_artist") return part(s,"explosion_color particle_density");
    if (v) return {Ship:a.hero.name, Hull:a.hero.body_color, Sails:a.hero.accent_color, Scale:a.hero.scale};
    return part(a.hero,role==="hero_trim" ? "name accent_color emissive_color" : "name body_color accent_color scale");
  }
  if (agent.dept_id==="physics") {
    if (role==="mission_architect") return {Game:spec.title,Controls:spec.controls_hint};
    if (role==="combo_designer") return part(a.collectible,"name value");
    if (role==="enemy_ai" && v) return part(v,"rivals swell");
    const fields = {
      movement_tuner:"player_speed boost_multiplier", steering_drift:"turn_rate player_speed",
      gravity_feel:"gravity", weapon_balance:"fire_rate boost_multiplier", enemy_ai:"enemy_speed enemy_hp",
      wave_director:"spawn_rate enemy_hp", boss_phases:"boss_hp boss_trigger_score",
      hitbox_forgive:"shield_max shield_regen", juice_engineer:"boost_multiplier turn_rate",
    };
    return part(p,fields[role] || "turn_rate player_speed boost_multiplier");
  }
  if (agent.dept_id==="audio") {
    const fields = {
      bass_architect:"lead_wave bass_wave", sfx_weapons:"laser_hz", sfx_impacts:"pickup_hz explosion_decay",
      particle_vfx:"trail_color spark_color explosion_color", hud_bloom:"hud_accent bloom_strength particle_density",
      ambient_drone:"root_hz bass_wave", fanfare_artist:"scale pickup_hz"
    };
    return part(s,fields[role] || "bpm scale root_hz");
  }
  return {};
}

function renderAgent(index, agents = crew, run = appState.activeRun) {
  displayedRun = run;
  if (!agents.length) return;
  const agent = agents[index];
  if (!agent) return;
  const title = agent.role_title || `Agent ${index + 1}`;
  const kv = (label, value) => {
    const chip = /^#[a-f\d]{6}$/i.test(String(value)) ? `<i class="gf-swatch" style="background:${value}"></i>` : "";
    return `<div><dt>${escapeHtml(label)}</dt><dd>${chip}${escapeHtml(value)}</dd></div>`;
  };
  const selector = $("agent-select");
  // Status ticks should not rebuild the open menu or move keyboard focus.
  if (displayedAgents?.length !== agents.length || agents.some((a,i) => a.role_title !== displayedAgents[i].role_title)) {
    B3UI.setOptions(selector, agents.map((member,i) => ({
      value: String(i), label: `${i + 1}. ${member.role_title}`,
    })), String(index));
  } else if (selector.value !== String(index)) {
    selector.value = String(index);
  }
  displayedAgents = agents;
  const status = agent.status ? agent.status[0].toUpperCase() + agent.status.slice(1) : "Ready";
  const team = STUDIO_TEAMS[agent.dept_id]?.name || agent.dept_name;
  const duration = (ms) => Number.isFinite(ms) ? `${Math.round(ms)} ms` : "—";
  const runtime = agent.sandbox_id
    ? kv("VM", agent.sandbox_id) + kv("Inference", duration(agent.infer_ms)) + kv("Execution", duration(agent.exec_ms))
    : "";
  const result = agent.qa_result || agent.payload;
  const isDemo = run?.mode === "demo" || (run?.mode == null && appState.meta?.demo_mode);
  const settings = roleSettings(agent,run?.spec);
  const task = appState.meta?.rosters?.[60]?.find(role=>role.role_title===agent.role_title.replace(/^Mod · /,""));
  const summary = (agent.error_message && "This agent could not finish.") || (!isDemo && agent.output_summary) || agent.focus_hint || task?.focus_hint;
  const caption = agent.qa_result ? "Playtest" : run?.mod_prompt ? "After this change" : "Current game settings";
  $("agent-heading").textContent = run?.mod_prompt ? "Mod agent" : "Build agent";
  $("agent-detail").innerHTML = `
    <div class="gf-inspect-label"><strong>${escapeHtml(team)}</strong>
      <span class="b3-pill" data-tone="${agent.status === "done" ? "success" : agent.status === "failed" ? "error" : "quiet"}">${isDemo ? "Demo · " : ""}${escapeHtml(status)}</span>
    </div>
    ${run?.mod_prompt ? `<p>“${escapeHtml(run.mod_prompt)}”</p>` : summary ? `<p>${escapeHtml(summary)}</p>` : ""}
    ${run?.mod_prompt && run.spec.mod_history?.length ? `<p>${escapeHtml(run.spec.mod_history.at(-1).changes?.join(" · "))}</p>` : ""}
    ${Object.keys(settings).length ? `<h3>${caption}</h3><dl>${Object.entries(settings).map(([key,value])=>kv(key,value)).join("")}</dl>` : ""}
    ${result ? `<details><summary>${agent.qa_result ? "Playtest data" : "Agent output"}</summary><pre>${escapeHtml(JSON.stringify(result, null, 2))}</pre></details>` : ""}
    <details><summary>Run details</summary><dl>${kv("Wave", agent.wave_index + 1)}${runtime}${!isDemo && agent.served_model ? kv("Model", agent.served_model) : ""}${agent.sha256 ? kv("Digest", agent.sha256) : ""}</dl></details>`;
  if (!$("agent-dialog").open) $("agent-dialog").showModal();
}

function renderDepartments(run) {
  const size = run?.swarm_size ?? appState.swarmSize;
  const counts = size === 60 ? [12, 16, 12, 8, 12] : [8, 10, 8, 6, 8];
  const teams = run?.departments || appState.meta?.departments || [];
  const planned = appState.meta?.rosters?.[size] || [];
  const liveDialog = $("agent-dialog").open && displayedAgents === crew;
  crew = run?.agents?.length ? run.agents : planned;
  if (liveDialog) renderAgent(Number($("agent-select").value));
  const progress = run?.completed_count ?? 0;
  $("depts-progress-pill").textContent = `${progress} / ${size}`;
  $("depts-progress-pill").dataset.tone = progress >= size ? "success" : run ? "brand" : "quiet";
  $("depts-sub").textContent = run
    ? (progress >= size ? "Build complete" : "Agents finished")
    : (appState.activeRun ? `${size} agents for the next build` : `${size} agents ready`);

  let offset = 0;
  $("dept-list").innerHTML = teams.map((dept, index) => {
    const team = STUDIO_TEAMS[dept.dept_id || dept.id];
    const total = dept.target_count ?? counts[index];
    const done = dept.done_count ?? 0;
    const elapsed = dept.elapsed_ms ? `<span class="gf-dept-elapsed">${fmtSec(dept.elapsed_ms)}</span>` : "";
    const start = offset;
    const tracks = Array.from({ length: total }, (_, i) => {
      const status = run && appState.agentStates.get(offset + i);
      const activity = done === total ? "done" : status || (i < done ? "done" : "queued");
      const label = crew[offset + i]?.role_title || `Agent ${offset + i + 1}`;
      return `<button type="button" class="gf-agent-dot" data-state="${escapeHtml(activity)}"
        data-agent-index="${offset + i}" title="${escapeHtml(label)}" aria-label="Inspect ${escapeHtml(label)}"></button>`;
    });
    offset += total;
    return `<div class="gf-dept-row" data-status="${escapeHtml(dept.status || "pending")}">
      <div class="gf-dept-top">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
          <path d="${team?.shape || ""}"/>
        </svg>
        <button type="button" class="gf-dept-name" data-agent-index="${start}" aria-haspopup="dialog">
          ${escapeHtml(team?.name || dept.name)} <span aria-hidden="true">›</span>
        </button>
        ${elapsed}
        <span class="gf-dept-metrics tabular-nums">${done} / ${total}</span>
      </div>
      <div class="gf-agent-dots">${tracks.join("")}</div>
      <span class="gf-dept-summary">${escapeHtml(dept.summary || team?.task || dept.description)}</span>
    </div>`;
  }).join("");
}

function setPlayable(ready) {
  for (const id of ["play-controls", "game-footer", "game-score"]) $(id).hidden = !ready;
  $("mod-card").hidden = !ready;
  if (!ready) $("voyage-result").hidden = true;
}

function setBuilding(building) {
  appState.isBuilding = building;
  for (const id of ["build-btn", "mode-40", "mode-60", "history-select"]) $(id).disabled = building;
  $("build-btn-label").textContent = building ? "Building…" : "Build game";
  if (building) {
    setPlayable(false);
    $("proof-drawer").open = false;
  }
}

function showDurations(run) {
  const measured = (run.departments || []).filter(d => Number.isFinite(d.elapsed_ms) && d.elapsed_ms > 0);
  const max = Math.max(1, ...measured.map(d => d.elapsed_ms));
  $("duration-heading").textContent = run.mode === "demo" || appState.meta?.demo_mode
    ? "Example team timings" : "Time by team";
  $("duration-total").textContent = run.total_ms ? `${fmtSec(run.total_ms)} elapsed` : "";
  $("duration-chart").replaceChildren(...measured.map(team => {
    const row = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = STUDIO_TEAMS[team.dept_id]?.name || team.name;
    const bar = document.createElement("span");
    bar.className = "gf-time-track";
    const fill = document.createElement("span");
    fill.style.width = `${team.elapsed_ms / max * 100}%`;
    bar.append(fill);
    row.append(label, bar, document.createTextNode(fmtSec(team.elapsed_ms)));
    return row;
  }));
  $("duration-chart").parentElement.hidden = !measured.length;
}

function updateTopKpis(run) {
  if (!run) return;
  $("sample-badge").hidden = $("sample-tip").hidden = true;
  showDurations(run);
  $("kpi-time").textContent = run.total_ms ? fmtSec(run.total_ms) : "…";
  $("kpi-vms").textContent = run.vms_spawned
    ? `${run.vms_cleaned}/${run.vms_spawned}`
    : `${run.swarm_size + 1}`;
  $("kpi-cost").textContent = run.cost_usd > 0 ? fmtCost(run.cost_usd) : "—";
  $("kpi-cost").parentElement.hidden = !(run.cost_usd > 0) || appState.meta.demo_mode;
  $("kpi-qa").textContent = `${run.qa_passed_count}/${run.qa_total_count}`;

  const spec = run.spec;
  if (spec) {
    $("combo-label").textContent = spec.voyage ? (spec.assets.collectible.shape === "coin" ? "Coins" : "Chests") : "Combo";
    $("special-btn").textContent = spec.voyage ? "Wind" : "Action";
    $("hud-title").textContent = spec.title || run.display_title;
    $("hud-genre").textContent = spec.genre_label || run.genre;
    $("wind-status").hidden = !spec.voyage;
    $("mod-input").placeholder = spec.voyage ? "Try black sails or a storm at sea" : "Describe a change, like lower gravity or neon rain";
    $("hud-controls-hint").textContent =
      spec.controls_hint || "WASD / Arrows pilot · Space special action";
  }

  const ready = run.status === "completed";
  setPlayable(ready);
  $("proof-drawer").hidden = !ready;
  $("kpi-inline").hidden = !ready;
  $("save-game").hidden = !ready;
  $("save-game").href = `/api/runs/${encodeURIComponent(run.id)}/export/game.html`;
  $("export-glb-btn").disabled = !ready;
  $("export-blender-link").setAttribute("aria-disabled", String(!ready));
  $("export-blender-link").href = ready ? `/api/runs/${encodeURIComponent(run.id)}/export/blender.py` : "#";
  $("proof-spec-link").href = `/api/runs/${encodeURIComponent(run.id)}/spec.json`;
  $("mod-btn").disabled = !ready || appState.isBuilding || appState.isModding;

  if (ready) {
    const qaTicks = run.spec?.qa?.total_ticks || run.qa_total_count * 500;
    $("hud-verified-text").textContent =
      `${run.completed_count}/${run.swarm_size} agents · ${run.qa_passed_count}/${run.qa_total_count} playtests passed · ${qaTicks.toLocaleString()} ticks`;
    $("build-overlay").hidden = true;
  }

  renderModChips();
  renderInfrastructureProof(run);
}

function renderInfrastructureProof(run) {
  if (!run) return;
  const simulated = run.mode === "demo" || appState.meta?.demo_mode;
  $("proof-vm-pill").textContent = simulated ? "Simulated · no VMs used" : `${run.vms_cleaned} / ${run.vms_spawned} VMs cleaned (peak ${run.peak_active_vms || 0})`;
  $("proof-vm-pill").setAttribute(
    "data-tone",
    run.vms_spawned > 0 && run.vms_cleaned === run.vms_spawned ? "success" : "brand",
  );
  $("proof-summary-meta").textContent = simulated ? "Offline example" :
    `${run.execution_mode} · ${run.prompt_tokens.toLocaleString()} input / ${run.completion_tokens.toLocaleString()} output tokens`;

  const wavesEl = $("proof-waves");
  wavesEl.previousElementSibling.textContent = simulated ? "Simulated forks" : "Sandbox forks";
  document.querySelector(".gf-proof-qa-panel h3").textContent = simulated ? "Simulated playtests" : "Automated playtests · isolated VMs";
  document.querySelector(".gf-proof-qa-panel th:nth-child(2)").textContent = simulated ? "Example ID" : "Firecracker VM ID";
  const lines = [];
  if (run.parent_sandbox_id) {
    lines.push(
      `<div class="gf-wave-line"><span>Parent VM <code>${escapeHtml(run.parent_sandbox_id)}</code></span><span>boot ${Math.round(run.boot_ms || 0)}ms · seed ${Math.round(run.seed_ms || 0)}ms</span></div>`,
    );
  }
  for (const w of run.fork_waves || []) {
    const st = (w.server_timing || [])
      .slice(0, 3)
      .map((p) => `${p.name}=${Math.round(p.dur_ms)}ms`)
      .join(" ");
    lines.push(
      `<div class="gf-wave-line"><span>Wave ${w.wave_index + 1} · fork(×${w.count}) → <code>${escapeHtml(w.sandbox_ids[0] || "")}…</code></span><span>${Math.round(w.duration_ms)}ms ${st ? `(${escapeHtml(st)})` : ""} · clean ${Math.round(w.cleaned_ms || 0)}ms</span></div>`,
    );
  }
  wavesEl.innerHTML = lines.length ? lines.join("") : "Awaiting Firecracker COW fork waves…";

  const modsEl = $("proof-mods");
  const mods = run.spec?.mod_history || [];
  $("inspect-mod").hidden = !mods.length;
  $("mod-count").hidden = !!mods.length;
  if (mods.length) $("inspect-mod").dataset.modId = mods.at(-1).mod_run_id;
  else delete $("inspect-mod").dataset.modId;
  if (mods.length === 0) {
    modsEl.innerHTML = "No changes yet.";
  } else {
    modsEl.innerHTML = mods
      .slice()
      .reverse()
      .map(
        (m) => `
        <div class="gf-mod-log-item">
          <div><strong>${escapeHtml(m.prompt)}</strong> · <span class="mono">${fmtSec(m.duration_ms)} · ${m.vms_used} ${simulated ? "simulated VMs" : "VMs"}</span></div>
          <div>${escapeHtml(m.changes?.join(" · ") || m.summary)}</div>
          <button class="b3-btn b3-btn-raised" type="button" data-size="sm" data-mod-id="${escapeHtml(m.mod_run_id)}">Inspect agents</button>
        </div>`,
      )
      .join("");
  }

  const tbody = $("proof-qa-tbody");
  const bots = run.spec?.qa?.bots || [];
  if (bots.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="gf-empty-cell">QA Playtest Swarm executes 500 ticks per bot across isolated egress-deny Firecracker microVMs.</td></tr>`;
  } else {
    tbody.innerHTML = bots
      .map(
        (b) => `
        <tr>
          <td><strong>${escapeHtml(b.profile_name)}</strong></td>
          <td class="mono">${escapeHtml(b.sandbox_id || "—")}</td>
          <td>${b.ticks_simulated}</td>
          <td>${b.survival_pct}% ${b.win ? "✓" : ""}</td>
          <td>${b.score.toLocaleString()}</td>
          <td>${b.enemies_defeated}</td>
          <td>${b.crash_count}</td>
          <td class="mono">${escapeHtml(b.sha256 || "—")}</td>
        </tr>`,
      )
      .join("");
  }
}

function closeEventSource() {
  clearTimeout(appState.retryTimer);
  appState.retryTimer = null;
  if (appState.eventSource) {
    appState.eventSource.close();
    appState.eventSource = null;
  }
}

function setLiveStatus(text, tone = "live") {
  $("live-status").setAttribute("data-tone", tone);
  const status = appState.meta?.demo_mode
    ? text.replace(/^(Live|Demo) · /, "").replace("live Firecracker VMs", "VMs")
    : text;
  $("live-status-text").textContent = appState.meta?.demo_mode ? `Demo · ${status}` : status;
}

async function selectRun(runId) {
  closeEventSource();
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
  if (!res.ok) return;
  const { run } = await res.json();
  if (!embedded) sessionStorage.setItem("gf_last", run.id);
  appState.activeRun = run;
  setSwarmSize(run.swarm_size);
  appState.agentStates.clear();
  for (const agt of run.agents || []) {
    appState.agentStates.set(agt.agent_index, agt.status === "done" ? "done" : "queued");
  }
  appState.activePresetId = run.preset_id;
  renderPresets();
  $("prompt-input").value = run.prompt || "";
  renderDepartments(run);
  updateTopKpis(run);
  renderHistorySelect();
  appState.engine.enterBlueprintMode();
  appState.engine.setAutopilot(true);
  appState.engine.loadSpec(run.spec, run.status === "completed" ? "verified" : run.spec.assembly_stage);
  appState.audio.updateSpec(run.spec.audio);

  const latestMod = run.spec?.mod_history?.[run.spec.mod_history.length - 1];
  $("mod-status").textContent = latestMod
    ? latestMod.summary
    : "Changes apply while you play";
}

async function startBuild(prompt, presetId = null, remix) {
  if (appState.isBuilding || appState.isModding) return;
  closeEventSource();
  const activity = studioActivity(false);
  $("build-feedback").hidden = true;
  $("build-btn-label").textContent = "Starting…";
  $("build-btn").disabled = true;
  appState.isBuilding = true;
  $("history-select").disabled = true;
  $("mode-40").disabled = true;
  $("mode-60").disabled = true;
  try {
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt,
        preset_id: presetId,
        remix,
        swarm_size: appState.swarmSize,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to start build");

    appState.engine.setAutopilot(true);
    setBuilding(true);
    appState.activePresetId = presetId;
    renderPresets();
    appState.agentStates.clear();
    $("mod-btn").disabled = true;
    $("build-overlay").hidden = false;
    $("overlay-title").textContent = `Starting ${appState.swarmSize} agents`;
    $("overlay-sub").textContent = "Preparing a shared workspace";
    $("overlay-bar").style.width = "0%";
    setLiveStatus(`Building · ${appState.swarmSize} agents`, "warning");
    appState.engine.enterBlueprintMode();
    $("mod-status").textContent = "Changes apply while you play";
    $("mod-input").value = "";
    appState.activeRun = data.run;
    renderDepartments(data.run);
    updateTopKpis(data.run);
    streamRunEvents(data.run.id, false, activity);
  } catch (err) {
    setBuilding(false);
    $("build-overlay").hidden = true;
    const feedback = err.message?.startsWith("No change applied")
      ? "No change applied. Try a timer, more gold, black sails or faster steering."
      : err.message?.startsWith("Try a pirate ship")
      ? "This 3D studio supports sailing, drift, rover, fortress or submarine games. Try Canvas for other ideas."
      : "Could not start the 3D build. Try again shortly.";
    activity.finish("3D build could not start", "error");
    notifyForge("error", feedback);
    $("build-feedback").textContent = feedback;
    $("build-feedback").hidden = false;
  }
}

async function startLiveMod(modPrompt) {
  if (!appState.activeRun || appState.isBuilding || appState.isModding) return;
  const activity = studioActivity(true);
  appState.isModding = true;
  appState.engine.pauseVoyage = !!appState.engine.voyage;
  $("history-select").disabled = true;
  $("build-btn").disabled = true;
  $("mod-btn").disabled = true;
  $("mod-btn-label").textContent = "Applying…";
  $("mod-status").textContent = "Starting 16 agents…";
  renderModChips();
  setLiveStatus("Preparing 16 agents", "warning");

  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(appState.activeRun.id)}/mod`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mod_prompt: modPrompt, branch: embedded }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Live mod failed");
    streamRunEvents(data.run.id, true, activity);
  } catch (err) {
    appState.isModding = false;
    appState.engine.pauseVoyage = false;
    $("history-select").disabled = false;
    $("build-btn").disabled = false;
    $("mod-btn").disabled = false;
    $("mod-btn-label").textContent = "Apply";
    const feedback = err.message?.startsWith("No change applied")
      ? "No change applied. Try a timer, more gold, black sails or faster steering."
      : "Could not start the change. Try again.";
    activity.finish("3D change could not start", "error");
    notifyForge("error", feedback);
    $("mod-status").textContent = feedback;
    renderModChips();
    setLiveStatus("Live · " + appState.meta.model, "live");
  }
}

function streamRunEvents(runId, isMod, activity) {
  closeEventSource();
  const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  appState.eventSource = es;

  const { log, finish, feed } = activity;
  let fleet;
  function snapshot() {
    if (!fleet || appState.eventSource !== es || !feed?.snapshot) return;
    const simulated = fleet.mode === "demo" || appState.meta.demo_mode;
    const agents = fleet.agents.map((agent, i) => {
      const team = STUDIO_TEAMS[agent.dept_id];
      return {
        key: fleet.id + "-" + agent.agent_index,
        label: agent.role_title,
        group: team?.name || agent.dept_name,
        status: agent.status,
        detail: (simulated ? "Demo · " : "") + (team?.task || "Game design"),
        ms: agent.total_ms ?? undefined,
        inspect: () => {
          if (embedded) window.frameElement?.dispatchEvent(new Event("inspect-crew"));
          renderAgent(i, fleet.agents, fleet);
        },
      };
    });
    feed.snapshot({ agents, ...(!simulated && {
      vms:fleet.vms_spawned, released:fleet.vms_cleaned,
      costUsd:fleet.cost_usd > 0 ? fleet.cost_usd : undefined,
    }) });
  }
  function showTeam(id) {
    if (!Object.hasOwn(STUDIO_TEAMS, id)) return;
    const team = STUDIO_TEAMS[id];
    log(id,"Agents",`${team.name} complete`,team.task);
  }
  function reportWorkspace(payload) {
    log("base", "Sandbox", "Prepared the shared workspace",
      `Boot ${countOf(payload.boot_ms)} ms · Setup ${countOf(payload.seed_ms)} ms`);
  }
  function showProgress(done, total) {
    const n = countOf(done), all = countOf(total);
    if (!all) return;
    if (isMod) {
      $("mod-status").textContent = `${n}/${all} agents finished`;
    } else {
      $("overlay-bar").style.width = `${Math.min(100, n / all * 100)}%`;
      $("overlay-sub").textContent = `${n} of ${all} agents finished`;
      $("hud-verified-text").textContent = `${n} / ${all} AGENTS FINISHED`;
    }
  }
  es.addEventListener("run_snapshot", (ev) => {
    if (appState.eventSource !== es) return;
    const run = JSON.parse(ev.data).payload?.run;
    if (!run) return;
    clearTimeout(appState.retryTimer);
    appState.retryTimer = null;
    // Keep mod events on their own roster instead of changing the base run.
    fleet = { ...run, agents: run.agents.map(agent=>({...agent})) };
    snapshot();
    if (run.parent_sandbox_id) reportWorkspace(run);
    if (run.completed_count > 0) {
      log("resume","Studio",`${countOf(run.completed_count)} of ${countOf(run.swarm_size)} agents finished`,"Restored from the run snapshot");
      for (const team of run.departments || []) if (team.done_count === team.target_count) showTeam(team.dept_id);
      showProgress(run.completed_count,run.swarm_size);
      if (!isMod) {
        appState.activeRun = run;
        for (const agent of run.agents || []) appState.agentStates.set(agent.agent_index,agent.status);
        renderDepartments(run);
      }
    }
    setLiveStatus("Connected to the 3D studio","live");
  });
  es.addEventListener("parent_booted", (ev) => {
    const { payload } = JSON.parse(ev.data);
    reportWorkspace(payload);
    if (fleet) {
      fleet.vms_spawned = Math.max(1, fleet.vms_spawned || 0);
      snapshot();
    }
    if (!isMod) {
      $("overlay-title").textContent = "Preparing the crew";
      $("overlay-sub").textContent = "Base workspace ready";
    }
    setLiveStatus(`${countOf(payload.active_vms)} active VMs`, "warning");
  });
  es.addEventListener("wave_forked", (ev) => {
    const { payload } = JSON.parse(ev.data);
    const wave = countOf(payload.wave_index) + 1;
    if (fleet) {
      fleet.vms_spawned = payload.vms_spawned;
      const assigned = fleet.agents.filter(a => a.wave_index === payload.wave_index && !a.sandbox_id);
      for (const [i,id] of (payload.sandbox_ids || []).entries()) {
        if (assigned[i]) Object.assign(assigned[i], { sandbox_id:id, status:"running" });
      }
      snapshot();
    }
    log(`fork-${wave}-${countOf(payload.vms_spawned)}`,"Sandboxes",
      `Forked ${countOf(payload.count)} workspaces`,
      `Wave ${wave} · ${countOf(payload.duration_ms)} ms · ${countOf(payload.active_vms)} active VMs`);
    if (!isMod && appState.activeRun) {
      appState.activeRun.vms_spawned = payload.vms_spawned;
      appState.activeRun.peak_active_vms = payload.peak_active_vms;
      if (!appState.activeRun.completed_count) {
        $("overlay-title").textContent = "Building the scene";
        $("overlay-sub").textContent = `${countOf(payload.active_vms)} active workspaces`;
      }
    }
    setLiveStatus(`${countOf(payload.active_vms)} active VMs`, "warning");
  });
  es.addEventListener("wave_cleaned", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (fleet) {
      fleet.vms_cleaned = Math.min(fleet.vms_spawned, (fleet.vms_cleaned || 0) + countOf(payload.cleaned_count));
      snapshot();
    }
    log("recycle","Cleanup","Finished a sandbox wave",
      `Wave ${countOf(payload.wave_index)+1} · ${countOf(payload.cleaned_count)} workers · ${countOf(payload.cleaned_ms)} ms cleanup`);
  });

  es.addEventListener("agent_done", (ev) => {
    const { payload } = JSON.parse(ev.data);
    const member = fleet?.agents[payload.agent_index];
    if (member) {
      Object.assign(member, payload, {status:"done"});
      snapshot();
    }
    showProgress(payload.completed_count,payload.total_count);
    if (payload.infer_ms > 0) log("inference","Inference","Received agent responses",
      "Model output informs each team's game settings");
    if (payload.qa_result) {
      log("test","Playtest","Testing movement and stability",
        `${countOf(payload.qa_result.ticks_simulated)} ticks in the first reported simulation`);
    } else if (payload.exec_ms != null) {
      log("check","Validation","Checking scene settings","Blueprint checks run in individual workspaces");
    }
    if (!isMod && appState.activeRun) {
      appState.agentStates.set(payload.agent_index, "done");
      const agent = appState.activeRun.agents?.[payload.agent_index];
      if (agent) Object.assign(agent, payload, { status: "done" });
      appState.activeRun.completed_count = payload.completed_count;
      const dept = appState.activeRun.departments.find((d) => d.dept_id === payload.dept_id);
      if (dept) {
        dept.done_count = Math.min(dept.target_count, dept.done_count + 1);
        if (dept.status === "pending") dept.status = "running";
      }
      renderDepartments(appState.activeRun);
    }
  });

  es.addEventListener("dept_done", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (fleet) {
      fleet.spec = payload.spec;
      snapshot();
    }
    showTeam(payload.dept_id);
    if (isMod) return;
    if (appState.activeRun) {
      appState.activeRun.departments = payload.departments;
      appState.activeRun.spec = payload.spec;
      renderDepartments(appState.activeRun);
      updateTopKpis(appState.activeRun);
    }

    // REAL-TIME PROGRESSIVE 3D ASSEMBLY IN WEBGL!
    if (payload.dept_id === "world") {
      $("overlay-title").textContent = "Adding models and materials";
      appState.engine.loadSpec(payload.spec, "world");
    } else if (payload.dept_id === "assets") {
      $("overlay-title").textContent = "Assembling gameplay and sound";
      appState.engine.loadSpec(payload.spec, "assets");
    } else if (payload.dept_id === "audio") {
      $("build-overlay").hidden = true;
      appState.engine.loadSpec(payload.spec, "live");
      appState.audio.updateSpec(payload.spec.audio);
      setPlayable(true);
      $("hud-verified-text").textContent = "Playtesting…";
    } else if (payload.dept_id === "qa") {
      appState.engine.loadSpec(payload.spec, "verified");
    }
  });

  let applied = false;
  function showPatch(payload) {
    if (applied || !payload.spec || !payload.mod_entry) return;
    applied = true;
    if (appState.activeRun) {
      appState.activeRun.spec = payload.spec;
    }
    appState.engine.applyLiveMod(payload.spec);
    log("edit", "Browser", "Applied changes to the 3D scene", "Kept the current game loaded", "success");
    appState.audio.updateSpec(payload.spec.audio);
    appState.audio.playModMorph();
    if (!embedded && matchMedia("(max-width:700px)").matches) {
      $("mod-input").blur();
      document.querySelector(".gf-viewport-card").scrollIntoView({block: "start"});
    }
    $("mod-status").textContent = payload.mod_entry.summary;
    if ($("mod-input").value.trim() === payload.mod_entry.prompt) $("mod-input").value = "";
    updateTopKpis(appState.activeRun);
  }

  es.addEventListener("mod_applied", (ev) => showPatch(JSON.parse(ev.data).payload));
  es.addEventListener("run_done", async (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (appState.eventSource !== es || !payload.run) return;
    const run = payload.run;
    fleet = run;
    snapshot();
    const tested = countOf(run.qa_total_count);
    const passed = countOf(run.qa_passed_count);
    const released = countOf(run.vms_cleaned), created = countOf(run.vms_spawned);
    if (run.completion_tokens > 0 && run.mode !== "demo") log("tokens","Inference","Model usage recorded",
      `${countOf(run.prompt_tokens).toLocaleString()} input · ${countOf(run.completion_tokens).toLocaleString()} output tokens`);
    if (tested) log("tests","Playtest",`${passed}/${tested} crash-free simulations`,
      "Based on reported test results",passed === tested ? "success" : "warning");
    if (created) log("cleanup","Cleanup",`${released}/${created} workspaces released`,
      released === created ? "Run cleanup complete" : "Some releases were not confirmed",
      released === created ? "success" : "warning");
    const issue = passed < tested || released < created;
    const done = () => finish(issue ? "3D run needs review" : isMod ? "3D changes applied" : "3D game ready",
      issue ? "warning" : "success");
    closeEventSource();

    if (isMod) {
      // A late or reconnected event stream can deliver only the completed snapshot.
      // The composer follows the new revision. Standalone Studio patches in place.
      const spec = payload.run?.spec;
      showPatch({spec, mod_entry: spec?.mod_history?.find(m => m.mod_run_id === runId)});
      if (embedded) appState.activeRun = run;
      appState.isModding = false;
      appState.engine.pauseVoyage = false;
      $("history-select").disabled = false;
      $("build-btn").disabled = false;
      $("mod-btn-label").textContent = "Apply";
      if (appState.activeRun) {
        appState.activeRun.genre = appState.activeRun.spec.genre;
        appState.activeRun.display_title = appState.activeRun.spec.title;
        updateTopKpis(appState.activeRun);
      }
      done();
      if (embedded && appState.activeRun?.spec?.voyage) $("game-canvas").focus({preventScroll:true});
      notifyForge("edited", appState.activeRun?.spec?.mod_history?.at(-1)?.changes?.join(" · "));
      void refreshRunsList().catch(() => {});
      setLiveStatus(`Live · ${appState.meta?.model || "b3os/default"} · 0 active VMs`, "live");
      return;
    }

    setBuilding(false);
    $("build-overlay").hidden = true;

    const finalRun = payload.run;
    if (!embedded) sessionStorage.setItem("gf_last", finalRun.id);
    appState.activeRun = finalRun;
    appState.agentStates.clear();
    for (const a of finalRun.agents || []) {
      appState.agentStates.set(a.agent_index, "done");
    }
    renderDepartments(finalRun);
    updateTopKpis(finalRun);
    appState.engine.loadSpec(finalRun.spec, "verified");
    appState.audio.updateSpec(finalRun.spec.audio);
    setLiveStatus(`Live · ${finalRun.model} · ${payload.active_vms ?? 0} active VMs`, "live");

    done();
    if (embedded && finalRun.spec?.voyage) $("game-canvas").focus({preventScroll:true});
    notifyForge("built", finalRun.spec?.mission_objective || "");
    await refreshRunsList().catch(() => {});
  });

  function fail(disconnected = false) {
    if (appState.eventSource !== es) return;
    closeEventSource();
    setBuilding(false);
    appState.isModding = false;
    appState.engine.pauseVoyage = false;
    $("history-select").disabled = false;
    $("build-btn").disabled = false;
    $("mod-btn").disabled = !appState.activeRun;
    $("mod-btn-label").textContent = "Apply";
    $("build-overlay").hidden = true;
    const feedback = isMod ? $("mod-status") : $("build-feedback");
    feedback.textContent = disconnected ? "Connection lost. Check saved builds for the result." : "The 3D run stopped. Try again.";
    finish(disconnected ? "3D updates disconnected" : "3D run stopped", "error");
    notifyForge("error", feedback.textContent);
    feedback.hidden = false;
    setLiveStatus("Run failed", "error");
    renderModChips();
  }
  es.addEventListener("run_error", () => fail());
  es.onerror = () => {
    if (appState.eventSource !== es) return;
    log("retry","Connection","Reconnecting","The build may still be running","warning");
    setLiveStatus("Reconnecting…", "warning");
    if (es.readyState === EventSource.CLOSED) return fail(true);
    appState.retryTimer ??= setTimeout(() => fail(true), 15000);
  };
}

async function refreshRunsList() {
  if (embedded) return;
  const res = await fetch("/api/runs?limit=25");
  if (!res.ok) return;
  const data = await res.json();
  appState.runs = data.runs || [];
  renderHistorySelect();
}

async function boot() {
  initTheme();

  const hudText = (id, value) => {
    const el = $(id);
    if (el.textContent !== value) el.textContent = value;
  };
  appState.engine = new GameForge3DEngine($("game-canvas"), {
    onHudUpdate: (st) => {
      hudText("hud-score", st.score.toLocaleString());
      const timed = st.remaining != null;
      hudText("hud-combo", st.treasure == null ? `×${st.combo}` : `${st.treasure}/${st.treasureGoal}`);
      hudText("wave-label", timed ? "Time" : "Wave");
      hudText("hud-wave", timed ? `${Math.ceil(st.remaining)}s` : String(st.wave));
      $("hud-wave").dataset.urgent = String(timed && st.remaining <= 10);
      $("voyage-result").hidden = !st.outcome || $("game-score").hidden;
      if (st.treasure != null) {
        const auto = appState.engine.autopilot;
        const wind = st.boostTimer > 0 ? "Full sail" : st.actionCooldown > 0 ? `Wind in ${Math.ceil(st.actionCooldown)}s` : "Wind ready";
        const item = appState.engine.spec.assets.collectible.shape === "coin" ? "Coin" : "Chest";
        const direction = st.direction ? (st.direction < 0 ? "← " + item : item + " →") : item + " ↑";
        const noun = item.toLowerCase();
        hudText("control-status", st.outcome || (auto ? (timed ? "Preview" : "Autopilot") : "Playing"));
        hudText("autopilot-label", st.outcome ? "Retry" : auto ? "Play" : timed ? "Preview" : "Autopilot");
        hudText("wind-status", st.outcome ? `${st.treasure} ${noun}${st.treasure === 1 ? "" : "s"}` : `${direction} · ${wind}`);
        if (st.outcome) hudText("voyage-summary", `${st.outcome} · ${st.treasure}/${st.treasureGoal} ${noun}${st.treasureGoal === 1 ? "" : "s"}`);
      }
      const pct = Math.max(0, Math.min(100, Math.round((st.shield / Math.max(1, st.shieldMax)) * 100)));
      $("hud-shield-fill").style.width = `${pct}%`;

      const bossBar = $("hud-boss-bar");
      bossBar.hidden = !st.bossActive;
      if (st.bossActive) {
        hudText("hud-boss-name", st.bossName || "BOSS");
        const bpct = Math.max(0, Math.min(100, Math.round((st.bossHp / Math.max(1, st.bossHpMax)) * 100)));
        $("hud-boss-fill").style.width = `${bpct}%`;
      }
    },
    onAutopilotChange: (enabled) => {
      $("autopilot-label").textContent = enabled ? "Play" : "Autopilot";
      $("control-status").textContent = enabled ? "Autopilot" : "Playing";
    },
    onSfx: (kind) => {
      if (kind === "laser") appState.audio.playLaser();
      else if (kind === "pickup") appState.audio.playPickup();
      else if (kind === "boost") appState.audio.playBoost();
      else if (kind === "explosion") appState.audio.playExplosion();
    },
  });

  // Touch controls use the same input state as the keyboard. Capturing the pointer
  // ensures that lifting a finger outside a button stops the movement.
  for (const button of document.querySelectorAll(".gf-touch-pad [data-key]")) {
    const key = button.dataset.key;
    button.addEventListener("pointerdown", (event) => {
      button.setPointerCapture(event.pointerId);
      appState.engine.setAutopilot(false);
      appState.engine.keys.add(key);
    });
    button.addEventListener("lostpointercapture", () => appState.engine.keys.delete(key));
  }
  $("special-btn").addEventListener("click", () => {
    appState.engine.setAutopilot(false);
    appState.engine.triggerSpecialAction();
  });

  // The same inspector handles the live roster, saved builds and each mod swarm.
  $("dept-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-agent-index]");
    if (button) renderAgent(Number(button.dataset.agentIndex));
  });
  $("agent-select").addEventListener("change", (event) => renderAgent(Number(event.target.value), displayedAgents, displayedRun));
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-mod-id]");
    if (!button) return;
    try {
      const response = await fetch(`/api/runs/${encodeURIComponent(button.dataset.modId)}`);
      if (!response.ok) throw new Error("Mod run unavailable");
      const mod = (await response.json()).run;
      renderAgent(0, mod.agents, mod);
    } catch {
      button.textContent = "Run unavailable";
    }
  });

  // Wire controls
  $("mode-40").addEventListener("click", () => setSwarmSize(40));
  $("mode-60").addEventListener("click", () => setSwarmSize(60));

  $("prompt-input").addEventListener("input", () => {
    $("build-feedback").hidden = true;
    if (appState.activePresetId) {
      appState.activePresetId = null;
      renderPresets();
    }
  });

  $("build-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const prompt = $("prompt-input").value.trim();
    if (!prompt) return;
    const preset = (appState.meta?.presets || []).find((p) => p.prompt === prompt);
    void startBuild(prompt, preset?.id ?? null);
  });

  $("mod-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const modPrompt = $("mod-input").value.trim();
    if (!modPrompt) return;
    void startLiveMod(modPrompt);
  });

  $("history-select").addEventListener("change", (e) => {
    const id = e.target.value;
    if (id) void selectRun(id);
    else showExample(appState.meta.presets.find(p => p.id === "pirate-voyage"));
  });

  $("autopilot-btn").addEventListener("click", () => {
    if (appState.engine.state.outcome) appState.engine.restartGame();
    else appState.engine.setAutopilot(!appState.engine.autopilot);
    if (!appState.engine.autopilot) {
      $("game-canvas").focus({ preventScroll: true });
      document.querySelector(".gf-viewport-card").scrollIntoView({ block: "nearest" });
    }
  });

  $("sound-btn").addEventListener("click", () => {
    const on = appState.audio.setEnabled(!appState.audio.enabled);
    $("sound-btn").classList.toggle("active", on);
    $("sound-label").textContent = on ? "Sound on" : "Sound off";
    $("sound-btn").setAttribute("aria-pressed", String(on));
    $("sound-waves").hidden = !on;
    $("sound-mute-x").hidden = on;
  });

  $("camera-btn").addEventListener("click", () => {
    const mode = appState.engine.toggleCameraMode();
    $("camera-label").textContent = mode === "chase" ? "Chase" : "Tactical";
  });

  const restart = () => {
    appState.engine.restartGame();
    $("game-canvas").focus({preventScroll: true});
  };
  $("restart-btn").addEventListener("click", restart);
  $("voyage-again").addEventListener("click", restart);

  $("export-glb-btn").addEventListener("click", async () => {
    const title = appState.activeRun?.spec?.title || "game-forge-3d";
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    $("export-glb-btn").textContent = "Exporting…";
    try {
      await appState.engine.exportGLB(`${slug || "game-forge"}.glb`);
    } finally {
      $("export-glb-btn").textContent = "Export .GLB";
    }
  });

  // Load metadata & persisted builds
  // The embedded player has its own device-local history, and never needs
  // the shared list. A list failure must not block a new standalone player.
  const [metaRes, runsData] = await Promise.all([
    fetch("/api/meta"),
    embedded ? {} : fetch("/api/runs?limit=25").then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]);
  appState.meta = await metaRes.json();
  document.body.classList.toggle("offline", Boolean(appState.meta.demo_mode));
  appState.runs = runsData.runs || [];

  setLiveStatus(`Live · ${appState.meta.model} · ${runsData.active_vms ?? 0} active VMs`, "live");

  renderPresets();
  renderModChips();
  renderHistorySelect();

  // A new visitor should never land in somebody else's game.
  const last = embedded ? null : sessionStorage.getItem("gf_last");
  const previous = appState.runs.find(r => r.id === last && r.kind !== "mod16" && r.status === "completed");
  if (previous) await selectRun(previous.id);
  if (!appState.activeRun) showExample(appState.meta.presets.find(p => p.id === "pirate-voyage") || appState.meta.presets[0]);
  if (embedded) {
    const proof = $("proof-drawer");
    proof.setAttribute("popover","auto");
    proof.addEventListener("toggle", () => {
      if (!proof.open) proof.hidePopover();
    });
    window.frameElement.studio = {
      remix({brief,change}) { return startBuild(brief, null, change); },
      proof() { proof.open = true; proof.showPopover(); },
      build: startBuild, edit: startLiveMod,
      async load(id) {
        if (!id) return showExample(appState.meta.presets.find(p => p.id === "pirate-voyage"));
        await selectRun(id);
        if (appState.activeRun?.id !== id) throw new Error("This build is no longer available.");
      },
      inspect(index) {
        const run = appState.activeRun;
        if (run) renderAgent(index, run.agents, run);
      },
      suggestions() {
        const spec = appState.activeRun?.spec || appState.meta.examples["pirate-voyage"];
        if (!spec.voyage) return ["Make it faster","Turn the sky orange"];
        return [
          spec.assets.hero.accent_color === "#ce272f" ? "Purple sails" : "Red sails at sunset",
          spec.voyage.treasure_spacing > 7 ? "Double treasure" : "More islands",
          spec.world.weather === "neon_rain" ? "Clear skies" : "Night storm",
          spec.voyage.time_limit_s ? "Remove the timer" : "Time limit of 60 seconds"
        ];
      },
      report() {
        const r = appState.activeRun;
        if (!r) return null;
        return {
          mode: r.mode, tested: r.qa_total_count, passed: r.qa_passed_count,
          released: r.vms_cleaned, spawned: r.vms_spawned,
          teams: Object.entries(STUDIO_TEAMS).map(([id, team]) => ({
            ...team, agents:r.agents.map((a,index) => ({...a,index})).filter(a => a.dept_id === id)
              .map(({index,role_title}) => ({index, label:role_title}))
          })).filter(t => t.agents.length),
        };
      },
      save() { $("save-game").click(); },
      preview() {
        const { renderer, scene, camera } = appState.engine;
        if (!renderer.domElement.width || !renderer.domElement.height) return;
        renderer.render(scene, camera);
        const thumb = document.createElement("canvas");
        thumb.width=384;
        thumb.height=Math.round(384 * renderer.domElement.height / renderer.domElement.width);
        thumb.getContext("2d").drawImage(renderer.domElement, 0, 0, thumb.width, thumb.height);
        return thumb.toDataURL("image/jpeg", .80);
      }
    };
    notifyForge("ready");
  }
}

void boot().catch(() => {
  notifyForge("error", "The 3D studio needs WebGL 2. Try Canvas instead.");
  $("build-feedback").textContent = "Studio unavailable. Check WebGL 2 support and reload the page.";
  $("build-feedback").hidden = false;
  $("build-btn").disabled = true;
  setLiveStatus("Offline", "error");
});
