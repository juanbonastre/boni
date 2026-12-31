/**
 * What the canvas does to a draft, as pure functions (docs/automatizaciones.md §5.7): add a step in the four ways,
 * connect and disconnect, remove, duplicate, copy and paste, change a parameter, a setting or the action, rename.
 * Each takes a draft and gives a new one (state.ts's `change` makes it undoable and owed to the server). The server
 * validates what it is given; nothing here decides what is allowed.
 *
 * A step's name (AU-86): a new step is named by words.ts's `autoName`, and the name follows its parameters while it
 * is still the automatic one: before a change of a parameter, if the name equals what `autoName` gives for the step
 * as it was (with its number, if it had one), it becomes what `autoName` gives for the step as it is. No mark is
 * kept apart: a name the owner wrote is one that is not the automatic one. Every rename, the owner's or this one, goes through
 * `renameStep` of `@boni/automations`, which rewrites the citations (AU-02).
 */
import {
  ACTION,
  AGENT_TYPE,
  type Arrow,
  ASK_PARAMS,
  ASK_TYPE,
  type Automation,
  actionOf,
  allowing,
  bornCell,
  bornParams,
  CALL_PARAMS,
  type Connection,
  FORMAT,
  inputsOf,
  isExpr,
  isTrigger,
  MAIN,
  NO_ANSWER,
  NOTIFY_PARAMS,
  newConnection,
  outputsOf,
  type ParamSpec,
  type ParamValue,
  PERMISSION,
  paramsOf,
  type ReadLimits,
  ROW_FIELD,
  renameStep,
  SETTINGS_DEFAULTS,
  START_FROM,
  type Step,
  type StepSettings,
  specOf,
  VIA_BORN,
  type WriteAction,
  type WriteMode,
  wouldCycle,
} from "@boni/automations";
import type { FilterItem, ShownAs } from "@boni/views";
import { toExpression, toFixed } from "./cite.ts";
import { isEmpty, PEOPLE_ACTIONS, rowsOf } from "./panel.ts";
import type { AddAt } from "./state.ts";
import { pastedWeb, withoutPermission } from "./web.ts";
import { type Namer, uniqueName } from "./words.ts";

export const sameArrow = (a: Arrow, b: Arrow) =>
  a.from.step === b.from.step &&
  a.from.output === b.from.output &&
  a.to.step === b.to.step &&
  a.to.input === b.to.input;

/** What makes an id for a new step: never shown, unique in the automation (AU-02). */
export type NewId = () => string;

/**
 * A new step of `type` (with `action`, for a type that has several), where `at` says (AU-65): hung from an output,
 * between the two ends of an arrow (the arrow becomes two: into the step's first input, out of its first output),
 * or connected to nothing. Its parameters are the catalogue's defaults and nothing else: no option is added for
 * the owner (AU-87), except the «Permiso» a «Colección» write action is born with when his hand adds it (`bornParams`,
 * AU-187, decision 13). Gives the draft and the step's id, to select and open it (AU-69).
 */
export function addStep(
  draft: Automation,
  type: string,
  action: string | undefined,
  at: AddAt,
  names: Namer,
  newId: NewId,
): { draft: Automation; step: string } {
  const spec = specOf(type);
  if (!spec) throw new Error(`automations: no step type ${type}`);
  // A type with several actions holds the one chosen, or its first: without one it would have no output to hang
  // the next step from. Nothing else: every other parameter is its default until the owner sets it (AU-87).
  const chosen =
    spec.actions.length > 1
      ? (spec.actions.find((a) => a.key === action)?.key ?? (spec.actions[0]?.key as string))
      : undefined;
  const params: Record<string, ParamValue> =
    chosen === undefined ? {} : { [ACTION]: chosen, ...bornParams(type, chosen) };
  const bare: Step = { id: newId(), name: "", type, params };
  const step: Step = { ...bare, name: uniqueName(draft, names.auto(bare)) };
  const arrows = [...draft.arrows];
  // A trigger is connected to nothing, wherever it was asked from (AU-65).
  const input = inputsOf(step)[0];
  const output = outputsOf(step)[0];
  if (!isTrigger(step) && input !== undefined) {
    if (at.from === "output" && draft.steps.some((s) => s.id === at.step))
      arrows.push({ from: { step: at.step, output: at.output }, to: { step: step.id, input } });
    if (at.from === "arrow") {
      const i = arrows.findIndex((a) => sameArrow(a, at.arrow));
      if (i >= 0) {
        arrows.push({ from: at.arrow.from, to: { step: step.id, input } });
        // A step with no output («Parar con error») ends the way; the arrow it sat on stays.
        if (output !== undefined) {
          arrows.splice(i, 1);
          arrows.push({ from: { step: step.id, output }, to: at.arrow.to });
        }
      }
    }
  }
  return { draft: { ...draft, steps: [...draft.steps, step], arrows }, step: step.id };
}

