/**
 * A conversation found by what was said in it (docs/conversacion.md §3.1, D-93), as the server answers it, and its line
 * in words: who said it and what, with its days, numbers and amounts as the conversation writes them.
 */
import type { T } from "../i18n.ts";
import { valueText } from "./valueText.ts";

export interface TalkFound {
  conversation: string;
  title: string;
  /** The turn it was last said in, and its run: the device that sent it knows it by that one alone. */
  turn: string;
  run: string;
  mine: boolean;
  /** Its words as they are, and values. */
  line: Piece[];
}
type Piece = string | { value: unknown };
/** What a search of the conversations gave. */
export interface TalksFound {
  found: TalkFound[];
  /** There are more than are listed. */
  more: boolean;
  /** Those whose title has every word (a server of before says none). */
  titled: { conversation: string; title: string }[];
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");

/** Null from a server of before, which knows nothing of it and answers the list. */
export function parseTalks(v: unknown): TalksFound | null {
  if (!isObj(v) || !Array.isArray(v.found)) return null;
  return {
    found: v.found.slice(0, 100).flatMap((f) => {
      if (!isObj(f) || !text(f.conversation, 80) || !text(f.turn, 80)) return [];
      const line = (Array.isArray(f.line) ? f.line : []).slice(0, 200).flatMap((p): Piece[] => {
        if (typeof p === "string") return [p.slice(0, 1000)];
        return isObj(p) && "value" in p ? [{ value: p.value }] : [];
      });
      return [
        {
          conversation: text(f.conversation, 80),
          title: text(f.title, 200),
          turn: text(f.turn, 80),
          run: text(f.run, 120),
          mine: f.mine === true,
          line,
        },
      ];
    }),
    more: v.more === true,
    titled: (Array.isArray(v.titled) ? v.titled : []).slice(0, 100).flatMap((f) => {
      const conversation = isObj(f) ? text(f.conversation, 80) : "";
      return conversation
        ? [{ conversation, title: text((f as { title?: unknown }).title, 200) }]
        : [];
    }),
  };
}

/** «Tú: …» or «Boni: …». */
export const lineOfTalk = (t: T, lang: string, f: TalkFound): string =>
  t(f.mine ? "chats.saidYou" : "chats.saidBoni", {
    line: f.line.map((p) => (typeof p === "string" ? p : valueText(p.value, lang))).join(""),
  });

/**
 * Where to look for the line in the conversation: its pieces said in one go, without the marks of their format, the longest
 * first; then its days and numbers as they are written.
 */
export function wordsOfTalk(f: TalkFound, lang: string): string[] {
  const written = f.line.map((p) => {
    const words = typeof p === "string" ? p : valueText(p.value, lang);
    return { words, asIs: typeof p === "string" || words === p.value };
  });
  const pieces = (asIs: boolean) =>
    written
      .filter((w) => w.asIs === asIs)
      .flatMap((w) => w.words.replace(/^…|…$/g, "").split(/[*`~[\]]+/))
      .map((w) => w.trim())
      .filter((w) => /[\p{L}\p{N}]/u.test(w))
      .sort((a, b) => b.length - a.length);
  return [...pieces(true), ...pieces(false)];
}
