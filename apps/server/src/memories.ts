/**
 * «Memoria» (docs/preferencias.md §4, task 241): what Boni remembers of the owner, in its two parts, each thing with where
 * it comes from, for him to correct, move or take out. Which of it the planner has is the core's (`memoriesOf`).
 */
import {
  askedFor,
  type Memory,
  type MemoryPart,
  memoriesOf,
  memoryPart,
  turnsByRun,
} from "@boni/agent";
import type { SourceRef } from "@boni/entities";
import type { LogRow, UserStore } from "@boni/store";
import { DataError } from "./data.ts";
import { ownerWords } from "./proposalEdits.ts";

export interface MemoryView {
  id: string;
  version: number;
  text: string;
  part: MemoryPart;
  /** Whether the planner has it, waits for the owner's «Sí», or never does (packages/agent memories.ts). */
  state: Memory["state"];
  /** When it was first remembered, and when its words were last the owner's to change (null: never). */
  at: number;
  changed: number | null;
  /**
   * Where it comes from. `asked`: a «¿Lo recuerdo?» he said yes to; `words`: his own words, quoted from what he asked;
   * `model`: a model's, kept before Boni asked; null: nobody kept it.
   */
  from: {
    how: "asked" | "words" | "model" | null;
    /** The conversation it was said in, while it is there, and the message. */
    conversation: string | null;
    said: string | null;
  };
}

const SAID = 160;
const short = (s: string) => {
  const line = s.replace(/\s+/g, " ").trim();
  return [...line].length > SAID ? `${[...line].slice(0, SAID - 1).join("")}…` : line;
};

/** Each as the owner sees it. What they were said in is read once for them all. */
function viewsOf(store: UserStore, all: readonly Memory[]): MemoryView[] {
  const read = all.map((m) => {
    const ops = store.log({ target: m.id });
    const made = ops.find((o) => o.kind === "create");
    const asked = askedFor(store, m.id);
    return { m, ops, made, asked, run: asked?.run ?? made?.run ?? "" };
  });
  const turns = turnsByRun(store, new Set(read.flatMap((r) => r.run || [])));
  return read.map((r) => viewOf(store, r, turns.get(r.run) ?? null));
}

function viewOf(
  store: UserStore,
  {
    m,
    ops,
    made,
    asked,
  }: { m: Memory; ops: LogRow[]; made: LogRow | undefined; asked: ReturnType<typeof askedFor> },
  turn: { conversation: string; request: string } | null,
): MemoryView {
  const talk = turn ? store.get(turn.conversation, { body: false }) : null;
  const wrote = (made?.after as { labels?: Record<string, { integrity: string }> } | null)
    ?.labels?.[m.field];
  const how = (): MemoryView["from"]["how"] => {
    if (asked) return "asked";
    if (wrote?.integrity === "model") return "model";
    return turn ? "words" : null;
  };
  const undone = new Set(ops.map((o) => o.undoes));
  const edited = ops.findLast(
    (o) =>
      o.kind === "update" &&
      o.undoes === null &&
      !undone.has(o.seq) &&
      wordsOf(o.before, m.field) !== wordsOf(o.after, m.field),
  );
  return {
    id: m.id,
    version: m.version,
    text: m.text,
    part: m.part,
    state: m.state,
    at: made?.at ?? 0,
    changed: edited?.at ?? null,
    from: {
      how: how(),
      conversation: talk && talk.entity.deleted === undefined ? talk.entity.id : null,
      said: turn ? short(turn.request) : null,
    },
  };
}
const wordsOf = (state: unknown, field: string) =>
  (state as { values?: Record<string, unknown> } | null)?.values?.[field];

/** Everything Boni remembers, the newest first. */
export const memoriesView = (store: UserStore): MemoryView[] =>
  viewsOf(store, memoriesOf(store)).sort((a, b) => b.at - a.at);

const one = (store: UserStore, id: string, version: unknown): Memory => {
  const m = memoriesOf(store).find((x) => x.id === id);
  if (!m) throw new DataError("not-found");
  if (m.version !== version) throw new DataError("changed");
  return m;
};

/** Memoria is one of Boni's own types: its code writes it, for the device that asked (the log says that person). */
const by = (device: string) => ({ actor: "system" as const, device });

/** What the last write of a record was, for its «Deshacer» (`POST /api/data/audit/undo`). */
const lastOf = (store: UserStore, id: string) => store.log({ target: id }).at(-1)?.seq as number;

/**
 * The owner's hand on one: its words, its part, or both. Its words become his (A-11), so the one that waited for his
 * «Sí» is used from then on, also with the same words; what comes from something he keeps from the models stays kept.
 */
export function changeMemory(
  store: UserStore,
  id: string,
  body: { version?: unknown; text?: unknown; part?: unknown },
  device: string,
): { memory: MemoryView; undo: number } {
  const def = store.schema().types.memory;
  const part = memoryPart(def);
  const m = one(store, id, body.version);
  if (body.text === undefined && body.part === undefined) throw new DataError("bad-request");
  if (body.part !== undefined && body.part !== "you" && body.part !== "fact")
    throw new DataError("bad-part");
  const text = body.text === undefined ? undefined : ownerWords(body.text);
  if (text === null) throw new DataError("bad-text");
  const mine: SourceRef = { kind: "user-edit", id: device };
  const his = {
    ...m.label,
    integrity: "user" as const,
    sources: text === m.text ? [...m.label.sources, mine] : [mine],
  };
  store.update(
    id,
    {
      ...(text !== undefined ? { [m.field]: { value: text, label: his } } : {}),
      ...(body.part !== undefined && part
        ? { [part]: { value: body.part, label: { ...his, sources: [mine] } } }
        : {}),
    },
    by(device),
    m.version,
  );
  const now = memoriesOf(store).find((x) => x.id === id) as Memory;
  return { memory: viewsOf(store, [now])[0] as MemoryView, undo: lastOf(store, id) };
}

/** Out of what Boni remembers, until «Deshacer». */
export function forgetMemory(
  store: UserStore,
  id: string,
  version: unknown,
  device: string,
): { undo: number } {
  one(store, id, version);
  store.remove(id, by(device));
  return { undo: lastOf(store, id) };
}