/** A step's id, made here. */
export const newStepId: NewId = () => `s_${Math.random().toString(36).slice(2, 10)}`;

/**
 * An automation made from a page's button (AU-133): «Disparado por el usuario», open to the pages, asking for what the
 * page's controls hold, each a field called as its control. `inputs`: those fields' keys with the control of each, for
 * the button to fill them. The first two of the same name are told apart («Mes 2»).
 */
export function draftFromPage(
  name: string,
  controls: readonly { id: string; name: string; kind: string }[],
  names: Namer,
): { draft: Automation; inputs: Record<string, string> } {
  const empty: Automation = {
    format: FORMAT,
    id: "",
    version: 0,
    name,
    steps: [],
    arrows: [],
    settings: {},
  };
  const taken = new Set<string>();
  const fields = controls.map((c, i) => {
    let own = c.name;
    for (let n = 2; taken.has(own); n++) own = `${c.name} ${n}`;
    taken.add(own);
    return {
      key: `key_${i + 1}_${Math.random().toString(36).slice(2, 8)}`,
      name: own,
      type: c.kind === "number" ? "number" : "text",
    };
  });
  const made = addStep(empty, "manual", undefined, { from: "top" }, names, newStepId);
  const params = { ...(fields.length ? { fields } : {}), [START_FROM]: ["page"] };
  return {
    draft: { ...made.draft, steps: made.draft.steps.map((s) => ({ ...s, params })) },
    inputs: Object.fromEntries(fields.map((f, i) => [f.key, (controls[i] as { id: string }).id])),
  };
}

/**
 * An automation made from the menu of a table's row (AU-138): «Disparado por el usuario», open to the pages, asking for a
 * row of that collection, and the step that reads it, so what comes next has its fields.
 */
export function draftFromRow(
  name: string,
  collection: { key: string; name: string },
  names: Namer,
): Automation {
  const key = `key_1_${Math.random().toString(36).slice(2, 8)}`;
  const { draft } = draftFromPage(name, [], names);
  const fields = [{ key, name: collection.name, type: ROW_FIELD, collection: collection.key }];
  const [start] = draft.steps as [Step];
  const asks = { ...draft, steps: [{ ...start, params: { ...start.params, fields } }] };
  const read = addStep(
    asks,
    "collection",
    "get",
    { from: "output", step: start.id, output: MAIN },
    names,
    newStepId,
  );
  return {
    ...read.draft,
    steps: read.draft.steps.map((s) =>
      s.id === read.step
        ? {
            ...s,
            params: {
              ...s.params,
              collection: collection.key,
              row: { expr: `{{ $json.${key} }}` },
            },
          }
        : s,
    ),
  };
}

/** Why an arrow cannot be drawn: a key, said by i18n.ts. */
export type ArrowRefusal = "cycle" | "same" | "toTrigger" | "noSuchEnd";

/** An arrow from an output to an input: the draft with it, or why not (a cycle: `wouldCycle`). */
export function connect(draft: Automation, arrow: Arrow): Automation | { refused: ArrowRefusal } {
  if (arrow.from.step === arrow.to.step) return { refused: "same" };
  const from = draft.steps.find((s) => s.id === arrow.from.step);
  const to = draft.steps.find((s) => s.id === arrow.to.step);
  if (!from || !to || !outputsOf(from).includes(arrow.from.output)) return { refused: "noSuchEnd" };
  if (isTrigger(to)) return { refused: "toTrigger" };
  if (!inputsOf(to).includes(arrow.to.input)) return { refused: "noSuchEnd" };
  if (draft.arrows.some((a) => sameArrow(a, arrow))) return draft;
  if (wouldCycle(draft, arrow)) return { refused: "cycle" };
  return { ...draft, arrows: [...draft.arrows, arrow] };
}

