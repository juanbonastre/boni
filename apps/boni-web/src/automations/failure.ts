/**
 * Which failure a step that failed is said by (A-34, task 189), in the editor's «Probar» and in «Ejecuciones» alike:
 * JavaScript's (`why`), a «Preguntar»'s (`people`), an AI step's (`ai`), a web's (`web`), one of Boni's pieces («Lectora»: its code in
 * the message, `boni: <code>`), else the step's own. A call the model's provider refused says why and, for its key,
 * whose: the account's own («Modelos») or the server's. Only fixed codes are read; a text of outside never is.
 */
import type {
  AiFailure,
  CodeFailure,
  PeopleFailure,
  StepError,
  StepFailure,
  WebFailure,
} from "@boni/automations";

export type SaidFailure = StepFailure | CodeFailure | PeopleFailure | AiFailure | WebFailure;

/**
 * Why a model call was not answered, each said in its own words (`auto.failure.ai.refused.<why>`): the port's own
 * (budget, model, key, the day's cap) and the provider's refusals the server names (`refusedCode`, and whose key with
 * `-account` or `-server`). Any other code is `other`, said with the code itself.
 */
export const MODEL_REFUSALS = [
  "budget",
  "daily-cap",
  "no-model",
  "no-key",
  "model-bad-key",
  "model-bad-key-account",
  "model-bad-key-server",
  "model-no-credit",
  "model-no-credit-account",
  "model-no-credit-server",
  "model-spend-limit",
  "model-spend-limit-account",
  "model-spend-limit-server",
  "model-rate-limit",
  "model-bad-answer",
  "model-max-tokens",
  "model-refusal",
  "other",
] as const;

/** A code as the server writes one: short, lower-case, fixed. Anything else is not painted. */
const CODE = /^[a-z0-9.-]{1,40}$/;
/** A Boni piece's fault, as the server's `BoniFault` writes it (`boniFault.ts`): `boni: <code>`. */
const BONI = /^boni: ([a-z0-9.-]{1,40})$/;
/** The codes of a Boni piece that are a model call not answered: said as an AI step's refusal is. */
const REFUSAL = /^(?:model-[a-z0-9-]+|budget|daily-cap|no-model|no-key|timeout)$/;

/** A refusal's `why` as the screen has words for it: a known one, or `other` with the code itself. */
function refusal(why: unknown, rest?: Omit<AiFailure, "code" | "detail">): AiFailure {
  const known = (MODEL_REFUSALS as readonly unknown[]).includes(why) && why !== "other";
  if (known) return { ...rest, code: "ai.refused", detail: { why: why as string } };
  return typeof why === "string" && CODE.test(why)
    ? { ...rest, code: "ai.refused", detail: { why: "other", code: why } }
    : { ...rest, code: "ai.refused" };
}

/** The failure a step's error is said by; null without an error. */
export function stepFailure(e: StepError | null | undefined): SaidFailure | null {
  if (!e) return null;
  if (e.why) return e.why;
  if (e.people) return e.people;
  if (e.web) return e.web;
  if (e.ai) {
    if (e.ai.code !== "ai.refused") return e.ai;
    const { code: _, detail, ...rest } = e.ai;
    return refusal(detail?.why, rest);
  }
  const boni =
    (e.failure?.code ?? "other") === "other" ? BONI.exec(e.message ?? "")?.[1] : undefined;
  if (boni)
    return REFUSAL.test(boni) ? refusal(boni) : { code: "other", detail: { code: `boni.${boni}` } };
  return e.failure ?? { code: "other" };
}

/** A refusal's code, the chat's `run-failed:<why>` (task 189), as the failure it is said by. */
export const refusalFailure = (why: string): AiFailure => refusal(why);
