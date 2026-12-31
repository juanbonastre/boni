import type { ChartStyle } from "@boni/views";
import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { isOfCollection } from "../core/anyChart.ts";
import * as M from "../core/chartMath.ts";
import { type ChartState, emptyState, isChartGone } from "../core/charts.ts";
import type { ChartData } from "../core/contract.ts";
import { dayOfInstant, hourOf, moment } from "../core/format.ts";
import { toneOf } from "../core/palette.ts";
import { madeIn, remade } from "../core/screenReads.ts";
import type { T } from "../i18n.ts";
import { charts, openChartRows, setChartDrill, showChart, useStore } from "../store.ts";
import { CardControls } from "./CardControls.tsx";
import { ACCENT, Chart, seriesColors } from "./Chart.tsx";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

/**
 * A chart card that loads its own data (the home screen, a chart on its own, a desktop widget). Its controls show
 * when the pointer is over it; while the chart is being edited in the side panel it shows the editor's preview.
 */
export function ChartCard({
  chartId,
  compact = false,
  focused = false,
  bare = false,
  className,
  widgetMenu,
}: {
  chartId: string;
  compact?: boolean;
  /** The chart on its own (the main area): no "open" control. */
  focused?: boolean;
  /** Without the card's own controls and its way back (the phone has them outside the card). */
  bare?: boolean;
  className?: string;
  widgetMenu?: (close: () => void) => ReactNode;
}) {
  const spec = useStore((s) => s.chartSpecs.find((c) => c.id === chartId));
  const preview = useStore((s) => (s.editPreview?.id === chartId ? s.editPreview.state : null));
  const draft = useStore((s) =>
    s.panel?.kind === "edit" && !s.panel.isNew && s.panel.spec.id === chartId ? s.panel.spec : null,
  );
  const editing = draft != null;
  // The chart on its own keeps its detail in the store (Back leaves it); a card elsewhere keeps its own.
  const [ownDrill, setOwnDrill] = useState<string | null>(null);
  const viewDrill = useStore((s) =>
    s.view.kind === "chart" && s.view.id === chartId ? (s.view.drill ?? null) : null,
  );
  const drill = focused ? viewDrill : ownDrill;
  const setDrill = focused ? setChartDrill : setOwnDrill;
  const state = useChartData(chartId, drill);
  const [controlsOpen, setControlsOpen] = useState(false);

  return (
    <ChartCardContent
      title={(draft ?? spec)?.title ?? state.data?.title ?? ""}
      color={(draft ?? spec)?.color}
      style={(draft ?? spec)?.style}
      state={preview ?? state}
      compact={compact}
      className={`${className ?? ""}${editing ? " editing" : ""}${controlsOpen ? " controls-open" : ""}`}
      onTitle={!compact && !focused ? () => showChart(chartId) : undefined}
      rowsOfEach={!!spec && isOfCollection(spec)}
      onDrill={preview ? undefined : (key) => setDrill(key)}
      onBack={drill && !preview && !bare ? () => setDrill(null) : undefined}
      onRows={
        preview || widgetMenu
          ? undefined
          : (point, label) => openChartRows(chartId, drill, point, label)
      }
      controls={
        spec && !editing && !bare ? (
          <CardControls
            spec={spec}
            compact={compact}
            focused={focused}
            onOpenChange={setControlsOpen}
            widgetMenu={widgetMenu}
          />
        ) : null
      }
    />
  );
}

/** A chart's data: the device's last copy at once, then the server's (one request per chart per refresh). */
export function useChartData(chartId: string, drill: string | null = null): ChartState {
  // Which rows a chart reads only the server knows: any row edited here asks for it again.
  const tick = useStore((s) => s.refreshTick + (s.rowTicks[""] ?? 0));
  const [state, setState] = useState<ChartState>(emptyState());
  const asked = useRef(0);
  const busy = useRef(false);
  // The device's copy too says what it was made of: a chart the server did not give comes as something changes.
  const said = (data: unknown) => {
    const m = madeIn(data);
    remade(made.current, ["chart"], new Map(m ? [["chart", m]] : []));
  };
  const put = (s: ChartState) => {
    said(s.data);
    setState(s);
  };
  // What changes elsewhere in the rows it counts moves it by itself (task 279).
  const made = useOnScreen(async () => {
    if (busy.current) return;
    const n = asked.current;
    const s = await charts.newer(chartId, drill, made.current.get("chart")?.version ?? 0);
    if (n === asked.current) putQuietly(() => put(s));
  });

  useEffect(() => {
    let live = true;
    asked.current++;
    busy.current = true;
    // The last saved answer at once, then the server's (shared with every other card of this chart).
    void charts.cached(chartId, drill).then((data) => {
      if (live && data)
        setState((s) => (s.data && s.data.drill === drill ? s : { ...emptyState(data) }));
    });
    void charts.load(chartId, drill, tick).then((s) => {
      if (!live) return;
      busy.current = false;
      put(s);
    });
    return () => {
      live = false;
    };
  }, [chartId, drill, tick]);
  return state;
}

