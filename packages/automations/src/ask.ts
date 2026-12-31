/**
 * «Pedir a Boni» in the editor (docs/automatizaciones.md §5.8, AU-141), as pure functions: what a model answers is an
 * edit of the draft and never a whole document (`readEdit`), code applies it (`edited`), the difference is listed step
 * by step (`changesOf`) and the person takes the ones he wants (`taken`). Nothing here saves or calls a model.
 *
 * An edit and not a document for two reasons: a step the edit does not name stays exactly as it was, so a model cannot
 * change by carelessness what was not asked, and a long draft does not have to be written again to change one step.
 */

import { AGENT_PARAMS } from "./agent.ts";
import { keepOwnModels, READER_PARAMS } from "./ai.ts";
import {
  type Arrow,
  type Automation,
  FORMAT,
  MAIN,
  parseAutomation,
  renameStep,
  type Step,
} from "./format.ts";
import { FormatError } from "./formatError.ts";
import { OFFERED } from "./offered.ts";
import { ASK_PARAMS, ASK_TYPE } from "./people.ts";
import { type Problem, validate } from "./validate.ts";
import { type AutomationDiff, diffAutomations, type StepDiff } from "./versions.ts";
import { lowerYes } from "./writes.ts";

// ---------------------------------------------------------------- what the model answers

/** What a model may answer: whole steps (new, or in place of the one with that id), ids to take out, and arrows. */
export interface AutomationEdit {
  steps: Step[];
  remove: string[];
  arrows: { add: Arrow[]; remove: Arrow[] };
  /** Why it cannot be done, in one sentence for the person; null when it can. */
  cannot: string | null;
}

export type Read<T> = { ok: true; value: T } | { ok: false; problems: string[] };

/** The longest «no puedo» shown, in characters: a sentence, not an essay. */
export const CANNOT_MAX = 300;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** An arrow as a model writes it: `"s1"` for the main output or input, or the whole shape. */
const arrowIn = (v: unknown): unknown => {
  if (!isObject(v)) return v;
  const end = (e: unknown, side: "output" | "input") =>
    typeof e === "string"
      ? { step: e, [side]: MAIN }
      : isObject(e) && e[side] === undefined
        ? { ...e, [side]: MAIN }
        : e;
  return { ...v, from: end(v.from, "output"), to: end(v.to, "input") };
};

/** The model's answer read with the format's own reader: the edit, or what is wrong by its path in the answer. */
export function readEdit(v: unknown): Read<AutomationEdit> {
  if (!isObject(v)) return { ok: false, problems: ["answer: not an object"] };
  const problems: string[] = [];
  const unknown = Object.keys(v).filter(
    (k) => !["steps", "remove", "arrows", "cannot"].includes(k),
  );
  for (const k of unknown.slice(0, 5)) problems.push(`${k.slice(0, 40)}: not a key of the answer`);
  const cannot =
    typeof v.cannot === "string" && v.cannot.trim() ? v.cannot.trim().slice(0, CANNOT_MAX) : null;
  if (v.cannot !== undefined && v.cannot !== null && typeof v.cannot !== "string")
    problems.push("cannot: not a text");
  const remove = v.remove ?? [];
  if (!Array.isArray(remove) || remove.some((x) => typeof x !== "string"))
    problems.push("remove: not a list of step ids");
  const arrows = v.arrows ?? {};
  if (!isObject(arrows) || Object.keys(arrows).some((k) => k !== "add" && k !== "remove"))
    problems.push("arrows: not {add, remove}");
  const read = (steps: unknown, list: unknown, where: string) => {
    try {
      return parseAutomation({
        format: FORMAT,
        id: "",
        version: 0,
        name: "",
        steps,
        arrows: Array.isArray(list) ? list.map(arrowIn) : list,
        settings: {},
      });
    } catch (e) {
      if (!(e instanceof FormatError)) throw e;
      problems.push(where ? e.message.replace(/^arrows/, () => `arrows.${where}`) : e.message);
      return null;
    }
  };
  const lists = isObject(arrows) ? arrows : {};
  const added = read(v.steps ?? [], lists.add ?? [], "add");
  const gone = read([], lists.remove ?? [], "remove");
  if (problems.length || !added || !gone) return { ok: false, problems };
  return {
    ok: true,
    value: {
      steps: added.steps,
      remove: remove as string[],
      arrows: { add: added.arrows, remove: gone.arrows },
      cannot,
    },
  };
}

const keyOf = (r: Arrow) => JSON.stringify([r.from.step, r.from.output, r.to.step, r.to.input]);

/**
 * What no model is told of nor writes in a step: its «Modelo» (AU-243), its «Ejemplos», which hold values of his rows
 * (D-112, D-118), and what lets a call ring in a situation of his, which is his alone to say (D-171).
 */
