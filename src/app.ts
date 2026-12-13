import { registerFreeform } from "./freeform.ts";
import { demoGame } from "./demoGame.ts";
import { exportGame } from "./player.ts";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  applyPromptThemeHints,
  diffModChanges,
  calibrateFromQaResults,
  generateBlenderScript,
  getDefaultGameSpec,
  runDeterministicQaFallback,
} from "./compiler.ts";
import type { AppConfig } from "./config.ts";
import type { GameSwarmDB } from "./db.ts";
import type { GameSwarmOrchestrator } from "./orchestrator.ts";
import {
  DEPARTMENTS,
  LIVE_MOD_CHIPS,
  PRESETS,
  QA_PROFILES,
  buildModRoster,
  buildStudioRoster,
  classifyPromptToGenre,
  UnsupportedGamePrompt,
} from "./roster.ts";
import type { RunEvent, SwarmSize } from "./types.ts";

const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const THREE_DIR = path.join(ROOT_DIR, "node_modules", "three");
const APP_VERSION = "1.0.0";

const STATIC_FILES: Record<string, { filePath: string; contentType: string; binary?: boolean }> = {
  "/": { filePath: path.join(PUBLIC_DIR, "forge.html"), contentType: "text/html; charset=utf-8" },
  "/index.html": { filePath: path.join(PUBLIC_DIR, "forge.html"), contentType: "text/html; charset=utf-8" },
  "/studio": { filePath: path.join(PUBLIC_DIR, "index.html"), contentType: "text/html; charset=utf-8" },
  "/forge.css": { filePath: path.join(PUBLIC_DIR, "forge.css"), contentType: "text/css; charset=utf-8" },
  "/forge.js": { filePath: path.join(PUBLIC_DIR, "forge.js"), contentType: "text/javascript; charset=utf-8" },
  "/routing.js": { filePath: path.join(PUBLIC_DIR, "routing.js"), contentType: "text/javascript; charset=utf-8" },
  "/runner.js": { filePath: path.join(PUBLIC_DIR, "runner.js"), contentType: "text/javascript; charset=utf-8" },
  ...Object.fromEntries(["sea", "orbit", "pairs", "race"].map(name => [`/${name}.webp`, {
    filePath: path.join(PUBLIC_DIR, `${name}.webp`), contentType: "image/webp", binary: true,
  }])),
  "/b3iq-ui.css": { filePath: path.join(PUBLIC_DIR, "b3iq-ui.css"), contentType: "text/css; charset=utf-8" },
  "/b3iq-controls.css": { filePath: path.join(PUBLIC_DIR, "b3iq-controls.css"), contentType: "text/css; charset=utf-8" },
  "/styles.css": { filePath: path.join(PUBLIC_DIR, "styles.css"), contentType: "text/css; charset=utf-8" },
  "/b3iq-activity.js": { filePath: path.join(PUBLIC_DIR, "b3iq-activity.js"), contentType: "text/javascript; charset=utf-8" },
  "/b3iq-controls.js": { filePath: path.join(PUBLIC_DIR, "b3iq-controls.js"), contentType: "text/javascript; charset=utf-8" },

  "/app.js": { filePath: path.join(PUBLIC_DIR, "app.js"), contentType: "text/javascript; charset=utf-8" },
  "/voyage.js": { filePath: path.join(PUBLIC_DIR, "voyage.js"), contentType: "text/javascript; charset=utf-8" },
  "/engine3d.js": { filePath: path.join(PUBLIC_DIR, "engine3d.js"), contentType: "text/javascript; charset=utf-8" },
  "/audio.js": { filePath: path.join(PUBLIC_DIR, "audio.js"), contentType: "text/javascript; charset=utf-8" },
  "/favicon.svg": { filePath: path.join(PUBLIC_DIR, "favicon.svg"), contentType: "image/svg+xml" },
  "/manrope.woff2": { filePath: path.join(PUBLIC_DIR, "manrope.woff2"), contentType: "font/woff2", binary: true },
  "/geist-mono.woff2": { filePath: path.join(PUBLIC_DIR, "geist-mono.woff2"), contentType: "font/woff2", binary: true },
  "/vendor/three/three.module.min.js": {
    filePath: path.join(THREE_DIR, "build", "three.module.min.js"),
    contentType: "text/javascript; charset=utf-8",
  },
  "/vendor/three/three.core.min.js": {
    filePath: path.join(THREE_DIR, "build", "three.core.min.js"),
    contentType: "text/javascript; charset=utf-8",
  },
  "/vendor/three/GLTFExporter.js": {
    filePath: path.join(THREE_DIR, "examples", "jsm", "exporters", "GLTFExporter.js"),
    contentType: "text/javascript; charset=utf-8",
  },
};