export function disconnect(draft: Automation, arrow: Arrow): Automation {
  const arrows = draft.arrows.filter((a) => !sameArrow(a, arrow));
  return arrows.length === draft.arrows.length ? draft : { ...draft, arrows };
}

/**
 * The steps out, with their arrows (AU-66). A step with exactly one arrow in and one out leaves its two neighbours
 * joined by one arrow, from the output and into the input those two used; in every other case its arrows go.
 */
export function removeSteps(draft: Automation, steps: readonly string[]): Automation {
  let out = draft;
  for (const id of steps) {
    if (!out.steps.some((s) => s.id === id)) continue;
    const ins = out.arrows.filter((a) => a.to.step === id);
    const outs = out.arrows.filter((a) => a.from.step === id);
    const left: Automation = {
      ...out,
      steps: out.steps.filter((s) => s.id !== id),
      arrows: out.arrows.filter((a) => a.from.step !== id && a.to.step !== id),
    };
    const [i] = ins;
    const [o] = outs;
    out = left;
    if (ins.length === 1 && outs.length === 1 && i && o) {
      const joined = connect(left, { from: i.from, to: o.to });
      if (!("refused" in joined)) out = joined;
    }
  }
  return out;
}

/** Steps as they are copied (AU-68): with the arrows between them, and no id of the automation they came from. */
export interface Clip {
  format: number;
  steps: Automation["steps"];
  arrows: Arrow[];
  /** Where each was, relative to the first: pasted, they keep their shape. */
  offsets: Record<string, { x: number; y: number }>;
}

export function copySteps(
  draft: Automation,
  steps: readonly string[],
  places: Readonly<Record<string, { x: number; y: number }>>,
): Clip {
  const chosen = new Set(steps);
  const copied = draft.steps.filter((s) => chosen.has(s.id));
  const first = copied[0] ? places[copied[0].id] : undefined;
  const offsets: Clip["offsets"] = {};
  for (const s of copied) {
    const p = places[s.id];
    offsets[s.id] = p && first ? { x: p.x - first.x, y: p.y - first.y } : { x: 0, y: 0 };
  }
  return {
    format: draft.format,
    steps: structuredClone(copied),
    arrows: structuredClone(
      draft.arrows.filter((a) => chosen.has(a.from.step) && chosen.has(a.to.step)),
    ),
    offsets,
  };
}

/**
 * A clip pasted, here or in another automation (AU-68): each step with a new id and, where its name is taken, the
 * name with a number («Filtrar 2»); the citations inside the clip follow the new names, and one of a step that is
 * not in the clip stays as written (validation says if it is broken). «Duplicar» is copy and paste in one.
 * Gives the draft and the new steps' ids, by the id each had in the clip.
 */
export function pasteSteps(
  draft: Automation,
  clip: Clip,
  newId: NewId,
): { draft: Automation; steps: Record<string, string> } {
  const ids: Record<string, string> = {};
  // The clip on its own, so a rename rewrites only the citations inside it. Each name goes first to a mark no step
  // has and then to its own, so «Filtrar» → «Filtrar 2» never meets a «Filtrar 2» of the clip on the way.
  let alone: Automation = { ...draft, steps: structuredClone(clip.steps), arrows: [] };
  const finals: string[] = [];
  let names: Automation = draft;
  for (const s of clip.steps) {
    const name = uniqueName(names, s.name);
    finals.push(name);
    names = { ...names, steps: [...names.steps, { ...s, id: `\u0000${s.id}`, name }] };
  }
  alone.steps.forEach((s, i) => {
    alone = renameStep(alone, s.id, `__pegado_${i}__`);
  });
  clip.steps.forEach((s, i) => {
    alone = renameStep(alone, s.id, finals[i] as string);
  });
  const pasted = alone.steps.map((s) => {
    const id = newId();
    ids[s.id] = id;
    return { ...pastedWeb(s), id };
  });
  const arrows = clip.arrows
    .filter((a) => ids[a.from.step] && ids[a.to.step])
    .map((a) => ({
      from: { step: ids[a.from.step] as string, output: a.from.output },
      to: { step: ids[a.to.step] as string, input: a.to.input },
    }));
  return {
    draft: { ...draft, steps: [...draft.steps, ...pasted], arrows: [...draft.arrows, ...arrows] },
    steps: ids,
  };
}

