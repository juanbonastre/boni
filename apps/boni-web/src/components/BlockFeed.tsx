/**
 * Where a page's block takes its data from, in its panel (docs/automatizaciones.md §5.11, AU-135, phase F17): a
 * collection, or an automation that only reads, which the server runs by itself as the page opens and a control changes.
 * And the block's name, in the head of the panel (AU-130). What a server from before them does not know is not offered.
 */

import {
  controlsOf,
  FEED_BLOCKS,
  feedOf,
  kindOf,
  PAGE_LIMITS,
  type PageBlock,
  type PageFeed,
  type Setting,
} from "@boni/views";
import { useState } from "react";
import { newFromPage } from "../automations/pagePress.ts";
import type { Page } from "../core/agent.ts";
import { catalogueOf } from "../core/blocks.ts";
import { buttonStarts, type PageLinks } from "../core/pageLinks.ts";
import { catText } from "../i18n.ts";
import { editingDoc, isNote, setPageBlocks, useStore } from "../store.ts";
import { ArgsControl, Choice, filledFrom, StartedAutomation, useDraftName } from "./BlockPanel.tsx";
import { namesOfBlocks } from "./blockNaming.ts";

const NO_FLOWS = [] as const;
const PASSES: Setting = { key: "inputs", label: "Valores", type: "args", section: "data" } as const;
/** The kinds that show data. */
export const mayBeFed = (b: PageBlock) => (FEED_BLOCKS as readonly string[]).includes(b.type);

/** `now` with this block's feed, or without one. */
const withFeed = (now: Page, id: string, feed: PageFeed | null): PageBlock[] =>
  now.spec.blocks.map((b) => {
    if (b.id !== id) return b;
    const { feed: _was, ...rest } = b as PageBlock & { feed?: PageFeed };
    return (feed ? { ...rest, feed } : rest) as PageBlock;
  });

/** Whether the panel offers this block an automation to take its data from: one it has is always shown. */
export const takesFeed = (b: PageBlock, page: Page, links: PageLinks | null): boolean =>
  mayBeFed(b) && !isNote(page.id) && (!!feedOf(b) || links?.knows.includes("feeds") === true);

/** «Una colección» or «Una automatización», over the block's «Datos»; what it had of its collection stays under the second. */
export function BlockSource({
  page,
  block,
  links,
  choosing,
  setChoosing,
}: {
  page: Page;
  block: PageBlock;
  links: PageLinks | null;
  /** «Una automatización» chosen, and none yet: the page keeps the block as it is until there is one. */
  choosing: boolean;
  setChoosing: (v: boolean) => void;
}) {
  const t = useStore((s) => s.t);
  const feed = feedOf(block);
  const fed = feed !== undefined || choosing;
  const put = (next: PageFeed | null) => {
    setChoosing(next === null && fed);
    setPageBlocks(withFeed(editingDoc() ?? page, block.id, next));
  };
  return (
    <>
      <fieldset className="segmented" aria-label={t("feed.from")}>
        <button
          type="button"
          className={fed ? "" : "on"}
          aria-pressed={!fed}
          onClick={() => {
            if (feed) put(null);
            setChoosing(false);
          }}
        >
          {t("feed.from.collection")}
        </button>
        <button
          type="button"
          className={fed ? "on" : ""}
          aria-pressed={fed}
          onClick={() => !fed && setChoosing(true)}
        >
          {t("feed.from.automation")}
        </button>
      </fieldset>
      {fed && links && (
        <FeedSettings page={page} block={block} feed={feed} links={links} put={put} />
      )}
    </>
  );
}

