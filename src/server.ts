import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { HttpB3IQClient } from "./b3iq.ts";
import { loadConfig } from "./config.ts";
import { GameSwarmDB } from "./db.ts";
import { DemoB3IQClient } from "./demo.ts";
import { GameSwarmOrchestrator } from "./orchestrator.ts";

const config = loadConfig();
const db = new GameSwarmDB(config.dbPath);

const recovered = db.markInterruptedRuns();
if (recovered > 0) {
  console.log(`[b3-game-swarm] Marked ${recovered} interrupted run(s) from prior process as failed`);
}

const b3iqClient = config.demoMode ? new DemoB3IQClient() : new HttpB3IQClient(config);
const orchestrator = new GameSwarmOrchestrator(config, db, b3iqClient);
const app = createApp({ config, db, orchestrator });

const server = serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    const modeLabel = config.demoMode ? "DEMO_MODE (offline simulator)" : `B3IQ (${config.b3iqApiUrl})`;
    console.log(
      `[b3-game-swarm] Game Forge Swarm listening on http://${info.address}:${info.port} · ${modeLabel} · model=${config.model} · db=${config.dbPath}`,
    );
  },
);

let shuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[b3-game-swarm] Received ${signal}, draining active microVMs...`);

  const forceTimer = setTimeout(() => {
    console.error("[b3-game-swarm] Drain timeout exceeded, forcing exit");
    process.exit(1);
  }, 20_000);
  forceTimer.unref();

  try {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await orchestrator.shutdown();
    db.close();
    console.log("[b3-game-swarm] Clean shutdown complete");
    process.exit(0);
  } catch (err) {
    console.error("[b3-game-swarm] Shutdown error:", err);
    process.exit(1);
  }
}

process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
