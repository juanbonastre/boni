import { type ChartLang, type ChartWords, chartWords } from "./chartWords.ts";
import {
  addDays,
  type Day,
  dayOf,
  diffDays,
  isoWeek,
  isoWeekday,
  lastDay,
  make,
  month,
  monthsBetween,
  shiftMonths,
  year,
} from "./dates.ts";
import { pyRound, pySum } from "./pyround.ts";

/**
 * The chart engine (docs/nucleo.md, 8), ported function by function from the first Boni's
 * `server/boni/stats/engine.py` (the archived repo boni-pruebas) so that a chart gives exactly the same numbers; the
 * golden test runs the original Python on invented data and compares. What was specific to money
 * movements (which fields there are, how a value is labelled, what "spending" means) is a `Profile`,
 * so the same engine draws charts of any entity type.
 * A chart is a definition, never data: computed here, drawn by the client.
 */

export type Granularity = "day" | "week" | "month" | "quarter" | "year" | "weekday";
export type ChartKind =
  | "bar"
  | "stacked_bar"
  | "hbar"
  | "line"
  | "area"
  | "donut"
  | "number"
  | "table";

export interface Dimension {
  field: string;
  granularity?: Granularity | null;
}

export interface FilterRule {
  field: string;
  op:
    | "in"
    | "not_in"
    | "prefix"
    | "not_prefix"
    | "contains"
    | "not_contains"
    | "gte"
    | "lte"
    | "empty"
    | "not_empty";
  values?: (string | number)[];
}

export interface Period {
  kind:
    | "this_month"
    | "last_month"
    | "last_months"
    | "this_year"
    | "last_year"
    | "last_days"
    | "range"
    | "all";
  months?: number | null;
  days?: number | null;
  start?: string | null;
  end?: string | null;
}

export interface ChartSpec {
  id?: string;
  title: string;
  kind: ChartKind;
  measure?: string;
  x?: Dimension | null;
  split?: Dimension | null;
  period: Period;
  filters?: FilterRule[];
  compare?: "none" | "previous_period" | "previous_year";
  top?: number | null;
  sort?: "auto" | "value_desc" | "value_asc" | "label";
  drilldown?: boolean;
}

export interface ChartPoint {
  key: string;
  label: string;
  value: number;
  partial: boolean;
  no_data: boolean;
}
export interface ChartSeries {
  key: string;
  name: string;
  points: ChartPoint[];
  role: "main" | "split" | "compare";
}
export interface ChartData {
  chart_id: string;
  title: string;
  subtitle: string | null;
  kind: ChartKind;
  measure: string;
  unit: string;
  series: ChartSeries[];
  total: number | null;
  previous_total: number | null;
  delta_pct: number | null;
  average: number | null;
  x_label: string | null;
  drilldown: boolean;
  drill: string | null;
  stale: boolean;
  /** Records in the total that no point of a time axis can place: they have no date. Only when there are some. */
  undated?: number;
  /** Records of its period not in the total, for being in another currency than its unit. Only when there are some. */
  foreign?: number;
}

/** What the engine needs to know about one kind of record. */
export interface Profile<R> {
  /** The record's day ("YYYY-MM-DD"): periods and time axes use it. */
  day(r: R): Day;
  /**
   * Whether the record has a day of its own. A profile that says it has the period "all" count every record: those
   * later than this month and those without a day too (over time, these are only in the total: `undated`).
   */
  dated?(r: R): boolean;
  /** The record's values of a field, as text ([""] when empty). */
  values(r: R, field: string): string[];
  /** The ids of the records those values name: «is» and «is not» find one by them too, so a rename changes nothing. */
  ids?(r: R, field: string): string[];
  /** Fields compared folded (accent- and case-insensitive) when grouping. */
  folded: ReadonlySet<string>;
  /** Fields whose prefix filter matches whole path segments ("comida" matches "comida/cafe"). */
  pathLike: ReadonlySet<string>;
  /** Numeric fields: filtered by gte/lte on `number`, never grouped. */
  number(r: R, field: string): number | null;
  isNumber(field: string): boolean;
  /** The labeller of a field for a set of keys (folded keys for folded fields). */
  labeler(field: string, keys: string[], words?: ChartWords): (key: string) => string;
  /** The value of a measure over records (rounded by the engine). */
  measure(measure: string, recs: R[]): number;
  /** Whether a record takes part in a measure at all. */
  relevant(r: R, measure: string): boolean;
  /** One that would take part but is not in the measure's unit (another currency): left out, and said. */
  leftOut?(r: R, measure: string): boolean;
  unit(measure: string): string;
  /** Where the period "all" starts. */
  allStart: Day;
  /** Whether `measure` is an average (no reference line). */
  isAverage(measure: string): boolean;
}

