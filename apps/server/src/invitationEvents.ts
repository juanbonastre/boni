/**
 * What an invitation does to his own event (task 288, D-101, D-102): the event he accepted gets what the invitation says
 * and its card could not hold (the day it ends, each day it repeats), and a later mail that moves it or calls it off
 * leaves a proposal to change or take away that very event. Nothing of his changes without his «Sí».
 */
import { randomUUID } from "node:crypto";
import {
  codeLabel,
  confirmView,
  deepLabel,
  type Json,
  leaf,
  plain,
  type ReadStore,
  rec,
  type ToolDef,
  ToolError,
  type ToolRegistry,
  type Val,
} from "@boni/agent";
import {
  dayToIso,
  formatRule,
  isoToDay,
  likeTitle,
  normalizeTitle,
  parseRule,
  type Recurrence,
  seriesHorizon,
  shiftRule,
  todayIn,
} from "@boni/calendar";
import { rolesOf, type TypeDef } from "@boni/entities";
import {
  BODY,
  type OpMeta,
  type ProposalRow,
  StoreError,
  type UserStore,
  type Writes,
} from "@boni/store";
import { ACCEPT_RUN } from "./automations/acceptRunName.ts";
import { seriesFields, taskDoneField } from "./calendarStore.ts";
import {
  callsOff,
  dayOfSeries,
  occurrenceOf,
  type Repeats,
  repeatsKept,
  ruleIn,
  type Span,
  sameInvitation,
  sameMoments,
  spanKept,
  spanOn,
  spansOf,
} from "./invitation.ts";

type Mail = NonNullable<ReturnType<UserStore["get"]>>;
type Values = Readonly<Record<string, unknown>>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const titleOf = (mail: Mail) => text(mail.entity.values.f_evento_titulo);
/** The day `iso` moved by some days. */
const moved = (iso: string, days: number) => dayToIso((isoToDay(iso) ?? 0) + days);
const daysFrom = (a: string, b: string) => (isoToDay(b) ?? 0) - (isoToDay(a) ?? 0);

/** The fields that say when a record is; its day, in a collection with no role for it, is the one that held `day`. */
function whenFields(store: UserStore, type: string, values: Values, day: string) {
  const roles = rolesOf(store.schema(), type);
  const dates = store.schema().types[type]?.fields.filter((f) => f.type === "date" && !f.archived);
  return {
    day: roles.date ?? dates?.find((f) => values[f.id] === day)?.id ?? null,
    start: roles.time ?? null,
    end: roles.endTime ?? null,
    endDay: roles.endDate ?? null,
  };
}
type WhenFields = ReturnType<typeof whenFields>;

/** When a record is, as those fields say it. */
const spanIn = (f: WhenFields, v: Values): Span => ({
  day: text(f.day && v[f.day]),
  start: text(f.start && v[f.start]) || null,
  end: text(f.end && v[f.end]) || null,
  endDay: text(f.endDay && v[f.endDay]) || null,
});

/** What those fields hold for a moment; an end on another day is left out where there is no field for that day. */
function held(f: WhenFields, s: Span): Record<string, string | null> {
  const lost = s.endDay !== null && !f.endDay;
  return {
    ...(f.day ? { [f.day]: s.day } : {}),
    ...(f.start ? { [f.start]: s.start } : {}),
    ...(f.end ? { [f.end]: lost ? null : s.end } : {}),
    ...(f.endDay ? { [f.endDay]: s.endDay } : {}),
  };
}

/** A moment as those fields can hold it. */
const fit = (f: WhenFields, s: Span): Span => ({
  day: s.day,
  start: f.start ? s.start : null,
  end: f.end && (f.endDay || !s.endDay) ? s.end : null,
  endDay: f.endDay ? s.endDay : null,
});

