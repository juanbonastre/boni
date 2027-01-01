/**
 * The Papelera: what it holds, and back from it or gone for good.
 */

import { SYS } from "@boni/views";
import { automationsClient } from "../automations/client.ts";
import type { TrashItem } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { afterMyData, loadTree } from "./collections.ts";
import { agent, isOffline, orOffline, rowsChanged, whyNot } from "./connection.ts";
import { loadConversations } from "./conversations.ts";
import { broughtBack } from "./editing.ts";
import { loadPages } from "./lists.ts";
import { reloadShown } from "./pages.ts";
import { backAgain } from "./sending.ts";
import { get, set } from "./state.ts";
import { toast } from "./toasts.ts";
import { isBack, loadRows } from "./views.ts";

/** «Papelera»: its first page of what was deleted. */
export async function loadTrash() {
  try {
    const r = await agent.trash();
    set({ trash: r.items, trashNext: r.next, trashPurge: r.purge });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
/** What of the pages is in the trash, for the links to them (asked once for all that are drawn together). */
let askingTrashed: Promise<void> | null = null;
export const loadTrashedPages = () => {
  askingTrashed ??= agent
    .trashedPages()
    .then((trashedPages) => set({ trashedPages }))
    .catch(() => undefined)
    .finally(() => {
      askingTrashed = null;
    });
  return askingTrashed;
};
/** The next ones, after those already shown. */
export async function moreTrash() {
  const { trash, trashNext } = get();
  if (!trash || !trashNext) return;
  try {
    const r = await agent.trash(trashNext);
    // Closed, or asked twice, meanwhile.
    if (get().trash && get().trashNext === trashNext)
      set({ trash: [...(get().trash ?? []), ...r.items], trashNext: r.next });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
export const closeTrash = () => set({ trash: null, trashNext: null });

/** «Restaurar»: each kind back where it was, by the route of its own Undo, and out of the list. */
export async function restoreFromTrash(item: Pick<TrashItem, "kind" | "id"> & Partial<TrashItem>) {
  const t = get().t;
  try {
    if (item.kind === "page") {
      await broughtBack(agent.restorePage(item.id));
      await backAgain(item.id);
      // Asked again, its list too when it is open: other pages may come back with it.
      await Promise.all([loadPages(), get().trash ? loadTrash() : null]);
      toast(t("page.restored"));
      return;
    }
    if (item.kind === "row") {
      const type = item.type ?? "";
      const got = await broughtBack(agent.restoreRow(item.id));
      isBack(item.id);
      await backAgain(item.id);
      if (got?.collection) await afterMyData();
      rowsChanged(type);
      await Promise.all([reloadShown(type), loadTree()]);
      if (got?.collection) {
        set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
        return toast(t("db.restoredWith", { name: got.collection }));
      }
    } else if (item.kind === "automation") {
      // Off, as from «Eliminadas» (AU-191).
      await broughtBack(automationsClient(agent).restore(item.id));
      void loadRows(SYS.automations.id);
      set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
      return toast(t("auto.del.recovered", { name: item.title ?? "" }));
    } else if (item.kind === "view") {
      const name = (await broughtBack(agent.restoreOwnView(item.id)))?.name ?? item.title ?? "";
      set((s) => ({
        trash: s.trash?.filter((x) => x.id !== item.id) ?? null,
        // Where it is used is drawn with it again.
        refreshTick: s.refreshTick + 1,
      }));
      return toast(t("views.restored", { name }));
    } else if (item.kind === "collection") {
      await broughtBack(agent.restoreRow(SYS.data.row + item.id));
      await afterMyData();
      // Asked again: the ones it was in come back with it, and it says the name it has now.
      if (get().trash) await loadTrash();
      const now = get().dataTypes?.find((x) => x.id === item.id)?.name ?? item.title ?? "";
      return toast(t("tree.restored", { name: now }));
    } else {
      await broughtBack(agent.restoreConversation(item.id));
      await loadConversations();
    }
    set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
    toast(t(item.kind === "row" ? "db.restored" : "chats.restored"));
  } catch (e) {
    if (item.kind === "view" && e instanceof ApiError && e.code === "too-many")
      return toast(t("views.err.too-many"));
    toast(whyNot(e, item.kind === "page" || item.kind === "collection" ? item.kind : "row"));
  }
}

/** Why nothing was deleted for good; with no answer or a server that failed, that trying again may work. */
const purgeError = (e: unknown) =>
  isOffline(get()) || (e instanceof ApiError && e.status < 500)
    ? whyNot(e, "row")
    : get().t("trash.failed");
/** «Borrar para siempre», pressed twice: gone with its history, and no «Deshacer» (D-73). */
export async function purgeFromTrash(item: Pick<TrashItem, "kind" | "id">) {
  const t = get().t;
  try {
    // Gone already, from another tab: it is what was asked.
    await broughtBack(agent.purge(item.id));
    set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
    toast(t("trash.purgedNow"));
    if (item.kind === "page" && get().trashedPages) void loadTrashedPages();
  } catch (e) {
    // Restored meanwhile: the list as it is now.
    if (e instanceof ApiError && e.status === 409) {
      toast(t("trash.back"));
      if (get().trash) await loadTrash();
    } else toast(purgeError(e));
  }
}
/** «Vaciar», pressed twice: all that was there when the list was read, also what it has not shown yet. */
export async function emptyTrash() {
  const latest = get().trash?.[0];
  if (!latest) return;
  try {
    await agent.emptyTrash(latest.deleted);
    if (get().trashedPages) void loadTrashedPages();
    // What went in it since. The automations and the collections stay (D-145): with one of them it is not said empty.
    if (get().trash) await loadTrash();
    const kept = get().trash?.some((x) => x.kind === "automation" || x.kind === "collection");
    toast(get().t(kept ? "trash.purgedNow" : "trash.emptied"));
  } catch (e) {
    toast(purgeError(e));
    if (get().trash) await loadTrash();
  }
}
