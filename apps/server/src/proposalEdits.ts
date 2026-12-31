import {
  type Json,
  type MemoryPart,
  plain,
  REPLY_TOOL,
  readStore,
  replyText,
  type Val,
} from "@boni/agent";
import {
  END_PARTS,
  endsBeforeStart,
  moveEnd,
  START_PARTS,
  systemTimeZone,
  WHEN_PARTS,
  type WhenPart,
  type WhenParts,
} from "@boni/calendar";
import { type FieldDef, isDay, rolesOf, type Schema } from "@boni/entities";
import type { ProposalRow, UserStore } from "@boni/store";
import { runRowOf } from "./automations/acceptRunName.ts";
import { taskDoneField } from "./calendarStore.ts";
import { lackedBy } from "./intoRecord.ts";
import { dueField } from "./mailTargets.ts";
import { timeSuggested } from "./proposalReading.ts";

/** What the server and the card say of a proposal whose end would be before its start: it is not accepted (problem 26). */
export const END_BEFORE_START = "end-before-start";

/** The key of each field that says when a record of a collection is, by the part its role gives it. */
export function whenKeys(schema: Schema, type: string): Partial<Record<WhenPart, string>> {
  const roles = rolesOf(schema, type);
  const fields = schema.types[type]?.fields ?? [];
  const out: Partial<Record<WhenPart, string>> = {};
  for (const part of WHEN_PARTS) {
    const key = roles[part] && fields.find((f) => f.id === roles[part])?.key;
    if (key) out[part] = key;
  }
  return out;
}

/** The parts of a record's when among its values by field key. */
export const whenParts = (
  keys: Partial<Record<WhenPart, string>>,
  values: Readonly<Record<string, unknown>>,
): WhenParts =>
  Object.fromEntries(Object.entries(keys).map(([part, key]) => [part, values[key] ?? null]));

/**
 * The owner's corrections to a proposal before accepting it (decided 2026-10-23: from the inbox's card he may rename the
 * row and change the collection it goes to; the system takes it as a prediction error and learns from it, see
 * mailReview.ts). Turned into the agent's edits by code: the title replaced; in another collection the title,
 * the note and the day move (the day to that collection's date field), and what was chosen among the first
 * collection's options does not. Null fields: nothing to change. `done` ("Ya lo hice", decided 2026-10-23): the task
 * is made already marked done (its calendar's task column), and the reading counts as right. `values` (decided
 * 2026-11-02): any other property of the collection it goes to, by its field's key, checked against the field (an
 * option by its id, a relation by the id of a record of its target; null clears it). A start moved with no end given
 * takes its end with it, so it lasts the same, and an end before its start is refused (problem 26), both in `tz`.
 */
