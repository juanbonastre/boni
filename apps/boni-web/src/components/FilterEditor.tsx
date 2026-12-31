/** A filter's rules: how one is written and edited, by itself or in a group, wherever a collection is filtered. */

import {
  addDays,
  type ControlBlock,
  DAY_RANGES,
  type DatabaseFilter,
  type FilterGroup,
  type FilterItem,
  filterRulesOf,
  isDayRange,
  isFilterGroup,
  opsOf,
  SPAN_KINDS,
} from "@boni/views";
import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { optionName } from "../automations/lost.ts";
import type { DataField, DataType } from "../core/agent.ts";
import { readDay } from "../core/cellInput.ts";
import { today as deviceToday } from "../core/clock.ts";
import { day } from "../core/format.ts";
import type { T } from "../i18n.ts";
import { loadRecordTitle, useStore } from "../store.ts";
import { FocusSoon } from "./ColumnMenu.tsx";
import { PageControls } from "./pageControls.ts";
import { RecordValue } from "./RecordValue.tsx";

/** The operators that fit a field, as Notion offers them. */
export const opsFor = (f: DataField): DatabaseFilter["op"][] => opsOf(f.type);

const NO_VALUE = new Set(["empty", "not_empty", "checked", "unchecked"]);

/** Whether a rule says something already: what it is compared with is chosen, when it needs it. */
export const ruleReady = (r: DatabaseFilter) =>
  NO_VALUE.has(r.op) || (r.value !== undefined && r.value !== null && r.value !== "");

/**
 * Whether a page's control can be a rule's value on a field (its «Valor de»): a relation, an option control over a
 * relation to the same collection; a select, an option control of that field; a date, a month or a period (its
 * days); a number, a number control; any other, a text control.
 */
export function controlFits(
  c: ControlBlock,
  f: DataField,
  type: DataType,
  types: readonly DataType[] | null,
): boolean {
  switch (f.type) {
    case "relation": {
      const of = types?.find((d) => d.id === c.collection)?.fields.find((x) => x.id === c.field);
      return (
        c.kind === "option" &&
        of?.type === "relation" &&
        !!f.relation &&
        of.relation?.target === f.relation.target
      );
    }
    case "select":
    case "multiselect":
      return c.kind === "option" && c.collection === type.id && c.field === f.id;
    case "date":
    case "datetime":
      return SPAN_KINDS.includes(c.kind);
    case "number":
    case "money":
    case "duration":
      return c.kind === "number";
    default:
      return c.kind === "text";
  }
}

/**
 * What paints a rule's value in place of the views' own control: the step's view of an automation (AU-81), whose
 * value may be an expression. `fallback` is the views' own control for that field and value.
 */
export type FilterValueSlot = (
  field: DataField,
  value: DatabaseFilter["value"],
  onChange: (v: DatabaseFilter["value"]) => void,
  fallback: ReactNode,
  /** Where the rule is in the whole filter: «2», or «1.rules.0» for a rule of an advanced filter. */
  place: string,
) => ReactNode;

/** Whether the rule at that place names something that is no longer there: it is painted wrong (an automation's). */
export type BadRule = (place: string) => boolean;

