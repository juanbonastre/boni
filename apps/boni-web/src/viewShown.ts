/**
 * A widget of the computer with the first rows of a view he saved (task 336): what the server says of it and since when,
 * and the list the device keeps for it to open on. The server picks the rows and puts them in
 * order (apps/server/src/viewFirst.ts): the widget never holds the rest of the collection.
 */
import { create } from "zustand";
import { parseViewFirst, type ViewFirst } from "./core/agent.ts";
import { ApiError } from "./core/api.ts";
import { deviceZone } from "./core/clock.ts";
import { failedOf, type NotLoaded } from "./core/notLoaded.ts";
import { readJson } from "./core/storage.ts";
import { type ViewOf, viewFile } from "./core/viewWidget.ts";
import { agentApi, deviceFiles, keep, memoriesKey, useStore } from "./store.ts";

interface Kept {
  /** Whose it is (the server and the account), and when the server said it. */
  of: string;
  at: number;
  list: unknown;
  gone?: true;
}

interface Shown {
  list: ViewFirst | null;
  at: number | null;
  /** Why the server has not said it again since it was asked to. */
  missed: NotLoaded | null;
  /** It is the one the device kept: the server has said none since the widget opened. */
  kept: boolean;
  /** There is nothing to show any more: the view was deleted (`list` keeps its names, no row), or this device was made a shared one. */
  over: "gone" | "closed" | null;
}
const NOTHING: Shown = { list: null, at: null, missed: null, kept: false, over: null };
/** The widget's list. A widget's page shows one view and no other. */
export const useShownView = create<Shown>(() => NOTHING);

/** What says that there is nothing to show, of an answer; null for a server that only failed. */
function overBy(e: unknown): Shown["over"] {
  if (!(e instanceof ApiError)) return null;
  if (e.status === 404 && e.code === "view-gone") return "gone";
  return e.status === 403 && e.code === "personal-device-only" ? "closed" : null;
}

let asked = 0;
/** Whose what is shown is: with another account in, there is nothing to show until its own comes. */
let shownOf: string | null = null;
export async function loadView(v: ViewOf) {
  const of = memoriesKey(useStore.getState());
  if (shownOf !== of) useShownView.setState(NOTHING);
  shownOf = of;
  const n = ++asked;
  // Another was asked for since, or the account is not in any more.
  const late = () => n !== asked || of !== memoriesKey(useStore.getState());
  const { list: had } = useShownView.getState();
  try {
    const got = await agentApi.viewFirst(v.type, v.view, deviceZone(), had?.mark);
    if (late()) return;
    const list = got === "same" ? had : got;
    if (!list) return;
    const at = Date.now();
    useShownView.setState({ ...NOTHING, list, at });
    await keep(viewFile(v), { of, at, list } satisfies Kept);
  } catch (e) {
    if (late()) return;
    const over = overBy(e);
    if (!over) return useShownView.setState({ missed: failedOf(e) });
    // Its names stay, for the widget to say which view is gone; none of its rows, here nor on the device. With no
    // `mark`: made again as it was, nothing of it has changed, and its rows have to come.
    const { own: _drawn, ...names } = had ?? {};
    const list =
      over === "gone" && had ? ({ ...names, mark: "", rows: [], total: 0 } as ViewFirst) : null;
    useShownView.setState({ ...NOTHING, list, over });
    if (list) await keep(viewFile(v), { of, at: Date.now(), list, gone: true } satisfies Kept);
    else await deviceFiles.remove(viewFile(v)).catch(() => undefined);
  }
}

/** The widget opens on the list it kept, if it is of this account: it says since when it is until another comes. */
export async function openView(v: ViewOf) {
  const kept = await readJson<Partial<Kept>>(deviceFiles, viewFile(v));
  const of = memoriesKey(useStore.getState());
  if (kept?.of !== of || typeof kept.at !== "number") return;
  const list = parseViewFirst(kept.list);
  if (!list) return;
  const { at, gone } = kept;
  shownOf = of;
  useShownView.setState(
    gone ? { ...NOTHING, list, over: "gone" } : { ...NOTHING, list, at, kept: true },
  );
}
