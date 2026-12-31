import { controlsOf, currencyOf, runRowTarget, withPassed } from "@boni/views";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { DataRow, DataType } from "../core/agent.ts";
import { isOfCollection } from "../core/anyChart.ts";
import type { ChartRows } from "../core/api.ts";
import { type DataBlock, isDataBlock } from "../core/blocks.ts";
import { showValue } from "../core/cellText.ts";
import { titleShown } from "../core/fileName.ts";
import { localeOf } from "../core/format.ts";
import { madeIn, remade } from "../core/screenReads.ts";
import {
  agentApi,
  chartRows,
  errorText,
  isKept,
  loadDataTypes,
  openBlockPanel,
  openRowHere as openRow,
  orKept,
  type Panel,
  sayFromCopy,
  useEditing,
  useStore,
} from "../store.ts";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

/** What it lists, among what is shown from this device's copy (`fromCopy`). */
const FROM = "blocks:panel";

/** The rows a panel lists, a block's or a chart point's: the same in the side panel and in the phone's sheet. */
export function RowsOfPanel({ panel }: { panel: Extract<Panel, { kind: "rows" | "chartRows" }> }) {
  const key = `${panel.id}:${panel.drill ?? ""}`;
  return panel.kind === "rows" ? (
    <RowsPanel key={`${key}:${JSON.stringify(panel.values ?? null)}`} {...panel} />
  ) : (
    <ChartRowsPanel key={`${key}:${panel.point}`} {...panel} />
  );
}

/**
 * What a click on a number or a chart opens (design audit, decided 2026-10-25): the rows it counts, with its filter and
 * its period, as Notion opens a chart's rows; a bar or a point shows only its own (`drill`). The server picks them
 * with the same engine as the number (packages/views `blockRows`), so the list always adds up to it. A row of the
 * user's opens as its page and a run as what it did; Boni's other records are read only. The block's menu stays on its handle.
 */
function RowsPanel({
  id,
  drill,
  label,
  values,
}: {
  id: string;
  drill?: string;
  label?: string;
  /** The page's values to count with (a figure of the chat's answer, §4.6 point 7); none, the page's now. */
  values?: Record<string, string | number>;
}) {
  const t = useStore((s) => s.t);
  const doc = useEditing();
  const types = useStore((s) => s.dataTypes);
  const block = doc?.spec.blocks.find((b) => b.id === id);
  const data = block && isDataBlock(block) ? block : null;
  const type = types?.find((x) => x.id === data?.collection);
  const [rows, setRows] = useState<{
    rows: DataRow[];
    total: number;
    titles: Record<string, string>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, []);
  // Asked again when what it counts changes (not its look).
  // The page's values are part of what it counts (D-59).
  const blocks = doc?.spec.blocks ?? [];
  const controls = controlsOf(
    values
      ? withPassed(
          blocks,
          Object.fromEntries(controlsOf(blocks).map((c) => [c.id, values[c.id] ?? null])),
        ).blocks
      : blocks,
  );
  const asked = useRef(0);
  const ask = (block: DataBlock, a = agentApi) => {
    const { at: _a, ...b } = block;
    return a.blockRows(b, drill, controls);
  };
  // The list goes on adding up to its figure when that moves by itself (task 279).
  const made = useOnScreen(async () => {
    const n = asked.current;
    const r = data && (await ask(data));
    if (!r || n !== asked.current) return;
    putQuietly(() => put(r));
  });
  const put = (r: Awaited<ReturnType<typeof ask>>) => {
    remade(made.current, ["rows"], new Map(r.made ? [["rows", r.made]] : []));
    const gone = "problems" in r;
    setRows(gone ? null : r);
    setError(gone ? t("block.problem.title") : null);
  };
  const key = data
    ? JSON.stringify([{ ...data, at: undefined, bg: undefined, color: undefined }, controls])
    : "";
  // What came from this device's copy is asked again when the server is back, which refreshes the numbers too.
  const tick = useStore((s) => s.refreshTick);
  const shown = useRef("");
  useEffect(() => {
    const now = JSON.stringify([key, drill]);
    if (!data || (shown.current === now && !isKept(FROM))) return;
    if (shown.current !== now) setRows(null);
    shown.current = now;
    setError(null);
    made.current.clear();
    const n = ++asked.current;
    // Shown while the server's came (DT-52): with an error instead, it is not what there is.
    let meanwhile = false;
    orKept(
      FROM,
      (a) => ask(data, a),
      (kept) => {
        if (n !== asked.current) return;
        meanwhile = true;
        put(kept);
      },
    )
      .finally(() => shown.current === "" && sayFromCopy(FROM, null))
      .then((r) => n === asked.current && put(r))
      .catch((e) => {
        if (n !== asked.current) return;
        if (meanwhile) setRows(null);
        setError(errorText(t, e));
      });
  }, [key, drill, tick]);
  useEffect(
    () => () => {
      shown.current = "";
      sayFromCopy(FROM, null);
    },
    [],
  );
  if (!data) return <p className="muted panel-body">{t("block.panel.gone")}</p>;
  return (
    <Rows
      type={type}
      label={label}
      rows={rows}
      error={error}
      retry={
        <button type="button" className="btn small" onClick={() => openBlockPanel(id)}>
          {t("block.problem.fix")}
        </button>
      }
      field={data.measure && data.measure !== "count" ? data.field : undefined}
      group={data.groupBy && !data.groupBy.startsWith("@") ? data.groupBy : undefined}
      date={data.date}
    />
  );
}

