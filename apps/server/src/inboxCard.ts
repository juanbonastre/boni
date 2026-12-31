import { randomUUID } from "node:crypto";
import { calibrate, historyConfidence, type Json, levelsOf, resolve } from "@boni/agent";
import { EXAMPLE_SOURCE } from "@boni/automations";
import {
  type CalEvent,
  clockIn,
  daysAround,
  dayToIso,
  fromLocal,
  isoToDay,
  isZone,
  likeTitle,
  makeOccurrence,
  occurrenceDays,
  occurrenceKey,
  type PropValue,
  parseRule,
  readWhen,
  todayIn,
  toLocal,
} from "@boni/calendar";
import { branch, isDay, rolesOf, type Schema, type TypeDef } from "@boni/entities";
import type { ProposalRow, UserStore } from "@boni/store";
import { decisionHistory, wouldAccept } from "./autoAccept.ts";
import { runRowOf } from "./automations/acceptRunName.ts";
import {
  calendarDefs,
  onlyTasks,
  ownHourFields,
  ruleFields,
  taskDoneField,
} from "./calendarStore.ts";
import { DROP_ANYWAY, TAKE_OTHER, takenTitle } from "./clashes.ts";
import type { ExternalItem } from "./externalItems.ts";
import {
  type FollowCard,
  followCard,
  type InvitationCard,
  invitationCard,
  type MailsKnown,
} from "./invitationEvents.ts";
import { clockRows } from "./invitationWhen.ts";
import { mailOfRun } from "./mailReview.ts";
import { sitesOf } from "./sites.ts";
import { nameOfActor } from "./systemCollections.ts";

/** The source of the «Ejemplos» of a «Lectora» (packages/automations ai.ts), as a proposal keeps it. */
export const EXAMPLE = `${EXAMPLE_SOURCE.kind}:${EXAMPLE_SOURCE.id}`;

/**
 * What the inbox shows of a proposal, made by code from its real arguments (decided 2026-10-22): what it does in
 * words ("Añadir tarea a Docencia"), where it came from (the mailbox, the sender, the subject; or the note edited
 * by hand), its day and times, how many times the owner already accepted one like it, and what he has that day and the
 * days around it (the mini calendar). The card is compact when the source says everything and it happened before,
 * detailed otherwise; the code decides, never a model. Nothing here is followed or opened: text only.
 */
export interface InboxCard {
  action: "create" | "update" | "delete" | "other";
  collection: string | null;
  /** The collection's id (the owner may move the proposal to another one before accepting). */
  collectionId: string | null;
  kind: "event" | "task" | "item";
  title: string | null;
  day: string | null;
  start: string | null;
  end: string | null;
  source: {
    kind: "mail";
    account: string | null;
    from: string;
    subject: string;
    excerpt: string;
    /**
     * The mail's own row in Boni: «Ver correo» shows it in the side panel, and Gmail's icon asks the server for the
     * address of that very mail (`GET /api/mail/webmail/:id`, task 68).
     */
    open: { type: string; id: string };
    /** Its Message-ID (the search Gmail falls back to when even «Todos» has it no more; task 55). */
    messageId: string | null;
    /**
     * The owner opened it (task 73): the mailbox marks it read (its `\Seen`, kept on the mail by the connector); null
     * when the mailbox has not said yet.
     */
    read: boolean | null;
  } | null;
  /**
   * Why it was made: the reader's quote of the mail (`verbatim` when the code finds those very words in it; a
   * model's words are never trusted to be a quote).
   */
  why: { text: string; verbatim: boolean } | null;
  /**
   * The website of his where he does what the mail asks (sites.ts, D-142): its address as «Memoria» says it now, never
   * anything of the mail. Null when he told Boni of none for that, or has taken it out since.
   */
  site: string | null;
  /** The assistant that proposes it through the MCP, where the owner lets it only propose (DT-20); null: not one. */
  by: string | null;
  /** Proposals like it (same collection and source) the owner accepted before. */
  familiar: number;
  /** It has what an entry of its kind needs (a title; a day for tasks and events). */
  complete: boolean;
  /**
   * "Ya lo hice": its collection has a task column, so it can be made already done. Not an appointment that has not
   * started: one with an hour, or one of days in a collection whose records may last several (D-145).
   */
  canMarkDone: boolean;
  /**
   * Boni would have accepted it alone (decided 2026-10-23: measured first, turned on by him later): the rule of
   * autoAccept.ts over his decisions on proposals like it.
   */
  wouldAccept: boolean;
  mode: "compact" | "detailed";
  /** The day before, the day and the day after, with what is in the calendar on each. */
  context: { day: string; items: { title: string; start: string | null; end: string | null }[] }[];
  /**
   * A time for a task the mail gave none for (decided 2026-11-02): the first free hour of its day in the calendar,
   * as a decision of the procedure (docs/fiabilidad.md, area «Horas», class A): asked on the card, or set alone
   * once his answers earn it («do»: the card's `start` and `end` already say it).
   */
  suggestedTime: SuggestedTime | null;
  /** What an earlier proposal of the same thread of mail said, when this one changed its day or hours (task 46). */
  before: { day: string | null; start: string | null; end: string | null } | null;
  /** What the invitation it comes from says and its fields do not: until when it lasts and how it repeats (D-102). */
  invitation: InvitationCard | null;
  /** A change to an event he already has, as a later mail of its invitation says (D-101); null for any other. */
  follow: Omit<FollowCard, "title"> | null;
  /**
   * The earlier mails of its thread it also comes from (task 68; decided 2026-11-05: a suggestion drawn from
   * several mails offers a way to unfold them and see the mails involved): newest first, at most
   * five, found by following each earlier proposal back. Empty when it comes from one mail.
   */
  earlier: {
    from: string;
    subject: string;
    at: string | null;
    open: { type: string; id: string };
  }[];
  /**
   * What the calendar says of a proposal to create (task 51, phase A; code, never a model): an entry that is the
   * same thing (a like title, and the same moment when both have one), from his own calendars or an external one
   * (`external`: the event's id, so accepting links the record to it instead of making a second one), and up to
   * three others it overlaps. Null when the proposal has no day or no title.
   */
  calendar: {
    already: CalendarEntry | null;
    /** An entry at the same moment that may be it (task 58): the card asks, «Es el mismo» puts the proposal into it. */
    same: CalendarEntry | null;
    overlaps: Item[];
  } | null;
  /**
   * The card checked again now, each time it is served (task 73; docs/correo.md §6, decision 4): code over the
   * store and the request's clock, never a model, never stored in the proposal. `fromToday`: its day from today
   * where the owner lives (-1 yesterday, 0 today, 1 tomorrow; null for any other day, or none). `state`: «Ya hecho» (the
   * same task is in the calendar marked done), «Ya está en el calendario» (the same entry is there), «Ya pasó» (its
   * day, or its hour, has passed); null when none. Nothing leaves the Bandeja on its own: the owner decides, and
   * accepting checks it again (`recheckOnAccept`).
   */
  now: { fromToday: number | null; state: CardState | null };
}
export type CardState = "done" | "calendar" | "past";
/** An entry of the calendar as a card names it: a record's (`id`) or an external calendar's event (`external`). */
export interface CalendarEntry {
  id: string | null;
  title: string;
  start: string | null;
  end: string | null;
  calendar: string | null;
  external: string | null;
  /** A task of his own calendar marked done (task 73); null for an event, or an external calendar's. */
  done: boolean | null;
}
export interface SuggestedTime {
  start: string;
  end: string;
  /** The keys of the collection's fields playing `time` and `endTime`, where the time goes when taken. */
  startKey: string;
  endKey: string | null;
  outcome: "ask" | "do";
}

