import { B3IQ, B3IQError, type ClientOptions, parseServerTiming as parseTimingHeader, type ServerTiming } from "@b3iq/sdk";
import type { AppConfig } from "./config.ts";
import type { ServerTimingPhase } from "./types.ts";

export { B3IQError };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface SandboxInfo {
  id: string;
  status: string;
  forkable?: boolean;
  metadata?: Record<string, string> | null;
}

export interface CreateSandboxParams {
  template: string;
  vcpu: number;
  memory_mib: number;
  timeout_s: number;
  forkable?: boolean;
  egress: { mode: "deny" | "public" | "allowlist"; allow?: string[] };
  metadata?: Record<string, string>;
}

export interface ForkSandboxResult {
  sandboxes: SandboxInfo[];
  server_timing: ServerTimingPhase[];
  duration_ms: number;
}

export interface ExecCommandOptions {
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ExecCommandResult {
  exit_code: number | null;
  signal: string | null;
  timed_out: boolean;
  stdout: string;
  stderr: string;
  duration_ms: number;
}

export interface ChatCompletionParams {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  max_tokens?: number;
  onProgress?: (characters: number, lines: number) => void;
  signal?: AbortSignal;
}

// Save only public model identifiers, never a raw response or gateway metadata.
function modelId(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._/:+-]{0,127}$/.test(value)
    && !/^(?:b3os|b3iq)\/default$/.test(value) ? value : undefined;
}

export interface ChatCompletionResult {
  served_model?: string;
  content: string;
  duration_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  model: string;
}

/** What the studio needs from B3IQ. `DemoB3IQClient` implements it offline; `HttpB3IQClient` with `@b3iq/sdk`. */
export interface B3IQClient {
  createSandbox(
    params: CreateSandboxParams,
    signal?: AbortSignal,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }>;
  writeFile(sandboxId: string, filePath: string, content: string, signal?: AbortSignal): Promise<void>;
  forkSandbox(
    sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ForkSandboxResult>;
  execCommand(sandboxId: string, cmd: string[], options: ExecCommandOptions): Promise<ExecCommandResult>;
  deleteSandbox(sandboxId: string): Promise<void>;
  chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult>;
}

export function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Server-Timing phases in header order, `total` included, as the fork telemetry shows them. */
export function parseServerTiming(header: string | null): ServerTimingPhase[] {
  return timingPhases(parseTimingHeader(header));
}

function timingPhases(timing: ServerTiming): ServerTimingPhase[] {
  return timing.entries
    .filter((entry) => entry.name === "total" || entry.name in timing.phases)
    .map((entry) => ({ name: entry.name, dur_ms: roundMs(entry.dur) }));
}

/**
 * Estimates real metered USD cost on B3IQ:
 * - Co-located inference (`b3os/default`, Qwen 3.5 9B FP8): $0.10 / 1M input, $0.30 / 1M output
 * - Firecracker microVM compute (1 vCPU / 512 MiB): ~$0.000015 / active VM-second
 */
export function estimateRunCostUsd(params: {
  promptTokens: number;
  completionTokens: number;
  vmSeconds: number;
}): number {
  const inputCost = (Math.max(0, params.promptTokens) / 1_000_000) * 0.1;
  const outputCost = (Math.max(0, params.completionTokens) / 1_000_000) * 0.3;
  const computeCost = Math.max(0, params.vmSeconds) * 0.000015;
  return Math.round((inputCost + outputCost + computeCost) * 1_000_000) / 1_000_000;
}

/**
 * One time limit for a whole call, retries included, joined with the caller's signal. As `timeoutMs` it also
 * replaces the SDK's own limit on a single attempt, which is shorter for some calls.
 */
function within(timeoutMs: number, signal?: AbortSignal): { signal: AbortSignal; timeoutMs: number } {
  const timeout = AbortSignal.timeout(timeoutMs);
  return { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, timeoutMs };
}

export class HttpB3IQClient implements B3IQClient {
  readonly #b3iq: B3IQ;
  readonly #inferTimeoutMs: number;

  /**
   * With no options the SDK finds its own way: the node's in-sandbox API when this runs as a deployed service
   * (no key; the service's `uses:` grant decides what it may call), else https://api.b3iq.org with `B3IQ_API_KEY`.
   */
  constructor(config: Pick<AppConfig, "inferTimeoutMs">, options: ClientOptions = {}) {
    this.#b3iq = new B3IQ(options);
    this.#inferTimeoutMs = config.inferTimeoutMs;
  }

  async createSandbox(
    params: CreateSandboxParams,
    signal?: AbortSignal,
  ): Promise<{ sandbox: SandboxInfo; duration_ms: number }> {
    const started = performance.now();
    const sandbox = await this.#b3iq.sandboxes.createSandbox({ ...params, on_idle: "stop" }, within(45_000, signal));
    return { sandbox, duration_ms: roundMs(performance.now() - started) };
  }

