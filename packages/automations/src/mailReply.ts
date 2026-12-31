/**
 * «Preparar respuesta» (docs/internet.md IN-25, D-157): what a document must be for it, read by validation and the editor.
 * The mail it answers is the one that started the run, so nothing but «Llega un correo» may start it.
 */
import { BONI_LIMITS, BONI_PARAMS, BONI_TRIGGERS, MAIL_REPLY_TYPE } from "./boni.ts";
import { isTrigger } from "./catalogue.ts";
import type { Automation, Step } from "./format.ts";

export type MailReplyFault =
  | { code: "mailReply.start"; param: string; detail: { name: string } }
  | { code: "mailReply.long"; param: string; detail: { max: number } };

/** What keeps the step from working in this document; none for any other step. */
export function mailReplyFaults(a: Pick<Automation, "steps">, s: Step): MailReplyFault[] {
  if (s.type !== MAIL_REPLY_TYPE) return [];
  const param = BONI_PARAMS.say;
  const out: MailReplyFault[] = [];
  // Whether it reaches the step or not: an arrow is drawn in a moment.
  const other = a.steps
    .filter((x) => isTrigger(x) && x.type !== BONI_TRIGGERS.mail)
    .sort((x, y) => (x.id < y.id ? -1 : 1))[0];
  if (other) out.push({ code: "mailReply.start", param, detail: { name: other.name } });
  const say = s.params[param];
  if (typeof say === "string" && say.length > BONI_LIMITS.say)
    out.push({ code: "mailReply.long", param, detail: { max: BONI_LIMITS.say } });
  return out;
}
