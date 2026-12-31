/**
 * When a provider refuses the account (task 133, A-54): the same call goes, once, to another model its owner already
 * admitted, and what comes back says which one answered and why. Only the refusals of the account, by their fixed
 * codes, never any other failure (a cut, a timeout, a limit of requests, an answer that does not fit): those fail as
 * always. Which model may stand in is the caller's to say (`AccountModels`); here there is only the change itself.
 *
 * Every call asks the chosen model first, so it answers again from the first call its provider accepts: nothing is
 * remembered between two calls. The one that stands in has no other behind it: one change per call, never a chain.
 */
import type { CallOptions, ModelProvider, ModelRequest, ModelResponse } from "./providers.ts";

/** The account is refused: its key, its credit or its spending limit (`refusedCode`). */
export const ACCOUNT_REFUSED: ReadonlySet<string> = new Set([
  "bad-key",
  "no-credit",
  "spend-limit",
]);

/** Why a model answered that was not the one chosen: the one that was, and the code its provider refused with. */
export interface Instead {
  of: string;
  why: string;
}
/** Who made a call that another model was chosen for: kept with what failed after it was charged. */
export interface StoodIn {
  provider: string;
  model: string;
  instead: Instead;
}

const codeOf = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c : "";
};
/** The model did answer, or was cut while it did: what went wrong is that answer's, not the provider's. */
const ANSWERED: ReadonlySet<string> = new Set([
  "not-json",
  "bad-answer",
  "bad-body",
  "max-tokens",
  "refusal",
  "too-long",
  "aborted",
]);

/** Who stood in for the chosen model in the call that failed with `e`, when one did. */
export const stoodIn = (e: unknown): StoodIn | undefined =>
  (e as { stoodIn?: StoodIn } | null)?.stoodIn;

/** Sent and given up on, or answered with something nobody can read: it may be charged, and how much is not known. */
const MAY_BE_CHARGED: ReadonlySet<string> = new Set(["aborted", "timeout", "bad-body"]);
type Usage = ModelResponse["usage"];

/** A call that failed and counts in the month's spending (D-109): whose it was and what it cost. */
export interface Counted {
  provider: string;
  model: string;
  instead: Instead | null;
  usage: Usage;
  /** Its provider said what it used; otherwise what was sent is estimated and it has no price. */
  charged: boolean;
}

/**
 * What of a failed call goes in the journal (D-109), the one place that decides it: what its provider said it used,
 * or, when it was given up on (`late`: by whoever asked, for its time), a call with no price. Null: it was refused
 * before it answered, and is charged to nobody. `own`: the model asked, when no other stood in.
 */
export function countOf(
  e: unknown,
  req: ModelRequest,
  own: { provider: string; model: string },
  late = false,
): Counted | null {
  const err = e as { usage?: Partial<Usage>; lost?: StoodIn } | null;
  const by = stoodIn(e) ?? err?.lost;
  const who = {
    provider: by?.provider ?? own.provider,
    model: by?.model ?? own.model,
    instead: by?.instead ?? null,
  };
  const u = err?.usage;
  if (u && Number.isFinite(u.input) && Number.isFinite(u.output))
    return { ...who, usage: u as Usage, charged: true };
  if (!late && !err?.lost && !MAY_BE_CHARGED.has(codeOf(e))) return null;
  const sent = req.system.length + JSON.stringify([req.input, req.chat?.tools ?? []]).length;
  const input = Math.ceil(sent / 4);
  return { ...who, usage: { input, output: 0 }, charged: false };
}

/**
 * `p` (the model `of`), with whoever `next` gives when its provider refuses the account; `next` is asked only then, so
 * it answers with the admitted models of that moment. When none may stand in, or that one is not reached either, the
 * call fails as the first did: that is what has to be put right.
 */
export function withStandby(
  p: ModelProvider,
  of: string,
  next: () => { provider: ModelProvider; model: string } | null,
): ModelProvider {
  return {
    id: p.id,
    privacy: p.privacy,
    model: of,
    ...(p.chats ? { chats: true } : {}),
    async complete(req: ModelRequest, call?: CallOptions): Promise<ModelResponse> {
      try {
        return await p.complete(req, call);
      } catch (e) {
        const why = codeOf(e);
        const other = ACCOUNT_REFUSED.has(why) && !call?.signal?.aborted ? next() : null;
        if (!other) throw e;
        const instead = { of, why };
        try {
          return { ...(await other.provider.complete(req, call)), by: other.provider.id, instead };
        } catch (e2) {
          const own =
            call?.signal?.aborted ||
            ANSWERED.has(codeOf(e2)) ||
            !!(e2 as { usage?: unknown } | null)?.usage;
          const who: StoodIn = { provider: other.provider.id, model: other.model, instead };
          // It did not answer in time: what has to be put right is the first one, and its call counts all the same.
          if (!own && MAY_BE_CHARGED.has(codeOf(e2)) && e instanceof Error)
            throw Object.assign(e, { lost: who });
          if (!own || !(e2 instanceof Error)) throw e;
          throw Object.assign(e2, { stoodIn: who });
        }
      }
    },
  };
}
