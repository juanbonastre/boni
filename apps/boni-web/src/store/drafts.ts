/**
 * What is written for Boni and not sent: each conversation's draft and what is pointed at.
 */

import { type Draft, draftIn, withDraft } from "../core/drafts.ts";
import { addPointed, type Pointed, pointKey } from "../core/pointing.ts";
import { withSaid } from "../core/voice.ts";
import { phoneLayout } from "../host.ts";
import { ownWindow } from "./connection.ts";
import { openBoniWindow } from "./screen.ts";
import { get, hostRef, type Outgoing, type State, set } from "./state.ts";

/** The open conversation's unsent message (core/drafts.ts): its text and what the owner pointed at for it. */
export const draftOf = (s: Pick<State, "conversationId" | "chatDrafts">): Draft =>
  draftIn(s.chatDrafts, s.conversationId);
export const putDraft = (change: (d: Draft) => Draft) =>
  set((s) => ({ chatDrafts: withDraft(s.chatDrafts, s.conversationId, change) }));
export const setDraftText = (text: string) => putDraft((d) => ({ ...d, text }));
/** What was dictated goes after what that conversation's bar has, which may not be the one open now (D-124). */
export function sayInDraft(conversation: string | null, said: string) {
  set((s) => ({
    chatDrafts: withDraft(s.chatDrafts, conversation, (d) => ({
      ...d,
      text: withSaid(d.text, said),
    })),
  }));
}
/** Takes a chip off the bar. */
export const unpoint = (key: string) =>
  putDraft((d) => ({ ...d, pointed: d.pointed.filter((p) => pointKey(p.ref) !== key) }));
/**
 * What the pointer marked goes to the bar as chips, for the next message; pointing ends and the conversation opens
 * over the screen, to write it.
 */
export function pointAt(more: readonly Pointed[]) {
  if (more.length) putDraft((d) => ({ ...d, pointed: addPointed(d.pointed, more) }));
  set({ pointing: false });
  // Open as it was left: an open one stays where it is (docked, it would take the Bandeja's place and put away the
  // card just pointed at).
  if (get().boniWindow === "closed") openBoniWindow();
}
/**
 * Pointing on or off (`Ctrl+Shift+E`, the bar's «Señalar»): on the desktop, over a screen with something to point at
 * (not the conversation's own, not under Ajustes, the search or the trash, as `Ctrl+E`).
 */
export function setPointing(on: boolean) {
  const s = get();
  // Pointing is for the conversation, which a window of its own has not (task 170).
  const may =
    !ownWindow &&
    !phoneLayout() &&
    s.view.kind !== "chat" &&
    !s.settingsOpen &&
    !s.findOpen &&
    s.trash == null;
  set({ pointing: on && may });
}
export const togglePointing = () => setPointing(!get().pointing);
/** A file of the page's (dropped, or chosen in the page's own dialog) as its host sends one; null where it cannot. */
export function outgoing(file: File): Outgoing | null {
  const up = hostRef.uploadFile;
  return up
    ? {
        name: file.name,
        size: file.size,
        send: (progress, place, name) => up(file, progress, place, name),
      }
    : null;
}
