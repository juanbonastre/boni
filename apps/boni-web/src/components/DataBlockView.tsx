import {
  type BlockProblem,
  type ControlBlock,
  heldValue,
  kindOf,
  MAX_DATA_BLOCKS,
  notChosen,
  refOf,
} from "@boni/views";
import { useEffect, useRef, useState } from "react";
import { ApiError, NotHereError, OfflineError, TimeoutError } from "../core/api.ts";
import type { BlockResult, DataBlock } from "../core/blocks.ts";
import * as M from "../core/chartMath.ts";
import type { ChartData } from "../core/contract.ts";
import { blockTitle, isOwnType, pointLabel } from "../core/ownNames.ts";
import { PALETTE } from "../core/palette.ts";
import { remade } from "../core/screenReads.ts";
import { catText, type T } from "../i18n.ts";
import {
  agentApi,
  openBlockPanel,
  openRowsPanel,
  orKept,
  sayFromCopy,
  useStore,
} from "../store.ts";
import { ChartCardContent } from "./ChartCard.tsx";
import { BarList, Kpi } from "./Dash.tsx";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

/**
 * A page's data blocks (the block catalogue's number, bar list and chart), computed by the server from the user's
 * collections. They are asked for together, again when one changes, when a row they read is edited here and whenever
 * the app refreshes (a capture saved, the window back in front); and only those it changes when it is edited elsewhere,
 * with nothing on the screen that says they are waiting (task 279). A block whose settings are not valid says so; it never
 * shows another chart.
 * A click on a bar or a chart's point lists the rows it counts (`openRowsPanel`; a click on the block, all of them, as
 * its title does, which the keyboard and a screen reader reach: task 242).
 */

/** Why a block has no numbers: `many`, past the ones a page computes; `failed`, the server did not take them; `not-here`,
 * the server is not reached and its collection is not on this device. */
type Failure = "offline" | "not-here" | "timeout" | "personal" | "many" | "failed" | null;
type Shown = ReturnType<typeof useStore.getState>;

/** How often the rows a block reads changed here: its collection's, and those it is grouped by (their names). */
function readTick(s: Pick<Shown, "rowTicks" | "dataTypes">, b: DataBlock): number {
  const by = s.dataTypes?.find((d) => d.id === b.collection)?.fields.find((f) => f.id === b.groupBy)
    ?.relation?.target;
  return (s.rowTicks[b.collection] ?? 0) + (by ? (s.rowTicks[by] ?? 0) : 0);
}

/**
 * The page's data blocks' results, by block id, computed with what the page's controls hold (D-59). `pending` while
 * a change is being asked (I-15: the blocks say they are waiting, in their place). `failureOf`: why a block has none;
 * the ones past the most a page computes are not asked for, so the rest still have theirs (problem 323).
 */