export const ONLY_HIS: readonly string[] = [
  READER_PARAMS.model,
  AGENT_PARAMS.examples,
  ASK_PARAMS.callDuring,
];
const paramsOf = (s: Step, his: boolean) =>
  Object.fromEntries(Object.entries(s.params).filter(([k]) => ONLY_HIS.includes(k) === his));

/** A step without what is only his (`ONLY_HIS`). */
export const withoutHis = (s: Step): Step => ({ ...s, params: paramsOf(s, false) });

/**
 * The steps an assistant proposed, whatever it wrote there: a call rings in the situations he had chosen and no others
 * (D-171), and with no call left there are none. `withoutDuring`, what it is shown.
 */
export function keepOwnDuring(before: readonly Step[], proposed: readonly Step[]): Step[] {
  const had = new Map(before.map((s) => [s.id, s.params[ASK_PARAMS.callDuring]]));
  return proposed.map((s) => {
    const via = s.params[ASK_PARAMS.via];
    const rings = s.type === ASK_TYPE && Array.isArray(via) && via.includes("call");
    const during = rings ? had.get(s.id) : undefined;
    const step = withoutDuring(s);
    return during === undefined
      ? step
      : { ...step, params: { ...step.params, [ASK_PARAMS.callDuring]: during } };
  });
}
export function withoutDuring(s: Step): Step {
  if (!(ASK_PARAMS.callDuring in s.params)) return s;
  const { [ASK_PARAMS.callDuring]: _his, ...params } = s.params;
  return { ...s, params };
}

/** A step the model wrote in the place of his: what is only his stays in it, which the model did not know of. */
function rewritten(old: Step, s: Step): Step {
  const step = withoutHis(s);
  return old.type === s.type
    ? { ...step, params: { ...step.params, ...paramsOf(old, true) } }
    : step;
}

/** A step renamed with everything that cites it, unless another step has that name: then nothing follows it. */
const renamed = (a: Automation, id: string, name: string): Automation =>
  a.steps.some((s) => s.id !== id && s.name === name) ? a : renameStep(a, id, name);

/**
 * The draft with a model's edit applied. A step it changes is replaced whole, what cited its old name follows the new
 * one, a step it removes takes its arrows with it, and a new step gets an id made here (`newId`): the model's own is
 * only how its answer names it, so it can never fall on the id of a step that existed, with its tests. The name and the
 * settings of the automation stay the person's, and so does the «Modelo» of a step it changes. No «Modelo» and no «Sí» of
 * the model's gets through (AU-243, AU-188).
 */
export function edited(
  base: Automation,
  edit: AutomationEdit,
  newId: () => string,
): Read<Automation> {
  const problems: string[] = [];
  const was = new Map(base.steps.map((s) => [s.id, s]));
  const gone = new Set(edit.remove);
  for (const id of gone) if (!was.has(id)) problems.push(`remove: no step has the id ${id}`);
  const given = new Map<string, Step>();
  for (const s of edit.steps) {
    if (given.has(s.id)) problems.push(`steps: the id ${s.id} is twice`);
    if (gone.has(s.id)) problems.push(`steps: ${s.id} is also in remove`);
    if (was.get(s.id)?.type !== s.type && !OFFERED.some((t) => t.type === s.type))
      problems.push(`steps: ${s.id}: no step type is called ${s.type}`);
    given.set(s.id, s);
  }
  const ids = new Map<string, string>();
  for (const id of given.keys()) ids.set(id, was.has(id) ? id : newId());
  for (const id of was.keys()) if (!gone.has(id)) ids.set(id, id);
  for (const r of edit.arrows.add)
    for (const id of [r.from.step, r.to.step])
      if (!ids.has(id)) problems.push(`arrows.add: no step has the id ${id}`);
  if (problems.length) return { ok: false, problems: [...new Set(problems)] };

  let from = base;
  for (const s of given.values()) {
    const old = was.get(s.id);
    if (old && old.name !== s.name) from = renamed(from, s.id, s.name);
  }
  const cut = new Set(edit.arrows.remove.map(keyOf));
  const arrows = new Map<string, Arrow>();
  for (const r of base.arrows)
    if (!cut.has(keyOf(r)) && !gone.has(r.from.step) && !gone.has(r.to.step))
      arrows.set(keyOf(r), r);
  for (const r of edit.arrows.add) {
    const own: Arrow = {
      from: { ...r.from, step: ids.get(r.from.step) as string },
      to: { ...r.to, step: ids.get(r.to.step) as string },
    };
    arrows.set(keyOf(own), own);
  }
  const steps = [
    ...from.steps
      .filter((s) => !gone.has(s.id))
      .map((s) => {
        const now = given.get(s.id);
        return now ? rewritten(s, now) : s;
      }),
    ...[...given.values()]
      .filter((s) => !was.has(s.id))
      .map((s) => ({ ...s, id: ids.get(s.id) as string })),
  ];
  return { ok: true, value: safe({ ...base, steps, arrows: [...arrows.values()] }, base) };
}

