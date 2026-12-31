import { type ChartStyle, chartStyle, fullStyle } from "@boni/views";
import {
  ChartArea,
  ChartBar,
  ChartColumn,
  ChartColumnStacked,
  ChartLine,
  ChartPie,
  ChevronDown,
  Hash,
  Plus,
  Table2,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { numberText } from "../core/answers.ts";
import { chartable, dayColumn, dayColumns, isOfCollection } from "../core/anyChart.ts";
import { cellText, isAmount, readCell } from "../core/cellInput.ts";
import * as B from "../core/chartBuilder.ts";
import type { ChartProblems } from "../core/chartProblems.ts";
import type { ChartCatalog, ChartFilterRule, ChartSpec, FieldInfo } from "../core/contract.ts";
import { isIsoDate, parseAmount } from "../core/formLogic.ts";
import { PALETTE, toneOf } from "../core/palette.ts";
import { optionList, useStore } from "../store.ts";
import { SearchList } from "./FormView.tsx";
import { MenuButton } from "./Menu.tsx";

/**
 * The fields of a chart definition (the side panel's editor), and the filters on their own (a chart's filter
 * control). They only change a definition; saving is up to whoever shows them.
 */

function Section({
  title,
  help,
  children,
}: {
  title: string;
  help?: string | null;
  children: ReactNode;
}) {
  return (
    <section className="editor-section">
      <h3>{title}</h3>
      {help && <p className="field-help">{help}</p>}
      {children}
    </section>
  );
}

/** What is wrong with a field, under it. */
const Wrong = ({ id, text }: { id: string; text?: string | undefined }) =>
  text ? (
    <span id={id} role="alert" className="field-error">
      {text}
    </span>
  ) : null;

/** A small whole number, as it is written: an empty box is passed on as nothing. */
function NumberInput({
  label,
  value,
  problem,
  onChange,
}: {
  label: string;
  value: number | null | undefined;
  problem?: string | undefined;
  onChange: (n: number | null) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value?.toString() ?? "");
  useEffect(() => setText(value?.toString() ?? ""), [value]);
  return (
    <label className="inline-field">
      <span className="field-label">{label}</span>
      <input
        className="input num"
        inputMode="numeric"
        value={text}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? id : undefined}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, 3);
          setText(v);
          onChange(v ? Number(v) : null);
        }}
      />
      <Wrong id={id} text={problem} />
    </label>
  );
}

function DateInput({
  label,
  value,
  problem,
  onChange,
}: {
  label: string;
  value: string | null | undefined;
  /** The id of what says why it is wrong. */
  problem?: string | undefined;
  onChange: (d: string | null) => void;
}) {
  return (
    <label className="inline-field">
      <span className="field-label">{label}</span>
      <input
        type="date"
        className="input date"
        value={value ?? ""}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem}
        onChange={(e) => {
          // only complete dates (or nothing) reach the definition
          const v = e.target.value;
          if (isIsoDate(v)) onChange(v);
          else if (!v) onChange(null);
        }}
      />
    </label>
  );
}

const KIND_ICONS: Record<string, ReactNode> = {
  bar: <ChartColumn size={16} strokeWidth={1.8} />,
  hbar: <ChartBar size={16} strokeWidth={1.8} />,
  line: <ChartLine size={16} strokeWidth={1.8} />,
  donut: <ChartPie size={16} strokeWidth={1.8} />,
  number: <Hash size={16} strokeWidth={1.8} />,
  stacked_bar: <ChartColumnStacked size={16} strokeWidth={1.8} />,
  area: <ChartArea size={16} strokeWidth={1.8} />,
  table: <Table2 size={16} strokeWidth={1.8} />,
};
/** Notion's five, first; the rest of the catalogue under "Other kinds". */
const MAIN_KINDS = ["bar", "hbar", "line", "donut", "number"];

