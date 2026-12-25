/**
 * What an automation showed in a page's block («Mostrar en un bloque», docs/automatizaciones.md AU-134): painted by code
 * over the block's own data, or under a text's words, with which automation gave it and when, and «Quitar», which gives
 * the block back its own. Its values are plain text: what a model wrote is never HTML, Markdown or a link (A-01).
 */
import {
  type BlockShown,
  type ControlBlock,
  controlsOf,
  feedOf,
  feedsOf,
  heldValue,
  type PageBlock,
  SHOWN_LIMITS,
  shownAs,
  shownIsOld,
} from "@boni/views";
import { Workflow, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cellWords, fieldWords, numbersOf, unfedWords, unitOf } from "../automations/pageWords.ts";
import { whenWords } from "../automations/runWords.ts";
import { ApiError, OfflineError, TimeoutError } from "../core/api.ts";
import type { DataBlock } from "../core/blocks.ts";
import { deviceZone } from "../core/clock.ts";
import type { FeedProblem, PageShown } from "../core/pageLinks.ts";
import { PALETTE } from "../core/palette.ts";
import { remade } from "../core/screenReads.ts";
import { host } from "../host.ts";
import {
  agentApi,
  errorText,
  isNote,
  openBlockPanel,
  pageStored,
  showAutomation,
  toast,
  useStore,
} from "../store.ts";
import { ChartCardContent } from "./ChartCard.tsx";
import { BarList, Kpi } from "./Dash.tsx";
import { HEIGHTS } from "./DataBlockView.tsx";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

const NOTHING: PageShown = { shown: [], names: {} };
/** Events that come together (each step of a run) are one request. */
const SETTLE_MS = 250;

/** The results on a page's blocks, by block, and how one is put away. */
export interface PageResults {
  of: ReadonlyMap<string, BlockShown>;
  names: Readonly<Record<string, string>>;
  /** Why each block that takes its data from an automation got none now (AU-135), by its id. */
  problems: ReadonlyMap<string, FeedProblem>;
  /** What feeds its blocks is being asked. */
  feeding: boolean;
  drop: (shown: BlockShown) => void;
}

/**
 * What the automations showed in this page: asked when it opens, after one of its buttons, when a run ends (the
 * computer's app hears of it) and when the window comes back and the one question it asks says that some result changed
 * (`catchUp`, A-15). Without the server the page shows its own data. With a block that takes its data from an automation
 * (AU-135), what feeds it is run too, only to read, then and as a control or the data changes: a page with none asks
 * nothing of that.
 */
