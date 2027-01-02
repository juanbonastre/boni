/**
 * How many times each part of Boni is used on this device (D-199): counted by the name of the part alone, kept here
 * until the server has it, and sent to the person's own server and nowhere else.
 */

import type { UseCounts, UsePart } from "@boni/views";
import { inAccount } from "../core/account.ts";
import { ApiError, mayHaveArrived } from "../core/api.ts";
import { today } from "../core/clock.ts";
import { oneMore, partsOn, screenPart, whichScreen, without } from "../core/parts.ts";
import { useVoice } from "../voice.ts";
import { agent, away, isOffline, onPhone } from "./connection.ts";
import { get, hostRef, type State, useStore } from "./state.ts";

/** One list for all the windows of this device, and for the phone's widgets, which are drawn with the app closed. */
const KEPT = "boni:uses";
/** What is counted goes every so often, and not as the app opens, which has more to do. */
const EVERY_MS = 5 * 60_000;
const FIRST_MS = 60_000;

interface Kept {
  /** Whose: the server and the account. What is another's is never sent. */
  of: string;
  days: UseCounts;
}
const whose = () => {
  const { settings } = get();
  return !away && inAccount(settings) ? `${settings.serverUrl} ${settings.user}` : null;
};
function read(of: string): UseCounts {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Kept | null;
    return k?.of === of && typeof k.days === "object" && k.days ? k.days : {};
  } catch {
    return {};
  }
}
function write(of: string, days: UseCounts) {
  try {
    if (Object.keys(days).length) localStorage.setItem(KEPT, JSON.stringify({ of, days }));
    else localStorage.removeItem(KEPT);
  } catch {
    // Only a count.
  }
}

/** A part was used just now. */
export function used(part: UsePart) {
  const of = whose();
  if (of) write(of, oneMore(read(of), today(), part));
}
/** Opens something in the main window from a widget of the computer. */
export function openFromWidget(screen: string) {
  used("widget.open");
  hostRef.desktop?.openMain(screen);
}
/** The account leaves this device: its counts too. */
export function forgetUses() {
  old = false;
  try {
    localStorage.removeItem(KEPT);
  } catch {
    // Nothing kept then.
  }
}

let next = Date.now() + FIRST_MS;
/** The server does not take them (it is from before them): asked again the next time Boni starts. */
let old = false;
/** Sends what was counted, if it is time: once it may have arrived it is never sent again, so none counts twice. */
export async function sendUses() {
  const of = whose();
  if (!of || old || Date.now() < next || isOffline(get())) return;
  next = Date.now() + EVERY_MS;
  const days = read(of);
  if (!Object.keys(days).length) return;
  try {
    await agent.uses(days);
  } catch (e) {
    if (whose() !== of) return;
    const status = e instanceof ApiError ? e.status : 0;
    old = status === 404;
    // Refused for what it is (400), it never would be taken: it goes, and what is counted from now on does not wait for it.
    if (!mayHaveArrived(e) && status !== 400) return;
  }
  // Signed out meanwhile: what is kept now is another account's.
  if (whose() === of) write(of, without(read(of), days));
}

/**
 * Used with no connection, if there still is none in a moment: an app just opened, or back on the screen, says that it has
 * none until its live connection is up.
 */
const CONNECTS_MS = 5_000;
function withoutServer(part: UsePart) {
  if (isOffline(get())) setTimeout(() => isOffline(get()) && used(part), CONNECTS_MS);
}

/** What was on the screen the last time it was looked at, and which one it was; null: nobody sees it. */
let on: { parts: ReadonlySet<UsePart>; which: string } | null = null;
/** What was open over the screen when it was last left: it is not opened again by coming back. */
let left: ReadonlySet<UsePart> = new Set(["over.boni"]);
function look(app: boolean) {
  const s = get();
  const hidden = document.visibilityState === "hidden" || !s.ready || !whose();
  // The computer makes Boni's window unseen to send what waits, and says that it is visible: nobody is in it yet.
  if (hidden || (!on && hostRef.desktop && !document.hasFocus())) {
    left = on?.parts ?? left;
    on = null;
    return;
  }
  const parts = partsOn(s, onPhone());
  const which = whichScreen(s, onPhone());
  if (!on && app)
    used(hostRef.phone ? "app.phone" : hostRef.desktop ? "app.desktop" : "app.browser");
  const was = on?.parts ?? left;
  for (const part of parts) {
    // One page after another is two: which one it was is only looked at here.
    const screen = part === screenPart(s, onPhone());
    if (screen ? on?.which === which && was.has(part) : was.has(part)) continue;
    used(part);
    if (screen) withoutServer("offline.read");
  }
  on = { parts, which };
}
/** How many things wait for the server: what is written without it. */
const waiting = (s: State) => s.waits.unsent.length + s.waits.made.length + s.pending;

/** Counts from now on what is opened, said and written in this window (`init`); `app`: it is the app's own, not a page's apart. */
export function watchUses(app: boolean) {
  look(app);
  document.addEventListener("visibilitychange", () => look(app));
  window.addEventListener("focus", () => look(app));
  useStore.subscribe((s, prev) => {
    look(app);
    if (waiting(s) > waiting(prev)) withoutServer("offline.write");
  });
  useVoice.subscribe((v, prev) => {
    if (v.phase === "listening" && prev.phase !== "listening")
      used(v.talk ? "voice.talk" : "voice.dictation");
  });
}
