/**
 * What Boni's server and the box of the owner's plan say to each other (docs/suscripciones.md, D-126): one JSON line
 * per request and one per answer. The box runs Claude Code, signed in by the owner; nothing here can name a tool, a
 * file, an address or an option of it, and nothing that comes back carries who the owner is or what the provider
 * wrote when it refused: a text of the model, numbers and codes of a closed list.
 */

export const DEFAULT_SOCKET = "/run/boni-subscription/subscription.sock";

/** The models of the plan the chat offers, by the id Claude Code takes. The effort is the box's, never asked. */
export const PLAN_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"] as const;
export type PlanModel = (typeof PLAN_MODELS)[number];

/** Its request and its answer, in bytes: a turn's request with its tools is under 1 MB. */
export const MAX_REQUEST_BYTES = 4_000_000;
export const MAX_ANSWER_BYTES = 2_000_000;
/** How long one call may take. */
export const MAX_MS = 300_000;

export type PlanRequest =
  | { id: string; op: "status" }
  | {
      id: string;
      op: "ask";
      model: PlanModel;
      system: string;
      /** The request, as data: the box writes it, so nothing in it reads as an order to Claude Code. */
      input: unknown;
      ms: number;
    };

/** Why it cannot answer now, or why a call gave nothing. */
export const PLAN_CODES = [
  "signed-out",
  "limit",
  "busy",
  "no-model",
  "too-long",
  "max-tokens",
  "refusal",
  "overloaded",
  "server-error",
  "network",
  "timeout",
  "bad-body",
  "invalid",
  "failed",
] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export type PlanAnswer =
  | { id: string; ok: true; ready: true; version: string }
  | { id: string; ok: true; text: string; model: string; input: number; output: number }
  | { id: string; ok: false; error: PlanCode };

const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const ID = /^[a-zA-Z0-9-]{1,64}$/;
const count = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

/** A request as the box takes it; null: not one, with anything it does not know counted as not one. */
export function planRequest(x: unknown): PlanRequest | null {
  if (!isObj(x) || typeof x.id !== "string" || !ID.test(x.id)) return null;
  const only = (...keys: string[]) => Object.keys(x).every((k) => keys.includes(k));
  if (x.op === "status") return only("id", "op") ? { id: x.id, op: "status" } : null;
  if (x.op !== "ask" || !only("id", "op", "model", "system", "input", "ms")) return null;
  const model = PLAN_MODELS.find((m) => m === x.model);
  if (!model || typeof x.system !== "string" || !x.system || x.input === undefined) return null;
  if (!count(x.ms) || x.ms < 1 || x.ms > MAX_MS) return null;
  return { id: x.id, op: "ask", model, system: x.system, input: x.input, ms: x.ms };
}

/** An answer as the server takes it, whatever else the line carried left out; null: not an answer to `id`. */
export function planAnswer(x: unknown, id: string): PlanAnswer | null {
  if (!isObj(x) || x.id !== id) return null;
  if (x.ok === false) {
    const error = PLAN_CODES.find((c) => c === x.error);
    return error ? { id, ok: false, error } : null;
  }
  if (x.ok !== true) return null;
  if (x.ready === true && typeof x.version === "string" && /^[0-9.]{1,20}$/.test(x.version))
    return { id, ok: true, ready: true, version: x.version };
  if (typeof x.text !== "string" || typeof x.model !== "string") return null;
  if (!/^[a-z0-9.-]{1,60}$/.test(x.model) || !count(x.input) || !count(x.output)) return null;
  return { id, ok: true, text: x.text, model: x.model, input: x.input, output: x.output };
}