/** How many days after it begins it ends. */
const nights = (s: Span) => (s.endDay ? daysFrom(s.day, s.endDay) : 0);
const alike = (a: Span, b: Span | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * His event `his`, which the invitation said was `before` and now is `to`, on the day `day`: only what the invitation
 * changed changes.
 */
function merged(his: Span, before: Span, to: Span, day: string): Span {
  const pick = <T>(h: T, b: T, t: T): T => (b === t ? h : t);
  const at = (start: string | null, end: string | null, n: number): Span => ({
    day,
    start,
    end,
    endDay: n > 0 ? moved(day, n) : null,
  });
  const n = pick(nights(his), nights(before), nights(to));
  const s = at(pick(his.start, before.start, to.start), pick(his.end, before.end, to.end), n);
  // His end would come before the new start: the invitation's hours, whole.
  return n <= 0 && s.start && s.end && s.end <= s.start ? at(to.start, to.end, nights(to)) : s;
}

/** What of those fields a record does not hold yet. */
const unlike = (v: Values, next: Record<string, string | null>) =>
  Object.fromEntries(Object.entries(next).filter(([id, value]) => (v[id] ?? null) !== value));

/**
 * Whether what a proposal or a record says is the event of the invitation in `mail`: its name, on its day and at its
 * hour, as its collection keeps them. A task the same mail asks for («Preparar la reunión») has a name alike.
 */
function isEventOf(mail: Mail, x: { title: string; day: string | null; start: string | null }) {
  const said = spanKept(mail.entity.values);
  if (x.day !== null && x.day !== said.day) return false;
  if (x.day !== null && x.start === said.start) return likeTitle(x.title, titleOf(mail));
  return x.start === null && normalizeTitle(x.title) === normalizeTitle(titleOf(mail));
}

/**
 * The record a run made of the invitation in `mail`. `p`, the accepted proposal it comes from: when that one was of the
 * invitation, what its «Sí» made is, as he corrected it.
 */
function madeOf(
  store: UserStore,
  k: MailsKnown,
  mail: Mail,
  run: string,
  p?: ProposalRow | null,
): string | null {
  if (p && !isEventOf(mail, k.saysOf(p))) return null;
  const day = spanKept(mail.entity.values).day;
  const made = store.log({ run }).flatMap((op) => {
    if (op.kind !== "create" || op.undoes !== null) return [];
    const e = (op.after as { entity?: { id?: string; type?: string; values?: Values } })?.entity;
    const def = e?.type ? store.schema().types[e.type] : undefined;
    if (!def || !e?.values) return [];
    const at = spanIn(whenFields(store, def.id, e.values, day), e.values);
    const x = { title: text(e.values[def.titleField]), day: at.day || null, start: at.start };
    return [{ id: op.target, at: op.at, its: isEventOf(mail, x) }];
  });
  const its = made.find((x) => x.its);
  if (its) return its.id;
  if (!p) return null;
  // Being accepted now: the last thing its run made.
  const decided = p.decided ?? Math.max(...made.map((x) => x.at));
  const far = (x: { at: number }) => Math.abs(x.at - decided);
  const [near] = made.filter((x) => far(x) <= DECIDING).sort((a, b) => far(a) - far(b));
  return near?.id ?? null;
}
/** Between his «Sí» and what it made. */
const DECIDING = 5000;

/** What the mail's connector knows of the mails and proposals. */
export interface MailsKnown {
  /** The automation that reads the mail, and the mail a run of it or a proposal came from. */
  flow: string;
  mailOf(p: { tool: string; run: string; args: unknown }): string;
  /** The record a proposal would make: its title, its day and its hour, before he corrects them. */
  saysOf(p: ProposalRow): { title: string; day: string | null; start: string | null };
  sure(m: Mail): boolean;
  sentAt(m: Mail): number;
  now: number;
  tz: string;
}

/** What came of each mail, read once for all the mails of an invitation. */
class Came {
  private proposals: Map<string, ProposalRow[]> | null = null;
  private runs: Map<string, string[]> | null = null;
  private store: UserStore;
  private k: MailsKnown;
  constructor(store: UserStore, k: MailsKnown) {
    this.store = store;
    this.k = k;
  }
  proposalsOf(mail: Mail): readonly ProposalRow[] {
    if (!this.proposals) {
      this.proposals = new Map();
      for (const p of this.store.journal.proposals()) {
        const id = this.k.mailOf(p);
        if (id) this.proposals.set(id, [...(this.proposals.get(id) ?? []), p]);
      }
    }
    return this.proposals.get(mail.entity.id) ?? [];
  }
  runsOf(mail: Mail): readonly string[] {
    if (!this.runs) {
      this.runs = new Map();
      for (const r of this.store.journal.automationRunsSince(this.k.flow, 0)) {
        try {
          const id = (JSON.parse(r.fields) as { id?: unknown }).id;
          if (typeof id === "string") this.runs.set(id, [...(this.runs.get(id) ?? []), r.id]);
        } catch {
          // a run that kept nothing of what started it
        }
      }
    }
    return this.runs.get(mail.entity.id) ?? [];
  }
}

/**
 * His event of the invitation in `mail`: the one accepted or saved from it (`stands`), or the one its change was
 * proposed for, which has what this mail says (`stands`) only once he accepted it.
 */
function eventOf(
  store: UserStore,
  k: MailsKnown,
  came: Came,
  mail: Mail,
): { id: string; stands: boolean } | null {
  const runs: { run: string; p?: ProposalRow }[] = [];
  let asked: string | null = null;
  for (const p of came.proposalsOf(mail)) {
    if (p.tool === FOLLOW) {
      asked = argsOf(p.args)?.id ?? asked;
      if (asked && p.status === "accepted") return { id: asked, stands: true };
      continue;
    }
    if (p.status !== "accepted") continue;
    // «Es el mismo»: the event he already had is the invitation's.
    if (p.edits?.into) {
      if (isEventOf(mail, k.saysOf(p))) return { id: p.edits.into, stands: true };
    } else if (p.tool === ACCEPT_RUN) runs.push({ run: runOfAccepted(p, ""), p });
    else if (p.tool === "entities.create")
      runs.push(...store.journal.runsAccepting(p.id, p.decided ?? 0).map((run) => ({ run, p })));
  }
  if (asked) return { id: asked, stands: false };
  runs.push(...came.runsOf(mail).map((run) => ({ run })));
  for (const { run, p } of runs) {
    const made = run && madeOf(store, k, mail, run, p);
    if (made) return { id: made, stands: true };
  }
  return null;
}

const alive = (store: UserStore, id: string): Mail | null => {
  const e = store.get(id);
  return e && e.entity.deleted === undefined ? e : null;
};

/** The records of the series `sid`. */
const notesOf = (store: UserStore, type: string, field: string, sid: string): Mail[] =>
  store.list(type).filter((e) => e.entity.deleted === undefined && e.entity.values[field] === sid);

/** The record, or another of its series when that one is gone; null when he has none of it any more. */
function living(store: UserStore, id: string): Mail | null {
  const e = store.get(id);
  if (!e || e.entity.deleted === undefined) return e ?? null;
  const series = seriesFields(store, e.entity.type);
  const sid = series && text(e.entity.values[series.id.id]);
  return (series && sid && notesOf(store, e.entity.type, series.id.id, sid)[0]) || null;
}

// ---- what his event gets of its invitation once it is saved ----

/**
 * The event that `run` saved from the invitation in `mail` gets the day it ends, and becomes the series it repeats as,
 * where its collection keeps them; all of it of that same run, whose Undo takes it back whole. How many records it
 * made. `p`: the accepted proposal, when it comes from one.
 */
export function completeEvent(
  store: UserStore,
  mail: Mail,
  run: string,
  k: MailsKnown,
  p?: ProposalRow | null,
): number {
  const v = mail.entity.values;
  const said = spanKept(v);
  if (!said.endDay && !repeatsKept(v)) return 0;
  const id = madeOf(store, k, mail, run, p);
  const e = id && alive(store, id);
  const did = store.log({ run }).filter((x) => x.target === id);
  const op = did.find((x) => x.kind === "create");
  // Done already, by the acceptance of another row of the same run.
  if (!e || !op || did.length > 1) return 0;
  const meta: OpMeta = {
    actor: op.actor as OpMeta["actor"],
    run,
    by: op.by as NonNullable<OpMeta["by"]>,
    ...(op.device ? { device: op.device } : {}),
    accepted: true,
  };
  const f = whenFields(store, e.entity.type, e.entity.values, said.day);
  if (!f.day) return 0;
  let at = spanIn(f, e.entity.values);
  // Its end, which the card could not hold; on the days after the one he corrected it to.
  if (said.endDay && f.endDay && !at.endDay && !at.end && !!at.start === !!said.start)
    at = {
      ...at,
      end: f.end ? said.end : null,
      // A night whose start he put after midnight ends that same day.
      endDay:
        at.day === said.endDay && at.start && said.end && at.start < said.end
          ? null
          : moved(at.day, nights(said)),
    };
  return store.batch(() => asSeries(store, e, mail, at, fit(f, said), k, meta));
}

/**
 * The days of the series in `mail` beside the one its event is on, from the day `since` on, and whether that one is no
 * longer of it.
 */
function daysBeside(store: UserStore, e: Mail, mail: Mail, before: Span, k: MailsKnown, since = 0) {
  const repeats = repeatsKept(mail.entity.values);
  const series = seriesFields(store, e.entity.type);
  if (!repeats || repeats.lost || !series || e.entity.values[series.id.id]) return null;
  const f = whenFields(store, e.entity.type, e.entity.values, before.day);
  const from = Math.max(since, isoToDay(spanKept(mail.entity.values).day) ?? 0);
  const days = spansOf(repeats, k.tz, from, seriesHorizon(todayIn(k.tz, k.now)));
  // A day that a mail of its own moves or calls off is not one of them.
  const apart = days.length ? daysApart(store, mail, k) : new Set<string>();
  // Two may be on one day: at its hour, where the collection keeps hours.
  const more = new Map(
    days.filter((s) => !apart.has(momentOf(s))).map((s) => [momentOf(fit(f, s)), fit(f, s)]),
  );
  more.delete(momentOf(before));
  const own = days.find((s) => momentOf(fit(f, s)) === momentOf(before));
  return { repeats, series, more: [...more.values()], gone: !!own && apart.has(momentOf(own)) };
}

/**
 * His event `e`, which is the invitation's `before` as he has it (`at`), written so and with the rest of its series:
 * what he corrected in it goes for every day.
 */
function asSeries(
  store: UserStore,
  e: Mail,
  mail: Mail,
  at: Span,
  before: Span,
  k: MailsKnown,
  meta: OpMeta,
  since = 0,
): number {
  const f = whenFields(store, e.entity.type, e.entity.values, before.day);
  const l = mail.labels.f_evento_dia ?? codeLabel("invitation");
  const by = daysFrom(before.day, at.day);
  const beside = daysBeside(store, e, mail, before, k, since);
  const on = (s: Span) => merged(at, before, s, moved(s.day, by));
  const next: Record<string, unknown> = {};
  let more = beside?.more ?? [];
  if (beside && more.length) {
    const rule = ruleIn(beside.repeats, k.tz);
    next[beside.series.id.id] = `s-${randomUUID()}`;
    if (rule) next[beside.series.rule.id] = formatRule(shiftRule(rule, by));
    // The day of the card has a mail of its own: his event is the next one.
    if (beside.gone) {
      Object.assign(next, held(f, on(more[0] as Span)));
      more = more.slice(1);
    }
  }
  const writes = Object.entries({ ...unlike(e.entity.values, held(f, at)), ...next });
  if (!writes.length) return 0;
  const first = store.update(
    e.entity.id,
    Object.fromEntries(writes.map(([id, value]) => [id, { value, label: l }])),
    meta,
  );
  for (const s of more) copyOn(store, first, held(f, on(s)), meta);
  return more.length;
}

/** Which event of a series one is: its day and its hour. */
const momentOf = (s: Span) => `${s.day} ${s.start ?? ""}`;

/** The moments of the series in `mail` that have a mail of their own, by the clock of `tz`. */
function daysApart(store: UserStore, mail: Mail, k: MailsKnown): Set<string> {
  const r = repeatsKept(mail.entity.values);
  const out = new Set<string>();
  const came = new Came(store, k);
  for (const x of store.list(mail.entity.type)) {
    const day = r && occurrenceOf(x.entity.values) && dayOfSeries(x, mail, (m) => k.sure(m));
    const at = r && day ? spanOn(r, k.tz, day) : null;
    if (!at) continue;
    // One that only waited to change an event undone since has none of its own: it is asked again for this one.
    const asked = came.proposalsOf(x);
    const undone = (p: ProposalRow) =>
      p.tool === FOLLOW && p.status !== "accepted" && !alive(store, argsOf(p.args)?.id ?? "");
    if (!asked.length || !asked.every(undone)) out.add(momentOf(at));
  }
  return out;
}

/** Another record like `like` at another moment: not done, and linked to no outside event, which is that one's. */
function copyOn(
  store: UserStore,
  like: Mail,
  when: Record<string, string | null>,
  meta: OpMeta,
): void {
  const { type, values, body } = like.entity;
  const done = taskDoneField(store, type)?.id;
  const label = (id: string) => like.labels[id] ?? codeLabel("invitation");
  const writes: Writes = {};
  for (const [id, value] of Object.entries({ ...values, ...when })) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && value.startsWith("ext:")) continue;
    writes[id] = { value: id === done && value === true ? false : value, label: label(id) };
  }
  if (body) writes[BODY] = { value: body, label: label(BODY) };
  store.create(type, writes, meta);
}

