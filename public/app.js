import { GameAudioSynth } from "/audio.js";
import { GameForge3DEngine } from "/engine3d.js";

const $ = (id) => document.getElementById(id);

const DEPT_COLORS = {
  world: "#2563eb",
  assets: "#7c3aed",
  physics: "#0891b2",
  audio: "#d97706",
  qa: "#10b981",
};

const appState = {
  meta: null,
  runs: [],
  activeRun: null,
  activePresetId: "neon-tokyo-drift",
  swarmSize: 40,
  isBuilding: false,
  isModding: false,
  eventSource: null,
  raceInterval: null,
  raceStartPerf: 0,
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
  const saved = localStorage.getItem("gf_theme");
  const dark = saved === "dark";
  applyTheme(dark);
  $("theme-toggle").addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    applyTheme(!isDark);
  });
}

function applyTheme(dark) {
  if (dark) {
    document.documentElement.setAttribute("data-theme", "dark");
    localStorage.setItem("gf_theme", "dark");
  } else {
    document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("gf_theme", "light");
  }
  $("theme-icon-moon").hidden = dark;
  $("theme-icon-sun").hidden = !dark;
}

function setSwarmSize(size) {
  appState.swarmSize = size === 60 ? 60 : 40;
  $("mode-40").classList.toggle("active", appState.swarmSize === 40);
  $("mode-40").setAttribute("aria-selected", String(appState.swarmSize === 40));
  $("mode-60").classList.toggle("active", appState.swarmSize === 60);
  $("mode-60").setAttribute("aria-selected", String(appState.swarmSize === 60));

  const vmTotal = appState.swarmSize + 1;
  $("topbar-sub").textContent = `${appState.swarmSize} AI Agents · ${vmTotal} Firecracker VMs`;
  $("build-btn-label").textContent = `Build 3D Game (${appState.swarmSize} Agents)`;
  if (!appState.activeRun) {
    $("depts-sub").textContent = `${appState.swarmSize} isolated Firecracker agents streaming over SSE`;
    $("depts-progress-pill").textContent = `0 / ${appState.swarmSize}`;
  }
}

function renderPresets() {
  const list = $("preset-list");
  const presets = appState.meta?.presets || [];
  list.innerHTML = presets
    .map(
      (p) => `
      <button type="button" class="gf-preset-btn ${p.id === appState.activePresetId ? "active" : ""}" data-preset-id="${escapeHtml(p.id)}">
        <span class="gf-preset-dot" style="background:${escapeHtml(p.accent_hex)}"></span>
        <span>${escapeHtml(p.label)}</span>
      </button>`,
    )
    .join("");

  list.querySelectorAll(".gf-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-preset-id");
      const preset = presets.find((p) => p.id === id);
      if (!preset) return;
      appState.activePresetId = id;
      $("prompt-input").value = preset.prompt;
      renderPresets();
      void startBuild(preset.prompt, preset.id);
    });
  });
}

function renderModChips() {
  const wrap = $("mod-chips");
  const chips = appState.meta?.mod_chips || [];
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
  const sel = $("history-select");
  const buildRuns = appState.runs.filter((r) => r.kind !== "mod16");
  if (buildRuns.length === 0) {
    sel.innerHTML = `<option value="">No saved builds yet</option>`;
    return;
  }
  sel.innerHTML = buildRuns
    .map((r) => {
      const sec = r.total_ms ? ` · ${(r.total_ms / 1000).toFixed(1)}s` : "";
      const selected = appState.activeRun && appState.activeRun.id === r.id ? "selected" : "";
      return `<option value="${escapeHtml(r.id)}" ${selected}>${escapeHtml(r.display_title)} (${r.swarm_size}a${sec})</option>`;
    })
    .join("");
}

