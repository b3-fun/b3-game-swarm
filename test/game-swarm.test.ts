import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApp } from "../src/app.ts";
import { parseServerTiming } from "../src/b3iq.ts";
import {
  STUDIO_WORKER_PY,
  applyPromptThemeHints,
  generateBlenderScript,
  getDefaultGameSpec,
} from "../src/compiler.ts";
import { loadConfig } from "../src/config.ts";
import { GameSwarmDB } from "../src/db.ts";
import { DemoB3IQClient } from "../src/demo.ts";
import { GameSwarmOrchestrator } from "../src/orchestrator.ts";
import {
  PRESETS,
  QA_PROFILES,
  buildModRoster,
  buildStudioRoster,
  classifyPromptToGenre,
} from "../src/roster.ts";
import type { GameGenre, RunEvent } from "../src/types.ts";

function makeTestHarness() {
  const config = loadConfig({
    DEMO_MODE: "1",
    DATA_DIR: os.tmpdir(),
    B3IQ_MODEL: "b3os/default",
  });
  const db = new GameSwarmDB(":memory:");
  const client = new DemoB3IQClient({ fast: true });
  const orchestrator = new GameSwarmOrchestrator(config, db, client);
  const app = createApp({ config, db, orchestrator });
  return { config, db, client, orchestrator, app };
}

test("all 4 genre presets and custom prompts compile cleanly", () => {
  assert.equal(PRESETS.length, 4);
  for (const preset of PRESETS) {
    const classified = classifyPromptToGenre(preset.prompt, preset.id);
    assert.equal(classified.genre, preset.genre);
    const spec = getDefaultGameSpec(classified.genre, classified.inferredTitle);
    assert.equal(spec.genre, preset.genre);
    assert.equal(spec.assets.enemies.length, 3);
    assert.ok(spec.assets.boss.name.length > 3);
    assert.ok(spec.audio.bpm >= 100 && spec.audio.bpm <= 170);
  }

  assert.equal(classifyPromptToGenre("Submarine exploring coral reef against kraken").genre, "abyssal_run");
  assert.equal(classifyPromptToGenre("Floating sky fortress with turret defense against golems").genre, "citadel_defense");
  assert.equal(classifyPromptToGenre("Mars mech arena shooter against alien swarms").genre, "asteroid_siege");
  assert.equal(classifyPromptToGenre("Synthwave neon hovercar drift highway racer").genre, "cyber_drift");
});

test("studio rosters match exact 40 Studio, 60 AAA, and 16 Live Mod counts & waves", () => {
  const r40 = buildStudioRoster(40);
  assert.equal(r40.length, 40);
  assert.equal(r40.filter((r) => r.dept_id === "world").length, 8);
  assert.equal(r40.filter((r) => r.dept_id === "assets").length, 10);
  assert.equal(r40.filter((r) => r.dept_id === "physics").length, 8);
  assert.equal(r40.filter((r) => r.dept_id === "audio").length, 6);
  assert.equal(r40.filter((r) => r.dept_id === "qa").length, 8);
  assert.deepEqual([...new Set(r40.map((r) => r.wave_index))], [0, 1, 2, 3]);

  const r60 = buildStudioRoster(60);
  assert.equal(r60.length, 60);
  assert.equal(r60.filter((r) => r.dept_id === "qa").length, 12);
  assert.deepEqual([...new Set(r60.map((r) => r.wave_index))], [0, 1, 2, 3, 4, 5]);

  const r16 = buildModRoster();
  assert.equal(r16.length, 16);
  assert.deepEqual([...new Set(r16.map((r) => r.wave_index))], [0, 1]);
});

