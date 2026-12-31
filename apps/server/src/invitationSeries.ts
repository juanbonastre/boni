/**
 * A series in his calendar: another event like one he has and, where a calendar keeps a series in one record (its rule
 * and the days taken out) instead of one record per event, what an invitation that repeats writes there (task 306).
 */
import { codeLabel, plain, type Val } from "@boni/agent";
import {
  byMonth,
  type CivilDay,
  dayToIso,
  formatRule,
  isMonthDay,
  isoToDay,
  normalizeTitle,
  occurrenceDays,
  parseRule,
  type Recurrence,
  seriesHorizon,
  shiftRule,
  todayIn,
} from "@boni/calendar";
import { BODY, type OpMeta, type UserStore, type Writes } from "@boni/store";
import { ruleFields, seriesFields, taskDoneField } from "./calendarStore.ts";
import {
  type Repeats,
  repeatsKept,
  ruleIn,
  type Span,
  spanKept,
  spanOf,
  spansOf,
} from "./invitation.ts";
import {
  alike,
  fieldsOf,
  fit,
  held,
  merged,
  momentOf,
  moved,
  ownRule,
  spanIn,
  turnOf,
  unlike,
  type WhenFields,
  whenFields,
} from "./invitationWhen.ts";

type Mail = NonNullable<ReturnType<UserStore["get"]>>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const dayOf = (iso: string) => isoToDay(iso) ?? 0;

/** The action that changes his event as a later mail says (invitationEvents.ts). */
export const FOLLOW = "records.follow_invitation";

/** How far a day may go from another to be that one moved, when the invitation gives the one and not the other. */
export const NEAR = 6;

/**
 * By how many days he put a whole series elsewhere: none while one of its events is on a day of the series, unless all
 * are explained by a move and not by none (the second Tuesday and Thursday, both two days later: one is on the other's).
 */
export function shiftOf(days: readonly string[], series: ReadonlySet<string>): number {
  const last = [...series].reduce((a, b) => (a > b ? a : b), "");
  const all = (n: number) =>
    days.every((d) => {
      const at = moved(d, -n);
      return series.has(at) || at > last;
    });
  const some = days.some((d) => series.has(d));
  if (some && all(0)) return 0;
  const on = (n: number) => days.filter((d) => series.has(moved(d, -n))).length;
  let best = 0;
  for (const n of Array.from({ length: NEAR }, (_, i) => [i + 1, -i - 1]).flat())
    if ((!some || all(n)) && on(n) > (best ? on(best) : 0)) best = n;
  return best;
}

/**
 * Another record like `like` at another moment: linked to no outside event, which is that one's, and not done, unless
 * it is what `like` was until now (`past`).
 */