function renderDepartments(run) {
  const container = $("dept-list");
  if (!run) {
    const depts = appState.meta?.departments || [];
    const counts = appState.swarmSize === 60 ? [12, 16, 12, 8, 12] : [8, 10, 8, 6, 8];
    container.innerHTML = depts
      .map(
        (d, idx) => `
        <div class="gf-dept-row" data-status="pending">
          <div class="gf-dept-top">
            <span class="gf-dept-name-wrap">
              <span class="gf-dept-dot" style="background:${DEPT_COLORS[d.id] || "#2563eb"}"></span>
              <span class="gf-dept-name">${escapeHtml(d.name)}</span>
            </span>
            <span class="gf-dept-metrics tabular-nums">0/${counts[idx]}</span>
          </div>
          <div class="gf-agent-dots">
            ${Array.from({ length: counts[idx] }, () => `<span class="gf-agent-dot" data-state="queued"></span>`).join("")}
          </div>
          <div class="gf-dept-summary">${escapeHtml(d.description)}</div>
        </div>`,
      )
      .join("");
    return;
  }

  const depts = run.departments || [];
  const totalAgents = run.swarm_size || 40;
  const doneAgents = run.completed_count || 0;
  $("depts-progress-pill").textContent = `${doneAgents} / ${totalAgents}`;
  $("depts-progress-pill").setAttribute("data-tone", doneAgents >= totalAgents ? "success" : "brand");
  $("depts-sub").textContent = `${totalAgents} agents across ${run.vms_spawned || totalAgents + 1} isolated Firecracker VMs`;

  let cursor = 0;
  container.innerHTML = depts
    .map((d) => {
      const startIdx = cursor;
      cursor += d.target_count;
      const dotsHtml = Array.from({ length: d.target_count }, (_, offset) => {
        const idx = startIdx + offset;
        const st =
          d.status === "done"
            ? "done"
            : appState.agentStates.get(idx) || (offset < d.done_count ? "done" : "queued");
        return `<span class="gf-agent-dot" data-state="${st}"></span>`;
      }).join("");

      const elapsedHtml = d.elapsed_ms
        ? `<span class="gf-dept-elapsed">${fmtSec(d.elapsed_ms)}</span>`
        : "";
      const summaryText =
        d.summary ||
        (d.status === "running"
          ? `Executing inside isolated Firecracker microVMs…`
          : `Queued for pipelined COW fork wave`);

      return `
        <div class="gf-dept-row" data-status="${escapeHtml(d.status)}">
          <div class="gf-dept-top">
            <span class="gf-dept-name-wrap">
              <span class="gf-dept-dot" style="background:${DEPT_COLORS[d.dept_id] || "#2563eb"}"></span>
              <span class="gf-dept-name">${escapeHtml(d.name)}</span>
            </span>
            <span class="gf-dept-metrics tabular-nums">
              ${elapsedHtml}
              <span>${d.done_count}/${d.target_count}</span>
            </span>
          </div>
          <div class="gf-agent-dots">${dotsHtml}</div>
          <div class="gf-dept-summary" title="${escapeHtml(summaryText)}">${escapeHtml(summaryText)}</div>
        </div>`;
    })
    .join("");
}

function updateRaceCard(run, liveElapsedMs = null) {
  const swarmSize = run?.swarm_size || appState.swarmSize;
  const legacySec = run?.legacy_est_s || (swarmSize === 60 ? 380 : 260);
  const legacyCost = run?.legacy_est_cost_usd || (swarmSize === 60 ? 2.15 : 1.45);
  const b3Cost = run?.cost_usd > 0 ? run.cost_usd : swarmSize === 60 ? 0.011 : 0.008;

  const isDone = run?.status === "completed";
  const elapsedMs = isDone ? run.total_ms || 5000 : liveElapsedMs ?? 0;
  const b3Sec = Math.max(0.1, elapsedMs / 1000);

  const b3Pct = isDone
    ? 100
    : Math.min(96, Math.round(((run?.completed_count || 0) / Math.max(1, swarmSize)) * 100));
  const legacyPct = isDone
    ? Math.max(2, Math.min(8, Math.round((b3Sec / legacySec) * 100)))
    : Math.max(1, Math.min(6, Math.round((b3Sec / legacySec) * 100)));
  const legacyContainers = Math.max(1, Math.min(swarmSize - 1, Math.floor(b3Sec * 0.55) + 1));

  $("race-b3-time").textContent = elapsedMs > 0 ? `${b3Sec.toFixed(1)}s` : "0.0s";
  $("race-b3-bar").style.width = `${b3Pct}%`;
  $("race-b3-cost").textContent = fmtCost(b3Cost);
  $("race-b3-state").textContent = isDone
    ? `PLAYABLE 60 FPS · ${run.vms_spawned} VMs · ${run.qa_passed_count}/${run.qa_total_count} QA passed · 1 platform`
    : elapsedMs > 0
      ? `Building ${run?.completed_count || 0}/${swarmSize} agents across Firecracker COW waves…`
      : `Ready · ${swarmSize + 1} COW Firecracker VMs · 1 platform`;

  $("race-legacy-time").textContent = `~${fmtMinSec(legacySec)} est`;
  $("race-legacy-bar").style.width = `${legacyPct}%`;
  $("race-legacy-cost").textContent = `$${legacyCost.toFixed(2)}`;
  $("race-legacy-state").textContent =
    elapsedMs > 0
      ? `Provisioning container ${legacyContainers} of ${swarmSize}… Cross-cloud asset transfer · 4 vendors`
      : `Cold container spins + cross-WAN GPU hops · 4 vendors`;

  const speedMult = isDone ? Math.max(12, Math.round(legacySec / Math.max(0.5, b3Sec))) : 50;
  const costMult = isDone ? Math.max(40, Math.round(legacyCost / Math.max(0.001, b3Cost))) : 180;
  $("race-multiplier-pill").textContent = `${speedMult}× faster · ${costMult}× cheaper`;
}