export function acceptEdits(
  store: UserStore,
  p: ProposalRow,
  req: { title?: unknown; collection?: unknown; done?: unknown; values?: unknown },
  tz: string = systemTimeZone(),
): { type?: string; values?: Record<string, Json | null> } | { error: string } {
  if (
    req.title === undefined &&
    req.collection === undefined &&
    req.done !== true &&
    req.values === undefined
  )
    return {};
  // «¿Lo recuerdo?» (task 157): what he wrote instead of the model's words. It comes as the card's `title`, which a
  // server before this one refuses for anything but a new record, so it never keeps the model's words as if his.
  if (p.tool === "memory.save") {
    if (req.collection !== undefined || req.done === true || req.values !== undefined)
      return { error: "edit-not-allowed" };
    if (req.title === undefined) return {};
    const words = ownerWords(req.title);
    return words ? { values: { text: words } } : { error: "bad-title" };
  }
  // The answer to a mail (D-146): its text as he left it, and nothing else of it.
  if (p.tool === REPLY_TOOL.name) {
    const said = req.values as { text?: unknown } | undefined;
    if (
      req.title !== undefined ||
      req.collection !== undefined ||
      req.done === true ||
      !said ||
      typeof said !== "object" ||
      Object.keys(said).some((k) => k !== "text")
    )
      return { error: "edit-not-allowed" };
    const text = replyText(said.text);
    return text ? { values: { text } } : { error: "reply-text" };
  }
  // One row of a run's proposal (AU-251) is corrected as a proposal to create, in the collection its step writes.
  const ofRun = runRowOf(p) !== null;
  if (p.tool !== "entities.create" && !ofRun) return { error: "edit-not-allowed" };
  const stored = ofRun ? {} : ((p.args as { values?: { type?: Val; values?: Val } }).values ?? {});
  const ro = readStore(store);
  const types = Object.values(ro.schema().types);
  const viewRows = (p.view as { rows?: { arg: string; value?: unknown }[] } | null)?.rows ?? [];
  const oldKey = ofRun
    ? (viewRows.find((r) => r.arg === "type")?.value ?? null)
    : stored.type
      ? plain(stored.type)
      : null;
  const old = types.find((t) => t.key === oldKey);
  const vals = (
    ofRun
      ? Object.fromEntries(
          viewRows
            .filter((r) => r.arg.startsWith("values."))
            .map((r) => [r.arg.slice("values.".length), r.value]),
        )
      : stored.values
        ? plain(stored.values)
        : {}
  ) as Record<string, Json>;
  if (ofRun && req.collection !== undefined && req.collection !== old?.id)
    return { error: "edit-not-allowed" };
  const titleKey =
    "title" in vals ? "title" : (old?.fields.find((f) => f.id === old.titleField)?.key ?? "title");
  const out: { type?: string; values: Record<string, Json | null> } = { values: {} };
  if (req.title !== undefined) {
    const title = typeof req.title === "string" ? req.title.replace(/\s+/g, " ").trim() : "";
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
    if (!title || [...title].length > 300 || /[\u0000-\u001f\u007f]/.test(title))
      return { error: "bad-title" };
    out.values[titleKey] = title;
  }
  if (req.collection !== undefined && req.collection !== old?.id) {
    const t = types.find((x) => x.id === req.collection);
    if (!t || t.system || t.archived) return { error: "bad-collection" };
    out.type = t.key;
    const dayKey = old?.fields.find(
      (f) => f.type === "date" && typeof vals[f.key] === "string",
    )?.key;
    for (const k of Object.keys(vals))
      if (k !== titleKey && k !== "body" && k !== "$body") out.values[k] = null;
    if (titleKey !== "title") {
      // The title goes under the name every collection has for its title field.
      out.values.title = out.values[titleKey] ?? vals[titleKey] ?? null;
      out.values[titleKey] = null;
    }
    const date = dueField(
      t,
      ro.list(t.id).map((e) => e.entity),
    );
    if (dayKey && date) out.values[date.key] = vals[dayKey] ?? null;
    // The hours go with the day, each to the field that plays its role there (task 47: a meeting corrected from
    // the events to the tasks keeps its 17:00–18:00).
    const schema = ro.schema();
    const fromRoles = old ? rolesOf(schema, old.id) : {};
    const toRoles = rolesOf(schema, t.id);
    const keyOf = (def: typeof t, fid: string | undefined) =>
      fid ? def.fields.find((f) => f.id === fid)?.key : undefined;
    for (const role of ["time", "endTime", "endDate"] as const) {
      const fromKey = old ? keyOf(old, fromRoles[role]) : undefined;
      const toKey = keyOf(t, toRoles[role]);
      if (fromKey && toKey && typeof vals[fromKey] === "string") out.values[toKey] = vals[fromKey];
    }
  }
  if (req.values !== undefined) {
    if (!req.values || typeof req.values !== "object" || Array.isArray(req.values))
      return { error: "bad-values" };
    const t = types.find((x) => x.key === (out.type ?? oldKey));
    if (!t) return { error: "bad-collection" };
    const before = out.type === undefined ? { ...vals, ...out.values } : { ...out.values };
    for (const [k, v] of Object.entries(req.values as Record<string, unknown>)) {
      const f = t.fields.find((x) => x.key === k && !x.archived && !x.hidden);
      if (!f || f.id === t.titleField) return { error: "bad-values" };
      const value = valueFor(f, v, (type, id) => ro.list(type).some((e) => e.entity.id === id));
      if (value === undefined) return { error: "bad-values" };
      out.values[k] = value;
    }
    const given = req.values as Record<string, unknown>;
    const keys = whenKeys(ro.schema(), t.id);
    const has = (part: WhenPart) => {
      const key = keys[part];
      return key !== undefined && given[key] !== undefined;
    };
    const was = whenParts(keys, before);
    if (START_PARTS.some(has) && !END_PARTS.some(has)) {
      const now = whenParts(keys, { ...before, ...out.values });
      const moved = moveEnd(was, now, { tz, endDay: keys.endDate !== undefined });
      for (const [part, v] of Object.entries(moved)) {
        const key = keys[part as WhenPart];
        if (key) out.values[key] = v;
      }
    }
    if (WHEN_PARTS.some(has) && endsBeforeStart(whenParts(keys, { ...before, ...out.values }), tz))
      return { error: END_BEFORE_START };
  }
  if (req.done === true) {
    const key = out.type ?? oldKey;
    const t = types.find((x) => x.key === key);
    const done = t ? taskDoneField(store, t.id) : null;
    if (!done) return { error: "cannot-mark-done" };
    out.values[done.key] = true;
  }
  return out;
}

