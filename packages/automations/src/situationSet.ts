/**
 * «Empezar o acabar una situación» (docs/situaciones.md §4.2, D-180): a step by which one of the owner's automations says
 * that one of his situations begins, for some hours or until something ends it, or that it is over. It is how whatever
 * Boni learns to read tomorrow may tell what he is doing. Which situation, what is done with it and for how long are fixed
 * in the step. What he says with his hand always counts before (the server's situations.ts decides).
 *
 * A situation decides who may interrupt him, so nothing from outside has a say: the step is refused in a run that has read a
 * mail, a web or something else of others, on whatever branch, in one where a model decided the way, and in one that
 * somebody like that started. In a test nothing changes. The rows pass on as they came.
 */
import type { Integrity, Label } from "@boni/entities";
import type { StepRecord } from "./engine.ts";
import type { Step } from "./format.ts";
import { PeopleFault } from "./people.ts";
import { SITUATION_WHEN, type SituationWhen } from "./situation.ts";

export const SITUATION_SET_TYPE = "situationSet";
/** `lasts`: only as it begins. */
export const SITUATION_SET_PARAMS = {
  situation: "situation",
  when: "when",
  lasts: "lasts",
} as const;
/** How long it goes on: until something ends it, or some hours. */
export const SITUATION_LASTS = ["open", "1", "2", "4", "8", "12", "24"] as const;
export const SITUATION_SET_BORN = { when: "began", lasts: "open" } as const;

const HOUR = 60 * 60_000;

/** What came of it: nothing, when his hand had said it, or when what is to be ended was begun by something else. */
export type SituationDone = { did: boolean } | "gone" | "outside";
/** How the step reaches his situations: the server's. Without one it does not run. */
export interface SituationPort {
  /** `outside`: the run read something of others, or it was not him who decided its way: refused. */
  set(of: {
    situation: string;
    when: SituationWhen;
    until: number | null;
    test: boolean;
    outside: boolean;
  }): SituationDone;
}
/**
 * What the step did, kept with it: not which situation, which its document says. `set`: false in a test. `nothing`: it
 * stayed as it was.
 */
export interface SituationSetRecord {
  when: SituationWhen;
  until?: number;
  set: boolean;
  nothing?: true;
}

/** Who may have decided that a situation begins: his hand, his data and what code works out of them. */
const HIS: readonly Integrity[] = ["user", "own", "imported"];

/**
 * Whether a run has read something from outside, by what each of its steps kept, or something not his decided its way:
 * `path`, this step's, or, with `way`, any of theirs.
 */
export function readOutside(
  steps: Readonly<
    Record<string, Pick<StepRecord, "out"> & Partial<Pick<StepRecord, "ask" | "web">>>
  >,
  path: Label | null,
  way = false,
): boolean {
  const decided = (l: Label | null | undefined) => !!l && !HIS.includes(l.integrity);
  if (decided(path)) return true;
  const theirs = (l: Label | null | undefined) => l?.integrity === "external";
  return Object.values(steps).some(
    (s) =>
      !!s.web ||
      !!s.ask?.overheard ||
      !!s.ask?.shared ||
      Object.values(s.out).some((rows) =>
        rows.some(
          (r) =>
            theirs(r.label) ||
            (way ? decided : theirs)(r.path) ||
            Object.values(r.fields ?? {}).some((f) => theirs(f.label)),
        ),
      ),
  );
}

/** Says it through the port, or why it cannot. */
export function setSituation(
  port: SituationPort | undefined,
  step: Step,
  o: { test: boolean; outside: boolean; now: number },
): SituationSetRecord {
  const { situation: key, when: which, lasts } = SITUATION_SET_PARAMS;
  if (!port) throw new PeopleFault("nothing reaches his situations", { code: "situation.none" });
  const id = step.params[key];
  const when = SITUATION_WHEN.find((w) => w === step.params[which]) ?? SITUATION_SET_BORN.when;
  const hours = when === "began" ? Number(step.params[lasts] ?? SITUATION_SET_BORN.lasts) : 0;
  const until = hours > 0 ? o.now + hours * HOUR : null;
  const did = port.set({
    situation: typeof id === "string" ? id : "",
    when,
    until,
    test: o.test,
    outside: o.outside,
  });
  if (did === "gone")
    throw new PeopleFault("the situation is not there", { code: "situation.gone", param: key });
  if (did === "outside")
    throw new PeopleFault("something from outside was read", { code: "situation.outside" });
  return {
    when,
    ...(until === null ? {} : { until }),
    set: !o.test && did.did,
    ...(did.did ? {} : { nothing: true as const }),
  };
}
