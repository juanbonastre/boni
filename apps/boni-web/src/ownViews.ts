/**
 * The views he built by talking to Boni (docs/vistas.md), for the app: the list the server keeps, read when something is
 * drawn with one and again when his data changes, and what his hand does with a drawing of the conversation.
 */
import {
  isAutomation,
  type OwnColumn,
  type OwnUse,
  type OwnViewSpec,
  ownColumns,
  ownViewOf,
  useErrors,
} from "@boni/views";
import { useEffect } from "react";
import { create } from "zustand";
import type { DataType, OwnPlace, OwnView, OwnViewUse, Reply } from "./core/agent.ts";
import { ApiError } from "./core/api.ts";
import { refusalText } from "./core/refusal.ts";
import { phoneLayout } from "./host.ts";
import {
  agentApi,
  chooseView,
  loadDataTypes,
  memoriesKey,
  openOnScreen,
  openPage,
  restoreFromTrash,
  showTab,
  toast,
  toastUndo,
  useStore,
} from "./store.ts";

interface Known {
  /** Null until the server says them. */
  list: OwnView[] | null;
  /** They could not be read since it was asked. */
  missed: boolean;
}
export const useOwnViewsKnown = create<Known>(() => ({ list: null, missed: false }));

/** Whose they are: with another account in, none is known until its own come. */
let shownOf: string | null = null;
let asking: Promise<void> | null = null;
export function loadOwnViews(): Promise<void> {
  const of = memoriesKey(useStore.getState());
  if (shownOf !== of) {
    useOwnViewsKnown.setState({ list: null, missed: false });
    asking = null;
  }
  shownOf = of;
  asking ??= (async () => {
    try {
      const list = await agentApi.ownViews();
      if (shownOf === of) useOwnViewsKnown.setState({ list, missed: false });
    } catch (e) {
      // A server from before has none: nothing to wait for.
      const old = e instanceof ApiError && e.status === 404;
      if (shownOf === of)
        useOwnViewsKnown.setState((s) => ({ list: old ? [] : s.list, missed: !old }));
    } finally {
      if (shownOf === of) asking = null;
    }
  })();
  return asking;
}

/** His views while `wanted`, read again when his data changes elsewhere, and for another account. */
export function useOwnViews(wanted = true): Known {
  const tick = useStore((s) => s.refreshTick);
  const back = useStore((s) => s.back);
  const account = useStore(memoriesKey);
  useEffect(() => {
    if (wanted) void loadOwnViews();
  }, [wanted, tick, back, account]);
  return useOwnViewsKnown();
}

/** A collection's columns as the slots of a view look at them. */
export const ownColumnsOf = (type: DataType, types: readonly DataType[] | null): OwnColumn[] =>
  ownColumns(type, (id) => types?.find((x) => x.id === id)?.fields);

/** How rows are drawn by `own`: with its view, waiting for it, or as a gallery when it is not there or not readable. */
export type OwnDrawn = { spec: OwnViewSpec } | "waiting" | "gone" | "newer" | "missed";
export function ownDrawn({ list, missed }: Known, own: OwnUse | undefined): OwnDrawn {
  if (!own) return "gone";
  if (!list) return missed ? "missed" : "waiting";
  const v = list.find((x) => x.id === own.view);
  return v ? (v.spec ? { spec: v.spec } : "newer") : "gone";
}