/** One setting as Notion's view settings show it: its name on the left, its value (a menu) on the right. */
function OptRow({
  label,
  value,
  items,
  gone,
  onPick,
}: {
  label: string;
  value: string;
  items: { id: string; label: string }[];
  /** What is said of a value that is none of them (a column that went); its own id, when not given. */
  gone?: string;
  onPick: (id: string) => void;
}) {
  const current = items.find((i) => i.id === value)?.label ?? gone ?? value;
  return (
    <div className="opt-row">
      <span className="opt-label">{label}</span>
      <MenuButton
        className="opt-value"
        ariaLabel={`${label}: ${current}`}
        label={current}
        items={items.map((i) => ({ ...i, on: i.id === value }))}
        onPick={onPick}
      />
    </div>
  );
}

function OptToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="opt-row">
      <span className="opt-label">{label}</span>
      <input
        type="checkbox"
        className="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/** The money's own chart in the list of collections: it is a chart of none of them. */
const MONEY = "money";

/** Which collection it counts (D-178), the first thing chosen: the rest of the editor is what its columns let it show. */
function CollectionRow({
  spec,
  cat,
  problem,
  onChoose,
}: {
  spec: ChartSpec;
  cat: ChartCatalog;
  problem?: string | undefined;
  onChoose: (collection: string | null) => void;
}) {
  const t = useStore((s) => s.t);
  const id = useId();
  const types = chartable(useStore((s) => s.dataTypes) ?? []);
  const money = types.find((x) => x.id === cat.money);
  const options = types.map((x) => ({ value: x.id, label: x.name }));
  // Its own chart, which knows what an expense is, a transfer or a refund; and still the last one, had it gone.
  if (money || !isOfCollection(spec))
    options.unshift({
      value: MONEY,
      label: money ? t("editor.moneyOf", { name: money.name }) : t("editor.money"),
    });
  const value = isOfCollection(spec) ? spec.collection || undefined : MONEY;
  if (value && !options.some((o) => o.value === value))
    options.push({ value, label: t("editor.gone") });
  return (
    <label className="field">
      <span className="field-label">{t("editor.collection")}</span>
      <select
        className="input"
        value={value ?? ""}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? id : undefined}
        onChange={(e) => {
          const v = e.target.value;
          if (v) onChoose(v === MONEY ? null : v);
        }}
      >
        {!value && <option value="" />}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Wrong id={id} text={problem} />
    </label>
  );
}

/**
 * The chart's settings, laid out as Notion's chart view settings: its name, the chart type as icons, then
 * sections of rows (name on the left, value on the right): the X axis (what it shows, its order, zero
 * values), the Y axis (what it measures, series, running total, comparison, reference line), the period,
 * the filters and the style (colour, and behind "More style options" the height, grid, axis names and data
 * labels). Every change shows at once on the chart's card.
 */