export const TIME_AREA = "time";
/** Asked from the first; set alone from 0.9 of his answers (calibrated), as a decision inside the proposal. */
export const TIME_THRESHOLDS = { ask: 0, do: 0.9 } as const;
/** What the earlier proposal of its thread said, by the clock its own card had; as it was kept, when it is gone. */
function beforeOf(store: UserStore, p: ProposalRow): InboxCard["before"] {
  if (!p.before) return null;
  const was = store.journal.proposal(p.before.proposal);
  const said = was && proposedWhen(store, was);
  // The card of a whole run has no rows to say it by.
  const { day, start, end } = said && (said.day || said.start) ? said : p.before;
  return { day, start, end };
}

/** The earlier mails a proposal of a thread comes from (task 68): each earlier proposal's mail, back along `before`. */
function earlierMails(
  store: UserStore,
  p: ProposalRow,
  current: string | null,
): InboxCard["earlier"] {
  const out: InboxCard["earlier"] = [];
  const seen = new Set<string>([p.id]);
  const mails = new Set<string>(current ? [current] : []);
  let at = p.before?.proposal ? store.journal.proposal(p.before.proposal) : null;
  while (at && out.length < 5 && !seen.has(at.id)) {
    seen.add(at.id);
    const mail = at.run ? mailOfRun(store, at.run) : null;
    const m = mail && !mails.has(mail) ? store.get(mail) : null;
    if (mail && m && m.entity.deleted === undefined) {
      mails.add(mail);
      const v = m.entity.values;
      out.push({
        from: textOf(v.f_de_nombre) || textOf(v.f_de),
        subject: textOf(v.f_asunto).slice(0, 200),
        at: textOf(v.f_fecha) || null,
        open: { type: m.entity.type, id: m.entity.id },
      });
    }
    at = at.before?.proposal ? store.journal.proposal(at.before.proposal) : null;
  }
  return out;
}

const WORK = { from: 9 * 60, to: 20 * 60 };
const SLOT = 60;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * The first free hour of a day, from 9:00 to 20:00, among what the calendar holds that day (an item without an end
 * takes an hour; one without a start, the whole day, takes none); at a half hour when that is the first gap.
 */
export function freeSlot(
  items: readonly { start: string | null; end: string | null }[],
): { start: string; end: string } | null {
  const busy = items
    .filter((i) => i.start && TIME.test(i.start))
    .map((i) => {
      const s = minutesOf(i.start as string);
      const e = i.end && TIME.test(i.end) ? minutesOf(i.end) : s + SLOT;
      return [s, Math.max(e, s + 1)] as const;
    });
  for (let s = WORK.from; s + SLOT <= WORK.to; s += 30) {
    const e = s + SLOT;
    if (!busy.some(([bs, be]) => bs < e && be > s)) return { start: hhmm(s), end: hhmm(e) };
  }
  return null;
}

/** The keys of a collection's fields that play `time` and `endTime` (its mother's roles count). */
function timeKeysOf(
  schema: Schema,
  def: TypeDef,
): { startKey: string | null; endKey: string | null } {
  const roles = rolesOf(schema, def.id);
  const key = (id: string | undefined) =>
    id ? (def.fields.find((f) => f.id === id)?.key ?? null) : null;
  return { startKey: key(roles.time), endKey: key(roles.endTime) };
}

interface TimeDetail {
  proposal: string;
  start: string;
  end: string;
  startKey: string;
  endKey: string | null;
}
/** The decision of a suggested time on a proposal, or null. */
const timeDecisionOf = (store: UserStore, p: ProposalRow) =>
  store.journal
    .decisionsOf(p.run)
    .find((d) => d.area === TIME_AREA && (d.detail as TimeDetail | null)?.proposal === p.id) ??
  null;

/**
 * The decision for a task's time, recorded once per proposal: `p` from how often the owner took the times suggested
 * before (cautious, calibrated by level); below 0.9 the card asks, from it the time is set alone (A-13: class A,
 * inside a proposal he still decides).
 */
function timeDecision(
  store: UserStore,
  p: ProposalRow,
  slot: { start: string; end: string },
  keys: { startKey: string; endKey: string | null },
  now: number,
): "ask" | "do" {
  const had = timeDecisionOf(store, p);
  if (had) return had.outcome === "do" ? "do" : "ask";
  const rows = store.journal.decisions(TIME_AREA, 200);
  const judged = rows.filter((d) => d.result);
  const conf = calibrate(
    historyConfidence(judged.filter((d) => d.result === "right").length, judged.length),
    levelsOf(rows),
  );
  const outcome = resolve(conf, "A", true, TIME_THRESHOLDS) === "do" ? "do" : "ask";
  const detail: TimeDetail = { proposal: p.id, ...slot, ...keys };
  store.journal.addDecision({
    id: randomUUID(),
    run: p.run,
    area: TIME_AREA,
    cost: "A",
    p: conf,
    outcome,
    detail,
    at: now,
  });
  return outcome;
}

