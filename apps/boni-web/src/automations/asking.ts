/**
 * «Pedir a Boni» and «Escribir con IA» as data and words (docs/automatizaciones.md AU-141, AU-39): a proposal said
 * change by change with what each value was and will be, the draft with the changes he takes as one step of «Deshacer»,
 * and why there is no proposal. Pure: the server asks the model and checks its answer, `@boni/automations` compares and
 * applies. Everything a proposal carries was written by a model and is painted as plain text (A-01).
 */
import {
  ARROWS,
  type Arrow,
  type AskedChange,
  type Automation,
  CODE_PARAMS,
  CODE_TYPE,
  changesOf,
  diffAutomations,
  incomplete,
  lowerYes,
  paramsOf,
  type Step,
  taken,
  together,
} from "@boni/automations";
import type { T } from "../i18n.ts";
import type { AskRefused } from "./client.ts";
import { refusalFailure } from "./failure.ts";
import { apart, connectionChanges, insideWords, type Said, settingWords } from "./inside.ts";
import { summaryOf } from "./panel.ts";
import { withPlaces } from "./places.ts";
import { diffLines } from "./publishing.ts";
import { change, type EditorState } from "./state.ts";
import type { DiffMark } from "./versions.ts";
import { KEY, said, stepName } from "./words.ts";

/** What Boni proposes over the draft it was asked with; nothing of it is in the draft until he takes it (D-112). */
export interface Proposal {
  /** The automation it is of: another one opened over it leaves it. */
  id: string;
  /** His words, for asking again. */
  text: string;
  base: Automation;
  proposed: Automation;
  /** The keys of the collections that hold values from outside: what «Lo que podrá hacer» says of each line. */
  outside: string[];
}

/** One value a change touches: its name and what it was and will be; of a new step, only what it will be. */
export interface AskedValue {
  label: string;
  before?: string;
  after?: string;
  /** Painted as code. */
  code?: true;
}
/** One change as the list says it, by the id it is taken with. */
export interface AskedLine {
  id: string;
  mark: DiffMark | "arrows";
  text: string;
  values: AskedValue[];
}

/** How a value of a step is said (`summaryWords` of the document it is in), with the names of his data. */
export interface AskedNames extends Pick<Said, "collection" | "fields"> {
  say: (doc: Automation, step: Step) => Said["say"];
}

/** The changes of a proposal in words, in the order of `changesOf`. */
export function askedLines(
  t: T,
  { base, proposed }: Pick<Proposal, "base" | "proposed">,
  names: AskedNames,
  locale: string,
): AskedLine[] {
  const was = new Map(base.steps.map((s) => [s.id, s]));
  const is = new Map(proposed.steps.map((s) => [s.id, s]));
  const nameOf = (id: string) => {
    const s = was.get(id) ?? is.get(id);
    return s ? stepName(t, s) : id;
  };
  const saying = (doc: Automation, step: Step): Said => ({
    t,
    locale,
    say: names.say(doc, step),
    fields: names.fields,
    collection: names.collection,
  });
  const none = {
    added: [],
    removed: [],
    changed: [],
    arrows: { added: [], removed: [] },
    triggers: [],
    limits: [],
  };
  return changesOf(base, proposed).map((c): AskedLine => {
    if (c.kind === "arrows")
      return {
        id: c.id,
        mark: "arrows",
        text: t("auto.asked.arrows"),
        values: [
          ...c.added.map((r) => arrowValue(t, "auto.asked.arrow.added", r, nameOf)),
          ...c.removed.map((r) => arrowValue(t, "auto.asked.arrow.removed", r, nameOf)),
        ],
      };
    const diff = {
      ...none,
      ...(c.kind === "changed" ? { changed: [c.diff] } : { [c.kind]: [c.id] }),
    };
    return {
      id: c.id,
      mark: c.kind,
      text: diffLines(t, diff, nameOf, locale)[0]?.text ?? nameOf(c.id),
      values:
        c.kind === "changed"
          ? changedValues(t, c, base, proposed, saying)
          : c.kind === "added"
            ? madeValues(proposed, c.id, saying)
            : [],
    };
  });
}

const arrowValue = (
  t: T,
  key: "auto.asked.arrow.added" | "auto.asked.arrow.removed",
  r: Arrow,
  nameOf: (id: string) => string,
): AskedValue => ({ label: t(key, { from: nameOf(r.from.step), to: nameOf(r.to.step) }) });

