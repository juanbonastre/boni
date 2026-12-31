/**
 * What the draft alone says of the rows that reach a step's input: their fields by key, walking back along the arrows
 * to the steps that make the rows. It answers only when it is sure (undefined otherwise), because validation refuses
 * with it a condition over a field that no row can bring («Filtrar» after a «Buscar filas» whose collection changed):
 * a step whose rows depend on a run («Código», an AI step, the rows of «Salir por error») makes the answer unknown. The
 * editor's own walk (`knownFields`, apps/boni-web panel.ts) offers what it can, with names; this one only says no.
 */

import { BATCH_TYPE, FAILURE_ROW, FAILURE_TYPE, RETURN_TYPE, WAIT_TYPE } from "./calls.ts";
import { actionOf, IN, paramsOf, paramValue, resultName } from "./catalogue.ts";
import { CHANGE_TYPE, givenBeside, UPLOAD_TYPE } from "./changes.ts";
import type { CollectionShape, FieldShape } from "./effects.ts";
import { type Automation, MAIN, OUT, type Step } from "./format.ts";
import { CONTROL_PARAMS, PAGE_READ_TYPE } from "./pageControls.ts";
import { isExpr, type ParamValue } from "./paramValue.ts";
import { SITUATION_TYPE } from "./situation.ts";
import { SITUATION_SET_TYPE } from "./situationSet.ts";

/** The fields by key; null for one whose type the draft does not say (a value a step writes). */
export type ArrivingFields = ReadonlyMap<string, FieldShape | null>;

/** The fields of the rows that reach `input` of `step`, each input walked once; undefined when they are not known. */
export function arrivingFields(
  automation: Automation,
  collection: (key: string) => CollectionShape | undefined,
  /** The controls of a page (`ValidationContext.controls`): the fields of a «Leer valores». */
  controls?: (page: string) => readonly string[] | undefined | null,
): (step: string, input: string) => ArrivingFields | undefined {
  return walk(automation, collection, controls).into;
}

/** The fields of the rows a step gives, as the draft alone says them: what «Escribir con IA» is told of it (AU-39). */
export function leavingFields(
  automation: Automation,
  collection: (key: string) => CollectionShape | undefined,
): (step: string) => ArrivingFields | undefined {
  const { outOf } = walk(automation, collection);
  return (id) => {
    const step = automation.steps.find((s) => s.id === id);
    return step && outOf(step);
  };
}