/** The card body without loading (a new chart's preview passes its own state). */
export function ChartCardContent({
  title,
  color,
  style,
  state,
  compact = false,
  className,
  onTitle,
  titleHint,
  onDrill,
  onRows,
  rowsOfEach = false,
  onBack,
  controls,
}: {
  title: string;
  color?: string | null;
  style?: ChartStyle;
  state: ChartState;
  compact?: boolean;
  className?: string;
  onTitle?: () => void;
  /** What its title does, when that is not to open the chart. */
  titleHint?: string;
  onDrill?: (key: string) => void;
  /** Each of its points opens its rows, with no detail in between: a chart of a collection. */
  rowsOfEach?: boolean;
  /** In the detail of a point, one of its own: what it counts. */
  onRows?: (key: string, label: string) => void;
  onBack?: () => void;
  controls?: ReactNode;
}) {
  const t = useStore((s) => s.t);
  const data = state.data;
  const sub = data?.subtitle ?? (state.loading ? t("chart.loading") : "");
  // Older than what the server would say now: why, and since when its numbers are.
  const old = !data
    ? null
    : state.error === "timeout"
      ? "chart.timeout"
      : state.offline
        ? "chart.offline"
        : state.error
          ? "chart.failed"
          : data.stale
            ? "chart.stale"
            : null;
  const name = title || data?.title || "";
  return (
    <section
      className={`card chart-card${compact ? " compact" : ""}${className ? ` ${className}` : ""}`}
      aria-label={name}
    >
      <header className="card-head">
        {onBack && (
          <button
            type="button"
            className="icon-btn"
            onClick={onBack}
            title={t("chart.back")}
            aria-label={t("chart.back")}
          >
            <ChevronLeft size={16} strokeWidth={1.8} />
          </button>
        )}
        <span className="card-dot" style={{ background: toneOf(color) ?? ACCENT }} />
        <div className="card-titles">
          {onTitle ? (
            <button type="button" className="card-title link" title={titleHint} onClick={onTitle}>
              {name}
            </button>
          ) : (
            <h3 className="card-title">{name}</h3>
          )}
          {sub && <div className="card-sub">{sub}</div>}
        </div>
        {controls}
        {data && data.total != null && data.kind !== "number" && <Total data={data} />}
      </header>
      <div className="card-chart">
        {data ? (
          <Chart
            data={data}
            color={color}
            style={style}
            compact={compact}
            onSelect={
              data.drilldown && onDrill
                ? (p) => onDrill(p.key)
                : (data.drill || rowsOfEach) && onRows
                  ? (p) => onRows(p.key, p.label)
                  : undefined
            }
          />
        ) : (
          <div className="card-empty muted">
            {state.error === "offline"
              ? t("chart.offlineNoData")
              : state.error === "timeout"
                ? t("chart.timeoutNoData")
                : state.error === "not-configured"
                  ? t("chart.notConfigured")
                  : state.error === "gone"
                    ? t("chart.gone")
                    : isChartGone(state.error)
                      ? t(`chart.${state.error}`)
                      : state.error === "signed-out"
                        ? t("account.ended")
                        : state.error === "failed"
                          ? t("error.server")
                          : (state.error ?? t("chart.loading"))}
          </div>
        )}
      </div>
      {data && <Legend data={data} color={color} compact={compact} />}
      {data && old && (
        <div className="card-note" title={t(old)}>
          <span className="ring" />
          <span>
            <span className="why">{t(old)} · </span>
            <span className="of">{dataOf(t, data)}</span>
          </span>
        </div>
      )}
    </section>
  );
}

/** «datos de hoy, 14:30», «datos del 23 dic, 14:30»: when the server made them. */
function dataOf(t: T, data: ChartData): string {
  const at = Date.parse(data.computed_at);
  if (Number.isNaN(at)) return t("chart.ofLast");
  const today = dayOfInstant(at) === dayOfInstant(Date.now());
  return today ? t("chart.ofToday", { hour: hourOf(at) }) : t("chart.ofDay", { when: moment(at) });
}

function Total({ data }: { data: ChartData }) {
  const t = useStore((s) => s.t);
  const delta = data.delta_pct;
  const good = M.goodNews(data);
  return (
    <div className="card-total">
      <div className="card-total-value">{M.formatAuto(data.total ?? 0, data.unit ?? "EUR")}</div>
      {delta != null ? (
        <div className={`card-total-delta ${good === null ? "" : good ? "good" : "bad"}`}>
          {M.percent(delta)}
        </div>
      ) : (
        <div className="card-total-hint">
          {data.whole || data.kind === "hbar" || data.kind === "donut"
            ? t("chart.total")
            : t("chart.inPeriod")}
        </div>
      )}
    </div>
  );
}

/** Names of the series (split values, compared period) with their colours; nothing for one series or a donut. */
function Legend({
  data,
  color,
  compact,
}: {
  data: ChartData;
  color?: string | null;
  compact: boolean;
}) {
  if (data.series.length < 2 || ["donut", "number", "table"].includes(data.kind)) return null;
  const colors = seriesColors(data, toneOf(color) ?? ACCENT);
  return (
    <div className={`legend${compact ? " compact" : ""}`}>
      {data.series.map((s, i) => (
        <span key={i} className="legend-item">
          <span className="dot" style={{ background: colors[i] }} />
          {s.role === "main" ? data.title : s.name}
        </span>
      ))}
    </div>
  );
}
