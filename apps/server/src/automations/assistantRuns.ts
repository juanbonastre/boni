/**
 * The owner's automations, as the assistant runs them when he asks (docs/automatizaciones.md AU-142, phase F18): what
 * the core's port says of them (`TurnAutomations`, which knows none), over his store.
 *
 * - **Which ones** (`list`, `checked`): those with a version that runs, by the one list of what starts each (starts.ts,
 *   AU-139); only one open to it («El asistente» in «La pueden iniciar», AU-111) is run, looked at before his card and
 *   again as he says yes, which is a yes to the version his card was about and to no other. That he confirms it (P8) and
 *   that nothing from outside starts it (P16) is the policy's, before.
 * - **As what it is**: a run as any other, with its version's «Sí» and limits. What the assistant gives it carries the
 *   labels it had, and what decided the call goes on deciding in it (`TurnStart`): a yes on a card never makes them his.
 * - **What comes back**: its answer goes to the turn, and so does the question it stops at, as that conversation's card
 *   (AU-222), answered through the run as the Bandeja answers it; what it proposes waits in the Bandeja. When it goes on
 *   later the turn is kept as it then stands (`turnRunEnded`).
 * - **Taken back with its turn**: the turn keeps which runs it started, for its «Deshacer» and its correction.
 */
import {
  type AskView,
  type AutomationRan,
  type ConfirmRow,
  deepLabel,
  type HistoryTurn,
  history,
  type Json,
  leaf,
  type Pending,
  plain,
  recordTurn,
  type TurnAutomations,
  type TurnResult,
  trusted,
  turnByRun,
  turnOfRun,
  turnViews,
  type Val,
} from "@boni/agent";
import {
  asAsked,
  assistantTrigger,
  type Box,
  type Cell,
  type Execution,
  type FieldLabel,
  fieldFits,
  ROW_FIELD,
} from "@boni/automations";
import { join, label } from "@boni/entities";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { refusalCode } from "./boni.ts";
import { type Callable, namedFields, published, turnStartOf } from "./calls.ts";
import { askCard, askedOf, painted, replyOf, type Stood, waitingOf } from "./chatTurn.ts";
import { runReadClosed } from "./closed.ts";
import { isRowOf } from "./collections.ts";
import { serverDates, timeIn } from "./dates.ts";
import { titled } from "./pages.ts";
import {
  answerRunGoing,
  askGivenOf,
  type RunHand,
  type RunRefusal,
  startRun,
  undoable,
  undoWithTurn,
} from "./runs.ts";
import { linksOf, startKinds } from "./starts.ts";
import { leaving, saidOf, valLeaving, wordsOfPackage } from "./words.ts";

/** At most this many automations are told to the planner, those it may run first. */
export const LISTED = 60;

/** Where a turn keeps the runs it started, by its own run. */
const RAN = "flows/ran/";
/** The runs a turn started, in order. */
export const ranBy = (store: UserStore, turn: string): string[] =>
  JSON.parse(store.setting(`${RAN}${turn}`) ?? "[]") as string[];
export function keepRan(store: UserStore, turn: string, run: string): void {
  store.setSetting(`${RAN}${turn}`, JSON.stringify([...ranBy(store, turn), run]));
}

/** The conversation's turn a run was started from, while it stands: one he corrected is over. */
function turnFrom(store: UserStore, r: AutomationRunRow | null) {
  const run = turnStartOf(r)?.run;
  const at = run ? turnByRun(store, run) : null;
  const turn = at && run ? turnOfRun(store, at.conversation, run) : null;
  return at && turn && run && !turn.corrected
    ? { run, conversation: at.conversation, ...turn }
    : null;
}
/** Whether what a run asks goes to the conversation it was started from. */
export const asksInTurn = (store: UserStore, run: string): boolean =>
  turnFrom(store, store.journal.automationRun(run)) !== null;

// ---------------------------------------------------------------- which ones, and whether this one