/**
 * The floor of what no hand wrote: its «Modelo»s his (AU-243), its calls in the situations he chose alone (D-171), and
 * no «Sí» but those he gave (AU-188).
 */
const safe = (a: Automation, base: Automation): Automation =>
  lowerYes({ ...a, steps: keepOwnDuring(base.steps, keepOwnModels(base.steps, a.steps)) }, base);

// ---------------------------------------------------------------- the changes, one by one

/** The id of the one change that is of arrows alone: the others go with the step they reach. */
export const ARROWS = "arrows";

/** One change that is accepted or not: a step, by its id, or the arrows that no step added or removed explains. */
export type AskedChange =
  | { id: string; kind: "added" | "removed" }
  | { id: string; kind: "changed"; diff: StepDiff }
  | { id: typeof ARROWS; kind: "arrows"; added: Arrow[]; removed: Arrow[] };

/**
 * The draft whose citations already follow the names the proposal gives, each step still with its own name: what is
 * different from it is a change, and that the rest of the steps cite the new name is not one.
 */
function followed(base: Automation, proposed: Automation): Automation {
  const now = proposed.steps.reduce((a, s) => {
    const old = base.steps.find((x) => x.id === s.id);
    return old && old.name !== s.name ? renamed(a, s.id, s.name) : a;
  }, base);
  return {
    ...now,
    steps: now.steps.map((s, i) => ({ ...s, name: base.steps[i]?.name ?? s.name })),
  };
}

/**
 * The arrows with some steps taken out: what came into one goes on to what it went to, so a chain stays joined. A step
 * with several ways out («Si», or its «error») joins only what `known` already joined: a branch does not become the way.
 */
function without(arrows: readonly Arrow[], out: ReadonlySet<string>, known: ReadonlySet<string>) {
  const now = new Map(arrows.map((r) => [keyOf(r), r]));
  for (const id of out) {
    const into = [...now.values()].filter((r) => r.to.step === id && r.from.step !== id);
    const from = [...now.values()].filter((r) => r.from.step === id && r.to.step !== id);
    for (const r of [...now.values()])
      if (r.to.step === id || r.from.step === id) now.delete(keyOf(r));
    const one = from.every((r) => r.from.output === MAIN);
    for (const i of into)
      for (const f of from) {
        const r: Arrow = { from: i.from, to: f.to };
        if (r.from.step !== r.to.step && (one || known.has(keyOf(r)))) now.set(keyOf(r), r);
      }
  }
  return now;
}

/** What `changesOf` and `taken` read of a draft and its proposal. */
function compare(base: Automation, proposed: Automation) {
  const diff: AutomationDiff = diffAutomations(followed(base, proposed), proposed);
  const keys = (a: Automation) => new Set(a.arrows.map(keyOf));
  const was = keys(base);
  const is = keys(proposed);
  const oldLess = without(base.arrows, new Set(diff.removed), is);
  const newLess = without(proposed.arrows, new Set(diff.added), was);
  const touched = new Set([...diff.added, ...diff.removed]);
  const free = (r: Arrow) => !touched.has(r.from.step) && !touched.has(r.to.step);
  return {
    diff,
    was,
    is,
    oldLess,
    arrows: {
      added: diff.arrows.added.filter((r) => free(r) && !oldLess.has(keyOf(r))),
      removed: diff.arrows.removed.filter((r) => free(r) && !newLess.has(keyOf(r))),
    },
  };
}

/**
 * What the proposal changes, one by one, in the order of its steps: added, changed and removed steps, and last the
 * arrows that change by themselves. An empty list is a proposal that changes nothing.
 */
export function changesOf(base: Automation, proposed: Automation): AskedChange[] {
  const { diff, arrows } = compare(base, proposed);
  const out: AskedChange[] = [];
  for (const s of proposed.steps) {
    const changed = diff.changed.find((c) => c.step === s.id);
    if (changed) out.push({ id: s.id, kind: "changed", diff: changed });
    else if (diff.added.includes(s.id)) out.push({ id: s.id, kind: "added" });
  }
  for (const s of base.steps)
    if (diff.removed.includes(s.id)) out.push({ id: s.id, kind: "removed" });
  if (arrows.added.length || arrows.removed.length)
    out.push({ id: ARROWS, kind: "arrows", ...arrows });
  return out;
}