export class SpecError extends Error {}

const MAX_SPLIT = 6;
export const REST = "_rest";
export const OTHER = "_other";
const SPLIT_KINDS = new Set<ChartKind>(["bar", "stacked_bar", "line", "area", "table"]);

/** accent-free, lower case, trimmed (Python's fold: ascii_text(str(v)).lower().strip()). */
export const fold = (v: unknown) =>
  String(v)
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .trim();
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Missing granularities become "month", as the Python model did when reading a spec. */
export function normalized(spec: ChartSpec): ChartSpec {
  const s: ChartSpec = structuredClone(spec);
  if (s.x && s.x.field === "date" && !s.x.granularity) s.x.granularity = "month";
  if (s.split && s.split.field === "date" && !s.split.granularity) s.split.granularity = "month";
  return s;
}

// ---------------------------------------------------------------- dates

const monthAligned = (start: Day, end: Day) =>
  dayOf(start) === 1 && end === lastDay(year(end), month(end));

export function periodRange(spec: ChartSpec, today: Day, allStart: Day): [Day, Day] {
  const p = spec.period;
  const first = make(year(today), month(today), 1);
  switch (p.kind) {
    case "this_month":
      return [first, lastDay(year(today), month(today))];
    case "last_month": {
      const s = shiftMonths(first, -1);
      return [s, lastDay(year(s), month(s))];
    }
    case "last_months":
      return [shiftMonths(first, -((p.months || 12) - 1)), lastDay(year(today), month(today))];
    case "this_year":
      return [make(year(today), 1, 1), make(year(today), 12, 31)];
    case "last_year":
      return [make(year(today) - 1, 1, 1), make(year(today) - 1, 12, 31)];
    case "last_days":
      return [addDays(today, -((p.days || 30) - 1)), today];
    case "range":
      return [String(p.start), String(p.end)];
    default:
      return [allStart, lastDay(year(today), month(today))];
  }
}

export function compareRange(spec: ChartSpec, start: Day, end: Day, today: Day): [Day, Day] | null {
  const c = spec.compare ?? "none";
  if (c === "none") return null;
  let ps: Day;
  let pe: Day;
  let cut: Day;
  if (c === "previous_year") {
    ps = shiftMonths(start, -12);
    // Whole months against whole months: February's last day is the year before's last day, its 29th too (task 257).
    const whole = monthAligned(start, end);
    const yearBefore = (d: Day) => {
      const b = shiftMonths(d, -12);
      return whole && d === lastDay(year(d), month(d)) ? lastDay(year(b), month(b)) : b;
    };
    pe = yearBefore(end);
    cut = yearBefore(today);
  } else if (monthAligned(start, end)) {
    const n = (year(end) - year(start)) * 12 + month(end) - month(start) + 1;
    ps = shiftMonths(start, -n);
    const m = shiftMonths(make(year(end), month(end), 1), -n);
    pe = lastDay(year(m), month(m));
    cut = shiftMonths(today, -n);
  } else {
    const days = diffDays(end, start) + 1;
    ps = addDays(start, -days);
    pe = addDays(end, -days);
    cut = addDays(today, -days);
  }
  if (start <= today && today <= end) pe = pe < cut ? pe : cut; // not over yet: the same stretch "so far"
  return [ps, pe];
}

/** A period in words, in the app's language, its days as the tables write them: «22 nov 2026 - 21 dic 2026». */
export function describeRange(
  start: Day,
  end: Day,
  { months, monthsShort }: ChartWords = chartWords("es"),
): string {
  const inMonth = (d: Day) => `${monthsShort[month(d) - 1]} ${year(d)}`;
  if (!monthAligned(start, end))
    return `${dayOf(start)} ${inMonth(start)} - ${dayOf(end)} ${inMonth(end)}`;
  if (year(start) === year(end) && month(start) === month(end))
    return `${months[month(start) - 1]} ${year(start)}`;
  if (month(start) === 1 && month(end) === 12 && year(start) === year(end))
    return String(year(start));
  return `${inMonth(start)} - ${inMonth(end)}`;
}