/** What one point of a chart's detail counts (problem 459): the movements, as a block's rows are listed. */
function ChartRowsPanel({
  id,
  drill,
  point,
  label,
}: {
  id: string;
  drill: string | null;
  point: string;
  label: string;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  // Of a collection's chart, the column it adds up and the day it goes by; of the money's, the ones of an expense.
  const spec = useStore((s) => s.chartSpecs.find((c) => c.id === id));
  const own = spec && isOfCollection(spec) ? spec : null;
  const tick = useStore((s) => s.refreshTick + (s.rowTicks[""] ?? 0));
  const [rows, setRows] = useState<ChartRows | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, []);
  const asked = useRef(0);
  const busy = useRef(false);
  const put = (r: ChartRows) => {
    const m = madeIn(r);
    remade(made.current, ["rows"], new Map(m ? [["rows", m]] : []));
    setRows(r);
    setError(null);
  };
  const made = useOnScreen(async () => {
    if (busy.current) return;
    const n = asked.current;
    const r = await chartRows(id, drill, point);
    if (n === asked.current) putQuietly(() => put(r));
  });
  useEffect(() => {
    let live = true;
    asked.current++;
    busy.current = true;
    setError(null);
    const its =
      <T,>(then: (x: T) => void) =>
      (x: T) => {
        if (!live) return;
        busy.current = false;
        then(x);
      };
    chartRows(id, drill, point).then(
      its(put),
      its((e) => setError(errorText(t, e))),
    );
    return () => {
      live = false;
    };
  }, [id, drill, point, tick, again]);
  const type = types?.find((x) => x.id === rows?.type);
  return (
    <Rows
      type={type}
      label={label}
      rows={rows}
      error={error}
      retry={
        <button type="button" className="btn small" onClick={() => setAgain(again + 1)}>
          {t("load.again")}
        </button>
      }
      field={own ? own.measure.split(":")[1] : type?.roles?.amount}
      group={
        own ? [own.x, own.split].find((d) => d && d.field !== "date")?.field : type?.roles?.category
      }
      {...(own?.date ? { date: own.date } : {})}
    />
  );
}

/** The panel's body: what is listed, how many, and the rows; or that they are coming, or why they are not here. */
function Rows({
  type,
  label,
  rows,
  error,
  retry,
  field,
  group,
  date,
}: {
  type: DataType | undefined;
  label?: string;
  rows: { rows: DataRow[]; total: number; titles: Record<string, string> } | null;
  error: string | null;
  retry: ReactNode;
  field?: string;
  group?: string;
  date?: string;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  return (
    <div className="panel-body rows-panel">
      {type && (
        <p className="rows-panel-count">
          {type.name}
          {label ? ` · ${label}` : ""}
          {rows ? ` · ${t("rows.count", { n: rows.total })}` : ""}
        </p>
      )}
      {error && (
        <p className="form-error">
          {error} {retry}
        </p>
      )}
      {!rows && !error && <p className="muted">{t("chart.loading")}</p>}
      {rows && type && (
        <RowList
          type={type}
          rows={rows.rows}
          titles={rows.titles}
          field={field}
          group={group}
          date={date}
          locale={locale}
        />
      )}
      {rows && rows.total > rows.rows.length && (
        <p className="muted small">{t("rows.more", { n: rows.rows.length })}</p>
      )}
    </div>
  );
}

/** The rows, each by its title, with its day, the group it falls in by name and its amount, as the app writes them. */
function RowList({
  type,
  rows,
  titles,
  field,
  group,
  date,
  locale,
}: {
  type: DataType;
  rows: DataRow[];
  /** The titles of what their relations point to. */
  titles: Record<string, string>;
  field?: string;
  group?: string;
  date?: string;
  locale: string;
}) {
  const t = useStore((s) => s.t);
  const dateField =
    date ??
    type.roles?.date ??
    type.roles?.start ??
    type.fields.find((f) => f.type === "date" || f.type === "datetime")?.id;
  const words = (id: string | undefined, all: DataRow["values"]): string => {
    const v = all[id ?? ""];
    const f = type.fields.find((x) => x.id === id);
    if (!f || v === undefined || v === null || v === "") return "";
    if (f.type === "relation" || f.options) {
      const name = (x: unknown) =>
        f.type === "relation"
          ? titles[String(x)] || t("page.untitled")
          : (f.options?.find((o) => o.id === x)?.name ?? String(x));
      return (Array.isArray(v) ? v : [v]).map(name).join(", ");
    }
    // The amount of a collection of money is money, a number or not, as everywhere it is added up.
    if (typeof v === "number" && type.roles?.amount === f.id)
      return showValue(f, { amount: v, currency: currencyOf(type.fields, all, v) }, locale);
    return showValue(f, v, locale);
  };
  if (!rows.length) return <p className="muted">{t("rows.none")}</p>;
  return (
    <ul className="rows-panel-list">
      {rows.map((r) => {
        const inner = (
          <>
            <span className="rows-panel-title">
              {titleShown(type, String(r.values[type.titleField] ?? "")) || t("page.untitled")}
            </span>
            <span className="muted small rows-panel-sub">
              {[words(dateField, r.values), words(group, r.values)].filter(Boolean).join(" · ")}
            </span>
            {field && <span className="rows-panel-value">{words(field, r.values)}</span>}
          </>
        );
        return (
          <li key={r.id}>
            {type.system && !runRowTarget(r.id) ? (
              <div className="rows-panel-row">{inner}</div>
            ) : (
              <button
                type="button"
                className="rows-panel-row"
                onClick={() => void openRow(type.id, r.id)}
              >
                {inner}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