  async writeFile(sandboxId: string, filePath: string, content: string, signal?: AbortSignal): Promise<void> {
    await this.#b3iq.sandboxes.writeFile(sandboxId, { path: filePath, mkdir: true }, content, within(20_000, signal));
  }

  async forkSandbox(
    sandboxId: string,
    count: number,
    metadata?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ForkSandboxResult> {
    const started = performance.now();
    const { data: forks, response } = await this.#b3iq.sandboxes
      // Asked once: past the org's sandbox limit a retry gets the same refusal, and the app splits the batch instead.
      .forkSandbox(sandboxId, { count, metadata }, { ...within(30_000, signal), maxRetries: 0 })
      .withResponse();
    if (forks.data.length !== count) {
      throw new B3IQError({
        status: 502,
        code: "invalid_fork_response",
        detail: `Expected ${count} forked sandboxes, received ${forks.data.length}`,
      });
    }
    return {
      sandboxes: forks.data,
      server_timing: timingPhases(response.timing),
      duration_ms: roundMs(performance.now() - started),
    };
  }

  async execCommand(sandboxId: string, cmd: string[], options: ExecCommandOptions): Promise<ExecCommandResult> {
    const result = await this.#b3iq.sandboxes.exec(
      sandboxId,
      { cmd, cwd: options.cwd, timeout_ms: options.timeoutMs },
      within(options.timeoutMs + 10_000, options.signal),
    );
    return { ...result, duration_ms: roundMs(result.duration_ms) };
  }

  async deleteSandbox(sandboxId: string): Promise<void> {
    try {
      await this.#b3iq.sandboxes.deleteSandbox(sandboxId, within(15_000));
    } catch (err) {
      if (!(err instanceof B3IQError && err.status === 404)) throw err;
    }
  }

  /** With `onProgress` the completion is streamed, and each piece of text reports the size of the draft so far. */
  async chatCompletion(params: ChatCompletionParams): Promise<ChatCompletionResult> {
    const started = performance.now();
    const request = {
      model: params.model,
      messages: params.messages,
      temperature: params.temperature,
      max_tokens: params.max_tokens ?? 130,
    };
    // The callers decide when a refused completion is sent again, so the SDK sends each one once.
    const limit = { ...within(this.#inferTimeoutMs, params.signal), maxRetries: 0 };

    if (params.onProgress) {
      // Do not expose token text, reasoning or source before validation. Only
      // aggregate sizes from the content channel are suitable for a public log.
      const chunks = this.#b3iq.infer.createChatCompletion(
        { ...request, stream: true },
        { ...limit, idleTimeoutMs: this.#inferTimeoutMs },
      );
      let servedModel: string | undefined;
      let content = "", promptTokens = 0, completionTokens = 0;
      for await (const part of chunks) {
        // A stream that fails after it started ends with an event that holds an error in place of a chunk.
        const failure = (part as { error?: { code?: unknown } }).error;
        if (failure) {
          // Never automatically replay work once the model has streamed text.
          const code = !content && typeof failure.code === "string" ? failure.code : "stream_interrupted";
          throw new B3IQError({ status: 502, code, detail: "Inference stream interrupted" });
        }
        servedModel ??= modelId(part.model);
        const delta = part.choices[0]?.delta.content;
        if (delta) {
          content += delta;
          if (content.length > 65536) throw new Error("Inference output too long");
          params.onProgress(content.length, content.split("\n").length);
        }
        promptTokens = part.usage?.prompt_tokens ?? promptTokens;
        completionTokens = part.usage?.completion_tokens ?? completionTokens;
      }
      if (!content.trim()) {
        throw new B3IQError({ status: 502, code: "empty_completion", detail: "Inference returned no game" });
      }
      return {
        content,
        model: servedModel || params.model,
        served_model: servedModel,
        duration_ms: roundMs(performance.now() - started),
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
      };
    }

    const { data, response } = await this.#b3iq.infer.createChatCompletion(request, limit).withResponse();
    const content = data.choices[0]?.message.content ?? "";
    if (!content.trim()) {
      throw new B3IQError({
        status: 502,
        code: "empty_completion",
        detail: "Inference endpoint returned empty message content",
      });
    }

    const servedModel = modelId(response.headers.get("x-b3os-model")) || modelId(data.model);
    return {
      content,
      duration_ms: roundMs(performance.now() - started),
      prompt_tokens: data.usage?.prompt_tokens ?? 0,
      completion_tokens: data.usage?.completion_tokens ?? 0,
      model: servedModel || params.model,
      served_model: servedModel,
    };
  }
}
