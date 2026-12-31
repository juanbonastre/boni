/** A record's value as a cell paints it, and what a proposed one says. */
import type { DataField, DataValue } from "../core/agent.ts";
import { numberText } from "../core/answers.ts";
import { showValue } from "../core/cellText.ts";
import { day, moment, money, tidy, wholeNumber } from "../core/format.ts";
import { useStore } from "../store.ts";
import { useRecordChoices } from "./ControlView.tsx";

/** A relation's rule's record: one of its collection's, by title. Also a step's row (`picker` of a row, AU-80). */
export function RecordValue({
  target,
  value,
  onChange,
  label,
}: {
  target: string;
  value: string | number | undefined;
  onChange: (v: string | undefined) => void;
  /** What it is of, where nothing else says it. */
  label?: string;
}) {
  const t = useStore((s) => s.t);
  // An automation names a collection by its key (a trigger's row, AU-138), a field by its id.
  const of = useStore((s) => s.dataTypes?.find((d) => d.key === target)?.id ?? target);
  const { choices, loading } = useRecordChoices(of);
  const v = typeof value === "string" ? value : "";
  const known = !v || choices.some((c) => c.id === v);
  return (
    <select
      className="input"
      aria-label={label ?? t("db.filterValue")}
      aria-busy={loading || undefined}
      value={v}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">—</option>
      {!known && <option value={v}>{loading ? t("chart.loading") : t("control.unknown")}</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/**
 * A ghost row's value as text (it is not edited): an option by its name, a check as ✓. `grouped`: a column nobody types
 * in writes its thousands as the figures do («2,928», problem 299); one typed in does not, so it reads back the same.
 */
export function ghostText(
  f: DataField,
  v: DataValue | undefined,
  locale: string,
  decimals = 0,
  grouped = false,
): string {
  if (v === null || v === undefined) return "";
  if (f.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))
    return day(v, locale);
  // An instant (a flow's last run): day and time as the device says them.
  if (f.type === "datetime" && typeof v === "string" && !Number.isNaN(Date.parse(v)))
    return moment(Date.parse(v), locale);
  if (f.type === "dates") return showValue(f, v, locale);
  // An option not read yet says nothing, never its id: its name comes with the collection, asked again (store.ts).
  if (f.type === "select") return f.options?.find((o) => o.id === v)?.name ?? "";
  if (f.type === "checkbox") return v === true ? "✓" : "";
  if (typeof v === "number")
    return grouped
      ? wholeNumber(v, locale, decimals)
      : numberText(tidy(v), locale === "en-GB" ? "en" : "es", decimals);
  if (typeof v === "object" && !Array.isArray(v))
    return money(v.amount, { currency: v.currency, locale });
  return typeof v === "string" ? v : "";
}
