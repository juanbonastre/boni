import { type ControlBlock, controlValueOk, isDay, type PageBlock, spanOf } from "@boni/views";
import { type FocusEvent, useEffect, useMemo, useRef, useState } from "react";
import { numberText, parseNumber } from "../core/answers.ts";
import { FIRST_YEAR, impossibleYear, LAST_YEAR } from "../core/chartProblems.ts";
import { loadRest, loadRows, useStore } from "../store.ts";
import { tellApart } from "./mentionLines.ts";

/**
 * A «Control» block (docs/sistema.md §4.6, F11; D-59): one value of the page, shown as a control the person changes,
 * as a Grafana dashboard's variable. An option is a list of a field's options or of the records a relation points to,
 * «Todas» first (nothing: everything counts); a month, a month picker; a period, two days («Desde», «Hasta», both
 * included; task 102); a number or a text, a box kept on Enter or when it is left. A change is a page write (the value is saved with the page, undoable, the same on every device);
 * the page's numbers, charts and tables that name it are asked again (the server computes them, never the app). One may
 * also start an automation («Al cambiar», AU-116): only from here, by his hand (automations/pagePress.ts).
 */

/** The control with a new value; null or "" takes it out. */
export function withValue(b: ControlBlock, value: string | number | null): PageBlock {
  if (value === null || value === "") {
    const { value: _v, ...rest } = b;
    return rest as PageBlock;
  }
  return { ...b, value } as PageBlock;
}

export function ControlView({
  block,
  page,
  onValue,
}: {
  block: ControlBlock;
  page: string;
  onValue: (value: string | number | null) => void;
}) {
  const id = `ctl-${block.id}`;
  // What it starts as it changes (AU-116) is under way: it goes on being used.
  const starting = useStore((s) => s.starting[`${page}:${block.id}`] === true);
  return (
    <div
      className="control-field"
      data-boni-action="pages.set_value"
      aria-busy={starting || undefined}
    >
      <label className="ctl-name" htmlFor={id}>
        {block.name}
      </label>
      <ControlInput id={id} block={block} onValue={onValue} />
    </div>
  );
}

/**
 * What a control of its kind is set with, alone: the page's control, and a link's fixed value for a control of the
 * page it opens (its panel, task 102), which sets `block.value` the same way.
 */
export function ControlInput({
  id,
  block,
  onValue,
  label,
}: {
  id: string;
  block: ControlBlock;
  onValue: (value: string | number | null) => void;
  /** Its name when no label points at it (a panel's row). */
  label?: string;
}) {
  const t = useStore((s) => s.t);
  return block.kind === "option" ? (
    <OptionPicker id={id} block={block} onValue={onValue} label={label} />
  ) : block.kind === "month" ? (
    <input
      id={id}
      className="input ctl-input"
      aria-label={label}
      type="month"
      value={typeof block.value === "string" ? block.value : ""}
      onChange={(e) => {
        const v = e.target.value;
        if (v === "" || controlValueOk("month", v)) onValue(v || null);
      }}
    />
  ) : block.kind === "period" ? (
    <PeriodPicker id={id} block={block} onValue={onValue} />
  ) : (
    <Typed id={id} block={block} onValue={onValue} placeholder={t("control.any")} label={label} />
  );
}

/**
 * A period: its first and its last day (civil days, as the date inputs give them). It is set once both are days, in
 * their order and of possible years; both emptied, nothing. A half-filled one waits here, and one that cannot be says
 * why under its days (task 219: it was turned round without a word, and a year like 0001 asked for a chart of every
 * day since).
 */
function PeriodPicker({
  id,
  block,
  onValue,
}: {
  id: string;
  block: ControlBlock;
  onValue: (value: string | null) => void;
}) {
  const t = useStore((s) => s.t);
  const span = controlValueOk("period", block.value) ? spanOf(block.value) : null;
  const from = span?.start ?? "";
  const to = span?.end ?? "";
  const [draft, setDraft] = useState({ from, to });
  // A year is written digit by digit (2, 20, 202…): it is only wrong once the days are left.
  const [writing, setWriting] = useState(false);
  // A period an automation puts while he writes another stays out of his way (AU-134): his is kept once whole.
  const shown = useRef({ from, to });
  useEffect(() => {
    const was = shown.current;
    shown.current = { from, to };
    setDraft((d) => (writing && (d.from !== was.from || d.to !== was.to) ? d : { from, to }));
  }, [from, to]);
  const why = `${id}-why`;
  const year = impossibleYear(draft.from) || impossibleYear(draft.to);
  const wrong =
    year && !writing
      ? t("control.year", { from: FIRST_YEAR, to: LAST_YEAR })
      : !year && draft.from && draft.to && draft.from > draft.to
        ? t("editor.err.reversed")
        : null;
  const put = (next: { from: string; to: string }) => {
    setDraft(next);
    if (!next.from && !next.to) return onValue(null);
    if (!isDay(next.from) || !isDay(next.to) || next.from > next.to) return;
    if (impossibleYear(next.from) || impossibleYear(next.to)) return;
    if (next.from !== from || next.to !== to) onValue(`${next.from}/${next.to}`);
  };
  const day = {
    className: "input ctl-input",
    type: "date",
    min: `${FIRST_YEAR}-01-01`,
    max: `${LAST_YEAR}-12-31`,
    "aria-invalid": wrong ? true : undefined,
    "aria-describedby": wrong ? why : undefined,
    onFocus: () => setWriting(true),
    // From one of the two to the other, still writing.
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setWriting(false);
    },
  };
  return (
    <span className="ctl-period">
      <input
        {...day}
        id={id}
        aria-label={t("control.from")}
        title={t("control.from")}
        value={draft.from}
        onChange={(e) => put({ ...draft, from: e.target.value })}
      />
      <span className="ctl-period-to" aria-hidden="true">
        –
      </span>
      <input
        {...day}
        aria-label={t("control.to")}
        title={t("control.to")}
        value={draft.to}
        onChange={(e) => put({ ...draft, to: e.target.value })}
      />
      {wrong && (
        <span id={why} role="alert" className="field-error">
          {wrong}
        </span>
      )}
    </span>
  );
}

