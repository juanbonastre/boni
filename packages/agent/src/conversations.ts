/**
 * The owner's conversations with Boni, kept in his store (docs/conversacion.md 3.1): a `conversation` per chat (its title,
 * the planner model chosen for it, when it was last used) and a `turn` per request (what the owner wrote, Boni's replies as
 * labelled values, its run, and the question or confirmation it waits on). Only code writes them (system types, actor
 * `system`), never inside a run: undoing a run never takes back what was said. The agent reads a conversation's last
 * turns as its history, through `toPlannerView` as before.
 */

import { type Label, label, lineSaying, type SaidPart } from "@boni/entities";
import type { ReplyComponent } from "@boni/entities/shared";
import type { StoredEntity, UserStore } from "@boni/store";
import type { Notice, Pending, Reply } from "./agent.ts";
import { severalDid } from "./did.ts";
import { type RowsOf, rowsOfVal } from "./rowsOfVal.ts";
import { type Painted, paint, parseRef, type Val } from "./values.ts";

export const CONVERSATION = "conversation";
export const TURN = "turn";
const CODE = label("own", "personal", [{ kind: "code", id: "conversations" }]);
const v = (value: string) => ({ value, label: CODE });
const meta = (device?: string) => ({ actor: "system" as const, ...(device ? { device } : {}) });

export interface ConversationInfo {
  id: string;
  title: string;
  /** The planner model chosen for it (`connection:model`), or "" for the account's. */
  model: string;
  /** When it was last written in (epoch ms). */
  last: number;
  /** Pinned: on top of the list, on every device (task 63, point 7). */
  pinned: boolean;
  /**
   * The page's chat it is written in (D-61): that chat's flow, whose «Agente» step plans every turn of it; "" for an
   * ordinary conversation. The writing bar shows it as a label a click removes.
   */
  flow: string;
}
/** A turn as the history keeps it for the planner: the request and the replies with their labels. */
export interface HistoryTurn {
  request: string;
  /**
   * `rows`: of a figure in it that a block's numbers gave (an automation's reply in its chat, AU-137), which rows it
   * is, by its data key, kept so the turn read again still lists them on a click (D-08). `closed`: something closed to
   * the models decided that it was said (`RunState.closed`, D-133), so no model is told that it was.
   */
  replies: {
    component: ReplyComponent;
    data: Record<string, Val>;
    rows?: Record<string, RowsOf>;
    closed?: true;
  }[];
  /** The owner edited it (§3.1): what it did was undone, and the turn that corrects it redoes it with his new words. */
  corrected?: boolean;
  /** Its run: what `turns.undo` takes back, bound by code as `$history[i].turn` (never shown to a model). */
  run?: string;
  /**
   * Who wrote its request, when the turn was kept with it (a page's chat that is an automation, AU-137): the person's
   * own from a personal device, an ambient voice's from a shared one. A turn kept without it has none.
   */
  requestLabel?: Label;
}
/** Something the user pointed at with a message, as its chip said it (a reference and its words; I-33). */
export interface TurnChip {
  ref: Record<string, unknown>;
  title: string;
}
/** A turn as a device shows it. */
export interface TurnView {
  id: string;
  request: string;
  run: string;
  status: "done" | "waiting" | "stopped";
  replies: Reply[];
  pending: Pending | null;
  /** The models that answered in place of the chosen ones (A-54), from the journal; absent when none did. */
  instead?: { model: string; of: string; why: string }[];
  /** That it found nothing (`notFound`), when it has no answer to say it; absent otherwise. */
  notices?: Notice[];
  error: string | null;
  /** Whether its run changed something still not undone. */
  changed: boolean;
  /** That what is left of it is of more than one record: there is something to choose (D-195); absent otherwise. */
  several?: true;
  at: number;
  /** What the user pointed at with it, as its chips said it. */
  pointed: TurnChip[];
  /** The owner edited it (§3.1): its run was taken back, and a later turn redid it with the new words. */
  corrected: boolean;
  /** The run of the turn it corrects, when it is a correction. */
  corrects: string | null;
  /** The id its device sent it with (`recordTurn`), for the device to know it is its own; absent when it gave none. */
  sent?: string;
}