type Saying = (doc: Automation, step: Step) => Said;

/** What a parameter holds, whole: a code as it is written. */
function paramWords(saying: Saying, doc: Automation, step: Step, key: string): string {
  const value = step.params[key];
  const said = saying(doc, step);
  if (step.type === CODE_TYPE) {
    // The catalogue has no parameters of a «Código».
    if (key === CODE_PARAMS.source) return typeof value === "string" ? value : "";
    if (key === CODE_PARAMS.mode)
      return said.t(KEY.choice(step.type, key, value === "perRow" ? "perRow" : "all"));
  }
  const spec = paramsOf(step).find((p) => p.key === key);
  if (spec) return insideWords(said, doc, step, spec, value);
  return value === undefined || value === null ? "" : JSON.stringify(value);
}
const asCode = (step: Step, key: string) =>
  step.type === CODE_TYPE && key === CODE_PARAMS.source ? { code: true as const } : {};

/** What a new step does: the line its card says it with, then what that line only counts («2 condiciones») or leaves out. */
function madeValues(doc: Automation, id: string, saying: Saying): AskedValue[] {
  const step = doc.steps.find((s) => s.id === id);
  if (!step) return [];
  const said = saying(doc, step);
  const label = summaryOf(step, said.say).join(" · ");
  const keys = [
    ...(step.type === CODE_TYPE ? [CODE_PARAMS.source] : []),
    ...paramsOf(step)
      .filter((p) => ["conditions", "fields", "list"].includes(p.control))
      .map((p) => p.key),
  ];
  const inside = keys.flatMap((key): AskedValue[] => {
    const after = paramWords(saying, doc, step, key);
    // A list of one short thing the card's line already says («Cada día a las 08:00»).
    if (!after || label.includes(after)) return [];
    return [{ label: said.t(KEY.param(step.type, key)), after, ...asCode(step, key) }];
  });
  return [...(label ? [{ label }] : []), ...inside];
}

/** What changed in one step: its name, its type, each parameter, permission and setting, always with both values. */
function changedValues(
  t: T,
  c: AskedChange & { kind: "changed" },
  base: Automation,
  proposed: Automation,
  saying: Saying,
): AskedValue[] {
  const old = base.steps.find((s) => s.id === c.id);
  const now = proposed.steps.find((s) => s.id === c.id);
  if (!old || !now) return [];
  const { name, type } = c.diff;
  const of = (step: Step, key: string) => step.connections?.find((x) => x.collection === key);
  return [
    ...(name ? [{ label: t("auto.view.name"), before: name.from, after: name.to }] : []),
    ...(type
      ? [
          {
            label: t("auto.param.manual.type"),
            before: t(KEY.step(type.from)),
            after: t(KEY.step(type.to)),
          },
        ]
      : []),
    ...c.diff.params.map(
      (key): AskedValue => ({
        ...apart(
          t(KEY.param((paramsOf(now).some((p) => p.key === key) ? now : old).type, key)),
          old.params[key],
          now.params[key],
          paramWords(saying, base, old, key),
          paramWords(saying, proposed, now, key),
        ),
        ...asCode(now, key),
      }),
    ),
    ...c.diff.connections.flatMap((key) =>
      connectionChanges(saying(proposed, now), of(old, key), of(now, key)),
    ),
    ...c.diff.settings.map((key) => {
      const said = saying(proposed, now);
      const raw = (s: Step) => (s.settings as Record<string, unknown> | undefined)?.[key];
      return apart(
        t(KEY.setting(key)),
        raw(old),
        raw(now),
        settingWords(said, key, old.settings),
        settingWords(said, key, now.settings),
      );
    }),
  ];
}

/**
 * What the canvas draws while he decides: exactly the draft «Aceptar» would leave, with the steps it takes out still
 * there and each one marked. A change he leaves out is not in it, so what he sees is what he gets.
 */
export function askedLook(
  { base, proposed }: Pick<Proposal, "base" | "proposed">,
  accepted: ReadonlySet<string>,
): { result: Automation; doc: Automation; marks: Record<string, DiffMark> } {
  const result = taken(base, proposed, accepted);
  const marks: Record<string, DiffMark> = {};
  for (const c of changesOf(base, result)) if (c.kind !== "arrows") marks[c.id] = c.kind;
  return { result, doc: together(base, result), marks };
}