export function useBlockResults(
  all: readonly DataBlock[],
  controls: readonly ControlBlock[] = [],
): {
  results: Record<string, BlockResult>;
  failureOf: (block: string) => Failure;
  pending: boolean;
} {
  const lang = useStore((s) => s.settings.language);
  // One with nothing chosen yet has nothing to ask, nor takes the place of another.
  const chosen = all.filter((b) => !notChosen(b));
  const blocks = chosen.slice(0, MAX_DATA_BLOCKS);
  const tick = useStore((s) => blocks.reduce((n, b) => n + readTick(s, b), s.refreshTick));
  const [results, setResults] = useState<Record<string, BlockResult>>({});
  const drawn = useRef(results);
  drawn.current = results;
  /** What is drawn is what this device keeps, shown while the server's figures come. */
  const fromKept = useRef(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  // Only what changes the numbers asks again (not a width, a colour or a control's name).
  const key = JSON.stringify([
    blocks.map(({ at: _a, bg: _b, color: _c, shape: _s, ...rest }) => rest),
    controls.map(({ name: _n, ...rest }) => ({ ...rest, at: undefined })),
  ]);
  const asked = useRef(0);
  const busy = useRef(false);
  const ask = (some: readonly DataBlock[], a = agentApi) =>
    a.blocks(
      some.map(({ at: _a, ...b }) => b),
      controls,
      lang,
    );
  const made = useOnScreen(async (parts) => {
    // One on its way brings them all; without those that never came, all of them.
    if (busy.current) return;
    const n = asked.current;
    const its = failure ? blocks : blocks.filter((b) => parts.includes(b.id));
    const r = await ask(its);
    if (n !== asked.current) return;
    putQuietly(() => {
      setResults((was) => ({ ...was, ...r.results }));
      setFailure(null);
    });
    remade(made.current, [...parts, ...its.map((b) => b.id)], r.made);
  });
  const from = `blocks:${blocks[0]?.id}`;
  // They leave the screen, and with them what is said of where they came from.
  const here = useRef("");
  useEffect(() => {
    here.current = from;
    return () => {
      here.current = "";
      sayFromCopy(from, null);
    };
  }, [from]);
  useEffect(() => {
    if (!blocks.length) {
      made.current.clear();
      return;
    }
    const n = ++asked.current;
    busy.current = true;
    setPending(true);
    const timer = setTimeout(() => {
      orKept(
        from,
        (a) => ask(blocks, a),
        // With nothing drawn yet, what this device keeps says until the server's figures come (DT-52).
        (kept) => {
          if (n !== asked.current || Object.keys(drawn.current).length) return;
          fromKept.current = true;
          setResults({ ...kept.results });
        },
      )
        .finally(() => here.current !== from && sayFromCopy(from, null))
        .then((r) => {
          if (n !== asked.current) return;
          busy.current = false;
          fromKept.current = false;
          made.current = r.made;
          // From this device's copy, one of a collection that is not in it has none: the last ones it had stay.
          setResults((was) => ({ ...was, ...r.results }));
          setAway(new Set(blocks.filter((b) => !r.results[b.id]).map((b) => b.id)));
          setFailure(null);
          setPending(false);
        })
        .catch((e) => {
          if (n !== asked.current) return;
          busy.current = false;
          setPending(false);
          // The server is there and does not give them: what this device kept is not what there is.
          if (fromKept.current) setResults({});
          fromKept.current = false;
          setFailure(
            e instanceof TimeoutError
              ? "timeout"
              : e instanceof NotHereError
                ? "not-here"
                : e instanceof OfflineError
                  ? "offline"
                  : e instanceof ApiError && e.status === 403
                    ? "personal"
                    : "failed",
          );
        });
    }, 150);
    return () => clearTimeout(timer);
  }, [key, tick, lang]);
  useEffect(() => {
    const again = () => useStore.setState((s) => ({ refreshTick: s.refreshTick + 1 }));
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, []);
  const failureOf = (id: string) =>
    chosen.findIndex((b) => b.id === id) >= MAX_DATA_BLOCKS
      ? "many"
      : (failure ?? (away.has(id) ? "not-here" : null));
  return { results, failureOf, pending };
}

export const HEIGHTS = { s: 240, m: 340, l: 440 } as const;

export function problemText(t: T, block: DataBlock, p: BlockProblem): string {
  const s = kindOf(block.type)?.settings.find((x) => x.key === p.key);
  const label = s ? catText(t, s.label) : p.key;
  return t(`block.problem.${p.code}`, { label });
}

/** A chart of Boni's own records with its title and its options' names as they are here: the server says its own. */
const withOwnLabels = (
  data: ChartData,
  block: DataBlock,
  types: Shown["dataTypes"],
  title: string,
): ChartData =>
  isOwnType(block.collection)
    ? {
        ...data,
        title,
        series: data.series.map((s) => ({
          ...s,
          points: s.points.map((p) => ({
            ...p,
            label: pointLabel(types, block.collection ?? "", block.groupBy, p),
          })),
        })),
      }
    : data;

/** One data block: its number, its bars or its chart, or what is wrong with it. */
export function DataBlockView({
  block,
  result,
  failure,
  controls = [],
}: {
  block: DataBlock;
  result: BlockResult | undefined;
  failure: Failure;
  /** The page's controls, for what its period says when it names one. */
  controls?: readonly ControlBlock[];
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const collection = useStore((s) => s.dataTypes?.find((d) => d.id === block.collection)?.name);
  // A block without a name of its own shows what it counts.
  const title =
    blockTitle(t, block.title ?? "", block.collection) ||
    collection ||
    catText(t, kindOf(block.type)?.name ?? "");
  const unset = notChosen(block);
  if (unset)
    return (
      <div className="data-blk-bad unset" role="note">
        <span className="data-blk-name">{title}</span>
        <span className="small muted">
          {unset === "groupBy" && collection
            ? t("block.unset.group", { name: collection })
            : t("block.unset")}
        </span>
        <button type="button" className="btn small" onClick={() => openBlockPanel(block.id)}>
          {t("block.unset.choose")}
        </button>
      </div>
    );
  if (result && "problems" in result)
    return (
      <div className="data-blk-bad" role="note">
        <span className="data-blk-name">
          {block.title || catText(t, kindOf(block.type)?.name ?? "")}
        </span>
        <span className="small">
          {t("block.problem.title")}:{" "}
          {result.problems.map((p) => problemText(t, block, p)).join(" ")}
        </span>
        <button type="button" className="btn small" onClick={() => openBlockPanel(block.id)}>
          {t("block.problem.fix")}
        </button>
      </div>
    );
  const data = result?.data ? withOwnLabels(result.data, block, types, title) : null;
  const note = failure ? t(`block.problem.${failure}`, { n: MAX_DATA_BLOCKS }) : null;
  // Every row, whenever it is: said in the reader's language. So is what a month control holding nothing counts.
  const monthRef = refOf(block.period);
  const all =
    block.period === "all" ||
    (monthRef !== null && heldValue(controls.find((c) => c.id === monthRef)) === undefined);
  // Over time, the rows without a date have no place: how many they are is said.
  const undated = data?.undated ? ` · ${t("chart.undated", { n: data.undated })}` : "";
  // So are the ones in another currency than what it adds up (task 277).
  const foreign = data?.foreign ? ` · ${t("chart.foreign", { n: data.foreign })}` : "";
  const sub = all ? catText(t, "Desde siempre") + undated + foreign : (data?.subtitle ?? undefined);
  if (block.type === "number")
    return (
      <Kpi
        label={title}
        value={
          data?.total != null ? M.alike([data.total], data.unit, { digits: 2 })(data.total) : "—"
        }
        note={note ?? sub}
        // The whole block takes a click (PageView); this is the same for the keyboard and a screen reader.
        onClick={() => openRowsPanel(block.id)}
      />
    );
  if (block.type === "bars") {
    const points = data?.series[0]?.points ?? [];
    return (
      <div className="data-blk-bars" data-boni-action="entities.aggregate">
        <h2 className="dash-h2">
          <button
            type="button"
            className="data-blk-all"
            title={`${title}\n${t("rows.all")}`}
            onClick={() => openRowsPanel(block.id)}
          >
            {title}
          </button>
        </h2>
        {(note ?? (foreign ? sub : null)) && <p className="muted small">{note ?? sub}</p>}
        <BarList
          rows={points.map((p) => ({ key: p.key, label: p.label, values: [p.value] }))}
          series={[{ name: title, color: "var(--accent)" }]}
          format={M.alike(
            points.map((p) => p.value),
            data?.unit,
            { digits: 2 },
          )}
          onSelect={(key) => openRowsPanel(block.id, key, points.find((p) => p.key === key)?.label)}
          empty={data ? t("chart.empty") : note ? "" : t("chart.loading")}
        />
      </div>
    );
  }
  const color = PALETTE.find((c) => c.name === block.color)?.hex ?? null;
  return (
    <div
      className="data-blk-chart"
      data-boni-action="entities.aggregate"
      style={{ height: HEIGHTS[block.at?.h ?? "m"] }}
    >
      <ChartCardContent
        title={title}
        color={color}
        // Values written on the bars only when there are few; no average line (nothing that does not help).
        style={{ labels: (data?.series[0]?.points.length ?? 0) <= 12, reference: "none" }}
        onTitle={() => openRowsPanel(block.id)}
        titleHint={`${title}\n${t("rows.all")}`}
        onDrill={(key) =>
          openRowsPanel(block.id, key, data?.series[0]?.points.find((p) => p.key === key)?.label)
        }
        state={{
          data: data ? { ...data, kind: block.shape ?? "bar", subtitle: sub ?? null } : null,
          loading: !data && !failure,
          offline: failure === "offline",
          error: failure === "offline" ? null : note,
        }}
      />
    </div>
  );
}
