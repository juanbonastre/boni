/**
 * Invented observations, one month at a time, from a fixed seed (task 178): a location every 10 s that stays at places
 * and travels between them, three devices' state every minute, and messages of 20 to 2,000 characters with a sender
 * and a conversation. Each month has its own seeds, so a month comes out the same whatever order it is made in.
 */

export const START = Date.UTC(2021, 0, 1);
export const DAY = 86_400_000;
const LOC_STEP = 10_000;
const DEV_STEP = 60_000;
/** Two million messages in five years: about 400,000 a year, whatever the number of months generated. */
const MSG_PER_MS = 2_000_000 / (Date.UTC(2026, 0, 1) - START);
/** A word that is rare on purpose: about one message in a thousand has it (the query «a word in a year»). */
export const RARE_WORD = "albaricoque";

/** mulberry32: small, fast and the same on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Place {
  lat: number;
  lon: number;
}

const M_PER_DEG = 111_320;
const HOME_LAT = 40.1;
const HOME_LON = -3.2;
const COS = Math.cos((HOME_LAT * Math.PI) / 180);

function placeAt(r: () => number, minM: number, maxM: number): Place {
  const d = minM + r() * (maxM - minM);
  const a = r() * 2 * Math.PI;
  return {
    lat: HOME_LAT + (d * Math.sin(a)) / M_PER_DEG,
    lon: HOME_LON + (d * Math.cos(a)) / (M_PER_DEG * COS),
  };
}

const placeRng = rng(178);
/** 0 is home, 1 is work, 2..41 are places around, 42..49 are far away (trips). */
export const PLACES: Place[] = [
  { lat: HOME_LAT, lon: HOME_LON },
  placeAt(placeRng, 5_000, 7_000),
  ...Array.from({ length: 40 }, () => placeAt(placeRng, 500, 20_000)),
  ...Array.from({ length: 8 }, () => placeAt(placeRng, 100_000, 300_000)),
];

/** Metres between two points, on the plane (good to a few metres at these distances). */
export function metres(aLat: number, aLon: number, b: Place): number {
  const dy = (aLat - b.lat) * M_PER_DEG;
  const dx = (aLon - b.lon) * M_PER_DEG * COS;
  return Math.sqrt(dx * dx + dy * dy);
}

export interface Month {
  key: string;
  start: number;
  end: number;
  loc: { n: number; t: Float64Array; lat: Float64Array; lon: Float64Array };
  dev: {
    n: number;
    device: Uint8Array;
    t: Float64Array;
    battery: Uint8Array;
    charging: Uint8Array;
    network: Uint8Array;
  };
  msg: { n: number; t: Float64Array; sender: string[]; conversation: string[]; text: string[] };
}

export function monthBounds(index: number): { key: string; start: number; end: number } {
  const y = 2021 + Math.floor(index / 12);
  const m = index % 12;
  return {
    key: `${y}-${String(m + 1).padStart(2, "0")}`,
    start: Date.UTC(y, m, 1),
    end: Date.UTC(y, m + 1, 1),
  };
}

interface Stay {
  place: number;
  ms: number;
}

/** A day's stays in order: weekdays home, work, maybe somewhere, home; weekends a few places; now and then a trip. */
function dayPlan(r: () => number, weekday: number): Stay[] {
  const h = 3_600_000;
  const other = () => (r() < 0.02 ? 42 + Math.floor(r() * 8) : 2 + Math.floor(r() * 40));
  if (weekday >= 1 && weekday <= 5) {
    const stays: Stay[] = [
      { place: 0, ms: 7.5 * h + r() * h },
      { place: 1, ms: 7.5 * h + r() * 2 * h },
    ];
    if (r() < 0.4) stays.push({ place: other(), ms: h + r() * 2 * h });
    stays.push({ place: 0, ms: DAY });
    return stays;
  }
  const stays: Stay[] = [{ place: 0, ms: 9.5 * h + r() * 2 * h }];
  const outings = 1 + Math.floor(r() * 3);
  for (let i = 0; i < outings; i++) stays.push({ place: other(), ms: h + r() * 2 * h });
  stays.push({ place: 0, ms: DAY });
  return stays;
}

const SPEED = 12; // metres per second, a trip by car in town

