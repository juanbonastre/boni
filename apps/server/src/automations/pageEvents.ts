/**
 * What a page starts by itself (docs/automatizaciones.md §5.9, AU-116, AU-131, phase F17): the automation of a control the
 * owner has just changed by hand («Al cambiar»), or of a page he has just opened («Al abrir»). The app says which; what
 * it starts, what it passes and his word are read from the saved page, as a button's (buttons.ts `startAutomation`).
 *
 * Nobody pressed anything, so the server holds four things, whatever the app does:
 * - Only his hand is an event. What an automation, the assistant, a link or an undo puts in a control starts nothing,
 *   because nothing here runs on a saved change: no automation can start itself.
 * - One that writes his data, uses the AI, or tells or asks starts only with his word (`PageEvent.acts`), judged by the
 *   version that runs now (`doesAlone`).
 * - Opening a page again with nothing changed since gives what it gave: it does not start again for a minute. One that
 *   writes, uses the AI or tells does not either, whatever changed in his data; only another value of a control counts.
 * - Past `EVENT_STARTS` in a minute, an automation is not started by an event until some of them are a minute old.
 */
import type { UserStore } from "@boni/store";
import { controlsOf, PAGE_EVENTS, type PageEventKind, pageEventAt } from "@boni/views";
import { type Out, startAutomation } from "../buttons.ts";
import { getPage } from "../pages.ts";
import { heldNow } from "./controls.ts";
import { startableOf } from "./pages.ts";
import type { RunHand } from "./runs.ts";

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MINUTE = 60_000;
/** The most starts by an event of one automation in a minute: far over a person's pace, far under a flood. */
export const EVENT_STARTS = 30;

/** What the events of an account's pages started in the last minute: kept in memory, a restart forgets it. */
interface Recent {
  /** By automation: when. */
  starts: Map<string, number[]>;
  /** By page: the last opening that started something, and what the page and the data were. */
  opened: Map<string, { at: number; as: string }>;
}
const recent = new WeakMap<UserStore, Recent>();
const recentOf = (store: UserStore): Recent => {
  const r = recent.get(store) ?? { starts: new Map(), opened: new Map() };
  recent.set(store, r);
  return r;
};

/** `{ page, block, event: "change" }` or `{ page, event: "open" }`; 200 with no automation when there is nothing to do. */
export async function startEvent(
  store: UserStore,
  b: Record<string, unknown>,
  hand: RunHand,
): Promise<Out> {
  const event = b.event as PageEventKind;
  if (
    !PAGE_EVENTS.includes(event) ||
    typeof b.page !== "string" ||
    !ID.test(b.page) ||
    (event === "change" ? typeof b.block !== "string" || !ID.test(b.block) : b.block !== undefined)
  )
    return { status: 400, body: { error: "bad-request" } };
  const page = getPage(store, b.page);
  if (!page) return { status: 404, body: { error: "not-found" } };
  const at = pageEventAt(page.spec, event, b.block as string | undefined);
  // Set aside in another window since: nothing to start, and nothing to say.
  if (!at) return { status: 200, body: { automation: null } };
  const { flow, inputs, acts } = at.start;
  const a = startableOf(store, flow);
  // Another's device starts nothing, whatever it is; said before what he would have to tick.
  if (hand.trust !== "personal") return { status: 409, body: { error: "not-personal" } };
  if (a?.enabled && a.does.length && acts !== true)
    return { status: 409, body: { error: "needs-word", automation: flow, does: a.does } };
  const r = recentOf(store);
  const starts = (r.starts.get(flow) ?? []).filter((t) => hand.now - t < MINUTE);
  const as = JSON.stringify([
    flow,
    store.journal.automation(flow)?.published ?? null,
    // What it does would be done twice, and its own rows change the version.
    a?.does.length ? null : store.version(),
    heldNow(controlsOf(page.spec.blocks)),
  ]);
  const last = r.opened.get(page.id);
  if (event === "open" && last?.as === as && hand.now - last.at < MINUTE)
    return { status: 200, body: { automation: null } };
  if (starts.length >= EVENT_STARTS) return { status: 429, body: { error: "too-often" } };
  const from = {
    block: at.control?.id ?? "",
    button: at.control?.name ?? "",
    event,
    ...(acts ? { acts } : {}),
  };
  const out = await startAutomation(store, page, { flow, inputs }, from, hand);
  // A flow of before starts by a button alone.
  if (!out) return { status: 409, body: { error: "not-for-pages" } };
  if (out.status === 200) {
    r.starts.set(flow, [...starts, hand.now]);
    if (event === "open") r.opened.set(page.id, { at: hand.now, as });
  }
  return out;
}