function walk(
  automation: Automation,
  collection: (key: string) => CollectionShape | undefined,
  controls?: (page: string) => readonly string[] | undefined | null,
) {
  const byId = new Map(automation.steps.map((s) => [s.id, s]));
  const arrows = new Map<string, Automation["arrows"]>();
  for (const a of automation.arrows) {
    const at = `${a.to.step}:${a.to.input}`;
    arrows.set(at, [...(arrows.get(at) ?? []), a]);
  }
  const walked = new Map<string, ArrivingFields | undefined>();
  const into = (step: string, input: string): ArrivingFields | undefined => {
    const at = `${step}:${input}`;
    if (walked.has(at)) return walked.get(at);
    // While it is walked it is unknown: a cycle answers nothing.
    walked.set(at, undefined);
    let fields: ArrivingFields | undefined;
    for (const [i, a] of (arrows.get(at) ?? []).entries()) {
      const from = byId.get(a.from.step);
      const given = from && a.from.output !== OUT.error ? outOf(from) : undefined;
      if (!given) return undefined;
      fields = i === 0 ? given : joined(fields as ArrivingFields, given);
    }
    walked.set(at, fields);
    return fields;
  };
  const outOf = (step: Step): ArrivingFields | undefined => {
    const spec = (key: string) => paramsOf(step).find((p) => p.key === key);
    const raw = (key: string) => {
      const p = spec(key);
      return p ? paramValue(step, p) : undefined;
    };
    const main = () => into(step.id, MAIN);
    // «Apagado» lets the rows pass as they are.
    if (step.settings?.off === true) return step.type === "combine" ? undefined : main();
    switch (step.type) {
      case "manual":
        return written(column(raw("fields") ?? [], "key"));
      case "schedule":
      case SITUATION_TYPE:
        return written(["date"]);
      case PAGE_READ_TYPE: {
        const page = raw(CONTROL_PARAMS.page);
        return written((typeof page === "string" && controls?.(page)) || undefined);
      }
      case "collection": {
        const key = step.params.collection;
        const action = actionOf(step)?.key;
        const shape = typeof key === "string" ? collection(key) : undefined;
        // A collection with no field is one the caller does not know whole.
        if (!shape?.fields.length || !action) return undefined;
        const own = new Map(shape.fields.map((f) => [f.key, f]));
        if (action !== "aggregate") return own;
        const measure = raw("measure");
        const field = raw("field");
        const by = raw("groupBy");
        if (typeof measure !== "string") return undefined;
        const result = resultName(
          measure,
          measure !== "count" && typeof field === "string" ? field : undefined,
        );
        return new Map([
          ...(typeof by === "string" && by ? [[by, own.get(by) ?? null] as const] : []),
          [result, null],
        ]);
      }
      case CHANGE_TYPE:
      case UPLOAD_TYPE: {
        const key = step.params.collection;
        const shape = typeof key === "string" ? collection(key) : undefined;
        if (!shape?.fields.length) return undefined;
        return new Map([
          ...shape.fields.map((f) => [f.key, f] as const),
          ...givenBeside(step, shape),
        ]);
      }
      case FAILURE_TYPE:
        return written(Object.values(FAILURE_ROW));
      case WAIT_TYPE:
      case BATCH_TYPE:
      case RETURN_TYPE:
      case SITUATION_SET_TYPE:
      case "filter":
      case "sort":
      case "limit":
      case "dedupe":
      case "if":
      case "switch":
        return main();
      case "edit": {
        const set = written(column(raw("fields") ?? [], "field"));
        return raw("keep") === "none" ? set : joined(main(), set);
      }
      case "date":
        return joined(main(), written(texts([raw("to")])));
      case "split": {
        const set = written(texts([raw("field")]));
        return raw("keep") === "none" ? set : joined(main(), set);
      }
      case "join":
        if (raw("into") === "rows") return written(texts([raw("to")]));
        // Each field holds the list of its values: the same keys, no longer of their type.
        return written(main() && [...(main() as ArrivingFields).keys()]);
      case "group": {
        const by = column(raw("by") ?? [], "field");
        const measures = raw("measures");
        if (!by || !Array.isArray(measures)) return undefined;
        const before = main();
        return new Map([
          ...by.map((f) => [f, before?.get(f) ?? null] as const),
          ...measures.flatMap((m) => {
            const o = m as Record<string, ParamValue>;
            const of = typeof o.field === "string" ? o.field : undefined;
            return [[resultName(String(o.measure ?? "count"), of), null] as const];
          }),
        ]);
      }
      case "combine":
        return joined(into(step.id, IN.a), into(step.id, IN.b));
      default:
        return undefined;
    }
  };
  return { into, outOf };
}

/** Fields a step writes: their keys are known, their type is not. */
const written = (keys: readonly string[] | undefined): ArrivingFields | undefined =>
  keys && new Map(keys.map((k) => [k, null]));

/** The fixed texts, or undefined when one is an expression: then the name it gives is only known in a run. */
const texts = (vs: readonly (ParamValue | undefined)[]): string[] | undefined =>
  vs.every((v) => typeof v === "string") ? (vs as string[]) : undefined;

/** A list's column, as `texts` reads it. */
const column = (v: ParamValue, key: string): string[] | undefined =>
  Array.isArray(v)
    ? texts(
        v.map((r) =>
          typeof r === "object" && r !== null && !Array.isArray(r) && !isExpr(r)
            ? (r as Record<string, ParamValue>)[key]
            : undefined,
        ),
      )
    : undefined;

/** The fields of rows that come from two places: every one of either; the type of one in both only when they agree. */
function joined(
  a: ArrivingFields | undefined,
  b: ArrivingFields | undefined,
): ArrivingFields | undefined {
  if (!a || !b) return undefined;
  const out = new Map(a);
  for (const [key, f] of b) {
    const was = out.get(key);
    if (!out.has(key) || was === f) out.set(key, f);
    else if (!was || !f || was.type !== f.type || !was.options !== !f.options) out.set(key, null);
    else
      out.set(key, {
        ...was,
        ...(was.options && f.options
          ? { options: [...new Set([...was.options, ...f.options])] }
          : {}),
      });
  }
  return out;
}