function updateTopKpis(run) {
  if (!run) return;
  $("kpi-time").textContent = run.total_ms ? fmtSec(run.total_ms) : "…";
  $("kpi-vms").textContent = run.vms_spawned
    ? `${run.vms_cleaned}/${run.vms_spawned}`
    : `${run.swarm_size + 1}`;
  $("kpi-cost").textContent = run.cost_usd > 0 ? fmtCost(run.cost_usd) : "~$0.008";
  $("kpi-qa").textContent = `${run.qa_passed_count}/${run.qa_total_count}`;

  const spec = run.spec;
  if (spec) {
    $("hud-title").textContent = spec.title || run.display_title;
    $("hud-genre").textContent = spec.genre_label || run.genre;
    $("hud-controls-hint").textContent =
      spec.controls_hint || "WASD / Arrows pilot · Space special action";
  }

  const ready = run.status === "completed";
  $("export-glb-btn").disabled = !ready;
  $("export-blender-link").setAttribute("aria-disabled", String(!ready));
  $("export-blender-link").href = ready ? `/api/runs/${encodeURIComponent(run.id)}/export/blender.py` : "#";
  $("proof-spec-link").href = `/api/runs/${encodeURIComponent(run.id)}/spec.json`;
  $("mod-btn").disabled = !ready || appState.isBuilding || appState.isModding;

  if (ready) {
    const qaTicks = run.spec?.qa?.total_ticks || run.qa_total_count * 500;
    $("hud-verified-text").textContent =
      `${run.swarm_size}/${run.swarm_size} AGENTS DONE · ${run.qa_passed_count}/${run.qa_total_count} QA BOTS VERIFIED (${qaTicks.toLocaleString()} TICKS) · PLAYABLE`;
    $("build-overlay").hidden = true;
  }

  renderModChips();
  renderInfrastructureProof(run);
}

