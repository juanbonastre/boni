/**
 * «Llamada», one more «Por dónde» of a «Preguntar» (docs/llamadas.md, D-127): Boni rings the owner's phone and asks aloud.
 * What a document must be for that, read by validation, the editor and the server: only an hour of his, a situation of his or his
 * own hand starts it, so nothing from outside, no other automation and no assistant makes the phone ring; and what it says aloud
 * is text fixed in the step, so nothing from outside is said either.
 */

import { isTrigger } from "./catalogue.ts";
import type { Automation, Step } from "./format.ts";
import { START_FROM } from "./pageShow.ts";
import type { ParamValue } from "./paramValue.ts";
import { isExpr } from "./paramValue.ts";
import { ASK_PARAMS, ASK_TYPE, type AskAnswer, viaOf } from "./people.ts";
import { SITUATION_TYPE } from "./situation.ts";

/** What can be answered by voice to a question asked aloud. */
export const CALL_ANSWERS = ["yesNo", "one", "text"] as const satisfies readonly AskAnswer[];
/**
 * `options`: more are not remembered when they are heard. `name`: what the phone shows before it is answered. `spoken`:
 * what he says at once, a minute and a half of it (the phone cuts it there, CallTalk.kt).
 */
export const RING_LIMITS = { options: 5, name: 40, question: 300, spoken: 2000 } as const;

export const asksByCall = (s: Pick<Step, "type" | "params">): boolean =>
  s.type === ASK_TYPE && viaOf("ask", s.params[ASK_PARAMS.via]).includes("call");

/** Whether a trigger may end in a call: «Programada», «Cuando empieza o acaba una situación», or his own hand with nobody else in «La pueden iniciar». */
const mayRing = (s: Step): boolean => {
  const from = s.params[START_FROM];
  return (
    s.type === "schedule" ||
    s.type === SITUATION_TYPE ||
    (s.type === "manual" && !(Array.isArray(from) && from.length))
  );
};

/** The first trigger that may not end in a call, whether it reaches it or not: an arrow is drawn in a moment. */
export const notRinging = (a: Pick<Automation, "steps">): Step | undefined =>
  a.steps.filter((s) => isTrigger(s) && !mayRing(s)).sort((x, y) => (x.id < y.id ? -1 : 1))[0];

/** What a call cannot be started by, say or be answered with. */
export type CallFault =
  | { code: "call.start"; param: string; detail: { name: string } }
  | { code: "call.fixed" | "call.long"; param: string }
  | { code: "call.answer" | "call.once" | "call.personal"; param: string }
  | { code: "call.options"; param: string; detail: { max: number } };

/** What keeps «Llamada» from going with the rest of the document, for validation and the step's panel; none without it. */
export function callFaults(a: Pick<Automation, "steps">, s: Step): CallFault[] {
  if (!asksByCall(s)) return [];
  const out: CallFault[] = [];
  const other = notRinging(a);
  if (other) out.push({ code: "call.start", param: ASK_PARAMS.via, detail: { name: other.name } });
  const p = s.params;
  const loose = (v: ParamValue | undefined): boolean =>
    v !== undefined && (isExpr(v) || (Array.isArray(v) && v.some((x) => loose(x))));
  const { question, options, callName, answer, mode, personal } = ASK_PARAMS;
  for (const param of [question, options, callName])
    if (loose(p[param])) out.push({ code: "call.fixed", param });
  const long = (param: string, max: number) => {
    const v = p[param];
    if (typeof v === "string" && Array.from(v).length > max) out.push({ code: "call.long", param });
  };
  long(question, RING_LIMITS.question);
  long(callName, RING_LIMITS.name);
  const how = p[answer] ?? "yesNo";
  if (!(CALL_ANSWERS as readonly unknown[]).includes(how))
    out.push({ code: "call.answer", param: answer });
  if (how === "one" && Array.isArray(p[options]) && p[options].length > RING_LIMITS.options)
    out.push({ code: "call.options", param: options, detail: { max: RING_LIMITS.options } });
  if (p[mode] === "perRow") out.push({ code: "call.once", param: mode });
  if (p[personal] === true) out.push({ code: "call.personal", param: personal });
  return out;
}