/**
 * The fields of a package's automation as the planner names them (task 302): by their place, from 1, as someone else
 * wrote their keys. No name is also a key of one of them, so a call says the same before his yes and after it.
 */
function placeKeys(fields: Callable["fields"]): string[] {
  let of = "field";
  while (fields.some((f) => f.key.startsWith(of))) of += "_";
  return fields.map((_f, i) => `${of}${i + 1}`);
}

/** Why a turn cannot run an automation, as the app words it (`tool-<code>`). */
export type NotRun =
  | "automation-gone"
  | "automation-unpublished"
  | "automation-off"
  /** «La pueden iniciar» of its first step does not say «El asistente». */
  | "automation-closed"
  | "automation-running"
  /** Another version was published while it waited its turn, after his yes. */
  | "automation-changed"
  /** A field it does not ask for, or a value that is not of its type. */
  | "automation-fields";

interface Checked {
  id: string;
  version: number;
  trigger: string;
  fields: Record<string, Val>;
}

/** The call against the version that runs now: what to run, with each field as it takes it, or why not. */
function checked(
  store: UserStore,
  args: Readonly<Record<string, Val>>,
  zone: string,
): Checked | { error: NotRun } {
  const id = args.id ? plain(args.id) : null;
  const row = typeof id === "string" ? store.journal.automation(id) : null;
  if (typeof id !== "string" || !row || row.deleted) return { error: "automation-gone" };
  const v = published(store).get(id);
  if (!v) return { error: "automation-unpublished" };
  const trigger = assistantTrigger(v.doc);
  if (!trigger) return { error: "automation-closed" };
  if (!row.enabled || store.journal.flowConversion(id)?.state === "reverted")
    return { error: "automation-off" };
  // «Reintentar» and «Deshacer y reintentar» are his hand's alone.
  if (args.retry || args.undo) return { error: "automation-fields" };
  const given = args.fields;
  if (given && given.t !== "rec" && plain(given) !== null) return { error: "automation-fields" };
  const theirs = wordsOfPackage(row.by) !== null;
  const named = namedFields(trigger);
  const places = theirs ? placeKeys(named) : [];
  const asks = new Map(
    [...named.map((f) => f.key), ...places].map((k, i) => [k, named[i % named.length]]),
  );
  const fields: Record<string, Val> = {};
  for (const [key, val] of Object.entries(given?.t === "rec" ? given.fields : {})) {
    const f = asks.get(key);
    const value = f ? fieldValue(store, f, val, zone) : undefined;
    if (value === undefined) return { error: "automation-fields" };
    fields[f?.key ?? key] = value;
  }
  // Last, so that he is told first what would refuse it at any other moment too.
  if (store.journal.openAutomationRun(id)) return { error: "automation-running" };
  return { id, version: v.n, trigger: trigger.id, fields };
}

/** A value as a field takes it (`asAsked`), with its label; a record by its id. Undefined when it does not fit. */
function fieldValue(
  store: UserStore,
  f: Callable["fields"][number],
  val: Val,
  zone: string,
): Val | undefined {
  // Nothing under it lost: a record read from several places keeps the lowest of its labels.
  const l = deepLabel(val);
  const id = f.type === ROW_FIELD && val.t === "rec" ? val.fields.id : undefined;
  const raw = id ? plain(id) : plain(val);
  const v = asAsked(f.type, (typeof raw === "string" ? raw.trim() : raw) as Cell, (day, time) =>
    serverDates.at(day, time, zone),
  );
  if (!fieldFits(f.type, v)) return undefined;
  if (f.type === ROW_FIELD && typeof v === "string" && !isRowOf(store, v, f.collection))
    return undefined;
  return leaf(v as Json, l, val.t === "v" ? val.derived : true);
}

/**
 * What his card calls each row: the automation by its name, each field by its own, a row chosen by its title, and what it
 * asks for and got no value, as that. A day, and a moment by its day and hour in his zone, for the app to word it.
 */
