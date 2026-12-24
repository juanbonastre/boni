/**
 * «Abrir página» (docs/automatizaciones.md §5.11, AU-134, phase F17): a step that opens one of the owner's pages, fixed in
 * the step by its id. The run only says which: the app that follows the run opens it when the run ends, in front of the
 * owner, and only if he is still where he started it; anywhere else it offers it. A page opened this way starts nothing by
 * itself (`PageEvent`): that is only his hand (D-79). With what values it opens is «Poner valor»'s, before it. A run nobody
 * follows, a «Programada», opens nothing. In a test, the step says which it would open.
 */
import type { Step } from "./format.ts";

export const PAGE_OPEN_TYPE = "pageOpen";
/** Its only parameter, by key. */
export const OPEN_PARAMS = { page: "page" } as const;

/** What an «Abrir página» did, kept with its step: `open`, false in a test. */
export interface PageOpenRecord {
  page: string;
  open: boolean;
}

/** The page a step opens, when it is one that does and names it. */
export function openedBy(step: Pick<Step, "type" | "params">): string | null {
  const page = step.type === PAGE_OPEN_TYPE ? step.params[OPEN_PARAMS.page] : undefined;
  return typeof page === "string" && page ? page : null;
}
