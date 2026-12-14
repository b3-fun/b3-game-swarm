import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AgentStatus,
  AgentTaskRecord,
  CompiledGameSpec,
  DepartmentSummary,
  ExecutionMode,
  ForkWaveTelemetry,
  GameGenre,
  GameRunRecord,
  GameRunSummary,
  QaBotResult,
  RunKind,
  RunMode,
  RunStatus,
} from "./types.ts";

export class GameSwarmDB {
  readonly dbPath: string;
  readonly #db: DatabaseSync;
  #closed = false;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec("PRAGMA synchronous = NORMAL;");
    this.#db.exec("PRAGMA foreign_keys = ON;");
    this.#db.exec("PRAGMA busy_timeout = 5000;");
    this.#migrate();
  }

  #migrate(): void {
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'build40',
        parent_run_id TEXT,
        preset_id TEXT,
        prompt TEXT NOT NULL,
        mod_prompt TEXT,
        genre TEXT NOT NULL,
        display_title TEXT NOT NULL,
        swarm_size INTEGER NOT NULL DEFAULT 40,
        mode TEXT NOT NULL DEFAULT 'live',
        execution_mode TEXT NOT NULL DEFAULT 'pending',
        fallback_reason TEXT,
        status TEXT NOT NULL,
        model TEXT NOT NULL,
        parent_sandbox_id TEXT,
        boot_ms REAL,
        seed_ms REAL,
        fork_ms REAL,
        fork_waves_json TEXT NOT NULL DEFAULT '[]',
        peak_active_vms INTEGER NOT NULL DEFAULT 0,
        total_ms REAL,
        cleanup_ms REAL,
        vms_spawned INTEGER NOT NULL DEFAULT 0,
        vms_cleaned INTEGER NOT NULL DEFAULT 0,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        legacy_est_s REAL NOT NULL DEFAULT 260,
        legacy_est_cost_usd REAL NOT NULL DEFAULT 1.45,
        completed_count INTEGER NOT NULL DEFAULT 0,
        qa_passed_count INTEGER NOT NULL DEFAULT 0,
        qa_total_count INTEGER NOT NULL DEFAULT 8,
        departments_json TEXT NOT NULL DEFAULT '[]',
        spec_json TEXT NOT NULL,
        error_message TEXT,
        created_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        agent_index INTEGER NOT NULL,
        dept_id TEXT NOT NULL,
        dept_name TEXT NOT NULL,
        role_id TEXT NOT NULL,
        role_title TEXT NOT NULL,
        wave_index INTEGER NOT NULL DEFAULT 0,
        sandbox_id TEXT,
        status TEXT NOT NULL,
        infer_ms REAL,
        served_model TEXT,
        exec_ms REAL,
        total_ms REAL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        output_summary TEXT,
        payload_json TEXT,
        qa_result_json TEXT,
        sha256 TEXT,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agents_run ON agents(run_id, agent_index);
    `);
    // Older builds remain readable, with no inferred identity for prior runs.
    if (!this.#db.prepare("SELECT 1 FROM pragma_table_info('agents') WHERE name='served_model'").get()) {
      this.#db.exec("ALTER TABLE agents ADD COLUMN served_model TEXT");
    }
  }

  ping(): boolean {
    if (this.#closed) return false;
    try {
      const row = this.#db.prepare("SELECT 1 AS ok").get() as { ok?: number } | undefined;
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  countRuns(): number {
    const row = this.#db.prepare("SELECT COUNT(*) AS cnt FROM runs").get() as { cnt?: number };
    return Number(row?.cnt ?? 0);
  }

  markInterruptedRuns(): number {
    const res = this.#db
      .prepare(
        `UPDATE runs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'Service restarted while build was in progress'),
             finished_at = COALESCE(finished_at, ?)
         WHERE status IN ('queued', 'booting', 'building', 'playtesting')`,
      )
      .run(new Date().toISOString());
    return Number(res.changes ?? 0);
  }

  insertRun(run: GameRunRecord): void {
    this.#db
      .prepare(
        `INSERT INTO runs (
          id, kind, parent_run_id, preset_id, prompt, mod_prompt, genre, display_title,
          swarm_size, mode, execution_mode, fallback_reason, status, model, parent_sandbox_id,
          boot_ms, seed_ms, fork_ms, fork_waves_json, peak_active_vms, total_ms, cleanup_ms,
          vms_spawned, vms_cleaned, prompt_tokens, completion_tokens, cost_usd,
          legacy_est_s, legacy_est_cost_usd, completed_count, qa_passed_count, qa_total_count,
          departments_json, spec_json, error_message, created_at, finished_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?
        )`,
      )
      .run(
        run.id,
        run.kind,
        run.parent_run_id,
        run.preset_id,
        run.prompt,
        run.mod_prompt,
        run.genre,
        run.display_title,
        run.swarm_size,
        run.mode,
        run.execution_mode,
        run.fallback_reason,
        run.status,
        run.model,
        run.parent_sandbox_id,
        run.boot_ms,
        run.seed_ms,
        run.fork_ms,
        JSON.stringify(run.fork_waves),
        run.peak_active_vms,
        run.total_ms,
        run.cleanup_ms,
        run.vms_spawned,
        run.vms_cleaned,
        run.prompt_tokens,
        run.completion_tokens,
        run.cost_usd,
        run.legacy_est_s,
        run.legacy_est_cost_usd,
        run.completed_count,
        run.qa_passed_count,
        run.qa_total_count,
        JSON.stringify(run.departments),
        JSON.stringify(run.spec),
        run.error_message,
        run.created_at,
        run.finished_at,
      );

    const insertAgent = this.#db.prepare(
      `INSERT INTO agents (
        id, run_id, agent_index, dept_id, dept_name, role_id, role_title, wave_index,
        sandbox_id, status, infer_ms, served_model, exec_ms, total_ms, prompt_tokens, completion_tokens,
        output_summary, payload_json, qa_result_json, sha256, error_message, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const agt of run.agents) {
      insertAgent.run(
        agt.id,
        agt.run_id,
        agt.agent_index,
        agt.dept_id,
        agt.dept_name,
        agt.role_id,
        agt.role_title,
        agt.wave_index,
        agt.sandbox_id,
        agt.status,
        agt.infer_ms,
        agt.served_model ?? null,
        agt.exec_ms,
        agt.total_ms,
        agt.prompt_tokens,
        agt.completion_tokens,
        agt.output_summary,
        agt.payload ? JSON.stringify(agt.payload) : null,
        agt.qa_result ? JSON.stringify(agt.qa_result) : null,
        agt.sha256,
        agt.error_message,
        agt.started_at,
        agt.finished_at,
      );
    }
  }

  updateRun(
    runId: string,
    patch: Partial<{
      genre: GameGenre;
      display_title: string;
      execution_mode: ExecutionMode;
      fallback_reason: string | null;
      status: RunStatus;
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
      completed_count: number;
      qa_passed_count: number;
      qa_total_count: number;
      departments: DepartmentSummary[];
      spec: CompiledGameSpec;
      error_message: string | null;
      finished_at: string | null;
    }>,
  ): void {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];

    const mapField = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.genre !== undefined) mapField("genre", patch.genre);
    if (patch.display_title !== undefined) mapField("display_title", patch.display_title);
    if (patch.execution_mode !== undefined) mapField("execution_mode", patch.execution_mode);
    if (patch.fallback_reason !== undefined) mapField("fallback_reason", patch.fallback_reason);
    if (patch.status !== undefined) mapField("status", patch.status);
    if (patch.parent_sandbox_id !== undefined) mapField("parent_sandbox_id", patch.parent_sandbox_id);
    if (patch.boot_ms !== undefined) mapField("boot_ms", patch.boot_ms);
    if (patch.seed_ms !== undefined) mapField("seed_ms", patch.seed_ms);
    if (patch.fork_ms !== undefined) mapField("fork_ms", patch.fork_ms);
    if (patch.fork_waves !== undefined) mapField("fork_waves_json", JSON.stringify(patch.fork_waves));
    if (patch.peak_active_vms !== undefined) mapField("peak_active_vms", patch.peak_active_vms);
    if (patch.total_ms !== undefined) mapField("total_ms", patch.total_ms);
    if (patch.cleanup_ms !== undefined) mapField("cleanup_ms", patch.cleanup_ms);
    if (patch.vms_spawned !== undefined) mapField("vms_spawned", patch.vms_spawned);
    if (patch.vms_cleaned !== undefined) mapField("vms_cleaned", patch.vms_cleaned);
    if (patch.prompt_tokens !== undefined) mapField("prompt_tokens", patch.prompt_tokens);
    if (patch.completion_tokens !== undefined) mapField("completion_tokens", patch.completion_tokens);
    if (patch.cost_usd !== undefined) mapField("cost_usd", patch.cost_usd);
    if (patch.completed_count !== undefined) mapField("completed_count", patch.completed_count);
    if (patch.qa_passed_count !== undefined) mapField("qa_passed_count", patch.qa_passed_count);
    if (patch.qa_total_count !== undefined) mapField("qa_total_count", patch.qa_total_count);
    if (patch.departments !== undefined) mapField("departments_json", JSON.stringify(patch.departments));
    if (patch.spec !== undefined) mapField("spec_json", JSON.stringify(patch.spec));
    if (patch.error_message !== undefined) mapField("error_message", patch.error_message);
    if (patch.finished_at !== undefined) mapField("finished_at", patch.finished_at);

    if (sets.length === 0) return;
    values.push(runId);
    this.#db.prepare(`UPDATE runs SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }

  updateAgent(
    agentId: string,
    patch: Partial<{
      sandbox_id: string | null;
      status: AgentStatus;
      served_model: string;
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
    }>,
  ): void {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const mapField = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.sandbox_id !== undefined) mapField("sandbox_id", patch.sandbox_id);
    if (patch.status !== undefined) mapField("status", patch.status);
    if (patch.served_model !== undefined) mapField("served_model", patch.served_model);
    if (patch.infer_ms !== undefined) mapField("infer_ms", patch.infer_ms);
    if (patch.exec_ms !== undefined) mapField("exec_ms", patch.exec_ms);
    if (patch.total_ms !== undefined) mapField("total_ms", patch.total_ms);
    if (patch.prompt_tokens !== undefined) mapField("prompt_tokens", patch.prompt_tokens);
    if (patch.completion_tokens !== undefined) mapField("completion_tokens", patch.completion_tokens);
    if (patch.output_summary !== undefined) mapField("output_summary", patch.output_summary);
    if (patch.payload !== undefined) {
      mapField("payload_json", patch.payload ? JSON.stringify(patch.payload) : null);
    }
    if (patch.qa_result !== undefined) {
      mapField("qa_result_json", patch.qa_result ? JSON.stringify(patch.qa_result) : null);
    }
    if (patch.sha256 !== undefined) mapField("sha256", patch.sha256);
    if (patch.error_message !== undefined) mapField("error_message", patch.error_message);
    if (patch.started_at !== undefined) mapField("started_at", patch.started_at);
    if (patch.finished_at !== undefined) mapField("finished_at", patch.finished_at);

    if (sets.length === 0) return;
    values.push(agentId);
    this.#db.prepare(`UPDATE agents SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }

  getRun(runId: string): GameRunRecord | null {
    const row = this.#db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;

    const agentRows = this.#db
      .prepare("SELECT * FROM agents WHERE run_id = ? ORDER BY agent_index ASC")
      .all(runId) as Array<Record<string, unknown>>;

    return {
      ...this.#mapRunSummary(row),
      agents: agentRows.map((a) => this.#mapAgent(a)),
    };
  }

  listRuns(limit = 25): GameRunSummary[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = this.#db
      .prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT ?")
      .all(safeLimit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.#mapRunSummary(r));
  }

  deleteRun(runId: string): boolean {
    const res = this.#db.prepare("DELETE FROM runs WHERE id = ?").run(runId);
    return Number(res.changes ?? 0) > 0;
  }

  #mapRunSummary(row: Record<string, unknown>): GameRunSummary {
    return {
      id: String(row.id),
      kind: String(row.kind) as RunKind,
      parent_run_id: row.parent_run_id ? String(row.parent_run_id) : null,
      preset_id: row.preset_id ? String(row.preset_id) : null,
      prompt: String(row.prompt),
      mod_prompt: row.mod_prompt ? String(row.mod_prompt) : null,
      genre: String(row.genre) as GameGenre,
      display_title: String(row.display_title),
      swarm_size: Number(row.swarm_size),
      mode: String(row.mode) as RunMode,
      execution_mode: String(row.execution_mode) as ExecutionMode,
      fallback_reason: row.fallback_reason ? String(row.fallback_reason) : null,
      status: String(row.status) as RunStatus,
      model: String(row.model),
      parent_sandbox_id: row.parent_sandbox_id ? String(row.parent_sandbox_id) : null,
      boot_ms: typeof row.boot_ms === "number" ? row.boot_ms : null,
      seed_ms: typeof row.seed_ms === "number" ? row.seed_ms : null,
      fork_ms: typeof row.fork_ms === "number" ? row.fork_ms : null,
      fork_waves: safeParseJson<ForkWaveTelemetry[]>(row.fork_waves_json, []),
      peak_active_vms: Number(row.peak_active_vms ?? 0),
      total_ms: typeof row.total_ms === "number" ? row.total_ms : null,
      cleanup_ms: typeof row.cleanup_ms === "number" ? row.cleanup_ms : null,
      vms_spawned: Number(row.vms_spawned ?? 0),
      vms_cleaned: Number(row.vms_cleaned ?? 0),
      prompt_tokens: Number(row.prompt_tokens ?? 0),
      completion_tokens: Number(row.completion_tokens ?? 0),
      cost_usd: Number(row.cost_usd ?? 0),
      legacy_est_s: Number(row.legacy_est_s ?? 260),
      legacy_est_cost_usd: Number(row.legacy_est_cost_usd ?? 1.45),
      completed_count: Number(row.completed_count ?? 0),
      qa_passed_count: Number(row.qa_passed_count ?? 0),
      qa_total_count: Number(row.qa_total_count ?? 8),
      departments: safeParseJson<DepartmentSummary[]>(row.departments_json, []),
      spec: safeParseJson<CompiledGameSpec>(row.spec_json, {} as CompiledGameSpec),
      error_message: row.error_message ? String(row.error_message) : null,
      created_at: String(row.created_at),
      finished_at: row.finished_at ? String(row.finished_at) : null,
    };
  }

  #mapAgent(row: Record<string, unknown>): AgentTaskRecord {
    return {
      id: String(row.id),
      run_id: String(row.run_id),
      agent_index: Number(row.agent_index),
      dept_id: String(row.dept_id) as AgentTaskRecord["dept_id"],
      dept_name: String(row.dept_name),
      role_id: String(row.role_id),
      role_title: String(row.role_title),
      wave_index: Number(row.wave_index ?? 0),
      sandbox_id: row.sandbox_id ? String(row.sandbox_id) : null,
      status: String(row.status) as AgentStatus,
      served_model: typeof row.served_model === "string" ? row.served_model : undefined,
      infer_ms: typeof row.infer_ms === "number" ? row.infer_ms : null,
      exec_ms: typeof row.exec_ms === "number" ? row.exec_ms : null,
      total_ms: typeof row.total_ms === "number" ? row.total_ms : null,
      prompt_tokens: Number(row.prompt_tokens ?? 0),
      completion_tokens: Number(row.completion_tokens ?? 0),
      output_summary: row.output_summary ? String(row.output_summary) : null,
      payload: safeParseJson<Record<string, unknown> | null>(row.payload_json, null),
      qa_result: safeParseJson<QaBotResult | null>(row.qa_result_json, null),
      sha256: row.sha256 ? String(row.sha256) : null,
      error_message: row.error_message ? String(row.error_message) : null,
      started_at: row.started_at ? String(row.started_at) : null,
      finished_at: row.finished_at ? String(row.finished_at) : null,
    };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
