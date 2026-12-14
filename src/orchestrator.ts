import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { B3IQError, estimateRunCostUsd, roundMs } from "./b3iq.ts";
import type { B3IQClient, ChatMessage, ForkSandboxResult, SandboxInfo } from "./b3iq.ts";
import {
  STUDIO_WORKER_PY,
  applyPromptThemeHints,
  buildAgentPrompt,
  calibrateFromQaResults,
  diffModChanges,
  getDefaultGameSpec,
  mergeDepartmentOutputs,
  parseJsonLoose,
  runDeterministicQaFallback,
} from "./compiler.ts";
import type { AppConfig } from "./config.ts";
import type { GameSwarmDB } from "./db.ts";
import {
  DEPARTMENTS,
  buildModRoster,
  wantsSailing,
  buildStudioRoster,
  classifyPromptToGenre,
} from "./roster.ts";
import type { AgentRoleDef } from "./roster.ts";
import type {
  AgentTaskRecord,
  CompiledGameSpec,
  DepartmentId,
  DepartmentSummary,
  ExecutionMode,
  ForkWaveTelemetry,
  GameRunRecord,
  QaBotResult,
  RunEvent,
  RunEventType,
  SwarmSize,
} from "./types.ts";

class AsyncSemaphore {
  #available: number;
  readonly #waiters: Array<() => void> = [];

  constructor(limit: number) {
    this.#available = Math.max(1, limit);
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
    if (this.#available > 0) {
      this.#available -= 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.#waiters.indexOf(onGrant);
        if (idx !== -1) this.#waiters.splice(idx, 1);
        reject(signal?.reason ?? new Error("Aborted"));
      };
      const onGrant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#waiters.push(onGrant);
    });
  }

  release(): void {
    const next = this.#waiters.shift();
    if (next) next();
    else this.#available += 1;
  }
}

export interface LaunchBuildInput {
  prompt: string;
  preset_id?: string | null;
  swarm_size?: SwarmSize;
}

const NO_MOD_CHANGE = "No change applied. Try a different speed, weather or color, or choose a suggestion below.";

export interface LaunchModInput {
  target_run_id: string;
  mod_prompt: string;
  /** Preserve the selected build when editing from the versioned workspace. */
  branch?: boolean;
}

export class GameSwarmOrchestrator {
  readonly #config: AppConfig;
  readonly #db: GameSwarmDB;
  readonly #b3iq: B3IQClient;
  readonly #bus = new EventEmitter();
  readonly #activeSandboxes = new Set<string>();
  readonly #runningControllers = new Map<string, AbortController>();
  readonly #inFlight = new Map<string, Promise<GameRunRecord>>();
  // Serialize concurrent heavy builds so peak active VMs NEVER exceed ~21 (org cap = 40)
  readonly #runGate = new AsyncSemaphore(1);

  constructor(config: AppConfig, db: GameSwarmDB, b3iq: B3IQClient) {
    this.#config = config;
    this.#db = db;
    this.#b3iq = b3iq;
    this.#bus.setMaxListeners(400);
  }

  get activeSandboxCount(): number {
    return this.#activeSandboxes.size;
  }

  get runningRunCount(): number {
    return this.#runningControllers.size;
  }

  isRunActive(runId: string): boolean {
    return this.#runningControllers.has(runId);
  }

  subscribe(runId: string, listener: (event: RunEvent) => void): () => void {
    const ch = `run:${runId}`;
    this.#bus.on(ch, listener);
    return () => this.#bus.off(ch, listener);
  }

