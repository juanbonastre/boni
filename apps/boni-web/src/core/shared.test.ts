/**
 * T-31: the app keeps every word of each list it shares with the server (`@boni/entities/shared`), as an answer brings it. Every
 * list has its case here, by its name: a new one without a case fails.
 */
import * as shared from "@boni/entities/shared";
import { describe, expect, it } from "vitest";
import type { Panel } from "../store.ts";
import {
  AgentApi,
  parseAsk,
  parseAskedRow,
  parseMap,
  parseModelChoices,
  parseModels,
  parseOrigin,
  parseTurn,
  parseUsage,
} from "./agent.ts";
import { parseMailReply } from "./mailReply.ts";
import { parseMemory } from "./memories.ts";
import { optionColorName } from "./optionColor.ts";
import { readRef } from "./pointing.ts";

type Case = (word: string) => unknown;

/** The app's client over a server that answers this to anything. */
const over = (b: unknown) =>
  new AgentApi({
    request: async () => ({ ok: true as const, status: 200, body: JSON.stringify(b) }),
  });
const text = { t: "v", value: "Ejemplo", integrity: "code", sensitivity: "public" };

const reached = async (over_: Record<string, unknown>) => {
  const actor = {
    actor: "mcp:ejemplo",
    kind: "assistant",
    name: "Ejemplo",
    most: "admin",
    set: null,
    level: "read",
    options: [],
    parts: [],
    above: 0,
    partOptions: [],
    needs: [],
    ...over_,
  };
  return (await over({ types: [{ id: "t_ejemplo", actors: [actor] }] }).access()).get(
    "t_ejemplo",
  )?.[0];
};
const card = async (c: Record<string, unknown>) =>
  (await over({ proposals: [{ id: "p_1", tool: "entities.create", card: c }] }).proposals())[0]
    ?.card;
const reply = (component: string) =>
  parseTurn({ run: "r_1", status: "done", replies: [{ component, data: { a: text } }] }).replies[0]
    ?.component;
const choices = (kind: string, state = "ok", privacy = "unknown") =>
  parseModelChoices({
    kind,
    account: {},
    tags: [{ id: "tag:1", name: "Ejemplo", answers: null, state }],
    models: [{ id: "openrouter:m", connection: "openrouter", model: "m", zdr: false, privacy }],
  });
const role = (r: string, connection = "openrouter") =>
  parseModels({ roles: [{ role: r, connection, model: "m", zdr: false, privacy: "unknown" }] })
    ?.roles[0];
const memory = (m: Record<string, unknown>) =>
  parseMemory({ id: "e_1", version: 1, text: "Ejemplo", ...m });
const NODES = ["conn:a", "col:b"].map((id) => ({ id, kind: "collection" }));

/** What the app reads of an answer that says each word, where it should read that word. */
const LISTS: Record<string, Case> = {
  AI_LEVELS: async (w) =>
    (
      await over({
        types: [{ id: "t_1", key: "ejemplo", name: "Ejemplo", level: w, fields: [] }],
      }).dataTypes()
    )[0]?.level,
  ACCESS_LEVELS: async (w) => (await reached({ level: w }))?.level,
  ACCESS_KINDS: async (w) => (await reached({ kind: w }))?.kind,
  PART_LEVELS: async (w) => (await reached({ partOptions: [w] }))?.partOptions[0],
  WHO_KINDS: (w) =>
    parseUsage({ types: { t_1: { reads: [{ id: "a", name: "Ejemplo", kind: w, n: 1 }] } } }).types
      .t_1?.reads[0]?.kind,
  ORIGIN_BY: (w) => parseOrigin({ by: w, at: 1 })?.by,
  TRASH_KINDS: async (w) =>
    (await over({ items: [{ kind: w, id: "x_1", title: "Ejemplo", deleted: 1 }] }).trash()).items[0]
      ?.kind,
  OPTION_COLORS: (w) => optionColorName([{ id: "o_1", name: "Ejemplo", color: w }], "o_1"),
  MEMORY_PARTS: (w) => memory({ part: w })?.part,
  MEMORY_STATES: (w) => memory({ state: w })?.state,
  MEMORY_FROM: (w) => memory({ from: { how: w } })?.from.how,
  LIST_READERS: (w) =>
    parseMailReply(
      { reply: { mail: "m_1", to: { address: "ana@example.com" }, warn: { list: w } } },
      null,
    )?.list,
  RUN_ACTIONS: async (w) =>
    (
      await over({
        runs: [{ id: "r_1", started: 1, changes: [{ action: w, title: "", collection: "" }] }],
      }).runs()
    ).runs[0]?.changes?.[0]?.action,
  CARD_ACTIONS: async (w) => (await card({ action: w }))?.action,
  CARD_KINDS: async (w) => (await card({ kind: w }))?.kind,
  CARD_STATES: async (w) => (await card({ now: { fromToday: 0, state: w } }))?.now.state,
  ASKED_ACTIONS: (w) => parseAskedRow({ action: w, row: null, values: {} })?.action,
  ASK_CONTROLS: (w) => parseAsk({ kind: "ask", id: "a_1", control: w, prompt: text })?.control,
  REPLY_COMPONENTS: reply,
  CODE_COMPONENTS: reply,
  MODEL_ROLES: (w) => role(w)?.role,
  MODEL_CONNECTIONS: (w) => role("planner", w)?.connection,
  MODEL_KINDS: (w) => choices(w)?.kind,
  MODEL_PRIVACIES: (w) => choices("agent", "ok", w)?.models[0]?.privacy,
  TAG_STATES: (w) => choices("agent", w)?.tags[0]?.state,
  MAP_KINDS: (w) => parseMap({ nodes: [{ id: "col:b", kind: w }], edges: [] })?.nodes[0]?.kind,
  MAP_EDGES: (w) =>
    parseMap({ nodes: NODES, edges: [{ from: "conn:a", to: "col:b", kind: w }] })?.edges[0]?.kind,
};
/** What the app says and the server reads: `store.ts` does not compile with a view that neither list has. */
const SAID = ["OPEN_KINDS", "OPEN_SCREENS", "PANEL_KINDS"];
// The same for the right panel, both ways.
type PanelSaid = NonNullable<Panel>["kind"];
const panels: Record<PanelSaid, true> & Record<shared.PanelKind, true> = {
  screen: true,
  edit: true,
  shortcut: true,
  block: true,
  opening: true,
  rows: true,
  chartRows: true,
  row: true,
};

describe("T-31 · the lists the server and the app share", () => {
  const lists = Object.entries(shared).flatMap(([name, x]): [string, readonly string[]][] =>
    Array.isArray(x) ? [[name, x]] : [],
  );

  it("has a case for each list, and none of a list that is gone", () => {
    expect([...Object.keys(LISTS), ...SAID].sort()).toEqual(lists.map(([name]) => name).sort());
    expect(Object.keys(panels).sort()).toEqual([...shared.PANEL_KINDS].sort());
  });

  for (const [name, words] of lists)
    if (LISTS[name])
      it(`${name}: the app keeps each word`, async () => {
        const read = LISTS[name] as Case;
        for (const word of words) expect(await read(word), word).toBe(word);
        // A word of a newer server is not taken for one it knows.
        expect(await read("de-otra-version")).not.toBe("de-otra-version");
      });

  it("the map's nodes that are no record of his are read alike", () => {
    for (const id of ["conn:mail", "boni:chat", "actor:user", "dev:all"]) {
      expect(id).toMatch(shared.MAP_NODE);
      expect(readRef(JSON.stringify({ kind: "node", id }))).toEqual({ kind: "node", id });
    }
  });
});