/** An external calendar's event, as a record's link to it is written. */
const LINK = /^ext:[^:\s]{1,80}:[^\s]{1,300}$/;

/**
 * Whether the owner corrected something of a proposal he accepted: its collection, or any value of it changed, taken out or
 * added. What says nothing against the reading is no correction: the time Boni itself suggested, taken or set alone,
 * «Ya lo hice» and «Enlazar» (docs/fiabilidad.md §3.3).
 */
export function corrected(store: UserStore, p: ProposalRow): boolean {
  const e = p.edits;
  if (!e) return false;
  // «Es el mismo» too: a new record is not what he wanted.
  if (e.type || e.into) return true;
  const key = (p.view as { rows?: { arg: string; value?: unknown }[] } | null)?.rows?.find(
    (r) => r.arg === "type",
  )?.value;
  const type = Object.values(store.schema().types).find((t) => t.key === key);
  const done = type ? taskDoneField(store, type.id)?.key : undefined;
  const changed = Object.entries(e.values ?? {}).filter(
    ([k, { from, to }]) =>
      !(k === done && to === true) && !(from === null && typeof to === "string" && LINK.test(to)),
  );
  if (!changed.length) return false;
  // The suggested time is asked for only when it can be all that changed (A-15: a year of cards is read at once).
  if (changed.some(([, { to }]) => typeof to !== "string" || !/^\d\d:\d\d$/.test(to))) return true;
  const time = timeSuggested(store, p);
  return changed.some(([k, { to }]) => to !== time[k]);
}

/**
 * The external calendar's event a proposal is accepted linked to (task 51: «Enlazar» on a card the calendar already
 * has): its id as the calendar app writes it, or an error when the request carries something else.
 */
export function linkOf(req: unknown): { id: string | null } | { error: string } {
  const v = req && typeof req === "object" ? (req as { link?: unknown }).link : undefined;
  if (v === undefined || v === null) return { id: null };
  if (typeof v !== "string" || !LINK.test(v)) return { error: "bad-link" };
  return { id: v };
}

const TEXT = 2000;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const text = (v: unknown, max = TEXT) =>
  typeof v === "string" && [...v].length <= max && !CONTROL.test(v) ? v : undefined;

/** What the owner wrote for Boni to remember, without the blanks around it; null when it does not fit. */
export const ownerWords = (v: unknown): string | null =>
  text(typeof v === "string" ? v.trim() : null) || null;