export function usePageShown(page: string, blocks: readonly PageBlock[]): PageResults {
  const tick = useStore((s) => s.shownTick);
  const takes = !isNote(page) && blocks.some((b) => shownAs(b) !== null);
  const [got, setGot] = useState<{ page: string } & PageShown>({ page, ...NOTHING });
  const asked = useRef(0);
  const { problems, feeding } = usePageFeeds(page, blocks, (r) => {
    asked.current++;
    setGot({ page, ...r });
  });
  useEffect(() => {
    if (!takes) return;
    // Also with fed blocks: what a step showed is painted without waiting for what feeds the others, which may take long.
    const n = ++asked.current;
    agentApi
      .pageShown(page)
      .then((r) => n === asked.current && setGot({ page, ...r }))
      .catch(() => {
        // Out of reach, or not his own device: what was painted stays.
      });
  }, [page, takes, tick]);
  useEffect(() => {
    if (!takes) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = host.onEvent((e) => {
      if (e.type !== "run" || e.state === "running" || e.state === "queued") return;
      clearTimeout(timer);
      timer = setTimeout(
        () => useStore.setState((s) => ({ shownTick: s.shownTick + 1 })),
        SETTLE_MS,
      );
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [takes]);
  const drop = useCallback(
    (shown: BlockShown) => {
      const without = (all: BlockShown[]) => all.filter((s) => s.block !== shown.block);
      // An answer on its way from before does not bring it back.
      asked.current++;
      setGot((g) => ({ ...g, shown: without(g.shown) }));
      agentApi.dropPageShown(page, shown.block).catch((e) => {
        toast(errorText(useStore.getState().t, e));
        // Still the server's: back where it was, also without a connection.
        setGot((g) => (g.page === page ? { ...g, shown: [...without(g.shown), shown] } : g));
      });
    },
    [page],
  );
  return useMemo(() => {
    const here = got.page === page ? got : NOTHING;
    const by = new Map(blocks.map((b) => [b.id, b]));
    // One of a block that shows something else since, or takes its data from another place, waits for the new one.
    const its = (s: BlockShown) => {
      const b = by.get(s.block);
      const from = b && feedOf(b)?.flow;
      return !!b && shownAs(b) === s.content.as && (s.run ? !from : from === s.automation);
    };
    return {
      of: new Map(here.shown.filter(its).map((s) => [s.block, s])),
      names: here.names,
      problems,
      feeding,
      drop,
    };
  }, [got, page, blocks, problems, feeding, drop]);
}

const NO_PROBLEMS: ReadonlyMap<string, FeedProblem> = new Map();
/** Changes that come together (a number being typed) are one request. */
const FEED_MS = 250;
/**
 * What feeds the page's blocks, asked as the page opens, and again when a control, the data or the block's own choice
 * changes. The server reads the page as it has it, so what he changed is stored first; one is asked at a time. What changes
 * elsewhere in the collections its automation reads feeds a block again, that one alone, with the last it had until then
 * and nothing that says it waits (task 279).
 */
function usePageFeeds(
  page: string,
  blocks: readonly PageBlock[],
  put: (r: PageShown) => void,
): { problems: ReadonlyMap<string, FeedProblem>; feeding: boolean } {
  const key = useMemo(() => {
    const fed = isNote(page) ? [] : feedsOf(blocks);
    if (!fed.length) return "";
    const passed = fed.map(({ block, feed }) => [block.id, block.type, feed]);
    return JSON.stringify([page, passed, heldNow(controlsOf(blocks))]);
  }, [page, blocks]);
  const feeds = key !== "";
  const ticks = useStore((s) =>
    feeds ? Object.values(s.rowTicks).reduce((n, x) => n + x, s.refreshTick + s.shownTick) : 0,
  );
  const [state, setState] = useState({ problems: NO_PROBLEMS, feeding: false });
  const last = useRef<Promise<void>>(Promise.resolve());
  const opened = useRef("");
  const asked = useRef(0);
  const busy = useRef(false);
  const made = useOnScreen(async (parts) => {
    if (busy.current) return;
    const n = asked.current;
    const r = await agentApi.feedPage(page, parts);
    if (n !== asked.current) return;
    // Out of time, or the page was being saved: what it had stays, and it is asked again.
    const its = r.problems.filter((p) => parts.includes(p.block));
    if (its.some((p) => p.error === "late")) throw new Error("late");
    putQuietly(() => {
      put(r);
      setState((s) => ({
        ...s,
        problems: new Map([
          ...[...s.problems].filter(([id]) => !parts.includes(id)),
          ...its.map((p) => [p.block, p] as const),
        ]),
      }));
    });
    remade(made.current, parts, r.made);
  });
  useEffect(() => {
    asked.current++;
    busy.current = !!key;
    if (!key) {
      made.current.clear();
      return setState({ problems: NO_PROBLEMS, feeding: false });
    }
    let live = true;
    const ids = feedsOf(blocks).map((f) => f.block.id);
    const ask = async () => {
      if (!live) return;
      let problems: FeedProblem[];
      try {
        const stored = await pageStored(page);
        // Not kept by the server: offline says so itself, and one refused would be fed by what it held before.
        const fed = stored ? await agentApi.feedPage(page) : null;
        const r = fed ?? (await agentApi.pageShown(page));
        if (!live) return;
        put(r);
        made.current = fed?.made ?? new Map();
        problems = fed?.problems ?? ids.map((block) => ({ block, error: "unsaved" }));
      } catch (e) {
        problems = ids.map((block) => ({ block, error: whyUnfed(e) }));
      }
      if (!live) return;
      busy.current = false;
      setState({ problems: new Map(problems.map((p) => [p.block, p])), feeding: false });
    };
    setState((s) => ({ ...s, feeding: true }));
    const timer = setTimeout(
      () => {
        last.current = last.current.then(ask);
      },
      opened.current === page ? FEED_MS : 0,
    );
    opened.current = page;
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, ticks]);
  return state;
}
const whyUnfed = (e: unknown): string =>
  e instanceof TimeoutError
    ? "late"
    : e instanceof OfflineError
      ? "offline"
      : e instanceof ApiError && e.status === 403
        ? "personal"
        : "failed";

/** What the page's controls hold now, by control. */
const heldNow = (controls: readonly ControlBlock[]): Record<string, string | number> =>
  Object.fromEntries(
    controls.flatMap((c) => {
      const v = heldValue(c);
      return v === undefined ? [] : [[c.id, v] as const];
    }),
  );

/** Why a block got no data from its automation now, in the reader's words. */
function UnfedNote({ block, problem }: { block: string; problem: FeedProblem }) {
  const t = useStore((s) => s.t);
  const open = useStore((s) => s.panel?.kind === "block" && s.panel.id === block);
  // What a choice of the block's panel puts right; the rest comes back by itself.
  const his = !["late", "offline", "personal", "unsaved", "failed", "many"].includes(problem.error);
  return (
    <p className="blk-unfed small" role="note">
      <span>{unfedWords(t, problem)}</span>
      {his && !open && (
        <button type="button" className="link-btn" onClick={() => openBlockPanel(block)}>
          {t("block.problem.fix")}
        </button>
      )}
    </p>
  );
}

/** A block that takes its data from an automation and has none to show yet: what it is, and why it has none. */
export function UnfedView({
  block,
  title,
  results,
}: {
  block: string;
  title: string;
  results: PageResults;
}) {
  const t = useStore((s) => s.t);
  const problem = results.problems.get(block);
  return (
    <div className="blk-shown">
      <h2 className="dash-h2">{title}</h2>
      {problem && !results.feeding ? (
        <UnfedNote block={block} problem={problem} />
      ) : (
        <p className="muted small">{t("chart.loading")}</p>
      )}
    </div>
  );
}

/** One result over its block: what it holds, and under it who gave it, when, and «Quitar». */
export function BlockShownView({
  block,
  shown,
  title,
  results,
  blocks,
}: {
  block: PageBlock;
  shown: BlockShown;
  /** The block's name, over a chart, a number and a table. */
  title: string;
  results: PageResults;
  blocks: readonly PageBlock[];
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const zone = useMemo(deviceZone, []);
  // One its automation feeds is asked again by itself: with other values only while that fails, which is said.
  const fed = !shown.run;
  const problem = fed && !results.feeding ? results.problems.get(block.id) : undefined;
  const old = (!fed || !!problem) && shownIsOld(shown, heldNow(controlsOf(blocks)));
  const name = results.names[shown.automation];
  const came = "came" in shown.content ? shown.content.came : undefined;
  const root = useRef<HTMLDivElement>(null);
  const when = whenWords(t, lang, zone, shown.at, Date.now());
  return (
    <div
      className={`blk-shown as-${shown.content.as}${old ? " old" : ""}`}
      ref={root}
      data-shown={shown.run}
    >
      <Content block={block} shown={shown} title={title} />
      <p className="blk-shown-foot small muted">
        <Workflow size={13} strokeWidth={1.8} aria-hidden="true" />
        {name ? (
          <button
            type="button"
            className="link-btn"
            title={t("button.start.see")}
            onClick={() => showAutomation(shown.automation, fed ? {} : { run: shown.run })}
          >
            {name}
          </button>
        ) : (
          <span>{t("shown.gone")}</span>
        )}
        <span>{when}</span>
        {came !== undefined && (
          <span className="blk-shown-more">
            {t("shown.part", { n: SHOWN_LIMITS.rows, all: came })}
          </span>
        )}
        {old && <span className="blk-shown-more old">{t("shown.old")}</span>}
        {!fed && (
          <button
            type="button"
            className="icon-btn tiny"
            title={t("shown.drop")}
            aria-label={`${t("shown.drop")}: ${title}`}
            onClick={() => {
              // The button goes with the result: the focus stays in its block.
              const blk = root.current?.closest(".blk");
              results.drop(shown);
              requestAnimationFrame(() =>
                (
                  blk?.querySelector<HTMLElement>(".blk-input") ??
                  blk?.querySelector<HTMLElement>(".blk-handle button")
                )?.focus(),
              );
            }}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
        )}
      </p>
      {problem && <UnfedNote block={block.id} problem={problem} />}
    </div>
  );
}

function Content({ block, shown, title }: { block: PageBlock; shown: BlockShown; title: string }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const zone = useMemo(deviceZone, []);
  const c = shown.content;
  if (c.as === "text")
    return c.text ? (
      <div className="blk-shown-text">{c.text}</div>
    ) : (
      <p className="muted small">{t("shown.empty")}</p>
    );
  if (c.as === "number")
    return (
      <Kpi
        label={title}
        value={c.value === null ? "—" : numbersOf([c.value], c.of)(c.value)}
        note={c.value === null ? t("shown.empty") : c.of && fieldWords(t, c.of)}
      />
    );
  if (c.as === "table") {
    if (!c.rows.length)
      return (
        <>
          <h2 className="dash-h2">{title}</h2>
          <p className="muted small">{t("shown.empty")}</p>
        </>
      );
    return (
      <>
        <h2 className="dash-h2">{title}</h2>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard scrolls it */}
        <section className="blk-shown-table" tabIndex={0} aria-label={title}>
          <table>
            <thead>
              <tr>
                {c.columns.map((f, j) => (
                  <th
                    key={f.key}
                    scope="col"
                    className={c.rows.some((r) => typeof r[j] === "number") ? "num" : undefined}
                  >
                    {fieldWords(t, f)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.rows.map((r, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the result
                <tr key={i}>
                  {c.columns.map((f, j) => (
                    <td key={f.key} className={typeof r[j] === "number" ? "num" : undefined}>
                      {cellWords(t, lang, zone, f, r[j] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </>
    );
  }
  // Two points may be called the same: a point is its place in the result.
  const points = c.points.map((p, i) => ({
    key: String(i),
    label: cellWords(t, lang, zone, c.label, p.label) || t("shown.unnamed"),
    value: p.value,
  }));
  const values = c.value ? fieldWords(t, c.value) : title;
  if (block.type === "bars")
    return (
      <div className="data-blk-bars">
        <h2 className="dash-h2">{title}</h2>
        <BarList
          rows={points.map((p) => ({ key: p.key, label: p.label, values: [p.value] }))}
          series={[{ name: values, color: "var(--accent)" }]}
          format={numbersOf(
            points.map((p) => p.value),
            c.value,
          )}
          empty={t("chart.empty")}
        />
      </div>
    );
  const graph = block as DataBlock;
  const color = PALETTE.find((x) => x.name === graph.color)?.hex ?? null;
  return (
    <div className="data-blk-chart" style={{ height: HEIGHTS[graph.at?.h ?? "m"] }}>
      <ChartCardContent
        title={title}
        color={color}
        style={{ labels: points.length <= 12, reference: "none" }}
        state={{
          data: {
            chart_id: block.id,
            title,
            subtitle: values === title ? null : values,
            kind: graph.shape ?? "bar",
            unit: unitOf(c.value),
            series: [{ name: values, points }],
            // The sum of averages, or of the least of each, says nothing.
            total:
              (c.value?.measure && !["sum", "count"].includes(c.value.measure)) ||
              // Nor that of amounts in several currencies.
              (c.value?.type === "money" && c.value.measure !== "count" && !c.value.unit)
                ? null
                : points.reduce((n, p) => n + p.value, 0),
            whole: true,
            computed_at: new Date(shown.at).toISOString(),
          },
          loading: false,
          offline: false,
          error: null,
        }}
      />
    </div>
  );
}
