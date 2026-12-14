/**
 * The support assistant's one call to Claude (server only).
 *
 * A thin wrapper around the official SDK (`@anthropic-ai/sdk`, fetch-based,
 * so it runs on the Worker). Everything that decides WHAT is asked lives in
 * `understand.server.ts`; this file decides only HOW it is asked:
 *
 * - **Key and model from the Worker's env.** `ANTHROPIC_API_KEY` is a secret
 *   the owner sets; without it nothing is sent and the scripted engine
 *   answers. `ANTHROPIC_MODEL` overrides the model, default
 *   `claude-haiku-5-5` (the cheapest model, $0.10 / $0.50 per million tokens).
 * - **A chat answer, not an essay.** Effort `low` (the docs' level for chat
 *   and simple high-volume work; thinking stays adaptive and is often
 *   skipped), and a `max_tokens` with room for a little thinking plus a
 *   few-sentence JSON reply. A reply cut off at the cap is not used.
 * - **Never makes the customer wait long.** 8 seconds for the whole call —
 *   one SDK retry at most, and only inside that same budget — then the
 *   scripted answer goes out.
 * - **Stops asking when it keeps failing.** A per-isolate breaker: after a
 *   failure the assistant stays scripted for a while instead of paying the
 *   timeout on every message. A rejected key or request waits longer, since
 *   it will fail the same way until someone changes something.
 * - **Logs counts, never words.** One line per call: model, stop reason,
 *   milliseconds and token usage (input, output, cache read, cache write).
 *   No customer text, no reply text, no key.
 */

import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_MODEL = "claude-haiku-5-5";
/** The whole call, retry included. */
export const TIMEOUT_MS = 8_000;
/** One retry, and only when the first attempt failed fast enough to leave time. */
export const MAX_RETRIES = 1;
/**
 * Thinking counts toward this cap. A few sentences of Arabic plus the JSON
 * around them is a few hundred tokens; the rest is room for low-effort
 * thinking. At $0.50 per million output tokens a full cap costs $0.00075.
 */
export const MAX_TOKENS = 1_500;
export const EFFORT = "low" as const;

/** Short cool-down after a timeout, an overload or a network failure. */
export const COOL_DOWN_MS = 30_000;
/** Long cool-down after a refused key or a request the API rejects as malformed. */
export const HARD_COOL_DOWN_MS = 10 * 60_000;

let coolDownUntil = 0;

/** For tests: forget a tripped breaker. */
export function resetClaudeBreaker(): void {
  coolDownUntil = 0;
}

function trip(ms: number, reason: string): void {
  coolDownUntil = Date.now() + ms;
  console.error(`[support/claude] cool-down ${Math.round(ms / 1000)}s: ${reason}`);
}

function readEnv(name: string): string | undefined {
  const value = typeof process !== "undefined" ? process.env?.[name] : undefined;
  return value && value.trim() ? value.trim() : undefined;
}

export function claudeModel(): string {
  return readEnv("ANTHROPIC_MODEL") ?? DEFAULT_MODEL;
}

export function claudeConfigured(): boolean {
  return Boolean(readEnv("ANTHROPIC_API_KEY"));
}

let cachedClient: { key: string; client: Anthropic } | undefined;

/** One client per isolate and key; a rotated key builds a new one. */
function clientFor(apiKey: string): Anthropic {
  if (cachedClient?.key !== apiKey) {
    cachedClient = {
      key: apiKey,
      client: new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES }),
    };
  }
  return cachedClient.client;
}

export interface ClaudeJsonRequest {
  /** The byte-stable part: instructions and shop facts. Cached. */
  stable: string;
  /** This customer and this message. After the cache breakpoint. */
  turn: string;
  /** JSON schema the reply must follow (structured outputs). */
  schema: Record<string, unknown>;
}

/** Why there is no answer — for tests and the one log line. */
export type ClaudeSkip =
  | "no_key"
  | "cooling_down"
  | "error"
  | "refusal"
  | "max_tokens"
  | "bad_stop"
  | "no_text"
  | "bad_json";

export type ClaudeJsonResult = { ok: true; json: unknown } | { ok: false; skip: ClaudeSkip };

/** The request exactly as sent — exported so a test can check its shape. */
export function buildClaudeRequest(
  request: ClaudeJsonRequest,
  model = claudeModel(),
): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS,
    output_config: {
      effort: EFFORT,
      format: { type: "json_schema", schema: request.schema },
    },
    system: [
      {
        type: "text",
        text: request.stable,
        // Breakpoint at the end of the shared part: every customer reads it.
        cache_control: { type: "ephemeral" },
      },
    ],
    // Ends with the user turn: Claude Haiku 5.5 rejects an assistant prefill.
    messages: [{ role: "user", content: [{ type: "text", text: request.turn }] }],
  };
}

function logUsage(
  model: string,
  ms: number,
  message: Pick<Anthropic.Message, "stop_reason" | "usage">,
): void {
  const usage = message.usage;
  console.log(
    `[support/claude] model=${model} stop=${message.stop_reason ?? "none"} ms=${ms}` +
      ` in=${usage?.input_tokens ?? 0} out=${usage?.output_tokens ?? 0}` +
      ` cache_read=${usage?.cache_read_input_tokens ?? 0}` +
      ` cache_write=${usage?.cache_creation_input_tokens ?? 0}`,
  );
}

/**
 * Ask for one JSON answer. Never throws: every failure is a skip, and the
 * caller falls back to the scripted engine.
 */
export async function askClaudeJson(request: ClaudeJsonRequest): Promise<ClaudeJsonResult> {
  const apiKey = readEnv("ANTHROPIC_API_KEY");
  if (!apiKey) return { ok: false, skip: "no_key" };
  if (Date.now() < coolDownUntil) return { ok: false, skip: "cooling_down" };

  const model = claudeModel();
  const started = Date.now();
  let message: Anthropic.Message;
  try {
    message = await clientFor(apiKey).messages.create(buildClaudeRequest(request, model), {
      // The client's timeout is per attempt; this bounds the retry as well.
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const ms = Date.now() - started;
    if (
      err instanceof Anthropic.AuthenticationError ||
      err instanceof Anthropic.PermissionDeniedError ||
      err instanceof Anthropic.BadRequestError ||
      err instanceof Anthropic.NotFoundError
    ) {
      trip(HARD_COOL_DOWN_MS, `rejected status=${err.status} ms=${ms}`);
    } else if (err instanceof Anthropic.APIError && err.status) {
      // Overloaded, rate-limited or a server error, after the one retry.
      trip(COOL_DOWN_MS, `api status=${err.status} ms=${ms}`);
    } else {
      // Aborted by the time limit, or no response at all (network, DNS).
      trip(COOL_DOWN_MS, `${ms >= TIMEOUT_MS - 50 ? "timeout" : "no response"} ms=${ms}`);
    }
    return { ok: false, skip: "error" };
  }

  logUsage(model, Date.now() - started, message);

  // The stop reason first: a refused or cut-off reply may not match the schema.
  if (message.stop_reason === "refusal") return { ok: false, skip: "refusal" };
  if (message.stop_reason === "max_tokens") return { ok: false, skip: "max_tokens" };
  if (message.stop_reason !== "end_turn") return { ok: false, skip: "bad_stop" };

  // Read by type: the reply can begin with a thinking block.
  const text = (message.content ?? [])
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
  if (!text) return { ok: false, skip: "no_text" };

  try {
    return { ok: true, json: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, skip: "bad_json" };
  }
}