/** What a drawing of the conversation says (`screen.draft_view`). */
export interface Draft {
  type: DataType;
  id: string;
  name: string;
  spec: OwnViewSpec;
  slots: Record<string, string>;
  /** The one he has that it changes, or uses as it is (`same`), and its version when it was drawn. */
  from?: { id: string; version: number; same: boolean };
}
/** The drawing a reply brings; null when this app cannot draw it, "gone" when its collection is not there. */
export function draftOf(reply: Reply, types: readonly DataType[] | null): Draft | "gone" | null {
  const read = (k: string): unknown => {
    const p = reply.data[k];
    return p?.t === "v" ? p.value : undefined;
  };
  const spec = ownViewOf(read("view"));
  const [id, name, collection, from, version] = ["id", "name", "collection", "from", "version"].map(
    read,
  );
  if (!spec || typeof id !== "string" || typeof name !== "string") return null;
  const type = types?.find((x) => x.id === collection);
  if (!type) return types ? "gone" : null;
  let slots: Record<string, string> = {};
  // Which automation a slot starts, only his hand says: the one its tab here has stays, and one said here is not read.
  const runs = spec.slots.filter((s) => s.kind === "automation").map((s) => s.id);
  const had = type.rowUi.views.find((v) => v.own?.view === from)?.own?.slots ?? {};
  const his = spec.slots.flatMap(({ id, kind }) => {
    const flow = had[id];
    return kind === "automation" && isAutomation(flow) ? [[id, flow] as const] : [];
  });
  try {
    const said = JSON.parse(String(read("slots"))) as Record<string, unknown>;
    slots = Object.fromEntries(
      Object.entries(said).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  } catch {}
  return {
    type,
    id,
    name,
    spec,
    // A column that went since, or fits no more, is one it does not draw: it would not be saved either.
    slots: Object.fromEntries([
      ...Object.entries(slots)
        .filter(([k]) => !runs.includes(k))
        .filter(([k, f]) => !useErrors(spec, { [k]: f }, ownColumnsOf(type, types)).length),
      ...his,
    ]),
    ...(typeof from === "string" && typeof version === "number"
      ? { from: { id: from, version, same: read("same") === true } }
      : {}),
  };
}

const sameSpec = (a: OwnViewSpec, b: OwnViewSpec | null) => JSON.stringify(a) === JSON.stringify(b);
/** Where a drawing stands with what is saved: to be saved, saved (its tab's collection opens it), or changed since. */
export function draftState(
  d: Draft,
  list: readonly OwnView[] | null,
  /** The columns the drawing shows: one he has is saved here once its tab has these. */
  slots: Readonly<Record<string, string>>,
): "new" | "saved" | "changed" {
  const tab = d.type.rowUi.views.find((v) => v.own?.view === d.from?.id)?.own?.slots;
  // A place may keep a column for a slot the drawing no longer has.
  const its = (x: Readonly<Record<string, string>>) =>
    JSON.stringify(
      Object.entries(x)
        .filter(([k]) => d.spec.slots.some((s) => s.id === k))
        .sort(),
    );
  if (list?.some((v) => v.id === d.id)) return "saved";
  if (!d.from) return "new";
  const now = list?.find((v) => v.id === d.from?.id);
  if (d.from.same) return tab && its(tab) === its(slots) ? "saved" : "new";
  if (!now || now.version === d.from.version) return "new";
  return sameSpec(d.spec, now.spec) ? "saved" : "changed";
}

/** Whether a drawing changes a view that its collection has a tab with: then it may be changed there alone. */
export const usedHere = (d: Draft): boolean =>
  !!d.from && d.type.rowUi.views.some((v) => v.layout === "own" && v.own?.view === d.from?.id);

/** What his hand does with a drawing; the words of why not, or null once it is done. */
export async function keepDraft(
  d: Draft,
  /** `here`: his view is left as it is, and only the tab of this collection takes the drawing. */
  how: "new" | "change" | "place" | "here",
  slots: Record<string, string>,
): Promise<string | null> {
  const place: OwnPlace = { type: d.type.id, slots };
  try {
    if (how === "place" && d.from) await agentApi.placeOwnView(d.from.id, place);
    else if (how === "change" && d.from)
      await agentApi.changeOwnView(d.from.id, {
        name: d.name,
        spec: d.spec,
        base: d.from.version,
        ...place,
      });
    else
      await agentApi.saveOwnView({
        id: d.id,
        name: d.name,
        spec: d.spec,
        ...place,
        ...(d.from ? { [how === "here" ? "instead" : "from"]: d.from.id } : {}),
      });
    // One already on its way was asked before this was saved.
    await asking;
    // Its tab first: once the view is there the card opens it.
    await loadDataTypes();
    await loadOwnViews();
    return null;
  } catch (e) {
    return whyNot(e);
  }
}
/** Why nothing of a view was saved, in the user's words. */
function whyNot(e: unknown): string {
  const { t, settings } = useStore.getState();
  if (e instanceof ApiError) {
    if (e.code === "stale") void loadOwnViews();
    const own = ["stale", "too-many", "bad-slots", "deleted", "not-found"].includes(e.code);
    if (own) return t(`views.err.${e.code}`);
  }
  return refusalText(t, settings.language, e, "own");
}

/** The collection's page with the tab of the view a drawing is. */
export async function openDraft(d: Draft) {
  const its = (type: DataType | undefined) =>
    type?.rowUi.views.find((v) => v.own && [d.id, d.from?.id].includes(v.own.view));
  // Just saved, the view may be known here before its tab.
  const tab = its(d.type) ?? its((await loadDataTypes())?.find((x) => x.id === d.type.id));
  if (tab) chooseView(d.type.id, tab.id);
  openOnScreen({ kind: "collection", type: d.type, map: false }, false);
}

// ------------------------------------------------------------ «Tus vistas» (docs/vistas.md §3)

/** One change of his view from «Tus vistas»; the words of why not, or null once it is done and the list says it. */
async function did(change: () => Promise<unknown>): Promise<string | null> {
  try {
    await change();
    await asking;
    await loadOwnViews();
    return null;
  } catch (e) {
    return whyNot(e);
  }
}
/** Its name, or a drawing it had, over the version he saw. */
export const changeOwn = (v: OwnView, to: { name: string } | { spec: OwnViewSpec }) =>
  did(() => agentApi.changeOwnView(v.id, { ...to, base: v.version }));

/** To the Papelera, with its «Deshacer»: what used it draws with it again. */
export async function removeOwn(v: OwnView): Promise<string | null> {
  const why = await did(() => agentApi.removeOwnView(v.id, v.version));
  if (why === null)
    toastUndo(useStore.getState().t("views.removed", { name: v.name }), () =>
      restoreFromTrash({ kind: "view", id: v.id, title: v.name }),
    );
  return why;
}

/**
 * «Solo aquí»: a copy of the view for one place, which takes it by its own save (`onOwn`); it says why if it is not made.
 * Pressed again with the same `id` after its answer was lost, it is the same copy.
 */
export async function splitOwn(
  v: OwnView,
  own: OwnUse,
  type: string,
  id: string,
  onOwn: (own: OwnUse) => void,
): Promise<boolean> {
  if (!v.spec) return false;
  const { t } = useStore.getState();
  try {
    const { spec } = v;
    const { view } = await agentApi.saveOwnView({
      id,
      name: v.name,
      spec,
      madeFor: type,
      from: v.id,
    });
    await asking;
    await loadOwnViews();
    onOwn({ view: view.id, slots: own.slots });
    toast(t("views.splitDone", { name: view.name }));
    return true;
  } catch (e) {
    toast(whyNot(e));
    return false;
  }
}

/** The place that draws its rows with it: the collection on that tab, or the page. */
export function openUse(u: OwnViewUse) {
  if (u.page) {
    if (phoneLayout()) showTab("pages");
    return void openPage(u.page.id);
  }
  const type = useStore.getState().dataTypes?.find((x) => x.id === u.type);
  if (!type) return;
  if (u.tab) chooseView(type.id, u.tab.id);
  openOnScreen({ kind: "collection", type, map: false }, false);
}