// ---- a later mail that moves it or calls it off ----

export const FOLLOW = "records.follow_invitation";

interface FollowArgs {
  id: string;
  values: Record<string, unknown>;
  /** The mail that changes it, and the one that said what it was. */
  mail: string;
  was: string;
  off: boolean;
  /** Every event of the series from today on, not this one alone. */
  all: boolean;
  /** It repeats now, and did not when he accepted it: his event becomes a series. */
  grow: boolean;
}
function argsOf(args: unknown): FollowArgs | null {
  const v = (args as { values?: Record<string, Val> } | null)?.values;
  if (!v?.id || !v.mail) return null;
  return {
    id: String(plain(v.id)),
    values: v.values ? (plain(v.values) as Record<string, unknown>) : {},
    mail: String(plain(v.mail)),
    was: v.was ? String(plain(v.was)) : "",
    off: v.off ? plain(v.off) === true : false,
    all: v.all ? plain(v.all) === true : false,
    grow: v.grow ? plain(v.grow) === true : false,
  };
}

/** The event a change is for, or, of a whole series, another of it when that one is gone; null when he has none. */
const targetOf = (store: UserStore, a: FollowArgs): Mail | null =>
  a.all ? living(store, a.id) : alive(store, a.id);

/** What moving a series does to its events from today on. */
interface SeriesChange {
  move: { id: string; to: Span }[];
  take: string[];
  add: Span[];
}

/** How far a day may go from another to be that one moved, when the invitation gives the one and not the other. */
const NEAR = 6;

/** An event he has of a series. */
interface OwnDay {
  id: string;
  at: Span;
  /**
   * The one of the series it is, when a mail of its own moved it and he said «Sí»: what that mail said, and whether it
   * still holds with the series as it is now.
   */
  apart?: { of: Span; before: Span; holds: boolean };
}

/** By how many days he put a whole series elsewhere: none while one of its events is on a day of the series. */
function shiftOf(days: readonly string[], series: ReadonlySet<string>): number {
  if (days.some((d) => series.has(d))) return 0;
  const on = (n: number) => days.filter((d) => series.has(moved(d, -n))).length;
  let best = 0;
  for (const n of Array.from({ length: NEAR }, (_, i) => [i + 1, -i - 1]).flat())
    if (on(n) > (best ? on(best) : 0)) best = n;
  return best;
}

/** The events of a series by their day and their place in it: more than one may be on a day. */
function places(days: readonly Span[]) {
  const n = new Map<string, number>();
  return [...days]
    .sort((a, b) => (momentOf(a) < momentOf(b) ? -1 : 1))
    .map((s) => {
      const i = n.get(s.day) ?? 0;
      n.set(s.day, i + 1);
      return { s, i };
    });
}
const placeOf = (day: string, i: number) => `${day}#${i}`;

/**
 * Pairs the events he has of a series with the days it has now. One he moved himself, or on a day the invitation never
 * had, stays as he left it, and so does what he changed and the invitation does not; a day he took out is not made
 * again, nor any past the day `ends` on which he ended it. `known`: whether any of his is still told by its day.
 */