/**
 * A «Código» connected to a collection it cites (AU-31): reading it with no limits and nothing else (`newConnection`);
 * one it already has is left as it is.
 */
export function connectCollection(draft: Automation, step: string, collection: string): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before || (before.connections ?? []).some((c) => c.collection === collection)) return draft;
  const after: Step = {
    ...before,
    connections: [...(before.connections ?? []), newConnection(collection)],
  };
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/** One connection of a step changed by `change`; the draft as it was if the step or the connection is not there. */
function withConnection(
  draft: Automation,
  step: string,
  collection: string,
  change: (c: Connection) => Connection | null,
): Automation {
  const before = draft.steps.find((s) => s.id === step);
  const connections = before?.connections ?? [];
  const at = connections.findIndex((c) => c.collection === collection);
  if (!before || at < 0) return draft;
  const was = connections[at] as Connection;
  const next = change(was);
  if (next === was) return draft;
  const list =
    next === null
      ? connections.filter((_, i) => i !== at)
      : connections.map((c, i) => (i === at ? next : c));
  const after: Step = { ...before, connections: list };
  if (list.length === 0) delete after.connections;
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/**
 * A write cell of a connection's row (AU-41, AU-176): «No», «Preguntar» or «Sí», each on its own. Only the person's
 * hand sets a «Sí» (AU-188): this is the table's, never a fix's. `keys`: the collection's fields.
 */
export function setCell(
  draft: Automation,
  step: string,
  collection: string,
  action: WriteAction,
  cell: false | WriteMode,
  keys: readonly string[] = [],
): Automation {
  // Out of «No» it is born as the core says (AU-196): an «Agente»'s with «Como mucho 20», a «Código»'s with none.
  const type = draft.steps.find((s) => s.id === step)?.type ?? "";
  // An «Agente» writes only the fields marked for it (AU-52), so its create and modify are born with all of them marked.
  const marked = type === AGENT_TYPE && action !== "remove" ? { fields: [...keys] } : {};
  return withConnection(draft, step, collection, (c) => ({
    ...c,
    [action]:
      cell === false
        ? false
        : c[action]
          ? { ...c[action], mode: cell }
          : { ...bornCell(type, cell), ...marked },
  }));
}

/**
 * The «Crear» cell of «Crear en la elegida» for one collection (AU-250), from its table's row: out of «No» its
 * connection is made, creating only (it reads nothing and changes nothing); to «No», its connection goes, as a step
 * born without cells has none. Only the person's hand sets a «Sí» (AU-188): this is the table's, never a default's.
 */
export function setChosenCell(
  draft: Automation,
  step: string,
  collection: string,
  cell: false | WriteMode,
): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before) return draft;
  const connections = before.connections ?? [];
  if (connections.some((c) => c.collection === collection))
    return cell === false
      ? withConnection(draft, step, collection, () => null)
      : setCell(draft, step, collection, "create", cell);
  if (cell === false) return draft;
  const born: Connection = {
    collection,
    read: false,
    create: bornCell(before.type, cell),
    update: false,
    remove: false,
  };
  const after: Step = { ...before, connections: [...connections, born] };
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/**
 * «Leer» of an «Agente»'s row (AU-41): «No» or «Sí». Back to «Sí» it reads with no limits; to «No» its read limits
 * go with it.
 */
export function setRead(
  draft: Automation,
  step: string,
  collection: string,
  on: boolean,
): Automation {
  return withConnection(draft, step, collection, (c) =>
    on === (c.read !== false) ? c : { ...c, read: on ? {} : false },
  );
}

/** What a write action's own limits are made of (AU-48, AU-196), as `setWriteLimits` takes them. */
export interface WriteLimits {
  where?: FilterItem[] | undefined;
  fields?: string[] | undefined;
  fixed?: Record<string, ParamValue> | undefined;
  lines?: Record<string, string> | undefined;
  limit?: number | undefined;
}

/**
 * A write action's own limits (AU-48, AU-196): «Solo estas filas» of modify and remove, the fields and fixed values of
 * create and modify, and «Como mucho» of the three. Each key given replaces what was there; an empty filter, no
 * fields list, no fixed values or no limit is not saved. A cell at «No» is left as it is.
 */