function renderInfrastructureProof(run) {
  if (!run) return;
  $("proof-vm-pill").textContent = `${run.vms_cleaned} / ${run.vms_spawned} VMs cleaned (peak ${run.peak_active_vms || 0})`;
  $("proof-vm-pill").setAttribute(
    "data-tone",
    run.vms_spawned > 0 && run.vms_cleaned === run.vms_spawned ? "success" : "brand",
  );
  $("proof-summary-meta").textContent =
    `${run.mode.toUpperCase()} · ${run.execution_mode} · ${run.prompt_tokens.toLocaleString()} in / ${run.completion_tokens.toLocaleString()} out tokens · ${fmtCost(run.cost_usd)}`;

  const wavesEl = $("proof-waves");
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
  if (mods.length === 0) {
    modsEl.innerHTML = "No live hot-patch mods applied yet. Try a 16-agent Live Mod chip above!";
  } else {
    modsEl.innerHTML = mods
      .slice()
      .reverse()
      .map(
        (m) => `
        <div class="gf-mod-log-item">
          <div><strong>${escapeHtml(m.prompt)}</strong> · <span class="mono">${fmtSec(m.duration_ms)} · ${m.vms_used} VMs</span></div>
          <div>${escapeHtml(m.summary)}</div>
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

function stopRaceTimer() {
  if (appState.raceInterval) {
    clearInterval(appState.raceInterval);
    appState.raceInterval = null;
  }
}

function startRaceTimer() {
  stopRaceTimer();
  appState.raceStartPerf = performance.now();
  appState.raceInterval = setInterval(() => {
    if (!appState.activeRun) return;
    const elapsed = performance.now() - appState.raceStartPerf;
    updateRaceCard(appState.activeRun, elapsed);
  }, 100);
}

function closeEventSource() {
  if (appState.eventSource) {
    appState.eventSource.close();
    appState.eventSource = null;
  }
}

function setLiveStatus(text, tone = "live") {
  $("live-status").setAttribute("data-tone", tone);
  $("live-status-text").textContent = text;
}

async function selectRun(runId) {
  closeEventSource();
  stopRaceTimer();
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
  if (!res.ok) return;
  const { run } = await res.json();
  appState.activeRun = run;
  appState.agentStates.clear();
  for (const agt of run.agents || []) {
    appState.agentStates.set(agt.agent_index, agt.status === "done" ? "done" : "queued");
  }
  if (run.preset_id) {
    appState.activePresetId = run.preset_id;
    renderPresets();
  }
  $("prompt-input").value = run.prompt || "";
  renderDepartments(run);
  updateTopKpis(run);
  updateRaceCard(run);
  renderHistorySelect();
  appState.engine.loadSpec(run.spec, run.status === "completed" ? "verified" : run.spec.assembly_stage);
  appState.audio.updateSpec(run.spec.audio);

  const latestMod = run.spec?.mod_history?.[run.spec.mod_history.length - 1];
  $("mod-status").textContent = latestMod
    ? `Active patch: ${latestMod.summary} (${fmtSec(latestMod.duration_ms)} · ${latestMod.vms_used} VMs)`
    : "Mutates the running 3D world in place — zero reload";
}

async function startBuild(prompt, presetId = null) {
  if (appState.isBuilding) return;
  closeEventSource();
  appState.isBuilding = true;
  appState.agentStates.clear();
  $("build-btn").disabled = true;
  $("mod-btn").disabled = true;
  $("build-overlay").hidden = false;
  $("overlay-title").textContent = `Booting ${appState.swarmSize + 1} Isolated Firecracker MicroVMs…`;
  $("overlay-sub").textContent = `1 warm parent + ${appState.swarmSize / 10}×10 pipelined COW fork waves · b3os/default`;
  $("overlay-bar").style.width = "10%";
  $("hud-verified-text").textContent = `BUILDING · 0/${appState.swarmSize} AGENTS STREAMING…`;
  setLiveStatus(`Building · ${appState.swarmSize} agents · Firecracker COW`, "warning");

  appState.engine.enterBlueprintMode();

  try {
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt,
        preset_id: presetId,
        swarm_size: appState.swarmSize,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to start build");

    appState.activeRun = data.run;
    renderDepartments(data.run);
    updateTopKpis(data.run);
    startRaceTimer();
    streamRunEvents(data.run.id, false);
  } catch (err) {
    appState.isBuilding = false;
    $("build-btn").disabled = false;
    $("build-overlay").hidden = true;
    setLiveStatus(`Error: ${err.message}`, "error");
  }
}

async function startLiveMod(modPrompt) {
  if (!appState.activeRun || appState.isBuilding || appState.isModding) return;
  appState.isModding = true;
  $("mod-btn").disabled = true;
  $("mod-btn-label").textContent = "Patching (16 VMs)…";
  $("mod-status").textContent = `Forking 17 Firecracker VMs for "${modPrompt}"…`;
  renderModChips();
  setLiveStatus("Live Mod · 16 agents · 17 Firecracker VMs", "warning");

  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(appState.activeRun.id)}/mod`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mod_prompt: modPrompt }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Live mod failed");
    streamRunEvents(data.run.id, true);
  } catch (err) {
    appState.isModding = false;
    $("mod-btn").disabled = false;
    $("mod-btn-label").textContent = "Hot-Patch Live";
    $("mod-status").textContent = `Mod error: ${err.message}`;
    renderModChips();
    setLiveStatus(`Live · b3os/default · 0 active VMs`, "live");
  }
}