function FeedSettings({
  page,
  block,
  feed,
  links,
  put,
}: {
  page: Page;
  block: PageBlock;
  feed: PageFeed | undefined;
  links: PageLinks;
  put: (feed: PageFeed | null) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const draft = useDraftName(feed?.flow, NO_FLOWS, links);
  const controls = controlsOf(page.spec.blocks);
  const reading = links.startable.filter((a) => a.feeds);
  const starts = buttonStarts([], { ...links, startable: reading });
  const flow = feed?.flow;
  const kept = links.startable.find((a) => a.id === flow);
  const known = starts.some((a) => a.value === flow);
  const offered = [
    ...starts,
    // One not published yet, or that does more than read since: kept by its name.
    ...(flow && !known && (draft || kept)
      ? [{ value: flow, label: draft ?? kept?.name ?? "" }]
      : []),
  ];
  // A step shows nothing in a block that is fed: which automations do so today is said before.
  const showing = links.startable.filter((a) =>
    a.shows.some((s) => s.page === page.id && s.block === block.id),
  );
  const name = namesOfBlocks(t, types, page.spec.blocks)[block.id] ?? "";
  return (
    <>
      <Choice
        label={t("page.start.automation")}
        value={flow}
        empty="—"
        options={offered}
        onChange={(v) => {
          if (v === undefined) return put(null);
          const inputs = filledFrom(
            starts.find((a) => a.value === v),
            controls,
          );
          put({ flow: String(v), ...(inputs ? { inputs } : {}) });
        }}
      />
      {!reading.length && <p className="muted small">{t("feed.none")}</p>}
      {feed && known && (
        <ArgsControl
          s={PASSES}
          block={{ does: "flow", flow, inputs: feed.inputs }}
          data={catalogueOf(null, null, controls, starts)}
          controls={controls}
          set={(inputs) => put({ flow: feed.flow, ...(inputs ? { inputs } : {}) })}
        />
      )}
      {showing.length > 0 && (
        <p className="muted small">
          {t("feed.shown", { names: showing.map((a) => `«${a.name}»`).join(", ") })}
        </p>
      )}
      <StartedAutomation
        page={page}
        flow={flow}
        draft={draft !== null}
        make={() =>
          newFromPage(page, name, (now, made, inputs) =>
            setPageBlocks(withFeed(now, block.id, { flow: made, ...(inputs ? { inputs } : {}) })),
          )
        }
      />
    </>
  );
}

/** What of a block says its name, by its setting in the catalogue; a table has one that only names it. */
export const nameSetting = (b: PageBlock): Setting | undefined =>
  kindOf(b.type)?.settings.find(
    (s) => s.type === "text" && ["title", "label", "name"].includes(s.key),
  );

/**
 * A block's name, in the head of its panel (AU-130). It is what the block says of itself, or a table's own; where blocks
 * are listed, a second one called the same is «Gasto 2», which is said here. What names a block goes by its id: changing
 * it breaks nothing.
 */
export function BlockName({
  page,
  block,
  value,
  setting,
  set,
}: {
  page: Page;
  block: PageBlock;
  value: string;
  /** The catalogue's; none for a table. */
  setting: Setting | undefined;
  set: (v: string) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const listed = namesOfBlocks(t, types, page.spec.blocks)[block.id] ?? "";
  // A button or a control cannot be without one: emptied, the page keeps the one it had until another is written.
  const [blank, setBlank] = useState(false);
  const needed = setting !== undefined && !setting.optional;
  const twice = value.trim() !== "" && listed.toLowerCase() !== value.trim().toLowerCase();
  // Longer than a list says it is not another name.
  const cut = listed.endsWith("…");
  return (
    <div className="block-panel-sec block-name">
      <label className="field">
        <span className="field-label">{setting ? catText(t, setting.label) : t("block.name")}</span>
        <input
          className="input"
          value={blank ? "" : value}
          placeholder={value && !blank ? undefined : listed}
          maxLength={setting?.max ?? PAGE_LIMITS.label}
          onChange={(e) => {
            const none = needed && !e.target.value.trim();
            setBlank(none);
            if (!none) set(e.target.value);
          }}
          onBlur={() => setBlank(false)}
        />
      </label>
      {twice && !cut && <p className="muted small">{t("block.name.twice", { name: listed })}</p>}
    </div>
  );
}