export function setWriteLimits(
  draft: Automation,
  step: string,
  collection: string,
  action: WriteAction,
  limits: WriteLimits,
): Automation {
  return withConnection(draft, step, collection, (c) => {
    const was = c[action];
    if (was === false) return c;
    const cell: Record<string, unknown> = { ...was };
    const put = (key: keyof WriteLimits, empty: (v: never) => boolean) => {
      if (!(key in limits)) return;
      if (action === "remove" && key !== "where" && key !== "limit") return;
      if (action === "create" && key === "where") return;
      const v = limits[key];
      if (v === undefined || empty(v as never)) delete cell[key];
      else cell[key] = v;
    };
    put("where", (v: FilterItem[]) => v.length === 0);
    put("fields", () => false);
    put("fixed", (v: Record<string, ParamValue>) => Object.keys(v).length === 0);
    put("lines", (v: Record<string, string>) => Object.keys(v).length === 0);
    put("limit", () => false);
    return { ...c, [action]: cell as Connection[WriteAction] };
  });
}

/**
 * How a field of a write action is filled (AU-52): not written, chosen by the AI, a fixed value, or an expression the
 * code works out for each row. The last two are one thing in the connection (`fixed`), told apart by the value.
 */
export type FieldFill = "none" | "ai" | "expr" | "fixed";

/**
 * How each field of an «Agente»'s create or modify cell is filled, from `fields` and `fixed` (AU-52): one in neither is
 * not written, and so is every one of a cell with no `fields`, as the engine holds it (`agentConnections`).
 */
export function fieldFills(
  cell: Exclude<Connection["create" | "update"], false>,
  keys: readonly string[],
): Record<string, FieldFill> {
  const fixed = cell.fixed ?? {};
  const out: Record<string, FieldFill> = {};
  for (const k of keys)
    out[k] = isExpr(fixed[k])
      ? "expr"
      : k in fixed
        ? "fixed"
        : cell.fields?.includes(k)
          ? "ai"
          : "none";
  return out;
}

/**
 * One field of a create or modify cell set to «No lo escribe», «Decidido por un modelo», «Expresión» or «Fijo» with
 * `value` (AU-52). From one of the last two to the other its value goes on as «{ }» does it (`toExpression`, `toFixed`). A
 * field is in `fields` or in `fixed`, never both (AU-48); a field that leaves the AI loses its line.
 */
export function setWriteField(
  draft: Automation,
  step: string,
  collection: string,
  action: "create" | "update",
  keys: readonly string[],
  field: string,
  fill: FieldFill,
  value: ParamValue = "",
): Automation {
  const cell = draft.steps
    .find((s) => s.id === step)
    ?.connections?.find((c) => c.collection === collection)?.[action];
  if (!cell) return draft;
  const fills = { ...fieldFills(cell, keys), [field]: fill };
  const fixed: Record<string, ParamValue> = {};
  for (const k of keys) {
    if (fills[k] !== "fixed" && fills[k] !== "expr") continue;
    // What a field starts with is only its own: another left blank stays blank.
    const now = k === field && value !== "" ? value : (cell.fixed?.[k] ?? "");
    fixed[k] =
      fills[k] === "expr" ? toExpression(now) : k === field && isExpr(now) ? toFixed(now) : now;
  }
  const ai = keys.filter((k) => fills[k] === "ai");
  const lines = Object.fromEntries(
    Object.entries(cell.lines ?? {}).filter(([k]) => fills[k] === "ai"),
  );
  return setWriteLimits(draft, step, collection, action, { fields: ai, fixed, lines });
}

/**
 * What a field the AI decides is for (AU-52), the line its schema carries; emptied, it has none.
 */
export function setFieldLine(
  draft: Automation,
  step: string,
  collection: string,
  action: "create" | "update",
  field: string,
  line: string,
): Automation {
  const cell = draft.steps
    .find((s) => s.id === step)
    ?.connections?.find((c) => c.collection === collection)?.[action];
  if (!cell || !cell.fields?.includes(field)) return draft;
  const { [field]: _was, ...rest } = cell.lines ?? {};
  const lines = line.trim() ? { ...rest, [field]: line } : rest;
  return setWriteLimits(draft, step, collection, action, { lines });
}