function streamRunEvents(runId, isMod) {
  closeEventSource();
  const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  appState.eventSource = es;

  es.addEventListener("parent_booted", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (!isMod) {
      $("overlay-title").textContent = `Parent Firecracker VM Warm (${Math.round(payload.boot_ms)}ms) · Forking Waves…`;
      $("overlay-bar").style.width = "22%";
    }
    setLiveStatus(`Active · ${payload.active_vms} Firecracker VMs`, "warning");
  });

  es.addEventListener("wave_forked", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (!isMod && appState.activeRun) {
      appState.activeRun.vms_spawned = payload.vms_spawned;
      appState.activeRun.peak_active_vms = payload.peak_active_vms;
      const pct = Math.min(70, 26 + (payload.wave_index + 1) * 11);
      $("overlay-bar").style.width = `${pct}%`;
      $("overlay-sub").textContent =
        `Wave ${payload.wave_index + 1} COW-forked ×${payload.count} VMs in ${Math.round(payload.duration_ms)}ms · ${payload.active_vms} live VMs`;
    }
    setLiveStatus(`Forked · ${payload.active_vms} live Firecracker VMs`, "warning");
  });

  es.addEventListener("agent_done", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (!isMod && appState.activeRun) {
      appState.agentStates.set(payload.agent_index, "done");
      appState.activeRun.completed_count = payload.completed_count;
      const dept = appState.activeRun.departments.find((d) => d.dept_id === payload.dept_id);
      if (dept) {
        dept.done_count = Math.min(dept.target_count, dept.done_count + 1);
        if (dept.status === "pending") dept.status = "running";
      }
      renderDepartments(appState.activeRun);
      $("hud-verified-text").textContent =
        `BUILDING · ${payload.completed_count}/${payload.total_count} AGENTS VERIFIED…`;
    } else if (isMod) {
      $("mod-status").textContent = `Patching live world: ${payload.completed_count}/${payload.total_count} agents verified…`;
    }
  });

  es.addEventListener("dept_done", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (isMod) return;
    if (appState.activeRun) {
      appState.activeRun.departments = payload.departments;
      appState.activeRun.spec = payload.spec;
      renderDepartments(appState.activeRun);
      updateTopKpis(appState.activeRun);
    }

    // REAL-TIME PROGRESSIVE 3D ASSEMBLY IN WEBGL!
    if (payload.dept_id === "world") {
      $("overlay-title").textContent = "World & Terrain Rising into 3D Scene…";
      $("overlay-bar").style.width = "48%";
      appState.engine.loadSpec(payload.spec, "world");
    } else if (payload.dept_id === "assets") {
      $("overlay-title").textContent = "3D Hero Craft, Enemies & Boss Materializing…";
      $("overlay-bar").style.width = "72%";
      appState.engine.loadSpec(payload.spec, "assets");
    } else if (payload.dept_id === "audio") {
      $("build-overlay").hidden = true;
      appState.engine.loadSpec(payload.spec, "live");
      appState.audio.updateSpec(payload.spec.audio);
      $("hud-verified-text").textContent = "PLAYABLE AT 60 FPS · 8 QA BOTS SIMULATING 4,000 TICKS…";
    } else if (payload.dept_id === "qa") {
      appState.engine.loadSpec(payload.spec, "verified");
    }
  });

  es.addEventListener("mod_applied", (ev) => {
    const { payload } = JSON.parse(ev.data);
    if (appState.activeRun) {
      appState.activeRun.spec = payload.spec;
    }
    appState.engine.applyLiveMod(payload.spec);
    appState.audio.updateSpec(payload.spec.audio);
    appState.audio.playModMorph();
    $("mod-status").textContent =
      `Live patched in ${fmtSec(payload.mod_entry.duration_ms)} (${payload.mod_entry.vms_used} VMs): ${payload.mod_entry.summary}`;
  });

  es.addEventListener("run_done", async (ev) => {
    const { payload } = JSON.parse(ev.data);
    closeEventSource();

    if (isMod) {
      appState.isModding = false;
      $("mod-btn").disabled = false;
      $("mod-btn-label").textContent = "Hot-Patch Live";
      if (appState.activeRun) {
        // Refresh parent run to show updated mod_history cleanly
        const refreshed = await fetch(`/api/runs/${encodeURIComponent(appState.activeRun.id)}`);
        if (refreshed.ok) {
          const j = await refreshed.json();
          appState.activeRun = j.run;
          updateTopKpis(j.run);
        }
      }
      renderModChips();
      setLiveStatus(`Live · ${appState.meta?.model || "b3os/default"} · 0 active VMs`, "live");
      return;
    }

    stopRaceTimer();
    appState.isBuilding = false;
    $("build-btn").disabled = false;
    $("build-overlay").hidden = true;

    const finalRun = payload.run;
    appState.activeRun = finalRun;
    appState.agentStates.clear();
    for (const a of finalRun.agents || []) {
      appState.agentStates.set(a.agent_index, "done");
    }
    renderDepartments(finalRun);
    updateTopKpis(finalRun);
    updateRaceCard(finalRun);
    appState.engine.loadSpec(finalRun.spec, "verified");
    appState.audio.updateSpec(finalRun.spec.audio);
    setLiveStatus(`Live · ${finalRun.model} · ${payload.active_vms ?? 0} active VMs`, "live");

    await refreshRunsList();
  });

  es.addEventListener("run_error", (ev) => {
    const { payload } = JSON.parse(ev.data);
    closeEventSource();
    stopRaceTimer();
    appState.isBuilding = false;
    appState.isModding = false;
    $("build-btn").disabled = false;
    $("mod-btn").disabled = !appState.activeRun;
    $("mod-btn-label").textContent = "Hot-Patch Live";
    $("build-overlay").hidden = true;
    setLiveStatus(`Error: ${payload.error || "Run failed"}`, "error");
    renderModChips();
  });
}

