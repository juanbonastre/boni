/**
 * Asking the internet from the chat, on the server's side (docs/internet.md IN-32, D-121): the switch of Ajustes, how many
 * questions went out today and what they cost. The question itself is the core's (`search.ts` of @boni/agent) and its
 * provider is made with the others, in «Modelos» (`AccountModels.searcher`).
 *
 * The day's questions are counted as they go out, in the store: one that failed or was cut counts, a restart does not
 * reset them, and what a loop could spend in a day has a known end.
 */
import { SEARCH_LIMITS } from "@boni/agent";
import { fromLocal, todayIn } from "@boni/calendar";
import type { UserStore } from "@boni/store";
import { dayOf } from "./automations/mailCap.ts";

const OFF = "agent/search-off";
const COUNT = "search";

/** «Boni puede salir a internet desde el chat», to search (here) and to read a page (webPage.ts): on unless he turned it off. */
export const searchOn = (store: UserStore): boolean => store.setting(OFF) !== "1";
export const setSearchOn = (store: UserStore, on: boolean): void =>
  store.setSetting(OFF, on ? "0" : "1");

/** The questions that may still go out today, and one that goes now. */
export const searchesLeft = (store: UserStore, now: number, zone: string): number =>
  Math.max(0, SEARCH_LIMITS.perDay - store.journal.spent(dayOf(now, zone), COUNT));
export const countSearch = (store: UserStore, now: number, zone: string): void =>
  store.journal.spend(dayOf(now, zone), COUNT, 1);

/** What Ajustes shows: the switch, whether there is a key to ask with, and today's questions with their cost in euros. */
export function searchView(
  store: UserStore,
  o: { now: number; zone: string; key: boolean; usdToEur: number },
): { on: boolean; key: boolean; today: number; max: number; eur: number } {
  const day = todayIn(o.zone, o.now);
  const from = fromLocal(day, 0, o.zone);
  const to = fromLocal(day + 1, 0, o.zone);
  const usd = store.journal
    .spending(from, to)
    .filter((r) => r.role === "searcher")
    .reduce((a, r) => a + r.cost, 0);
  return {
    on: searchOn(store),
    key: o.key,
    today: store.journal.spent(dayOf(o.now, o.zone), COUNT),
    max: SEARCH_LIMITS.perDay,
    eur: usd * o.usdToEur,
  };
}