export function seriesChange(
  notes: readonly OwnDay[],
  was: { first: string; days: readonly Span[] },
  now: { first: string; days: readonly Span[] },
  ends: string | null = null,
): SeriesChange & { known: boolean } {
  const old = places(was.days);
  const next = new Map(places(now.days).map((x) => [placeOf(x.s.day, x.i), x.s]));
  const elsewhere = shiftOf(
    notes.flatMap((n) => (n.apart ? [] : [n.at.day])),
    new Set(was.days.map((s) => s.day)),
  );
  // Which of the series each of his is: at its very hour first, then the nearest of its day.
  const mine: { n: OwnDay; day: string; i: number; before: Span }[] = [];
  const free = new Set(notes);
  const taken = new Set<string>();
  const minutes = (x: string | null) =>
    x ? Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)) : 0;
  const apartFrom = (n: OwnDay, s: Span) => Math.abs(minutes(n.at.start) - minutes(s.start));
  const give = (n: OwnDay, x: (typeof old)[number], before: Span) => {
    free.delete(n);
    taken.add(placeOf(x.s.day, x.i));
    mine.push({ n, day: x.s.day, i: x.i, before });
  };
  for (const n of notes) {
    const x = n.apart && old.find((o) => momentOf(o.s) === momentOf(n.apart?.of as Span));
    if (!x || !n.apart) continue;
    if (n.at.day === n.apart.before.day && !n.apart.holds) give(n, x, n.apart.before);
    // As that mail left it, or where he put it since.
    else taken.add(placeOf(x.s.day, x.i));
  }
  for (const exact of [true, false])
    for (const x of old) {
      if (taken.has(placeOf(x.s.day, x.i))) continue;
      const [n] = [...free]
        .filter((o) => !o.apart && o.at.day === moved(x.s.day, elsewhere))
        .filter((o) => !exact || o.at.start === x.s.start)
        .sort((a, b) => apartFrom(a, x.s) - apartFrom(b, x.s));
      if (n) give(n, x, x.s);
    }
  // Moved as its first day was, or to another day of the week with its first one renewed, or on the same days.
  const by = daysFrom(was.first, now.first);
  const week = (((by + 3) % 7) + 7) % 7;
  const fits = (d: number) => mine.filter((m) => next.has(placeOf(moved(m.day, d), m.i))).length;
  const shift = [0, week - 3, by].reduce((a, b) => (fits(b) > fits(a) ? b : a));
  // On the days he chose for it, while the invitation does not change them.
  const his = shift === 0 ? elsewhere : 0;
  const out: SeriesChange = { move: [], take: [], add: [] };
  const go = (m: (typeof mine)[number], to: Span, day: string) => {
    const s = merged(m.n.at, m.before, to, day);
    if (!alike(s, m.n.at)) out.move.push({ id: m.n.id, to: s });
  };
  const lost: typeof mine = [];
  for (const m of mine) {
    const to = next.get(placeOf(moved(m.day, shift), m.i));
    if (to) go(m, to, moved(to.day, his));
    else lost.push(m);
  }
  const had = new Set(old.map((x) => placeOf(moved(x.s.day, shift), x.i)));
  const stay = new Set([...free].map((n) => n.at.day));
  let add = [...next].flatMap(([place, s]) => (had.has(place) ? [] : [s]));
  add = add.filter((s) => !stay.has(s.day) && (ends === null || s.day <= ends));
  // One day of it moved, told with the whole series: the event is that one, and not another.
  for (const m of lost) {
    const far = (s: Span) => Math.abs(daysFrom(m.n.at.day, s.day));
    const [to] = add.filter((s) => far(s) <= NEAR).sort((a, b) => far(a) - far(b));
    if (to) {
      go(m, to, to.day);
      add = add.filter((s) => s !== to);
    } else out.take.push(m.n.id);
  }
  out.add = add.map((s) => ({
    ...s,
    day: moved(s.day, his),
    endDay: s.endDay && moved(s.endDay, his),
  }));
  return { ...out, known: mine.length > 0 || notes.some((n) => n.apart) };
}

/** What the mail `mail` does to the series of `e` from today on, or null when it keeps none. */
function changeOfSeries(store: UserStore, e: Mail, was: Mail, mail: Mail, k: MailsKnown) {
  const type = e.entity.type;
  const series = seriesFields(store, type);
  const sid = series && text(e.entity.values[series.id.id]);
  if (!series || !sid) return null;
  const today = todayIn(k.tz, k.now);
  const [a, b] = [was, mail].map((m) => {
    const v = m.entity.values;
    // One that no longer repeats is one day.
    const r: Repeats | null = repeatsKept(v);
    const days = r
      ? spansOf(r, k.tz, today, seriesHorizon(today))
      : [spanKept(v)].filter((s) => s.day >= dayToIso(today));
    return { r, days, first: r ? (spanOn(r, k.tz, firstDay(r))?.day ?? "") : spanKept(v).day };
  }) as [Moments, Moments];
  const f = whenFields(store, type, e.entity.values, "");
  const all = notesOf(store, type, series.id.id, sid);
  const apart = a.r ? daysMoved(store, was, mail, a.r, b, k) : new Map<string, OwnDay["apart"]>();
  const notes = all
    .map((n): OwnDay => {
      const at = spanIn(f, n.entity.values);
      const x = apart.get(n.entity.id);
      const own = x && { of: fit(f, x.of), before: fit(f, x.before), holds: x.holds };
      return { id: n.entity.id, at, ...(own ? { apart: own } : {}) };
    })
    .filter((n) => n.at.day >= dayToIso(today))
    .sort((x, y) => (momentOf(x.at) < momentOf(y.at) ? -1 : 1));
  const [old, next] = [a, b].map((x) => ({
    first: x.first,
    days: x.days.map((d) => fit(f, d)),
  })) as [{ first: string; days: Span[] }, { first: string; days: Span[] }];
  // Where he ended it himself, before the invitation did, it goes on ending.
  const end = lastOf(f, all) && parseRule(lastOf(f, all)?.entity.values[series.rule.id])?.until;
  const told = a.r && ruleIn(a.r, k.tz)?.until;
  const ends = end != null && (told == null || end < told) ? dayToIso(end) : null;
  const change = seriesChange(notes, old, next, ends);
  const place = new Map(notes.map((n) => [n.id, n.at]));
  const day = (id: string) => momentOf(place.get(id) as Span);
  change.move.sort((x, y) => (day(x.id) < day(y.id) ? -1 : 1));
  return { series, f, all, notes, change, ends, rule: b.r && ruleIn(b.r, k.tz) };
}

/**
 * The events of the series in `was` that a mail of their own moved with his «Sí», by their record. That still holds
 * when `mail` leaves that day of the series at its hour, or is older; a series at another hour starts afresh.
 */