const json = <T>(s: unknown, fallback: T): T => {
  try {
    return typeof s === "string" && s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};
const alive = (s: StoredEntity) => s.entity.deleted === undefined;
/** A field a newer Boni gives a system type (ensureSystemTypes adds it; a store not yet opened by it lacks it). */
const hasField = (store: UserStore, type: string, key: string) =>
  !!store.schema().types[type]?.fields.some((f) => f.id === `f_${key}`);
const text = (s: StoredEntity, k: string) => String(s.entity.values[`f_${k}`] ?? "");

const info = (s: StoredEntity): ConversationInfo => ({
  id: s.entity.id,
  title: text(s, "title"),
  model: text(s, "model"),
  last: Number(text(s, "last")) || 0,
  pinned: text(s, "pinned") === "1",
  flow: text(s, "flow"),
});

/** A title from the first request: its first words, cut at a word (the code's, never a model's). */
export function titleFrom(request: string): string {
  const t = request.replace(/\s+/g, " ").trim();
  if (t.length <= 60) return t;
  const cut = t.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).trim()}…`;
}

/** The conversations, the pinned first and then the latest (none deleted). */
export function listConversations(store: UserStore): ConversationInfo[] {
  if (!store.schema().types[CONVERSATION]) return [];
  return (
    store
      .list(CONVERSATION)
      .filter(alive)
      .map(info)
      // The pinned first, each part the latest first.
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.last - a.last)
  );
}

/** A conversation found by what was said in it: the last turn that says it, and the line of it. */
export interface TalkFound {
  conversation: string;
  title: string;
  last: number;
  turn: string;
  /** That turn's run, by which the device that sent it knows it too. */
  run: string;
  /** He said the line; otherwise, Boni did. */
  mine: boolean;
  line: SaidPart[];
}
/** What a search of the conversations finds. */
export interface TalksFound {
  found: TalkFound[];
  /** There are more than are listed. */
  more: boolean;
  /** Those whose title has every word, the latest first, said in them or not. */
  titled: { conversation: string; title: string }[];
}
/** The most conversations a search lists. */
const MAX_TALKS = 50;
/**
 * The conversations where every word of `asked` is said in one message and its answer (task 333), those said last first,
 * and whether there are more. For the owner's own devices: no tool, no MCP and no automation asks for it (D-93). Only
 * the turns listed are read, however many say it (A-15).
 */
export function findTalk(store: UserStore, asked: string): TalksFound {
  const found: TalkFound[] = [];
  if (!store.schema().types[TURN]) return { found, more: false, titled: [] };
  const titled = store
    .search(asked, { type: CONVERSATION, in: "title", limit: MAX_TALKS })
    .flatMap((id) => conversation(store, id) ?? [])
    .sort((a, b) => b.last - a.last)
    .map((c) => ({ conversation: c.id, title: c.title }));
  for (const hit of store.searchTalk(asked)) {
    const s = store.get(hit.turn, { body: false });
    const c = conversation(store, hit.conversation);
    const line = c && s && alive(s) ? lineSaying(s.entity.values, asked) : null;
    if (!c || !s || !line) continue;
    if (found.length === MAX_TALKS) return { found, more: true, titled };
    found.push({
      conversation: c.id,
      title: c.title,
      last: c.last,
      turn: s.entity.id,
      run: text(s, "run"),
      mine: line.mine,
      line: line.parts,
    });
  }
  return { found, more: false, titled };
}

export function conversation(store: UserStore, id: string): ConversationInfo | null {
  const s = store.get(id);
  return s && s.entity.type === CONVERSATION && alive(s) ? info(s) : null;
}

/** A new conversation; its title comes with its first turn unless one is given. */
export function createConversation(
  store: UserStore,
  o: { title?: string; key?: string; model?: string; flow?: string; device?: string; now: number },
): string {
  return store.create(
    CONVERSATION,
    {
      f_title: v(o.title ?? ""),
      f_key: v(o.key ?? ""),
      f_model: v(o.model ?? ""),
      f_last: v(String(o.now)),
      ...(o.flow && hasField(store, CONVERSATION, "flow") ? { f_flow: v(o.flow) } : {}),
    },
    meta(o.device),
  ).entity.id;
}

/** The conversation a device without one of its own talks in (a device that predates the list). */
export function conversationByKey(
  store: UserStore,
  key: string,
  o: { device?: string; now: number },
): string {
  const had = store.schema().types[CONVERSATION]
    ? store.list(CONVERSATION).find((s) => alive(s) && text(s, "key") === key)
    : undefined;
  return had ? had.entity.id : createConversation(store, { key, ...o });
}

/**
 * The conversation made for the message its device sends as `first`: asked again, its answer lost on the way, the one it
 * made (task 346), unless something else was said in it meanwhile.
 */
export function conversationFor(
  store: UserStore,
  first: string,
  o: { title?: string; flow?: string; device?: string; now: number },
): string {
  const key = `first:${first}`;
  const had = (store.schema().types[CONVERSATION] ? store.list(CONVERSATION) : []).find(
    (s) =>
      alive(s) &&
      text(s, "key") === key &&
      turnsOf(store, s.entity.id).every((t) => text(t, "sent") === first),
  );
  return had ? had.entity.id : createConversation(store, { key, ...o });
}

export function updateConversation(
  store: UserStore,
  id: string,
  o: { title?: string; model?: string; pinned?: boolean; flow?: string; device?: string },
): boolean {
  if (!conversation(store, id)) return false;
  const writes: Record<string, ReturnType<typeof v>> = {};
  if (o.title !== undefined) writes.f_title = v(o.title);
  if (o.model !== undefined) writes.f_model = v(o.model);
  if (o.pinned !== undefined && hasField(store, CONVERSATION, "pinned"))
    writes.f_pinned = v(o.pinned ? "1" : "");
  if (o.flow !== undefined && hasField(store, CONVERSATION, "flow")) writes.f_flow = v(o.flow);
  if (Object.keys(writes).length) store.update(id, writes, meta(o.device));
  return true;
}

/** To the trash (Undo brings it back), with its turns. */
export function deleteConversation(store: UserStore, id: string, device?: string): boolean {
  if (!conversation(store, id)) return false;
  store.batch(() => {
    for (const t of turnsOf(store, id)) store.remove(t.entity.id, meta(device));
    store.remove(id, meta(device));
  });
  return true;
}

/** Back from the trash, with the turns that went with it, as it was (task 211): the Undo of `deleteConversation`. */
export function restoreConversation(store: UserStore, id: string, device?: string): boolean {
  const s = store.get(id);
  if (!s || s.entity.type !== CONVERSATION || alive(s)) return false;
  store.batch(() => {
    store.restore(id, meta(device));
    for (const t of trashedTurns(store, id)) store.restore(t, meta(device));
  });
  return true;
}

/** The turns that went to the trash with a conversation: a turn is only ever deleted with its own. */
export function trashedTurns(store: UserStore, id: string): string[] {
  if (!store.schema().types[TURN]) return [];
  return store
    .readQuery(
      `SELECT id FROM entities WHERE type = ? AND deleted IS NOT NULL
       AND json_extract(vals, '$."f_conversation"') = ?`,
      [TURN, id],
    )
    .map((t) => String(t.id));
}

function turnsOf(store: UserStore, id: string, only?: ReadonlySet<string>): StoredEntity[] {
  if (!store.schema().types[TURN]) return [];
  // Only this conversation's turns are read, with their labels, never every turn of every conversation (A-15).
  // Turns of one instant keep the order they were written in: the store gives them so and the sort is stable (A-48).
  return turnsWhere(store, "conversation", id, only).sort(
    (a, b) => (Number(text(a, "at")) || 0) - (Number(text(b, "at")) || 0),
  );
}

/** The turns whose `key` holds `value`, found by one query and read one by one. */
const turnsWhere = (
  store: UserStore,
  key: string,
  value: string,
  only?: ReadonlySet<string>,
): StoredEntity[] =>
  store
    .findByValue(`f_${key}`, value)
    .filter((x) => x.type === TURN && (!only || only.has(x.id)))
    .flatMap((x) => {
      const s = store.get(x.id);
      return s && alive(s) && text(s, key) === value ? [s] : [];
    });

/** The last `n` turns of a conversation as the planner's history (their replies as the labelled values they were). */
export function history(store: UserStore, id: string, n = 10): HistoryTurn[] {
  return turnsOf(store, id)
    .slice(-n)
    .map((s) => ({
      request: text(s, "request"),
      replies: json<HistoryTurn["replies"]>(s.entity.values.f_replies, []),
      ...(text(s, "corrected") ? { corrected: true } : {}),
      ...(text(s, "run") ? { run: text(s, "run") } : {}),
      ...(requestLabelOf(s) ? { requestLabel: requestLabelOf(s) as Label } : {}),
    }));
}

/** The label a turn's request was kept with, unless it is code's (a turn kept without one). */
const requestLabelOf = (s: StoredEntity): Label | null => {
  const l = s.labels.f_request;
  return l && !l.sources.some((x) => x.kind === "code" && x.id === "conversations") ? l : null;
};

/** A conversation's turn by its run (the one a correction names), or null. */
export function turnOfRun(
  store: UserStore,
  id: string,
  run: string,
): { id: string; corrected: boolean; request: string } | null {
  if (!run) return null;
  const s = turnsOf(store, id).find((x) => text(x, "run") === run);
  return s
    ? { id: s.entity.id, corrected: text(s, "corrected") === "1", request: text(s, "request") }
    : null;
}

/**
 * The turn a device sent as `sent`, as `turnViews` gives it, or null: the same message sent again (its answer was lost
 * on the way) is given what came of the first, wherever its conversation is by now but the trash.
 */
export function turnSent(
  store: UserStore,
  sent: string,
  undoable?: (run: string) => boolean,
): TurnView | null {
  if (!sent || !store.schema().types[TURN] || !hasField(store, TURN, "sent")) return null;
  const s = turnsWhere(store, "sent", sent)[0];
  return s ? viewOf(store, s, undoable) : null;
}

/** The turn of any conversation whose run is `run` (a page chat's automation run, AU-137), or null. */
export function turnByRun(
  store: UserStore,
  run: string,
): { id: string; conversation: string; request: string; requestLabel?: Label } | null {
  if (!run || !store.schema().types[TURN]) return null;
  const s = turnsWhere(store, "run", run)[0];
  if (!s) return null;
  const by = requestLabelOf(s);
  return {
    id: s.entity.id,
    conversation: text(s, "conversation"),
    request: text(s, "request"),
    ...(by ? { requestLabel: by } : {}),
  };
}

/** The turns of `runs`, by their run: all of them read at once, for a list that asks for many (A-15). */
export function turnsByRun(
  store: UserStore,
  runs: ReadonlySet<string>,
): Map<string, { conversation: string; request: string }> {
  const out = new Map<string, { conversation: string; request: string }>();
  if (!runs.size || !store.schema().types[TURN]) return out;
  for (const e of store.entities(TURN, { body: false })) {
    const run = e.values.f_run;
    if (typeof run === "string" && runs.has(run) && !out.has(run))
      out.set(run, {
        conversation: String(e.values.f_conversation ?? ""),
        request: String(e.values.f_request ?? ""),
      });
  }
  return out;
}

/** The owner edited this turn's message (§3.1): marked once its run is taken back; it stays in the history. */
/** `run`: the run that took the turn back (`turns.undo`), whose Undo takes the mark away with the rest (task 120). */
export function markCorrected(store: UserStore, turn: string, device?: string, run?: string): void {
  if (hasField(store, TURN, "corrected"))
    store.update(turn, { f_corrected: v("1") }, { ...meta(device), ...(run ? { run } : {}) });
}

/**
 * A conversation's turns as a device shows them (the replies painted). `undoable`: a run's changes outside the store's
 * log (AgentOptions.undoable). `only`: those turns alone, by their ids; the others are not read.
 */
export function turnViews(
  store: UserStore,
  id: string,
  undoable?: (run: string) => boolean,
  only?: ReadonlySet<string>,
): TurnView[] {
  return turnsOf(store, id, only).map((s) => viewOf(store, s, undoable));
}

/**
 * What the journal keeps of a step that did not run or was not said because something is not there (D-161, D-163): an
 * answer about something of an empty list (`empty`) or of a step that did not run (`skipped`); a step about something
 * of an empty list, where the turn ended (`halted`); and one that did not run because what its condition or its list
 * cites (`of`, as `citedIn` gives it) came back empty, which had nothing to change (`undone`) or was an answer (`unsaid`).
 */
export type Missing = "empty" | "skipped" | "halted" | "undone" | "unsaid";

/** Every value `v` cites, by its path up to the place in a list: `$q.items[0].id` is of `q.`. */
export function citedIn(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(citedIn);
  if (typeof v !== "object" || v === null) return [];
  const { ref } = v as { ref?: unknown };
  const path = typeof ref === "string" ? parseRef(ref) : null;
  if (!path) return Object.values(v).flatMap(citedIn);
  const place = path.findIndex((p) => typeof p === "number");
  const names = (place < 0 ? path : path.slice(0, place)).filter((p) => p !== "items");
  return [`${names.join(".")}.`];
}

/**
 * What a turn that ended well says by code when something it was about is not there, or when none of its answers was
 * said and it did nothing (D-161, D-163): so it never ends in an error, or in «Hecho», for having found nothing. That it
 * found nothing, only when something it looked for came back empty; and after a question with nothing said, no more than
 * before: it may be his «No». From the journal, so a conversation opened again says the same. `said`: whether it gave
 * some answer.
 */
export function notFound(
  store: UserStore,
  run: string,
  said: boolean,
): "nothing-found" | "part-not-found" | "nothing-to-do" | "stopped-there" | null {
  const row = store.journal.run(run);
  const { steps: plan, looks } = (row?.plan ?? {}) as { steps?: PlanLine[]; looks?: true };
  // A model that saw what came back says it itself (D-176).
  if (row?.origin !== "turn" || row.flow || looks || !Array.isArray(plan)) return null;
  const steps = store.journal.steps(run);
  const detail = (s: { detail: unknown }) => (s.detail ?? {}) as Record<string, unknown>;
  const skipped = new Map(steps.filter((s) => s.kind === "skip").map((s) => [s.step, detail(s)]));
  const missing = (m: Missing) => [...skipped.values()].some((d) => d.missing === m);
  // What a rehearsal tried was not done.
  const did = steps.some((s) => s.kind === "call" && detail(s).effect !== "read" && !detail(s).dry);
  const some = said || did;
  if (missing("halted")) return some ? "stopped-there" : "nothing-found";
  // The plan saw to it itself: something ran because that was not there, or an answer said how many there were.
  const ran = plan.filter((x) => !skipped.has(x.id));
  const seenTo = (s: PlanLine) => {
    const of = (skipped.get(s.id)?.of ?? []) as string[];
    const about = (v: unknown, keys: string[]) =>
      citedIn(v).some((c) => keys.some((k) => c.startsWith(k) || k.startsWith(c)));
    return ran.some(
      (x) => about(x.when, [...of, `${s.id}.`]) || (x.op === "reply" && about(x.data, of)),
    );
  };
  if (missing("empty") || plan.some((s) => skipped.get(s.id)?.missing === "undone" && !seenTo(s)))
    return some ? "part-not-found" : "nothing-found";
  const has = (op: string) => plan.some((s) => s.op === op);
  if (some || !has("reply")) return null;
  return missing("unsaid") ? "nothing-found" : has("ask") ? null : "nothing-to-do";
}
/** Whether a turn ended at a step about something that is not there (`halted`). */
const endedHalfway = (store: UserStore, run: string) =>
  store.journal
    .steps(run)
    .some(
      (s) => s.kind === "skip" && (s.detail as { missing?: Missing } | null)?.missing === "halted",
    );
interface PlanLine {
  id: string;
  op?: unknown;
  when?: unknown;
  each?: unknown;
  data?: unknown;
}

/** One turn as a device shows it. */
function viewOf(store: UserStore, s: StoredEntity, undoable?: (run: string) => boolean): TurnView {
  const status = text(s, "status");
  const instead = store.journal.standIns(text(s, "run"));
  // With an answer, the line that part was not found is said once, as the turn ends, like the other notices; that it
  // stopped halfway stays.
  const said = json<unknown[]>(s.entity.values.f_replies, []).length > 0;
  const run = text(s, "run");
  const looks = status === "done" && (!said || endedHalfway(store, run));
  const none = looks ? notFound(store, run, said) : null;
  return {
    id: s.entity.id,
    request: text(s, "request"),
    ...(none ? { notices: [{ code: none }] } : {}),
    ...(instead.length ? { instead } : {}),
    run: text(s, "run"),
    status: status === "waiting" || status === "stopped" ? status : "done",
    replies: json<HistoryTurn["replies"]>(s.entity.values.f_replies, []).map((r) => {
      const rows = rowsOfKept(r.rows);
      return {
        component: r.component,
        data: Object.fromEntries(
          Object.entries(r.data).map(([k, x]): [string, Painted] => [k, paint(x)]),
        ),
        ...(rows ? { rows } : {}),
      };
    }),
    pending: json<Pending | null>(s.entity.values.f_pending, null),
    error: text(s, "error") || null,
    changed:
      text(s, "run") !== "" && (store.runUndoable(text(s, "run")) || !!undoable?.(text(s, "run"))),
    ...(severalDid(store, text(s, "run")) ? { several: true as const } : {}),
    at: Number(text(s, "at")) || 0,
    pointed: json<TurnChip[]>(s.entity.values.f_pointed, []).slice(0, 20),
    corrected: text(s, "corrected") === "1",
    corrects: text(s, "corrects") || null,
    ...(text(s, "sent") ? { sent: text(s, "sent") } : {}),
  };
}

/** More changes than this since a device last asked: it reads its conversation whole. */
const TALK_CHANGES = 2000;
/**
 * What changed in the conversations since the store's version `since` (task 324), from its log and nothing else, so a
 * device may ask it every few seconds (A-15): whether the list did, and the turns made or changed; null when it is to
 * be read whole: too long ago, a version this store never had (a copy put back), or something undone, which may be
 * what any of the turns did.
 */
export function talkSince(
  store: UserStore,
  since: number,
): { list: boolean; turns: ReadonlySet<string> } | null {
  const now = store.version();
  if (since === now) return { list: false, turns: new Set() };
  if (since > now || now - since > TALK_CHANGES) return null;
  const { changes } = store.changes({ after: since, limit: TALK_CHANGES });
  if (changes.some((c) => c.undoes !== null)) return null;
  const of = (type: string) => changes.filter((c) => c.type === type);
  return { list: of(CONVERSATION).length > 0, turns: new Set(of(TURN).map((c) => c.target)) };
}

/**
 * The turns a server that stopped was doing: nothing goes on with them, so each ends saying so (`cut-short`), and can
 * be tried again. Told as the store opens, before any turn of this server. `goesOn`: the turns that wait for an answer
 * (their state is in the journal), or for an automation, which go on.
 */
export function endCutTurns(store: UserStore, goesOn: (run: string) => boolean): number {
  if (!store.schema().types[TURN]) return 0;
  let n = 0;
  for (const s of turnsWhere(store, "status", "waiting")) {
    if (goesOn(text(s, "run"))) continue;
    store.update(
      s.entity.id,
      { f_status: v("stopped"), f_pending: v(""), f_error: v("cut-short") },
      meta(),
    );
    n++;
  }
  return n;
}

/**
 * A turn written as it stands (made the first time, updated as its run goes on: a question answered, a confirmation
 * given). The conversation gets its title from its first request and its time from its latest turn.
 */
export function recordTurn(
  store: UserStore,
  t: {
    /** The turn's own record once it has one. */
    id: string | null;
    conversation: string;
    request: string;
    run: string;
    status: TurnView["status"];
    replies: HistoryTurn["replies"];
    pending: Pending | null;
    error: string | null;
    at: number;
    device?: string;
    /** Who wrote the request (`HistoryTurn.requestLabel`): written when the turn is first kept, kept after. */
    requestLabel?: Label;
    /** What the user pointed at with it: written when the turn is first kept, never changed after. */
    chips?: TurnChip[];
    /**
     * The run of the turn it corrects (§3.1): written when the turn is first kept (the owner edited his message), or once
     * its plan, which took that turn back (`turns.undo`, «antes te he dicho X, pero es Y»), ends done (a stop after
     * brings that turn back: task 120); never changed after.
     */
    corrects?: string;
    /** The id its device gave the message (`turnSent`): written when the turn is first kept, never changed after. */
    sent?: string;
  },
): string | null {
  const c = conversation(store, t.conversation);
  const writes = {
    f_request: v(t.request),
    f_conversation: v(t.conversation),
    f_run: v(t.run),
    f_status: v(t.status),
    f_replies: v(JSON.stringify(t.replies)),
    f_pending: v(t.pending ? JSON.stringify(t.pending) : ""),
    f_error: v(t.error ?? ""),
  };
  // Deleted while it ran: its turn ends in the trash as it would have there, so back from it nothing is missing.
  if (!c) {
    if (t.id && store.get(t.id)) store.update(t.id, writes, meta(t.device));
    return null;
  }
  let id = t.id;
  store.batch(() => {
    const was = id ? store.get(id) : null;
    if (id && was) {
      const all: Record<string, { value: string; label: Label }> = { ...writes };
      // Its request keeps who wrote it.
      const by = requestLabelOf(was);
      if (by) all.f_request = { value: t.request, label: by };
      if (t.corrects && !was.entity.values.f_corrects && hasField(store, TURN, "corrects"))
        all.f_corrects = v(t.corrects);
      store.update(id, all, meta(t.device));
    } else
      id = store.create(
        TURN,
        {
          ...writes,
          ...(t.requestLabel ? { f_request: { value: t.request, label: t.requestLabel } } : {}),
          f_at: v(String(t.at)),
          ...(t.chips?.length && hasField(store, TURN, "pointed")
            ? { f_pointed: v(JSON.stringify(t.chips)) }
            : {}),
          ...(t.corrects && hasField(store, TURN, "corrects") ? { f_corrects: v(t.corrects) } : {}),
          ...(t.sent && hasField(store, TURN, "sent") ? { f_sent: v(t.sent) } : {}),
        },
        meta(t.device),
      ).entity.id;
    const conv: Record<string, ReturnType<typeof v>> = { f_last: v(String(t.at)) };
    if (!c.title) conv.f_title = v(titleFrom(t.request));
    store.update(t.conversation, conv, meta(t.device));
  });
  return id;
}

/**
 * A turn that shows a question or a card nothing waits on any more (its server stopped halfway, or what was kept of it
 * is gone) ends for him too, saying why: `card`, the one he answered; none, whichever it shows. Whether it did.
 */
export function endWaitingTurn(
  store: UserStore,
  run: string,
  error: string,
  card?: string,
): boolean {
  if (!run || !store.schema().types[TURN]) return false;
  const s = turnsWhere(store, "run", run)[0];
  if (!s || text(s, "status") !== "waiting") return false;
  const pending = json<Pending | null>(s.entity.values.f_pending, null);
  if (!pending || (card !== undefined && pending.id !== card)) return false;
  store.update(
    s.entity.id,
    { f_status: v("stopped"), f_pending: v(""), f_error: v(error) },
    meta(),
  );
  return true;
}

/** The turns of a conversation that wait for him and came before that of `run`, with what each shows. */
export function waitingBefore(
  store: UserStore,
  conversation: string,
  run: string,
): { run: string; pending: Pending }[] {
  if (!store.schema().types[TURN]) return [];
  const own = turnsWhere(store, "run", run)[0];
  const at = own ? Number(text(own, "at")) : Number.POSITIVE_INFINITY;
  return turnsWhere(store, "status", "waiting").flatMap((s) => {
    const pending = json<Pending | null>(s.entity.values.f_pending, null);
    const before = text(s, "run") !== run && Number(text(s, "at")) < at;
    return pending && before && text(s, "conversation") === conversation
      ? [{ run: text(s, "run"), pending }]
      : [];
  });
}

/** A turn's kept figure rows, read back: only what still says a page and a block (AU-137). */
function rowsOfKept(v: unknown): Record<string, RowsOf> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, RowsOf> = {};
  for (const [k, x] of Object.entries(v)) {
    const r = rowsOfVal(x);
    if (r) out[k] = r;
  }
  return Object.keys(out).length ? out : null;
}