/**
 * The draft with the changes he takes (`accepted`, by their ids) and none of the others. All of them give the proposal
 * and none the draft as it was. Where a step is left out, the ones around it stay joined; where one stays that the
 * proposal removed, its arrows come back. Every «Sí» is lowered again over what results (AU-188): a step he left as it
 * was, with the same arrows into it, keeps his.
 */
export function taken(
  base: Automation,
  proposed: Automation,
  accepted: ReadonlySet<string>,
): Automation {
  const { diff, was, is, oldLess, arrows } = compare(base, proposed);
  const left = new Set(diff.added.filter((id) => !accepted.has(id)));
  const back = new Set(diff.removed.filter((id) => !accepted.has(id)));
  let old = base;
  let next = proposed;
  for (const s of proposed.steps) {
    const before = base.steps.find((x) => x.id === s.id);
    if (!before || before.name === s.name) continue;
    if (accepted.has(s.id)) old = renamed(old, s.id, s.name);
    else next = renamed(next, s.id, before.name);
  }
  const given = new Map(next.steps.map((s) => [s.id, s]));
  const steps = [
    ...old.steps
      .filter((s) => given.has(s.id) || back.has(s.id))
      .map((s) => (accepted.has(s.id) ? (given.get(s.id) ?? s) : s)),
    ...next.steps.filter((s) => diff.added.includes(s.id) && !left.has(s.id)),
  ];

  // The draft with only the steps he lets go: what it joins through the ones that stay, and not around them.
  const kept = without(base.arrows, new Set(diff.removed.filter((id) => accepted.has(id))), is);
  const now = without(proposed.arrows, left, was);
  // Leaving a new step out joins two steps he had only as they were joined: the new way between them goes with it.
  const own = (id: string) => base.steps.some((s) => s.id === id);
  for (const [k, r] of now)
    if (!is.has(k) && !was.has(k) && !kept.has(k) && own(r.from.step) && own(r.to.step))
      now.delete(k);
  for (const k of oldLess.keys()) if (!kept.has(k)) now.delete(k);
  for (const [k, r] of kept) if (back.has(r.from.step) || back.has(r.to.step)) now.set(k, r);
  if (!accepted.has(ARROWS)) {
    for (const r of arrows.added) now.delete(keyOf(r));
    for (const r of arrows.removed) now.set(keyOf(r), r);
  }
  const there = new Set(steps.map((s) => s.id));
  const joined = [...now.values()].filter((r) => there.has(r.from.step) && there.has(r.to.step));
  return safe({ ...base, steps, arrows: joined }, base);
}

/** What a part of a proposal can break by itself: the ends of the arrows, the names and what is cited by them. */
const NEEDS: readonly string[] = [
  "trigger.none",
  "step.duplicateName",
  "step.unreachable",
  "arrow.unknownOutput",
  "arrow.unknownInput",
  "arrow.intoTrigger",
  "arrow.cycle",
  "expr.unknownStep",
  "expr.notBefore",
  "expr.cannotPair",
];

/**
 * The steps that a part of the proposal would leave needing a change he left out: a notice that cites a new step he does
 * not take, an arrow from a way out («error», a rule) that only the proposal gives, two steps with one name. What was
 * already so in his draft, or is so in the whole proposal, is not of leaving something out. In the order of the steps.
 */
export function incomplete(base: Automation, proposed: Automation, part: Automation): string[] {
  const found = (a: Automation): Problem[] =>
    (
      validate(a, {
        // Only what joins the steps is looked at: his data is not asked for.
        collection: () => undefined,
        collectionNamed: () => undefined,
        ai: true,
        people: true,
        pages: () => null,
        controls: () => null,
        calls: () => null,
        boni: {},
      }) as Problem[]
    ).filter((p) => NEEDS.includes(p.code));
  const key = (p: Problem) => JSON.stringify([p.step, p.code, p.param, p.detail]);
  const known = new Set([...found(base), ...found(proposed)].map(key));
  const steps = new Set(
    found(part)
      .filter((p) => !known.has(key(p)))
      .map((p) => p.step ?? ""),
  );
  return [
    ...(steps.has("") ? [""] : []),
    ...part.steps.map((s) => s.id).filter((id) => steps.has(id)),
  ];
}

/**
 * The document the canvas draws while he decides: the proposal with the steps it removes still there, joined as they
 * were, so that what goes is seen where it was. Only to be looked at.
 */
export function together(base: Automation, proposed: Automation): Automation {
  const there = new Set(proposed.steps.map((s) => s.id));
  const gone = base.steps.filter((s) => !there.has(s.id));
  const ids = new Set(gone.map((s) => s.id));
  return {
    ...proposed,
    steps: [...proposed.steps, ...gone],
    arrows: [
      ...proposed.arrows,
      ...base.arrows.filter((r) => ids.has(r.from.step) || ids.has(r.to.step)),
    ],
  };
}