function daysMoved(
  store: UserStore,
  was: Mail,
  mail: Mail,
  r: Repeats,
  now: Moments,
  k: MailsKnown,
): Map<string, NonNullable<OwnDay["apart"]>> {
  const out = new Map<string, NonNullable<OwnDay["apart"]>>();
  const came = new Came(store, k);
  const mails = store
    .list(mail.entity.type)
    .filter((x) => !!x.entity.values.f_evento_uid && !!occurrenceOf(x.entity.values))
    .sort((a, b) => k.sentAt(a) - k.sentAt(b));
  for (const x of mails) {
    const day = dayOfSeries(x, was, (m) => k.sure(m));
    const of = day && spanOn(r, k.tz, day);
    const his = of && eventOf(store, k, came, x);
    if (!of || !his || !his.stands) continue;
    const before = spanKept(x.entity.values);
    const e = store.get(his.id);
    const f = e && whenFields(store, e.entity.type, e.entity.values, before.day);
    // Moved again since with the whole series.
    if (k.sentAt(x) < k.sentAt(was) && (!e || !f || spanIn(f, e.entity.values).day !== before.day))
      continue;
    const same = now.r && spansOf(now.r, k.tz, isoToDay(of.day) ?? 0, isoToDay(of.day) ?? 0);
    const holds = k.sentAt(x) > k.sentAt(mail) || !!same?.some((s) => momentOf(s) === momentOf(of));
    out.set(his.id, { of, before, holds });
  }
  return out;
}
/** The last of some records by their day. */
const lastOf = (f: WhenFields, notes: readonly Mail[]): Mail | undefined => {
  const day = (n: Mail) => spanIn(f, n.entity.values).day;
  return [...notes].sort((a, b) => (day(a) < day(b) ? -1 : 1)).at(-1);
};
interface Moments {
  r: Repeats | null;
  days: Span[];
  first: string;
}
const firstDay = (r: Repeats) =>
  r.when.kind === "allday" ? dayToIso(r.when.startDay) : dayToIso(todayIn(r.when.tz, r.when.start));

/**
 * A mail that moves the event of an invitation, or calls it off, proposes the change to the event he has of it, once:
 * `held`, there is one, so the invitation is not proposed as a new event; `changed`, something of the Bandeja did. What
 * the same event had waiting of an earlier mail gives way.
 */
export function followInvitation(
  store: UserStore,
  mail: Mail,
  k: MailsKnown,
): { held: boolean; changed: boolean } {
  const v = mail.entity.values;
  const nothing = { held: false, changed: false };
  const off = !!v.f_evento_cancelado;
  if (!off && !v.f_evento_uid) return nothing;
  const sure = (m: Mail) => k.sure(m);
  const others = store
    .list(mail.entity.type)
    .filter((x) => x.entity.id !== mail.entity.id && !!x.entity.values.f_evento_uid)
    .sort((a, b) => k.sentAt(b) - k.sentAt(a));
  const same = others.filter((x) =>
    off ? callsOff(mail, x, sure) : sameInvitation(x, mail, sure),
  );
  const before = same.filter((x) => k.sentAt(x) <= k.sentAt(mail));
  // The mails of the whole event, and the ones of each of its days: calling it all off calls those off too.
  const groups = new Map<string, Mail[]>();
  for (const x of before) {
    const of = occurrenceOf(x.entity.values) ?? "";
    groups.set(of, [...(groups.get(of) ?? []), x]);
  }
  const his: { was: Mail; e: Mail }[] = [];
  const came = new Came(store, k);
  for (const of of [...groups.keys()].sort()) {
    const found = hisEvent(store, k, came, groups.get(of) ?? [], !of);
    if (found && !his.some((h) => ofOne(store, h.e, found.e))) his.push(found);
  }
  // Read again, when he has its event already from this very mail.
  if (
    !his.length &&
    eventOf(store, k, came, mail)?.stands &&
    hisEvent(store, k, came, [mail], true)
  )
    return { held: true, changed: false };
  const day = occurrenceOf(v);
  // One day of a series he has whole.
  if (!his.length && day)
    for (const x of others) {
      if (!dayOfSeries(mail, x, sure)) continue;
      const first = eventOf(store, k, came, x);
      const e = first && noteOn(store, first.id, x, day, k.tz);
      if (!e) continue;
      his.push({ was: x, e });
      break;
    }
  if (!his.length) return nothing;
  // A later mail of it says how it is now, however late this one is read.
  if (before.length < same.length) return { held: true, changed: false };
  const said = his.map((h) => propose(store, mail, h.was, h.e, off, k));
  return { held: said.some((x) => x.held), changed: said.some((x) => x.changed) };
}

/** Whether two records are one, or of one series. */
function ofOne(store: UserStore, a: Mail, b: Mail): boolean {
  if (a.entity.id === b.entity.id) return true;
  const series = a.entity.type === b.entity.type ? seriesFields(store, a.entity.type) : null;
  const sid = series && text(a.entity.values[series.id.id]);
  return !!series && !!sid && sid === b.entity.values[series.id.id];
}

/**
 * The event he has of an invitation, by its mails from the last, and the mail that says it as he has it. `whole`: of
 * all of it, so another event of its series stands for one he took out; of one day, only that one.
 */
function hisEvent(
  store: UserStore,
  k: MailsKnown,
  came: Came,
  mails: readonly Mail[],
  whole: boolean,
): { was: Mail; e: Mail } | null {
  let e: Mail | null = null;
  let was: Mail | null = null;
  for (const x of mails) {
    const found = eventOf(store, k, came, x);
    const there = found && (whole ? living(store, found.id) : alive(store, found.id));
    // One proposed for an event undone since says nothing of the one he has now.
    if (!found || (!there && !found.stands)) continue;
    if (found.stands && !there && !e) return null;
    e ??= there;
    was = x;
    if (found.stands) break;
  }
  return e && was ? { was, e } : null;
}

/** The change that `mail` makes to his event `e`, which is as the mail `was` says, into the Bandeja. */
function propose(
  store: UserStore,
  mail: Mail,
  was: Mail,
  e: Mail,
  off: boolean,
  k: MailsKnown,
): { held: boolean; changed: boolean } {
  const nothing = { held: false, changed: false };
  const [v, w] = [mail.entity.values, was.entity.values];
  const day = occurrenceOf(v);
  const repeats = repeatsKept(v);
  const had = day ? null : repeatsKept(w);
  const change = had && !repeats?.lost ? changeOfSeries(store, e, was, mail, k) : null;
  const say = (target: Mail, values: Record<string, unknown>, grow = false) =>
    offer(store, mail, was, target, {
      off,
      all: !!change,
      grow,
      values,
      now: k.now,
      notes: change?.all ?? [],
    });
  const title = (store.schema().types[e.entity.type] as TypeDef).titleField;
  // As he has it already: what waited of a mail in between is no longer so.
  if (!off && day === occurrenceOf(w) && sameMoments(w, v) && titleOf(was) === titleOf(mail))
    return say(e, {});
  const old = (n: Mail) =>
    titleOf(was) !== titleOf(mail) && n.entity.values[title] === titleOf(was);
  const today = dayToIso(todayIn(k.tz, k.now));
  if (change) {
    const { notes } = change;
    const next = notes[0];
    // Nothing of it ahead: called off, it is so already; if not, it is a series to accept.
    if (!next) return { held: off, changed: false };
    const get = (id: string) => store.get(id) ?? e;
    if (off) return say(get(next.id), {});
    // He made the series his own, and it is not told by its days any more: no second one is offered.
    if (!change.change.known) return { held: true, changed: false };
    const { move, take, add } = change.change;
    const [first] = move;
    const named = notes.map((n) => get(n.id)).find(old);
    const target = first ? get(first.id) : (named ?? get(next.id));
    const at = spanIn(change.f, target.entity.values);
    const moves = move.length + take.length + add.length > 0;
    return say(target, {
      ...(moves ? held(change.f, first?.to ?? at) : {}),
      ...(named ? { [title]: titleOf(mail) } : {}),
    });
  }
  if (off) return say(e, {});
  const series = seriesFields(store, e.entity.type);
  // His series, and a rule Boni cannot follow: which of its days it changes is not known.
  if (had && series && e.entity.values[series.id.id]) return nothing;
  const f = whenFields(store, e.entity.type, e.entity.values, spanKept(w).day);
  const his = spanIn(f, e.entity.values);
  // One day of a series he has whole: what it was is that day of it.
  const whole = day && !occurrenceOf(w) ? repeatsKept(w) : null;
  const was1 = (whole && day && spanOn(whole, k.tz, day)) || spanKept(w);
  const [before, to] = [fit(f, was1), fit(f, spanKept(v))];
  const past = !!repeats && his.day < today;
  // Only the first day of a series, and past: what comes is another day of it.
  if (past && had) return nothing;
  const beside = !had && daysBeside(store, e, mail, past ? before : to, k, todayIn(k.tz, k.now));
  const grow = !!beside && beside.more.length > 0;
  const at = past ? his : merged(his, before, to, before.day === to.day ? his.day : to.day);
  return say(
    e,
    {
      ...unlike(e.entity.values, held(f, at)),
      ...(old(e) ? { [title]: titleOf(mail) } : {}),
    },
    grow,
  );
}

