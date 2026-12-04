/**
 * Which review «Revisar instrucciones» is running in a store (AU-211, part 2b): the mail's, or an «Agente»'s, whose
 * pieces («Tus decisiones», «Medir repitiendo», «Sugerencia», in mail.ts) read what this holds while its run lasts.
 * Alone in a module that imports no code, so the mail's code and agentReview.ts do not import each other. One review at
 * a time per store: each side starts only when the other is not under way.
 */

import type { Label } from "@boni/entities";

/** An «Agente»'s review under way: what its pieces give and do. */
export interface AgentReviewCtx {
  /** The cases he corrected or rejected, one per line, as the «Revisora» reads them: outside text. */
  lines: string;
  /** Their label: from outside, as what the step read and a model wrote. */
  label: Label;
  /**
   * The reader's options, which it asks for: the names of the step's collections. Sender rules are the mail's: for an
   * «Agente» the prompt asks for none, and none it gives is used.
   */
  options: string[];
  /** How many of his decisions the review looks at. */
  decisions: number;
  /**
   * The «Revisora»'s text measured against the published one, over up to `cases` of his cases; null when code
   * refused it (none, the same, or one that copies the cases), and nothing was measured. Past the reviewer's cap it
   * throws: half a measure would compare unlike things.
   */
  measure(
    text: string | null,
    cases?: number,
  ): Promise<{ before: number; after: number; total: number } | null>;
  /** What was measured: the text and its counts. */
  measured?: { text: string; before: number; after: number; total: number };
  /** «Sugerencia» chose it: it gets more of his cases right. */
  chosen?: boolean;
}

const agents = new WeakMap<object, AgentReviewCtx>();
const mails = new WeakSet<object>();

/** The «Agente»'s review under way in `store`, or null. */
export const agentReviewOf = (store: object): AgentReviewCtx | null => agents.get(store) ?? null;

/** Sets (or, with null, clears) the «Agente»'s review under way in `store`. */
export function setAgentReview(store: object, ctx: AgentReviewCtx | null): void {
  if (ctx) agents.set(store, ctx);
  else agents.delete(store);
}

/** Whether the mail's review is running «Revisar instrucciones» in `store`. */
export const mailReviewing = (store: object): boolean => mails.has(store);

/** Marks the mail's review as running (or no longer) in `store`. */
export function setMailReviewing(store: object, on: boolean): void {
  if (on) mails.add(store);
  else mails.delete(store);
}
