import crypto from "node:crypto";
import { roundMs } from "./b3iq.ts";
import type {
  B3IQClient,
  ChatCompletionParams,
  ChatCompletionResult,
  CreateSandboxParams,
  ExecCommandOptions,
  ExecCommandResult,
  ForkSandboxResult,
  SandboxInfo,
} from "./b3iq.ts";

export class DemoB3IQClient implements B3IQClient {
  readonly #liveSandboxes = new Set<string>();
  readonly #fast: boolean;

  constructor(options: { fast?: boolean } = {}) {
    this.#fast = Boolean(options.fast);
  }

  get liveSandboxCount(): number {
    return this.#liveSandboxes.size;
  }

  async #delay(ms: number): Promise<void> {
    const actual = this.#fast ? Math.min(8, ms) : ms;
    if (actual > 0) await new Promise((r) => setTimeout(r, actual));
  }

  async createSandbox(
    params: CreateSandboxParams,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }> {
    const started = performance.now();
    await this.#delay(140);
    const id = `sbx_demo_${crypto.randomBytes(5).toString("hex")}`;
    this.#liveSandboxes.add(id);
    return {
      sandbox: {
        id,
        status: "running",
        forkable: params.forkable ?? true,
        metadata: params.metadata ?? null,
      },
      duration_ms: roundMs(Math.max(120, performance.now() - started)),
    };
  }

  async writeFile(): Promise<void> {
    await this.#delay(25);
  }

  async forkSandbox(
    _sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
  ): Promise<ForkSandboxResult> {
    const started = performance.now();
    await this.#delay(110);
    const sandboxes: SandboxInfo[] = Array.from({ length: count }, (_, idx) => {
      const id = `sbx_fork_${crypto.randomBytes(4).toString("hex")}_${idx}`;
      this.#liveSandboxes.add(id);
      return {
        id,
        status: "running",
        forkable: false,
        metadata: metadata ?? null,
      };
    });
    const dur = roundMs(Math.max(95, performance.now() - started));
    return {
      sandboxes,
      duration_ms: dur,
      server_timing: [
        { name: "snapshot", dur_ms: 28.4 },
        { name: "cow_clone", dur_ms: 46.2 },
        { name: "resume", dur_ms: 21.8 },
      ],
    };
  }

  async execCommand(
    sandboxId: string,
    cmd: string[],
    _options: ExecCommandOptions,
  ): Promise<ExecCommandResult> {
    const started = performance.now();
    await this.#delay(45);
    const arg = cmd[2] || "{}";
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(arg) as Record<string, unknown>;
    } catch {
      payload = {};
    }

    const mode = String(payload.mode || "verify_blueprint");
    if (mode === "qa_playtest") {
      const profile = (payload.profile as Record<string, unknown>) || {};
      const botIdx = Number(profile.bot_index ?? 0);
      const skill = Number(profile.reaction_skill ?? 0.8);
      const aggro = Number(profile.aggression ?? 0.65);
      const ticks = Number(payload.ticks ?? 500);
      const survivalPct = Math.min(100, Math.round((76 + skill * 22 + (botIdx % 3) * 1.4) * 10) / 10);
      const survived = Math.round((survivalPct / 100) * ticks);
      const score = Math.round(1450 + aggro * 1650 + botIdx * 185);
      const digest = crypto
        .createHash("sha256")
        .update(`${sandboxId}:${botIdx}:${score}`)
        .digest("hex")
        .slice(0, 16);

      return {
        exit_code: 0,
        signal: null,
        timed_out: false,
        stdout: JSON.stringify({
          ok: true,
          mode: "qa_playtest",
          bot_index: botIdx,
          ticks_simulated: ticks,
          survived_ticks: survived,
          survival_pct: survivalPct,
          win: survivalPct >= 80,
          score,
          enemies_defeated: Math.round(9 + aggro * 12),
          pickups_collected: Math.round(8 + skill * 9),
          max_combo: Math.min(12, Math.round(4 + skill * 7)),
          avg_frame_ms: 0.11,
          collision_checks: 3420 + botIdx * 175,
          crash_count: 0,
          nan_errors: 0,
          boss_defeated: botIdx % 2 === 0,
          sha256: digest,
          compute_ms: 14.2,
        }),
        stderr: "",
        duration_ms: roundMs(Math.max(24, performance.now() - started)),
      };
    }

    const digest = crypto
      .createHash("sha256")
      .update(`${sandboxId}:${arg}`)
      .digest("hex")
      .slice(0, 16);
    return {
      exit_code: 0,
      signal: null,
      timed_out: false,
      stdout: JSON.stringify({
        ok: true,
        mode: "verify_blueprint",
        dept: String(payload.dept_id ?? "world"),
        role: String(payload.role_id ?? "agent"),
        valid_colors: 3,
        numeric_checks: 3,
        triangle_budget: 1420,
        bounds_valid: true,
        sha256: digest,
        compute_ms: 4.1,
      }),
      stderr: "",
      duration_ms: roundMs(Math.max(18, performance.now() - started)),
    };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    await this.#delay(4);
    this.#liveSandboxes.delete(sandboxId);
  }

  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const started = performance.now();
    await this.#delay(65);
    const userPrompt = params.messages.find((m) => m.role === "user")?.content ?? "";
    const deptMatch = /DEPT:(\w+)/.exec(userPrompt);
    const dept = deptMatch?.[1] ?? "world";
    const isMod = userPrompt.includes("LIVE_MOD_REQUEST:");

    let content = "{}";
    if (dept === "world") {
      content = JSON.stringify({
        biome: isMod ? "Mutated Hyper-Sector" : "Neo-Pulse Horizon",
        weather: userPrompt.toLowerCase().includes("neon rain")
          ? "neon_rain"
          : userPrompt.toLowerCase().includes("lava")
            ? "embers"
            : "none",
        note: "High-contrast PBR atmosphere compiled",
      });
    } else if (dept === "assets") {
      content = JSON.stringify({
        boss_scale: userPrompt.toLowerCase().includes("giant boss") ? 3.4 : 2.3,
        note: "Composite PBR mesh rig verified",
      });
    } else if (dept === "physics") {
      content = JSON.stringify({
        gravity: userPrompt.toLowerCase().includes("low-gravity") ? 4.2 : 14.0,
        note: "60fps arcade steering & AI curves tuned",
      });
    } else if (dept === "audio") {
      content = JSON.stringify({
        bpm: userPrompt.toLowerCase().includes("2x") ? 156 : 132,
        note: "Procedural Web Audio synth & trails synced",
      });
    } else {
      content = JSON.stringify({
        verdict: "pass",
        balance_tip: "Difficulty curve & hitboxes balanced cleanly",
        highlight: "Zero physics crashes over 500 headless ticks",
      });
    }

    return {
      content,
      duration_ms: roundMs(Math.max(45, performance.now() - started)),
      prompt_tokens: 185,
      completion_tokens: 48,
      model: params.model,
    };
  }
}