/** The record of the series of the record `id` that is on its day `day`, as the invitation `whole` says it. */
function noteOn(store: UserStore, id: string, whole: Mail, day: string, tz: string): Mail | null {
  const r = repeatsKept(whole.entity.values);
  const at = r && spanOn(r, tz, day);
  const first = at && store.get(id);
  if (!at || !first) return null;
  const type = first.entity.type;
  const f = whenFields(store, type, first.entity.values, at.day);
  const series = seriesFields(store, type);
  const sid = series && text(first.entity.values[series.id.id]);
  const notes = series && sid ? notesOf(store, type, series.id.id, sid) : [first];
  const dayOf = (v: Values) => spanIn(f, v).day;
  const hourOf = (n: Mail) => spanIn(f, n.entity.values).start;
  const days = new Set(notes.map((n) => dayOf(n.entity.values)));
  const span = [...days, at.day].map((d) => isoToDay(d) ?? 0);
  const all = spansOf(r, tz, Math.min(...span) - NEAR, Math.max(...span) + NEAR);
  const own = new Set(all.map((s) => s.day));
  // On that day, or on the one he put it with the whole series; at its hour, if more than one is.
  const by = shiftOf([...days], own);
  const [there] = notes
    .filter((n) => n.entity.deleted === undefined && dayOf(n.entity.values) === moved(at.day, by))
    .sort((a, b) => Number(hourOf(b) === at.start) - Number(hourOf(a) === at.start));
  if (there) return there;
  // He moved it himself to a day that is none of the series: its history says where it was.
  const was = (n: Mail) =>
    store
      .log({ target: n.entity.id })
      .some(
        (op) =>
          dayOf((op.after as { entity?: { values?: Values } })?.entity?.values ?? {}) === at.day,
      );
  return (
    notes.find(
      (n) => n.entity.deleted === undefined && !own.has(dayOf(n.entity.values)) && was(n),
    ) ?? null
  );
}

/** Leaves the change in the Bandeja, unless it waits there already, he refused it, or it changes nothing. */
function offer(
  store: UserStore,
  mail: Mail,
  was: Mail,
  e: Mail,
  o: {
    off: boolean;
    all: boolean;
    grow: boolean;
    values: Record<string, unknown>;
    now: number;
    notes: readonly Mail[];
  },
): { held: boolean; changed: boolean } {
  const j = store.journal;
  const mine = new Set([e.entity.id, ...o.notes.map((n) => n.entity.id)]);
  const all = j.proposals().flatMap((p) => {
    const a = p.tool === FOLLOW ? argsOf(p.args) : null;
    return a ? [{ p, a }] : [];
  });
  const waits = all.filter(({ p, a }) => {
    if (p.status !== "pending") return false;
    // One for an event that is gone (its acceptance undone) can no longer be taken.
    if (!targetOf(store, a)) return true;
    // One day's own change and one of all its series wait apart; all of it called off, neither is needed.
    return mine.has(a.id) && (a.all === o.all || (o.all && o.off));
  });
  const def = store.schema().types[e.entity.type] as TypeDef;
  const keyed = Object.fromEntries(
    Object.entries(o.values).map(([id, value]) => [
      def.fields.find((f) => f.id === id)?.key ?? id,
      value,
    ]),
  );
  const same = ({ a }: { a: FollowArgs }) => {
    if (a.off !== o.off || a.all !== o.all || a.grow !== o.grow || !mine.has(a.id)) return false;
    const from = store.get(a.mail);
    // Of a series, the note it is shown on is another each week: the same days and name say it is the same.
    if (o.all || o.grow)
      return (
        !!from &&
        sameMoments(from.entity.values, mail.entity.values) &&
        titleOf(from) === titleOf(mail)
      );
    return a.id === e.entity.id && JSON.stringify(a.values) === JSON.stringify(keyed);
  };
  const changes = o.off || o.grow || Object.keys(keyed).length > 0;
  if (changes && waits.some(same)) return { held: true, changed: false };
  for (const { p } of waits) j.setProposal(p.id, "stale", o.now);
  // What he refused is not asked again, unless he accepted another change of it since.
  const since = Math.max(
    0,
    ...all
      .filter((x) => x.p.status === "accepted" && mine.has(x.a.id))
      .map((x) => x.p.decided ?? 0),
  );
  const refused = all.some(
    (x) => x.p.status === "rejected" && (x.p.decided ?? 0) > since && same(x),
  );
  if (!changes || refused) return { held: true, changed: waits.length > 0 };
  const code = codeLabel("invitation");
  const said = mail.labels.f_evento_uid ?? mail.labels.f_evento_cancelado ?? code;
  const args: Record<string, Val> = {
    type: leaf(def.key, code),
    id: leaf(e.entity.id, code),
    ...(o.off
      ? { off: leaf(true, code) }
      : {
          values: rec(
            Object.fromEntries(
              Object.entries(keyed).map(([key, x]) => [key, leaf(x as Json, said)]),
            ),
            code,
          ),
        }),
    ...(o.all ? { all: leaf(true, code) } : {}),
    ...(o.grow ? { grow: leaf(true, code) } : {}),
    mail: leaf(mail.entity.id, code),
    was: leaf(was.entity.id, code),
  };
  const hand: ReadStore = {
    schema: () => store.schema(),
    get: (x) => store.get(x),
    getMany: (ids) => ids.map((x) => store.get(x)),
    list: (type, q) => store.list(type, q),
    search: (q, x) => store.search(q, x),
  };
  const run = randomUUID();
  j.startRun({
    id: run,
    turn: null,
    origin: "invitation",
    device: null,
    started: o.now,
    input: mail.entity.id,
  });
  j.addProposal({
    id: randomUUID(),
    run,
    tool: FOLLOW,
    args: { values: args, origins: [] },
    view: { ...confirmView(FOLLOW_DEF, args, hand), title: FOLLOW_DEF.title },
    sources: [...new Set(said.sources.map((s) => `${s.kind}:${s.id}`))],
    created: o.now,
  });
  j.finishRun(run, "proposed", null, o.now);
  return { held: true, changed: true };
}