async function refreshRunsList() {
  const res = await fetch("/api/runs?limit=25");
  if (!res.ok) return;
  const data = await res.json();
  appState.runs = data.runs || [];
  renderHistorySelect();
}

async function boot() {
  initTheme();

  appState.engine = new GameForge3DEngine($("game-canvas"), {
    onHudUpdate: (st) => {
      $("hud-score").textContent = st.score.toLocaleString();
      $("hud-combo").textContent = `×${st.combo}`;
      $("hud-wave").textContent = String(st.wave);
      const pct = Math.max(0, Math.min(100, Math.round((st.shield / Math.max(1, st.shieldMax)) * 100)));
      $("hud-shield-fill").style.width = `${pct}%`;

      const bossBar = $("hud-boss-bar");
      bossBar.hidden = !st.bossActive;
      if (st.bossActive) {
        $("hud-boss-name").textContent = st.bossName || "BOSS";
        const bpct = Math.max(0, Math.min(100, Math.round((st.bossHp / Math.max(1, st.bossHpMax)) * 100)));
        $("hud-boss-fill").style.width = `${bpct}%`;
      }
    },
    onAutopilotChange: (enabled) => {
      $("autopilot-btn").classList.toggle("active", enabled);
      $("autopilot-label").textContent = enabled ? "AI Autopilot" : "Manual WASD";
    },
    onSfx: (kind) => {
      if (kind === "laser") appState.audio.playLaser();
      else if (kind === "pickup") appState.audio.playPickup();
      else if (kind === "boost") appState.audio.playBoost();
      else if (kind === "explosion") appState.audio.playExplosion();
    },
  });

  // Wire controls
  $("mode-40").addEventListener("click", () => setSwarmSize(40));
  $("mode-60").addEventListener("click", () => setSwarmSize(60));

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
  });

  $("autopilot-btn").addEventListener("click", () => {
    appState.engine.setAutopilot(!appState.engine.autopilot);
  });

  $("sound-btn").addEventListener("click", () => {
    const on = appState.audio.setEnabled(!appState.audio.enabled);
    $("sound-btn").classList.toggle("active", on);
    $("sound-label").textContent = on ? "Synth On" : "Sound Off";
    $("sound-waves").hidden = !on;
    $("sound-mute-x").hidden = on;
  });

  $("camera-btn").addEventListener("click", () => {
    const mode = appState.engine.toggleCameraMode();
    $("camera-label").textContent = mode === "chase" ? "Chase Cam" : "Tactical Cam";
  });

  $("restart-btn").addEventListener("click", () => {
    appState.engine.restartGame();
  });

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
  const [metaRes, runsRes] = await Promise.all([fetch("/api/meta"), fetch("/api/runs?limit=25")]);
  appState.meta = await metaRes.json();
  const runsData = await runsRes.json();
  appState.runs = runsData.runs || [];

  const modeBadge = appState.meta.demo_mode ? "Demo" : "Live";
  setLiveStatus(`${modeBadge} · ${appState.meta.model} · ${runsData.active_vms ?? 0} active VMs`, "live");

  renderPresets();
  renderModChips();
  renderHistorySelect();

  // Auto-load the latest completed persisted build right away so visitors land on a live 60fps 3D game!
  const latestCompleted = appState.runs.find((r) => r.kind !== "mod16" && r.status === "completed");
  if (latestCompleted) {
    await selectRun(latestCompleted.id);
  } else {
    renderDepartments(null);
    updateRaceCard(null);
    const defaultPreset = appState.meta.presets[0];
    if (defaultPreset) {
      $("prompt-input").value = defaultPreset.prompt;
    }
  }
}

void boot();