test("real Python STUDIO_WORKER_PY executes 500-tick QA simulation across all 4 genres with 0 crashes", () => {
  const tmpScript = path.join(os.tmpdir(), `studio_worker_test_${Date.now()}.py`);
  fs.writeFileSync(tmpScript, STUDIO_WORKER_PY, "utf8");
  try {
    const genres: GameGenre[] = ["cyber_drift", "asteroid_siege", "citadel_defense", "abyssal_run"];
    for (let i = 0; i < genres.length; i += 1) {
      const genre = genres[i];
      const spec = getDefaultGameSpec(genre);
      const profile = QA_PROFILES[i];
      const payload = JSON.stringify({
        mode: "qa_playtest",
        genre,
        ticks: 500,
        physics: spec.physics,
        profile,
      });
      const out = execFileSync("python3", [tmpScript, payload], { encoding: "utf8" });
      const parsed = JSON.parse(out) as Record<string, unknown>;
      assert.equal(parsed.ok, true);
      assert.equal(parsed.ticks_simulated, 500);
      assert.equal(parsed.crash_count, 0);
      assert.equal(parsed.nan_errors, 0);
      assert.ok(Number(parsed.score) > 0);
      assert.ok(typeof parsed.sha256 === "string" && parsed.sha256.length === 16);
    }

    const verifyOut = execFileSync(
      "python3",
      [
        tmpScript,
        JSON.stringify({
          mode: "verify_blueprint",
          dept_id: "assets",
          role_id: "hero_chassis",
          data: { hero_body: "#f8fafc", hero_emissive: "#00f0ff", scale: 1.1 },
        }),
      ],
      { encoding: "utf8" },
    );
    const verified = JSON.parse(verifyOut) as Record<string, unknown>;
    assert.equal(verified.ok, true);
    assert.equal(verified.valid_colors, 2);
    assert.equal(verified.bounds_valid, true);
  } finally {
    fs.rmSync(tmpScript, { force: true });
  }
});

test("40-agent Studio build orchestrates 41 VMs in 4x10 pipelined COW waves with peak <= 21 and 0 leaked VMs", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  try {
    const events: RunEvent[] = [];
    const { run, completion } = orchestrator.launchBuild({
      prompt: PRESETS[0].prompt,
      preset_id: PRESETS[0].id,
      swarm_size: 40,
    });
    const unsub = orchestrator.subscribe(run.id, (ev) => events.push(ev));
    const finished = await completion;
    unsub();

    assert.equal(finished.status, "completed");
    assert.equal(finished.swarm_size, 40);
    assert.equal(finished.vms_spawned, 41);
    assert.equal(finished.vms_cleaned, 41);
    assert.ok(finished.peak_active_vms <= 21, `Expected peak <= 21, got ${finished.peak_active_vms}`);
    assert.equal(orchestrator.activeSandboxCount, 0);
    assert.equal(client.liveSandboxCount, 0);
    assert.equal(finished.fork_waves.length, 4);
    assert.equal(finished.qa_passed_count, 8);
    assert.equal(finished.qa_total_count, 8);
    assert.equal(finished.spec.qa.total_ticks, 4000);
    assert.equal(finished.spec.qa.crash_count, 0);
    assert.equal(finished.spec.physics.qa_calibrated, true);
    assert.equal(finished.spec.assembly_stage, "verified");

    const deptDoneIds = events
      .filter((e) => e.type === "dept_done")
      .map((e) => String(e.payload.dept_id));
    assert.equal(deptDoneIds.length, 5);
    assert.ok(deptDoneIds.includes("world"));
    assert.ok(deptDoneIds.includes("assets"));
    assert.ok(deptDoneIds.includes("physics"));
    assert.ok(deptDoneIds.includes("audio"));
    assert.ok(deptDoneIds.includes("qa"));
  } finally {
    db.close();
  }
});

