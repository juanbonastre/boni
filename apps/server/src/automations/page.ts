/**
 * «Esta página» on the server (docs/automatizaciones.md AU-137, phase F16 S2c): the page a run's chat lives in, as
 * the engine's `PagePort`, and what the policy reads of it (`PageScope`). Both are bound to the page the stored
 * version's «Mensaje de chat» names (`chatPageOf`), read from the version the server keeps, never from a request, a
 * message or a model. A change is made with the code the page's own actions run (pageActions.ts `withValue`,
 * `withBlock`), saved by `updatePage` with the run's id, so «Deshacer lo que hizo» takes it back with the run's rows.
 */
import {
  codeLabel,
  deepLabel,
  plain,
  readStore,
  ToolError,
  typeByKey,
  type Val,
} from "@boni/agent";
import {
  type Automation,
  type Cell,
  chatPageOf,
  type PageChange,
  type PagePort,
  type Shown,
} from "@boni/automations";
import { join, type Label } from "@boni/entities";
import type { OpMeta, UserStore } from "@boni/store";
import { controlsOf, heldValue, PAGE_LIMITS } from "@boni/views";
import { blockFrom, namedRefs, withBlock, withValue } from "../pageActions.ts";
import { pageTypes } from "../pageChat.ts";
import { getPage, type Page, PageError, updatePage } from "../pages.ts";
import { blockFigures, pageRead } from "../screen.ts";
import type { PageScope } from "./policy.ts";

/** The page a change goes to, as it is now; null: gone, or one of Boni's templates (a model never changes those). */
const pageNow = (store: UserStore, id: string): Page | null => {
  const p = getPage(store, id);
  return p && !p.template ? p : null;
};

/** The page's spec with `change` made, or why it cannot be (a ToolError's code). Nothing is saved. */
function changed(store: UserStore, p: Page, change: PageChange) {
  const ro = readStore(store);
  return change.kind === "value"
    ? withValue(p, ro, change.control, change.value)
    : withBlock(p, blockFrom(ro, namedRefs(change.block, p)));
}

const refusal = (e: unknown): string => {
  if (e instanceof ToolError) return e.code;
  if (e instanceof PageError) return e.code === "not-found" ? "no-such-page" : e.code;
  throw e;
};

/**
 * Makes one change of the page `id` with `label`, as `meta` (the run's id among them): null, or why not. A run's
 * change and an accepted one are made by this, each in its own transaction or in the caller's (`store.batch`).
 */
export function savePageChange(
  store: UserStore,
  id: string,
  change: PageChange,
  label: Label,
  meta: OpMeta,
): string | null {
  const p = pageNow(store, id);
  if (!p) return "no-such-page";
  try {
    updatePage(store, p.id, { spec: changed(store, p, change) }, { meta, label });
    return null;
  } catch (e) {
    return refusal(e);
  }
}

/** Whether a change can be made on the page `id` as it is now: null, or why not. Nothing is saved. */
export function checkPageChange(store: UserStore, id: string, change: PageChange): string | null {
  const p = pageNow(store, id);
  if (!p) return "no-such-page";
  try {
    changed(store, p, change);
    return null;
  } catch (e) {
    return refusal(e);
  }
}

/**
 * What a block says on the screen (screen.ts) that a chat is not told beside its page: its numbers, each read apart so
 * that code gives it (`figures`), and where it is, which is the same page for all.
 */
const NOT_SAID = new Set([
  ...["at", "page"],
  ...["unit", "span", "total", "previous_total", "labels", "values", "series", "more"],
  ...["count", "partial"],
]);

/** The blocks a chat is told of at most. */
const SHOWN_MAX = 100;

/**
 * What the page `id` shows, block by block, as the models may see the screen (`pageRead`: a block closed to them is not
 * there), without its numbers, each part with its label: a title that came from outside does not hide the block.
 */