export function copyOn(
  store: UserStore,
  like: Mail,
  when: Record<string, unknown>,
  meta: OpMeta,
  past = false,
): void {
  const { type, values, body } = like.entity;
  const done = past ? null : taskDoneField(store, type)?.id;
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

// ---- a series in one record ----

type RuleFields = NonNullable<ReturnType<typeof ruleFields>>;

/** The columns of the rule of a collection that keeps a series in one record, and in no other way; else null. */
export const inOneRecord = (store: UserStore, type: string): RuleFields | null =>
  seriesFields(store, type) ? null : ruleFields(store, type);

/** The same for a record that is a whole series. */
export function wholeSeries(store: UserStore, e: Mail): RuleFields | null {
  const fields = inOneRecord(store, e.entity.type);
  return fields && text(e.entity.values[fields.rule]).trim() ? fields : null;
}

/** The days of a rule that begins on `first`, up to `to`. */
const daysOf = (rule: Recurrence, first: CivilDay, from: CivilDay, to: CivilDay, out: CivilDay[]) =>
  occurrenceDays(
    {
      id: "his",
      calendarId: "his",
      title: "",
      when: { kind: "allday", startDay: first, endDay: first },
      location: "",
      description: "",
      props: {},
      isTask: false,
      done: false,
      created: 0,
      updated: 0,
      recurrence: rule,
      exdates: out,
    },
    from,
    to,
  );

interface InOne {
  /** The first event the rule says, the rule, and the days it leaves out. */
  first: Span;
  rule: Recurrence;
  out: CivilDay[];
  /** The events it does not say: added, on another hour, or moved. */
  more: Span[];
}
/**
 * An invitation that repeats as one record keeps it: `days`, its events from the one it begins with. Null when the
 * collection cannot: no rule to keep, or days taken out and no column for them.
 */
export function inOne(
  fields: RuleFields,
  r: Repeats,
  days: readonly Span[],
  f: WhenFields,
): InOne | null {
  const rule = r.lost ? null : ruleIn(r, f.zone);
  const usual = fit(f, spanOf(r.when, f.zone));
  const all = days.map((s) => fit(f, s));
  const last = all.at(-1);
  if (!rule || !last) return null;
  const said = (first: Span) =>
    new Set(daysOf(rule, dayOf(first.day), dayOf(first.day), dayOf(last.day), []));
  // One added before it begins is none of the rule's, which goes by the day it begins on.
  const its = said(usual);
  const first = all.find((s) => s.start === usual.start && its.has(dayOf(s.day)));
  if (!first) return null;
  const of = said(first);
  const plain = new Set<CivilDay>();
  const more: Span[] = [];
  for (const s of all) {
    const day = dayOf(s.day);
    const own = of.has(day) && !plain.has(day) && s.start === usual.start && s.end === usual.end;
    if (own) plain.add(day);
    else more.push(s);
  }
  // Those past the days looked at are taken out as the file says them, by his clock.
  const by =
    dayOf(usual.day) - dayOf(spanOf(r.when, r.when.kind === "timed" ? r.when.tz : f.zone).day);
  const far = r.out.map((d) => d + by).filter((d) => d > dayOf(last.day));
  const out = [...[...of].filter((d) => !plain.has(d)), ...far];
  return out.length && !fields.out ? null : { first, rule, out, more };
}

/** The days a series leaves out from today on, also the ones before the first event it has left. */
function outOf(x: InOne, usual: Span, today: CivilDay): CivilDay[] {
  const from = dayOf(usual.day);
  return [...daysOf(x.rule, from, Math.max(from, today), dayOf(x.first.day) - 1, []), ...x.out];
}

/** The rule and the days out, as the record keeps them, `by` days from the invitation's (and `turn` by its clock). */
const ruleWrites = (fields: RuleFields, x: InOne, by: number, turn: number) => ({
  [fields.rule]: ownRule(shiftRule(x.rule, by), turn),
  ...(fields.out
    ? { [fields.out]: x.out.length ? x.out.map((d) => dayToIso(d + by - turn)) : null }
    : {}),
});
/** What an event of the series that is a record of its own has there: nothing. */
const noRule = (fields: RuleFields): Record<string, unknown> => ({
  [fields.rule]: null,
  ...(fields.out ? { [fields.out]: null } : {}),
});

/** Whether a collection keeps in one record the series `r`, from today on. */
export function keptInOne(store: UserStore, type: string, r: Repeats, now: number): boolean {
  const fields = inOneRecord(store, type);
  const today = todayIn(store.zone, now);
  const f = whenFields(store, type, {}, "");
  return !!fields && !!inOne(fields, r, spansOf(r, f.zone, today, seriesHorizon(today)), f);
}

/**
 * His event `e` becomes the series `r`, whose events are `days` and of which it is `before`, as he has it at `at`: the
 * record of the rule, and one more for each event the rule does not say. What the update of `e` writes; null when its
 * collection cannot keep it.
 */
export function growInOne(
  store: UserStore,
  e: Mail,
  r: Repeats,
  days: readonly Span[],
  at: Span,
  before: Span,
  /** It is one of before those days. */
  past: boolean,
): { writes: Record<string, unknown>; more: Record<string, unknown>[] } | null {
  const fields = inOneRecord(store, e.entity.type);
  const f = whenFields(store, e.entity.type, e.entity.values, before.day);
  const x = fields && inOne(fields, r, days, f);
  if (!fields || !x) return null;
  const by = dayOf(at.day) - dayOf(before.day);
  const his = (s: Span) => merged(at, before, s, moved(s.day, by));
  const on = (s: Span) => held(f, his(s));
  const series = { ...on(x.first), ...ruleWrites(fields, x, by, turnOf(f, his(x.first))) };
  const alone = past || x.more.some((s) => momentOf(s) === momentOf(before));
  const others = x.more.filter((s) => momentOf(s) !== momentOf(before)).map(on);
  // It is one the rule does not say: his record is the series, where a later mail finds it, and that one another.
  const own = alone ? [held(f, at)] : [];
  return { writes: series, more: [...own, ...others].map((v) => ({ ...v, ...noRule(fields) })) };
}

/** What a later mail does to a series he keeps in one record, from today on. */
export interface OneChange {
  /** Its next event as he has it, and as it would be. */
  was: Span;
  now: Span;
  /** It goes on in another way from today on, and what is past of it did not. */
  split: boolean;
  writes: Record<string, unknown>;
  more: Record<string, unknown>[];
  /** Its events that are records of their own: the ones that stay, with what changes in each, and the ones that go. */
  loose: { id: string; writes: Record<string, unknown> }[];
  take: string[];
  /** How many of the days it repeats on are no longer so, and are new. */
  days: { take: number; add: number };
}
/** How far ahead the last event of a rule that ends after a number of times is looked for. */
const TIMES_AHEAD = 40 * 366;
/** The same rule, ended on a day and not after a number of times: it is to begin on another. */
function endedOnDay(rule: Recurrence, first: CivilDay): Recurrence {
  const { count, ...pattern } = rule;
  if (count == null) return rule;
  const days = daysOf(rule, first, first, first + TIMES_AHEAD, []);
  return days.length < count ? pattern : { ...pattern, until: days.at(-1) ?? null };
}

/** The next event of a series he keeps in one record, from the day `today`; null when nothing of it is ahead. */
export function nextOfOne(store: UserStore, e: Mail, today: CivilDay) {
  const fields = wholeSeries(store, e);
  const own = fields && parseRule(e.entity.values[fields.rule]);
  const f = whenFields(store, e.entity.type, e.entity.values, "");
  const his = spanIn(f, e.entity.values);
  if (!fields || !own || !his.day) return null;
  // Its rule goes by its own clock, and everything here by the account's.
  const turn = turnOf(f, his);
  const rule = shiftRule(own, turn, turn);
  const kept = fields.out && e.entity.values[fields.out];
  const out = (Array.isArray(kept) ? kept : []).flatMap((d) => {
    const day = isoToDay(d);
    return day === null ? [] : [day + turn];
  });
  const first = dayOf(his.day);
  const ahead = daysOf(rule, first, Math.max(first, today), seriesHorizon(today), out);
  const [next] = ahead;
  if (next === undefined) return null;
  const by = next - first;
  const at = { ...his, day: dayToIso(next), endDay: his.endDay && moved(his.endDay, by) };
  const ended = endedOnDay(rule, first);
  return { fields, rule: ended, f, first, out, ahead, at, past: first < today, turn };
}

/** What a record was at each of its changes: its title, and when. */
function pastOf(store: UserStore, id: string, type: string) {
  const title = store.schema().types[type]?.titleField ?? "";
  return store.log({ target: id }).flatMap((op) => {
    const v = (op.after as { entity?: { values?: Record<string, unknown> } } | null)?.entity
      ?.values;
    if (!v) return [];
    return [
      { title: normalizeTitle(text(v[title])), at: spanIn(whenFields(store, type, v, ""), v) },
    ];
  });
}

/** One of its events that is a record of its own: `of`, as the invitation says it, and as he has it. */
interface Loose {
  e: Mail;
  of: Span;
  at: Span;
  /** By how many days the one he accepted was put elsewhere, this one with it. */
  by: number;
}
/**
 * The records of their own that an invitation left beside the series `e`, for its events of `more`, and are still ahead:
 * made by the same runs as the series and with its name (a task of the same mail has another), on the day of one of
 * those, or `by` days from it. Where the series was put later says nothing of them: they are records of their own.
 */
function looseOf(
  store: UserStore,
  e: Mail,
  fields: RuleFields,
  more: readonly Span[],
  by: number,
  today: CivilDay,
): Loose[] {
  const { type, id } = e.entity;
  const names = new Set(pastOf(store, id, type).map((x) => x.title));
  // The runs that wrote it, and his «Sí» to its changes: one that only added an event wrote nothing in it.
  const j = store.journal;
  const followed = j.proposals("accepted").flatMap((p) => {
    const of = p.tool === FOLLOW && (p.args as { values?: Record<string, Val> }).values?.id;
    return of && plain(of) === id ? j.runsAccepting(p.id, p.decided ?? 0) : [];
  });
  const wrote = store.log({ target: id }).flatMap((op) => op.run ?? []);
  const runs = new Set([...wrote, ...followed]);
  const made = new Set(
    [...runs].flatMap((run) =>
      store.log({ run }).flatMap((op) => (op.kind === "create" ? [op.target] : [])),
    ),
  );
  made.delete(id);
  // The ones he deleted count to know how far they were put, and are not given back.
  const all = [...made].flatMap((x) => {
    const n = store.get(x);
    if (!n || n.entity.type !== type || text(n.entity.values[fields.rule]).trim()) return [];
    const past = pastOf(store, x, type);
    if (!past[0] || !names.has(past[0].title)) return [];
    const at = spanIn(whenFields(store, type, n.entity.values, ""), n.entity.values);
    return [{ n, at, days: new Set([at.day, ...past.map((p) => p.at.day)]) }];
  });
  const pair = (by: number) => {
    // One that went with an earlier mail, on the day of one that a later mail made again, is not the one there is.
    const gone = (x: (typeof all)[number]) => Number(x.n.entity.deleted !== undefined);
    const free = [...all].sort((p, q) => gone(p) - gone(q));
    return more.flatMap((of) => {
      const i = free.findIndex((x) => x.days.has(moved(of.day, by)));
      return i < 0 ? [] : [{ ...(free.splice(i, 1)[0] as (typeof all)[number]), of, by }];
    });
  };
  const [there, put] = [pair(0), pair(by)];
  return (put.length > there.length ? put : there)
    .filter((x) => x.n.entity.deleted === undefined && !!x.at.day && dayOf(x.at.day) >= today)
    .map(({ n, of, at, by }) => ({ e: n, of, at, by }));
}

/** The series `e` beside what the invitation `was` said of it: how its days are told from the ones he has. */
function toldBy(store: UserStore, e: Mail, was: Mail, now: number) {
  const today = todayIn(store.zone, now);
  const his = nextOfOne(store, e, today);
  const old = repeatsKept(was.entity.values);
  if (!his || !old) return null;
  const { fields, f, at } = his;
  const to = seriesHorizon(today);
  const before = spansOf(old, f.zone, Math.min(today, dayOf(at.day)) - NEAR, to).map((s) =>
    fit(f, s),
  );
  const by = shiftOf(his.ahead.map(dayToIso), new Set(before.map((s) => s.day)));
  const far = (s: Span) => Math.abs(dayOf(s.day) - dayOf(at.day));
  const [near] = byMonth(his.rule) ? [...before].sort((a, b) => far(a) - far(b)) : before;
  const usual = fit(f, spanOf(old.when, f.zone));
  const there = before.filter((s) => s.day === moved(at.day, -by));
  const its = there.find((s) => s.start === usual.start) ?? there[0] ?? near;
  if (!its) return null;
  const said = ruleIn(old, f.zone);
  /**
   * The day he has for one of the invitation's: of the second Wednesday for the second Tuesday, the nearest. One its rule
   * does not say (added to it, or the day it ends) is only as far as he put the series.
   */
  const hisDay = (day: string): string => {
    if (day === its.day) return at.day;
    const d = dayOf(day) + by;
    const apart = !!said && byMonth(said) && !isMonthDay(said, dayOf(day));
    const [on] =
      !byMonth(his.rule) || apart
        ? [d]
        : Array.from({ length: NEAR + 1 }, (_, i) => [d + i, d - i])
            .flat()
            .filter((x) => isMonthDay(his.rule, x));
    return dayToIso(on ?? d);
  };
  const kept = inOne(fields, old, spansOf(old, f.zone, today, to), f);
  const more = kept?.more ?? [];
  const loose = looseOf(store, e, fields, more, by, today);
  return {
    today,
    his,
    old,
    to,
    its,
    by,
    hisDay,
    more,
    out: kept ? outOf(kept, usual, today) : [],
    loose,
    first: kept?.first,
  };
}

/** The records of their own of the series `e` that are ahead: called off, they go with it. */
export const looseAhead = (store: UserStore, e: Mail, was: Mail, now: number): string[] =>
  toldBy(store, e, was, now)?.loose.map((l) => l.e.entity.id) ?? [];

/**
 * What the mail `mail`, after `was`, changes in the series `e`; null when nothing of either is ahead or can be kept.
 * `apart`: something else of it changes too (its place, its name), so what is past stays in a record of its own.
 */
export function changeOfOne(
  store: UserStore,
  e: Mail,
  was: Mail,
  mail: Mail,
  now: number,
  apart = false,
): OneChange | null {
  const told = toldBy(store, e, was, now);
  if (!told) return null;
  const { today, his, old, to, its, by, hisDay } = told;
  const { fields, f, at } = his;
  const r = repeatsKept(mail.entity.values);
  const said = spanKept(mail.entity.values);
  const days = r ? spansOf(r, f.zone, today, to) : [said].filter((s) => dayOf(s.day) >= today);
  const x = r && inOne(fields, r, days, f);
  const first = r ? x?.first : days[0] && fit(f, days[0]);
  if (!first) return null;
  // On the days he chose for it, while the invitation does not change them.
  const usual = r && fit(f, spanOf(r.when, f.zone));
  const [a, b] = [ruleIn(old, f.zone), x?.rule ?? null];
  const on1 = dayOf(its.day);
  const same =
    !!r &&
    (days.some((s) => s.day === its.day) ||
      // One it takes out now is still one of its days.
      (!!b && !!usual && daysOf(b, dayOf(usual.day), on1, on1, []).length > 0));
  const pattern = (rule: Recurrence | null) => rule && formatRule({ ...rule, until: null });
  const goesOn = same && pattern(a) === pattern(b);
  const day = (iso: string) => (goesOn ? hisDay(iso) : moved(iso, same ? by : 0));
  const moveDay = (d: CivilDay) => dayOf(day(dayToIso(d)));
  const on = (s: Span) => merged(at, its, s, day(s.day));
  const next = noRule(fields);
  let more: Span[] = [];
  if (x) {
    // Where he ended it himself it goes on ending, and what he made of the rule stays while the invitation's is the same.
    const own = his.rule.until ?? null;
    const end = a?.until == null ? null : dayOf(hisDay(dayToIso(a.until)));
    // One told by the month ends some days from there when he put it on another weekday.
    const ended =
      own !== null && (end === null || Math.abs(own - end) > (byMonth(his.rule) ? 27 : 0));
    const kept = goesOn && !ended && a?.until === x.rule.until;
    const until = [
      kept ? own : x.rule.until == null ? null : moveDay(x.rule.until),
      ended ? own : null,
    ].filter((d) => d !== null);
    const rule = goesOn ? his.rule : shiftRule(x.rule, same ? by : 0);
    next[fields.rule] = formatRule({ ...rule, until: until.length ? Math.min(...until) : null });
    if (fields.out) {
      // The days he took out himself stay out, also the one whose record he deleted; the invitation's are its own.
      const was = new Set(told.out.map((d) => dayOf(hisDay(dayToIso(d)))));
      for (const s of told.more)
        if (!told.loose.some((l) => l.of === s)) was.delete(dayOf(hisDay(s.day)));
      const own = same ? his.out.filter((d) => !was.has(d)) : [];
      const out = new Set([
        ...(goesOn && usual ? outOf(x, usual, today) : x.out).map(moveDay),
        ...own,
      ]);
      next[fields.out] = out.size ? [...out].sort((p, q) => p - q).map(dayToIso) : null;
    }
    more = x.more.filter((s) => !told.more.some((h) => alike(h, s)));
  }
  // Those with a record of their own: as they were, on the day the invitation puts them now, or no longer of it. One
  // that he moved stays where he put it.
  const loose: OneChange["loose"] = [];
  const take: string[] = [];
  for (const old of told.more) {
    const n = told.loose.find((l) => l.of === old);
    const his = !!n && n.at.day !== moved(old.day, n.by);
    const far = (s: Span) => Math.abs(dayOf(s.day) - dayOf(old.day));
    const stays = !!x?.more.some((s) => alike(s, old));
    const [to] = stays ? [] : more.filter((s) => far(s) <= NEAR).sort((p, q) => far(p) - far(q));
    if (to) more = more.filter((s) => s !== to);
    if (!n) continue;
    const id = n.e.entity.id;
    if (!stays && !to && !his) take.push(id);
    else if (!to || his) loose.push({ id, writes: {} });
    else {
      const s = merged(n.at, old, to, moved(to.day, n.by));
      const v = n.e.entity.values;
      loose.push({ id, writes: unlike(f, v, held(fieldsOf(f, v), s)) });
    }
  }
  // While its days are the same, it goes on by his: from where he began it, every two weeks if he made it so.
  const outs = next[fields.out ?? ""];
  const left = Array.isArray(outs) ? outs.map(dayOf) : [];
  const rule = goesOn ? parseRule(next[fields.rule]) : null;
  // The invitation begins it sooner now, and he had not begun it elsewhere.
  const sooner = !!told.first && dayOf(hisDay(told.first.day)) === his.first;
  const from = sooner ? Math.min(his.first, dayOf(day(first.day))) : his.first;
  const ahead = rule ? daysOf(rule, from, Math.max(from, today), to, left) : ([] as CivilDay[]);
  const [start] = ahead;
  const after =
    goesOn && usual && start !== undefined ? merged(at, its, usual, dayToIso(start)) : on(first);
  const less = (p: readonly CivilDay[], q: readonly CivilDay[]) => {
    const had = new Set(q);
    return p.filter((d) => !had.has(d)).length;
  };
  const split =
    (apart && his.past) || !alike(after, at) || next[fields.rule] !== formatRule(his.rule);
  const sure = JSON.stringify;
  const turn = turnOf(f, after);
  if (turn) {
    const said = parseRule(next[fields.rule]);
    if (said) next[fields.rule] = ownRule(said, turn);
    if (fields.out && left.length) next[fields.out] = left.map((d) => dayToIso(d - turn));
  }
  const changed = Object.entries(next).filter(
    ([id, value]) =>
      (split || id !== fields.rule) && sure(e.entity.values[id] ?? null) !== sure(value ?? null),
  );
  return {
    was: at,
    now: after,
    split,
    writes: {
      ...(split ? unlike(f, e.entity.values, held(f, after)) : {}),
      ...Object.fromEntries(changed),
    },
    more: more.map((s) => ({ ...held(f, on(s)), ...noRule(fields) })),
    loose,
    take,
    days: rule
      ? { take: less(his.ahead, ahead), add: less(ahead, his.ahead) }
      : { take: 0, add: 0 },
  };
}

/**
 * That change, made: what is past of the series stays as it was, in a record of its own that ends yesterday, and his
 * record goes on with the rest, so a later mail finds it. `change` null: it is called off, and `gone` with it.
 */
export function followOne(
  store: UserStore,
  e: Mail,
  change: OneChange | null,
  meta: OpMeta,
  now: number,
  label: Writes[string]["label"],
  gone: readonly string[] = change?.take ?? [],
): void {
  const today = todayIn(store.zone, now);
  const his = nextOfOne(store, e, today);
  if (!his) return;
  const writes = (values: Record<string, unknown>): Writes =>
    Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { value, label }]));
  const ended = { [his.fields.rule]: ownRule({ ...his.rule, until: today - 1 }, his.turn) };
  for (const id of gone) store.remove(id, meta);
  if (!change) {
    if (his.past) store.update(e.entity.id, writes(ended), meta);
    else store.remove(e.entity.id, meta);
    return;
  }
  if (his.past && change.split) copyOn(store, e, ended, meta, true);
  if (Object.keys(change.writes).length) store.update(e.entity.id, writes(change.writes), meta);
  for (const l of change.loose)
    if (Object.keys(l.writes).length) store.update(l.id, writes(l.writes), meta);
  for (const x of change.more) copyOn(store, e, x, meta);
}