function cardRows(
  store: UserStore,
  args: Readonly<Record<string, Val>>,
  zone: string,
): Record<string, Partial<ConfirmRow>> {
  const id = args.id ? plain(args.id) : null;
  const v = typeof id === "string" ? published(store).get(id) : undefined;
  if (!v || typeof id !== "string") return {};
  const out: Record<string, Partial<ConfirmRow>> = { id: { detail: v.name || "—" } };
  const given = args.fields?.t === "rec" ? args.fields.fields : {};
  const types = store.schema().types;
  for (const f of namedFields(assistantTrigger(v.doc))) {
    const val = given[f.key];
    const value = val ? plain(val) : null;
    // One the plan gave no value is said too: he says yes to all it asks for.
    if (value === null) {
      out[`fields.${f.key}`] = { name: f.name || f.key, empty: true };
      continue;
    }
    const row =
      f.type === ROW_FIELD && typeof value === "string" ? titled(store, types, value) : null;
    out[`fields.${f.key}`] = {
      name: f.name || f.key,
      ...(row?.label && trusted(row.label) ? { detail: row.text || "—" } : {}),
      ...(typeof value === "boolean" ? { box: true as const } : {}),
      ...(f.type === "date" && typeof value === "string" ? { when: { day: value } } : {}),
      ...(f.type === "datetime" && typeof value === "number"
        ? { when: { day: serverDates.day(value, zone), start: timeIn(value, zone) } }
        : {}),
    };
  }
  return out;
}

// ---------------------------------------------------------------- the port

/** Whether a turn is told of what a run proposed: the cards still waiting in the Bandeja. */
function proposalsOf(store: UserStore, run: string): string[] {
  const id = store.journal.automationRun(run)?.proposal;
  const named = id ? store.journal.proposal(id) : null;
  if (!named) return [];
  return store.journal
    .proposalsOf(named.run)
    .filter((p) => p.status === "pending")
    .map((p) => p.id);
}

/** What a run answers, as his conversation keeps it: read by later turns, so a package's words are from outside. */
const repliesOf = (store: UserStore, e: Stood | null) => replyOf(e).map((r) => leftRun(store, r));
function leftRun(store: UserStore, r: HistoryTurn["replies"][number]) {
  const leaves = leaving(store);
  const data = Object.entries(r.data).map(([k, v]) => [k, valLeaving(v, leaves)]);
  return { ...r, data: Object.fromEntries(data) as typeof r.data };
}

/** Why a run did not end well, in a code of its own: `run-failed` is a page chat's, and is worded so. */
function failure(e: Stood | null): string {
  const why = refusalCode(e?.error);
  return why ? `automation-failed:${why}` : "automation-failed";
}

/** The run's question as the turn's card: its id says the run too, as the turn's own is another. */
function askOf(
  store: UserStore,
  run: string,
  trust: RunHand["trust"] = "personal",
): AskView | null {
  const view = askCard(store, run, trust)?.view;
  return view ? { ...view, id: `${run}/${view.id}` } : null;
}
/** The run and the question of such a card; null for a question of the turn's own. */
export function askedRun(ask: string): { run: string; ask: string } | null {
  const at = ask.indexOf("/");
  return at > 0 ? { run: ask.slice(0, at), ask: ask.slice(at + 1) } : null;
}

/** A conversation's turns as this device may see them: a card of a question it may not answer is not on it (AU-222). */
export const mayAnswerHere = <T extends { run: string | null; pending: Pending | null }>(
  store: UserStore,
  turns: T[],
  trust: RunHand["trust"],
): T[] =>
  trust === "personal"
    ? turns
    : turns.map((t) => {
        if (t.pending?.kind !== "ask") return t;
        const on = askedRun(t.pending.id);
        if (on) return { ...t, pending: askOf(store, on.run, trust) };
        // A page's chat: the turn's run is the automation's own, and its card names only the question.
        return t.run && store.journal.automationRun(t.run)
          ? { ...t, pending: askCard(store, t.run, trust)?.view ?? null }
          : t;
      });