/** The part of Memoria he chose on a «¿Lo recuerdo?», if any, or an error. */
export function partOf(
  p: ProposalRow | null,
  req: unknown,
): { part: MemoryPart | null } | { error: string } {
  const v = req && typeof req === "object" ? (req as { part?: unknown }).part : undefined;
  if (v === undefined) return { part: null };
  if (p?.tool !== "memory.save") return { error: "edit-not-allowed" };
  return v === "you" || v === "fact" ? { part: v } : { error: "bad-part" };
}

/**
 * A value the owner typed for a field, as the field keeps it, or undefined when it does not fit: text within bounds,
 * a finite number, a day or a time in their forms, an option by its id, a record of the relation's target by its
 * id (one, or a list when it takes many). Null clears the field. A file never comes this way.
 */
export function valueFor(
  f: FieldDef,
  v: unknown,
  exists: (type: string, id: string) => boolean,
): Json | null | undefined {
  if (v === null) return null;
  switch (f.type) {
    case "text":
    case "longtext":
    case "url":
    case "email":
    case "phone":
      return text(v);
    case "number":
    case "duration":
      return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    case "checkbox":
      return typeof v === "boolean" ? v : undefined;
    case "date":
      return isDay(v) ? v : undefined;
    case "time":
      return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined;
    case "datetime":
      return typeof v === "string" &&
        v.length <= 40 &&
        isDay(v.slice(0, 10)) &&
        Number.isFinite(Date.parse(v))
        ? v
        : undefined;
    case "select":
      return typeof v === "string" && f.options?.some((o) => o.id === v) ? v : undefined;
    case "multiselect":
      return Array.isArray(v) &&
        v.length <= 100 &&
        v.every((x) => typeof x === "string" && f.options?.some((o) => o.id === x))
        ? (v as string[])
        : undefined;
    case "money":
      return v &&
        typeof v === "object" &&
        typeof (v as { amount?: unknown }).amount === "number" &&
        Number.isFinite((v as { amount: number }).amount) &&
        typeof (v as { currency?: unknown }).currency === "string" &&
        (v as { currency: string }).currency.length <= 3
        ? {
            amount: (v as { amount: number }).amount,
            currency: (v as { currency: string }).currency,
          }
        : undefined;
    case "relation": {
      const target = f.relation?.target;
      if (!target) return undefined;
      const ids = Array.isArray(v) ? v : [v];
      if (ids.length > 100 || !ids.every((x) => typeof x === "string" && exists(target, x)))
        return undefined;
      if (f.relation?.many) return ids as string[];
      return ids.length === 1 ? (ids[0] as string) : undefined;
    }
    default:
      return undefined;
  }
}

/** The id of the record a proposal is accepted as the same thing as («Es el mismo», task 58), or an error. */
export function intoOf(req: unknown): { id: string | null } | { error: string } {
  const v = req && typeof req === "object" ? (req as { into?: unknown }).into : undefined;
  if (v === undefined || v === null) return { id: null };
  if (typeof v !== "string" || !/^e_[0-9a-z]{6,60}$/.test(v)) return { error: "bad-into" };
  return { id: v };
}

/**
 * What of a proposal to create goes into the record it is the same thing as (task 58): each of its values (the owner's
 * corrections over the proposal's) whose field the record's collection has and the record leaves empty, by that
 * field's key; the rest (its title, a day it already has, a field the collection lacks) is taken out (null).
 * Nothing of the record is overwritten.
 */
export function mergeInto(
  store: UserStore,
  p: ProposalRow,
  into: string,
  values: Record<string, Json | null>,
): { values: Record<string, Json | null> } | { error: string } {
  const stored = (p.args as { values?: { values?: Val } }).values ?? {};
  const all = {
    ...((stored.values ? plain(stored.values) : {}) as Record<string, Json>),
    ...values,
  };
  const goes = lackedBy(store, into, all);
  if (!goes) return { error: "no-such-record" };
  const out: Record<string, Json | null> = {};
  for (const k of Object.keys(all)) out[k] = goes[k] ?? null;
  return { values: out };
}
