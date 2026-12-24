/**
 * What a step names that is no longer there, for the editor (AU-83): the fields and options that validation finds
 * lost over the draft as it is (`lostFields`), with no test asked, and the names they had. Another collection is chosen
 * and the steps after it keep what they held: it is marked and still said by its name, never taken out in silence.
 */

import {
  type Automation,
  type CollectionShape,
  lostFields,
  type ParamValue,
  type Problem,
} from "@boni/automations";
import type { FieldType } from "@boni/entities";
import type { DataType } from "../core/agent.ts";
import { type ConditionField, conditionFieldsOf } from "./panel.ts";
import type { SaidNames } from "./words.ts";

/** The lost fields and options of a draft, by step; none while the collections are not known. */
export function lostOf(
  draft: Automation,
  types: readonly DataType[] | null,
): ReadonlyMap<string, readonly Problem[]> {
  const shapes = new Map<string, CollectionShape>();
  for (const d of types ?? [])
    if (d.key)
      shapes.set(d.key, {
        key: d.key,
        fields: [
          ...d.fields.map((f) => ({
            key: f.key ?? f.id,
            type: f.type as FieldType,
            ...(f.options ? { options: f.options.map((o) => o.id) } : {}),
          })),
          // One the app does not show is there all the same: a condition over it is not lost.
          ...(d.hiddenKeys ?? []).map((key) => ({ key, type: "text" as const })),
        ],
      });
  const by = new Map<string, Problem[]>();
  for (const p of lostFields(draft, { collection: (key) => shapes.get(key) }))
    if (p.step) by.set(p.step, [...(by.get(p.step) ?? []), p]);
  return by;
}

/** The name an option has in any collection, by its id: a value left from another collection is still said by it. */
export const optionName = (types: readonly DataType[] | null, id: string): string | undefined => {
  for (const d of types ?? [])
    for (const f of d.fields) {
      const o = f.options?.find((x) => x.id === id);
      if (o) return o.name;
    }
  return undefined;
};

/**
 * A field as the collection it was of has it: the one whose field has that key and, when they tell two apart, that
 * option. A key no collection has any more is said as it is.
 */
export function lostField(
  types: readonly DataType[] | null,
  key: string,
  value?: ParamValue,
): ConditionField {
  const all = (types ?? []).flatMap((d) => conditionFieldsOf(d).filter((f) => f.key === key));
  return (
    all.find((f) => f.options?.some((o) => o.id === value)) ??
    all[0] ?? { key, name: key, type: "text" }
  );
}

/** The names `said` says a lost field and a lost option by. */
export const lostNames = (
  types: readonly DataType[] | null,
): Pick<SaidNames, "lost" | "option"> => ({
  lost: (key, option) => lostField(types, key, option).name,
  option: (id) => optionName(types, id),
});

/** Every name `said` may use, from the collections the app has read: until then, a key stands for its name. */
export const saidNames = (types: readonly DataType[] | null): SaidNames => ({
  ...lostNames(types),
  collection: (key) => types?.find((d) => d.key === key)?.name,
  field: (collection, key) =>
    types?.find((d) => d.key === collection)?.fields.find((f) => f.key === key)?.name,
});