/**
 * Why the changes he left ticked cannot be taken without another, or null: a notice that cites a new step he left out,
 * an arrow from a way out that is not open. What his draft already had does not stop him.
 */
export function incompleteWords(
  t: T,
  { base, proposed }: Pick<Proposal, "base" | "proposed">,
  result: Automation,
): string | null {
  const steps = incomplete(base, proposed, result);
  if (!steps.length) return null;
  if (steps[0] === "") return t(KEY.problem("trigger.none"));
  const names = steps.map((id) => {
    const step = result.steps.find((s) => s.id === id);
    return `«${step ? stepName(t, step) : id}»`;
  });
  return t("auto.asked.incomplete", { names: names.join(", ") });
}

/**
 * The step of a draft with the code proposed for it, as «Usar» would leave it (AU-188: every «Sí» down): what «Lo que podrá
 * hacer» says before he takes it (AU-182). Null when the step is not there or is no «Código».
 */
export function withCode(draft: Automation, step: string, source: string): Automation | null {
  const is = draft.steps.find((s) => s.id === step);
  if (is?.type !== CODE_TYPE) return null;
  const next = { ...is, params: { ...is.params, [CODE_PARAMS.source]: source } };
  const doc = { ...draft, steps: draft.steps.map((s) => (s === is ? next : s)) };
  const low = lowerYes(doc, draft);
  return { ...low, steps: low.steps.filter((s) => s.id === step), arrows: [] };
}

/** Where every step is while he decides, and after: the draft's boxes, and the new ones beside what they hang from. */
export const askedPlaces = (
  { base, proposed }: Pick<Proposal, "base" | "proposed">,
  places: EditorState["places"],
): EditorState["places"] => withPlaces(together(base, proposed), withPlaces(base, places));

/** Whether the draft is still the one Boni was asked with; its name and its limits are not part of a proposal. */
export function sameSteps(a: Automation, b: Automation): boolean {
  const d = diffAutomations(a, b);
  return ![d.added, d.removed, d.changed, d.arrows.added, d.arrows.removed].some((x) => x.length);
}

/** «Aceptar»: the changes he left ticked, in the draft as one step of «Deshacer», with the steps they touch chosen. */
export function askedTaken(
  s: EditorState,
  p: Proposal,
  accepted: ReadonlySet<string>,
): EditorState {
  const next = taken(p.base, p.proposed, accepted);
  const draft = { ...s.draft, steps: next.steps, arrows: next.arrows };
  const there = new Set(draft.steps.map((x) => x.id));
  const had = new Set(s.draft.steps.map((x) => x.id));
  const placed = askedPlaces(p, s.places);
  const places = Object.fromEntries(
    Object.entries(placed).filter(([id]) => there.has(id) || had.has(id)),
  );
  const made = [...there].filter((id) => !had.has(id));
  return {
    ...change(s, { draft, places }),
    selected: [...accepted].filter((id) => id !== ARROWS && there.has(id)),
    arrow: null,
    open: null,
    adding: null,
    addedSince: [...s.addedSince, ...made],
  };
}

/**
 * «Usar» of «Escribir con IA»: `put` writes the code in its place through the step's own control, and every «Sí» of a step
 * whose code is not the one he gave it to comes down to «Preguntar» (AU-188), in the same step of «Deshacer». `lowered`
 * says so.
 */
export function withoutYes(
  s: EditorState,
  before: Automation,
): { state: EditorState; lowered: boolean } {
  const draft = lowerYes(s.draft, before);
  const lowered = !sameSteps(draft, s.draft);
  return { state: lowered ? { ...s, draft } : s, lowered };
}

/** Why there is no proposal. What the model says it cannot do is its own sentence, as plain text. */
export function askRefusedWords(t: T, r: AskRefused, locale: string): string {
  switch (r.refused) {
    case "not-personal":
      return t("mail.error.personal-device-only");
    case "model":
      return r.why === "timeout"
        ? t("auto.asked.refused.timeout")
        : said(t, "failure", refusalFailure(r.why ?? ""), locale);
    case "cannot":
      return t("auto.asked.refused.cannot", { why: r.why ?? "" });
    case "closed":
      return t("auto.asked.refused.closed", {
        names: (r.names ?? []).map((n) => `«${n}»`).join(", "),
      });
    case "stale":
    case "too-long":
    case "unfit":
    case "same":
    case "boni-own":
      return t(`auto.asked.refused.${r.refused}`);
    default:
      return t("error.generic");
  }
}