// ---------------------------------------------------------------- time buckets

export interface Bucket {
  key: string;
  label: string;
  start: Day;
  end: Day;
}

export function timeKey(d: Day, gran: Granularity): string {
  switch (gran) {
    case "day":
      return d;
    case "week": {
      const [y, w] = isoWeek(d);
      return `${y}-W${String(w).padStart(2, "0")}`;
    }
    case "quarter":
      return `${year(d)}-Q${Math.floor((month(d) - 1) / 3) + 1}`;
    case "year":
      return String(year(d));
    case "weekday":
      return String(isoWeekday(d));
    default:
      return `${String(year(d)).padStart(4, "0")}-${String(month(d)).padStart(2, "0")}`;
  }
}

export function timeBuckets(
  start: Day,
  end: Day,
  gran: Granularity,
  manyYears = year(start) !== year(end),
  w: ChartWords = chartWords("es"),
): Bucket[] {
  if (gran === "weekday")
    return w.weekdays.map((label, i) => ({ key: String(i + 1), label, start, end }));
  const out: Bucket[] = [];
  let d = start;
  while (d <= end) {
    let bEnd: Day;
    let label: string;
    switch (gran) {
      case "day":
        bEnd = d;
        label = `${dayOf(d)}/${month(d)}`;
        break;
      case "week": {
        const monday = addDays(d, -(isoWeekday(d) - 1));
        bEnd = addDays(monday, 6);
        label = `${dayOf(monday)} ${w.monthsShort[month(monday) - 1]}`;
        break;
      }
      case "quarter": {
        const q = Math.floor((month(d) - 1) / 3);
        bEnd = lastDay(year(d), q * 3 + 3);
        label = `${w.quarter}${q + 1} ${String(year(d) % 100).padStart(2, "0")}`;
        break;
      }
      case "year":
        bEnd = make(year(d), 12, 31);
        label = String(year(d));
        break;
      default:
        bEnd = lastDay(year(d), month(d));
        label =
          (w.monthsShort[month(d) - 1] as string) +
          (manyYears ? ` ${String(year(d) % 100).padStart(2, "0")}` : "");
    }
    if (bEnd.length > 10) bEnd = end; // the week of 9999-12-31 ends in a year that sorts before it
    out.push({ key: timeKey(d, gran), label, start: d, end: bEnd < end ? bEnd : end });
    if (bEnd >= end) break;
    d = addDays(bEnd, 1);
  }
  return out;
}

/** The days a bucket has at least; and how many buckets a period "all" of every record may have, gaps included. */
const BUCKET_DAYS: Partial<Record<Granularity, number>> = { day: 1, week: 7, month: 28 };
const MAX_BUCKETS = 10_000;

/**
 * The buckets from the first to the last of `days`, or to `end`. With a day centuries away (a mistyped year) they
 * would be hundreds of thousands: then the years without any day are left out, so every record still has its point.
 */
function bucketsAround(
  days: Day[],
  start: Day,
  end: Day,
  gran: Granularity,
  w: ChartWords,
): Bucket[] {
  if (diffDays(end, start) / (BUCKET_DAYS[gran] ?? 90) <= MAX_BUCKETS)
    return timeBuckets(start, end, gran, undefined, w);
  const years = [...new Set(days.map(year))].sort((a, b) => a - b);
  const out: Bucket[] = [];
  for (let i = 0; i < years.length; i++) {
    const from = years[i] as number;
    while (years[i + 1] === (years[i] as number) + 1) i++; // years in a row share the week between them
    out.push(...timeBuckets(make(from, 1, 1), make(years[i] as number, 12, 31), gran, true, w));
  }
  return out;
}

// ---------------------------------------------------------------- filters