/**
 * At acceptance: the time set alone when the decision said so and the owner gave none (his own value, or null, wins);
 * the proposal's values as they will be made.
 */
export function timeOnAccept<E extends { values?: Record<string, Json | null> }>(
  store: UserStore,
  p: ProposalRow,
  edits: E,
): E {
  const d = timeDecisionOf(store, p);
  const det = d?.detail as TimeDetail | null;
  if (!d || d.outcome !== "do" || !det || edits.values?.[det.startKey] !== undefined) return edits;
  return {
    ...edits,
    values: {
      ...(edits.values ?? {}),
      [det.startKey]: det.start,
      ...(det.endKey ? { [det.endKey]: det.end } : {}),
    },
  };
}

/** The values by field key a time suggested on a proposal would set: taking it corrects nothing of it. */
export function timeSuggested(store: UserStore, p: ProposalRow): Record<string, string> {
  const det = timeDecisionOf(store, p)?.detail as TimeDetail | null | undefined;
  if (!det) return {};
  return { [det.startKey]: det.start, ...(det.endKey ? { [det.endKey]: det.end } : {}) };
}

/** What the owner made of the suggested time, once he accepted the proposal: kept or taken is right; else wrong. */
export function judgeTime(
  store: UserStore,
  p: ProposalRow,
  values: Record<string, unknown>,
  now: number,
): void {
  const d = timeDecisionOf(store, p);
  const det = d?.detail as TimeDetail | null;
  if (!d || d.result || !det) return;
  store.journal.setDecisionResult(
    d.id,
    values[det.startKey] === det.start ? "right" : "wrong",
    now,
  );
}

type Row = { arg: string; value?: unknown; detail?: unknown; role?: string };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EXCERPT = 1200;

export const rowsOf = (p: ProposalRow): Row[] =>
  ((p.view as { rows?: Row[] } | null)?.rows ?? []) as Row[];
