/**
 * The one list of what an automation does in the owner's pages (docs/automatizaciones.md §5.11, AU-139, phase F17): the
 * page's panels («Actúa sobre»), the map and the app that follows a run read it. A new step that acts on a page is added
 * here, and a test holds the list to the catalogue. What in a page uses an automation is its other half
 * (packages/views `pageUses.ts`).
 */
import type { Automation, Step } from "./format.ts";
import { CONTROL_PARAMS, PAGE_READ_TYPE, PAGE_SET_TYPE } from "./pageControls.ts";
import { OPEN_PARAMS, PAGE_OPEN_TYPE } from "./pageOpen.ts";
import { PAGE_SHOW_TYPE, SHOW_PARAMS } from "./pageShow.ts";

/** What each step on a page does there, and the parameters that name the page and, in it, the block or the control. */
export const PAGE_ACTS = {
  [PAGE_SHOW_TYPE]: { does: "shows", page: SHOW_PARAMS.page, block: SHOW_PARAMS.block },
  [PAGE_READ_TYPE]: { does: "reads", page: CONTROL_PARAMS.page, block: null },
  [PAGE_SET_TYPE]: { does: "sets", page: CONTROL_PARAMS.page, block: CONTROL_PARAMS.control },
  [PAGE_OPEN_TYPE]: { does: "opens", page: OPEN_PARAMS.page, block: null },
} as const;
export type PageDoes = (typeof PAGE_ACTS)[keyof typeof PAGE_ACTS]["does"];

export interface PageAct {
  does: PageDoes;
  /** The step's id. */
  step: string;
  page: string;
  /** The block or the control, for a step that names one. */
  block?: string;
}

const named = (step: Step, key: string): string | null => {
  const v = step.params[key];
  return typeof v === "string" && v ? v : null;
};

/** What an automation does in his pages, step by step; a step that is off, or that does not say where yet, nothing. */
export const pageActsOf = (a: Pick<Automation, "steps">): PageAct[] =>
  a.steps.flatMap((s): PageAct[] => {
    const act = Object.hasOwn(PAGE_ACTS, s.type)
      ? PAGE_ACTS[s.type as keyof typeof PAGE_ACTS]
      : undefined;
    const page = act && named(s, act.page);
    if (!act || !page || s.settings?.off) return [];
    if (act.block === null) return [{ does: act.does, step: s.id, page }];
    const block = named(s, act.block);
    return block ? [{ does: act.does, step: s.id, page, block }] : [];
  });