/** Notion's filter rules, edited: a field, an operator that fits it, a value; add and remove. */
export function FilterEditor({
  type,
  rules,
  onChange,
  single = false,
  lead,
  valueSlot,
  place = String,
  bad,
}: {
  type: DataType;
  rules: DatabaseFilter[];
  onChange: (next: DatabaseFilter[]) => void;
  /** One rule, its chip's in the bar (task 69): no «Añadir filtro» here, the bar has its own. */
  single?: boolean;
  /** A group's rules (task 75): what goes before each rule («Donde», «y», «o»); rules, not filters. */
  lead?: (i: number) => ReactNode;
  valueSlot?: FilterValueSlot;
  /** Where each rule is in the whole filter, for `valueSlot`; by default its index. */
  place?: (i: number) => string;
  bad?: BadRule;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const controls = useContext(PageControls);
  const put = onChange;
  const fields = type.fields;
  return (
    <>
      {rules.length === 0 && !single && <p className="muted small">{t("db.noFilter")}</p>}
      {rules.map((r, i) => {
        const f = fields.find((x) => x.id === r.field);
        const ops = f ? opsFor(f) : [];
        const set = (patch: Partial<DatabaseFilter>) =>
          put(rules.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        // The page's controls that can be its value; the one it reads stays offered even if it no longer fits.
        const fit = f
          ? controls.filter((c) => c.id === r.from || controlFits(c, f, type, types))
          : [];
        return (
          <div key={`${r.field}-${i}`} className={`db-filter-row${bad?.(place(i)) ? " bad" : ""}`}>
            {lead?.(i)}
            <select
              className="input"
              aria-label={t("db.filterField")}
              aria-invalid={bad?.(place(i)) || undefined}
              value={f ? r.field : ""}
              onChange={(e) => {
                const nf = fields.find((x) => x.id === e.target.value);
                if (nf) set({ field: nf.id, op: opsFor(nf)[0] ?? "is", value: undefined });
              }}
            >
              {/* Its column was deleted: said, and the rule can be taken out or given another. */}
              {!f && <option value="">{t("db.colGone")}</option>}
              {fields.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            {f && (
              <select
                className="input"
                aria-label={t("db.filterOp")}
                value={r.op}
                onChange={(e) => set({ op: e.target.value as DatabaseFilter["op"] })}
              >
                {!ops.includes(r.op) && <option value={r.op}>{t(`db.ops.${r.op}`)}</option>}
                {ops.map((o) => (
                  <option key={o} value={o}>
                    {t(`db.ops.${o}`)}
                  </option>
                ))}
              </select>
            )}
            {!NO_VALUE.has(r.op) && f && fit.length > 0 && (
              <select
                className="input"
                aria-label={t("db.filterFrom")}
                value={r.from ?? ""}
                onChange={(e) => {
                  const { from: _f, value: _v, ...rest } = r;
                  const from = e.target.value;
                  put(rules.map((x, j) => (j === i ? (from ? { ...rest, from } : rest) : x)));
                }}
              >
                <option value="">{t("db.filterOwn")}</option>
                {fit.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {!NO_VALUE.has(r.op) &&
              f &&
              r.from === undefined &&
              (valueSlot ? (
                valueSlot(
                  f,
                  r.value,
                  (value) => set({ value }),
                  <FilterValue field={f} value={r.value} onChange={(value) => set({ value })} />,
                  place(i),
                )
              ) : (
                <FilterValue field={f} value={r.value} onChange={(value) => set({ value })} />
              ))}
            <button
              type="button"
              className="icon-btn tiny"
              aria-label={t(lead ? "db.ruleRemove" : "db.filterRemove")}
              title={t(lead ? "db.ruleRemove" : "db.filterRemove")}
              onClick={() => put(rules.filter((_, j) => j !== i))}
            >
              <Trash2 size={13} strokeWidth={1.8} />
            </button>
          </div>
        );
      })}
      {!single && (
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            const f = fields[0];
            if (f) put([...rules, { field: f.id, op: opsFor(f)[0] ?? "contains" }]);
          }}
        >
          <Plus size={14} strokeWidth={1.8} />
          {t(lead ? "db.ruleAdd" : "db.filterAdd")}
        </button>
      )}
    </>
  );
}

/** A new advanced filter (task 75): one rule on the title, as Notion starts it («Donde Título contiene…»). */
export function newGroup(type: DataType): FilterGroup | null {
  const f = type.fields.find((x) => x.id === type.titleField) ?? type.fields[0];
  return f ? { join: "and", rules: [{ field: f.id, op: opsFor(f)[0] ?? "contains" }] } : null;
}

/**
 * Notion's advanced filter (task 75): its rules, «Donde» before the first, «y» or «o» before the next (chosen on
 * the second, the same for all), «+ Añadir regla» and «Quitar filtro». The last rule removed removes the group.
 */
export function GroupEditor({
  type,
  group,
  onChange,
  valueSlot,
  place = "0",
  bad,
}: {
  type: DataType;
  group: FilterGroup;
  onChange: (next: FilterGroup | null) => void;
  valueSlot?: FilterValueSlot;
  /** Where the group is in the whole filter: its rules are `<place>.rules.<i>`. */
  place?: string;
  bad?: BadRule;
}) {
  const t = useStore((s) => s.t);
  const lead = (i: number) =>
    i === 0 ? (
      <span className="db-filter-lead">{t("db.where")}</span>
    ) : i === 1 ? (
      <select
        className="input db-filter-lead"
        aria-label={t("db.join")}
        value={group.join}
        onChange={(e) => onChange({ ...group, join: e.target.value === "or" ? "or" : "and" })}
      >
        <option value="and">{t("db.join.and")}</option>
        <option value="or">{t("db.join.or")}</option>
      </select>
    ) : (
      <span className="db-filter-lead">{t(`db.join.${group.join}`)}</span>
    );
  return (
    <div className="db-filter-group">
      <FilterEditor
        type={type}
        rules={group.rules}
        lead={lead}
        valueSlot={valueSlot}
        place={(j) => `${place}.rules.${j}`}
        bad={bad}
        onChange={(rules) => onChange(rules.length ? { ...group, rules } : null)}
      />
      <button type="button" className="btn ghost small" onClick={() => onChange(null)}>
        <Trash2 size={14} strokeWidth={1.8} />
        {t("db.filterRemove")}
      </button>
    </div>
  );
}

/** A filter's item in words: a rule's, or a group's rules joined by «y» or «o». */
export function itemText(
  type: DataType,
  x: FilterItem,
  t: T,
  controls: readonly ControlBlock[] = [],
): string {
  return isFilterGroup(x)
    ? x.rules.map((r) => filterText(type, r, t, controls)).join(` ${t(`db.join.${x.join}`)} `)
    : filterText(type, x, t, controls);
}

/** A record's title: from its collection's rows, or asked for alone; «un registro» while neither is here. */
function recordTitle(target: string, id: string, t: T): string {
  const s = useStore.getState();
  const tf = s.dataTypes?.find((d) => d.id === target)?.titleField ?? "";
  const v = s.rows[target]?.rows.find((r) => r.id === id)?.values[tf] ?? s.recordTitles[id];
  return typeof v === "string" && v ? v : t("db.aRecord");
}

/**
 * The records a filter names, asked for when their collection's rows are not here (problem 309: after a reload the
 * chip said «un registro»). Whoever writes the filter in words uses it, to say them once they come.
 */
export function useFilterTitles(type: DataType | undefined, items: readonly FilterItem[]) {
  const ids = filterRulesOf(items)
    .flatMap((r) => {
      const f = type?.fields.find((x) => x.id === r.field);
      return f?.type === "relation" && typeof r.value === "string" ? [r.value] : [];
    })
    .join(",");
  useStore((s) => s.recordTitles);
  useEffect(() => {
    for (const id of ids ? ids.split(",") : []) void loadRecordTitle(id);
  }, [ids]);
}

/** What a date's rule asks, in words: «Hoy», «Esta semana», a day, or the first and the last of some days. */
const dateWords = (v: string | number, t: T): string =>
  v === "today"
    ? t("db.today")
    : isDayRange(v)
      ? t(`db.range.${v}`)
      : String(v)
          .split("/")
          .map((d) => day(d))
          .join(" – ");

/** A filter rule in words: "Categoría es Salud", "Fecha antes de hoy". */
export function filterText(
  type: DataType,
  r: DatabaseFilter,
  t: T,
  controls: readonly ControlBlock[] = [],
): string {
  const f = type.fields.find((x) => x.id === r.field);
  if (!f) return t("db.colGone");
  // A rule from a control is said by the control's name, «Categoría es «Categoría»».
  const from = r.from !== undefined ? controls.find((c) => c.id === r.from) : undefined;
  if (r.from !== undefined)
    return [f.name, t(`db.ops.${r.op}`), `«${from?.name ?? t("db.gone")}»`].join(" ");
  const value =
    NO_VALUE.has(r.op) || r.value === undefined
      ? ""
      : f.type === "date" || f.type === "datetime"
        ? dateWords(r.value, t)
        : f.type === "relation"
          ? recordTitle(f.relation?.target ?? "", String(r.value), t)
          : (f.options?.find((o) => o.id === r.value)?.name ??
            // The id of an option that is no longer there, or of what a column that was a list or a link asked for.
            (/^[oe]_/.test(String(r.value)) ? t("db.filter.valueGone") : String(r.value)));
  return [f.name, t(`db.ops.${r.op}`), value].filter(Boolean).join(" ");
}

function FilterValue({
  field,
  value,
  onChange,
}: {
  field: DataField;
  value: string | number | undefined;
  onChange: (v: string | number | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  if (field.type === "relation")
    return <RecordValue target={field.relation?.target ?? ""} value={value} onChange={onChange} />;
  if (field.type === "select" || field.type === "multiselect")
    return (
      <select
        className="input"
        aria-label={t("db.filterValue")}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">—</option>
        {value !== undefined && value !== "" && !field.options?.some((o) => o.id === value) && (
          <option value={value}>{optionName(types, String(value)) ?? t("db.optionGone")}</option>
        )}
        {(field.options ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    );
  if (field.type === "date" || field.type === "datetime")
    return <DateValue value={value} onChange={onChange} />;
  const numeric = field.type === "number" || field.type === "money" || field.type === "duration";
  return (
    <input
      className="input"
      aria-label={t("db.filterValue")}
      type={numeric ? "number" : "text"}
      defaultValue={value ?? ""}
      onBlur={(e) => {
        const v = e.target.value.trim();
        onChange(v === "" ? undefined : numeric ? Number(v) : v.slice(0, 200));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/**
 * A date's rule's value: «Hoy», a range from today, a day or the days between two; empty until one is chosen, when the
 * rule filters nothing (problem 313). A day goes to the rule once it is whole, and two in their order.
 */
function DateValue({
  value,
  onChange,
}: {
  value: string | number | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const v = typeof value === "string" ? value : "";
  const named = !v || v === "today" || isDayRange(v);
  const [from = "", to] = named ? [] : v.split("/");
  const put = (a: string, b: string | undefined) =>
    onChange(b === undefined ? a : a <= b ? `${a}/${b}` : `${b}/${a}`);
  return (
    <>
      <select
        className="input"
        aria-label={t("db.filterValue")}
        value={named ? v : to === undefined ? "date" : "between"}
        onChange={(e) => {
          const x = e.target.value;
          const day = from || deviceToday();
          onChange(
            x === "date" ? day : x === "between" ? `${day}/${addDays(day, 6)}` : x || undefined,
          );
        }}
      >
        <option value="">—</option>
        <option value="today">{t("db.today")}</option>
        {DAY_RANGES.map((r) => (
          <option key={r} value={r}>
            {t(`db.range.${r}`)}
          </option>
        ))}
        <option value="date">{t("db.aDate")}</option>
        <option value="between">{t("db.betweenDates")}</option>
      </select>
      {!named && (
        <DayInput
          label={t(to === undefined ? "db.aDate" : "db.ops.on_or_after")}
          value={from}
          fits={(d) => to === undefined || d <= to}
          onChange={(d) => put(d, to)}
        />
      )}
      {to !== undefined && (
        <DayInput
          label={t("db.ops.on_or_before")}
          value={to}
          fits={(d) => d >= from}
          onChange={(d) => put(from, d)}
        />
      )}
    </>
  );
}

/**
 * A day of a rule. It goes to the rule as soon as it is whole and `fits` (after the first day, before the last); one
 * that does not, when it is left, and left half written it shows again the one it had.
 */
export function DayInput({
  label,
  value,
  fits,
  focus,
  onText,
  onChange,
}: {
  label: string;
  value: string;
  fits: (day: string) => boolean;
  /** Just asked for: written at once. */
  focus?: boolean;
  /** What is written so far, for what may close before it is left. */
  onText?: (text: string) => void;
  onChange: (day: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const leave = () => {
    const day = readDay(text);
    if (day && day !== value) onChange(day);
    else setText(value);
  };
  return (
    <>
      {focus && <FocusSoon target={ref} />}
      <input
        ref={ref}
        className="input"
        type="date"
        aria-label={label}
        value={text}
        onChange={(e) => {
          const day = e.target.value;
          setText(day);
          onText?.(day);
          // «0026», a year half written, waits for the rest.
          if (readDay(day) === day && fits(day)) onChange(day);
        }}
        onBlur={leave}
        onKeyDown={(e) => e.key === "Enter" && leave()}
      />
    </>
  );
}
