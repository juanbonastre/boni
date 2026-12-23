import { controlsOf, runRowTarget, withPassed } from "@boni/views";
import { type ReactNode, useEffect, useState } from "react";
import type { DataRow, DataType, DataValue } from "../core/agent.ts";
import type { ChartRows } from "../core/api.ts";
import { isDataBlock } from "../core/blocks.ts";
import { titleShown } from "../core/fileName.ts";
import { localeOf } from "../core/format.ts";
import {
  agentApi,
  chartRows,
  errorText,
  loadDataTypes,
  openBlockPanel,
  openRowHere as openRow,
  useEditing,
  useStore,
} from "../store.ts";
import { showValue } from "./DatabaseBlock.tsx";

/**
 * What a click on a number or a chart opens (design audit, decided 2026-10-25): the rows it counts, with its filter and
 * its period, as Notion opens a chart's rows; a bar or a point shows only its own (`drill`). The server picks them
 * with the same engine as the number (packages/views `blockRows`), so the list always adds up to it. A row of the
 * user's opens as its page and a run as what it did; Boni's other records are read only. The block's menu stays on its handle.
 */
export function RowsPanel({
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
  const key = data
    ? JSON.stringify([{ ...data, at: undefined, bg: undefined, color: undefined }, controls])
    : "";
  useEffect(() => {
    if (!data) return;
    setRows(null);
    setError(null);
    const { at: _a, ...b } = data;
    agentApi
      .blockRows(b, drill, controls)
      .then((r) => {
        if ("problems" in r) setError(t("block.problem.title"));
        else setRows(r);
      })
      .catch((e) => setError(errorText(t, e)));
  }, [key, drill]);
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
export function ChartRowsPanel({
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
  const tick = useStore((s) => s.refreshTick + (s.rowTicks[""] ?? 0));
  const [rows, setRows] = useState<ChartRows | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, []);
  useEffect(() => {
    let live = true;
    setError(null);
    chartRows(id, drill, point)
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(errorText(t, e)));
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
      field={type?.roles?.amount}
      group={type?.roles?.category}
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
  const words = (id: string | undefined, v: DataValue | undefined): string => {
    const f = type.fields.find((x) => x.id === id);
    if (!f || v === undefined || v === null || v === "") return "";
    if (f.type === "relation" || f.options) {
      const name = (x: unknown) =>
        f.type === "relation"
          ? titles[String(x)] || t("page.untitled")
          : (f.options?.find((o) => o.id === x)?.name ?? String(x));
      return (Array.isArray(v) ? v : [v]).map(name).join(", ");
    }
    // The amount of a collection of money is euros, a number or not, as everywhere it is added up.
    if (typeof v === "number" && type.roles?.amount === f.id)
      return showValue(f, { amount: v, currency: "EUR" }, locale);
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
              {[words(dateField, r.values[dateField ?? ""]), words(group, r.values[group ?? ""])]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {field && <span className="rows-panel-value">{words(field, r.values[field])}</span>}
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
