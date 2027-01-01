/**
 * The desktop's windows of their own: what opens in one, and back to the main one.
 */

import { draftIn } from "../core/drafts.ts";
import { onlyHere } from "../core/leaving.ts";
import { creating } from "../core/unsent.ts";
import { addHeld, heldKept, holdsCells } from "./behind.ts";
import { sendUnsent } from "./catchUp.ts";
import { offlineCopy, ownWindow } from "./connection.ts";
import { flushPage, pageStored } from "./pages.ts";
import { flushRowBody } from "./sending.ts";
import { get, hostRef, unsent } from "./state.ts";
import { toast } from "./toasts.ts";

export const inOwnWindow = () => ownWindow;
/** The open screen as the shell names it, for the ones another window can open; "" for the rest. */
export function screenShown(): string {
  const { view, conversationId } = get();
  if (view.kind === "page") return `page:${view.id}`;
  if (view.kind === "chat") return conversationId ? `conversation:${conversationId}` : "talk";
  if (view.kind === "collection") return `collection:${view.type}`;
  return view.kind === "row" ? `note:${view.id}` : "";
}
/** Whether a page or a collection can be taken to a window of its own here: the desktop app's main window. */
export const opensWindows = () => !ownWindow && !!hostRef.desktop?.openWindow;
/** How long a window waits for what was just typed to reach the server, to open with it. */
const WINDOW_WAIT_MS = 1500;
/** A page or a collection in a window of its own (`page:<id>`, `collection:<id>`), what was being written sent first. */
export async function openInWindow(screen: string) {
  const page = screen.startsWith("page:") ? screen.slice(5) : "";
  flushPage();
  const sent = Promise.all([flushRowBody(), page ? pageStored(page) : true]);
  await Promise.race([sent, new Promise((done) => setTimeout(done, WINDOW_WAIT_MS))]);
  // Made here and not on the server yet: another window would find no page.
  if (page && creating(unsent, page)) return toast(get().t("window.notYet"));
  hostRef.desktop?.openWindow?.(screen);
}
/** A window of its own closed: what it could not send, and the cells it left undecided, are this one's. */
export async function leftElsewhere() {
  if (holdsCells) addHeld(await heldKept());
  offlineCopy.takeSent();
  await sendUnsent();
}
/**
 * What this window shows, in the main one, and this one closed. Not while something here is saved nowhere, which would
 * go with it: a text over its limit, a form being filled in, a message that did not arrive or is not sent.
 */
export async function backToMain() {
  flushPage();
  await Promise.race([flushRowBody(), new Promise((done) => setTimeout(done, WINDOW_WAIT_MS))]);
  const s = get();
  const talking =
    s.view.kind === "chat" &&
    (s.chatBusy || !!s.chat.at(-1)?.error || !!draftIn(s.chatDrafts, s.conversationId).text);
  if (onlyHere() || (s.panel && s.panelEdited) || talking) return toast(s.t("window.holds"));
  hostRef.desktop?.openMain(screenShown() || undefined);
  hostRef.desktop?.closeWindow?.();
}
