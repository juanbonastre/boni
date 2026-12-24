/**
 * What Boni remembers as the server gives it (`/api/data/memories`, apps/server/src/memories.ts; docs/preferencias.md
 * §4): each thing with its part, whether it is used and where it comes from. Its words are text, never anything else.
 */
import { create } from "zustand";

/** «Sobre ti» (how he wants Boni to be with him) and «Hechos» (what it knows of him and his world). */
export const PARTS = ["you", "fact"] as const;
export type MemoryPart = (typeof PARTS)[number];

/** The longest a memory may be, as the server takes it. */
export const MAX_MEMORY = 2000;

export interface MemoryItem {
  id: string;
  version: number;
  text: string;
  part: MemoryPart;
  /** `asks`: kept before Boni asked, and not used until his «Sí»; `closed`: of something he keeps from the models. */
  state: "used" | "asks" | "closed";
  at: number;
  /** When he last changed its words. */
  changed: number | null;
  from: {
    how: "asked" | "words" | "model" | null;
    /** The conversation it was said in, while it is there, and what he said. */
    conversation: string | null;
    said: string | null;
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const oneOf = <V extends string>(v: unknown, all: readonly V[]): V | null =>
  all.find((x) => x === v) ?? null;

/** One of them; null when it is not one. */
export function parseMemory(v: unknown): MemoryItem | null {
  if (!isObj(v)) return null;
  const id = text(v.id);
  const version = num(v.version);
  const said = text(v.text);
  if (!id || version === null || !said) return null;
  const from = isObj(v.from) ? v.from : {};
  return {
    id,
    version,
    text: said,
    part: oneOf(v.part, PARTS) ?? "fact",
    // A state this app does not know is not said to be used.
    state: oneOf(v.state, ["used", "asks", "closed"]) ?? "closed",
    at: num(v.at) ?? 0,
    changed: num(v.changed),
    from: {
      how: oneOf(from.how, ["asked", "words", "model"]),
      conversation: text(from.conversation),
      said: text(from.said),
    },
  };
}

export const parseMemories = (v: unknown): MemoryItem[] =>
  (isObj(v) && Array.isArray(v.memories) ? v.memories : []).flatMap((x) => parseMemory(x) ?? []);

/** What of a memory on the screen takes the focus: its menu, or its first button while it asks or is written. */
export const HANDLE = ".memory-more, .memory-actions button";
/** Gives the focus to one once it is where it goes now. */
export const focusMemory = (id: string) =>
  requestAnimationFrame(() =>
    document
      .querySelector(`[data-memory="${CSS.escape(id)}"]`)
      ?.querySelector<HTMLElement>(HANDLE)
      ?.focus(),
  );

/**
 * The part he picked on each «¿Lo recuerdo?», by the proposal's id: kept apart from its card, which leaves as he
 * answers, so «Deshacer» asks again with it. Nothing picked is «Hechos».
 */
const usePicked = create<Record<string, MemoryPart>>(() => ({}));
export const usePartPicked = (id: string): MemoryPart => usePicked((s) => s[id] ?? "fact");
export const pickPart = (id: string, part: MemoryPart) => usePicked.setState({ [id]: part });