/** A fixed field's value under «Crear» or «Modificar» (AU-48, AU-52): the AI does not choose it. */
export function setFixedValue(
  draft: Automation,
  step: string,
  collection: string,
  action: "create" | "update",
  field: string,
  value: ParamValue,
): Automation {
  const cell = draft.steps
    .find((s) => s.id === step)
    ?.connections?.find((c) => c.collection === collection)?.[action];
  if (!cell || !(field in (cell.fixed ?? {}))) return draft;
  return setWriteLimits(draft, step, collection, action, {
    fixed: { ...cell.fixed, [field]: value },
  });
}

/** The fix of `code.write.notAllowed` (AU-176): that cell at «Preguntar», never «Sí» (`allowing`, the core's). */
export function allowAction(
  draft: Automation,
  step: string,
  collection: string,
  action: WriteAction,
): Automation {
  return withConnection(draft, step, collection, (c) => allowing(c, action));
}

/** «Desconectar»: the connection is gone, and the code that cites the collection says so again (AU-31). */
export function disconnectCollection(
  draft: Automation,
  step: string,
  collection: string,
): Automation {
  return withConnection(draft, step, collection, () => null);
}

/**
 * A connection's read limits (AU-43): «Solo estas filas», «Solo estos campos» and a limit. An empty filter, all the
 * fields or no limit is no limit, and is not saved.
 */
export function setReadLimits(
  draft: Automation,
  step: string,
  collection: string,
  limits: { [K in keyof ReadLimits]?: ReadLimits[K] | undefined },
): Automation {
  return withConnection(draft, step, collection, (c) => {
    const read = { ...(c.read || {}) };
    if ("where" in limits) {
      if (limits.where && limits.where.length > 0) read.where = limits.where;
      else delete read.where;
    }
    if ("fields" in limits) {
      if (limits.fields) read.fields = limits.fields;
      else delete read.fields;
    }
    if ("limit" in limits) {
      if (limits.limit !== undefined) read.limit = limits.limit;
      else delete read.limit;
    }
    return { ...c, read };
  });
}

/** A parameter's value. An option that is not in `step.params` is added by setting it (AU-76). */
export function setParam(
  draft: Automation,
  step: string,
  key: string,
  value: ParamValue,
  names: Namer,
): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before) return draft;
  const params = { ...withoutPermission(before.params, before.type, key), [key]: value };
  const after = withoutLeftovers({ ...before, params });
  return followed(draft, before, after, names);
}

/**
 * The automation a step calls (AU-112), with what it already gave to the fields the new one asks for by the same key:
 * the others go with the one of before, so publishing never stops on a field nothing shows.
 */
export function callOther(
  draft: Automation,
  step: string,
  automation: string,
  asked: readonly { key: string }[],
): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before) return draft;
  const { [CALL_PARAMS.fields]: given, ...params } = before.params;
  const kept = (Array.isArray(given) ? given : []).filter((x) =>
    asked.some((f) => f.key === (x as { key?: unknown } | null)?.key),
  );
  const after: Step = {
    ...before,
    params: {
      ...params,
      [CALL_PARAMS.automation]: automation,
      ...(kept.length ? { [CALL_PARAMS.fields]: kept } : {}),
    },
  };
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/**
 * The page of a step that works with one (AU-134), or its page with its block and as what that block takes a result, or
 * with its control: they are written together, so another page leaves no block or control of the one before, another kind
 * of block none of its fields, and another control no fixed value of the last one.
 */
export function showIn(
  draft: Automation,
  step: string,
  at: { page: string; block?: string; as?: ShownAs; control?: string },
): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before) return draft;
  const { page: _p, block: _b, as: _a, control, ...rest } = before.params;
  if (control !== undefined && control !== at.control && !isExpr(rest.value)) delete rest.value;
  const after = withoutLeftovers({
    ...before,
    params: {
      page: at.page,
      ...(at.block && at.as ? { block: at.block, as: at.as } : {}),
      ...(at.control ? { control: at.control } : {}),
      ...rest,
    },
  });
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/**
 * The step without what hangs from another parameter that no longer holds its value: «Etiqueta» and «Valor» go with
 * «Gráfica» (AU-222), the options of «Preguntar» with «Una opción» and «Varias opciones» (task 234). They are not parameters
 * of the step as it is, nothing shows them, and validation refuses a step that holds one (AU-126).
 */