function num(v: unknown): number | null {
  const s = String(v).replace(",", ".").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const prefixMatch = (value: string, prefix: string, pathLike: boolean) => {
  if (!pathLike) return value.startsWith(prefix);
  const p = prefix.replace(/(?<!\/)\/+$/, "");
  return value === p || value.startsWith(`${p}/`);
};

export function matches<R>(p: Profile<R>, r: R, rule: FilterRule): boolean {
  const values = rule.values ?? [];
  if (rule.field === "date") {
    if (p.dated?.(r) === false) return false;
    const bound = values.length ? String(values[0]) : "";
    const iso = p.day(r);
    return rule.op === "gte" ? iso >= bound : rule.op === "lte" ? iso <= bound : true;
  }
  if (p.isNumber(rule.field)) {
    const n = values.length ? num(values[0]) : null;
    if (n === null) return true;
    const v = p.number(r, rule.field) ?? 0;
    return rule.op === "gte" ? v >= n : rule.op === "lte" ? v <= n : true;
  }
  const vals = p.values(r, rule.field).map(fold);
  const wanted = values.map(fold);
  const named = () => [...vals, ...(p.ids?.(r, rule.field) ?? []).map(fold)];
  const path = p.pathLike.has(rule.field);
  switch (rule.op) {
    case "in":
      return named().some((v) => wanted.includes(v));
    case "not_in":
      return !named().some((v) => wanted.includes(v));
    case "prefix":
      return vals.some((v) => wanted.some((w) => prefixMatch(v, w, path)));
    case "not_prefix":
      return !vals.some((v) => wanted.some((w) => prefixMatch(v, w, path)));
    case "contains":
      return vals.some((v) => wanted.some((w) => w !== "" && v.includes(w)));
    case "not_contains":
      return !vals.some((v) => wanted.some((w) => w !== "" && v.includes(w)));
    case "empty":
      return vals.every((v) => v === "");
    case "not_empty":
      return vals.some((v) => v !== "");
  }
  return true;
}

// ---------------------------------------------------------------- validation

export function validate<R>(p: Profile<R>, spec: ChartSpec): void {
  const errors: string[] = [];
  const compare = spec.compare ?? "none";
  if (!spec.title.trim()) errors.push("Falta el título");
  if (spec.kind !== "number") {
    if (!spec.x) errors.push("Elige qué va en el eje (agrupar por)");
    else if (p.isNumber(spec.x.field)) errors.push("No se puede agrupar por importe");
  }
  if (spec.split) {
    if (!SPLIT_KINDS.has(spec.kind))
      errors.push("Este tipo de gráfica no admite separar en series");
    if (p.isNumber(spec.split.field)) errors.push("No se puede separar por importe");
    if (
      spec.x &&
      spec.split.field === spec.x.field &&
      (spec.split.granularity ?? null) === (spec.x.granularity ?? null)
    )
      errors.push("Las series y el eje no pueden ser el mismo campo");
    if (compare !== "none")
      errors.push("Comparar con otro periodo no se puede combinar con separar en series");
  }
  if (spec.kind === "stacked_bar" && !spec.split)
    errors.push("Las barras apiladas necesitan un campo para separar en series");
  if (spec.kind === "donut" && compare !== "none") errors.push("El anillo no admite comparar");
  if (spec.top != null && !(spec.top >= 1 && spec.top <= 50))
    errors.push("Mostrar los N primeros: entre 1 y 50");
  const per = spec.period;
  if (per.kind === "last_months" && !((per.months || 0) >= 1 && (per.months || 0) <= 60))
    errors.push("Últimos meses: entre 1 y 60");
  if (per.kind === "last_days" && !((per.days || 0) >= 1 && (per.days || 0) <= 731))
    errors.push("Últimos días: entre 1 y 731");
  if (per.kind === "range") {
    const ok = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (!ok(per.start) || !ok(per.end)) errors.push("Fechas del periodo no válidas");
    else if (String(per.start) > String(per.end))
      errors.push("La fecha de inicio es posterior a la de fin");
  }
  for (const f of spec.filters ?? []) {
    const bounded = f.field === "date" || p.isNumber(f.field);
    if (bounded && f.op !== "gte" && f.op !== "lte")
      errors.push(`Filtro de ${f.field}: solo mayor o igual / menor o igual`);
    if (!bounded && (f.op === "gte" || f.op === "lte"))
      errors.push(`Filtro de ${f.field}: operación no válida`);
    if (f.op !== "empty" && f.op !== "not_empty" && !(f.values ?? []).length)
      errors.push(`Filtro de ${f.field}: falta el valor`);
  }
  if (errors.length) throw new SpecError(errors.join("; "));
}

// ---------------------------------------------------------------- compute

function drillSpec(
  spec: ChartSpec,
  key: string,
  start: Day,
  end: Day,
  buckets: (gran: Granularity) => Bucket[],
): [ChartSpec, Day, Day] {
  const x = spec.x as Dimension;
  const s: ChartSpec = structuredClone(spec);
  s.split = null;
  s.compare = "none";
  s.top = null;
  s.filters = [...(s.filters ?? [])];
  if (x.field === "group") {
    s.filters.push({ field: "category", op: "prefix", values: [key] });
    s.x = { field: "category" };
  } else if (x.field === "date") {
    for (const b of buckets(x.granularity ?? "month"))
      if (b.key === key) {
        start = b.start;
        end = b.end;
      }
    s.x = { field: "group" };
    if (!["hbar", "donut", "table"].includes(s.kind)) s.kind = "hbar";
  } else {
    s.filters.push({ field: x.field, op: "in", values: [key] });
    s.x = { field: "group" };
  }
  if (["line", "area", "stacked_bar"].includes(s.kind)) s.kind = "hbar";
  return [s, start, end];
}

export interface ComputeOptions {
  today: Day;
  /** Months ("YYYY-MM") with any record at all: a time bucket without any is a gap, not a zero. */
  monthsWithData: ReadonlySet<string>;
  drill?: string | null;
  stale?: boolean;
  /** The language of what it says (its period, its labels): Spanish when not given. */
  lang?: ChartLang;
}

/** The profile's labels, with what it calls an empty value in the app's language. */
const labeler = <R>(p: Profile<R>, field: string, keys: string[], w: ChartWords) => {
  const of = p.labeler(field, keys, w);
  return (k: string) => (k ? of(k) : (w.empty[of(k)] ?? of(k)));
};

/** A spec ready to compute: normalized, checked, its period, and narrowed to the drilled key if any. */
function prepared<R>(p: Profile<R>, input: ChartSpec, recs: R[], o: ComputeOptions) {
  let spec = normalized(input);
  validate(p, spec);
  const today = o.today;
  const words = chartWords(o.lang);
  const drill = o.drill ?? null;
  const measure = spec.measure ?? "spending";
  const passes = (r: R, s: ChartSpec) => (s.filters ?? []).every((f) => matches(p, r, f));
  const counts = (r: R, s: ChartSpec) => p.relevant(r, measure) && passes(r, s);
  const dated = (r: R) => p.dated?.(r) !== false;
  // «Todo» goes back to the first record when it is from before the usual start (a day with its year half typed aside).
  const since =
    spec.period.kind === "all"
      ? recs.reduce((a, r) => {
          const d = p.day(r);
          return d < a && d >= "1970" ? make(year(d), month(d), 1) : a;
        }, p.allStart)
      : p.allStart;
  let [start, end] = periodRange(spec, today, since);
  // Every record, whenever it is: the period goes from the first one's month to the last one's, or to this one.
  let whole = spec.period.kind === "all" && !!p.dated;
  let days: Day[] = [];
  if (whole) {
    days = recs.filter((r) => dated(r) && counts(r, spec)).map((r) => p.day(r));
    start = make(year(today), month(today), 1);
    for (const d of days) {
      if (d < start) start = make(year(d), month(d), 1);
      if (d > end) end = lastDay(year(d), month(d));
    }
  }
  const [first, last] = [start, end];
  const buckets = (gran: Granularity) =>
    whole
      ? bucketsAround(days, first, last, gran, words)
      : timeBuckets(start, end, gran, undefined, words);
  let subPrefix = "";
  if (drill !== null && spec.x && drill !== REST && drill !== OTHER) {
    if (spec.x.field === "date" && spec.x.granularity === "weekday") {
      const weekday = Number(drill);
      recs = recs.filter((r) => dated(r) && isoWeekday(p.day(r)) === weekday);
      const w = words.weekdays[weekday - 1] as string;
      subPrefix = `${w[0]?.toUpperCase()}${w.slice(1)} - `;
      spec = {
        ...structuredClone(spec),
        x: { field: "group" },
        kind: "hbar",
        split: null,
        compare: "none",
        top: null,
      };
    } else {
      const label = spec.x.field !== "date" ? labeler(p, spec.x.field, [drill], words)(drill) : "";
      const overTime = spec.x.field === "date";
      [spec, start, end] = drillSpec(spec, drill, start, end, buckets);
      if (overTime) whole = false; // a point of time counts its own days
      subPrefix = label ? `${label} - ` : "";
    }
  }
  const within = (r: R, a: Day, b: Day) => whole || (a <= p.day(r) && p.day(r) <= b && dated(r));
  const select = (a: Day, b: Day) => recs.filter((r) => within(r, a, b) && counts(r, spec));
  const leftOut = recs.filter(
    (r) => p.leftOut?.(r, measure) && within(r, start, end) && passes(r, spec),
  ).length;
  return { spec, start, end, subPrefix, drill, measure, select, leftOut, whole, dated, buckets };
}

/** The keys of the points a record is in, along one dimension (none over time when it has no date). */
const keysOf = <R>(p: Profile<R>, r: R, dim: Dimension): string[] =>
  dim.field === "date"
    ? p.dated?.(r) === false
      ? []
      : [timeKey(p.day(r), dim.granularity ?? "month")]
    : p.values(r, dim.field).map((v) => (p.folded.has(dim.field) ? fold(v) : v));

/**
 * The records a chart counts in its period (narrowed to `o.drill`, a point's key, if given, and in that detail to
 * `o.point`, one of its own): what a click on a number or a bar lists. The same selection as `computeChart`'s total,
 * so the list and the number always agree. The rest of a top-N ("_rest") is not a key: it lists the whole period.
 */
export function chartRecords<R>(
  p: Profile<R>,
  input: ChartSpec,
  recs: R[],
  o: ComputeOptions & { point?: string | null },
): R[] {
  const { spec, start, end, select } = prepared(p, input, recs, o);
  const counted = select(start, end);
  const { point } = o;
  const x = spec.x;
  return point == null || !x ? counted : counted.filter((r) => keysOf(p, r, x).includes(point));
}

export function computeChart<R>(
  p: Profile<R>,
  input: ChartSpec,
  recs: R[],
  o: ComputeOptions,
): ChartData {
  const today = o.today;
  const words = chartWords(o.lang);
  const ready = prepared(p, input, recs, o);
  const { spec, start, end, subPrefix, drill, measure, select, whole, dated, buckets } = ready;
  const mv = (rs: R[]) => pyRound(p.measure(measure, rs) + 0, 2);

  const current = select(start, end);
  // Nothing comes before every record.
  const cmp = whole ? null : compareRange(spec, start, end, today);
  const previous = cmp ? select(cmp[0], cmp[1]) : [];
  const total = mv(current);
  const previousTotal = cmp ? mv(previous) : null;
  let delta: number | null = null;
  if (previousTotal) delta = pyRound(((total - previousTotal) / Math.abs(previousTotal)) * 100, 1);

  const overTime =
    spec.kind !== "number" && (spec.x?.field === "date" || spec.split?.field === "date");
  const undated = overTime ? current.filter((r) => !dated(r)).length : 0;
  let subtitle =
    subPrefix +
    (whole
      ? `${words.always}${undated ? ` - ${undated} ${words.undated}` : ""}`
      : describeRange(start, end, words));
  let cmpName = "";
  if (cmp) {
    const cmpEnd = monthAligned(start, end) ? lastDay(year(cmp[1]), month(cmp[1])) : cmp[1];
    cmpName = describeRange(cmp[0], cmpEnd, words);
    // The other period stops at the same day while this one is not over. Said only then: a period on its own counts
    // its rows of the days to come too (problem 407).
    if (start <= today && today < end) subtitle += words.soFar;
    subtitle += ` - ${words.against} ${cmpName}`;
  }
  if (ready.leftOut) subtitle += ` - ${words.foreign(ready.leftOut)}`;
  const base = {
    chart_id: spec.id ?? "",
    title: spec.title,
    subtitle,
    kind: spec.kind,
    measure,
    unit: p.unit(measure),
    total,
    previous_total: previousTotal,
    delta_pct: delta,
    stale: !!o.stale,
    drill,
    ...(undated ? { undated } : {}),
    ...(ready.leftOut ? { foreign: ready.leftOut } : {}),
  };

  if (spec.kind === "number") {
    const series: ChartSeries[] = [
      {
        key: "total",
        name: spec.title,
        role: "main",
        points: [{ key: "total", label: "Total", value: total, partial: false, no_data: false }],
      },
    ];
    if (cmp)
      series.push({
        key: "previous",
        name: cmpName,
        role: "compare",
        points: [
          {
            key: "total",
            label: "Total",
            value: previousTotal || 0,
            partial: false,
            no_data: false,
          },
        ],
      });
    return { ...base, series, average: null, x_label: null, drilldown: false };
  }

  const x = spec.x as Dimension;
  const isTime = x.field === "date";
  const gran: Granularity = x.granularity ?? "month";
  const grouped = (rs: R[], dim: Dimension): Map<string, R[]> => {
    const g = new Map<string, R[]>();
    for (const r of rs)
      for (const k of new Set(keysOf(p, r, dim))) {
        const list = g.get(k);
        if (list) list.push(r);
        else g.set(k, [r]);
      }
    return g;
  };

  const withRest = (g: Map<string, R[]>, keys: string[]) =>
    keys.length
      ? g.set(
          REST,
          keys.flatMap((k) => g.get(k) ?? []),
        )
      : g;

  const byX = grouped(current, x);
  let xKeys: string[];
  let labels: Map<string, string>;
  let flags = new Map<string, [boolean, boolean]>();
  /** The categories «Resto» gathers: every group with a bar for each has to gather the same ones. */
  let rest: string[] = [];
  /** Every bucket of the period in its order, whatever is shown and however it is sorted. */
  const inOrder = isTime ? buckets(gran) : [];
  if (isTime) {
    let shown = inOrder;
    if (spec.period.kind === "all") {
      const i = shown.findIndex((b) => byX.has(b.key));
      shown = shown.slice(Math.max(i === -1 ? shown.length - 1 : i, 0));
    }
    xKeys = shown.map((b) => b.key);
    labels = new Map(shown.map((b) => [b.key, b.label]));
    const noData = (b: Bucket) =>
      gran !== "weekday" &&
      !monthsBetween(b.start, b.end).some(([y, m]) =>
        o.monthsWithData.has(`${y}-${String(m).padStart(2, "0")}`),
      );
    flags = new Map(
      shown.map((b) => [
        b.key,
        [b.start <= today && today <= b.end && today < b.end && gran !== "weekday", noData(b)],
      ]),
    );
    if (spec.sort === "value_desc" || spec.sort === "value_asc") {
      const desc = spec.sort === "value_desc";
      xKeys.sort((a, b) =>
        desc
          ? mv(byX.get(b) ?? []) - mv(byX.get(a) ?? [])
          : mv(byX.get(a) ?? []) - mv(byX.get(b) ?? []),
      );
    }
  } else {
    // A category whose purchases were refunded adds up to 0: not worth a bar.
    xKeys = [...byX.keys()].filter((k) => Math.abs(mv(byX.get(k) as R[])) >= 0.005);
    const lab = labeler(p, x.field, xKeys, words);
    labels = new Map(xKeys.map((k) => [k, lab(k)]));
    if (spec.sort === "label")
      xKeys.sort((a, b) => byText(fold(labels.get(a)), fold(labels.get(b))));
    else {
      // A ring or horizontal bars with negative values only go by their size: the largest first, and «Resto» gathers the
      // smallest (tasks 277 and 285). Bars asked for from the lowest value already have the largest first.
      const bySize = spec.kind === "donut" || (spec.kind === "hbar" && spec.sort !== "value_asc");
      const under = bySize && xKeys.every((k) => mv(byX.get(k) as R[]) < 0);
      const asc = (spec.sort === "value_asc") !== under;
      xKeys.sort((a, b) =>
        asc
          ? mv(byX.get(a) as R[]) - mv(byX.get(b) as R[])
          : mv(byX.get(b) as R[]) - mv(byX.get(a) as R[]),
      );
    }
    const top = spec.top || (spec.kind === "donut" ? 6 : null);
    if (top && xKeys.length > top) {
      rest = spec.kind === "donut" ? xKeys.slice(top - 1) : xKeys.slice(top);
      const keep = xKeys.slice(0, xKeys.length - rest.length);
      withRest(byX, rest);
      labels.set(REST, `${words.rest} (${rest.length})`);
      xKeys = [...keep, REST];
    }
  }

  const points = (group: Map<string, R[]>): ChartPoint[] =>
    xKeys.map((k) => {
      const [partial, nd] = flags.get(k) ?? [false, false];
      return {
        key: k,
        label: labels.get(k) ?? k,
        value: mv(group.get(k) ?? []),
        partial,
        no_data: nd,
      };
    });

  const series: ChartSeries[] = [];
  if (spec.split) {
    const split = spec.split;
    const bySplit = grouped(current, split);
    let splitKeys = [...bySplit.keys()].filter((k) => Math.abs(mv(bySplit.get(k) as R[])) >= 0.005);
    splitKeys.sort((a, b) => mv(bySplit.get(b) as R[]) - mv(bySplit.get(a) as R[]));
    if (split.field === "date") {
      const set = new Set(splitKeys);
      splitKeys = buckets(split.granularity ?? "month")
        .map((b) => b.key)
        .filter((k) => set.has(k));
    }
    if (splitKeys.length > MAX_SPLIT) {
      const others = splitKeys.slice(MAX_SPLIT - 1);
      bySplit.set(
        OTHER,
        others.flatMap((k) => bySplit.get(k) ?? []),
      );
      splitKeys = [...splitKeys.slice(0, MAX_SPLIT - 1), OTHER];
    }
    let slab: (k: string) => string;
    if (split.field === "date") {
      const sb = new Map(buckets(split.granularity ?? "month").map((b) => [b.key, b.label]));
      slab = (k) => sb.get(k) ?? k;
    } else slab = labeler(p, split.field, splitKeys, words);
    for (const sk of splitKeys)
      series.push({
        key: sk,
        name: sk === OTHER ? words.others : slab(sk),
        role: "split",
        points: points(withRest(grouped(bySplit.get(sk) ?? [], x), rest)),
      });
  } else series.push({ key: "main", name: spec.title, role: "main", points: points(byX) });

  if (cmp) {
    const prevByX = grouped(previous, x);
    const aligned = new Map<string, R[]>();
    if (isTime) {
      // The year before goes under its own day or month; any other period, first with first. A week has no date of
      // its own the year after, so it goes by its place too.
      const byDate = spec.compare === "previous_year" && gran !== "week" && gran !== "weekday";
      timeBuckets(cmp[0], cmp[1], gran).forEach((b, i) => {
        const k = byDate ? timeKey(shiftMonths(b.start, 12), gran) : inOrder[i]?.key;
        // 29 February joins the 28th.
        if (k) aligned.set(k, [...(aligned.get(k) ?? []), ...(prevByX.get(b.key) ?? [])]);
      });
    } else {
      for (const k of xKeys) if (k !== REST) aligned.set(k, prevByX.get(k) ?? []);
      if (xKeys.includes(REST)) {
        const kept = new Set(xKeys);
        aligned.set(
          REST,
          [...prevByX.entries()].filter(([k]) => !kept.has(k)).flatMap(([, rs]) => rs),
        );
      }
    }
    const pts = points(new Map()).map((pt) => ({
      ...pt,
      value: mv(aligned.get(pt.key) ?? []),
      partial: false,
      no_data: false,
    }));
    series.push({ key: "previous", name: cmpName, role: "compare", points: pts });
  }

  let average: number | null = null;
  if (
    isTime &&
    gran !== "weekday" &&
    !spec.split &&
    ["bar", "line", "area"].includes(spec.kind) &&
    !p.isAverage(measure)
  ) {
    const complete = (series[0] as ChartSeries).points
      .filter((pt) => !pt.partial && !pt.no_data)
      .map((pt) => pt.value);
    average = complete.length ? pyRound(pySum(complete) / complete.length, 2) : null;
  }
  const drillable =
    !!spec.drilldown &&
    drill === null &&
    ["bar", "hbar", "donut", "table", "line", "area", "stacked_bar"].includes(spec.kind);
  const xLabel = x.field === "date" ? words.axis[gran] : null;
  return { ...base, series, average, drilldown: drillable, x_label: xLabel };
}
