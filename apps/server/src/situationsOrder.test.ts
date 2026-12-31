// His hand, an automation, the clock and the news of his phone, at random, against a plain account of the rules of
// docs/situaciones.md §4 (D-179, D-180): how a situation stands, what begins and ends, and what an automation did. And two
// lives with news told late, where that account cannot say what was known then. Invented data.
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { folder, ZONE } from "./automations/run.test-util.ts";
import {
  addSituation,
  endedByHour,
  lookAtSigns,
  madeByAutomation,
  noteSign,
  removeSituation,
  SITUATIONS,
  sayByAutomation,
  sayByHand,
  situationsView,
  type Turn,
} from "./situations.ts";

const files = folder("order");
afterAll(files.done);
beforeEach(() => {
  SITUATIONS.on = true;
});
afterEach(() => {
  SITUATIONS.on = false;
});
const PHONE = { id: "d_movil", name: "Móvil de ejemplo" };
const MIN = 60_000;
const T0 = Date.UTC(2027, 0, 4, 8); // Monday 09:00 in Madrid.
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
type Act =
  | { at: number; do: "sign"; k: number; on: boolean; tell: number }
  | { at: number; do: "hand"; on: boolean; until?: number }
  | { at: number; do: "auto"; on: boolean; until: number | null };
type SignSpec = { kind: "bluetooth" } | { kind: "hours"; days: string[]; from: string; to: string };
interface Life {
  signs: SignSpec[];
  every: boolean;
  acts: Act[];
}