/** What the server gives the action (agent.ts `service`, "invitations"): the store, who writes, and the clock. */
export interface InvitationsService {
  store: UserStore;
  meta: OpMeta;
  known: MailsKnown;
}

const FOLLOW_DEF: ToolDef<"write"> = {
  name: FOLLOW,
  icon: "CalendarCheck",
  effect: "write",
  area: "data",
  service: "invitations",
  acceptedOnly: true,
  undo: ["run"],
  hide: ["mail", "was", "off", "all", "grow"],
  title: "Seguir la invitación",
  describe:
    "Move the owner's event, or take it to the trash, as a later mail of its invitation says: only the owner's acceptance of its proposal in the inbox calls it",
  args: {
    type: { role: "type", required: true, describe: "the event's collection" },
    id: { role: "entity", required: true, describe: "the event" },
    values: { role: "content", describe: "what changes in it, by field key" },
    off: { role: "option", describe: "true when the invitation was called off" },
    all: { role: "option", describe: "true for every event of its series from today on" },
    grow: { role: "option", describe: "true when it repeats now and did not before" },
    mail: { role: "option", required: true, describe: "the mail that changes it" },
    was: { role: "option", required: true, describe: "the mail that said what it was" },
  },
  run(c, a) {
    const s = c.service as InvitationsService | null | undefined;
    if (!s || typeof s !== "object" || !s.store) throw new ToolError("not-available");
    const said = argsOf({ values: a });
    const e = said && targetOf(s.store, said);
    // The event gone since, by his hand: there is nothing to change.
    if (!said || !e) throw new ToolError("stale");
    try {
      s.store.batch(() => {
        if (said.all) followSeries(s, said, e);
        else if (said.off) s.store.remove(said.id, s.meta);
        else {
          const writes = writesOf(s.store, e, a.values);
          const now = Object.keys(writes).length ? s.store.update(said.id, writes, s.meta) : e;
          if (said.grow) growEvent(s, said, now);
        }
      });
      return leaf(true, codeLabel("invitation"));
    } catch (err) {
      if (err instanceof StoreError) throw new ToolError("stale");
      throw err;
    }
  },
};

/** The values of the proposal by their fields, each with its own label. */
function writesOf(store: UserStore, e: Mail, values: Val | undefined): Writes {
  const def = store.schema().types[e.entity.type];
  const out: Writes = {};
  if (values?.t !== "rec") return out;
  for (const [key, v] of Object.entries(values.fields)) {
    const f = def?.fields.find((x) => x.key === key && !x.archived);
    if (!f) throw new ToolError("stale");
    out[f.id] = { value: plain(v), label: deepLabel(v) };
  }
  return out;
}

/** His event, already as the mail says it, becomes the series it repeats as now. */
function growEvent(s: InvitationsService, said: FollowArgs, e: Mail): void {
  const mail = s.store.get(said.mail);
  const at = mail && growsFrom(s.store, e, mail, s.store.get(said.was), s.known);
  if (!mail || !at) throw new ToolError("stale");
  const today = todayIn(s.known.tz, s.known.now);
  asSeries(s.store, e, mail, at.his, at.before, s.known, s.meta, today);
}

/** Where a series grows from: his event, and the day of the invitation it is; one past is of the mail before. */
function growsFrom(store: UserStore, e: Mail, mail: Mail, was: Mail | null, k: MailsKnown) {
  const said = spanKept(mail.entity.values);
  const f = whenFields(store, e.entity.type, e.entity.values, said.day);
  const his = spanIn(f, e.entity.values);
  const past = his.day < dayToIso(todayIn(k.tz, k.now));
  const before = past ? was && spanKept(was.entity.values) : said;
  return before && { his, before: fit(f, before) };
}

/** The change to every event of the series from today on, worked out now: he may have changed some since. */
function followSeries(s: InvitationsService, said: FollowArgs, e: Mail): void {
  const { store, meta } = s;
  const [was, mail] = [store.get(said.was), store.get(said.mail)];
  const c = was && mail && changeOfSeries(store, e, was, mail, s.known);
  if (!c || !was || !mail) throw new ToolError("stale");
  const l = mail.labels.f_evento_uid ?? mail.labels.f_evento_cancelado ?? codeLabel("invitation");
  const label = (values: Record<string, unknown>): Writes =>
    Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, label: l }]));
  const { series, f } = c;
  const future = new Set(c.notes.map((n) => n.id));
  const gone = new Set(said.off ? future : c.change.take);
  for (const id of gone) store.remove(id, meta);
  const left = c.all.filter((n) => !gone.has(n.entity.id));
  const sid = text(e.entity.values[series.id.id]);
  const now = () => lastOf(f, notesOf(store, e.entity.type, series.id.id, sid));
  if (!said.off) {
    const title = store.schema().types[e.entity.type]?.titleField ?? "";
    const to = new Map(c.change.move.map((m) => [m.id, held(f, m.to)]));
    for (const n of left) {
      if (!future.has(n.entity.id)) continue;
      const next: Record<string, unknown> = { ...to.get(n.entity.id) };
      if (titleOf(was) !== titleOf(mail) && n.entity.values[title] === titleOf(was))
        next[title] = titleOf(mail);
      if (Object.keys(next).length) store.update(n.entity.id, label(next), meta);
    }
    const like = now() ?? e;
    for (const day of c.change.add) copyOn(store, like, held(f, day), meta);
  }
  const last = now();
  if (!last) return;
  // With nothing of it ahead, or no rule any more, it ends at its last one: more would be made after it. So it does
  // where he ended it himself.
  const end = isoToDay(spanIn(f, last.entity.values).day) ?? 0;
  const ahead = left.some((n) => future.has(n.entity.id)) || c.change.add.length > 0;
  const goesOn = !said.off && ahead ? c.rule : null;
  const rule = goesOn ?? parseRule(last.entity.values[series.rule.id]);
  if (!rule) return;
  const { count: _c, ...pattern } = rule;
  const his = c.ends === null ? null : Math.max(end, isoToDay(c.ends) ?? end);
  const until = goesOn ? (his === null ? rule.until : Math.min(his, rule.until ?? his)) : end;
  const written = formatRule({ ...pattern, ...(until == null ? {} : { until }) });
  for (const n of notesOf(store, e.entity.type, series.id.id, sid)) {
    const mine = goesOn
      ? spanIn(f, n.entity.values).day >= dayToIso(todayIn(s.known.tz, s.known.now))
      : n === last || n.entity.id === last.entity.id;
    if (mine && n.entity.values[series.rule.id] !== written)
      store.update(n.entity.id, label({ [series.rule.id]: written }), meta);
  }
}