export interface AppDependencies {
  config: AppConfig;
  db: GameSwarmDB;
  orchestrator: GameSwarmOrchestrator;
}

export function createApp({ config, db, orchestrator }: AppDependencies): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    if (c.req.path === "/api/create") {
      c.header("Cache-Control", "no-store");
    } else if (c.req.path.startsWith("/vendor/three/") || c.req.path.endsWith(".woff2")) {
      c.header("Cache-Control", "public, max-age=86400");
    } else {
      c.header("Cache-Control", "private, no-cache");
    }
    c.header("X-Content-Type-Options", "nosniff");
  });

  registerFreeform(app, config);
  app.get("/api/example/:name", (c) => {
    const name = c.req.param("name");
    if (name === "race") return c.json(demoGame("Local two player space ship race"));
    if (name !== "pairs" && name !== "orbit") return c.notFound();
    return c.json(demoGame(name === "orbit" ? "Space golf" : "Flower memory"));
  });

  app.get("/healthz", (c) => {
    const dbOk = db.ping();
    return c.json(
      {
        ok: dbOk,
        app: "b3-game-swarm",
        version: APP_VERSION,
        db: dbOk ? "ok" : "error",
        model: config.model,
        demo_mode: config.demoMode,
        active_vms: orchestrator.activeSandboxCount,
        running_runs: orchestrator.runningRunCount,
        total_runs: dbOk ? db.countRuns() : 0,
      },
      dbOk ? 200 : 503,
    );
  });

  app.get("/api/meta", (c) => {
    return c.json({
      app: "b3-game-swarm",
      version: APP_VERSION,
      model: config.model,
      demo_mode: config.demoMode,
      presets: PRESETS,
      // Local playable examples cost no builds. Only POST /api/runs starts the swarm.
      examples: Object.fromEntries(PRESETS.map((preset) => [preset.id, getDefaultGameSpec(preset.genre)])),
      mod_chips: LIVE_MOD_CHIPS,
      departments: DEPARTMENTS,
      rosters: Object.fromEntries(([40, 60] as const).map((size) => [
        size, buildStudioRoster(size).map(({ agent_index, dept_id, role_title, wave_index, focus_hint }) => ({
          agent_index, dept_id, role_title, wave_index, focus_hint,
        })),
      ])),
    });
  });

  app.get("/api/runs", (c) => {
    const rawLimit = c.req.query("limit");
    const limit = rawLimit ? Number.parseInt(rawLimit, 10) : 25;
    const runs = db.listRuns(Number.isFinite(limit) ? limit : 25);
    return c.json({
      runs,
      active_vms: orchestrator.activeSandboxCount,
    });
  });

  app.post("/api/runs", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "invalid_json", detail: "Request body must be valid JSON" }, 400);
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const presetId = typeof body.preset_id === "string" ? body.preset_id.trim() : null;
    const rawSize = typeof body.swarm_size === "number" ? body.swarm_size : 40;
    const swarmSize: SwarmSize = rawSize === 60 ? 60 : 40;

    if (!prompt && !presetId) {
      return c.json(
        { error: "validation_error", detail: "Describe a 3D game or pick a preset" },
        400,
      );
    }
    if (prompt.length > 420) {
      return c.json(
        { error: "validation_error", detail: "Prompt must be 420 characters or fewer" },
        400,
      );
    }

    try {
      // A sample has no stored run. Check only the requested change, not
      // the descriptive starter text, before simulating a first remix.
      if (config.demoMode && typeof body.remix === "string" && prompt.endsWith(body.remix)) {
        const base = getDefaultGameSpec(classifyPromptToGenre(prompt).genre);
        const next = structuredClone(base);
        applyPromptThemeHints(next, body.remix, base);
        if (!diffModChanges(base, next, body.remix).length) {
          return c.json({ error:"unsupported_demo", detail:"No change applied." }, 422);
        }
      }
      const { run } = orchestrator.launchBuild({ prompt, preset_id: presetId, swarm_size: swarmSize });
      return c.json({ run }, 201);
    } catch (error) {
      if (error instanceof UnsupportedGamePrompt) {
        return c.json({ error: "unsupported_game", detail: error.message }, 422);
      }
      throw error;
    }
  });

  app.get("/api/runs/:id", (c) => {
    const run = db.getRun(c.req.param("id"));
    if (!run) {
      return c.json({ error: "not_found", detail: "Game build run not found" }, 404);
    }
    return c.json({ run });
  });

  app.delete("/api/runs/:id", (c) => {
    const id = c.req.param("id");
    if (orchestrator.isRunActive(id)) {
      return c.json(
        { error: "run_active", detail: "Cannot delete a build while Firecracker VMs are active" },
        409,
      );
    }
    const deleted = db.deleteRun(id);
    if (!deleted) {
      return c.json({ error: "not_found", detail: "Game build run not found" }, 404);
    }
    return c.json({ ok: true, deleted: id });
  });

  app.post("/api/runs/:id/mod", async (c) => {
    const targetRunId = c.req.param("id");
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "invalid_json", detail: "Request body must be valid JSON" }, 400);
    }

    const modPrompt = typeof body.mod_prompt === "string" ? body.mod_prompt.trim() : "";
    if (!modPrompt) {
      return c.json(
        { error: "validation_error", detail: "Provide a live mod instruction" },
        400,
      );
    }
    if (modPrompt.length > 300) {
      return c.json(
        { error: "validation_error", detail: "Mod instruction must be 300 characters or fewer" },
        400,
      );
    }

    try {
      const { run } = orchestrator.launchLiveMod({
        target_run_id: targetRunId,
        mod_prompt: modPrompt,
        branch: body.branch === true,
      });
      return c.json({ run }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes("not found") ? 404 : 400;
      return c.json({ error: "live_mod_error", detail: msg }, status);
    }
  });

  app.get("/api/runs/:id/events", (c) => {
    const runId = c.req.param("id");
    const run = db.getRun(runId);
    if (!run) {
      return c.json({ error: "not_found", detail: "Game build run not found" }, 404);
    }

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "run_snapshot",
        data: JSON.stringify({
          type: "run_snapshot",
          run_id: runId,
          ts: new Date().toISOString(),
          payload: { run },
        }),
      });

      // The snapshot write yields. Check for a terminal state before subscribing.
      const current = db.getRun(runId) ?? run;
      if (current.status === "completed" || current.status === "failed") {
        const run = current;
        await stream.writeSSE({
          event: run.status === "completed" ? "run_done" : "run_error",
          data: JSON.stringify({
            type: run.status === "completed" ? "run_done" : "run_error",
            run_id: runId,
            ts: new Date().toISOString(),
            payload: run.status === "completed" ? { run } : { error: run.error_message },
          }),
        });
        return;
      }

      await new Promise<void>((resolve) => {
        let closed = false;
        const finish = () => {
          if (closed) return;
          closed = true;
          clearInterval(ping);
          unsub();
          resolve();
        };

        const ping = setInterval(() => {
          if (!closed) {
            void stream.writeSSE({ event: "ping", data: "{}" }).catch(finish);
          }
        }, 12_000);

        const unsub = orchestrator.subscribe(runId, (ev: RunEvent) => {
          if (closed) return;
          void stream
            .writeSSE({
              event: ev.type,
              data: JSON.stringify(ev),
            })
            .then(() => {
              if (ev.type === "run_done" || ev.type === "run_error") {
                finish();
              }
            })
            .catch(finish);
        });

        stream.onAbort(finish);
      });
    });
  });

  app.get("/api/examples/:id/game.html", (c) => {
    const preset = PRESETS.find(({ id }) => id === c.req.param("id"));
    if (!preset) return c.json({ error: "not_found" }, 404);
    c.header("Content-Disposition", `attachment; filename="${preset.id}.html"`);
    return c.html(exportGame(getDefaultGameSpec(preset.genre)));
  });

  app.get("/api/runs/:id/export/game.html", (c) => {
    const run = db.getRun(c.req.param("id"));
    if (!run) return c.json({ error: "not_found" }, 404);
    if (run.status !== "completed") return c.json({ error: "build_required" }, 409);
    const name = run.spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-|-$/g, "");
    c.header("Content-Disposition", `attachment; filename="${name || "game-forge"}.html"`);
    return c.html(exportGame(run.spec));
  });

  app.get("/api/runs/:id/export/blender.py", (c) => {
    const run = db.getRun(c.req.param("id"));
    if (!run) {
      return c.json({ error: "not_found", detail: "Game build run not found" }, 404);
    }
    const script = generateBlenderScript(run.spec, run.id);
    const slug = run.spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game-forge";
    c.header("Content-Type", "text/x-python; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="${slug}-blender-scene.py"`);
    return c.body(script);
  });

  app.get("/api/runs/:id/spec.json", (c) => {
    const run = db.getRun(c.req.param("id"));
    if (!run) {
      return c.json({ error: "not_found", detail: "Game build run not found" }, 404);
    }
    return c.json({
      id: run.id,
      genre: run.genre,
      swarm_size: run.swarm_size,
      vms_spawned: run.vms_spawned,
      vms_cleaned: run.vms_cleaned,
      total_ms: run.total_ms,
      cost_usd: run.cost_usd,
      spec: run.spec,
    });
  });

  app.post("/api/eval", async (c) => {
    let body: Record<string, unknown> = {};
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const input =
      body.input && typeof body.input === "object"
        ? (body.input as Record<string, unknown>)
        : body;
    const check = String(input.check || "genre_compile");

    if (check === "genre_compile") {
      const presetId = typeof input.preset_id === "string" ? input.preset_id : "neon-tokyo-drift";
      const classified = classifyPromptToGenre(presetId, presetId);
      const spec = getDefaultGameSpec(classified.genre, classified.inferredTitle);
      return c.json({
        ok: spec.assets.enemies.length === 3 && Boolean(spec.assets.boss.name),
        summary: `Compiled ${spec.genre} (${spec.title}) with 3 enemies + boss`,
      });
    }

    if (check === "roster_integrity") {
      const r40 = buildStudioRoster(40);
      const r60 = buildStudioRoster(60);
      const r16 = buildModRoster();
      const ok = r40.length === 40 && r60.length === 60 && r16.length === 16;
      return c.json({
        ok,
        summary: `Verified studio rosters: 40/60 (${r40.length}/${r60.length}) + mod16 (${r16.length})`,
      });
    }

    if (check === "qa_simulation") {
      const spec = getDefaultGameSpec("cyber_drift");
      const bots = QA_PROFILES.slice(0, 8).map((p) =>
        runDeterministicQaFallback("cyber_drift", spec, p, `eval_vm_${p.bot_index}`),
      );
      const note = calibrateFromQaResults(spec, bots);
      return c.json({
        ok: spec.qa.passed_bots === 8 && spec.qa.crash_count === 0,
        summary: `Simulated 500 ticks × 8 bots (${spec.qa.total_ticks} total): ${note}`,
      });
    }

    if (check === "blender_export") {
      const presetId = typeof input.preset_id === "string" ? input.preset_id : "neon-tokyo-drift";
      const classified = classifyPromptToGenre(presetId, presetId);
      const spec = getDefaultGameSpec(classified.genre, classified.inferredTitle);
      const script = generateBlenderScript(spec, "eval_run");
      return c.json({
        ok: script.includes("import bpy") && script.includes("build_scene()"),
        summary: `Generated Blender 4.x script with import bpy (${script.length} bytes)`,
      });
    }

    return c.json({ ok: false, summary: `Unknown eval check: ${check}` }, 400);
  });

  // Only bundled assets enter this bounded cache. A weak validator
  // covers the same source in both identity and gzip form.
  for (const [routePath, meta] of Object.entries(STATIC_FILES)) {
    let plain: Buffer<ArrayBuffer> | undefined, compressed: Buffer<ArrayBuffer> | undefined, etag: string;
    app.get(routePath, (c) => {
      if (!plain) {
        if (!fs.existsSync(meta.filePath)) return c.text("Asset not found: " + routePath, 404);
        plain = fs.readFileSync(meta.filePath);
        etag = 'W/"' + createHash("sha256").update(plain).digest("base64url") + '"';
      }
      const compressible = !meta.binary && plain.length >= 1024;
      if (compressible) c.header("Vary", "Accept-Encoding");
      c.header("ETag", etag);
      if (c.req.header("If-None-Match")?.split(",").some(tag => tag.trim() === etag || tag.trim() === "*")) {
        return c.body(null, 304);
      }
      c.header("Content-Type", meta.contentType);
      if (compressible && c.req.header("Accept-Encoding")?.split(",").some(entry =>
        /^\s*gzip\s*(?:;\s*q\s*=\s*(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?\s*$/i.test(entry))) {
        compressed ??= gzipSync(plain, { level: 4 });
        c.header("Content-Encoding", "gzip");
        return c.body(compressed);
      }
      return c.body(plain);
    });
  }

  return app;
}