/** The records of a collection, by title, in order: what a relation's control or rule picks one of. */
export function useRecordChoices(target: string): {
  choices: { id: string; name: string }[];
  loading: boolean;
} {
  const t = useStore((s) => s.t);
  const titleField = useStore((s) => s.dataTypes?.find((d) => d.id === target)?.titleField ?? "");
  const types = useStore((s) => s.dataTypes);
  const lang = useStore((s) => s.settings.language);
  const its = useStore((s) => (target ? s.rows[target] : undefined));
  const rows = its?.rows;
  // All of them: one past the first part could not be picked, and the one chosen was said to be unknown (task 334).
  useEffect(() => {
    if (!target) return;
    if (!rows) void loadRows(target, true);
    else if (its?.left && !its.left.loading) void loadRest(target);
  }, [target]);
  const choices = useMemo(() => {
    const all = (rows ?? []).map((r) => {
      const v = r.values[titleField];
      const row = { ...r, type: r.type ?? target };
      return { id: r.id, title: typeof v === "string" ? v : "", row, titles: its?.titles ?? {} };
    });
    const apart = tellApart(all, types ?? [], [], lang, t);
    return all
      .map(({ id, title }) => ({
        id,
        name: [title || t("page.untitled"), apart.get(id)].filter(Boolean).join(" · "),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, its?.titles, types, lang]);
  return { choices, loading: target !== "" && (!rows || its?.left?.loading === true) };
}

/** An option's choices: the field's options, or the records of the collection a relation points to, by title. */
function OptionPicker({
  id,
  block,
  onValue,
  label,
}: {
  id: string;
  block: ControlBlock;
  onValue: (value: string | null) => void;
  label?: string;
}) {
  const t = useStore((s) => s.t);
  const field = useStore((s) =>
    s.dataTypes?.find((d) => d.id === block.collection)?.fields.find((f) => f.id === block.field),
  );
  const target = field?.type === "relation" ? (field.relation?.target ?? "") : "";
  const records = useRecordChoices(target);
  const choices: { id: string; name: string }[] = target ? records.choices : (field?.options ?? []);
  const value = typeof block.value === "string" ? block.value : "";
  // A value the list does not have (yet, or any longer) stays chosen, said as unknown, until another is picked.
  const known = !value || choices.some((c) => c.id === value);
  return (
    <select
      id={id}
      className="input ctl-input"
      aria-label={label}
      value={value}
      aria-busy={records.loading || undefined}
      onChange={(e) => onValue(e.target.value || null)}
    >
      <option value="">{t("control.all")}</option>
      {!known && (
        <option value={value}>{records.loading ? t("chart.loading") : t("control.unknown")}</option>
      )}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/** A number or a text: kept on Enter or when the box is left; emptied, nothing. */
function Typed({
  id,
  block,
  onValue,
  placeholder,
  label,
}: {
  id: string;
  block: ControlBlock;
  onValue: (value: string | number | null) => void;
  placeholder: string;
  label?: string;
}) {
  const lang = useStore((s) => s.settings.language);
  const saved =
    typeof block.value === "number" ? numberText(block.value, lang) : String(block.value ?? "");
  const [draft, setDraft] = useState(saved);
  // Whether what is in the box is being written, and not kept yet: a value an automation puts then (AU-134) stays out of
  // his way, and his is kept as he leaves the box.
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setDraft(saved);
  }, [saved]);
  const keep = () => {
    typing.current = false;
    const v = draft.trim();
    if (v === saved) return;
    if (!v) return onValue(null);
    if (block.kind === "number") {
      const n = parseNumber(v, lang);
      return controlValueOk("number", n) ? onValue(n as number) : setDraft(saved);
    }
    return controlValueOk("text", v) ? onValue(v) : setDraft(saved);
  };
  return (
    <input
      id={id}
      className="input ctl-input"
      aria-label={label}
      type="text"
      inputMode={block.kind === "number" ? "decimal" : undefined}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        typing.current = true;
        setDraft(e.target.value);
      }}
      onBlur={keep}
      onKeyDown={(e) => {
        if (e.key === "Enter") keep();
        if (e.key === "Escape") {
          typing.current = false;
          setDraft(saved);
        }
      }}
    />
  );
}