/** `records.follow_invitation`, added to a registry. */
export function withInvitations(r: ToolRegistry): ToolRegistry {
  r.register(FOLLOW_DEF);
  return r;
}

// ---- what the card says ----

/** What a card says of the invitation it comes from that its values do not. */
export interface InvitationCard {
  /** When it ends another day («2026-11-14 01:00»), and whether his collection keeps that day. */
  until: string | null;
  endKept: boolean;
  /** How it repeats (`rule` null: on days given one by one), and whether his collection keeps it as a series. */
  repeats: {
    rule: { freq: string; interval: number; byWeekday: number[]; until: string | null } | null;
    /** In a way Boni cannot follow: only its first day is proposed. */
    lost: boolean;
    kept: boolean;
  } | null;
}

/** What the invitation in `mail` says beyond its first day, for the proposal of its event into `type`; else null. */
export function invitationCard(
  store: UserStore,
  mail: Mail,
  said: { title: string; day: string | null; start: string | null },
  type: string,
  tz: string,
): InvitationCard | null {
  const v = mail.entity.values;
  if (!v.f_evento_uid || !isEventOf(mail, said)) return null;
  const until = text(v.f_evento_hasta) || null;
  const r = repeatsKept(v);
  if (!until && !r) return null;
  return {
    until,
    endKept: !!rolesOf(store.schema(), type).endDate,
    repeats: r && {
      rule: ruleSaid(ruleIn(r, tz)),
      lost: !!r.lost,
      kept: !r.lost && !!seriesFields(store, type),
    },
  };
}
const ruleSaid = (rule: Recurrence | null) =>
  rule && {
    freq: rule.freq,
    interval: rule.interval || 1,
    byWeekday: [...(rule.byWeekday ?? [])],
    until: rule.until != null ? dayToIso(rule.until) : null,
  };

/** What the card of a change to his event says: the event as he has it and as it would be. */
export interface FollowCard {
  title: string;
  /** Its title as he has it, when the invitation changed that too. */
  renamed: string | null;
  /** The event itself, to open it. */
  open: { type: string; id: string };
  off: boolean;
  /** For every event of the series from today on: how many are moved, taken away and added. */
  all: { move: number; take: number; add: number } | null;
  was: Span;
  now: Span;
}
export function followCard(
  store: UserStore,
  p: { tool: string; args: unknown; status: string },
  o: { tz: string; now: number; known?: () => MailsKnown | null },
): FollowCard | null {
  const a = p.tool === FOLLOW ? argsOf(p.args) : null;
  const kept = a && ((p.status === "pending" && targetOf(store, a)) || store.get(a.id));
  const def = kept && store.schema().types[kept.entity.type];
  if (!a || !kept || !def) return null;
  const f = whenFields(store, def.id, kept.entity.values, "");
  const known = (a.all || a.grow) && p.status === "pending" ? (o.known?.() ?? null) : null;
  const [from, mail] = known ? [store.get(a.was), store.get(a.mail)] : [];
  const c = known && a.all && from && mail ? changeOfSeries(store, kept, from, mail, known) : null;
  // Of a series, the first of its events that changes, worked out now as his «Sí» will: he may have moved it since, or
  // its day may be past.
  const first = c && !a.off ? c.change.move[0] : undefined;
  const shown = (c && (first ?? c.notes[0])?.id) || kept.entity.id;
  const e = store.get(shown) ?? kept;
  const was = spanIn(f, e.entity.values);
  const values: Record<string, unknown> = { ...e.entity.values };
  if (!c)
    for (const [key, value] of Object.entries(a.values)) {
      const id = def.fields.find((x) => x.key === key)?.id;
      if (id) values[id] = value;
    }
  if (c) {
    Object.assign(values, held(f, first?.to ?? was));
    values[def.titleField] =
      from && mail ? retitled(e, def.titleField, from, mail) : e.entity.values[def.titleField];
  }
  const grown = known && a.grow && mail ? growsFrom(store, kept, mail, from ?? null, known) : null;
  const more =
    known && grown && mail
      ? daysBeside(store, kept, mail, grown.before, known, todayIn(o.tz, o.now))
      : null;
  const n = c
    ? {
        move: c.change.move.length,
        take: a.off ? c.notes.length : c.change.take.length,
        add: c.change.add.length,
      }
    : { move: 0, take: 0, add: more ? more.more.length - Number(more.gone) : 0 };
  const title = text(values[def.titleField]);
  const had = text(e.entity.values[def.titleField]);
  return {
    title,
    renamed: had === title ? null : had,
    open: { type: def.id, id: e.entity.id },
    off: a.off,
    all: a.all || a.grow ? n : null,
    was,
    now: a.off ? was : spanIn(f, values),
  };
}
/** Its title with the invitation's change, unless he gave it his own. */
const retitled = (e: Mail, field: string, was: Mail, mail: Mail): unknown =>
  e.entity.values[field] === titleOf(was) && titleOf(mail) ? titleOf(mail) : e.entity.values[field];

/**
 * Whether his event of the invitation in `mail` was taken away before `at`, by his hand or his «Sí» to its
 * cancellation: the same event, sent after that, is a new one.
 */
export function eventGone(store: UserStore, mail: Mail, k: MailsKnown, at: number): boolean {
  const found = eventOf(store, k, new Came(store, k), mail);
  if (!found?.stands || living(store, found.id)) return false;
  const gone = store.get(found.id)?.entity.deleted;
  return gone !== undefined && gone <= at;
}

/** Whether a proposal can still be taken: not the change to an event that is gone, its acceptance undone since. */
export function stillThere(store: UserStore, p: { tool: string; args: unknown }): boolean {
  const a = p.tool === FOLLOW ? argsOf(p.args) : null;
  return !a || targetOf(store, a) !== null;
}

/**
 * The mails sent after the invitation `mail` that say how its event is now: the last one of it, and of a series, the
 * last one of each of its days that has one.
 */
export function laterMails(store: UserStore, mail: Mail, k: MailsKnown): Mail[] {
  const sure = (m: Mail) => k.sure(m);
  const day = occurrenceOf(mail.entity.values);
  const last = new Map<string, Mail>();
  for (const x of store.list(mail.entity.type)) {
    if (x.entity.id === mail.entity.id || k.sentAt(x) <= k.sentAt(mail)) continue;
    const v = x.entity.values;
    const own = day ? null : dayOfSeries(x, mail, sure);
    const its = v.f_evento_cancelado
      ? callsOff(x, mail, sure)
      : !!v.f_evento_uid && occurrenceOf(v) === day && sameInvitation(mail, x, sure);
    const had = last.get(own ?? "");
    if ((own || its) && (!had || k.sentAt(x) > k.sentAt(had))) last.set(own ?? "", x);
  }
  return [...last.values()];
}

/** The run whose records may be the event of a proposal, once it is accepted: its own, or its automation's. */
export function runOfAccepted(p: { tool: string; args: unknown }, accepted: string): string {
  const run = (p.args as { values?: { run?: Val } }).values?.run;
  return p.tool === ACCEPT_RUN && run ? String(plain(run)) : accepted;
}
