/**
 * Collections shared between two accounts of one server (docs/datos.md §12.3, D-139) as the server gives them
 * (`/api/shares`, what this account shares; `/api/shared`, what is shared with it), and what someone is writing in one
 * that is not their own: it is kept here apart from its form, so closing the form or an answer that never comes loses
 * nothing. Every name and value of another account is text, never anything else.
 */
import { newId } from "@boni/entities";
import { create } from "zustand";
import type { DataField, DataValue } from "./agent.ts";
import { useAskBeforeLeaving } from "./leaving.ts";

export const SHARE_LEVELS = ["read", "propose", "write"] as const;
export type ShareLevel = (typeof SHARE_LEVELS)[number];
/** The text of a record, among the fields of a share. */
export const TEXT = "$body";

/** One collection of this account that another one reaches. */
export interface OwnShare {
  type: string;
  account: number;
  name: string;
  level: ShareLevel;
  fields: string[];
  /** Another each time it is shared or changed: a change says which one it was made over. */
  key: string;
}
export interface OwnShares {
  /** Who it can share with; `keeps`: false, only who keeps the server can share with someone new. */
  people: { id: number; name: string }[];
  shares: OwnShare[];
  keeps: boolean;
}
export interface SharedCollection {
  owner: { id: number; name: string };
  id: string;
  name: string;
  icon: string;
  level: ShareLevel;
  /** The field that names a record. */
  title: string;
  /** Whether the text of its records is shown. */
  text: boolean;
  /** The column whose sign says whether it was spent or earned: one with no amount yet asks which (D-144). */
  signed?: string;
  fields: DataField[];
}
export interface SharedRow {
  id: string;
  values: Record<string, DataValue>;
  body?: string;
  bodyMark?: string;
}
export interface SharedRows {
  collection: SharedCollection;
  rows: SharedRow[];
  total: number;
  next: string | null;
  mark: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A level this app does not know may do nothing here. */
const levelOf = (v: unknown): ShareLevel => SHARE_LEVELS.find((l) => l === v) ?? "read";
const personOf = (v: unknown) =>
  isObj(v) && typeof v.id === "number" && text(v.name) ? [{ id: v.id, name: text(v.name) }] : [];

export function parseOwnShares(v: unknown): OwnShares {
  const o = isObj(v) ? v : {};
  return {
    people: list(o.people).flatMap(personOf),
    keeps: o.keeps === true,
    shares: list(o.shares).flatMap((s): OwnShare[] =>
      isObj(s) && text(s.type) && typeof s.account === "number"
        ? [
            {
              type: text(s.type),
              account: s.account,
              name: text(s.name),
              level: levelOf(s.level),
              fields: list(s.fields).filter((f): f is string => typeof f === "string"),
              key: text(s.key),
            },
          ]
        : [],
    ),
  };
}

export function parseShared(v: unknown): SharedCollection | null {
  const owner = isObj(v) ? personOf(v.owner)[0] : undefined;
  if (!isObj(v) || !owner || !text(v.id) || !text(v.title)) return null;
  return {
    owner,
    id: text(v.id),
    name: text(v.name),
    icon: text(v.icon),
    level: levelOf(v.level),
    title: text(v.title),
    text: v.text === true,
    ...(text(v.signed) ? { signed: text(v.signed) } : {}),
    fields: list(v.fields).flatMap((f): DataField[] =>
      isObj(f) && text(f.id) && text(f.type)
        ? [
            {
              id: text(f.id),
              name: text(f.name),
              type: text(f.type),
              ...(Array.isArray(f.options)
                ? {
                    options: f.options.flatMap((x) =>
                      isObj(x) && text(x.id)
                        ? [
                            {
                              id: text(x.id),
                              name: text(x.name),
                              ...(text(x.color) ? { color: text(x.color) } : {}),
                            },
                          ]
                        : [],
                    ),
                  }
                : {}),
            },
          ]
        : [],
    ),
  };
}
export const parseSharedList = (v: unknown): SharedCollection[] =>
  list(isObj(v) ? v.collections : null).flatMap((c) => parseShared(c) ?? []);

export function parseSharedRow(v: unknown): SharedRow | null {
  if (!isObj(v) || !text(v.id)) return null;
  return {
    id: text(v.id),
    values: (isObj(v.values) ? v.values : {}) as Record<string, DataValue>,
    ...(typeof v.body === "string" ? { body: v.body, bodyMark: text(v.bodyMark) } : {}),
  };
}
/** Its rows, or null when nothing changed since the mark it was asked with. */
export function parseSharedRows(v: unknown): SharedRows | null {
  if (!isObj(v) || v.same === true) return null;
  const collection = parseShared(v.collection);
  if (!collection) throw new Error("not a shared collection");
  const rows = list(v.rows).flatMap((r) => parseSharedRow(r) ?? []);
  return {
    collection,
    rows,
    total: typeof v.total === "number" ? v.total : rows.length,
    next: text(v.next) || null,
    mark: text(v.mark) || null,
  };
}

// ------------------------------------------------------------------ what is being written

/** What someone changes of one record, or writes for a new one. */
export interface SharedDraft {
  /** Only the fields touched: the text of an input, or the value of a box or a choice. */
  typed: Record<string, string | string[] | boolean>;
  body?: string;
  /** Of one that had no amount, where it has a sign: earned, not spent. */
  earned?: boolean;
  /** The record as it was when they began: what the server compares with what there is (none: a new one). */
  from: SharedRow | null;
  /** The id a new one is asked with, the same each time: an answer that was lost makes no second one. */
  id: string;
  /** Fields someone else changed meanwhile; `$body`, the text. */
  changed: string[];
  /** The collection as it was: what is written can still be read once it is not shared any more. */
  c: SharedCollection;
}
export const newDraft = (c: SharedCollection, from: SharedRow | null): SharedDraft => ({
  ...{ typed: {}, from, id: newId("e"), changed: [], c },
});

const useDrafts = create<Record<string, SharedDraft>>(() => ({}));
/** Whose it is, the collection and the record: another account of this device never meets it. */
export const draftKey = (of: string, c: Pick<SharedCollection, "owner" | "id">, row: string) =>
  JSON.stringify([of, c.owner.id, c.id, row]);
/** Whose a draft is and of which record (`draftKey`). */
export const draftOf = (key: string) => {
  const [of, owner, id, row] = JSON.parse(key) as [string, number, string, string];
  return { of, owner, id, row };
};
export const useSharedDraft = (key: string): SharedDraft | null => useDrafts((s) => s[key] ?? null);
export const sharedDraft = (key: string): SharedDraft | null => useDrafts.getState()[key] ?? null;
/** The keys of what is half written, to mark it in the list. */
export const useSharedDrafts = () => useDrafts();
export function setSharedDraft(key: string, next: SharedDraft | null) {
  const { [key]: _, ...rest } = useDrafts.getState();
  const holds = next && (next.body !== undefined || Object.keys(next.typed).length > 0);
  useDrafts.setState(holds ? { ...rest, [key]: next } : rest, true);
}
/** In a browser a reload asks first while something of these is written and not saved. */
export const useAskAboutShared = () =>
  useAskBeforeLeaving(useDrafts((s) => Object.keys(s).length > 0));