function withoutLeftovers(step: Step): Step {
  const declared = [...(specOf(step.type)?.params ?? []), ...(actionOf(step)?.params ?? [])];
  const shown = new Set(paramsOf(step).map((p) => p.key));
  const left = (key: string) => !shown.has(key) && declared.some((p) => p.key === key && p.when);
  if (!Object.keys(step.params).some(left)) return step;
  return {
    ...step,
    params: Object.fromEntries(Object.entries(step.params).filter(([key]) => !left(key))),
  };
}

/**
 * The draft with `after` in place of `before`, and its name following it while it is still the automatic one, with
 * its number if it took one (AU-86).
 */
function followed(draft: Automation, before: Step, after: Step, names: Namer): Automation {
  let out: Automation = {
    ...draft,
    steps: draft.steps.map((s) => (s.id === before.id ? after : s)),
  };
  const was = names.auto(before);
  const next = names.auto(after);
  // A change that is not in the name leaves it, number and all («Limitar 2» stays «Limitar 2»).
  if (next === was) return out;
  const automatic =
    before.name === was ||
    (before.name.startsWith(`${was} `) && /^\d+$/.test(before.name.slice(was.length + 1)));
  if (automatic) {
    const now = uniqueName(out, next, before.id);
    if (now !== before.name) out = renamed(out, before.id, now);
  }
  return out;
}

/**
 * `renameStep`, keeping each step it did not change as it was: a card is drawn again only when its step changes
 * (A-15: a rename in an automation of 200 steps redraws the steps that cite it, not all of them).
 */
function renamed(draft: Automation, step: string, name: string): Automation {
  const out = renameStep(draft, step, name);
  return {
    ...out,
    steps: out.steps.map((s, i) => {
      const was = draft.steps[i];
      return was && JSON.stringify(was) === JSON.stringify(s) ? was : s;
    }),
  };
}

/** An added option taken away (AU-76): its key leaves `step.params`, so it is its default again. */
export function removeOption(draft: Automation, step: string, key: string): Automation {
  const before = draft.steps.find((s) => s.id === step);
  if (!before || !(key in before.params)) return draft;
  const { [key]: _gone, ...params } = before.params;
  const after = withoutLeftovers({ ...before, params });
  return { ...draft, steps: draft.steps.map((s) => (s.id === step ? after : s)) };
}

/** One of the six settings (AU-78); set to its default, it leaves `step.settings`. */
export function setSetting<K extends keyof StepSettings>(
  draft: Automation,
  step: string,
  key: K,
  value: StepSettings[K],
): Automation {
  return {
    ...draft,
    steps: draft.steps.map((s) => {
      if (s.id !== step) return s;
      const settings: StepSettings = { ...s.settings };
      if (value === undefined || JSON.stringify(value) === JSON.stringify(SETTINGS_DEFAULTS[key]))
        delete settings[key];
      else settings[key] = value;
      const { settings: _gone, ...rest } = s;
      return Object.keys(settings).length ? { ...rest, settings } : rest;
    }),
  };
}

/**
 * Another action for a step (AU-82): the parameters the two actions share by key and control keep their values,
 * the rest go, and `dropped` names the ones that had a value the owner wrote, in the panel's order, for the notice.
 * The «Permiso» never passes from one action to another: a «Sí» given to create is not one given to remove
 * (AU-188); the new action gets the one it is born with (`bornParams`, AU-187).
 */
export function changeAction(
  draft: Automation,
  step: string,
  action: string,
  names: Namer,
): { draft: Automation; dropped: string[] } {
  const before = draft.steps.find((s) => s.id === step);
  if (before && isPeople(before.type)) return changePeople(draft, before, action, names);
  const spec = before && specOf(before.type);
  const next = spec?.actions.find((a) => a.key === action);
  if (!before || !spec || !next || before.params[ACTION] === action) return { draft, dropped: [] };
  const was = [...spec.params, ...(actionOf(before)?.params ?? [])];
  const now = [...spec.params, ...next.params];
  const born = bornParams(before.type, action);
  const params: Record<string, ParamValue> = { [ACTION]: action, ...born };
  const gone = new Set<string>();
  for (const [key, value] of Object.entries(before.params)) {
    // The «Permiso» is the new action's own, never carried nor reported as lost (AU-188).
    if (key === ACTION || key === PERMISSION) continue;
    const p = was.find((q) => q.key === key);
    const q = now.find((x) => x.key === key);
    if (p && q && sameKind(p, q)) params[key] = value;
    else if (!isEmpty(value)) gone.add(key);
  }
  // In the panel's order; what the panel did not show (no parameter of the action it had) after it.
  const shown = rowsOf(before).map((r) => r.param.key);
  const dropped = [
    ...shown.filter((k) => gone.has(k)),
    ...[...gone].filter((k) => !shown.includes(k)),
  ];
  return { draft: followed(draft, before, { ...before, params }, names), dropped };
}