const textOf = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
/** Text compared for a quote: lower case, one space, no quote marks or ellipses around. */
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[«»"“”'‘’]/g, "")
    .replace(/(\.\.\.|…)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The proposal's reason as the agent stored it (`args.why`, a labelled value): its text, at most 300. */
function whyOf(p: ProposalRow): string | null {
  const w = (p.args as { why?: { t?: string; value?: unknown } } | null)?.why;
  return w?.t === "v" && typeof w.value === "string" && w.value.trim()
    ? w.value.trim().slice(0, 300)
    : null;
}

/** The website a mail's proposal keeps (`args.site`, an id), as its address now; null without one. */
function siteOf(p: ProposalRow, ctx: InboxContext): string | null {
  const id = (p.args as { site?: unknown } | null)?.site;
  return typeof id === "string" && id ? (ctx.sites().get(id) ?? null) : null;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A collection's field by the property name a calendar definition uses (column id, or the field's name). */
function fieldOfProp(def: TypeDef, columns: { id: string; name: string }[], prop: string) {
  return def.fields.find((f) => (columns.find((c) => c.name === f.name)?.id ?? f.name) === prop);
}

type Item = {
  title: string;
  start: string | null;
  end: string | null;
  /** A record's id (an external calendar's event has `external` instead). */
  id?: string;
  /** A task's box (task 73): its collection keeps tasks; absent for the rest. */
  done?: boolean;
};
/** One of his own records, with the external event it is linked to (task 50): never on a card, only to join the two. */
type OwnItem = Item & { link?: string };
/** What a day holds: a record of his, or an external calendar's event (`external`, with its calendar's name). */
export type DayItem = Item & { external?: string; calendar?: string };
/** An entry at the same time as a proposal might be: half an hour away at most (task 58). */
const SAME_GAP = 30;

/** An item's span in minutes of its day: an hour when it has no end. */
const spanOf = (i: Item): [number, number] => {
  const s = minutesOf(i.start as string);
  return [s, Math.max(i.end ? minutesOf(i.end) : s + SLOT, s + 1)];
};
const overlapsHm = (a: Item, b: Item): boolean => {
  const [as, ae] = spanOf(a);
  const [bs, be] = spanOf(b);
  return as < be && bs < ae;
};
/**
 * The day's entry that is the same thing as a proposal (a like title; the same moment when both have one) and the
 * others it overlaps (task 51, phase A). Own records and external events alike; the external ones say which.
 */
export function crossCalendar(
  p: Item,
  items: readonly DayItem[],
): NonNullable<InboxCard["calendar"]> {
  const already =
    items.find((i) => likeTitle(i.title, p.title) && (!p.start || !i.start || overlapsHm(p, i))) ??
    null;
  // Not alike by title but at the same moment (half an hour away at most, the closest): it may be the same thing,
  // and the card asks (task 58; decided 2026-11-04: a mail for coffee at 16:00 next to «Quedada cafe» at 16:00 only
  // said they overlapped).
  const start = p.start ? spanOf(p)[0] : null;
  const gap = (i: Item) => (start === null || !i.start ? Infinity : Math.abs(spanOf(i)[0] - start));
  const same =
    already || start === null
      ? null
      : (items
          .filter((i) => !!i.start && overlapsHm(p, i) && gap(i) <= SAME_GAP)
          .sort((a, b) => gap(a) - gap(b))[0] ?? null);
  const overlaps = p.start
    ? items.filter((i) => i !== already && i !== same && !!i.start && overlapsHm(p, i)).slice(0, 3)
    : [];
  const entry = (i: (typeof items)[number]): CalendarEntry => ({
    id: i.id ?? null,
    title: i.title,
    start: i.start,
    end: i.end,
    calendar: i.calendar ?? null,
    external: i.external ?? null,
    done: i.done ?? null,
  });
  return {
    already: already ? entry(already) : null,
    same: same ? entry(same) : null,
    overlaps: overlaps.map(({ title, start, end }) => ({ title, start, end })),
  };
}

type Values = Record<string, PropValue>;
/** How an item is read from a record of a calendar collection: its day, its times and its title. */
interface ItemSpec {
  date: string;
  start?: string;
  end?: string;
  title: string;
  /** The field of a task's box (`taskDoneField`), when its collection keeps tasks. */
  done?: string;
  /** The field of the link to an external event. */
  link?: string;
  /** The field of the event's own zone (D-141). */
  zone?: string;
  /** The field ticked when it lasts the whole day, whatever hours it keeps. */
  allDay?: string;
  /** Where one record that is a whole series keeps its rule and the days taken out of it. */
  repeats?: {
    when: NonNullable<ReturnType<typeof ownHourFields>>;
    rule: string;
    out: string | null;
  };
}
/** A record that is a whole series: its item, and what its days are worked out from. */
interface Repeating {
  item: OwnItem;
  series: CalEvent;
}
/** An end as its own day says it: what goes past midnight ends with that day, as an external one (`itemOn`). */
const endThatDay = (start: string | null, end: string | null) =>
  start && end && end < start ? "23:59" : end;
interface ByDay {
  version: number;
  defs: unknown;
  /** Per collection read, how its records give an item (the first calendar that read it). */
  spec: Map<string, ItemSpec>;
  /** Each record's item and the day it is in, to take it out when it changes. */
  items: Map<string, { day: string; item: OwnItem }>;
  byDay: Map<string, OwnItem[]>;
  /** The records that are a whole series, apart: they are on many days, or on no last one. */
  repeating: Map<string, Repeating>;
  /** What those have on each day asked for since the last of them changed. */
  repeated: Map<string, OwnItem[]>;
}

/**
 * The calendar by day as last made, per store, kept up to date with what changes (task 43: the inbox asks every
 * minute; making it read the Agenda once for each of its areas, and later once for each change, took half a second
 * on the NAS each time). Made again only when the definitions or the schema change.
 */
const byDayMemo = new WeakMap<UserStore, ByDay>();

const sortDay = <T extends Item>(list: T[]) =>
  list.sort(
    (a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title),
  );
const itemOf = (
  store: UserStore,
  spec: ItemSpec,
  values: Record<string, unknown>,
  id: string,
): { day: string; item: OwnItem } | null => {
  const said = values[spec.date];
  if (typeof said !== "string") return null;
  const link = spec.link ? textOf(values[spec.link]) : "";
  // By the account's clock, as the calendar shows it (D-141, task 397).
  const whole = !!spec.allDay && values[spec.allDay] === true;
  const { day, start, end } = clockIn(
    {
      day: said,
      start: (!whole && spec.start && textOf(values[spec.start])) || null,
      end: (!whole && spec.end && textOf(values[spec.end])) || null,
    },
    spec.zone && values[spec.zone],
    store.zone,
  );
  return {
    day,
    item: {
      id,
      title: textOf(values[spec.title]).slice(0, 120),
      start,
      end: endThatDay(start, end),
      ...(spec.done ? { done: values[spec.done] === true } : {}),
      ...(link ? { link } : {}),
    },
  };
};

/** The record as a series, when it says a rule and a day (task 406). */
function repeatingOf(
  store: UserStore,
  spec: ItemSpec,
  values: Record<string, unknown>,
  item: OwnItem,
): Repeating | null {
  if (!spec.repeats) return null;
  const rule = parseRule(values[spec.repeats.rule]);
  let when = rule && readWhen(spec.repeats.when, values as Values, store.zone);
  if (!rule || !when) return null;
  // An end before its start is of the next day, as for a record that does not repeat (`itemOf`).
  const [from, till] = [spec.start, spec.end].map((f) => (f ? textOf(values[f]) : ""));
  if (when.kind === "timed" && when.end === when.start && from && till && till < from)
    when = { ...when, end: when.start + (minutesOf(till) - minutesOf(from) + 1440) * 60_000 };
  const out = spec.repeats.out ? values[spec.repeats.out] : null;
  const exdates = (Array.isArray(out) ? out : []).map(isoToDay).filter((d) => d !== null);
  return { item, series: { id: item.id, when, recurrence: rule, exdates } as unknown as CalEvent };
}

/** What the records that are a whole series have on a day, by the account's clock, as the calendar opens them. */
function repeatedOn(store: UserStore, m: ByDay, day: string): OwnItem[] {
  let out = m.repeated.get(day);
  const on = isoToDay(day);
  if (out || on === null) return out ?? [];
  out = [];
  for (const { item, series } of m.repeating.values())
    for (const d of occurrenceDays(series, ...daysAround(on, on))) {
      const { when } = makeOccurrence(series, d);
      if (when.kind === "allday") {
        if (when.startDay === on) out.push(item);
        continue;
      }
      const [from, to] = [toLocal(when.start, store.zone), toLocal(when.end, store.zone)];
      if (from.day !== on) continue;
      const start = hhmm(from.minute);
      out.push({ ...item, start, end: item.end && endThatDay(start, hhmm(to.minute)) });
    }
  m.repeated.set(day, out);
  return out;
}

/** A record's item put where it goes: on its day, or among those that are a whole series. */
function put(
  store: UserStore,
  m: ByDay,
  spec: ItemSpec,
  id: string,
  values: Record<string, unknown>,
): string | null {
  const it = itemOf(store, spec, values, id);
  if (!it) return null;
  const many = repeatingOf(store, spec, values, it.item);
  if (many) {
    m.repeating.set(id, many);
    m.repeated.clear();
    return null;
  }
  m.items.set(id, it);
  const list = m.byDay.get(it.day) ?? [];
  list.push(it.item);
  m.byDay.set(it.day, list);
  return it.day;
}

/** What changed since the memo was made, put in it: each changed record's item out of its day and into its new one. */
function updateByDay(
  store: UserStore,
  m: ByDay,
  changed: {
    entity: { id: string; type: string; values: Record<string, unknown>; deleted?: number };
  }[],
) {
  const touched = new Set<string>();
  for (const { entity: e } of changed) {
    const spec = m.spec.get(e.type);
    const was = m.items.get(e.id);
    if (m.repeating.delete(e.id)) m.repeated.clear();
    if (!spec && !was) continue;
    if (was) {
      const list = m.byDay.get(was.day);
      if (list) {
        const at = list.indexOf(was.item);
        if (at >= 0) list.splice(at, 1);
        if (!list.length) m.byDay.delete(was.day);
      }
      m.items.delete(e.id);
    }
    const day = spec && e.deleted === undefined ? put(store, m, spec, e.id, e.values) : null;
    if (day) touched.add(day);
  }
  for (const day of touched) sortDay(m.byDay.get(day) ?? []);
}

/**
 * Every calendar collection's entries by day, by their mapping (made once for all the cards of a request): each
 * record once, a split calendar's from its whole branch (its parts share the mapping), each collection read once.
 */
function calendarByDay(store: UserStore): ByDay {
  const defs = calendarDefs(store);
  const version = store.version();
  const was = byDayMemo.get(store);
  if (was && was.defs === defs) {
    if (was.version !== version) {
      const ch = store.changesSince(was.version);
      if (!ch.schemaChanged) {
        updateByDay(store, was, ch.entities);
        was.version = version;
      }
    }
    if (was.version === version) return was;
  }
  const m: ByDay = {
    version,
    defs,
    spec: new Map(),
    items: new Map(),
    byDay: new Map(),
    repeating: new Map(),
    repeated: new Map(),
  };
  const schema = store.schema().types;
  for (const p of defs) {
    const def = schema[p.type];
    const when = p.def.mapping.when as {
      kind?: string;
      date?: string;
      startTime?: string;
      endTime?: string;
      timezone?: string;
      allDay?: string;
    };
    if (!def || when.kind !== "split" || !when.date) continue;
    const date = fieldOfProp(def, p.def.columns, when.date);
    const start = when.startTime ? fieldOfProp(def, p.def.columns, when.startTime) : undefined;
    const end = when.endTime ? fieldOfProp(def, p.def.columns, when.endTime) : undefined;
    if (!date) continue;
    const zone = when.timezone ? fieldOfProp(def, p.def.columns, when.timezone) : undefined;
    const allDay = when.allDay ? fieldOfProp(def, p.def.columns, when.allDay) : undefined;
    const { external } = p.def.mapping;
    const link = external ? fieldOfProp(def, p.def.columns, external) : undefined;
    const spec: ItemSpec = {
      date: date.id,
      ...(start ? { start: start.id } : {}),
      ...(end ? { end: end.id } : {}),
      ...(link ? { link: link.id } : {}),
      ...(zone ? { zone: zone.id } : {}),
      ...(allDay ? { allDay: allDay.id } : {}),
      title: def.titleField,
    };
    for (const t of p.where ? branch({ types: schema }, p.type) : [p.type]) {
      if (m.spec.has(t)) continue;
      const done = taskDoneField(store, t);
      const [rule, hours] = [ruleFields(store, t), ownHourFields(store, t)];
      m.spec.set(t, {
        ...spec,
        ...(done ? { done: done.id } : {}),
        ...(rule && hours ? { repeats: { when: hours, ...rule } } : {}),
      });
      const own = m.spec.get(t) as ItemSpec;
      // Their values alone: a day needs no text (task 173, A-49).
      for (const s of store.list(t, { body: false })) {
        if (m.items.has(s.entity.id) || m.repeating.has(s.entity.id)) continue;
        put(store, m, own, s.entity.id, s.entity.values);
      }
    }
  }
  for (const list of m.byDay.values()) sortDay(list);
  byDayMemo.set(store, m);
  return m;
}

/**
 * What every card of one request shares, computed once (decided 2026-10-23: with many proposals the inbox took
 * seconds on the NAS): the calendar by day, and how many proposals like each one the owner accepted.
 */
export interface InboxContext {
  /** His own records by day, as they are kept, but for those that are a whole series (`day` has them). */
  calendar: () => Map<string, OwnItem[]>;
  /** What a day holds: his own records and, with them, the external calendars' events (task 51), once per day. */
  day: (day: string) => DayItem[];
  accepted: () => Map<string, number>;
  /** The owner's decisions on proposals like each one, oldest first (autoAccept.ts). */
  history: () => Map<string, boolean[]>;
  /** The request's clock (epoch ms) and the zone the owner's days are in: what «now» is for the card (task 73). */
  now: number;
  tz: string;
  /** What the mail connector knows of his mails (invitationEvents.ts): how many days an invitation adds. */
  known: () => MailsKnown | null;
  /** The address of each website of his, by its id (sites.ts). */
  sites: () => Map<string, string>;
}
export function inboxContext(
  store: UserStore,
  o: {
    /** A day's events from the account's external calendars (externalItems.ts). */
    external?: (day: string) => ExternalItem[];
    /** Whether one of them has that event now, whatever its day. */
    hasExternal?: (id: string) => boolean;
    known?: () => MailsKnown | null;
    now?: number;
    tz?: string;
  } = {},
): InboxContext {
  let calendar: ByDay | null = null;
  const own = () => {
    calendar ??= calendarByDay(store);
    return calendar;
  };
  let linked: Map<string, OwnItem> | null = null;
  let accepted: Map<string, number> | null = null;
  let history: Map<string, boolean[]> | null = null;
  let sites: Map<string, string> | null = null;
  const days = new Map<string, DayItem[]>();
  /**
   * A record linked to an external event and that event are one, at the event's hour, as Boni Calendar shows them
   * (`linkExternals`): the card said both, the record at its old hour once the event had moved (task 278).
   */
  const read = (day: string): DayItem[] => {
    if (!linked) {
      linked = new Map();
      for (const { item: i } of [...own().items.values(), ...own().repeating.values()])
        if (i.link) linked.set(occurrenceKey(i.link), i);
    }
    const [once, many] = [own().byDay.get(day) ?? [], repeatedOn(store, own(), day)];
    const mine = (many.length ? sortDay([...once, ...many]) : once)
      .filter((i) => !i.link || !o.hasExternal?.(i.link))
      .map(({ link: _, ...i }) => i);
    const outside = (o.external?.(day) ?? []).map((e): DayItem => {
      const { link: _, ...record } = linked?.get(occurrenceKey(e.external)) ?? {};
      return "id" in record ? { ...record, start: e.start, end: e.end } : e;
    });
    return outside.length ? sortDay([...mine, ...outside]) : mine;
  };
  return {
    now: o.now ?? Date.now(),
    tz: o.tz ?? "Europe/Madrid",
    calendar: () => own().byDay,
    day: (day) => {
      let items = days.get(day);
      if (!items) {
        items = read(day);
        days.set(day, items);
      }
      return items;
    },
    history: () => {
      if (!history) history = decisionHistory(store);
      return history;
    },
    accepted: () => {
      if (!accepted) {
        accepted = new Map();
        for (const x of store.journal.proposals("accepted")) {
          const k = likeKey(x);
          if (k) accepted.set(k, (accepted.get(k) ?? 0) + 1);
        }
      }
      return accepted;
    },
    known: o.known ?? (() => null),
    sites: () => {
      sites ??= new Map(sitesOf(store).map((s) => [s.id, s.address]));
      return sites;
    },
  };
}

/** The origin of a run that is an assistant's proposal, through the MCP (DT-20). */
export const ASSISTANT_RUN = "assistant";
/** The origin of one that is a proposal of someone a collection is shared with (D-139); its device, their actor. */
export const GUEST_RUN = "guest";
/** The assistant that made a proposal, or the person he shares with, by its name; null when another did. */
function assistantOf(store: UserStore, p: ProposalRow): string | null {
  const run = store.journal.run(p.run);
  if (!run?.device) return null;
  if (run.origin === GUEST_RUN) return nameOfActor(store, run.device) ?? run.device;
  return run.origin === ASSISTANT_RUN ? run.device : null;
}

/**
 * The proposal's source as a key ("mail:<sender>"): what "like it" compares. A mail's proposal carries other sources
 * before its sender's (the reading's extension, the code: 2026-11-05, F7, its first source was the extension's, so
 * every mail's proposals of a collection were "like" each other and «Solo» never found the owner's decisions). The
 * «Ejemplos» of the «Lectora»'s panel are a source from outside too, and name no sender: passed over.
 */
const sourceKey = (p: ProposalRow) =>
  (p.sources.find((s) => s.startsWith("mail:") && s !== EXAMPLE) ?? p.sources[0] ?? "").replace(
    /@[0-9a-f]{12}$/,
    "",
  );
/**
 * Proposals "like" each other: the same tool, source and collection. One row of a run's proposal (AU-251) is a
 * proposal to create, under the same key as one of the engine of before: his decisions on either count together.
 */
export const likeKey = (p: ProposalRow) => {
  const src = sourceKey(p);
  const tool = runRowOf(p) !== null ? "entities.create" : p.tool;
  return src
    ? `${tool}\u0000${src}\u0000${textOf(rowsOf(p).find((r) => r.arg === "type")?.value)}`
    : "";
};

/**
 * The card checked again at `now` (task 73; docs/correo.md §6, decision 4, option (a)): where its day stands from
 * today, and whether what it proposes is already done, already in the calendar, or past. Wall-clock math through
 * `@boni/calendar`'s time (the day and hours are civil, in `tz`). An event is past once its end has passed (an hour
 * after its start when it has none), a task once its day has (its hour, when it has one).
 */
export function recheck(
  c: Pick<InboxCard, "action" | "day" | "start" | "end" | "calendar">,
  now: number,
  tz: string,
): InboxCard["now"] {
  const day = c.day ? isoToDay(c.day) : null;
  if (day === null) return { fromToday: null, state: null };
  const d = day - todayIn(tz, now);
  const fromToday = d >= -1 && d <= 1 ? d : null;
  if (c.action !== "create") return { fromToday, state: null };
  const already = c.calendar?.already ?? null;
  if (already?.done) return { fromToday, state: "done" };
  if (already) return { fromToday, state: "calendar" };
  let ends: number;
  if (c.start && TIME.test(c.start)) {
    const s = minutesOf(c.start);
    const e = c.end && TIME.test(c.end) ? minutesOf(c.end) : s + SLOT;
    // An end before its start is of the next day.
    ends = e < s ? fromLocal(day + 1, e, tz) : fromLocal(day, Math.max(e, s + 1), tz);
  } else ends = fromLocal(day + 1, 0, tz);
  return { fromToday, state: now >= ends ? "past" : null };
}

/** Whether its hour, or its day when it has none, has not come. */
function toCome(day: string | null, start: string | null, now: number, tz: string) {
  const on = day ? isoToDay(day) : null;
  if (on === null) return false;
  if (start && TIME.test(start)) return now < fromLocal(on, minutesOf(start), tz);
  return now < fromLocal(on, 0, tz);
}

/**
 * Accepting a card checks it again first (docs/conversacion.md, «Una tarjeta vieja se vuelve a comprobar»): what
 * the owner saw on it (`seen`, the state word it showed, or null for none) must be what it says now. A card that turned
 * «Ya pasó» (or any other word) since it was drawn is not accepted: the answer says so with what it says now, and the
 * card is drawn again with it for him to decide. Null when it may go on.
 */
export function recheckOnAccept(
  store: UserStore,
  p: ProposalRow,
  seen: unknown,
  ctx: InboxContext,
): { error: "changed"; state: CardState | null } | null {
  const state = stateNow(store, p, ctx);
  if (state === undefined) return null;
  const said = seen === "done" || seen === "calendar" || seen === "past" ? seen : null;
  return state === said ? null : { error: "changed", state };
}

/** The word a proposal's card has now; undefined when no card can be made of it. */
export function stateNow(
  store: UserStore,
  p: ProposalRow,
  ctx: InboxContext,
): CardState | null | undefined {
  try {
    return inboxCard(store, p, { decide: false }, ctx).now.state;
  } catch {
    return undefined;
  }
}

/** «Banco · importar: 2 nuevos»: an extension's function by its name, with what it says it would do. */
const functionTitle = (name: string, summary: string): string | undefined =>
  name ? (summary ? `${name}: ${summary}` : name) : undefined;

/**
 * When a proposal would be: the day and the times in its values, by their field's type (any collection), else by
 * their shape. The card and the Bandeja's line in a turn (`inbox.pending`) read it here, the same way.
 */
export function whenOf(
  p: ProposalRow,
  def: { fields: readonly { key: string; id: string; type: string }[] } | undefined,
  /** Its rows, when the caller read them already. */
  rows: readonly { arg: string; value?: unknown }[] = rowsOf(p),
): { day: string | null; times: string[] } {
  let day: string | null = null;
  const times: string[] = [];
  for (const r of rows) {
    if (!r.arg.startsWith("values.")) continue;
    const key = r.arg.slice("values.".length);
    const f = def?.fields.find((x) => x.key === key || x.id === key);
    const v = textOf(r.value);
    if (!day && (f?.type === "date" || !f) && isDay(v)) day = v;
    else if ((f?.type === "time" || (!f && TIME.test(v))) && TIME.test(v)) times.push(v);
  }
  return { day, times };
}

/** When a proposal would be, as the calendar will draw it. */
export interface ProposedWhen {
  day: string | null;
  start: string | null;
  end: string | null;
  /** Whether it says an hour, as an event does. */
  timed: boolean;
  /** Ticked to last the whole day: no hour counts. */
  whole: boolean;
  /** The time zone it has of its own, when it is not the account's: its columns hold the hours of there. */
  zone: string | null;
}
/**
 * When a proposal would be, by the account's clock (D-141, task 397): what says a day or an hour of one asks here. One that
 * changes a record says what it changes here, with what the record has for the rest.
 */
export function proposedWhen(store: UserStore, p: ProposalRow): ProposedWhen {
  const rows = rowsOf(p);
  const value = (arg: string) => rows.find((r) => r.arg === arg)?.value;
  const types = store.schema().types;
  const key = textOf(value("type"));
  const kept = p.tool === "entities.create" ? undefined : store.get(textOf(value("id")))?.entity;
  const def =
    Object.values(types).find((t) => t.key === key || t.id === key) ?? (kept && types[kept.type]);
  const { day, times } = whenOf(p, def, clockRows(store, def, rows));
  const said = { day, start: times[0] ?? null, end: times[1] ?? null };
  const none = { ...said, timed: times.length > 0, whole: false, zone: null };
  // A day and an hour in one field are an instant: it is told by the account's clock already.
  const fields = def && ownHourFields(store, def.id);
  if (!def || !fields) return none;
  const row = (id: string | undefined) => {
    const f = id ? def.fields.find((x) => x.id === id) : undefined;
    return f && rows.find((r) => r.arg === `values.${f.key}` || r.arg === `values.${f.id}`);
  };
  /** As the record would be, and as it is: only the fields that say when. */
  const would: Values = {};
  const was: Values = {};
  for (const id of [
    fields.date,
    fields.startTime,
    fields.endTime,
    fields.endDate,
    fields.allDay,
    fields.timezone,
  ]) {
    if (!id) continue;
    was[id] = (kept?.values[id] ?? null) as PropValue;
    const r = row(id);
    would[id] = r ? ((r.value ?? null) as PropValue) : was[id];
  }
  if (fields.allDay && would[fields.allDay] === true)
    return { ...none, start: null, end: null, whole: true };
  const ownIn = (v: Values) => {
    const own = fields.timezone ? textOf(v[fields.timezone]).trim() : "";
    return own && own !== store.zone && isZone(own) ? own : null;
  };
  const zone = ownIn(would);
  if (!zone && !ownIn(was)) return none;
  // Read as the calendar reads it, so that it says where the calendar will draw it.
  const read = (v: Values) => {
    const w = readWhen(fields, v, store.zone);
    if (!w) return null;
    if (w.kind === "allday") return { day: dayToIso(w.startDay), start: null, end: null };
    const [s, e] = [toLocal(w.start, store.zone), toLocal(w.end, store.zone)];
    const ends = fields.endTime && textOf(v[fields.endTime]);
    return { day: dayToIso(s.day), start: hhmm(s.minute), end: ends ? hhmm(e.minute) : null };
  };
  const now = read(would);
  if (!now) return { ...none, zone };
  const before = kept ? read(was) : null;
  if (!kept || !before) return { ...now, timed: now.start !== null, whole: false, zone };
  // Of a change, what it moves here: the day too, when another hour or another zone takes it to the next one.
  const ends = !!row(fields.endTime) || now.end !== before.end;
  const starts = ends || !!row(fields.startTime) || now.start !== before.start;
  return {
    day: row(fields.date) || now.day !== before.day ? now.day : null,
    start: starts ? now.start : null,
    end: ends ? now.end : null,
    timed: starts && now.start !== null,
    whole: false,
    zone,
  };
}

/** What a proposal is about: its record's title, or what an extension's function would change (task 93). */
const titleOf = (
  row: (arg: string) => { value?: unknown } | undefined,
  def: { fields: readonly { key: string; id: string }[]; titleField: string } | undefined,
): string | null =>
  textOf(
    row("values.title")?.value ??
      row(`values.${def?.fields.find((f) => f.id === def.titleField)?.key ?? ""}`)?.value ??
      // Its name and its summary, in its own words.
      functionTitle(textOf(row("cambios.nombre")?.value), textOf(row("cambios.resumen")?.value)) ??
      // «¿Lo recuerdo?» (task 157): the words it would remember.
      row("text")?.value,
  ) || null;

/** At most this many refusals go with the Registro's runs. */
const REJECTED = 50;
/**
 * What the owner refused since `from`, newest first: no run says it (nothing ran), and the Registro shows it among
 * them (task 222, problem 241).
 */
export function rejectedSince(
  store: UserStore,
  from: number,
): { id: string; at: number; title: string; collection: string }[] {
  return store.journal
    .rejectedSince(from, REJECTED)
    .map((p) => ({ id: p.id, at: p.decided ?? 0, ...proposalNamed(store, p) }));
}
/** What a proposal is about, by name: its record's title and its collection's; empty when it says neither. */
export function proposalNamed(
  store: UserStore,
  p: ProposalRow,
): { title: string; collection: string } {
  const rows = rowsOf(p);
  const row = (arg: string) => rows.find((r) => r.arg === arg);
  const key = textOf(row("type")?.value);
  const def = Object.values(store.schema().types).find((t) => t.key === key || t.id === key);
  return {
    title: takenTitle(p) ?? titleOf(row, def) ?? "",
    collection: textOf(row("type")?.detail) || def?.name || "",
  };
}

/** The record a proposal would make: its title, its day and its hour. */
export function proposalSays(store: UserStore, p: ProposalRow) {
  const { day, start } = proposedWhen(store, p);
  return { title: proposalNamed(store, p).title, day, start };
}

export function inboxCard(
  store: UserStore,
  p: ProposalRow,
  /** `decide: false`: the suggested time is not recorded as a decision (a card only looked at: the MCP, a re-check). */
  o: { mailAccount?: string | null; decide?: boolean } = {},
  ctx: InboxContext = inboxContext(store),
): InboxCard {
  const rows = rowsOf(p);
  const row = (arg: string) => rows.find((r) => r.arg === arg);
  const schema = store.schema().types;
  const typeRow = row("type");
  const typeKey = textOf(typeRow?.value);
  const def = Object.values(schema).find((t) => t.key === typeKey || t.id === typeKey);
  const collection = textOf(typeRow?.detail) || def?.name || null;
  const follow = followCard(store, p, ctx);
  const action: InboxCard["action"] =
    p.tool === "entities.create" || runRowOf(p) !== null
      ? "create"
      : p.tool === "entities.update" || p.tool === TAKE_OTHER || (follow && !follow.off)
        ? "update"
        : p.tool === "entities.delete" || p.tool === DROP_ANYWAY || follow?.off
          ? "delete"
          : "other";
  const at: ProposedWhen = follow
    ? {
        day: follow.now.day || null,
        start: follow.now.start,
        end: follow.now.end,
        timed: !!(follow.now.start || follow.now.end),
        whole: false,
        zone: null,
      }
    : proposedWhen(store, p);
  const { day } = at;
  const title = follow?.title ?? takenTitle(p) ?? titleOf(row, def);
  /** On that day alone, to compare it with the rest of it. */
  const here = { start: at.start, end: endThatDay(at.start, at.end) };
  const kind: InboxCard["kind"] = at.timed ? "event" : day ? "task" : "item";
  // An external event is an item only: its title and its hours.
  const dayItems = (d: string): Item[] =>
    ctx.day(d).map(({ external: _e, calendar: _c, ...i }) => i);
  // A task with a day and no time, in a collection that keeps times: the first free hour, as a decision. Not of one that
  // lasts the whole day, nor of one whose hours are another place's: the free hour is of here.
  let suggestedTime: SuggestedTime | null = null;
  const keys = def && action === "create" ? timeKeysOf(store.schema(), def) : null;
  if (
    kind === "task" &&
    day &&
    !at.whole &&
    !at.zone &&
    keys?.startKey &&
    p.status === "pending" &&
    o.decide !== false
  ) {
    const slot = freeSlot(dayItems(day));
    if (slot) {
      const outcome = timeDecision(
        store,
        p,
        slot,
        { startKey: keys.startKey, endKey: keys.endKey },
        Date.now(),
      );
      suggestedTime = { ...slot, startKey: keys.startKey, endKey: keys.endKey, outcome };
    }
  }
  const alone = suggestedTime?.outcome === "do" ? suggestedTime : null;

  let source: InboxCard["source"] = null;
  const mail = p.run ? mailOfRun(store, p.run) : null;
  const m = mail ? store.get(mail) : null;
  const reason = whyOf(p);
  let why: InboxCard["why"] = null;
  if (m) {
    const v = m.entity.values;
    source = {
      kind: "mail",
      account: o.mailAccount ?? null,
      from: textOf(v.f_de_nombre) || textOf(v.f_de),
      subject: textOf(v.f_asunto).slice(0, 200),
      excerpt: (m.entity.body ?? "").replace(/\s+/g, " ").trim().slice(0, EXCERPT),
      open: { type: m.entity.type, id: m.entity.id },
      messageId: textOf(v.f_id_mensaje).slice(0, 300) || null,
      read: typeof v.f_leido === "boolean" ? v.f_leido : null,
    };
    if (reason) {
      const text = plain(`${textOf(v.f_asunto)} ${m.entity.body ?? ""}`);
      why = { text: reason, verbatim: plain(reason).length > 0 && text.includes(plain(reason)) };
    }
  }

  const key = likeKey(p);
  const familiar = key ? (ctx.accepted().get(key) ?? 0) : 0;
  const complete = action !== "create" || (!!title && (kind === "item" || !!day));
  const start = at.start ?? alone?.start ?? null;
  const end = at.end ?? alone?.end ?? null;
  const calendar =
    action === "create" && day && title
      ? crossCalendar(
          { title, ...here },
          // His own first: a record of his says more than an outside event like it.
          [...ctx.day(day)].sort((a, b) => Number(!!a.external) - Number(!!b.external)),
        )
      : null;
  return {
    action,
    collection,
    collectionId: def?.id ?? null,
    kind,
    title,
    day,
    start,
    end,
    source,
    why,
    site: siteOf(p, ctx),
    by: assistantOf(store, p),
    familiar,
    complete,
    canMarkDone:
      action === "create" &&
      !!def &&
      !!taskDoneField(store, def.id) &&
      // Something to do may be done before its day; an appointment, not before it starts (D-140, D-145).
      (onlyTasks(store, def.id) || !toCome(day, here.start, ctx.now, ctx.tz)),
    wouldAccept:
      action === "create" &&
      complete &&
      source?.kind === "mail" &&
      wouldAccept(key ? (ctx.history().get(key) ?? []) : []),
    mode: complete && familiar >= 2 ? "compact" : "detailed",
    context: day
      ? [addDays(day, -1), day, addDays(day, 1)].map((d) => ({
          day: d,
          items: dayItems(d),
        }))
      : [],
    suggestedTime,
    before: beforeOf(store, p),
    invitation:
      m && def && title && action === "create"
        ? invitationCard(store, m, { title, day, start: at.start }, def.id, ctx.tz, ctx.now)
        : null,
    follow: follow && (({ title: _t, ...f }) => f)(follow),
    earlier: earlierMails(store, p, mail),
    calendar,
    // The mail's own hours decide when it passes, not a time Boni suggested.
    now: recheck({ action, day, start: at.start, end: at.end, calendar }, ctx.now, ctx.tz),
  };
}
