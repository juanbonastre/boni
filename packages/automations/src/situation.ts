/**
 * «Cuando empieza o acaba una situación» (docs/llamadas.md §12, D-127): one of the owner's situations, as he named it («En
 * el coche»), begins or ends on the days he says, between two hours, the first time of each day. What tells of a
 * situation (a device of his, the server) is no business of a document's: it names it by its id alone.
 */
import type { Automation, Step } from "./format.ts";

export const SITUATION_TYPE = "situation";
/** `days`: absent or empty, every day. `from`, `to`: "HH:MM", in the account's zone; it ends the same day it begins. */
export const SITUATION_PARAMS = {
  situation: "situation",
  when: "when",
  days: "days",
  from: "from",
  to: "to",
  /** Another one that has to go on then, or have gone on until just before (D-179). */
  only: "only",
} as const;
export const SITUATION_WHEN = ["began", "ended"] as const;
export type SituationWhen = (typeof SITUATION_WHEN)[number];
export const SITUATION_BORN = { when: "began", from: "09:00", to: "21:00" } as const;

const textOf = (s: Pick<Step, "params">, key: keyof typeof SITUATION_BORN): string => {
  const v = s.params[SITUATION_PARAMS[key]];
  return typeof v === "string" ? v : SITUATION_BORN[key];
};

/** The situation a trigger waits for, and whether for its beginning or its end; null for any other step. */
export function situationOf(
  s: Pick<Step, "type" | "params">,
): { id: string; when: SituationWhen } | null {
  const id = s.params[SITUATION_PARAMS.situation];
  if (s.type !== SITUATION_TYPE || typeof id !== "string" || !id) return null;
  return { id, when: textOf(s, "when") === "ended" ? "ended" : "began" };
}

/** The situation without which a trigger does not start («Solo si también está en curso»); null for any other step. */
export function onlyOf(s: Pick<Step, "type" | "params">): string | null {
  const id = s.params[SITUATION_PARAMS.only];
  return s.type === SITUATION_TYPE && typeof id === "string" && id ? id : null;
}
/** Every situation that decides whether a trigger starts. */
export const situationsIn = (s: Pick<Step, "type" | "params">): string[] =>
  [situationOf(s)?.id, onlyOf(s)].flatMap((id) => id ?? []);

/** The hours of a step whose end is not after its start: it would never begin. */
export const situationHoursWrong = (s: Pick<Step, "params">): boolean =>
  textOf(s, "to") <= textOf(s, "from");

/** The triggers of a document that start as that happens, on that day (`SCHEDULE_DAYS`' word) at that hour ("HH:MM"). */
export const situationStarts = (
  a: Pick<Automation, "steps">,
  at: { id: string; when: SituationWhen; day: string; hour: string },
): Step[] =>
  a.steps.filter((s) => {
    const of = situationOf(s);
    if (of?.id !== at.id || of.when !== at.when) return false;
    const days = s.params[SITUATION_PARAMS.days];
    return (
      (!Array.isArray(days) || !days.length || days.includes(at.day)) &&
      at.hour >= textOf(s, "from") &&
      at.hour < textOf(s, "to")
    );
  });