const isPeople = (type: string) => (PEOPLE_ACTIONS as readonly string[]).includes(type);

/**
 * «Avisar» ⇄ «Preguntar» (AU-248, decision 29 of §10), as another action of «Colección»: the step becomes the other
 * type with what both share kept (the text, which «Preguntar» calls its question, «Por dónde», «Dónde» and «Se
 * ejecuta»); what only one has goes and is named in `dropped`. Going to «Avisar», the arrows out of «sin respuesta»
 * go with it: an «Avisar» has one way out.
 */
function changePeople(
  draft: Automation,
  before: Step,
  action: string,
  names: Namer,
): { draft: Automation; dropped: string[] } {
  if (!isPeople(action) || before.type === action) return { draft, dropped: [] };
  const textOf = (type: string) => (type === ASK_TYPE ? ASK_PARAMS.question : NOTIFY_PARAMS.text);
  const shared: Record<string, string> = {
    [textOf(before.type)]: textOf(action),
    [NOTIFY_PARAMS.via]: NOTIFY_PARAMS.via,
    [NOTIFY_PARAMS.where]: NOTIFY_PARAMS.where,
    [NOTIFY_PARAMS.mode]: NOTIFY_PARAMS.mode,
  };
  const params: Record<string, ParamValue> = {};
  const gone = new Set<string>();
  for (const [key, value] of Object.entries(before.params)) {
    const to = shared[key];
    if (to) params[to] = value;
    else if (!isEmpty(value)) gone.add(key);
  }
  // «Por dónde» as he saw it: one never written reads its type's born value, which the other type's differs from.
  if (!(NOTIFY_PARAMS.via in params))
    params[NOTIFY_PARAMS.via] = [...VIA_BORN[before.type === ASK_TYPE ? "ask" : "notify"]];
  // Only «Preguntar» calls (D-127): by that alone, what it tells goes as a notice.
  const via = params[NOTIFY_PARAMS.via];
  if (action !== ASK_TYPE && Array.isArray(via) && via.includes("call")) {
    const rest = via.filter((v) => v !== "call");
    params[NOTIFY_PARAMS.via] = rest.length ? rest : ["notification"];
    gone.add(ASK_PARAMS.via);
  }
  const shown = rowsOf(before).map((r) => r.param.key);
  const dropped = [
    ...shown.filter((k) => gone.has(k)),
    ...[...gone].filter((k) => !shown.includes(k)),
  ];
  const after: Step = { ...before, type: action, params };
  let out = followed(draft, before, after, names);
  if (action !== ASK_TYPE)
    out = {
      ...out,
      arrows: out.arrows.filter((a) => !(a.from.step === before.id && a.from.output === NO_ANSWER)),
    };
  return { draft: out, dropped };
}

/** Whether a value of `p` is a value of `q`: the same control over the same things («Límite» in two actions). */
function sameKind(p: ParamSpec, q: ParamSpec): boolean {
  const kind = (x: ParamSpec) =>
    JSON.stringify({
      control: x.control,
      of: "of" in x ? x.of : undefined,
      options: "options" in x ? x.options : undefined,
      over: "over" in x ? x.over : undefined,
      columns: "columns" in x ? x.columns.map((c) => [c.key, c.control]) : undefined,
    });
  return kind(p) === kind(q);
}

/**
 * A name the owner wrote (AU-86): trimmed; refused when empty; where another step has it, with a number. The citations
 * that named the step name it still (`renameStep`).
 */
export function rename(draft: Automation, step: string, name: string): Automation {
  const trimmed = name.trim();
  const target = draft.steps.find((s) => s.id === step);
  if (!trimmed || !target) return draft;
  const unique = uniqueName(draft, trimmed, step);
  return unique === target.name ? draft : renamed(draft, step, unique);
}
