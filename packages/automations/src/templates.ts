/**
 * The templates Boni brings (docs/automatizaciones.md AU-146): example automations that «Nueva» offers beside the empty
 * canvas, each copied whole into a draft of the owner's. As data: the steps, what joins them and the words left for
 * the app to say in the owner's language (`words`). None names a collection, a field or an option of his (D-14): they
 * are left to choose, and validation says which are missing. None carries a «Sí»: `templateDoc` lowers what it makes
 * as it lowers everything that arrives without his hand having written it (AU-188).
 */

import { READER_PARAMS } from "./ai.ts";
import { FAILURE_ROW, FAILURE_TYPE } from "./calls.ts";
import { bornParams } from "./catalogue.ts";
import { ACTION, type Automation, FORMAT, MAIN, type Step } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import { NOTIFY_PARAMS, NOTIFY_TYPE } from "./people.ts";
import { lowerYes } from "./writes.ts";

/** A step of a template by a name of its own, which its arrows use. */
interface TemplateStep {
  id: string;
  type: string;
  action?: string;
  params?: Record<string, ParamValue>;
}

export interface Template {
  key: string;
  /** The keys of its texts, which the app words: «auto.template.<key>.<word>». */
  words: readonly string[];
  steps(say: (word: string) => string): readonly TemplateStep[];
  /** Each arrow by the names of its steps, from the main output. */
  arrows: readonly (readonly [from: string, to: string])[];
}

const step = (
  id: string,
  type: string,
  params?: Record<string, ParamValue>,
  action?: string,
): TemplateStep => ({ id, type, ...(params ? { params } : {}), ...(action ? { action } : {}) });
const every = (rule: Record<string, ParamValue>): TemplateStep =>
  step("start", "schedule", { rules: [{ key: "r_hora", at: "08:00", ...rule }] });
const find = step("find", "collection", undefined, "find");
const N = NOTIFY_PARAMS;

export const TEMPLATES: readonly Template[] = [
  {
    // Each day, a notice when some rows meet what he sets in the search.
    key: "tell",
    words: ["text"],
    steps: (say) => [
      every({ every: "day" }),
      find,
      step("tell", NOTIFY_TYPE, { [N.text]: { expr: say("text") } }),
    ],
    arrows: [
      ["start", "find"],
      ["find", "tell"],
    ],
  },
  {
    // Each Monday, the rows he chooses summarized by a model, in one card of the Bandeja.
    key: "week",
    words: ["text"],
    steps: (say) => [
      every({ every: "week", day: "monday" }),
      find,
      step("sum", "summarize"),
      step("tell", NOTIFY_TYPE, { [N.text]: { expr: say("text") }, [N.via]: ["inbox"] }),
    ],
    arrows: [
      ["start", "find"],
      ["find", "sum"],
      ["sum", "tell"],
    ],
  },
  {
    // Each hour, a model puts each row in one of his options, kept in the row.
    key: "sort",
    words: ["one", "two"],
    steps: (say) => [
      every({ every: "hour" }),
      find,
      step("sort", "classify", { [READER_PARAMS.options]: [say("one"), say("two")] }),
      step("save", "collection", undefined, "update"),
    ],
    arrows: [
      ["start", "find"],
      ["find", "sort"],
      ["sort", "save"],
    ],
  },
  {
    // By hand, a text that becomes a row once he says so: the step's own «Preguntar» (AU-188) asks him.
    key: "ask",
    words: ["field"],
    steps: (say) => [
      step("start", "manual", { fields: [{ key: "texto", name: say("field"), type: "text" }] }),
      step("save", "collection", undefined, "create"),
    ],
    arrows: [["start", "save"]],
  },
  {
    // When any other of his fails, a notice with which and why: nothing to choose.
    key: "failed",
    words: ["text"],
    steps: (say) => [
      step("start", FAILURE_TYPE),
      step("tell", NOTIFY_TYPE, { [N.text]: { expr: say("text") }, [N.mode]: "perRow" }),
    ],
    arrows: [["start", "tell"]],
  },
];

/** What a template's texts may cite of the row that reaches them, by the keys the engine gives. */
export const TEMPLATE_CITES = {
  count: "{{ $input.all().length }}",
  summaries: "{{ $input.all().map((r) => '· ' + r.resumen).join('\\n') }}",
  name: `{{ $json.${FAILURE_ROW.name} }}`,
  reason: `{{ $json.${FAILURE_ROW.reason} }}`,
} as const;

/** The step types a template needs: one whose server lacks any is not offered. */
export const templateTypes = (t: Template): string[] => [
  ...new Set(t.steps(() => "").map((s) => s.type)),
];

/**
 * A template as a draft of the owner's: each step with an id of its own and the name the app gives it, `words` in his
 * language (a text may cite with `TEMPLATE_CITES`), and every «Sí» lowered. What it leaves empty, validation marks.
 */
export function templateDoc(
  t: Template,
  o: {
    name: string;
    say: (word: string) => string;
    newId: () => string;
    nameOf: (step: Step, before: readonly Step[]) => string;
  },
): Automation {
  const ids = new Map<string, string>();
  const steps: Step[] = [];
  for (const s of t.steps(o.say)) {
    const id = o.newId();
    ids.set(s.id, id);
    const made: Step = {
      id,
      name: "",
      type: s.type,
      params: {
        ...(s.action ? { [ACTION]: s.action } : {}),
        ...bornParams(s.type, s.action),
        ...(s.params ?? {}),
      },
    };
    steps.push({ ...made, name: o.nameOf(made, steps) });
  }
  const at = (name: string) => ids.get(name) as string;
  // Its web address is Boni's own text, which he sees whole as he allows it (IN-07).
  return lowerYes(
    {
      format: FORMAT,
      id: "",
      version: 0,
      name: o.name,
      steps,
      arrows: t.arrows.map(([from, to]) => ({
        from: { step: at(from), output: MAIN },
        to: { step: at(to), input: MAIN },
      })),
      settings: {},
    },
    undefined,
    { shown: true },
  );
}