function lifeOf(seed: number): Life {
  const r = rng(seed);
  const pick = (n: number) => Math.floor(r() * n);
  const phones = 1 + pick(2);
  const hours = pick(3);
  const signs: SignSpec[] = Array.from({ length: phones }, () => ({ kind: "bluetooth" }));
  const clock = (m: number) =>
    `${String(9 + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const ends = [30, 60, 90, 120];
  for (let i = 0; i < hours; i++) {
    const from = pick(3);
    signs.push({
      kind: "hours",
      days: ["monday"],
      from: clock(ends[from] as number),
      to: clock(ends[from + 1 + pick(3 - from)] as number),
    });
  }
  const every = r() < 0.4;
  const on = Array.from({ length: phones }, () => false);
  const acts: Act[] = [];
  let m = 1;
  const n = 4 + pick(7);
  for (let i = 0; i < n; i++) {
    m += 1 + pick(20);
    const at = T0 + m * MIN + 1000 * (1 + pick(50));
    const w = r();
    if (w < 0.55) {
      const k = pick(phones);
      on[k] = !on[k];
      acts.push({
        at,
        do: "sign",
        k,
        on: on[k] as boolean,
        tell: at,
      });
    } else if (w < 0.8)
      acts.push({
        at,
        do: "hand",
        on: r() < 0.5,
        ...(r() < 0.4 ? { until: at + (5 + pick(40)) * MIN } : {}),
      });
    else
      acts.push({
        at,
        do: "auto",
        on: r() < 0.6,
        until: r() < 0.5 ? at + (5 + pick(40)) * MIN : null,
      });
  }
  return { signs, every, acts };
}

let one: ReturnType<typeof files.store> | undefined;
function live(l: Life) {
  one ??= files.store(() => T0);
  const store = one;
  for (const x of situationsView(store, {
    me: PHONE,
    now: T0,
    signedIn: () => true,
    starts: () => [],
  }).situations)
    removeSituation(store, x.id);
  if (store.zone !== ZONE) throw new Error(store.zone);
  const made = addSituation(store, PHONE, { name: "Una", signs: l.signs, every: l.every });
  if (typeof made === "string") throw new Error(`${made} ${JSON.stringify(l.signs)}`);
  const id = made.id;
  const view = (now: number) =>
    situationsView(store, { me: PHONE, now, signedIn: () => true, starts: () => [] }).situations[0];
  const phones = (view(T0)?.signs ?? []).flatMap((s) => (s.kind === "bluetooth" ? s.id : []));
  for (const s of phones) noteSign(store, PHONE, s, "ended", { at: T0, now: T0, still: false });
  lookAtSigns(store, T0);
  const turns: (Turn & { from: string; now: number })[] = [];
  const said: string[] = [];
  const todo = l.acts.map((a) => ({ a, now: a.do === "sign" ? a.tell : a.at }));
  const end = Math.max(...todo.map((t) => t.now), T0 + 130 * MIN) + 70 * MIN;
  const all: { now: number; a?: Act }[] = [...todo];
  for (let t = T0 + MIN; t <= end; t += MIN) all.push({ now: t });
  all.sort((x, y) => x.now - y.now);
  for (const { now, a } of all) {
    const due = (ts: Turn[], from: string) => turns.push(...ts.map((t) => ({ ...t, from, now })));
    due(endedByHour(store, now), "hour");
    due(lookAtSigns(store, now), "clock");
    if (!a) continue;
    if (a.do === "sign")
      due(
        noteSign(store, PHONE, phones[a.k] ?? "", a.on ? "began" : "ended", {
          at: a.at,
          now,
          still: false,
        }) ?? [],
        "sign",
      );
    else if (a.do === "hand") {
      const r = sayByHand(
        store,
        id,
        a.on ? { on: true, ...(a.until ? { until: a.until } : {}) } : { on: false },
        now,
      );
      said.push(JSON.stringify(r));
    } else {
      const r = sayByAutomation(
        store,
        id,
        { when: a.on ? "began" : "ended", until: a.on ? a.until : null, test: false },
        now,
      );
      if (r === "gone") throw new Error("gone");
      said.push(String(r.did));
      due(r.turns, "auto");
    }
  }
  const v = view(end);
  return { on: v?.on, by: v?.by, made: madeByAutomation(store, id), turns, said, end };
}

/** How it stands at the end, by the rules of the design alone, from what each said and when it was. */
function plain(l: Life, end: number) {
  const day = T0 - 9 * 60 * MIN;
  const of = (c: string) => day + (Number(c.slice(0, 2)) * 60 + Number(c.slice(3))) * MIN;
  const sign = (i: number, t: number): boolean => {
    const s = l.signs[i];
    if (s?.kind === "hours") return t >= of(s.from) && t < of(s.to);
    return l.acts.filter((a) => a.do === "sign" && a.k === i && a.at <= t).at(-1)?.on ?? false;
  };
  const joined = (t: number) => {
    const xs = l.signs.map((_, i) => sign(i, t));
    return l.every ? xs.every(Boolean) : xs.some(Boolean);
  };
  const times = new Set<number>([T0]);
  for (const a of l.acts) {
    times.add(a.at);
    if ("until" in a && a.until) times.add(a.until);
  }
  for (const s of l.signs)
    if (s.kind === "hours") {
      times.add(of(s.from));
      times.add(of(s.to));
    }
  let hand = null as { on: boolean; until?: number | undefined } | null;
  let auto: { until: number | null } | null = null;
  let last: string | null = null;
  let was = false;
  const turns: [string, number, boolean][] = [];
  const now = () => (auto || hand?.on ? true : hand ? false : null);
  for (const t of [...times].sort((a, b) => a - b).filter((x) => x <= end)) {
    let who = "sign";
    let told = true;
    if (auto?.until != null && t >= auto.until) {
      auto = null;
      who = "auto";
    }
    if (hand?.on && hand.until !== undefined && t >= hand.until) {
      hand = null;
      who = "hand";
    }
    if (hand && !hand.on && !joined(t)) hand = null;
    for (const a of l.acts.filter((x) => x.at === t)) {
      if (a.do === "hand") {
        const on = now() ?? joined(t);
        if (!a.on && !on) continue;
        auto = null;
        hand = { on: a.on, until: a.on ? a.until : undefined };
        who = "hand";
        told = false;
      } else if (a.do === "auto") {
        if (a.on ? hand?.on : !auto) continue;
        auto = a.on ? { until: a.until } : null;
        who = "auto";
      }
    }
    if (hand && !hand.on && !joined(t)) hand = null;
    const on = now() ?? joined(t);
    if (on !== was) last = who;
    if (on !== was && told) turns.push([on ? "began" : "ended", (t - T0) / MIN, who === "auto"]);
    was = on;
  }
  return { on: was, last, turns };
}

/** Of a hundred lives, those that are not as the account says, told by their seed: `lifeOf(seed)` gives one again. */
function wrong(is: (l: Life, got: ReturnType<typeof live>) => [unknown, unknown] | null) {
  const bad: unknown[] = [];
  for (let seed = 1; seed <= 100; seed++) {
    const l = lifeOf(seed);
    const no = is(l, live(l));
    if (no) bad.push({ seed, got: no[0], is: no[1] });
  }
  return bad.slice(0, 2);
}

it("D-180 · in any order of his hand, an automation, the hours and his phone, it stands as the rules say", () => {
  const bad = wrong((l, got) => {
    const is = plain(l, got.end).on;
    return got.on === is ? null : [[got.on, got.by], is];
  });
  expect(bad).toEqual([]);
});

it("D-180 · each beginning and end is told once, at its moment, and says when it was an automation's", () => {
  const bad = wrong((l, got) => {
    const said = got.turns.map((t) => [t.when, (t.at - T0) / MIN, !!t.auto]);
    const is = plain(l, got.end);
    // What an automation began or ended last rings nothing, however much comes after it.
    const made = is.last !== "auto" || got.made || (got.on && got.by !== "automation");
    return made && JSON.stringify(said) === JSON.stringify(is.turns)
      ? null
      : [
          [said, got.made],
          [is.turns, is.last],
        ];
  });
  expect(bad).toEqual([]);
});

const at = (m: number) => T0 + m * MIN;
const BLUE = { kind: "bluetooth" } as const;
it("D-180 · «No es así» holds against news, told late, of a sign that was on before he said it", () => {
  // His second device was on since minute 18, known at 47; he said no at 31, and at 36 the one that was known goes off.
  const acts: Act[] = [
    { at: at(18), do: "sign", k: 0, on: true, tell: at(47) },
    { at: at(19), do: "sign", k: 1, on: true, tell: at(19) },
    { at: at(31), do: "hand", on: false },
    { at: at(36), do: "sign", k: 1, on: false, tell: at(36) },
  ];
  const told = (late: boolean) =>
    live({
      signs: [BLUE, BLUE],
      every: false,
      acts: acts.map((a) => (a.do === "sign" && !late ? { ...a, tell: a.at } : a)),
    }).on;
  expect([told(false), told(true)]).toEqual([false, false]);
});
it("D-180 · news, told late, of while an automation had it on begin nothing again, and it is still the automation's", () => {
  const got = live({
    signs: [BLUE],
    every: false,
    acts: [
      { at: at(20), do: "auto", on: true, until: at(40) },
      { at: at(26), do: "sign", k: 0, on: true, tell: at(58) },
      { at: at(33), do: "sign", k: 0, on: false, tell: at(59) },
    ],
  });
  expect(got.turns.map((t) => [t.when, (t.at - T0) / MIN, !!t.auto])).toEqual([
    ["began", 20, true],
    ["ended", 40, true],
  ]);
  expect(got.made).toBe(true);
});
