/**
 * What is written of a function and not saved yet (docs/automatizaciones.md AU-147): «Funciones» saves with a button,
 * so closing it, looking at another one or a reload loses nothing. In the tab's own storage, as its place is
 * (core/placeKept.ts), and only of the account that wrote it.
 */
import type { FunctionDoc } from "@boni/automations";
import { useSyncExternalStore } from "react";

export interface FunctionDraft {
  /** The saved one it changes, by the `rev` it was read at; null: a new one. */
  id: string | null;
  rev: number;
  fn: FunctionDoc;
}
/** The key of the only new one: «Nueva función» goes on with what was left of it. */
export const NEW = "";
export type FunctionDrafts = Readonly<Record<string, FunctionDraft>>;

/** One key for each account, so what one left is there when it is back in this window. */
const keyOf = (user: string) => `boni:functions:${user}`;
const read = new Map<string, FunctionDrafts>();
const heard = new Set<() => void>();

export function draftsKept(user: string): FunctionDrafts {
  const known = read.get(user);
  if (known) return known;
  let drafts: FunctionDrafts = {};
  try {
    const k = JSON.parse(sessionStorage.getItem(keyOf(user)) ?? "null");
    if (k && typeof k === "object" && !Array.isArray(k)) drafts = k;
  } catch {}
  read.set(user, drafts);
  return drafts;
}

/** What is written of one, kept at once; null: nothing left to save. */
export function keepDraft(user: string, key: string, d: FunctionDraft | null) {
  const { [key]: _was, ...rest } = draftsKept(user);
  const drafts = d ? { ...rest, [key]: d } : rest;
  read.set(user, drafts);
  try {
    if (Object.keys(drafts).length) sessionStorage.setItem(keyOf(user), JSON.stringify(drafts));
    else sessionStorage.removeItem(keyOf(user));
  } catch {}
  for (const hear of heard) hear();
}

/** Those of `user`, followed: a «Deshacer» may bring one back with the screen closed and opened again. */
export const useDrafts = (user: string): FunctionDrafts =>
  useSyncExternalStore(
    (hear) => {
      heard.add(hear);
      return () => heard.delete(hear);
    },
    () => draftsKept(user),
  );
