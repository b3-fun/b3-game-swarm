import { gunzipSync } from "node:zlib";
import { exportGame } from "../src/player.ts";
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
  mergeDepartmentOutputs,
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

test("all 5 genre presets and custom prompts compile cleanly", () => {
  assert.equal(PRESETS.length, 5);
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

test("real Python STUDIO_WORKER_PY executes 500-tick QA simulation across all 5 genres with 0 crashes", () => {
  const tmpScript = path.join(os.tmpdir(), `studio_worker_test_${Date.now()}.py`);
  fs.writeFileSync(tmpScript, STUDIO_WORKER_PY, "utf8");
  try {
    const genres: GameGenre[] = ["cyber_drift", "asteroid_siege", "citadel_defense", "abyssal_run", "pirate_voyage"];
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
    const chat = client.chatCompletion.bind(client);
    client.chatCompletion = async params => ({...await chat(params), served_model: "b3os/fixture"});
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
    assert.equal(db.getRun(run.id)?.agents[0].served_model, "b3os/fixture");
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

    const gameRes = await app.request(`/api/runs/${run.id}/export/game.html`);
    assert.equal(gameRes.status, 200);
    assert.match(gameRes.headers.get("Content-Disposition")!, /attachment; filename=".+\.html"/);
    assert.match(await gameRes.text(), /type="importmap"/);
    assert.equal((await app.request("/api/runs/missing/export/game.html")).status, 404);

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

test("pirate prompts produce a surface sailing game, distinct from a submarine or space game", () => {
  for (const prompt of ["a pirate ship game", "Sailing through the islands", "pirates on a galleon"]) {
    assert.equal(classifyPromptToGenre(prompt).genre, "pirate_voyage");
  }
  assert.equal(classifyPromptToGenre("a pirate ship game", PRESETS[0].id).genre, "pirate_voyage");
  assert.equal(classifyPromptToGenre("Underwater pirate submarine").genre, "abyssal_run");
  const spec = getDefaultGameSpec("pirate_voyage");
  assert.equal(spec.assets.hero.shape, "sailing_ship");
  assert.equal(spec.assets.collectible.shape, "chest");
  assert.match(spec.controls_hint, /steer/);
  assert.ok(spec.voyage);
  assert.equal(spec.world.weather, "none");
});

const sailingBrief = "Make me a pirate ship game where I sail around little islands collecting gold before time runs out. Let me steer with the arrows.";

const timedHunt = "I want to sail a pirate ship between islands and race to collect the gold.";

test("automatic studio routing keeps the supported sailing brief and leaves other mechanics to Canvas", async () => {
  const { preferStudio } = await import(new URL("../public/routing.js", import.meta.url).href);
  for (const prompt of [sailingBrief, timedHunt, "I’d love a sailing game racing against time", "a pirate ship game", "Sail through islands collecting gold", "Sailing in a storm with a kraken"]) {
    assert.equal(preferStudio(prompt), true, prompt);
    assert.equal(classifyPromptToGenre(prompt).genre, "pirate_voyage");
  }
  for (const prompt of ["Race a pirate ship against other boats", "pirate racing game", "2-D pirate sailing", "a pirate ship puzzle", "top-down pirate game", "pirate ship with cannon battles", "space pirates", "a racing game", "pirate card game", "sailing simulator with docking and trading"]) {
    assert.equal(preferStudio(prompt), false, prompt);
  }
});

test("timed sailing compiles the requested goal and successive edits preserve unrelated settings", async () => {
  const { db, orchestrator } = makeTestHarness();
  try {
    const hunt = await orchestrator.launchBuild({ prompt: timedHunt, swarm_size: 40 }).completion;
    assert.equal(hunt.spec.genre, "pirate_voyage");
    assert.equal(hunt.spec.voyage?.time_limit_s, 60);
    const original = await orchestrator.launchBuild({ prompt: sailingBrief, swarm_size: 40 }).completion;
    assert.equal(original.spec.voyage?.time_limit_s, 60);
    assert.match(original.spec.controls_hint, /8 gold chests in 60s/);
    const edit = async (mod_prompt: string) =>
      (await orchestrator.launchLiveMod({ target_run_id: original.id, mod_prompt }).completion).spec;
    const timed = await edit("Set the timer to 40 seconds, collect 5 gold, add more little islands and turn faster");
    assert.equal(timed.voyage?.treasure_goal, 5);
    assert.equal(timed.voyage?.time_limit_s, 40);
    assert.equal(timed.voyage?.islands, 5);
    assert.ok(timed.physics.turn_rate > original.spec.physics.turn_rate);
    const extra = await edit("Give me 15 more seconds and purple sails");
    assert.equal(extra.voyage?.time_limit_s, 55);
    assert.equal(extra.voyage?.treasure_goal, 5);
    assert.equal(extra.assets.hero.accent_color, "#863acc");
    const free = await edit("Remove the timer and turn the sky orange");
    assert.equal(free.world.sky_top, "#ff821e");
    assert.equal(free.voyage?.time_limit_s, 0);
    assert.equal(free.voyage?.islands, 5);
    assert.equal(free.assets.hero.accent_color, "#863acc");
    assert.equal(free.physics.turn_rate, timed.physics.turn_rate);
    assert.match(free.mod_history.at(-1)!.summary, /Timer removed/);
    const combo = await edit("Give my ship purple sails, double the treasure, set a 90 second clock and turn the sky to sunset.");
    assert.equal(combo.voyage?.time_limit_s,90);
    assert.equal(combo.voyage?.treasure_spacing, free.voyage!.treasure_spacing/2);
    assert.deepEqual(combo.assets.hero.body_color,free.assets.hero.body_color);
    assert.deepEqual(combo.physics,free.physics);
    assert.equal(combo.assets.hero.accent_color,"#863acc");
  } finally {
    db.close();
  }
});

test("a pirate build accepts successive targeted mods without resetting the previous changes", async () => {
  const { db, client, orchestrator } = makeTestHarness();
  try {
    const original = await orchestrator.launchBuild({
      prompt: "a pirate ship game",
      swarm_size: 40,
    }).completion;
    assert.equal(original.status, "completed");
    assert.equal(original.spec.genre, "pirate_voyage");
    assert.equal(original.agents.length, 40);
    assert.equal(original.spec.world.biome_name, "Emerald archipelago");
    const change = async (mod_prompt: string) => {
      const finished = await orchestrator.launchLiveMod({ target_run_id: original.id, mod_prompt }).completion;
      assert.equal(finished.status, "completed");
      assert.equal(finished.vms_spawned, finished.vms_cleaned);
      assert.equal(client.liveSandboxCount, 0);
      return db.getRun(original.id)!.spec;
    };
    const first = await change("Red sails, a night storm with more treasure, add a kraken");
    assert.equal(first.world.weather, "neon_rain");
    assert.equal(first.assets.hero.accent_color, "#ce272f");
    assert.ok(first.voyage!.swell > original.spec.voyage!.swell);
    assert.equal(first.voyage!.treasure_spacing, original.spec.voyage!.treasure_spacing / 2);
    assert.equal(first.physics.boss_trigger_score, 100);

    const second = await change("Sunny daylight, calm seas, no rivals, twice as fast");
    assert.equal(second.assets.hero.accent_color, "#ce272f");
    assert.equal(second.world.weather, "none");
    assert.equal(second.physics.player_speed, 2 * original.spec.physics.player_speed);
    assert.equal(second.voyage!.rivals, 0);
    assert.equal(second.voyage!.kraken, false);
    assert.equal(second.mod_history.length, 2);
    assert.match(second.mod_history[1].summary, /Speed 14 -> 28/);
    assert.ok(second.mod_history[1].changes.length > 5);
    assert.equal(second.voyage!.treasure_spacing, first.voyage!.treasure_spacing);
    const third = await change("Remove the kraken and turn the sails blue");
    assert.equal(third.voyage?.kraken, false);
    assert.equal(third.assets.hero.accent_color, "#205ac7");
    assert.equal(third.physics.player_speed, second.physics.player_speed);
    assert.equal(third.voyage?.treasure_spacing, second.voyage?.treasure_spacing);
    const priorRuns = db.listRuns(50).length;
    assert.throws(() => orchestrator.launchLiveMod({
      target_run_id: original.id, mod_prompt: "make a dinner reservation",
    }), /No change applied/);
    assert.equal(db.listRuns(50).length, priorRuns);
    assert.deepEqual(db.getRun(original.id)!.spec, third);
  } finally {
    db.close();
  }
});

test("a mod can convert an existing submarine run into a playable sailing scene", async () => {
  const { db, orchestrator } = makeTestHarness();
  try {
    const original = await orchestrator.launchBuild({ prompt: "Underwater submarine", swarm_size: 40 }).completion;
    const mod = await orchestrator.launchLiveMod({
      target_run_id: original.id,
      mod_prompt: "Make this a pirate ship game with black sails",
    }).completion;
    assert.equal(mod.status, "completed");
    const updated = db.getRun(original.id)!;
    assert.equal(updated.genre, "pirate_voyage");
    assert.equal(updated.spec.assets.hero.accent_color, "#172137");
    assert.equal(updated.spec.assets.hero.shape, "sailing_ship");
    assert.equal(updated.spec.mod_history[0].mod_run_id, mod.id);
  } finally {
    db.close();
  }
});

test("unmatched prompts return a useful validation error without starting a swarm", async () => {
  const { app, db } = makeTestHarness();
  try {
    for (const prompt of ["make a chess game", "a farming simulator", "neon sudoku", "draw a snowman"]) {
      const response = await app.request("/api/runs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      assert.equal(response.status, 422);
      const body = await response.json() as { detail: string };
      assert.match(body.detail, /pirate ship/);
    }
    assert.equal(db.listRuns(5).length, 0);
  } finally {
    db.close();
  }
});

test("offline game embeds only the playable snapshot, including edited sails, with inert title text", () => {
  const spec = getDefaultGameSpec("pirate_voyage");
  spec.title = "</script><b>hello</b>$&";
  spec.assets.hero.accent_color = "#e52632";
  const file = exportGame(spec);
  const raw = file.match(/id="game" type="application\/json">(.+?)<\/script>/)?.[1];
  assert.ok(raw);
  assert.ok(!raw.includes("<"));
  const snapshot = JSON.parse(raw);
  assert.equal(snapshot.title, spec.title);
  assert.equal(snapshot.assets.hero.accent_color, "#e52632");
  assert.ok(snapshot.voyage);
  assert.equal(snapshot.mod_history, undefined);
  assert.equal(snapshot.qa, undefined);
  assert.ok(!file.includes("/api/"));
});

test("every studio preview is playable and downloadable without launching a build", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    const meta = await (await app.request("/api/meta")).json() as { examples: Record<string, {genre:string}> };
    for (const preset of PRESETS) {
      assert.equal(meta.examples[preset.id]?.genre, preset.genre);
      assert.equal((await app.request(`/api/examples/${preset.id}/game.html`)).status, 200);
    }
    assert.equal((await app.request("/api/examples/unknown/game.html")).status, 404);
    assert.equal(db.countRuns(), 0);
  } finally {
    await orchestrator.shutdown();
    db.close();
  }
});

test("home offers an open prompt, the legacy studio, and free playable examples", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    assert.match(await (await app.request("/")).text(), /id="composer"/);
    assert.match(await (await app.request("/studio")).text(), /id="game-canvas"/);
    for (const asset of ["forge.css","forge.js","runner.js","pairs.webp","sea.webp","orbit.webp","race.webp"]) {
      assert.equal((await app.request("/" + asset)).status, 200);
    }
    for (const name of ["orbit","pairs","race"]) {
      const res = await app.request("/api/example/" + name);
      assert.equal(res.status, 200);
      assert.match((await res.json() as {code:string}).code, /return function\(dt,input\)/);
    }
    assert.equal((await app.request("/api/example/missing")).status, 404);
    assert.equal(db.countRuns(), 0);
  } finally {
    await orchestrator.shutdown();
    db.close();
  }
});

test("sand stays on the shore and blue ocean proposals are used",()=>{
  const spec = getDefaultGameSpec("pirate_voyage");
  const initial=spec.world.ground_primary;
  const apply=(hex:string)=>mergeDepartmentOutputs(spec,"world",[{role_id:"surface",data:{ground_primary:hex}}],"Collect pirate gold");
  apply("#fed667");
  assert.equal(spec.world.ground_primary,initial);
  apply("#127e96");
  assert.equal(spec.world.ground_primary,"#127e96");
});

test("bundled scripts negotiate gzip and validate cached content without caching run state", async () => {
  const { app, db, orchestrator } = makeTestHarness();
  try {
    const url = "/vendor/three/three.core.min.js";
    const plain = await app.request(url);
    const packed = await app.request(url, {headers: {"Accept-Encoding": "br, gzip, deflate"}});
    assert.equal(packed.headers.get("content-encoding"), "gzip");
    assert.equal(packed.headers.get("vary"), "Accept-Encoding");
    const etag = packed.headers.get("etag")!;
    assert.ok(etag);
    assert.equal(plain.headers.get("etag"), etag);
    const bytes = Buffer.from(await packed.arrayBuffer());
    const original = await plain.text();
    assert.equal(gunzipSync(bytes).toString(), original);
    assert.ok(bytes.length < original.length / 2);
    const cached = await app.request(url, {headers: {"If-None-Match": etag}});
    assert.equal(cached.status, 304);
    assert.equal(await cached.text(), "");
    const identity = await app.request(url, {headers: {"Accept-Encoding":"gzip;q=0"}});
    assert.equal(identity.headers.get("content-encoding"), null);
    assert.equal((await app.request("/api/runs")).headers.get("etag"), null);
  } finally {
    await orchestrator.shutdown();
    db.close();
  }
});

test("a timed coin hunt can switch to treasure chests and back without losing its timer or sails", async () => {
  const { db, orchestrator } = makeTestHarness();
  try {
    const prompt = "I want a pirate ship game. Let me steer around tropical islands, dodge other ships and race to collect 8 gold coins before time runs out.";
    const { preferStudio } = await import(new URL("../public/routing.js", import.meta.url).href);
    assert.equal(preferStudio(prompt), true);
    const game = await orchestrator.launchBuild({ prompt, swarm_size: 40 }).completion;
    const edit = async (mod_prompt: string) =>
      (await orchestrator.launchLiveMod({ target_run_id: game.id, mod_prompt }).completion).spec;
    assert.equal(game.spec.assets.collectible.shape, "coin");
    assert.equal(game.spec.mission_objective, "Collect 8 gold coins in 60s");
    assert.match(game.spec.controls_hint, /Collect 8 gold coins in 60s/);
    assert.match(exportGame(game.spec), /"shape":"coin"/);
    const storm = await edit("Make it stormy at night, change my sails to red and let me collect 12 treasure chests in 90 seconds.");
    assert.equal(storm.assets.collectible.shape, "chest");
    assert.equal(storm.voyage?.treasure_goal, 12);
    assert.equal(storm.voyage?.time_limit_s, 90);
    assert.equal(storm.world.weather, "neon_rain");
    assert.equal(storm.world.sky_top, "#071630");
    assert.equal(storm.assets.hero.accent_color, "#ce272f");
    assert.match(storm.controls_hint, /12 treasure chests in 90s/);
    assert.match(storm.mod_history.at(-1)!.summary, /12 treasure chests/);
    const swap = await edit("Use coins instead of chests");
    assert.equal(swap.mission_objective, "Collect 12 gold coins in 90s");
    assert.equal(swap.assets.hero.accent_color, "#ce272f");
    const goal = await edit("Set the goal to 1");
    assert.equal(goal.mission_objective, "Collect 1 gold coin in 90s");
    assert.equal(db.getRun(game.id)?.spec.assets.collectible.shape, "coin");
  } finally {
    await orchestrator.shutdown();
    db.close();
  }
});

test("workspace revisions preserve each playable parent, branch and export the selected build", async () => {
  const { db, app, orchestrator } = makeTestHarness();
  const post = (path:string, data:unknown) => app.request(path, {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(data),
  });
  try {
    const remix = "invent an entirely different puzzle system";
    const noChange = "Please change the title typography";
    const unsupported = await post("/api/runs", {prompt: sailingBrief + "\n" + noChange, remix:noChange});
    assert.equal(unsupported.status, 422);
    assert.equal(db.countRuns(), 0);
    assert.equal((await post("/api/runs", {prompt: sailingBrief + "\n" + remix, remix})).status,422);
    const base = await orchestrator.launchBuild({prompt:sailingBrief}).completion;
    const edit = async (id:string, mod_prompt:string) => {
      const response = await post("/api/runs/" + id + "/mod", {mod_prompt, branch:true});
      assert.equal(response.status, 201);
      const {run} = await response.json() as {run:{id:string}};
      const result = await orchestrator.waitForRun(run.id);
      assert.ok(result);
      assert.equal(result.status, "completed");
      assert.equal(result.parent_run_id, id);
      return result;
    };
    const red = await edit(base.id, "Red sails at sunset");
    const next = await edit(red.id, "Set a 40 second timer");
    const blue = await edit(base.id, "Blue sails, night storm");
    assert.equal(red.spec.assets.hero.accent_color, "#ce272f");
    assert.equal(next.spec.assets.hero.accent_color, "#ce272f");
    assert.equal(next.spec.voyage?.time_limit_s, 40);
    assert.equal(blue.spec.assets.hero.accent_color, "#205ac7");
    assert.equal(blue.spec.mod_history.length, 1);
    assert.equal(next.spec.mod_history.length, 2);
    assert.deepEqual(db.getRun(base.id)?.spec, base.spec);
    assert.deepEqual(db.getRun(red.id)?.spec, red.spec);
    for (const run of [red,next,blue]) {
      const response = await app.request("/api/runs/" + run.id + "/export/game.html");
      assert.equal(response.status, 200);
      assert.equal(await response.text(), exportGame(run.spec));
    }
  } finally {
    await orchestrator.shutdown();
    db.close();
  }
});
