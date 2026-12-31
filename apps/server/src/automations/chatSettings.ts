/**
 * What a page's chat says and may do, as its own block shows and changes it (AU-137, task 361): its name, what it is
 * for («Instrucciones»), its welcome, its buttons, the collections it sees and what it may ask for on its page. It is
 * the same automation its editor opens: «Guardar» publishes a new version with only that changed, as «Publicar» does,
 * and puts the same in the draft, whose own changes stay unpublished. Nothing here can be a «Sí» (A-46): what a chat
 * writes is «Preguntar» or nothing. What the block cannot say (two «Agente», instructions with data in them, limits by
 * field) is left as it is, for the editor.
 */

import {
  CHAT_INSTRUCTIONS,
  CHAT_INSTRUCTIONS_BEFORE,
  type ChatChange,
  type ChatLevel,
  chatChange,
  type Trust,
} from "@boni/agent";
import {
  AGENT_PARAMS,
  AGENT_TYPE,
  type Automation,
  BONI_PARAMS,
  BONI_TRIGGERS,
  type Connection,
  chatPageOf,
  type PageAbility,
  pageAbilitiesOf,
  type Step,
} from "@boni/automations";
import type { UserStore } from "@boni/store";
import { pageTypes } from "../pageChat.ts";
import { getPage } from "../pages.ts";
import { reachStore } from "./collections.ts";
import { publishDoc } from "./publish.ts";
import { publishedOf } from "./published.ts";
import {
  BAD,
  type Hand,
  isError,
  keepDraft,
  NOT_FOUND,
  open,
  type ServiceError,
} from "./service.ts";

export interface ChatSettings {
  /** What it is for, in the owner's words; "" while nobody has said it (it goes by Boni's default). */
  instructions: string;
  /** Its instructions carry data, or it has no single «Agente»: they are changed in its editor. */
  fixed: boolean;
  /** The collections its page shows, and any other it already reaches (not `shown`), each with what it does with it. */
  sees: { collection: string; name: string; level: ChatLevel; shown: boolean }[];
  /** What it may do on its page (`PAGE_ABILITIES`). */
  does: PageAbility[];
}

/** A chat's one «Agente», or null: with none or several its block cannot say whose instructions they are. */
const agentOf = (a: Automation): Step | null => {
  const all = a.steps.filter((s) => s.type === AGENT_TYPE);
  return all.length === 1 ? (all[0] as Step) : null;
};

