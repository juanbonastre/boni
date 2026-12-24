import { type ButtonArgs, buttonArgsOk } from "./buttons.ts";
import type { PageBlock } from "./page.ts";

/**
 * A block that takes its data from an automation instead of from a collection (docs/automatizaciones.md §5.11, AU-135,
 * phase F17): which one, and what it passes, said as a button's (buttons.ts): a literal or `$<a control's id>`. The server
 * runs it only to read, as the page opens and as a control changes, so the block is always up to date with nobody
 * pressing anything. What the block showed of its collection stays under it: without the feed it goes back to that.
 * A control removed since leaves the feed as it is, and the block says it.
 */
export interface PageFeed {
  /** The automation it takes them from. */
  flow: string;
  inputs?: ButtonArgs;
}

/** The kinds of block that may: the ones that show data. */
export const FEED_BLOCKS = ["number", "bars", "graph", "database"] as const;
/** The most fed blocks of a page the server runs in one answer. */
export const MAX_FEEDS = 12;

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export function pageFeedOk(v: unknown): v is PageFeed {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const { flow, inputs, ...rest } = v as Record<string, unknown>;
  return (
    Object.keys(rest).length === 0 &&
    typeof flow === "string" &&
    ID.test(flow) &&
    (inputs === undefined || buttonArgsOk(inputs))
  );
}

/** What a block takes its data from an automation by; undefined when it shows its collection. */
export const feedOf = (b: PageBlock): PageFeed | undefined => (b as { feed?: PageFeed }).feed;

/** The blocks of a page that take their data from an automation, in its order. */
export const feedsOf = (blocks: readonly PageBlock[]): { block: PageBlock; feed: PageFeed }[] =>
  blocks.flatMap((block) => {
    const feed = feedOf(block);
    return feed ? [{ block, feed }] : [];
  });
