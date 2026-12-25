/** An invented person's days as a phone would record them, for the tests of the series. */
import type { ObsInput, SeriesDef } from "@boni/store";

const MIN = 60_000;
/** Places of nobody, about a kilometre or more from each other. */
export const PLACES = [
  { lat: 40.4, lon: -3.7 },
  { lat: 40.42, lon: -3.69 },
  { lat: 40.39, lon: -3.73 },
  { lat: 40.45, lon: -3.66 },
] as const;

/** A small generator, so a life that fails can be lived again. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const LOCATION: SeriesDef = {
  name: "Dónde has estado",
  kind: "location",
  columns: [
    { id: "lat", name: "Latitud", type: "number" },
    { id: "lon", name: "Longitud", type: "number" },
    { id: "accuracy", name: "Precisión", type: "number" },
  ],
  roles: { lat: "lat", lon: "lon", accuracy: "accuracy" },
  source: "user:movil",
  integrity: "own",
  sensitivity: "sensitive",
  thirdParty: false,
  keepMonths: null,
  places: [],
};

/** Stays of some hours in the places, with the way between them, points every `every` minutes and some bad ones. */
export function life(from: number, to: number, seed = 1, every = 5): ObsInput[] {
  const rnd = dice(seed);
  const out: ObsInput[] = [];
  let n = 0;
  const say = (at: number, lat: number, lon: number, accuracy = 20) => {
    if (at < to)
      out.push({
        at: Math.round(at),
        n: n++,
        values: { lat: lat + (rnd() - 0.5) / 5000, lon: lon + (rnd() - 0.5) / 5000, accuracy },
      });
  };
  let here: { lat: number; lon: number } = PLACES[0];
  for (let at = from; at < to; ) {
    const until = at + (20 + rnd() * 500) * MIN;
    for (; at < until && at < to; at += every * MIN) {
      if (rnd() < 0.02) say(at, here.lat + 0.03, here.lon, rnd() < 0.5 ? 1500 : 30);
      else say(at, here.lat, here.lon);
    }
    if (rnd() < 0.05) at += 14 * 60 * MIN; // the phone was off
    const next = PLACES[Math.floor(rnd() * PLACES.length)] as { lat: number; lon: number };
    if (next === here) continue;
    for (let i = 1; i < 6; i++, at += 4 * MIN)
      say(
        at,
        here.lat + ((next.lat - here.lat) * i) / 6,
        here.lon + ((next.lon - here.lon) * i) / 6,
      );
    here = next;
  }
  return out;
}