/** A text as a parameter keeps it: `{{` would start an expression, so it goes as JavaScript's string. */
const kept = (text: string) => (text.includes("{{") ? `{{ ${JSON.stringify(text)} }}` : text);
/** The text a parameter holds, or null when it is worked out from data. */
function said(v: unknown): string | null {
  if (typeof v !== "string") return null;
  if (!v.includes("{{")) return v;
  const whole = /^\{\{ ("(?:[^"\\]|\\.)*") \}\}$/.exec(v)?.[1];
  try {
    return whole ? (JSON.parse(whole) as string) : null;
  } catch {
    return null;
  }
}

const levelOf = (c: Connection | undefined): ChatLevel => {
  if (!c) return "no";
  if (!c.create && !c.update && !c.remove) return c.read ? "read" : "own";
  return c.read && c.create && c.update && !c.remove ? "ask" : "own";
};
const connected = (level: "read" | "ask", c: Connection | undefined) => {
  const ask = level === "ask";
  return {
    read: (c?.read || {}) as Connection["read"],
    create: ask && (c?.create || { mode: "ask" as const }),
    update: ask && (c?.update || { mode: "ask" as const }),
    remove: false as const,
  };
};

/** What the block of a chat says of it, from the version that runs. */
export function chatSettings(store: UserStore, doc: Automation): ChatSettings {
  const agent = agentOf(doc);
  const types = store.schema().types;
  const p = getPage(store, chatPageOf(doc) ?? "");
  const has = new Map((agent?.connections ?? []).map((c) => [c.collection, c]));
  const shown = p
    ? pageTypes(store, p.spec.blocks).flatMap((id) => (types[id] ? [types[id].key] : []))
    : [];
  const reach = reachStore(store, "UTC");
  const named = new Map(Object.values(types).map((x) => [x.key, x.name]));
  const text = said(agent?.params[AGENT_PARAMS.instructions] ?? "");
  const born = text === CHAT_INSTRUCTIONS || text === CHAT_INSTRUCTIONS_BEFORE;
  return {
    instructions: born ? "" : (text ?? "").trim(),
    fixed: !agent || text === null,
    sees: agent
      ? [...new Set([...shown, ...has.keys()])].map((collection) => ({
          collection,
          name: named.get(collection) ?? collection,
          level: reach.privateTo(collection) ? ("closed" as const) : levelOf(has.get(collection)),
          shown: shown.includes(collection),
        }))
      : [],
    does: pageAbilitiesOf(agent?.params[AGENT_PARAMS.page]) ?? [],
  };
}

/**
 * `a` with the change made where it has the place for it. A collection that is `closed` to the models goes out with it:
 * its «Agente» can read nothing of it, and connected to one no version is published (AU-166).
 */
function changed(a: Automation, c: ChatChange, closed: (key: string) => boolean): Automation {
  const agent = agentOf(a)?.id;
  const steps = a.steps.map((s): Step => {
    if (s.type === BONI_TRIGGERS.chat)
      return {
        ...s,
        params: {
          ...s.params,
          ...(c.welcome !== undefined ? { [BONI_PARAMS.welcome]: c.welcome } : {}),
          ...(c.buttons ? { [BONI_PARAMS.buttons]: c.buttons } : {}),
        },
      };
    if (s.id !== agent) return s;
    const { [AGENT_PARAMS.page]: _, ...rest } = s.params;
    const has = new Map((s.connections ?? []).map((x) => [x.collection, x]));
    for (const [collection, level] of Object.entries(c.sees ?? {})) {
      if (level === levelOf(has.get(collection))) continue;
      if (level === "no") has.delete(collection);
      else has.set(collection, { collection, ...connected(level, has.get(collection)) });
    }
    return {
      ...s,
      params: {
        ...(c.does ? rest : s.params),
        ...(c.does?.length ? { [AGENT_PARAMS.page]: c.does } : {}),
        ...(c.instructions ? { [AGENT_PARAMS.instructions]: kept(c.instructions) } : {}),
      },
      ...(s.connections || c.sees
        ? { connections: [...has.values()].filter((x) => !closed(x.collection)) }
        : {}),
    };
  });
  return { ...a, ...(c.name ? { name: c.name } : {}), steps };
}

/**
 * Whether the draft has something of its own, not published, in what is being changed, or no place for it: saved over it,
 * that would be lost, and left out of it, the next «Publicar» would take this change back.
 */
function inDraft(running: Automation, draft: Automation, c: ChatChange): boolean {
  const at = (a: Automation) => {
    const agent = agentOf(a);
    const chat = a.steps.find((s) => s.type === BONI_TRIGGERS.chat);
    const sees = Object.keys(c.sees ?? {}).map(
      (k) => agent?.connections?.find((x) => x.collection === k) ?? null,
    );
    return JSON.stringify([
      c.name === undefined ? 0 : a.name,
      c.welcome === undefined ? 0 : [chat?.id, chat?.params[BONI_PARAMS.welcome]],
      c.buttons === undefined ? 0 : [chat?.id, chat?.params[BONI_PARAMS.buttons]],
      c.instructions === undefined ? 0 : [agent?.id, agent?.params[AGENT_PARAMS.instructions]],
      c.does === undefined ? 0 : [agent?.id, agent?.params[AGENT_PARAMS.page]],
      c.sees === undefined ? 0 : [agent?.id, sees],
    ]);
  };
  return at(running) !== at(draft);
}

/**
 * «Guardar» of a chat's block: only from a personal device, over the version it was showing (`stale`: another device or
 * the editor published one since), and refused whole when «Publicar» would refuse it, with why.
 */
export function saveChat(
  store: UserStore,
  id: string,
  body: unknown,
  hand: Hand & { trust: Trust },
):
  | { version: number }
  | { refused: "not-personal" | "stale" | "in-the-editor" | "in-draft" }
  | { refused: "blocked"; problems: readonly { code: string }[] }
  | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const asked = chatChange(body);
  if (!asked) return BAD;
  const running = publishedOf(store, id);
  const draft = open(store, id);
  if (!running || !draft || !chatPageOf(running.automation)) return NOT_FOUND;
  if (running.n !== asked.version) return { refused: "stale" };
  const { change } = asked;
  const now = chatSettings(store, running.automation);
  if (now.fixed && change.instructions !== undefined) return { refused: "in-the-editor" };
  if (!agentOf(running.automation) && (change.sees || change.does))
    return { refused: "in-the-editor" };
  // Only what its block offered (P26): a collection its page does not show, but its editor connected, is not given more.
  for (const [collection, level] of Object.entries(change.sees ?? {})) {
    const has = now.sees.find((x) => x.collection === collection);
    const less =
      level === "no" || level === has?.level || (level === "read" && has?.level === "ask");
    if (!has || (has.level === "closed" && level !== "no") || (!has.shown && !less)) return BAD;
  }
  if (inDraft(running.automation, draft.automation, change)) return { refused: "in-draft" };
  const reach = reachStore(store, "UTC");
  const made = (a: Automation) => changed(a, change, (key) => reach.privateTo(key));
  // The version and the draft, both or neither.
  return store.batch(() => {
    const done = publishDoc(store, id, made(running.automation), running, hand);
    if ("refused" in done)
      return done.refused === "blocked"
        ? { refused: "blocked", problems: done.problems }
        : { version: running.n };
    const over = keepDraft(store, id, made(draft.automation), hand);
    if (isError(over)) throw new Error(`a chat's draft was not kept: ${over.error}`);
    return { version: done.version };
  });
}