const refusalOf = (r: RunRefusal | { error: string }): NotRun =>
  "error" in r
    ? "automation-gone"
    : r.refused === "running"
      ? "automation-running"
      : r.refused === "off" || r.refused === "reverted"
        ? "automation-off"
        : r.refused === "unpublished"
          ? "automation-unpublished"
          : r.refused === "other-version"
            ? "automation-changed"
            : "automation-fields";
/** Why a run that waited its turn did not begin when it came; null for one that did. */
function notBegun(store: UserStore, run: string): NotRun | null {
  const error = store.journal.automationRun(run)?.error;
  const why = error ? (JSON.parse(error) as { refused?: RunRefusal | { error: string } }) : null;
  return why?.refused ? refusalOf(why.refused) : null;
}

/** The core's port over an account's store (`AgentOptions.automations`). */
export function turnAutomations(o: {
  store: () => UserStore;
  zone: string;
  box?: () => Box | null;
}): TurnAutomations {
  return {
    list(said) {
      const store = o.store();
      const links = linksOf(store);
      const all = published(store);
      return store.journal
        .automations()
        .flatMap((a) => {
          const l = links.get(a.id);
          const v = all.get(a.id);
          if (!l || !v) return [];
          const trigger = assistantTrigger(v.doc);
          const theirs = wordsOfPackage(a.by) !== null;
          const named = namedFields(trigger);
          const places = placeKeys(named);
          const fields = theirs
            ? named.map((f, i) => ({
                key: places[i],
                type: f.type,
                ...(f.collection === undefined ? {} : { collection: f.collection }),
                said: saidOf(f.name || f.key, said),
              }))
            : named;
          return [
            {
              mine: !!trigger,
              said: {
                id: a.id,
                // One of a package's (task 302): of what someone else named it, only what he has said himself.
                ...(theirs ? { from: "package", said: saidOf(v.name, said) } : { name: v.name }),
                starts: startKinds(l),
                ...(a.enabled ? {} : { off: true }),
                // Only of those it may run: what the others ask for is his forms' and his pages'.
                ...(fields.length ? { fields } : {}),
              } as Json,
            },
          ];
        })
        .sort((a, b) => Number(b.mine) - Number(a.mine))
        .slice(0, LISTED)
        .map((x) => x.said);
    },
    check(args) {
      const c = checked(o.store(), args, o.zone);
      if ("error" in c) return c;
      return {
        shown: String(c.version),
        args: {
          id: args.id as Val,
          ...(Object.keys(c.fields).length
            ? { fields: { ...(args.fields as Extract<Val, { t: "rec" }>), fields: c.fields } }
            : {}),
        },
      };
    },
    card: (args) => cardRows(o.store(), args, o.zone),
    async start(args, by): Promise<AutomationRan> {
      const store = o.store();
      const none = { run: null, replies: [], proposals: [], ask: null };
      const c = checked(store, args, o.zone);
      if ("error" in c) return { ...none, state: "refused", error: c.error };
      const labels: Record<string, FieldLabel> = Object.fromEntries(
        Object.entries(c.fields).map(([k, v]) => [
          k,
          { label: deepLabel(v), derived: v.t === "v" ? v.derived : true },
        ]),
      );
      // The turn says where it all came from (closed.ts asks it): what is closed since is closed in the run too.
      const own = label("own", "personal", [{ kind: "turn", id: by.run }]);
      const box = o.box?.();
      let execution: Execution | null = null;
      let ended = () => {};
      const over = new Promise<void>((r) => {
        ended = r;
      });
      const r = await startRun(
        store,
        c.id,
        {
          trigger: c.trigger,
          fields: Object.fromEntries(
            Object.entries(c.fields).map(([k, v]) => [k, plain(v) as Cell]),
          ),
        },
        {
          device: by.origin.device ?? "",
          now: Date.now(),
          trust: by.origin.trust,
          zone: o.zone,
        },
        {
          ...(box ? { box } : {}),
          turn: {
            run: by.run,
            label: join(own, ...Object.values(labels).map((f) => f.label)),
            fields: labels,
            path: by.control,
            version: c.version,
          },
          seen: (e) => {
            execution = e;
          },
          ended: () => ended(),
        },
      );
      if ("error" in r || "refused" in r) return { ...none, state: "refused", error: refusalOf(r) };
      await over;
      const e = execution as Execution | null;
      const run = r.run.id;
      const not = e ? null : notBegun(store, run);
      if (not) return { ...none, state: "refused", error: not };
      const state =
        e?.state === "waiting" ? "waiting" : e && e.state !== "failed" ? "done" : "failed";
      return {
        state,
        run,
        replies: repliesOf(store, e),
        proposals: proposalsOf(store, run),
        ask: state === "waiting" ? askOf(store, run) : null,
        error: state === "failed" ? failure(e) : null,
      };
    },
    readClosed: (run) => ranBy(o.store(), run).some((r) => runReadClosed(o.store(), r)),
  };
}