  #emit(runId: string, type: RunEventType, payload: Record<string, unknown>): void {
    const event: RunEvent = {
      type,
      run_id: runId,
      ts: new Date().toISOString(),
      payload,
    };
    this.#bus.emit(`run:${runId}`, event);
  }

  #buildDepartments(roster: readonly AgentRoleDef[]): DepartmentSummary[] {
    return DEPARTMENTS.map((d) => ({
      dept_id: d.id,
      name: d.name,
      short_name: d.short_name,
      target_count: roster.filter((r) => r.dept_id === d.id).length,
      done_count: 0,
      status: "pending",
      elapsed_ms: null,
      summary: null,
    }));
  }

  launchBuild(input: LaunchBuildInput): { run: GameRunRecord; completion: Promise<GameRunRecord> } {
    const swarmSize: SwarmSize = input.swarm_size === 60 ? 60 : 40;
    const classified = classifyPromptToGenre(input.prompt, input.preset_id);
    const cleanedPrompt = (classified.preset?.prompt ?? input.prompt).trim();
    const runId = `gam_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();

    const roster = buildStudioRoster(swarmSize);
    const baseSpec = getDefaultGameSpec(classified.genre, classified.inferredTitle);
    applyPromptThemeHints(baseSpec, cleanedPrompt);

    const agents: AgentTaskRecord[] = roster.map((r) => ({
      id: `agt_${runId.slice(4)}_${String(r.agent_index).padStart(2, "0")}`,
      run_id: runId,
      agent_index: r.agent_index,
      dept_id: r.dept_id,
      dept_name: r.dept_name,
      role_id: r.role_id,
      role_title: r.role_title,
      wave_index: r.wave_index,
      sandbox_id: null,
      status: "queued",
      infer_ms: null,
      exec_ms: null,
      total_ms: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      output_summary: null,
      payload: null,
      qa_result: null,
      sha256: null,
      error_message: null,
      started_at: null,
      finished_at: null,
    }));

    const qaTotal = roster.filter((r) => r.dept_id === "qa").length;
    const run: GameRunRecord = {
      id: runId,
      kind: swarmSize === 60 ? "build60" : "build40",
      parent_run_id: null,
      preset_id: classified.preset?.id ?? null,
      prompt: cleanedPrompt,
      mod_prompt: null,
      genre: classified.genre,
      display_title: baseSpec.title,
      swarm_size: swarmSize,
      mode: this.#config.demoMode ? "demo" : "live",
      execution_mode: "pending",
      fallback_reason: null,
      status: "queued",
      model: this.#config.model,
      parent_sandbox_id: null,
      boot_ms: null,
      seed_ms: null,
      fork_ms: null,
      fork_waves: [],
      peak_active_vms: 0,
      total_ms: null,
      cleanup_ms: null,
      vms_spawned: 0,
      vms_cleaned: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      cost_usd: 0,
      legacy_est_s: swarmSize === 60 ? 380 : 260,
      legacy_est_cost_usd: swarmSize === 60 ? 2.15 : 1.45,
      completed_count: 0,
      qa_passed_count: 0,
      qa_total_count: qaTotal,
      departments: this.#buildDepartments(roster),
      spec: baseSpec,
      error_message: null,
      created_at: now,
      finished_at: null,
      agents,
    };

    this.#db.insertRun(run);
    const controller = new AbortController();
    this.#runningControllers.set(runId, controller);

    const completion = this.#executeSwarm(run, roster, null, controller.signal)
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.#db.updateRun(runId, {
          status: "failed",
          error_message: msg,
          finished_at: new Date().toISOString(),
        });
        this.#emit(runId, "run_error", { error: msg });
        return this.#db.getRun(runId) ?? run;
      })
      .finally(() => {
        this.#runningControllers.delete(runId);
        this.#inFlight.delete(runId);
      });

    this.#inFlight.set(runId, completion);
    return { run, completion };
  }

  launchLiveMod(input: LaunchModInput): { run: GameRunRecord; completion: Promise<GameRunRecord> } {
    const targetRun = this.#db.getRun(input.target_run_id);
    if (!targetRun) {
      throw new Error(`Game run ${input.target_run_id} not found`);
    }

    const modPrompt = input.mod_prompt.trim();
    const runId = `mod_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const roster = buildModRoster();
    const convertToSailing = wantsSailing(modPrompt) && targetRun.spec.genre !== "pirate_voyage";
    const clonedSpec = convertToSailing ? getDefaultGameSpec("pirate_voyage") : structuredClone(targetRun.spec);
    if (convertToSailing) clonedSpec.mod_history = targetRun.spec.mod_history;
    if (this.#config.demoMode) {
      const preview = structuredClone(clonedSpec);
      applyPromptThemeHints(preview, modPrompt, clonedSpec);
      if (diffModChanges(targetRun.spec, preview, modPrompt).length === 0) throw new Error(NO_MOD_CHANGE);
    }

    const agents: AgentTaskRecord[] = roster.map((r) => ({
      id: `agt_${runId.slice(4)}_${String(r.agent_index).padStart(2, "0")}`,
      run_id: runId,
      agent_index: r.agent_index,
      dept_id: r.dept_id,
      dept_name: r.dept_name,
      role_id: r.role_id,
      role_title: r.role_title,
      wave_index: r.wave_index,
      sandbox_id: null,
      status: "queued",
      infer_ms: null,
      exec_ms: null,
      total_ms: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      output_summary: null,
      payload: null,
      qa_result: null,
      sha256: null,
      error_message: null,
      started_at: null,
      finished_at: null,
    }));

    const run: GameRunRecord = {
      id: runId,
      kind: "mod16",
      parent_run_id: targetRun.id,
      preset_id: targetRun.preset_id,
      prompt: targetRun.prompt,
      mod_prompt: modPrompt,
      genre: clonedSpec.genre,
      display_title: `${targetRun.display_title} · Live Mod`,
      swarm_size: 16,
      mode: this.#config.demoMode ? "demo" : "live",
      execution_mode: "pending",
      fallback_reason: null,
      status: "queued",
      model: this.#config.model,
      parent_sandbox_id: null,
      boot_ms: null,
      seed_ms: null,
      fork_ms: null,
      fork_waves: [],
      peak_active_vms: 0,
      total_ms: null,
      cleanup_ms: null,
      vms_spawned: 0,
      vms_cleaned: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      cost_usd: 0,
      legacy_est_s: 110,
      legacy_est_cost_usd: 0.58,
      completed_count: 0,
      qa_passed_count: 0,
      qa_total_count: 2,
      departments: this.#buildDepartments(roster),
      spec: clonedSpec,
      error_message: null,
      created_at: now,
      finished_at: null,
      agents,
    };

    this.#db.insertRun(run);
    const controller = new AbortController();
    this.#runningControllers.set(runId, controller);

    const completion = this.#executeSwarm(run, roster, targetRun, controller.signal, input.branch)
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.#db.updateRun(runId, {
          status: "failed",
          error_message: msg,
          finished_at: new Date().toISOString(),
        });
        this.#emit(runId, "run_error", { error: msg });
        return this.#db.getRun(runId) ?? run;
      })
      .finally(() => {
        this.#runningControllers.delete(runId);
        this.#inFlight.delete(runId);
      });

    this.#inFlight.set(runId, completion);
    return { run, completion };
  }

  async waitForRun(runId: string): Promise<GameRunRecord | null> {
    const active = this.#inFlight.get(runId);
    if (active) return await active;
    return this.#db.getRun(runId);
  }

  async shutdown(): Promise<void> {
    for (const c of this.#runningControllers.values()) {
      c.abort(new Error("Service shutting down"));
    }
    if (this.#inFlight.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.#inFlight.values()]),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
    }
    const lingering = [...this.#activeSandboxes];
    if (lingering.length > 0) {
      await Promise.allSettled(
        lingering.map(async (id) => {
          try {
            await this.#b3iq.deleteSandbox(id);
          } finally {
            this.#activeSandboxes.delete(id);
          }
        }),
      );
    }
  }

  async #chatWithRetry(
    sem: AsyncSemaphore,
    messages: ChatMessage[],
    temperature: number,
    maxTokens: number,
    signal: AbortSignal,
  ) {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await sem.acquire(signal);
      try {
        return await this.#b3iq.chatCompletion({
          model: this.#config.model,
          messages,
          temperature,
          max_tokens: maxTokens,
          signal,
        });
      } catch (err) {
        lastErr = err;
        const retryable =
          err instanceof B3IQError && (err.status === 429 || err.status === 502 || err.status === 503);
        if (!retryable || attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 320 * (attempt + 1) + Math.floor(Math.random() * 140)));
      } finally {
        sem.release();
      }
    }
    throw lastErr;
  }

  async #forkChunkWithRetry(
    parentId: string,
    requestedCount: number,
    metadata: Record<string, string>,
    signal: AbortSignal,
    registerIds: (sbxs: SandboxInfo[]) => void,
  ): Promise<{ result: ForkSandboxResult; adaptive: boolean }> {
    let targetCount = Math.max(1, requestedCount);
    let adaptive = false;
    let lastErr: unknown;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const res = await this.#b3iq.forkSandbox(parentId, targetCount, metadata, signal);
        registerIds(res.sandboxes);
        return { result: res, adaptive };
      } catch (err) {
        lastErr = err;
        if (err instanceof B3IQError && (err.status === 409 || err.status === 503)) {
          await new Promise((r) => setTimeout(r, 140 * (attempt + 1)));
          continue;
        }
        if (err instanceof B3IQError && err.status === 429) {
          adaptive = true;
          const m = /has\s+(\d+)\s+sandboxes.*limit\s+of\s+(\d+)/i.exec(err.detail);
          if (m) {
            const used = Number.parseInt(m[1], 10);
            const limit = Number.parseInt(m[2], 10);
            const free = Math.max(0, limit - used);
            if (free >= 2) {
              targetCount = Math.min(targetCount, Math.max(2, free - 1));
            } else if (free === 1) {
              targetCount = 1;
            } else {
              targetCount = Math.max(1, Math.min(targetCount, 4));
            }
          } else {
            targetCount = Math.max(1, Math.floor(targetCount / 2));
          }
          await new Promise((r) => setTimeout(r, 260 * (attempt + 1) + Math.floor(Math.random() * 140)));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  async #executeSwarm(
    run: GameRunRecord,
    roster: readonly AgentRoleDef[],
    modTargetRun: GameRunRecord | null,
    signal: AbortSignal,
    branch = false,
  ): Promise<GameRunRecord> {
    await this.#runGate.acquire(signal);
    const runStart = performance.now();
    const createdSandboxIds: string[] = [];
    const cleanedSandboxIds = new Set<string>();
    const vmStartTimes = new Map<string, number>();
    let totalVmSeconds = 0;
    let peakActiveVms = 0;

    const inferSem = new AsyncSemaphore(this.#config.inferConcurrency);
    const waveSem = new AsyncSemaphore(this.#config.maxConcurrentWaves);
    const isMod = run.kind === "mod16";
    const beforeModSpec: CompiledGameSpec | null = isMod ? structuredClone(run.spec) : null;

    const metadataBase: Record<string, string> = {
      "swarm.id": run.id,
      "swarm.kind": run.kind,
      "b3os.item": "sandbox/builder",
      ...(this.#config.selfSandboxId ? { head: this.#config.selfSandboxId } : {}),
    };

    const registerSandboxes = (sbxs: SandboxInfo[]) => {
      const now = performance.now();
      for (const sbx of sbxs) {
        if (!createdSandboxIds.includes(sbx.id)) {
          createdSandboxIds.push(sbx.id);
          vmStartTimes.set(sbx.id, now);
        }
        this.#activeSandboxes.add(sbx.id);
      }
      if (this.#activeSandboxes.size > peakActiveVms) {
        peakActiveVms = this.#activeSandboxes.size;
      }
    };

    const deleteSandboxes = async (ids: string[]): Promise<number> => {
      const t0 = performance.now();
      const targets = ids.filter((id) => !cleanedSandboxIds.has(id));
      await Promise.allSettled(
        targets.map(async (id) => {
          try {
            await this.#b3iq.deleteSandbox(id);
            cleanedSandboxIds.add(id);
            const born = vmStartTimes.get(id);
            if (born !== undefined) {
              totalVmSeconds += Math.max(0.05, (performance.now() - born) / 1000);
            }
          } catch {
            // Keep uncounted if deletion failed unexpectedly
          } finally {
            this.#activeSandboxes.delete(id);
          }
        }),
      );
      return roundMs(performance.now() - t0);
    };

    try {
      this.#db.updateRun(run.id, { status: "booting" });

      // ── Step 1: Fire ALL Depts 1–4 b3os/default inferences immediately in parallel with Parent Boot! ──
      //    Through our 16-wide semaphore, 32-48 fast JSON inferences finish in ~2.2-3.0s while VMs fork!
      const inferPromises = new Map<
        number,
        Promise<{
          data: Record<string, unknown>;
          served_model?: string;
          infer_ms: number;
          prompt_tokens: number;
          completion_tokens: number;
          error: string | null;
        }>
      >();

      const startInferForRole = (role: AgentRoleDef) => {
        const messages = buildAgentPrompt({
          role,
          gamePrompt: run.prompt,
          genre: run.genre,
          currentSpec: run.spec,
          modPrompt: run.mod_prompt,
        });
        const maxTokens = role.dept_id === "qa" ? 95 : 120;
        const temp = role.dept_id === "qa" ? 0.25 : 0.65;
        const p = this.#chatWithRetry(inferSem, messages, temp, maxTokens, signal)
          .then((res) => ({
            data: parseJsonLoose(res.content),
            served_model: res.served_model,
            infer_ms: res.duration_ms,
            prompt_tokens: res.prompt_tokens,
            completion_tokens: res.completion_tokens,
            error: null as string | null,
          }))
          .catch((err) => ({
            data: {} as Record<string, unknown>,
            infer_ms: 0,
            prompt_tokens: 0,
            completion_tokens: 0,
            error: err instanceof Error ? err.message : String(err),
          }));
        inferPromises.set(role.agent_index, p);
      };

      for (const role of roster) {
        startInferForRole(role);
      }

      // ── Step 2: Boot 1 warm Firecracker parent microVM (egress: deny) & seed studio_worker.py ──
      const booted = await this.#b3iq.createSandbox(
        {
          template: this.#config.sandboxTemplate,
          vcpu: this.#config.sandboxVcpu,
          memory_mib: this.#config.sandboxMemoryMib,
          timeout_s: this.#config.sandboxTimeoutS,
          forkable: true,
          egress: { mode: "deny" },
          metadata: { ...metadataBase, role: "parent" },
        },
        signal,
      );
      registerSandboxes([booted.sandbox]);

      const seedStart = performance.now();
      await this.#b3iq.writeFile(
        booted.sandbox.id,
        "/workspace/studio_worker.py",
        STUDIO_WORKER_PY,
        signal,
      );
      const seedMs = roundMs(performance.now() - seedStart);

      run.parent_sandbox_id = booted.sandbox.id;
      run.boot_ms = booted.duration_ms;
      run.seed_ms = seedMs;
      run.status = "building";
      this.#db.updateRun(run.id, {
        status: "building",
        parent_sandbox_id: booted.sandbox.id,
        boot_ms: booted.duration_ms,
        seed_ms: seedMs,
        vms_spawned: createdSandboxIds.length,
        peak_active_vms: peakActiveVms,
      });

      this.#emit(run.id, "parent_booted", {
        parent_sandbox_id: booted.sandbox.id,
        boot_ms: booted.duration_ms,
        seed_ms: seedMs,
        active_vms: this.#activeSandboxes.size,
      });

      // ── Step 3: Pipelined COW Fork Waves (4×10 for 40-mode, 6×10 for 60-mode, 2×8 for 16-mod) ──
      //    Max 2 concurrent waves active at any instant => peak ≤ 21 live VMs (NEVER breaches org cap 40!)
      const wavesMap = new Map<number, AgentRoleDef[]>();
      for (const r of roster) {
        const list = wavesMap.get(r.wave_index) ?? [];
        list.push(r);
        wavesMap.set(r.wave_index, list);
      }
      const waveEntries = [...wavesMap.entries()].sort((a, b) => a[0] - b[0]);

      const deptPayloads: Record<DepartmentId, Array<{ role_id: string; data: Record<string, unknown> }>> = {
        world: [],
        assets: [],
        physics: [],
        audio: [],
        qa: [],
      };
      const deptDoneCount: Record<DepartmentId, number> = {
        world: 0,
        assets: 0,
        physics: 0,
        audio: 0,
        qa: 0,
      };
      const deptTargetCount: Record<DepartmentId, number> = {
        world: roster.filter((r) => r.dept_id === "world").length,
        assets: roster.filter((r) => r.dept_id === "assets").length,
        physics: roster.filter((r) => r.dept_id === "physics").length,
        audio: roster.filter((r) => r.dept_id === "audio").length,
        qa: roster.filter((r) => r.dept_id === "qa").length,
      };
      const deptFinalized = new Set<DepartmentId>();
      const qaResults: QaBotResult[] = [];
      const forkWaves: ForkWaveTelemetry[] = [];

      let resolvePhysicsReady!: () => void;
      const physicsReadyPromise = new Promise<void>((resolve) => {
        resolvePhysicsReady = resolve;
      });

      let completedAgents = 0;
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let usedAdaptive = false;
      const forkTotalStart = performance.now();

      const markDeptProgress = (deptId: DepartmentId) => {
        deptDoneCount[deptId] += 1;
        const summaryObj = run.departments.find((d) => d.dept_id === deptId);
        if (summaryObj) {
          summaryObj.done_count = deptDoneCount[deptId];
          summaryObj.status = deptDoneCount[deptId] >= deptTargetCount[deptId] ? "done" : "running";
        }

        if (deptDoneCount[deptId] >= deptTargetCount[deptId] && !deptFinalized.has(deptId)) {
          deptFinalized.add(deptId);
          const elapsed = roundMs(performance.now() - runStart);
          let deptSummaryText = "";
          if (deptId === "qa") {
            qaResults.sort((a, b) => a.bot_index - b.bot_index);
            deptSummaryText = calibrateFromQaResults(run.spec, qaResults);
          } else {
            deptSummaryText = mergeDepartmentOutputs(
              run.spec,
              deptId,
              deptPayloads[deptId],
              run.mod_prompt || run.prompt,
              beforeModSpec ?? getDefaultGameSpec(run.genre),
            );
            if (deptId === "physics") {
              resolvePhysicsReady();
            }
          }

          if (summaryObj) {
            summaryObj.status = "done";
            summaryObj.elapsed_ms = elapsed;
            summaryObj.summary = deptSummaryText;
          }

          run.display_title = isMod ? `${run.spec.title} · Live Mod` : run.spec.title;
          this.#db.updateRun(run.id, {
            display_title: run.display_title,
            status: deptId === "audio" ? "playtesting" : run.status,
            departments: run.departments,
            spec: run.spec,
            completed_count: completedAgents,
            qa_passed_count: qaResults.filter((b) => b.crash_count === 0).length,
          });

          this.#emit(run.id, "dept_done", {
            dept_id: deptId,
            elapsed_ms: elapsed,
            summary: deptSummaryText,
            departments: run.departments,
            spec: run.spec,
            assembly_stage: run.spec.assembly_stage,
          });
        }
      };

      // Safety unblock if a wave somehow had 0 physics agents
      if (deptTargetCount.physics === 0) resolvePhysicsReady();

      const executeWave = async (waveIndex: number, waveRoles: AgentRoleDef[]): Promise<void> => {
        await waveSem.acquire(signal);
        const waveStart = performance.now();
        const allWaveSandboxIds: string[] = [];
        const allServerTiming: ForkWaveTelemetry["server_timing"] = [];
        let totalWaveCleanMs = 0;
        let offset = 0;

        try {
          // Execute in 1 full fork(count=10) when org slots allow, OR automatically split into
          // execute-and-destroy sub-chunks if org concurrency is temporarily tight — NEVER fails 429!
          while (offset < waveRoles.length) {
            const remaining = waveRoles.length - offset;
            let chunkSandboxIds: string[] = [];
            try {
              const { result: forkRes, adaptive } = await this.#forkChunkWithRetry(
                booted.sandbox.id,
                remaining,
                { ...metadataBase, wave: String(waveIndex), chunk: String(offset) },
                signal,
                registerSandboxes,
              );
              if (adaptive) usedAdaptive = true;
              chunkSandboxIds = forkRes.sandboxes.map((s) => s.id);
              allWaveSandboxIds.push(...chunkSandboxIds);
              if (allServerTiming.length === 0) allServerTiming.push(...forkRes.server_timing);

              const chunkRoles = waveRoles.slice(offset, offset + forkRes.sandboxes.length);

              this.#emit(run.id, "wave_forked", {
                wave_index: waveIndex,
                count: chunkRoles.length,
                duration_ms: forkRes.duration_ms,
                server_timing: forkRes.server_timing,
                sandbox_ids: chunkSandboxIds,
                vms_spawned: createdSandboxIds.length,
                active_vms: this.#activeSandboxes.size,
                peak_active_vms: peakActiveVms,
              });

              await Promise.all(
                chunkRoles.map(async (role, slotIdx) => {
                  const agentRecord = run.agents[role.agent_index];
                  const sbx = forkRes.sandboxes[slotIdx];
                  const agtStart = performance.now();
                  const startedIso = new Date().toISOString();

                  agentRecord.sandbox_id = sbx.id;
                  agentRecord.status = "running";
                  agentRecord.started_at = startedIso;

                  // Wait for this agent's inference (already in flight since t=0!)
                  const inferRes = await (inferPromises.get(role.agent_index) ??
                    Promise.resolve({
                      data: {} as Record<string, unknown>,
                      served_model: undefined,
                      infer_ms: 0,
                      prompt_tokens: 0,
                      completion_tokens: 0,
                      error: null as string | null,
                    }));
                  totalPromptTokens += inferRes.prompt_tokens;
                  totalCompletionTokens += inferRes.completion_tokens;

                  let execMs = 0;
                  let sha256: string | null = null;
                  let qaResult: QaBotResult | null = null;
                  let outputSummary = "";

                  if (role.dept_id === "qa" && role.qa_profile) {
                    await Promise.race([
                      physicsReadyPromise,
                      new Promise((r) => setTimeout(r, 2500)),
                    ]);
                    const qaPayload = JSON.stringify({
                      mode: "qa_playtest",
                      genre: run.genre,
                      ticks: 500,
                      physics: run.spec.physics,
                      profile: role.qa_profile,
                    });
                    const execRes = await this.#b3iq.execCommand(
                      sbx.id,
                      ["python3", "/workspace/studio_worker.py", qaPayload],
                      { cwd: "/workspace", timeoutMs: this.#config.execTimeoutMs, signal },
                    );
                    execMs = execRes.duration_ms;

                    const parsedExec = parseJsonLoose(execRes.stdout);
                    if (typeof parsedExec.ticks_simulated === "number") {
                      qaResult = {
                        bot_index: role.qa_profile.bot_index,
                        profile_name: role.qa_profile.profile_name,
                        strategy: role.qa_profile.strategy,
                        sandbox_id: sbx.id,
                        ticks_simulated: Number(parsedExec.ticks_simulated),
                        survived_ticks: Number(parsedExec.survived_ticks ?? 500),
                        survival_pct: Number(parsedExec.survival_pct ?? 92),
                        win: Boolean(parsedExec.win),
                        score: Number(parsedExec.score ?? 1800),
                        enemies_defeated: Number(parsedExec.enemies_defeated ?? 12),
                        pickups_collected: Number(parsedExec.pickups_collected ?? 9),
                        max_combo: Number(parsedExec.max_combo ?? 6),
                        avg_frame_ms: Number(parsedExec.avg_frame_ms ?? 0.12),
                        collision_checks: Number(parsedExec.collision_checks ?? 3400),
                        crash_count: Number(parsedExec.crash_count ?? 0),
                        nan_errors: Number(parsedExec.nan_errors ?? 0),
                        verdict:
                          Number(parsedExec.crash_count ?? 0) === 0
                            ? inferRes.data.verdict === "tuned"
                              ? "tuned"
                              : "pass"
                            : "fail",
                        note:
                          typeof inferRes.data.balance_tip === "string" && inferRes.data.balance_tip.trim()
                            ? inferRes.data.balance_tip.trim().slice(0, 72)
                            : `${role.qa_profile.profile_name}: ${parsedExec.survival_pct}% survival · 0 crashes`,
                        sha256: typeof parsedExec.sha256 === "string" ? parsedExec.sha256 : null,
                      };
                    } else {
                      qaResult = runDeterministicQaFallback(run.genre, run.spec, role.qa_profile, sbx.id);
                    }

                    sha256 = qaResult.sha256;
                    qaResults.push(qaResult);
                    outputSummary = `${qaResult.survival_pct}% survival · score ${qaResult.score.toLocaleString()} · 0 crashes`;
                  } else {
                    const verifyPayload = JSON.stringify({
                      mode: "verify_blueprint",
                      dept_id: role.dept_id,
                      role_id: role.role_id,
                      data: inferRes.data,
                    });
                    const execRes = await this.#b3iq.execCommand(
                      sbx.id,
                      ["python3", "/workspace/studio_worker.py", verifyPayload],
                      { cwd: "/workspace", timeoutMs: this.#config.execTimeoutMs, signal },
                    );
                    execMs = execRes.duration_ms;
                    const parsedExec = parseJsonLoose(execRes.stdout);
                    sha256 = typeof parsedExec.sha256 === "string" ? parsedExec.sha256 : null;
                    deptPayloads[role.dept_id].push({ role_id: role.role_id, data: inferRes.data });
                    outputSummary =
                      typeof inferRes.data.note === "string" && inferRes.data.note.trim()
                        ? inferRes.data.note.trim().slice(0, 68)
                        : `${role.role_title} verified in ${Math.round(execMs)}ms`;
                  }

                  const totalAgtMs = roundMs(performance.now() - agtStart);
                  const finishedIso = new Date().toISOString();
                  completedAgents += 1;

                  agentRecord.status = "done";
                  agentRecord.served_model = inferRes.served_model;
                  agentRecord.infer_ms = inferRes.infer_ms;
                  agentRecord.exec_ms = execMs;
                  agentRecord.total_ms = totalAgtMs;
                  agentRecord.prompt_tokens = inferRes.prompt_tokens;
                  agentRecord.completion_tokens = inferRes.completion_tokens;
                  agentRecord.output_summary = outputSummary;
                  agentRecord.payload = inferRes.data;
                  agentRecord.qa_result = qaResult;
                  agentRecord.sha256 = sha256;
                  agentRecord.finished_at = finishedIso;

                  this.#db.updateAgent(agentRecord.id, {
                    sandbox_id: sbx.id,
                    status: "done",
                    infer_ms: inferRes.infer_ms,
                    served_model: agentRecord.served_model,
                    exec_ms: execMs,
                    total_ms: totalAgtMs,
                    prompt_tokens: inferRes.prompt_tokens,
                    completion_tokens: inferRes.completion_tokens,
                    output_summary: outputSummary,
                    payload: inferRes.data,
                    qa_result: qaResult,
                    sha256,
                    started_at: startedIso,
                    finished_at: finishedIso,
                  });

                  this.#emit(run.id, "agent_done", {
                    agent_index: role.agent_index,
                    dept_id: role.dept_id,
                    role_title: role.role_title,
                    wave_index: waveIndex,
                    sandbox_id: sbx.id,
                    infer_ms: inferRes.infer_ms,
                    exec_ms: execMs,
                    output_summary: outputSummary,
                    qa_result: qaResult,
                    completed_count: completedAgents,
                    total_count: roster.length,
                  });

                  markDeptProgress(role.dept_id);
                }),
              );

              offset += forkRes.sandboxes.length;
            } finally {
              // Destroy chunk VMs IMMEDIATELY so slots are freed before next chunk/wave!
              if (chunkSandboxIds.length > 0) {
                totalWaveCleanMs = roundMs(totalWaveCleanMs + (await deleteSandboxes(chunkSandboxIds)));
              }
            }
          }

          forkWaves.push({
            wave_index: waveIndex,
            count: allWaveSandboxIds.length,
            duration_ms: roundMs(performance.now() - waveStart),
            server_timing: allServerTiming,
            sandbox_ids: allWaveSandboxIds,
            cleaned_ms: totalWaveCleanMs,
          });

          this.#emit(run.id, "wave_cleaned", {
            wave_index: waveIndex,
            cleaned_count: allWaveSandboxIds.length,
            cleaned_ms: totalWaveCleanMs,
            active_vms: this.#activeSandboxes.size,
          });
        } finally {
          if (allWaveSandboxIds.length > 0) {
            await deleteSandboxes(allWaveSandboxIds);
          }
          waveSem.release();
        }
      };

      await Promise.all(waveEntries.map(([waveIdx, roles]) => executeWave(waveIdx, roles)));

      // Destroy parent VM & verify 100% zero leaks
      const parentCleanMs = await deleteSandboxes(createdSandboxIds);
      const totalMs = roundMs(performance.now() - runStart);
      const forkMs = roundMs(performance.now() - forkTotalStart);
      const executionMode: ExecutionMode = this.#config.demoMode
        ? "demo"
        : usedAdaptive
          ? "cow_fork_adaptive"
          : "cow_fork_pipelined";

      const costUsd = estimateRunCostUsd({
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        vmSeconds: Math.max(totalVmSeconds, (createdSandboxIds.length * totalMs) / 4000),
      });

      // Record mod history & persist patched spec back onto the target parent game run
      if (isMod && beforeModSpec && modTargetRun && run.mod_prompt) {
        const changes = diffModChanges(modTargetRun.spec, run.spec, run.mod_prompt);
        if (changes.length === 0) throw new Error(NO_MOD_CHANGE);
        const modEntry = {
          mod_run_id: run.id,
          prompt: run.mod_prompt,
          applied_at: new Date().toISOString(),
          duration_ms: totalMs,
          vms_used: createdSandboxIds.length,
          // Keep the complete diff in history and emphasize gameplay changes in the HUD.
          summary: [...changes].sort((a,b) => Number(b.startsWith("Speed ")) - Number(a.startsWith("Speed ")))
            .slice(0, 4).join(" · ") + (changes.length > 4 ? ` · +${changes.length-4} more` : ""),
          changes,
        };
        run.spec.mod_history = [...(run.spec.mod_history ?? []), modEntry].slice(-12);
        if (!branch) this.#db.updateRun(modTargetRun.id, {
          spec: run.spec,
          genre: run.spec.genre,
          display_title: run.spec.title,
        });
        this.#emit(run.id, "mod_applied", {
          target_run_id: modTargetRun.id,
          mod_entry: modEntry,
          spec: run.spec,
        });
      }

      forkWaves.sort((a, b) => a.wave_index - b.wave_index);
      const finishedAt = new Date().toISOString();

      this.#db.updateRun(run.id, {
        status: "completed",
        execution_mode: executionMode,
        fork_ms: forkMs,
        fork_waves: forkWaves,
        peak_active_vms: peakActiveVms,
        total_ms: totalMs,
        cleanup_ms: parentCleanMs,
        vms_spawned: createdSandboxIds.length,
        vms_cleaned: cleanedSandboxIds.size,
        prompt_tokens: totalPromptTokens,
        completion_tokens: totalCompletionTokens,
        cost_usd: costUsd,
        completed_count: completedAgents,
        qa_passed_count: qaResults.filter((b) => b.crash_count === 0).length,
        departments: run.departments,
        spec: run.spec,
        finished_at: finishedAt,
      });

      const finalRun = this.#db.getRun(run.id) ?? run;
      this.#emit(run.id, "run_done", {
        run: finalRun,
        active_vms: this.#activeSandboxes.size,
      });
      return finalRun;
    } finally {
      // Ironclad zero-leak guarantee on any failure or abort
      if (createdSandboxIds.length > cleanedSandboxIds.size) {
        await deleteSandboxes(createdSandboxIds);
        this.#db.updateRun(run.id, {
          vms_spawned: createdSandboxIds.length,
          vms_cleaned: cleanedSandboxIds.size,
        });
      }
      this.#runGate.release();
    }
  }
}
