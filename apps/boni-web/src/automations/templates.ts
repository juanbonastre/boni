/**
 * The templates of «Nueva» in the app (docs/automatizaciones.md AU-146): what the empty canvas's panel lists of them,
 * and the draft one makes, in the owner's language. The templates are the core's (`TEMPLATES`), and the draft goes the
 * way of any first step: the server learns of it when the automation is made (AU-61), so none needs a newer server.
 */
import {
  type Automation,
  type Step,
  TEMPLATE_CITES,
  TEMPLATES,
  type Template,
  templateDoc,
  templateTypes,
} from "@boni/automations";
import type { T } from "../i18n.ts";
import { tidy } from "./places.ts";
import { change, type EditorState } from "./state.ts";
import { KEY, type Namer, uniqueName } from "./words.ts";

/** What stands for a step's type in the panel's entry of a template, whose key is its `action`. */
export const TEMPLATE_ENTRY = "template";
export const templateOf = (entry: { type: string; action?: string }): Template | undefined =>
  entry.type === TEMPLATE_ENTRY ? TEMPLATES.find((x) => x.key === entry.action) : undefined;

/** Those whose every step the server has. */
export const templateEntries = (without: readonly string[]) =>
  TEMPLATES.filter((x) => !templateTypes(x).some((type) => without.includes(type))).map((x) => ({
    type: TEMPLATE_ENTRY,
    action: x.key,
  }));

export const templateName = (t: T, x: Template) => t(`auto.template.${x.key}`);
/** Its steps in words, as the panel names each: what it does, under its name. */
export const templateSteps = (t: T, x: Template) =>
  x
    .steps(() => "")
    .map((s) => t(s.action ? KEY.action(s.type, s.action) : KEY.step(s.type)))
    // The dot stays with the step before it when the line is cut.
    .join("\u00a0· ");

/** A copy of `x` as the editor's draft; the name he wrote before choosing it stays. */
export function templateDraft(
  t: T,
  x: Template,
  now: Automation,
  names: Namer,
  newId: () => string,
): Automation {
  const made = templateDoc(x, {
    name: now.name === t("auto.newName") ? templateName(t, x) : now.name,
    say: (word) => t(`auto.template.${x.key}.${word}`, TEMPLATE_CITES),
    newId,
    nameOf: (step: Step, before) => uniqueName({ ...now, steps: [...before] }, names.auto(step)),
  });
  return { ...now, name: made.name, steps: made.steps, arrows: made.arrows };
}

/** Chosen on the empty canvas: one change, tidied, with what is left to choose marked at once (AU-83). */
export const templateChosen = (s: EditorState, draft: Automation): EditorState => ({
  ...change(s, { draft, places: tidy(draft) }),
  selected: [],
  arrow: null,
  open: null,
  adding: null,
  asked: true,
  addedSince: [],
});