function location(index: number, start: number, end: number): Month["loc"] {
  const r = rng(1_000 + index);
  const n = Math.round((end - start) / LOC_STEP);
  const t = new Float64Array(n);
  const lat = new Float64Array(n);
  const lon = new Float64Array(n);
  let i = 0;
  for (let day = start; day < end; day += DAY) {
    // Segments: a stay [from, to) at a place, or a trip [from, to) between two.
    const segs: { from: number; to: number; a: Place; b: Place }[] = [];
    let cursor = day;
    let here = PLACES[0] as Place;
    for (const stay of dayPlan(r, new Date(day).getUTCDay())) {
      const there = PLACES[stay.place] as Place;
      const travel = (metres(here.lat, here.lon, there) / SPEED) * 1000;
      if (travel > 0) segs.push({ from: cursor, to: cursor + travel, a: here, b: there });
      cursor += travel;
      segs.push({ from: cursor, to: cursor + stay.ms, a: there, b: there });
      cursor += stay.ms;
      here = there;
    }
    let s = 0;
    for (let ts = day; ts < day + DAY && i < n; ts += LOC_STEP, i++) {
      while (s < segs.length - 1 && (segs[s] as (typeof segs)[0]).to <= ts) s++;
      const seg = segs[s] as (typeof segs)[0];
      const f = seg.a === seg.b ? 0 : Math.min(1, (ts - seg.from) / (seg.to - seg.from));
      const jitter = 6 / M_PER_DEG;
      t[i] = ts;
      lat[i] = seg.a.lat + (seg.b.lat - seg.a.lat) * f + (r() - 0.5) * jitter;
      lon[i] = seg.a.lon + (seg.b.lon - seg.a.lon) * f + ((r() - 0.5) * jitter) / COS;
    }
  }
  return { n: i, t, lat, lon };
}

function devices(index: number, start: number, end: number): Month["dev"] {
  const r = rng(2_000 + index);
  const per = Math.round((end - start) / DEV_STEP);
  const n = per * 3;
  const out = {
    n,
    device: new Uint8Array(n),
    t: new Float64Array(n),
    battery: new Uint8Array(n),
    charging: new Uint8Array(n),
    network: new Uint8Array(n),
  };
  const battery = [80, 60, 90];
  const charging = [0, 0, 0];
  const network = [0, 0, 0];
  let i = 0;
  for (let k = 0; k < per; k++) {
    const ts = start + k * DEV_STEP;
    const hour = new Date(ts).getUTCHours();
    for (let d = 0; d < 3; d++, i++) {
      let b = battery[d] as number;
      let c = charging[d] as number;
      if (c) b = Math.min(100, b + 1);
      else b = Math.max(1, b - (0.05 + r() * 0.25) * (d + 1));
      if (b >= 100) c = 0;
      if (b < 15 || (d === 0 && hour === 23 && r() < 0.05)) c = 1;
      if (r() < 0.01) network[d] = Math.floor(r() * 3);
      battery[d] = b;
      charging[d] = c;
      out.device[i] = d;
      out.t[i] = ts;
      out.battery[i] = Math.round(b);
      out.charging[i] = c;
      out.network[i] = network[d] as number;
    }
  }
  return out;
}

const syl = [
  "ma",
  "pe",
  "ri",
  "so",
  "lu",
  "ta",
  "ne",
  "co",
  "di",
  "ba",
  "ve",
  "lo",
  "ga",
  "fi",
  "ru",
  "te",
  "mo",
  "sa",
];
const wordRng = rng(3);
const WORDS = Array.from({ length: 3_000 }, () => {
  let w = "";
  const k = 1 + Math.floor(wordRng() * 4);
  for (let j = 0; j < k; j++) w += syl[Math.floor(wordRng() * syl.length)];
  return w;
});

function messages(index: number, start: number, end: number): Month["msg"] {
  const r = rng(4_000 + index);
  const n = Math.round((end - start) * MSG_PER_MS);
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let ts = start + r() * (end - start);
    // Fewer at night: a message between 0 and 7 o'clock is moved to the day four times in five.
    if ((ts % DAY) / 3_600_000 < 7 && r() < 0.8) ts += 9 * 3_600_000;
    t[i] = Math.floor(Math.min(end - 1, ts));
  }
  t.sort();
  const sender: string[] = new Array(n);
  const conversation: string[] = new Array(n);
  const text: string[] = new Array(n);
  for (let i = 0; i < n; i++) {
    // Few people write most: the square of a uniform number leans to the first ones.
    sender[i] = `contacto-${Math.floor(r() * r() * 300)}`;
    conversation[i] = `conversacion-${Math.floor(r() * r() * 500)}`;
    const len = Math.round(20 * 100 ** r()); // 20 to 2,000 characters, most of them short
    const parts: string[] = [];
    let size = 0;
    const rare = r() < 0.001;
    while (size < len) {
      const w =
        rare && parts.length === 3 ? RARE_WORD : (WORDS[Math.floor(r() * WORDS.length)] as string);
      parts.push(w);
      size += w.length + 1;
    }
    text[i] = parts.join(" ").slice(0, Math.max(len, rare ? 40 : 0));
  }
  return { n, t, sender, conversation, text };
}

export function month(index: number): Month {
  const { key, start, end } = monthBounds(index);
  return {
    key,
    start,
    end,
    loc: location(index, start, end),
    dev: devices(index, start, end),
    msg: messages(index, start, end),
  };
}
