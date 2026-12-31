/**
 * What an app older than the server sends of a repetition it cannot read (task 306, D-107). It shows such an event with
 * no repetition and, with any change to it, writes that it has none: the server keeps the one it had. In a series kept
 * as separate records, what the app does with them goes for the repetition too, as in one that reads it: moved
 * together, it goes to their days; its last ones taken away, it ends.
 */
import {
  type CalendarMapping,
  dayToIso,
  formatRule,
  isoToDay,
  moveRule,
  type PropValue,
  parseRule,
  type Recurrence,
  type Row,
  type RowChange,
  shiftRule,
} from "@boni/calendar";

/** What an app has to read (`RULES_READ`) to understand a repetition. */
const needs = (rule: Recurrence | null): number => (rule?.on ? 3 : rule?.nth ? 2 : 1);

export interface KeptRules {
  /** The row a change is of, by the server's id: as it is now, or as it went to the trash. */
  was: (id: string) => Row | null;
  /** The rows of now that the device knew. */
  rows: () => Iterable<Row>;
  mapping: (collectionId: string) => CalendarMapping | undefined;
  idOf: (c: RowChange) => string;
}

const dayOf = (row: Row, m: CalendarMapping): number | null => {
  const v = row.values[m.when.kind === "split" ? m.when.date : m.when.start];
  return typeof v === "string" ? isoToDay(v.slice(0, 10)) : null;
};
/**
 * Whether what the app sent as the repetition is one it could have chosen, and not what it had: nothing (it reads none),
 * the same text (from `RULES_READ` 2 on it gives back what it cannot read), or what it reads in days told by their
 * number without the mark that has it refuse them (written by hand or by an assistant): each month, no more.
 */
const chosen = (sent: PropValue | undefined, had: PropValue | undefined): boolean => {
  const [now, was] = [sent, had].map((v) => (typeof v === "string" ? v.trim() : ""));
  if (!now || now === was) return false;
  const told = (v = "") => {
    const rule = parseRule(v);
    return rule && formatRule(rule);
  };
  const halfRead = told(was?.replace(/;?BYMONTHDAY=[^;]*/i, ""));
  return !halfRead || told(now) !== halfRead;
};

/** The changes of a device that reads the repetitions up to `reads`, with the ones it could not read kept. */
export function keepRules(
  batch: readonly RowChange[],
  reads: number,
  o: KeptRules,
): readonly RowChange[] {
  /** Its series and the repetition it cannot read, of a row as the server has it. */
  const unread = (row: Row | null) => {
    const m = row && o.mapping(row.collectionId);
    const rule = m && parseRule(row.values[m.series?.rule ?? m.recurrence ?? ""]);
    if (!m || !rule || needs(rule) <= reads) return null;
    return { rule, m, series: m.series ? String(row.values[m.series.id] ?? "") : null };
  };
  const moved = new Map<string, number[]>();
  const found = batch.map((c) => {
    const was = o.was(o.idOf(c));
    const had = unread(was);
    const m = c.op === "upsert" ? o.mapping(c.row.collectionId) : undefined;
    if (!was || !had || !m || c.op !== "upsert") return { c, had, by: 0, kept: false };
    const column = m.series?.rule ?? m.recurrence;
    // Another repetition chosen there, or a record that is no longer of that series, is his change.
    const same = !m.series || String(c.row.values[m.series.id] ?? "") === had.series;
    const hadIn = had.m.series?.rule ?? had.m.recurrence ?? "";
    const kept =
      !!column &&
      !!m.series === !!had.m.series &&
      same &&
      !chosen(c.row.values[column], was.values[hadIn]);
    const by = kept ? (dayOf(c.row, m) ?? 0) - (dayOf(was, had.m) ?? 0) : 0;
    if (by && had.series) moved.set(had.series, [...(moved.get(had.series) ?? []), by]);
    return { c, had, by, kept };
  });
  if (!found.some((x) => x.had)) return batch;
  // Taken out of its series: deleted, or put in another calendar.
  const gone = new Set(
    found
      .filter(
        (x) => x.c.op === "remove" || x.c.row.collectionId !== o.was(o.idOf(x.c))?.collectionId,
      )
      .map((x) => o.idOf(x.c)),
  );
  const cut = new Set(found.flatMap((x) => (gone.has(o.idOf(x.c)) && x.had?.series) || []));
  const left = new Map<string, Row[]>();
  const ends = new Map<string, number>();
  if (cut.size) {
    const last = new Map<string, { row: Row; day: number }>();
    for (const row of o.rows()) {
      const sid = String(row.values[o.mapping(row.collectionId)?.series?.id ?? ""] ?? "");
      const day = cut.has(sid) ? dayOf(row, o.mapping(row.collectionId) as CalendarMapping) : null;
      if (day === null) continue;
      if (day >= (last.get(sid)?.day ?? day)) last.set(sid, { row, day });
      if (gone.has(row.id)) continue;
      left.set(sid, [...(left.get(sid) ?? []), row]);
      ends.set(sid, Math.max(day, ends.get(sid) ?? day));
    }
    for (const [sid, { row }] of last) if (!gone.has(row.id)) ends.delete(sid);
  }
  const ruleOf = (rule: Recurrence, series: string, by: number, end = true): string => {
    const days = moved.get(series) ?? [];
    // Several of a series moved the same: all of it did, or «this and the following». One alone is only that one.
    const all = by !== 0 && days.length > 1 && days.every((d) => d === by);
    const next = all ? shiftRule(rule, by) : rule;
    const until = end ? ends.get(series) : undefined;
    return formatRule(
      until === undefined ? next : { ...next, until: until + (all ? by : 0), count: null },
    );
  };
  const out = found.map(({ c, had, by, kept }): RowChange => {
    if (!had || !kept || c.op !== "upsert") return c;
    const m = o.mapping(c.row.collectionId) as CalendarMapping;
    const values = { ...c.row.values };
    if (m.series && had.series)
      values[m.series.rule] = ruleOf(had.rule, had.series, by, !gone.has(o.idOf(c)));
    else if (m.recurrence) {
      // One record for all of it: the app moved the only event it saw.
      const day = dayOf(c.row, m) ?? 0;
      const to = moveRule(had.rule, day - by, day);
      values[m.recurrence] = formatRule(to.rule);
      const out = had.m.exdates && o.was(o.idOf(c))?.values[had.m.exdates];
      if (m.exdates && Array.isArray(out))
        values[m.exdates] = out.flatMap((x) => isoToDay(x) ?? []).map((d) => dayToIso(to.day(d)));
    }
    return { ...c, row: { ...c.row, values } };
  });
  // The ones left of a series that lost its end, and that the device did not touch.
  const touched = new Set(batch.map(o.idOf));
  for (const [sid, rows] of left)
    for (const row of rows) {
      const had = !touched.has(row.id) && ends.has(sid) ? unread(row) : null;
      if (!had?.m.series) continue;
      const values = { ...row.values, [had.m.series.rule]: ruleOf(had.rule, sid, 0) };
      out.push({ op: "upsert", row: { ...row, values } });
    }
  return out;
}
