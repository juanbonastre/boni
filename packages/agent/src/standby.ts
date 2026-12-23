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
          if (!own || !(e2 instanceof Error)) throw e;
          const who: StoodIn = { provider: other.provider.id, model: other.model, instead };
          throw Object.assign(e2, { stoodIn: who });
        }
      }
    },
  };
}
