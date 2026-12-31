/**
 * The calculations and the buttons of a view he built (docs/vistas.md §4), in the app: the values of the rows on the screen
 * go to the server's code box and what it gives is kept while they do not change; and what a button puts in its row,
 * which `editRowValues` (store.ts) changes as if by hand, with its «Deshacer».
 */
import { checkValue, plainName } from "@boni/entities";
import {
  amountOf,
  calcSlots,
  OWN_LIMITS,
  type OwnSet,
  type OwnViewSpec,
  slotTakes,
} from "@boni/views";
import { useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import {
  type CalcFailed,
  type CalcValue,
  type DataField,
  type DataRow,
  type DataType,
  type DataValue,
  fieldEditable,
} from "./core/agent.ts";
import { ApiError } from "./core/api.ts";
import { completeUrl } from "./core/cellInput.ts";
import { deviceZone, nowIso, today } from "./core/clock.ts";
import { useDeviceDay } from "./deviceDay.ts";
import { ownColumnsOf } from "./ownViews.ts";
import { agentApi, memoriesKey, useStore } from "./store.ts";

type Missed = "offline" | "no-box" | "error";
interface Known {
  /** What each row gives, by what it was asked with (`key` in `useCalcs`): one value per calculation. */
  values: ReadonlyMap<string, readonly CalcValue[]>;
  /** The ones that failed, by what the row was asked with: the place of each calculation and why. */
  failed: ReadonlyMap<string, ReadonlyMap<number, CalcFailed>>;
  /**
   * The ones that could not be asked for: the network, or the box. Not again by themselves with each redraw, only once
   * the server is back or he says so.
   */
  missed: ReadonlyMap<string, Missed>;
}
const NOTHING: Known = { values: new Map(), failed: new Map(), missed: new Map() };
export const useCalcsKnown = create<Known>(() => NOTHING);
/** How many rows are kept besides those on the screen. */
const KEPT = 5_000;
/** The ones on their way. */
const asked = new Set<string>();
/** What each view on the screen shows, so that none of it is dropped. */
const drawn = new Map<object, ReadonlySet<string>>();
/** Whose they are: with another account in, none is kept. */
let shownOf: string | null = null;

/** A value as the code reads it: an amount's number, an option's name, a record's title; null when it has none. */
export function calcInput(
  f: DataField,
  v: DataValue | undefined,
  titles: Readonly<Record<string, string>>,
): unknown {
  if (f.type === "checkbox") return v === true;
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  const named = (id: unknown) =>
    f.type === "relation"
      ? (titles[String(id)] ?? null)
      : (f.options?.find((o) => o.id === id)?.name ?? null);
  switch (f.type) {
    case "file":
      return null;
    case "money":
      return amountOf(v);
    case "select":
      return named(v);
    case "multiselect":
    case "relation":
      return Array.isArray(v) ? v.map(named).filter((x) => x !== null) : named(v);
    default:
      return v;
  }
}

/** The column each slot has in a place, where it is there and fits. */
export const slotFields = (
  spec: OwnViewSpec,
  slots: Readonly<Record<string, string>>,
  type: DataType,
  types: readonly DataType[] | null,
): Map<string, DataField> => {
  const columns = ownColumnsOf(type, types);
  return new Map(
    spec.slots.flatMap((s) => {
      const c = columns.find((x) => x.id === slots[s.id]);
      const f = c && slotTakes(s.kind, c) && type.fields.find((x) => x.id === c.id);
      return f ? [[s.id, f] as const] : [];
    }),
  );
};

export interface Calcs {
  /** What a calculation gives for a row; undefined while it is waited for. */
  of: (row: DataRow, calc: string) => CalcValue | undefined;
  /** The ones that failed, with why. */
  failed: { name: string; why: string; limit: boolean }[];
  missed: Missed | null;
  again: () => void;
}

/** The calculations of a view for the rows that are drawn, asked for as their values change. */
export function useCalcs(
  type: DataType,
  spec: OwnViewSpec,
  slots: Readonly<Record<string, string>>,
  rows: readonly DataRow[],
  titles: Readonly<Record<string, string>>,
): Calcs {
  const known = useCalcsKnown();
  const types = useStore((s) => s.dataTypes);
  const back = useStore((s) => s.back);
  const calcs = spec.calcs ?? [];
  const codes = calcs.map((c) => c.code);
  const all = JSON.stringify(codes);
  const lang = useStore((s) => s.settings.language);
  // Some seconds into the day: the server, whose clock the code reads, is in it too.
  const day = useDeviceDay(5_000);
  const inputs = useMemo(() => {
    const out = new Map<string, { key: string; input: Record<string, unknown> }>();
    if (!calcs.length) return out;
    const fields = slotFields(spec, slots, type, types);
    const read = calcSlots(spec);
    for (const r of rows) {
      const input: Record<string, unknown> = { title: String(r.values[type.titleField] ?? "") };
      for (const id of read) {
        const f = fields.get(id);
        input[id] = f ? calcInput(f, r.values[f.id], titles) : null;
      }
      out.set(r.id, { key: `${day}|${lang}|${all}|${JSON.stringify(input)}`, input });
    }
    return out;
  }, [all, day, lang, spec, slots, type, types, rows, titles]);
  const account = useStore(memoriesKey);
  const me = useRef({}).current;
  const ask = (again: boolean) => {
    if (shownOf !== account) {
      asked.clear();
      useCalcsKnown.setState(NOTHING);
    }
    shownOf = account;
    const keys = [...inputs.values()].map((x) => x.key);
    drawn.set(me, new Set(keys));
    if (again) forget(keys);
    const { values, missed } = useCalcsKnown.getState();
    const left = new Map<string, Record<string, unknown>>();
    for (const { key, input } of inputs.values())
      if (!asked.has(key) && !missed.has(key) && !values.has(key)) left.set(key, input);
    if (left.size) void work(codes, [...left], lang);
  };
  useEffect(() => ask(false), [inputs]);
  // The ones that could not be asked for, again once the server is back.
  useEffect(() => ask(true), [back, account]);
  useEffect(() => () => void drawn.delete(me), [me]);
  return {
    of: (row, calc) => {
      const at = calcs.findIndex((c) => c.id === calc);
      return known.values.get(inputs.get(row.id)?.key ?? "")?.[at];
    },
    failed: calcs.flatMap((c, i) => {
      for (const { key } of inputs.values()) {
        const why = known.failed.get(key)?.get(i);
        if (why) return [{ name: c.name, why: why.message, limit: !!why.limit }];
      }
      return [];
    }),
    missed: calcs.length ? firstOf(inputs.values(), (x) => known.missed.get(x.key)) : null,
    again: () => ask(true),
  };
}

const firstOf = <T, V>(list: Iterable<T>, of: (x: T) => V | undefined): V | null => {
  for (const x of list) {
    const v = of(x);
    if (v !== undefined) return v;
  }
  return null;
};
/** The ones that could not be asked for, and the ones stopped for taking too much, are asked for again. */
function forget(keys: readonly string[]) {
  const s = useCalcsKnown.getState();
  const slow = (k: string) => [...(s.failed.get(k)?.values() ?? [])].some((f) => f.limit);
  const gone = new Set(keys.filter((k) => s.missed.has(k) || slow(k)));
  if (!gone.size) return;
  const but = <V>(m: ReadonlyMap<string, V>) => new Map([...m].filter(([k]) => !gone.has(k)));
  useCalcsKnown.setState({
    values: but(s.values),
    failed: but(s.failed),
    missed: but(s.missed),
  });
}

async function work(codes: string[], left: [string, Record<string, unknown>][], lang: string) {
  const of = shownOf;
  for (const [key] of left) asked.add(key);
  for (let i = 0; i < left.length; i += OWN_LIMITS.calcRows) {
    const some = left.slice(i, i + OWN_LIMITS.calcRows);
    try {
      const got = await agentApi.ownCalcs(
        codes,
        some.map(([, input]) => input),
        deviceZone(),
        lang,
      );
      if (of !== shownOf) return;
      useCalcsKnown.setState((s) => {
        const [values, failed] = [roomIn(s.values), roomIn(s.failed)];
        some.forEach(([key], n) => {
          values.set(
            key,
            codes.map((_, c) => got.values[c]?.[n] ?? null),
          );
        });
        for (const f of got.failed)
          for (const n of f.rows) {
            const key = some[n]?.[0];
            if (key) failed.set(key, new Map(failed.get(key)).set(f.calc, f));
          }
        return { values, failed };
      });
      for (const [key] of some) asked.delete(key);
    } catch (e) {
      if (of !== shownOf) return;
      const why =
        !(e instanceof ApiError) || e.status === 0
          ? "offline"
          : e.code === "no-box"
            ? "no-box"
            : "error";
      return useCalcsKnown.setState((s) => {
        const missed = roomIn<Missed>(s.missed);
        for (const [key] of left.slice(i)) {
          asked.delete(key);
          missed.set(key, why);
        }
        return { missed };
      });
    }
  }
}
/** A copy with room for more: over `KEPT`, without the ones that no view on the screen shows. */
function roomIn<V>(known: ReadonlyMap<string, V>): Map<string, V> {
  if (known.size <= KEPT) return new Map(known);
  const seen = [...drawn.values()];
  return new Map([...known].filter(([key]) => seen.some((x) => x.has(key))));
}

/** What a button puts in a column of its row; undefined when that column cannot hold it, and the button is not drawn. */
export function putInto(
  f: DataField,
  v: CalcValue | undefined,
  now = false,
  had?: DataValue,
): DataValue | undefined {
  if (now) return f.type === "date" ? today() : f.type === "datetime" ? nowIso() : undefined;
  const said = typeof v === "string" ? v.trim() : v;
  if (said === null || said === undefined || said === "") return null;
  const n = typeof said === "number" ? said : null;
  const text = String(said);
  let value: DataValue | undefined;
  switch (f.type) {
    case "money":
      // In the money the row has, as an amount written in its cell (core/cellInput.ts).
      value =
        n === null
          ? undefined
          : {
              amount: n,
              currency: typeof had === "object" && had && "currency" in had ? had.currency : "EUR",
            };
      break;
    case "duration":
      value = n === null ? undefined : Math.round(n);
      break;
    case "text":
    case "longtext":
    case "phone":
      value = text;
      break;
    case "url":
      value = completeUrl(text);
      break;
    case "select":
    case "multiselect": {
      const o = f.options?.find((x) => plainName(x.name) === plainName(text));
      value = o && (f.type === "select" ? o.id : [o.id]);
      break;
    }
    // What points to another record or to a file is no value that a view can say.
    case "relation":
    case "file":
      return undefined;
    default:
      value = said;
  }
  if (value === undefined) return undefined;
  // Checked as the server does, so that what a button would put is never refused by its shape.
  const r = checkValue(f as Parameters<typeof checkValue>[0], value);
  return r.ok ? (r.value as DataValue) : undefined;
}
/**
 * The values a button would put in this row, by column; null: it cannot here, and is not drawn;
 * "waiting" for a calculation, or with nothing to change: it is there and is not pressed. */
export function wouldPut(
  set: Readonly<Record<string, OwnSet>>,
  fields: ReadonlyMap<string, DataField>,
  type: DataType,
  row: DataRow,
  calc: (id: string) => CalcValue | undefined,
): { field: string; value: DataValue }[] | "waiting" | null {
  const out: { field: string; value: DataValue }[] = [];
  let waits = false;
  for (const [slot, to] of Object.entries(set)) {
    const f = fields.get(slot);
    if (!f || !fieldEditable(type, f.id, row)) return null;
    if (typeof to === "object" && "calc" in to) {
      const v = calc(to.calc);
      if (v === undefined || v === null) {
        waits = true;
        continue;
      }
      const value = putInto(f, v, false, row.values[f.id]);
      if (value === undefined) return null;
      out.push({ field: f.id, value });
    } else {
      const value =
        typeof to === "object" ? putInto(f, null, true) : putInto(f, to, false, row.values[f.id]);
      if (value === undefined) return null;
      out.push({ field: f.id, value });
    }
  }
  const same = out.every(
    (x) => JSON.stringify(x.value) === JSON.stringify(row.values[x.field] ?? null),
  );
  return waits || same ? "waiting" : out;
}
