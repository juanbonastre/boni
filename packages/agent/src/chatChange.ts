/**
 * What a page's chat's own block may ask to change of it (AU-137, task 361), read whole or not at all: the server's route
 * reads its request with it, and so does the stand-in of the browser's tests (T-28).
 */
import { PAGE_ABILITIES, type PageAbility, pageAbilitiesOf } from "@boni/automations";
import { CHAT_LIMITS } from "./chat.ts";

/** The longest name and instructions a chat takes from its block, in characters. */
export const CHAT_SETTINGS = { name: 80, instructions: 4000 } as const;

/**
 * What a chat does with a collection: nothing; reads it; reads it and proposes rows, new or changed. Its block also says
 * `own`, something else its editor set, which it leaves as it is, and `closed`, one that no model may read.
 */
export const CHAT_LEVELS = ["no", "read", "ask"] as const;
export type ChatLevel = (typeof CHAT_LEVELS)[number] | "own" | "closed";

/** What a block asks to change: only what it names; `version`, the one it was showing. */
export interface ChatChange {
  name?: string;
  instructions?: string;
  welcome?: string;
  buttons?: { label: string; text: string }[];
  sees?: Record<string, (typeof CHAT_LEVELS)[number]>;
  does?: PageAbility[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** A text of the request, trimmed, within its length; null when it is not one. */
const textIn = (v: unknown, max: number, empty = false): string | null => {
  const s = typeof v === "string" ? v.trim() : null;
  return s === null || s.length > max || (!empty && !s) ? null : s;
};

/** The change of a request, or null when a part of it is not what it should be: then none of it is made. */
export function chatChange(body: unknown): { version: number; change: ChatChange } | null {
  if (!isObj(body) || !Number.isInteger(body.version)) return null;
  const change: ChatChange = {};
  for (const [key, max, empty] of [
    ["name", CHAT_SETTINGS.name, false],
    ["instructions", CHAT_SETTINGS.instructions, false],
    ["welcome", CHAT_LIMITS.welcome, true],
  ] as const) {
    if (body[key] === undefined) continue;
    const text = textIn(body[key], max, empty);
    if (text === null) return null;
    change[key] = text;
  }
  if (body.buttons !== undefined) {
    if (!Array.isArray(body.buttons) || body.buttons.length > CHAT_LIMITS.buttons) return null;
    change.buttons = [];
    for (const b of body.buttons) {
      const label = textIn(isObj(b) ? b.label : null, CHAT_LIMITS.label);
      const text = textIn(isObj(b) ? b.text : null, CHAT_LIMITS.text);
      if (label === null || text === null) return null;
      change.buttons.push({ label, text });
    }
  }
  if (body.sees !== undefined) {
    if (!isObj(body.sees)) return null;
    for (const level of Object.values(body.sees))
      if (!(CHAT_LEVELS as readonly unknown[]).includes(level)) return null;
    change.sees = body.sees as ChatChange["sees"];
  }
  if (body.does !== undefined) {
    const does = pageAbilitiesOf(body.does);
    if (!does) return null;
    change.does = PAGE_ABILITIES.filter((x) => does.includes(x));
  }
  return { version: body.version as number, change };
}
