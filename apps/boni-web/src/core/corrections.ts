/**
 * What the owner is correcting in a proposal («Corregir»), by the proposal's id: kept apart from its card, so going
 * back to another place of the app and coming again finds it as he left it (task 217, problem 88). It ends when he
 * cancels it or decides the proposal; a reload asks first while something in it is changed.
 */
import type { WhenParts } from "@boni/calendar";
import { create } from "zustand";
import type { DataValue } from "./agent.ts";
import { useAskBeforeLeaving } from "./leaving.ts";

/** A proposal's values as its card shows them, and the last start and end the proposal gave or the person set. */
export interface Corrected {
  values: Record<string, DataValue>;
  /** What an end is moved from: never one this card worked out, which may have been cut at midnight. */
  when?: WhenParts;
}
/** The kinds of field whose value is a text: any other's comes in a card as the text of its value (`ConfirmRow`). */
const TEXTS = new Set(["text", "longtext", "select", "date", "time", "datetime", "url", "email"]);
/**
 * A value of a card as its field holds it: a card says every value as text («true», «7», «["o_casa"]»), and a box, a
 * number or a list painted from that text would show another than the one proposed.
 */
export function proposedValue(type: string | undefined, v: DataValue): DataValue {
  if (typeof v !== "string" || type === undefined || TEXTS.has(type)) return v;
  // A phone and the id of one row are texts that may read as a number.
  if (type === "phone" || (type === "relation" && !v.startsWith("["))) return v;
  try {
    return JSON.parse(v) as DataValue;
  } catch {
    return v;
  }
}
/** A correction not taken: why, whether its field is open and says it itself, and whether it was the end's order. */
export interface Refused {
  why: string;
  open: boolean;
  order?: boolean;
}
export interface Correction extends Corrected {
  title: string;
  collection: string;
  /** Its other properties are unfolded. */
  open: boolean;
  /** The fields whose last correction was not taken. */
  refused: Record<string, Refused>;
  /** What it started from, as text: something is changed while it is not that. */
  first: string;
}

const useCorrections = create<Record<string, Correction>>(() => ({}));

const said = (c: Pick<Correction, "title" | "collection" | "values">) =>
  JSON.stringify([c.title, c.collection, c.values]);
export const correctionOf = (
  c: Pick<Correction, "title" | "collection" | "values">,
): Correction => ({
  ...c,
  open: false,
  refused: {},
  first: said(c),
});

export const useCorrectionOf = (id: string): Correction | null =>
  useCorrections((s) => s[id] ?? null);

/** What is written in a proposal now, to give it back if its decision is taken back. */
export const correctionNow = (id: string): Correction | null =>
  useCorrections.getState()[id] ?? null;

export function setCorrection(
  id: string,
  next: Correction | null | ((now: Correction | null) => Correction | null),
) {
  const all = useCorrections.getState();
  const to = typeof next === "function" ? next(all[id] ?? null) : next;
  if (to) return useCorrections.setState({ [id]: to });
  if (!(id in all)) return;
  const { [id]: _, ...rest } = all;
  useCorrections.setState(rest, true);
}

/** The corrections of what is still waiting: a proposal decided elsewhere takes its own with it. */
export function keepCorrections(waiting: string[]) {
  for (const id of Object.keys(useCorrections.getState()))
    if (!id.startsWith(WORDS) && !waiting.includes(id)) setCorrection(id, null);
}

/** What he is writing on something Boni remembers («Memoria»), kept as a correction is and for the same reasons. */
const WORDS = "memory:";
export const wordsKey = (memory: string) => `${WORDS}${memory}`;
/** Whether he has changed something of the words he has open on one. */
export function wordsTouched(memory: string): boolean {
  const c = correctionNow(wordsKey(memory));
  return !!c && said(c) !== c.first;
}
/** The words being written on the memories there still are. */
export function keepWords(memories: string[]) {
  const there = new Set(memories.map(wordsKey));
  for (const id of Object.keys(useCorrections.getState()))
    if (id.startsWith(WORDS) && !there.has(id)) setCorrection(id, null);
}

/** In a browser a reload asks first while a correction holds something, on whatever screen he is. */
export const useAskAboutCorrections = () =>
  useAskBeforeLeaving(useCorrections((s) => Object.values(s).some((c) => said(c) !== c.first)));