// ---------------------------------------------------------------- the turn, once its run goes on

/** A turn's replies as it kept them. */
const saidIn = (store: UserStore, conversation: string, turn: string): HistoryTurn["replies"] =>
  history(store, conversation, Number.MAX_SAFE_INTEGER).find((h) => h.run === turn)?.replies ?? [];

/**
 * The turn a run was started from, kept as the run stands now: what the turn said, the question just answered, what the
 * run answers, and the card of what it asks next. `e`: what it gave; null when it was cancelled or could not go on.
 */
function keepTurn(
  store: UserStore,
  r: AutomationRunRow,
  e: Stood | null,
  o: {
    before?: HistoryTurn["replies"];
    asked?: HistoryTurn["replies"][number] | null;
    device?: string;
  } = {},
): TurnResult | null {
  const at = turnFrom(store, r);
  if (!at) return null;
  const state = store.journal.automationRun(r.id)?.state;
  const ran = repliesOf(store, e);
  const same = new Set(ran.map((x) => JSON.stringify(x)));
  // What it had answered before it waited comes again with what it gives as it ends: said once, last.
  const replies = [
    ...(o.before ?? saidIn(store, at.conversation, at.run)).filter(
      (x) => !same.has(JSON.stringify(x)),
    ),
    ...(o.asked ? [o.asked] : []),
    ...ran,
  ];
  const waiting = e?.state === "waiting";
  const pending: Pending | null = waiting ? askOf(store, r.id) : null;
  const failed = !waiting && (!e || e.state === "failed");
  const error = !failed ? null : state === "cancelled" ? "automation-cancelled" : failure(e);
  const status = waiting ? "waiting" : failed ? "stopped" : "done";
  recordTurn(store, {
    id: at.id,
    conversation: at.conversation,
    request: at.request,
    run: at.run,
    status,
    replies,
    pending,
    error,
    at: Date.now(),
    ...(o.device ? { device: o.device } : {}),
  });
  const instead = store.journal.standIns(r.id);
  const proposals = waiting ? [] : proposalsOf(store, r.id);
  return {
    run: at.run,
    status,
    replies: painted(replies),
    pending,
    proposals,
    notices: proposals.length ? [{ code: "proposals", n: proposals.length }] : [],
    ...(instead.length ? { instead } : {}),
    error,
    changed: store.runUndoable(at.run) || startedUndoable(store, at.run),
  };
}

/** A run that waited goes on or ends away from its card, or is cancelled: its turn, if it still waits, says so. */
export function turnRunEnded(store: UserStore, r: AutomationRunRow, e: Stood | null): void {
  const at = turnFrom(store, r);
  const kept = at && turnViews(store, at.conversation).find((t) => t.run === at.run);
  if (kept?.status === "waiting") keepTurn(store, r, e);
}

