/**
 * What Boni remembers of the person, and what is shared with others, as their screens show it.
 */

import { ApiError } from "../core/api.ts";
import { keepWords, wordsTouched } from "../core/corrections.ts";
import { focusMemory, type MemoryItem, type MemoryPart } from "../core/memories.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import type { OwnShares, SharedCollection } from "../core/shared.ts";
import { agent, configured } from "./connection.ts";
import { SHARED_REFUSALS } from "./conversations.ts";
import { errorText, get, type State, set } from "./state.ts";
import { placeNow, toast, toastUndo } from "./toasts.ts";

/** Whose what Boni remembers is, so another account's never shows. */
export const memoriesKey = (s: Pick<State, "settings">) =>
  `${s.settings.serverUrl}|${s.settings.user}`;
export const showMemory = () => set({ view: { kind: "memory" }, panel: null });
export const showShared = (c: Pick<SharedCollection, "owner" | "id">) =>
  set({ view: { kind: "shared", owner: c.owner.id, type: c.id }, panel: null });
/** What others share with this account, for the sidebar; a server from before has none. Not reached, what there was stays. */
export async function loadShared() {
  if (!configured(get().settings)) return;
  const of = memoriesKey(get());
  try {
    const list = await agent.sharedWithMe();
    if (of === memoriesKey(get())) set({ shared: { of, list } });
  } catch {
    // Asked again as the window comes back to the front.
  }
}
export const askShare = (type: string | null) => set({ sharing: type });
/** What it shares with others; null when it could not be read. */
export async function loadShares(): Promise<OwnShares | null> {
  if (!configured(get().settings)) return null;
  const of = memoriesKey(get());
  try {
    const shares = await agent.shares();
    sharesNow(of, shares);
    return shares;
  } catch {
    return null;
  }
}
export function sharesNow(of: string, shares: OwnShares) {
  if (of === memoriesKey(get())) set({ shares: { of, ...shares } });
}
/**
 * «Memoria»: what Boni remembers. Why it could not be read («old»: a server from before it), or null. What was read
 * stays while it cannot be read again.
 */
export async function loadMemories(): Promise<NotLoaded | "old" | null> {
  if (!configured(get().settings)) return null;
  const of = memoriesKey(get());
  const asked = ++memoriesAsked;
  // Read or changed here after this was asked, or of another account: what comes is not what there is.
  const late = () => asked < memoriesShown || of !== memoriesKey(get());
  try {
    const list = await agent.memories();
    if (late()) return null;
    const { memories } = get();
    const had = memories?.of === of ? [...memories.list, ...memories.gone] : [];
    // Taken out elsewhere while he writes on it: it stays on the screen with his words until he puts it away.
    const gone = had.filter((m) => !list.some((x) => x.id === m.id) && wordsTouched(m.id));
    memoriesShown = asked;
    set({ memories: { of, list, gone } });
    keepWords([...list, ...gone].map((m) => m.id));
    return null;
  } catch (e) {
    if (late()) return null;
    return e instanceof ApiError && e.status === 404 ? "old" : failedOf(e);
  }
}
/** The times «Memoria» was asked for or changed, and which of them its list shows: an answer from before it is late. */
let memoriesAsked = 0;
let memoriesShown = 0;
/** What a change of «Memoria» made here leaves in the list of the account that made it. */
function memoriesNow(of: string, change: (list: MemoryItem[]) => MemoryItem[]) {
  if (of !== memoriesKey(get())) return;
  memoriesShown = ++memoriesAsked;
  set((s) => ({ memories: s.memories && { ...s.memories, list: change(s.memories.list) } }));
}
/** A change's notice with its «Deshacer», for the account that made it. */
function memoryDone(of: string, said: string, m: MemoryItem, undo: number | null, place: string) {
  if (of !== memoriesKey(get())) return;
  if (undo === null) toast(said);
  else toastUndo(said, () => undoMemory(of, undo, m.id, place), place);
}
/** A change of «Memoria» taken back, and the list as it is then; not reached, its «Deshacer» is still there. */
async function undoMemory(of: string, seq: number, id: string, place: string) {
  // The notice outlives a change of account: another's store has another change under that number.
  if (of !== memoriesKey(get())) return;
  const t = get().t;
  try {
    await agent.undoHand([seq]);
    if (of !== memoriesKey(get())) return;
    toast(t("audit.undone"));
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    if (e instanceof ApiError && e.status < 500)
      toast(e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    else toastUndo(errorText(t, e), () => undoMemory(of, seq, id, place), place);
    return;
  }
  await loadMemories();
  focusMemory(id);
}
/** Why a change of «Memoria» was not made, in words. Changed or taken out elsewhere: the list is read again. */
async function memoryRefused(of: string, e: unknown, id: string): Promise<string> {
  const t = get().t;
  if (!(e instanceof ApiError) || of !== memoriesKey(get())) return errorText(t, e);
  if (e.status === 409 || e.status === 404) {
    await loadMemories();
    // Gone from the screen too, unless he was writing on it: then it says so itself.
    if (e.status === 404 && !wordsTouched(id) && of === memoriesKey(get())) toast(t("memory.gone"));
    return t(e.status === 409 ? "memory.changed" : "memory.gone");
  }
  if (SHARED_REFUSALS.has(e.code)) return t("mail.error.personal-device-only");
  return e.status === 401 ? errorText(t, e) : t("memory.failed");
}
/** His words for one, the part it goes to, or his «Sí» (its own words again); why not, in words, or null once done. */
export async function changeMemory(
  m: MemoryItem,
  to: { text?: string; part?: MemoryPart },
): Promise<string | null> {
  const place = placeNow();
  const of = memoriesKey(get());
  try {
    const { memory, undo } = await agent.changeMemory(m, to);
    if (memory) memoriesNow(of, (list) => list.map((x) => (x.id === memory.id ? memory : x)));
    else await loadMemories();
    const t = get().t;
    const said =
      to.part !== undefined
        ? t("memory.moved", { part: t(`memory.part.${to.part}`) })
        : t(m.state === "asks" ? "inbox.memory.kept" : "memory.corrected");
    memoryDone(of, said, m, undo, place);
    return null;
  } catch (e) {
    return memoryRefused(of, e, m.id);
  }
}
/** One out of what Boni remembers, with «Deshacer»; why not, in words, or null once done. */
export async function forgetMemory(m: MemoryItem): Promise<string | null> {
  const place = placeNow();
  const of = memoriesKey(get());
  try {
    const undo = await agent.forgetMemory(m);
    memoriesNow(of, (list) => list.filter((x) => x.id !== m.id));
    memoryDone(of, get().t("memory.removed"), m, undo, place);
    return null;
  } catch (e) {
    return memoryRefused(of, e, m.id);
  }
}