test("60-agent AAA build orchestrates 61 VMs in 6x10 pipelined COW waves with peak <= 21 and 0 leaked VMs", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  try {
    const { completion } = orchestrator.launchBuild({
      prompt: PRESETS[1].prompt,
      preset_id: PRESETS[1].id,
      swarm_size: 60,
    });
    const finished = await completion;

    assert.equal(finished.status, "completed");
    assert.equal(finished.kind, "build60");
    assert.equal(finished.vms_spawned, 61);
    assert.equal(finished.vms_cleaned, 61);
    assert.ok(finished.peak_active_vms <= 21, `Expected peak <= 21, got ${finished.peak_active_vms}`);
    assert.equal(orchestrator.activeSandboxCount, 0);
    assert.equal(client.liveSandboxCount, 0);
    assert.equal(finished.fork_waves.length, 6);
    assert.equal(finished.qa_passed_count, 12);
  } finally {
    db.close();
  }
});

test("16-agent Live Mod hot-patches running game across 17 VMs and persists mod_history", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  try {
    const base = await orchestrator.launchBuild({
      prompt: PRESETS[0].prompt,
      preset_id: PRESETS[0].id,
      swarm_size: 40,
    }).completion;

    const modRun = await orchestrator.launchLiveMod({
      target_run_id: base.id,
      mod_prompt: "Moon low-gravity + neon rain + giant boss",
    }).completion;

    assert.equal(modRun.status, "completed");
    assert.equal(modRun.kind, "mod16");
    assert.equal(modRun.vms_spawned, 17);
    assert.equal(modRun.vms_cleaned, 17);
    assert.equal(orchestrator.activeSandboxCount, 0);
    assert.equal(client.liveSandboxCount, 0);
    assert.equal(modRun.spec.world.weather, "neon_rain");
    assert.ok(modRun.spec.physics.gravity <= 4.5);
    assert.ok(modRun.spec.assets.boss.scale >= 3.0);

    const updatedParent = db.getRun(base.id);
    assert.ok(updatedParent);
    assert.equal(updatedParent.spec.mod_history.length, 1);
    assert.equal(updatedParent.spec.mod_history[0].vms_used, 17);
  } finally {
    db.close();
  }
});

test("HTTP routes serve local Three.js vendor files, Blender Python export, Server-Timing parser, and evals", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    const health = await app.request("/healthz");
    assert.equal(health.status, 200);
    const healthJson = (await health.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.active_vms, 0);

    for (const vendorPath of [
      "/vendor/three/three.module.min.js",
      "/vendor/three/three.core.min.js",
      "/vendor/three/GLTFExporter.js",
    ]) {
      const res = await app.request(vendorPath);
      assert.equal(res.status, 200, `Expected 200 for ${vendorPath}`);
      const text = await res.text();
      assert.ok(text.length > 5000);
    }

    const postRun = await app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: PRESETS[2].prompt, preset_id: PRESETS[2].id, swarm_size: 40 }),
    });
    assert.equal(postRun.status, 201);
    const { run } = (await postRun.json()) as { run: { id: string } };
    await orchestrator.waitForRun(run.id);

    const blenderRes = await app.request(`/api/runs/${run.id}/export/blender.py`);
    assert.equal(blenderRes.status, 200);
    const blenderPy = await blenderRes.text();
    assert.ok(blenderPy.includes("import bpy"));
    assert.ok(blenderPy.includes("build_scene()"));

    const evalRes = await app.request("/api/eval", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ check: "qa_simulation" }),
    });
    assert.equal(evalRes.status, 200);
    const evalJson = (await evalRes.json()) as { ok: boolean; summary: string };
    assert.equal(evalJson.ok, true);
    assert.ok(evalJson.summary.includes("500 ticks"));

    const timing = parseServerTiming("snapshot;dur=24.2, cow_clone;dur=48.9");
    assert.equal(timing.length, 2);
    assert.equal(timing[0].name, "snapshot");

    const lavaSpec = getDefaultGameSpec("asteroid_siege");
    applyPromptThemeHints(lavaSpec, "Volcanic lava arena + explosive swarms");
    assert.equal(lavaSpec.world.weather, "embers");

    const scriptDirect = generateBlenderScript(lavaSpec, "run_x");
    assert.ok(scriptDirect.includes("Principled BSDF"));
  } finally {
    db.close();
  }
});
