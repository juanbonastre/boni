/**
 * «Sitios» (docs/situaciones.md §8, D-179): the places the owner gave a name to, for his situations and for «Dónde has
 * estado», which calls its stays by them. Kept with the store's series (`observations.places`), sensitive as they are: only
 * his personal devices are given them, and no model nor assistant, not even of a situation it may know of.
 */
import { MAX_PLACES, type UserStore } from "@boni/store";
import { nearest } from "./observations/keeper.ts";
import { newPlace } from "./observations/service.ts";
import { placesInUse } from "./situations.ts";

export const PLACE_NAME = 60;

export function placesView(store: UserStore) {
  const used = placesInUse(store);
  return {
    places: store.observations
      .places()
      .map(({ own: _, ...p }) => ({ ...p, used: used.has(p.id) }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
  };
}

type Refusal = "bad" | "taken" | "near" | "full" | "gone";
const same = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" }) === 0;
function named(store: UserStore, name: unknown, but?: string): { name: string } | Refusal {
  const said = typeof name === "string" ? name.replace(/\p{Cc}+/gu, " ").trim() : "";
  if (!said || said.length > PLACE_NAME) return "bad";
  const all = store.observations.places();
  return all.some((p) => p.id !== but && same(p.name, said)) ? "taken" : { name: said };
}

/** Where he is now, by the name he gives it. `near`: he has one there already, and it would be told by either. */
export function addPlace(store: UserStore, body: unknown): { id: string } | Refusal {
  const { name, lat, lon, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (Object.keys(rest).length || typeof lat !== "number" || typeof lon !== "number") return "bad";
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return "bad";
  const n = named(store, name);
  if (typeof n === "string") return n;
  const { observations: obs } = store;
  if (nearest(obs.places(), { lat, lon })) return "near";
  if (obs.places().length >= MAX_PLACES) return "full";
  return { id: obs.putPlace(newPlace(n.name, lat, lon)).id };
}

export function renamePlace(store: UserStore, id: string, body: unknown): "ok" | Refusal {
  const { name, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (Object.keys(rest).length) return "bad";
  const n = named(store, name, id);
  if (n === "bad") return n;
  const p = store.observations.places().find((x) => x.id === id);
  if (!p) return "gone";
  if (typeof n === "string") return n;
  store.observations.putPlace({ ...p, ...n });
  return "ok";
}

/** Forgotten: its stays are only «Estancia» again, and a sign that was of it is not known any more. */
export function forgetPlace(store: UserStore, id: string): "ok" | "gone" {
  if (!store.observations.places().some((p) => p.id === id)) return "gone";
  store.observations.dropPlaces([id]);
  return "ok";
}