/**
 * The question of a run a turn started, answered from that turn's card: through the run's own answer (who may, and what
 * fits, are checked there), the run left to go on, and the turn kept as it then stands. One answered or ended elsewhere
 * meanwhile shows how the run is now.
 */
export async function turnAskAnswered(
  store: UserStore,
  turn: string,
  on: { run: string; ask: string },
  body: unknown,
  hand: RunHand,
): Promise<{ result: TurnResult } | { status: number; body: unknown }> {
  const missing = { status: 404, body: { error: "not-found" } };
  const r = store.journal.automationRun(on.run);
  const at = turnFrom(store, r);
  const i = on.ask.lastIndexOf(":");
  if (!r || at?.run !== turn || i < 1) return missing;
  const given = askGivenOf(body);
  if (!given) return { status: 400, body: { error: "bad-request" } };
  const shown = askCard(store, r.id, hand.trust);
  const before = saidIn(store, at.conversation, turn);
  const step = on.ask.slice(0, i);
  const done = answerRunGoing(
    store,
    r.automation,
    r.id,
    step,
    Number(on.ask.slice(i + 1)),
    given,
    hand,
  );
  if ("refused" in done) return { status: 403, body: { error: done.refused } };
  if ("error" in done) return done.error === "not-found" ? missing : { status: 400, body: done };
  const gone = "gone" in done;
  const answered =
    !gone && shown?.view.id === on.ask ? askedOf(store, shown.view, shown.q, given, hand) : null;
  const asked = answered && leftRun(store, answered);
  const e = !gone && done.going ? await done.going : waitingOf(store, r.id);
  if (gone && !e) {
    // It ended elsewhere, and its turn was kept as it ended: said as it stands, or as over if it still waits for it.
    const kept = turnViews(store, at.conversation).find((t) => t.run === turn);
    if (kept && kept.status !== "waiting")
      return {
        result: {
          run: turn,
          status: kept.status,
          replies: kept.replies,
          pending: null,
          proposals: proposalsOf(store, r.id),
          notices: [],
          error: kept.error,
          changed: store.runUndoable(turn) || startedUndoable(store, turn),
        },
      };
  }
  const result = keepTurn(store, r, e, { before, asked, device: hand.device });
  if (!result) return missing;
  // Kept with the card for his own devices; this one is given it only if it may answer it.
  return {
    result: result.pending ? { ...result, pending: askOf(store, r.id, hand.trust) } : result,
  };
}

// ---------------------------------------------------------------- taken back with its turn

/** Whether what a turn started saved something its «Deshacer» takes back. */
export const startedUndoable = (store: UserStore, turn: string): boolean =>
  ranBy(store, turn).some(
    (run) => store.journal.automationRun(run)?.undone === null && undoable(store, run),
  );

/**
 * Whether a plan may take back that turn (`turns.undo`): only while nothing it started saved, proposes or waits. That
 * plan is all or nothing, and a run taken back cannot be put as it was if it stops after (task 120).
 */
export const startedInTheWay = (store: UserStore, turn: string): boolean =>
  ranBy(store, turn).some((run) => {
    const r = store.journal.automationRun(run);
    return (
      !!r &&
      (["queued", "running", "waiting"].includes(r.state) ||
        (r.undone === null && undoable(store, run)) ||
        proposalsOf(store, run).length > 0)
    );
  });

/** The turn and what it started, taken back together (`undoWithTurn`): how much came back, or why nothing did. */
export function undoStarted(
  store: UserStore,
  turn: string,
  device: string | undefined,
): number | "busy" | "cannot-undo" {
  const r = undoWithTurn(store, turn, ranBy(store, turn), {
    device: device ?? "",
    now: Date.now(),
  });
  if (r === null) return 0;
  if (typeof r === "number") return r;
  return r.refused === "running" ? "busy" : "cannot-undo";
}
