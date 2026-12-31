/**
 * What the editor says of Boni's own steps (docs/automatizaciones.md AU-127): the cap a piece keeps in its code, said in
 * its panel and never changed there, and the pieces of an automation that is not Boni's (a copy of one of them, or a
 * step pasted from it), which only work in the one they come from (A-19). What each piece lets change is its rows
 * (panel.ts), as every step's.
 */
import {
  type Automation,
  BONI_LIMITS,
  BONI_TRIGGERS,
  boniOutOfRange,
  boniOwner,
  MAIL_REPLY_TYPE,
  type Problem,
  REVIEW_CAP,
} from "@boni/automations";
import type { T } from "../i18n.ts";
import { capWords } from "./mail.ts";

/**
 * The cap in the code of a step of Boni's, in words, or null for a step with none (AU-127, AU-253). `own`: the
 * automation is Boni's, whose «Llega un correo» also keeps a queue.
 */
export function capOf(t: T, type: string, own: boolean): string | null {
  if (type === BONI_TRIGGERS.mail) return capWords(t, own);
  if (type === MAIL_REPLY_TYPE) return t("auto.boni.capReplies", { n: BONI_LIMITS.repliesPerDay });
  if (type === BONI_TRIGGERS.spending) return t("auto.boni.capNotice");
  if (type === "boni.guideMeasure") return t("auto.boni.capMeasure", { n: REVIEW_CAP.perDay });
  if (type === "boni.guideSuggest") return t("auto.boni.capSuggest");
  return null;
}

/**
 * The steps of an automation of his that only work in one of Boni's, by step, as the problem validation gives them when
 * he publishes: a copy says it at once (AU-127), without waiting for that.
 */
export function strayPieces(draft: Automation): ReadonlyMap<string, readonly Problem[]> {
  const by = new Map<string, readonly Problem[]>();
  for (const s of draft.steps)
    if (boniOwner(s.type))
      by.set(s.id, [
        { code: "step.unknownType", severity: "error", step: s.id, detail: { type: s.type } },
      ]);
  return by;
}

/** What the editor marks of Boni's steps as it is drawn: in Boni's own a number out of its range; in a copy, every piece. */
export function boniProblems(
  draft: Automation,
  own: boolean,
): ReadonlyMap<string, readonly Problem[]> {
  if (!own) return strayPieces(draft);
  const out = draft.steps.map((s) => [s.id, boniOutOfRange(s)] as const);
  return new Map(out.filter(([, ps]) => ps.length > 0));
}

/** What the notice of «Duplicar» says of the pieces the copy cannot use, or null when it has none. */
export function copyLoses(t: T, copy: Automation): string | null {
  const n = strayPieces(copy).size;
  return n === 0 ? null : n === 1 ? t("auto.boni.copyLosesOne") : t("auto.boni.copyLoses", { n });
}