export function pageShown(store: UserStore, id: string, zone: string): Shown[] {
  const read = pageRead(store, id, 0, { zone }, PAGE_LIMITS.blocks);
  const list = read?.t === "rec" ? read.fields.blocks : undefined;
  const all = list?.t === "list" ? list.items : [];
  // On a very long page what counts or changes something goes before its words, so that none of it is left out.
  const kind = (b: Val) => (b.t === "rec" && b.fields.kind?.t === "v" ? b.fields.kind.value : "");
  const words = (b: Val) => kind(b) === "text" || kind(b) === "heading" || kind(b) === "block";
  const said =
    all.length <= SHOWN_MAX
      ? all
      : [...all.filter((b) => !words(b)), ...all.filter(words)].slice(0, SHOWN_MAX);
  const more = all.length - said.length;
  const shown = said.flatMap((b): Shown[] => {
    if (b.t !== "rec") return [];
    const parts = Object.entries(b.fields).filter(([k]) => !NOT_SAID.has(k));
    return [
      {
        json: Object.fromEntries(parts.map(([k, v]) => [k, plain(v) as Cell])),
        label: b.label,
        fields: Object.fromEntries(
          parts.map(([k, v]: [string, Val]) => [k, { label: deepLabel(v), derived: true }]),
        ),
      },
    ];
  });
  return more ? [...shown, { json: { more }, label: codeLabel("store") }] : shown;
}

/**
 * The page of a run of `doc` (AU-137): its port and its scope, bound to the page the stored «Mensaje de chat» names;
 * null when `doc` has no chat or that page is gone. `meta`: who makes its changes, with the run's id when it is one
 * for real; `zone`: the owner's, whose day its figures count to. A change through it is made only when the policy
 * allowed it (the engine asks first).
 */
export function pageOfRun(
  /** As the automation and those that called it have it: a figure is of what they may read (DT-22). */
  store: UserStore,
  doc: Automation | undefined,
  meta: OpMeta,
  zone: string,
): { port: PagePort; scope: PageScope } | null {
  const page = doc ? chatPageOf(doc) : null;
  const p = page ? pageNow(store, page) : null;
  if (!page || !p) return null;
  const idOf = (key: string) => {
    try {
      return typeByKey(readStore(store), key).id;
    } catch {
      return null;
    }
  };
  const scope: PageScope = {
    page,
    types: pageTypes(store, p.spec.blocks),
    typeIdOf: (key) => idOf(key),
    relationOf(key, field) {
      const id = idOf(key);
      const f = id
        ? store.schema().types[id]?.fields.find((x) => x.key === field || x.id === field)
        : null;
      return f?.relation?.target ?? null;
    },
  };
  const port: PagePort = {
    page,
    shows: () => pageShown(store, page, zone),
    async figures(block) {
      const v = blockFigures(store, page, block, { zone });
      if (!v) return null;
      const value = plain(v) as Cell;
      const now = pageNow(store, page);
      if (
        !now ||
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        !("count" in value)
      )
        return { value, label: deepLabel(v) };
      // Which rows its numbers are (D-08, AU-137): the page, the block and its values as they are now, so a click on
      // the figure in the chat's reply lists those rows even after the page's values change, as the old chat's did.
      const values: Record<string, string | number> = {};
      for (const c of controlsOf(now.spec.blocks)) {
        const x = heldValue(c);
        if (x !== undefined) values[c.id] = x;
      }
      return {
        value: { ...value, rows_of: { page, block, values } },
        label: deepLabel(v),
      };
    },
    async check(change) {
      return checkPageChange(store, page, change);
    },
    async apply(change, label) {
      return savePageChange(store, page, change, label, meta);
    },
  };
  return { port, scope };
}

/** The label a kept page change is saved with when it is accepted: every value it carried, as it was asked (AU-170). */
export const askedLabel = (values: Record<string, { label: Label }>, own: Label): Label => {
  const labels = Object.values(values).map((v) => v.label);
  return labels.length ? join(labels[0] as Label, ...labels.slice(1)) : own;
};
