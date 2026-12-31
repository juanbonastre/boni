import { buttonDoes } from "./buttons.ts";
import { isAutomation } from "./ownView.ts";
import type { PageBlock, PageSpec } from "./page.ts";
import { pageEventsOf } from "./pageEvents.ts";
import { feedsOf } from "./pageFeeds.ts";

/**
 * The one list of what in a page uses an automation (docs/automatizaciones.md §5.11, AU-139, phase F17): the editor's
 * «La inician desde tus páginas», the list's «Se inicia», the map and the panels all read it. A new element of a page that
 * may start one, or take something from it, is added here and is in all of them. What an automation does in a page is its
 * other half (packages/automations `pageActs.ts`).
 */
export const PAGE_USES = ["button", "change", "open", "chat", "feed"] as const;
/**
 * `button`, pressed (also one of the rows of a table drawn with a view of his own, docs/vistas.md §5); `change`, a control he changes; `open`, the page opens; `chat`, a message written in it; `feed`, a block
 * that takes its data from it: that one is run only to read, and starts no run of its own.
 */
export type PageUseKind = (typeof PAGE_USES)[number];

export interface PageUse {
  how: PageUseKind;
  /** The automation's id. */
  flow: string;
  /** The button, the control, the chat or the block it feeds; none when the page opens. */
  block?: PageBlock;
}

/** Every use a page makes of an automation, or of a flow of before: its opening, then its blocks in order. */
export function pageUsesOf(spec: Pick<PageSpec, "blocks" | "onOpen">): PageUse[] {
  return [
    ...pageEventsOf(spec).map(({ event, control, start }) => ({
      how: event,
      flow: start.flow,
      ...(control ? { block: control } : {}),
    })),
    ...spec.blocks.flatMap((block): PageUse[] => {
      if (block.type === "chat") return [{ how: "chat", flow: block.flow, block }];
      if (block.type === "database" && block.view.layout === "own")
        return [...new Set(Object.values(block.view.own?.slots ?? {}).filter(isAutomation))].map(
          (flow) => ({ how: "button", flow, block }),
        );
      if (block.type !== "action" || buttonDoes(block) !== "flow" || !block.flow) return [];
      return [{ how: "button", flow: block.flow, block }];
    }),
    ...feedsOf(spec.blocks).map(({ block, feed }) => ({
      how: "feed" as const,
      flow: feed.flow,
      block,
    })),
  ];
}
