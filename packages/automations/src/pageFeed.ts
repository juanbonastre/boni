/**
 * A block of a page that takes its data from an automation (docs/automatizaciones.md §5.11, AU-135, phase F17): which
 * automations may, and what of a run the block draws. It runs with nobody pressing anything, each time the page opens
 * or one of its controls changes, so only one that reads: nothing that needs the owner's word (`doesAlone`), and no step
 * that acts on a page. What the block draws is what comes out of the end of the run, as «Mostrar en un bloque» would.
 */
import type { Label } from "@boni/entities";
import type { ShownAs, ShownContent } from "@boni/views";
import type { Execution } from "./engine.ts";
import { type Automation, OUT } from "./format.ts";
import { pageActsOf } from "./pageActs.ts";
import { doesAlone } from "./pageEvents.ts";
import { SHOW_PARAMS, shownOf } from "./pageShow.ts";
import type { Row } from "./rows.ts";
import { WEB_TYPE } from "./web.ts";

/** Whether `automation` only reads, so a block may take its data from it. */
export function onlyReads(
  automation: Pick<Automation, "steps">,
  context: { collectionNamed(name: string): string | undefined },
): boolean {
  if (doesAlone(automation, context).length) return false;
  // Nothing a page starts by itself asks a web (IN-06): the block would show a failure each time.
  if (automation.steps.some((s) => s.type === WEB_TYPE && !s.settings?.off)) return false;
  return pageActsOf(automation).every((a) => a.does === "reads");
}

/**
 * The rows a run ends with: those of the last step decided that nothing hangs from and that got some; none when no
 * branch reached its end with rows. A step before the end is never taken for it.
 */
export function rowsAtEnd(
  automation: Pick<Automation, "arrows">,
  run: Pick<Execution, "order" | "steps">,
): readonly Row[] {
  const before = new Set(automation.arrows.map((a) => a.from.step));
  for (const id of [...run.order].reverse()) {
    if (before.has(id)) continue;
    const rows = Object.entries(run.steps[id]?.out ?? {}).flatMap(([out, r]) =>
      out === OUT.error ? [] : r,
    );
    if (rows.length) return rows;
  }
  return [];
}

/** What a block that shows `as` draws of those rows, with its label; `draws` names a chart's or a number's fields. */
export const fedContent = (
  as: Exclude<ShownAs, "text">,
  rows: readonly Row[],
  own: Label,
): { content: ShownContent; label: Label } =>
  shownOf({ id: "", type: "", name: "", params: { [SHOW_PARAMS.as]: as } }, as, rows, null, own);