export function EditorForm({
  spec,
  cat,
  problems,
  edit,
  choose,
}: {
  spec: ChartSpec;
  /** What it may show (core/anyChart.ts, `catalogOf`). */
  cat: ChartCatalog;
  /** What is wrong with it, by field (core/chartProblems.ts). */
  problems: ChartProblems;
  edit: (c: (s: ChartSpec) => ChartSpec) => void;
  /** Another collection (null: the money): the chart is made anew of it. */
  choose: (collection: string | null) => void;
}) {
  const t = useStore((s) => s.t);
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === spec.collection));
  const own = isOfCollection(spec);
  // With no collection chosen, or gone, what is counted and how waits for it.
  const unset = own && cat.measures.length === 0;
  const gone = own ? t("editor.gone") : undefined;
  const days = type ? dayColumns(type) : [];
  const wrong = useId();
  const [moreStyle, setMoreStyle] = useState(false);
  const style = fullStyle(spec.style);
  const setStyle = (patch: Partial<ChartStyle>) =>
    edit((s) => ({ ...s, style: chartStyle({ ...fullStyle(s.style), ...patch }) ?? {} }));
  const category = B.isCategoryKind(spec.kind);
  const time = !category && spec.kind !== "number";
  const fields = cat.fields.filter((f) => f.can_group !== false);
  const fieldItems = fields.map((f) => ({ id: f.id, label: f.label }));
  const sorts = ["auto", "value_desc", "value_asc", "label"].map((id) => ({
    id,
    label: t(`editor.sort.${id}`),
  }));
  const others = cat.kinds.filter((k) => !MAIN_KINDS.includes(k.id));
  const listed = (list: string[], prefix: string) =>
    list.map((id) => ({ id, label: t(`${prefix}.${id}`) }));
  return (
    <div className="chart-options">
      <label className="field">
        <span className="field-label">{t("editor.title")}</span>
        <input
          className="input title-input"
          value={spec.title}
          maxLength={80}
          aria-invalid={problems.title ? true : undefined}
          aria-describedby={problems.title ? `${wrong}-title` : undefined}
          onChange={(e) => edit((s) => ({ ...s, title: e.target.value }))}
        />
        <Wrong id={`${wrong}-title`} text={problems.title} />
      </label>

      {cat.any && (
        <CollectionRow spec={spec} cat={cat} problem={problems.collection} onChoose={choose} />
      )}

      <section className="opt-section">
        <h3>{t("editor.chartType")}</h3>
        <div className="kind-icons" role="radiogroup" aria-label={t("editor.chartType")}>
          {MAIN_KINDS.filter((k) => cat.kinds.some((c) => c.id === k)).map((k) => {
            const name = cat.kinds.find((c) => c.id === k)?.label ?? k;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={spec.kind === k}
                aria-label={name}
                title={name}
                className={`kind-icon${spec.kind === k ? " on" : ""}`}
                onClick={() => edit((s) => ({ ...s, kind: k }))}
              >
                {KIND_ICONS[k]}
              </button>
            );
          })}
          {others.length > 0 && (
            <MenuButton
              className={`kind-icon more${MAIN_KINDS.includes(spec.kind) ? "" : " on"}`}
              ariaLabel={t("editor.otherKinds")}
              icon={MAIN_KINDS.includes(spec.kind) ? null : KIND_ICONS[spec.kind]}
              label=""
              items={others.map((k) => ({ id: k.id, label: k.label, on: k.id === spec.kind }))}
              onPick={(kind) => edit((s) => ({ ...s, kind }))}
            />
          )}
        </div>
        {cat.kinds.find((k) => k.id === spec.kind)?.help && (
          <p className="field-help">{cat.kinds.find((k) => k.id === spec.kind)?.help}</p>
        )}
      </section>

      {spec.kind !== "number" && !unset && (
        <section className="opt-section">
          <h3>{category ? t("editor.data") : t("editor.xSection")}</h3>
          <OptRow
            label={category ? t("editor.groupBy") : t("editor.whatToShow")}
            value={spec.x?.field ?? ""}
            items={fieldItems}
            gone={gone}
            onPick={(id) =>
              edit((s) => ({
                ...s,
                x: { field: id, granularity: id === "date" ? (s.x?.granularity ?? "month") : null },
              }))
            }
          />
          {spec.x?.field === "date" && (
            <OptRow
              label={t("editor.by")}
              value={spec.x.granularity ?? "month"}
              items={cat.granularities}
              onPick={(g) => edit((s) => ({ ...s, x: { field: "date", granularity: g } }))}
            />
          )}
          <OptRow
            label={t("editor.sortBy")}
            value={spec.sort}
            items={sorts}
            onPick={(sort) => edit((s) => ({ ...s, sort }))}
          />
          {spec.x?.field !== "date" && (
            <NumberInput
              label={t("editor.top")}
              value={spec.top}
              onChange={(n) => edit((s) => ({ ...s, top: n ? Math.min(50, n) : null }))}
            />
          )}
          <OptToggle
            label={t("editor.omitZero")}
            checked={style.omitZero}
            onChange={(omitZero) => setStyle({ omitZero })}
          />
          {!own && (
            <OptToggle
              label={t("editor.drilldown")}
              checked={spec.drilldown}
              onChange={(drilldown) => edit((s) => ({ ...s, drilldown }))}
            />
          )}
        </section>
      )}

      {!unset && (
        <section className="opt-section">
          <h3>{spec.kind === "number" || category ? t("editor.value") : t("editor.ySection")}</h3>
          <OptRow
            label={t("editor.whatToShow")}
            value={spec.measure}
            items={cat.measures}
            gone={gone}
            onPick={(measure) => edit((s) => ({ ...s, measure }))}
          />
          {B.SPLIT_KINDS.has(spec.kind) && (
            <OptRow
              label={t("editor.split")}
              value={spec.split?.field ?? ""}
              gone={gone}
              items={[
                ...(spec.kind === "stacked_bar" ? [] : [{ id: "", label: t("editor.noSplit") }]),
                ...fieldItems,
              ]}
              onPick={(id) =>
                edit((s) => ({
                  ...s,
                  split: id ? { field: id, granularity: id === "date" ? "month" : null } : null,
                }))
              }
            />
          )}
          {time && (
            <OptToggle
              label={t("editor.cumulative")}
              checked={style.cumulative}
              onChange={(cumulative) => setStyle({ cumulative })}
            />
          )}
          {!spec.split && spec.kind !== "donut" && cat.compares.length > 1 && (
            <OptRow
              label={t("editor.compare")}
              value={spec.compare}
              items={cat.compares}
              onPick={(compare) => edit((s) => ({ ...s, compare }))}
            />
          )}
          {time && (
            <OptRow
              label={t("editor.reference")}
              value={style.reference}
              items={listed(["none", "average"], "editor.ref")}
              onPick={(reference) => setStyle({ reference: reference as ChartStyle["reference"] })}
            />
          )}
        </section>
      )}

      {/* A collection with no day has no period: all of it counts. */}
      {(cat.periods.length > 1 || (!unset && spec.period.kind !== "all")) && (
        <section className="opt-section">
          <h3>{t("editor.period")}</h3>
          {type && (days.length > 1 || (days.length > 0 && !dayColumn(type, spec.date))) && (
            <OptRow
              label={t("editor.dateColumn")}
              value={dayColumn(type, spec.date)?.id ?? ""}
              items={days.map((f) => ({ id: f.id, label: f.name }))}
              gone={gone}
              onPick={(id) => edit((s) => ({ ...s, date: id === dayColumn(type)?.id ? null : id }))}
            />
          )}
          <OptRow
            label={t("editor.period")}
            value={spec.period.kind}
            items={cat.periods}
            gone={B.periodLabel(t, spec.period)}
            onPick={(kind) => edit((s) => ({ ...s, period: { kind } }))}
          />
          {cat.periods.length < 2 && <p className="field-error">{t("editor.noDay")}</p>}
          {spec.period.kind === "last_months" && (
            <NumberInput
              label={t("editor.months")}
              value={spec.period.months}
              problem={problems.months}
              onChange={(months) => edit((s) => ({ ...s, period: { ...s.period, months } }))}
            />
          )}
          {spec.period.kind === "last_days" && (
            <NumberInput
              label={t("editor.days")}
              value={spec.period.days}
              problem={problems.days}
              onChange={(days) => edit((s) => ({ ...s, period: { ...s.period, days } }))}
            />
          )}
          {spec.period.kind === "range" && (
            <div className="row wrap">
              <DateInput
                label={t("editor.from")}
                value={spec.period.start}
                problem={problems.range && `${wrong}-range`}
                onChange={(d) => edit((s) => ({ ...s, period: { ...s.period, start: d } }))}
              />
              <DateInput
                label={t("editor.to")}
                value={spec.period.end}
                problem={problems.range && `${wrong}-range`}
                onChange={(d) => edit((s) => ({ ...s, period: { ...s.period, end: d } }))}
              />
              <Wrong id={`${wrong}-range`} text={problems.range} />
            </div>
          )}
        </section>
      )}

      {!unset && <FiltersEditor spec={spec} cat={cat} problems={problems} edit={edit} />}

      <section className="opt-section">
        <h3>{t("editor.style")}</h3>
        <div className="opt-row">
          <span className="opt-label">{t("editor.color")}</span>
          <div className="opt-swatches" role="radiogroup" aria-label={t("editor.color")}>
            {spec.kind !== "line" && spec.kind !== "number" && (
              <button
                type="button"
                role="radio"
                aria-checked={style.colors === "colorful"}
                title={t("editor.colorful")}
                aria-label={t("editor.colorful")}
                className={`swatch big colorful${style.colors === "colorful" ? " on" : ""}`}
                onClick={() => setStyle({ colors: "colorful" })}
              />
            )}
            {PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={style.colors === "auto" && spec.color === c.hex}
                title={t(`color.${c.name}`)}
                aria-label={t(`color.${c.name}`)}
                className={`swatch big${style.colors === "auto" && spec.color === c.hex ? " on" : ""}`}
                style={{ background: toneOf(c.hex) ?? c.hex }}
                onClick={() =>
                  edit((s) => ({
                    ...s,
                    color: c.hex,
                    style: chartStyle({ ...fullStyle(s.style), colors: "auto" }) ?? {},
                  }))
                }
              />
            ))}
          </div>
        </div>
        <button
          type="button"
          className="opt-row opt-disclosure"
          aria-expanded={moreStyle}
          onClick={() => setMoreStyle((o) => !o)}
        >
          <span className="opt-label">{t("editor.moreStyle")}</span>
          <ChevronDown size={14} strokeWidth={1.8} className={`chev${moreStyle ? " open" : ""}`} />
        </button>
        {moreStyle && (
          <div className="opt-more">
            {spec.kind !== "number" && (
              <OptRow
                label={t("editor.height")}
                value={style.height}
                items={listed(["s", "m", "l", "xl"], "editor.heights")}
                onPick={(height) => setStyle({ height: height as ChartStyle["height"] })}
              />
            )}
            {time && (
              <OptRow
                label={t("editor.grid")}
                value={style.grid}
                items={listed(["h", "v", "both", "none"], "editor.grids")}
                onPick={(grid) => setStyle({ grid: grid as ChartStyle["grid"] })}
              />
            )}
            {spec.kind !== "number" && spec.kind !== "donut" && (
              <OptRow
                label={t("editor.axes")}
                value={style.axes}
                items={listed(["none", "x", "y", "both"], "editor.axesNames")}
                onPick={(axes) => setStyle({ axes: axes as ChartStyle["axes"] })}
              />
            )}
            {spec.kind !== "number" && spec.kind !== "donut" && (
              <OptToggle
                label={t("editor.labels")}
                checked={style.labels}
                onChange={(labels) => setStyle({ labels })}
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export function FiltersEditor({
  spec,
  cat,
  problems,
  edit,
}: {
  spec: ChartSpec;
  cat: ChartCatalog;
  problems?: ChartProblems;
  edit: (c: (s: ChartSpec) => ChartSpec) => void;
}) {
  const t = useStore((s) => s.t);
  const setRule = (i: number, rule: ChartFilterRule | null) =>
    edit((s) => ({
      ...s,
      filters: rule
        ? s.filters.map((r, k) => (k === i ? rule : r))
        : s.filters.filter((_, k) => k !== i),
    }));
  const fieldItems = cat.fields.map((f) => ({ id: f.id, label: f.label }));
  return (
    <Section title={t("editor.filters")} help={t("editor.filtersHelp")}>
      {spec.filters.map((rule, i) => {
        const field = cat.fields.find((f) => f.id === rule.field);
        return (
          <div key={i} className="filter">
            <div className="row">
              <MenuButton
                label={field?.label ?? (isOfCollection(spec) ? t("editor.gone") : rule.field)}
                items={fieldItems}
                onPick={(f) => setRule(i, B.newRule(f, cat))}
              />
              <MenuButton
                label={B.opLabel(t, rule.field, rule.op, field?.kind)}
                items={(field?.ops ?? [rule.op]).map((op) => ({
                  id: op,
                  label: B.opLabel(t, rule.field, op, field?.kind),
                }))}
                onPick={(op) => {
                  // values of "is" (a list) do not carry over to "contains" (a text), and vice versa
                  const keep = B.LIST_OPS.has(op) === B.LIST_OPS.has(rule.op) && B.needsValues(op);
                  setRule(i, { ...rule, op, values: keep ? rule.values : [] });
                }}
              />
              <span className="spacer" />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setRule(i, null)}
                title={t("editor.removeFilter")}
                aria-label={t("editor.removeFilter")}
              >
                <Trash2 size={15} strokeWidth={1.8} />
              </button>
            </div>
            {field && B.needsValues(rule.op) && (
              <RuleValues
                // Another column or operation starts with its own box, not with what was written in this one.
                key={`${rule.field} ${B.LIST_OPS.has(rule.op)}`}
                rule={rule}
                field={field}
                onChange={(values) => setRule(i, { ...rule, values })}
              />
            )}
            {problems?.[`filter.${i}`] && (
              <span className="field-error">{problems[`filter.${i}`]}</span>
            )}
          </div>
        );
      })}
      <MenuButton
        label={t("editor.addFilter")}
        icon={<Plus size={15} strokeWidth={2} />}
        items={fieldItems}
        onPick={(f) => edit((s) => ({ ...s, filters: [...s.filters, B.newRule(f, cat)] }))}
      />
    </Section>
  );
}

/** A collection's column in the catalogue, as its cells know it. */
const asColumn = (f: FieldInfo) => ({ id: f.id, name: f.label, type: f.type ?? "number" });

function RuleValues({
  rule,
  field,
  onChange,
}: {
  rule: ChartFilterRule;
  field: FieldInfo;
  onChange: (v: ChartFilterRule["values"]) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const current = rule.values.map(String);
  const first = rule.values[0];
  const [text, setText] = useState(
    typeof first !== "number"
      ? (current[0] ?? "")
      : field.type
        ? cellText({ ...asColumn(field), type: field.type }, first, lang)
        : numberText(first, lang),
  );
  if (field.kind === "time") {
    return (
      <DateInput
        label={rule.op === "gte" ? t("editor.from") : t("editor.to")}
        value={current[0]}
        onChange={(d) => onChange(d ? [d] : [])}
      />
    );
  }
  if (field.kind === "number") {
    return (
      <label className="inline-field">
        <span className="field-label">{field.label}</span>
        <input
          className="input num wide"
          inputMode={field.type ? "text" : "decimal"}
          value={text}
          onChange={(e) => {
            if (field.type) {
              // As its cell reads it: a minus, or «1 h 30 min» in a length.
              const typed = e.target.value.slice(0, 24);
              setText(typed);
              const read = readCell(asColumn(field), typed, { lang });
              const value = read.ok ? read.value : null;
              const n = isAmount(value) ? value.amount : value;
              onChange(typeof n === "number" ? [n] : []);
              return;
            }
            const v = e.target.value.replace(/[^\d.,]/g, "").slice(0, 10);
            setText(v);
            const n = parseAmount(v, lang);
            onChange(n == null ? [] : [n]);
          }}
        />
      </label>
    );
  }
  if (rule.op === "contains" || rule.op === "not_contains" || (!field.source && !field.inline)) {
    return (
      <label className="field">
        <span className="field-label">{t("editor.text")}</span>
        <input
          className="input"
          value={text}
          maxLength={60}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            onChange(v.trim() ? [v.trim()] : []);
          }}
        />
      </label>
    );
  }
  // "is in the group or is" on categories offers whole groups ("comida") and single categories.
  const prefix = field.id === "category" && (rule.op === "prefix" || rule.op === "not_prefix");
  return (
    <SearchList
      source={prefix ? "groups+categories" : (field.source ?? null)}
      inline={field.inline ?? null}
      multi
      selected={current}
      loadOptions={
        prefix
          ? async (_source, q) => [
              ...(await optionList("groups", q)).map((o) => ({
                ...o,
                label: t("editor.wholeGroup", { label: o.label }),
              })),
              ...(await optionList("categories", q)),
            ]
          : optionList
      }
      onChange={(vs) => onChange(vs)}
    />
  );
}
