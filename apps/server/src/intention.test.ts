// Whether a notice of Boni's may interrupt him now, and what becomes of one that may not (docs/situaciones.md §5, D-171):
// the one door (noticeDoor.ts) and its rules (intention.ts), over a real host and store, with a phone, a computer and a
// clock made up here. Calls: calls.test.ts. What the phone is sent, sealed, and the routes: at the end, over a real server.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTrust } from "@boni/identity";
import type { UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { made, ok, ran, START, type StepSpec } from "./automations/run.test-util.ts";
import { answerRun } from "./automations/runs.ts";
import type { NoticeMore } from "./automations/waits.ts";
import { BUDGET_FLOW } from "./boniIds.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import {
  dropMissed,
  HOLD_MS,
  intentionView,
  MOST_MISSED,
  mayCall,
  mayNotify,
  noteMissed,
  type Rule,
  setIntention,
  tidyIntention,
} from "./intention.ts";
import { NOTICES_PER_HOUR, Push } from "./reminders.ts";
import { loadKey } from "./secret.ts";
import * as situations from "./situations.ts";
import { decrypt, deviceKeys } from "./webpush.test-util.ts";

const { addSituation, removeSituation, SITUATIONS, sayByHand } = situations;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 4 December 2026, 10:05 in Madrid. */
const START_AT = Date.UTC(2026, 11, 4, 9, 5);
const ZONE = "Europe/Madrid";
const ME = { id: "d_movil", name: "Móvil de ejemplo" };
const RUN = { automation: "a_1", run: "r_1" };

let dir: string;
let now: number;
let host: AgentHost;
let store: UserStore;
/** What each device was given, in the order it was, as its app gets it. */
let heard: unknown[];
let phoneTakes: boolean;
let leave: () => void;

const open = () => {
  host = new AgentHost({ dataDir: dir, providers: null, now: () => now, tz: ZONE });
  host.phones = () => true;
  host.phones = () => true;
  host.pushNotice = async (_a: number, text: string, more?: NoticeMore) => {
    heard.push(["phone", text, ...(more && Object.keys(more).length ? [more] : [])]);
    return phoneTakes;
  };
  leave = host.subscribe(1, (event, data) => {
    if (event === "notify") heard.push(["desktop", data]);
  });
  store = host.store(1);
};
/** What waited is tried again by the door alone, and on the phone takes the place of itself. */
const AGAIN = { again: true, id: expect.any(String) };
/** The server stops and starts: what it had only in memory is gone. */
const restart = () => {
  host.close();
  open();
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-intention-"));
  now = START_AT;
  heard = [];
  phoneTakes = true;
  open();
});
afterEach(() => {
  SITUATIONS.on = false;
  vi.restoreAllMocks();
  host.close();
  rmSync(dir, { recursive: true, force: true });
});

/** One of his that is going on, begun by hand, with this rule. */
const during = (name: string, rule?: Rule, until?: number): string => {
  SITUATIONS.on = true;
  const s = addSituation(store, ME, { name });
  if (typeof s === "string") throw new Error(s);
  sayByHand(store, s.id, { on: true, ...(until ? { until } : {}) }, now);
  if (rule) expect(setIntention(store, { situation: s.id, rule }, now)).toBe("ok");
  return s.id;
};
const ends = (id: string) => sayByHand(store, id, { on: false }, now);
const word = (mode: "quiet" | "open", ms = HOUR) => {
  SITUATIONS.on = true;
  expect(setIntention(store, { now: { mode, until: now + ms } }, now)).toBe("ok");
};
const list = () => intentionView(store, now).missed;
const release = () => host.door.release(1);
const said = () => {
  const all = heard;
  heard = [];
  return all;
};
/** All that goes out of what was said, by whichever way it goes. */
const settle = () => new Promise((done) => setImmediate(done));

const ASK = (params: Record<string, unknown> = {}): StepSpec => [
  "Preguntar",
  "ask",
  { question: "¿Sigo?", answer: "yesNo", via: ["notification"], ...params },
];
const TELL = (params: Record<string, unknown> = {}): StepSpec => [
  "Avisar",
  "notify",
  { text: "Ha llegado", ...params },
];

/** Something is said through each of the places it is said from, and what each device got, with the run's ids by name. */
async function everyDoor(): Promise<unknown> {
  heard = [];
  host.notify(1, "Suelto", "external");
  host.notify(1, "De una ejecución", "own", RUN);
  expect(await host.notifyOne(1, "Para uno", "today", { id: "uno", ttl: 60 })).toBe(true);
  phoneTakes = false;
  expect(await host.notifyOne(1, "Al ordenador", null, { id: "dos", ttl: 60 }, RUN)).toBe(true);
  leave();
  expect(await host.notifyOne(1, "A nadie", null, { id: "tres", ttl: 60 })).toBe(false);
  leave = host.subscribe(1, (event, data) => {
    if (event === "notify") heard.push(["desktop", data]);
  });
  phoneTakes = true;
  const ids: [string, string][] = [];
  for (const step of [TELL(), TELL({ where: "desktop" }), TELL({ where: "phone" }), ASK()]) {
    const a = made(store, [START, step]);
    ok(a.publish());
    const r = await ran(store, a.id, a.step("Inicio"), {});
    ids.push([a.id, "a"], [r.id, "r"], [a.step(step[0]), "s"]);
  }
  host.health.failed(1, { key: "mail", kind: "mail", twice: true } as never, "auth");
  await settle();
  now += HOUR;
  host.health.works(1, "mail");
  await settle();
  const all = ids.reduce((s, [id, name]) => s.replaceAll(id, () => name), JSON.stringify(said()));
  return JSON.parse(all);
}

describe("with nothing that says otherwise, everything sounds as before (D-171)", () => {
  it("D-171 · through every place a notice is said from: turned off, on with no situation, and with one that has no rule", async () => {
    const off = await everyDoor();
    expect(list()).toEqual([]);
    // As they went before there was one door.
    const about = { automation: "a", run: "r" };
    const own = { integrity: "own" };
    const buttons = { step: "s", i: 0, from: expect.any(String) };
    expect((off as unknown[]).slice(0, 15)).toEqual([
      ["desktop", { text: "Suelto", integrity: "external" }],
      ["phone", "Suelto"],
      ["desktop", { text: "De una ejecución", ...own, about: RUN }],
      ["phone", "De una ejecución", { about: RUN }],
      ["phone", "Para uno", { opens: "today", one: { id: "uno", ttl: 60 }, again: true }],
      ["phone", "Al ordenador", { about: RUN, one: { id: "dos", ttl: 60 }, again: true }],
      ["desktop", { text: "Al ordenador", ...own, about: RUN }],
      ["phone", "A nadie", { one: { id: "tres", ttl: 60 }, again: true }],
      ["desktop", { text: "Ha llegado", integrity: "user", about }],
      ["phone", "Ha llegado", { about }],
      ["desktop", { text: "Ha llegado", integrity: "user", about }],
      ["phone", "Ha llegado", { about }],
      ["desktop", { text: "¿Sigo?", integrity: "user", about }],
      ["phone", "¿Sigo?", { about, ask: buttons }],
      ["desktop", { text: expect.stringContaining("correo"), ...own }],
    ]);
    expect((off as unknown[]).slice(15)).toEqual([
      ["phone", expect.stringContaining("correo"), { again: true }],
      ["phone", expect.stringContaining("correo"), { again: true }],
      ["desktop", { text: expect.stringContaining("correo"), ...own }],
    ]);
    for (const none of [true, false]) {
      host.close();
      rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(join(tmpdir(), "boni-intention-"));
      now = START_AT;
      open();
      if (none) SITUATIONS.on = true;
      else during("En clase");
      expect(await everyDoor()).toEqual(off);
      expect(list()).toEqual([]);
    }
  });

  it("D-171 · if asking fails, a notice goes as always: never lost for it", async () => {
    during("En clase", { notices: "no" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(store, "setSetting").mockImplementation(() => {
      throw new Error("disk full");
    });
    host.notify(1, "Suelto", "own");
    expect(await host.notifyOne(1, "Para uno", null, { id: "uno", ttl: 60 })).toBe(true);
    expect(said()).toHaveLength(3);
  });
});

describe("while something says that he does not want it (D-171)", () => {
  it("D-171 · with no sound: it reaches those that know how, and stays in the list with why", async () => {
    const id = during("En clase", { notices: "silent" });
    host.notify(1, "Ha llegado", "own", RUN);
    expect(said()).toEqual([
      ["desktop", { text: "Ha llegado", integrity: "own", about: RUN, silent: true }],
      ["phone", "Ha llegado", { about: RUN, silent: true }],
    ]);
    const why = { by: "situation", name: "En clase" };
    const row = { what: "notice", text: "Ha llegado", how: "silent", why, about: RUN, at: now };
    expect(list()).toEqual([{ id: expect.any(String), ...row }]);
    // For one device alone: taken, though no app there knows how.
    phoneTakes = false;
    leave();
    expect(await host.notifyOne(1, "Para uno", null, { id: "uno", ttl: 60 })).toBe(true);
    ends(id);
    host.notify(1, "Ya", "own");
    expect(said().at(-1)).toEqual(["phone", "Ya"]);
  });

  it("D-171 · «no» stays only in the list; the one that silences most decides, and one with no rule or that nobody knows of says nothing", () => {
    during("De vacaciones", { notices: "silent" });
    const clase = during("En clase", { notices: "no" });
    during("Fuera de casa");
    during("Con llamadas", { calls: "no" });
    host.notify(1, "Ha llegado", "own");
    expect(said()).toEqual([]);
    expect(list()).toMatchObject([{ how: "no", why: { by: "situation", name: "En clase" } }]);
    ends(clase);
    expect(mayNotify(store, now)).toMatchObject({ say: "silent" });
    // A sign with no news in twelve hours: not known, so nothing of it counts.
    const car = addSituation(store, ME, {
      name: "En el coche",
      signs: [{ kind: "bluetooth" }],
    }) as { id: string };
    setIntention(store, { situation: car.id, rule: { notices: "no" } }, now);
    const view = situations.situationsView(store, {
      me: ME,
      now,
      signedIn: () => true,
      starts: () => [],
    });
    const sign = view.situations.find((s) => s.id === car.id)?.signs[0]?.id as string;
    situations.noteSign(store, ME, sign, "began", { at: now, now, still: false });
    expect(mayNotify(store, now)).toMatchObject({ say: "no" });
    expect(mayNotify(store, now + 13 * HOUR)).toMatchObject({ say: "silent" });
  });

  it("D-171 · his word for now is before any situation, until its hour", () => {
    const id = during("En clase", { notices: "no" });
    word("open");
    expect(mayNotify(store, now)).toEqual({ say: "yes" });
    expect(mayNotify(store, now + HOUR)).toMatchObject({ say: "no" });
    ends(id);
    word("quiet");
    expect(mayNotify(store, now)).toEqual({ say: "later", why: { by: "now" } });
    expect(intentionView(store, now).now).toEqual({ mode: "quiet", until: now + HOUR });
    expect(mayNotify(store, now + HOUR)).toEqual({ say: "yes" });
    expect(intentionView(store, now + HOUR).now).toBeNull();
    expect(setIntention(store, { now: null }, now)).toBe("ok");
    expect(mayNotify(store, now)).toEqual({ say: "yes" });
  });

  it("D-171 · what others wrote may stop a call and silence a notice, and never hold a notice back or make his phone ring", async () => {
    const id = during("En clase", { notices: "no", calls: "later" });
    const going = { id, name: "En clase", since: now, auto: false };
    const call = { now, tz: ZONE, from: 0, to: 24 * 60, busy: async () => false, during: [id] };
    expect(situations.goingOn(store, now)).toEqual([{ ...going, outside: false }]);
    expect(await mayCall(store, call)).toEqual({ say: "yes" });
    vi.spyOn(situations, "goingOn").mockReturnValue([{ ...going, outside: true }]);
    for (const notices of ["no", "later", "silent"] as const) {
      setIntention(store, { situation: id, rule: { notices, calls: "later" } }, now);
      expect(mayNotify(store, now)).toMatchObject({ say: "silent" });
    }
    expect(await mayCall(store, call)).toMatchObject({ say: "notice", why: { id } });
  });

  it("D-171 · three never wait: something stopped working, a bank's consent and the spending's limit go with no sound at most", async () => {
    for (const set of [
      () => during("En clase", { notices: "no" }),
      () => during("Otra", { notices: "later" }),
      () => word("quiet"),
    ]) {
      set();
      host.health.failed(1, { key: "mail", kind: "mail", twice: true } as never, "auth");
      await settle();
      expect(said()).toEqual([
        ["desktop", { text: expect.any(String), integrity: "own", silent: true }],
        ["phone", expect.any(String), { again: true, silent: true }],
      ]);
      host.health.drop(1, "mail");
      host.notify(1, "Un gasto", "own", undefined, true);
      expect(said()).toHaveLength(2);
      const one = { id: "bank-1-7", ttl: 60 };
      expect(await host.notifyOne(1, "El banco", null, one, undefined, "must")).toBe(true);
      expect(said()).toMatchObject([["phone", "El banco", { silent: true }]]);
    }
    // The same one told to two devices is in the list once.
    const mail = list().filter((m) => /correo/i.test(m.text));
    expect(new Set(mail.map((m) => m.id)).size).toBe(mail.length);
    expect(list().every((m) => m.how === "silent" && !("until" in m))).toBe(true);
  });

  it("D-171 · the automation of the spending's limit tells through «Avisar», and does not wait either", async () => {
    during("En clase", { notices: "later" });
    const { tellPeople } = await import("./automations/waits.ts");
    const label = { integrity: "own", sensitivity: "personal", sources: [] };
    const notice = { text: "Pasa del límite", label, where: "all", via: ["notification"] };
    const e = { kind: "notice", run: null, notice };
    tellPeople(store, { ...e, automation: "otra" } as never);
    expect(said()).toEqual([]);
    tellPeople(store, { ...e, automation: BUDGET_FLOW } as never);
    expect(said()).toMatchObject([
      ["desktop", { silent: true }],
      ["phone", "Pasa del límite", {}],
    ]);
  });
});

describe("what waits (D-171)", () => {
  it("D-171 · one comes as it was when the situation ends; several, in one that opens the list, after a restart too", async () => {
    const id = during("En clase", { notices: "later" });
    host.notify(1, "Ha llegado", "external", RUN);
    expect(said()).toEqual([]);
    expect(list()).toMatchObject([{ how: "later", until: now + HOLD_MS }]);
    await release();
    expect(said()).toEqual([]);
    ends(id);
    await release();
    expect(said()).toEqual([
      ["desktop", { text: "Ha llegado", integrity: "external", about: RUN }],
      ["phone", "Ha llegado", { about: RUN, ...AGAIN }],
    ]);
    // Said once, and still in the list, where it waits for nothing.
    await release();
    expect(said()).toEqual([]);
    expect(list()[0]).not.toHaveProperty("until");

    sayByHand(store, id, { on: true }, now);
    for (const text of ["Uno", "Dos", "Tres"]) host.notify(1, text, "own");
    expect(await host.notifyOne(1, "Cuatro", "today", { id: "c", ttl: 60 * 60 })).toBe(true);
    restart();
    expect(said()).toEqual([]);
    now += 10 * MIN;
    ends(id);
    await release();
    const more = { opens: "settings:notices", own: "4 avisos mientras duraba «En clase»" };
    expect(said()).toEqual([
      ["desktop", { text: "4 avisos que esperaban", integrity: "own", ...more }],
      ["phone", "4 avisos que esperaban", { ...more, ...AGAIN }],
    ]);
    expect(list()).toHaveLength(5);
  });

  it("D-171 · past its term it goes with no sound: twelve hours, or what who sent it says", async () => {
    during("En clase", { notices: "later" });
    host.notify(1, "Suelto", "own");
    await host.notifyOne(1, "Para uno", null, { id: "uno", ttl: 2 * 60 * 60 });
    now += 2 * HOUR;
    await release();
    expect(said()).toMatchObject([["phone", "Para uno", { silent: true }]]);
    now = START_AT + HOLD_MS;
    await release();
    expect(said()).toMatchObject([
      ["desktop", { text: "Suelto", silent: true }],
      ["phone", "Suelto", { silent: true }],
    ]);
  });

  it("D-171 · let go by «Ahora sí», by «No se sabe», by deleting the situation or by turning all of it off", async () => {
    const free: ((id: string) => void)[] = [
      () => word("open"),
      (id) => void removeSituation(store, id),
      () => {
        SITUATIONS.on = false;
      },
    ];
    for (const f of free) {
      const id = during(`Clase ${free.indexOf(f)}`, { notices: "later" });
      setIntention(store, { now: null }, now);
      host.notify(1, "Suelto", "own");
      expect(said()).toEqual([]);
      f(id);
      await release();
      expect(said(), `${free.indexOf(f)}`).toHaveLength(2);
      SITUATIONS.on = true;
      ends(id);
    }
  });

  it("D-171 · a question that he answered meanwhile is not said; one that still waits is, with its buttons", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    try {
      const id = during("En clase", { notices: "later" });
      const a = made(store, [START, ASK()]);
      ok(a.publish());
      const [one, two] = [
        await ran(store, a.id, a.step("Inicio"), {}),
        await ran(store, a.id, a.step("Inicio"), {}),
      ];
      expect(said()).toEqual([]);
      const by = { device: ME.name, trust: "personal" as const, zone: ZONE, now };
      ok(answerRun(store, a.id, one.id, a.step("Preguntar"), 0, { yes: true }, by));
      ends(id);
      await release();
      const about = { automation: a.id, run: two.id };
      const ask = { step: a.step("Preguntar"), i: 0, from: expect.any(String) };
      expect(said()).toEqual([
        ["desktop", { text: "¿Sigo?", integrity: "user", about }],
        ["phone", "¿Sigo?", { about, ask, ...AGAIN }],
      ]);
      expect(list().map((m) => m.how)).toEqual(["came", "moot"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("D-171 · let go with nobody to hear it, it is tried again in ten minutes; a situation that changes to «no» leaves it in the list", async () => {
    const id = during("En clase", { notices: "later" });
    host.notify(1, "Suelto", "own");
    phoneTakes = false;
    leave();
    ends(id);
    await release();
    expect(said()).toHaveLength(1);
    expect(list()[0]).toMatchObject({ how: "later", until: expect.any(Number) });
    now += 5 * MIN;
    await release();
    expect(said()).toEqual([]);
    now += 5 * MIN;
    phoneTakes = true;
    await release();
    expect(said()).toEqual([["phone", "Suelto", AGAIN]]);
    expect(list()[0]).toMatchObject({ how: "came" });
    now += HOUR;
    await release();
    expect(said()).toEqual([]);
  });

  it("D-171 · with no phone at all, or for the computer alone, it waits for a computer to listen", async () => {
    const id = during("En clase", { notices: "later" });
    // As the server has it with no phone: nobody to send it to is no failure.
    host.phones = () => false;
    host.notify(1, "Suelto", "own");
    host.door.say(1, { text: "Del ordenador", integrity: "own", where: "desktop" });
    leave();
    ends(id);
    await release();
    said();
    leave = host.subscribe(1, (event, data) => {
      if (event === "notify") heard.push(["desktop", data]);
    });
    now += 11 * MIN;
    await release();
    expect(said()[0]).toMatchObject(["desktop", { text: "2 avisos que esperaban" }]);
    expect(list().map((m) => m.how)).toEqual(["came", "came"]);
    now += 11 * MIN;
    await release();
    expect(said()).toEqual([]);
  });

  it("D-171 · a server that stops as it lets one go says it again, in the place of the first", async () => {
    const id = during("En clase", { notices: "later" });
    host.notify(1, "Suelto", "own");
    leave();
    ends(id);
    const pushed = host.pushNotice;
    let stopped = () => {};
    host.pushNotice = (...a) => {
      pushed?.(...a);
      return new Promise<boolean>((done) => {
        stopped = () => done(true);
      });
    };
    const going = release();
    await settle();
    const [first] = said() as [string, string, NoticeMore][];
    restart();
    stopped();
    await going;
    now += 11 * MIN;
    await release();
    expect(said()).toContainEqual(first);
    expect(first?.[2].id).toBeTruthy();
  });

  it("D-171 · while something says that none comes, what waited goes on waiting; past its term it is only in the list, by that", async () => {
    const id = during("En clase", { notices: "later" });
    host.notify(1, "Suelto", "own");
    const other = during("Durmiendo", { notices: "no" });
    await release();
    ends(id);
    await release();
    expect([said(), list()[0]?.how]).toEqual([[], "later"]);
    ends(other);
    await release();
    expect(said()).toHaveLength(2);

    sayByHand(store, id, { on: true }, now);
    host.notify(1, "Otro", "own");
    sayByHand(store, other, { on: true }, now);
    now += HOLD_MS;
    await release();
    expect(said()).toEqual([]);
    expect(list()[0]).toMatchObject({ how: "no", why: { name: "Durmiendo" } });
    expect(list()[0]).not.toHaveProperty("until");
  });

  it("D-171 · in English, several that waited say so", async () => {
    store.setSetting("app/language", "en");
    const id = during("In class", { notices: "later" });
    for (const text of ["One", "Two"]) host.notify(1, text, "own");
    ends(id);
    await release();
    expect(said()[1]).toMatchObject([
      "phone",
      "2 notifications that were waiting",
      { own: "2 notifications during “In class”" },
    ]);
  });

  it("D-171 · changed to «no» while it lasts, what waited before still comes", async () => {
    const other = during("Otra", { notices: "later" });
    host.notify(1, "Que ya no", "own");
    setIntention(store, { situation: other, rule: { notices: "no" } }, now);
    await release();
    expect(said()).toEqual([]);
    ends(other);
    await release();
    expect(said()).toHaveLength(2);
  });
});

describe("«Lo que no sonó» (D-171)", () => {
  const miss = (id: string, more: object = {}) =>
    noteMissed(
      store,
      { id, what: "notice", text: id, how: "no", why: { by: "many" }, ...more },
      now,
    );

  it("D-171 · a week and two hundred, those that wait the last to go; a long text is cut; one that sounded in the end is taken out", () => {
    SITUATIONS.on = true;
    miss("viejo");
    now += 6 * DAY;
    miss("largo", { text: "x".repeat(900) });
    const waits = { until: now + HOUR, integrity: "own", more: {} };
    miss("espera", { how: "later", waits });
    expect(list().map((m) => m.id)).toEqual(["espera", "largo", "viejo"]);
    expect(list()[1]?.text).toHaveLength(500);
    now += DAY;
    expect(list().map((m) => m.id)).toEqual(["espera", "largo"]);
    for (let i = 0; i < MOST_MISSED; i++) miss(`n${i}`);
    expect(list()).toHaveLength(MOST_MISSED);
    expect(list().at(-1)?.id).toBe("espera");
    dropMissed(store, "espera", now);
    expect(list().some((m) => m.id === "espera")).toBe(false);
  });

  it("D-171 · deleted, a situation leaves neither its rule nor its name behind; it is in no daily copy; and turned off nothing is kept or forgotten", () => {
    const id = during("En clase", { notices: "no", calls: "no" });
    host.notify(1, "Suelto", "own");
    SITUATIONS.on = false;
    host.notify(1, "Otro", "own");
    tidyIntention(store, now);
    SITUATIONS.on = true;
    expect(intentionView(store, now)).toMatchObject({ rules: { [id]: { notices: "no" } } });
    expect(list()).toHaveLength(1);
    removeSituation(store, id);
    const view = intentionView(store, now);
    expect(view.rules).toEqual({});
    expect(view.missed[0]).not.toHaveProperty("why");
    expect(store.setting("live:intention")).not.toContain(id);
    expect(store.setting("intention")).not.toContain(id);
  });

  it("D-171 · what does not fit is refused, and a situation that is not there is not given a rule", () => {
    const id = during("En clase");
    for (const bad of [
      null,
      {},
      { now: { mode: "quiet" } },
      { now: { mode: "loud", until: now + 1 } },
      { now: { mode: "quiet", until: now } },
      { now: { mode: "quiet", until: now + 26 * HOUR } },
      { now: null, situation: id, rule: {} },
      { situation: id },
      { situation: id, rule: {} },
      { situation: id, rule: { calls: "silent" } },
      { situation: id, rule: { notices: "notice" } },
      { situation: id, rule: { otra: "no" } },
    ])
      expect(setIntention(store, bad, now), JSON.stringify(bad)).toBe("bad");
    const rule = { notices: "no" };
    expect(setIntention(store, { situation: "s_otra", rule }, now)).toBe("gone");
    setIntention(store, { situation: id, rule: { calls: "later", notices: "silent" } }, now);
    expect(intentionView(store, now).rules).toEqual({
      [id]: { calls: "later", notices: "silent" },
    });
    // Each alone: what another device set meanwhile stays.
    setIntention(store, { situation: id, rule: { calls: null } }, now);
    expect(intentionView(store, now).rules).toEqual({ [id]: { notices: "silent" } });
    setIntention(store, { situation: id, rule: { notices: null } }, now);
    expect(intentionView(store, now).rules).toEqual({});
  });
});

it("D-171 · by the server's routes: his alone, not there while turned off; a notice with no sound goes, sealed, only to an app that knows how", async () => {
  const db = openDb(join(dir, "db.sqlite"));
  const PASSWORD = "una contraseña larga de ejemplo";
  addUser(db, "elena", PASSWORD);
  const posted: { url: string; body: Buffer; urgency: unknown }[] = [];
  const distributor = createHttp((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const { urgency } = req.headers;
      posted.push({ url: req.url ?? "", body: Buffer.concat(chunks), urgency });
      res.writeHead(200).end();
    });
  });
  await new Promise<void>((r) => distributor.listen(0, "127.0.0.1", () => r()));
  const topics = `127.0.0.1:${(distributor.address() as AddressInfo).port}`;
  let pushed = START_AT;
  const push = new Push(db, { hosts: [topics], log: () => {}, now: () => pushed });
  leave();
  const server = makeServer({
    db,
    key: loadKey(join(dir, "db.sqlite")),
    feeds: new Feeds(async () => ""),
    push,
    agent: host,
    write: true,
    now: () => now,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const streams = new AbortController();
  try {
    const call = async (token: string, method: string, path: string, body?: unknown) => {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, body: await r.json() };
    };
    const login = async (device: string) =>
      (await call("", "POST", "/api/login", { user: "elena", password: PASSWORD, device })).body
        .token;
    const phones = { nuevo: deviceKeys(), viejo: deviceKeys(), salon: deviceKeys() };
    const tokens = Object.fromEntries(
      await Promise.all(Object.keys(phones).map(async (k) => [k, await login(k)])),
    ) as Record<keyof typeof phones, string>;
    const shared = db.prepare("SELECT id FROM devices WHERE name = 'salon'").get();
    setTrust(db, (shared as { id: string }).id, "shared", { admin: true });
    for (const [k, keys] of Object.entries(phones))
      await call(tokens[k as "nuevo"], "PUT", "/api/push", {
        endpoint: `http://${topics}/${k}`,
        for: "notices",
        keys: keys.keys,
        ...(k === "viejo" ? {} : { silent: true }),
      });
    /** What each computer's app is told: one that knows a notice with no sound, and one of before. */
    const events = async (path: string) => {
      const r = await fetch(`${base}/api/agent/events${path}`, {
        headers: { authorization: `Bearer ${tokens.nuevo}` },
        signal: streams.signal,
      });
      let text = "";
      void (async () => {
        for await (const chunk of r.body ?? []) text += Buffer.from(chunk).toString();
      })().catch(() => {});
      return () => text.split("\n").filter((l) => l.startsWith("data: ") && l.includes('"text"'));
    };
    const [computer, before] = [await events("?silent=1"), await events("")];
    const got = (k: keyof typeof phones) =>
      posted
        .filter((p) => p.url === `/${k}`)
        .map((p) => JSON.parse(decrypt(p.body, phones[k].keys, phones[k].privateKey).toString()));

    const at = "/api/data/intention";
    expect((await call(tokens.nuevo, "GET", at)).status).toBe(404);
    expect((await call(tokens.nuevo, "PUT", at, { now: null })).status).toBe(404);
    const id = during("En clase", { notices: "silent" });
    expect((await call("nadie", "GET", at)).status).toBe(401);
    for (const method of ["GET", "PUT"])
      expect((await call(tokens.salon, method, at, method === "PUT" ? {} : undefined)).status).toBe(
        403,
      );
    expect((await call(tokens.nuevo, "PUT", at, { now: 3 })).status).toBe(400);
    const gone = { situation: "s_otra", rule: { calls: null } };
    expect((await call(tokens.nuevo, "PUT", at, gone)).status).toBe(404);

    host.notify(1, "Con cuidado", "own");
    await expect.poll(() => posted.length).toBe(2);
    expect([got("nuevo"), got("viejo"), got("salon")]).toMatchObject([
      [{ kind: "notice", text: "Con cuidado", silent: true }],
      [],
      [{ silent: true }],
    ]);
    expect(posted[0]?.urgency).toBe("normal");
    await expect.poll(() => computer().length).toBe(1);
    expect(before()).toEqual([]);

    // Held, and let go by his word: what it was during is said only on a device of his own.
    await call(tokens.nuevo, "PUT", at, { situation: id, rule: { notices: "later" } });
    host.notify(1, "Uno", "own");
    host.notify(1, "Dos", "own");
    const now1 = { mode: "open", until: now + HOUR };
    const set = await call(tokens.nuevo, "PUT", at, { now: now1 });
    expect(set).toMatchObject({
      status: 200,
      body: { now: now1, rules: {}, missed: [{}, {}, {}] },
    });
    await expect.poll(() => posted.length).toBe(5);
    expect(got("nuevo")[1]).toMatchObject({
      text: "2 avisos mientras duraba «En clase»",
      opens: "settings:notices",
    });
    expect(got("salon")[1].text).toBe("2 avisos que esperaban");
    expect(got("nuevo")[1]).not.toHaveProperty("silent");
    await expect.poll(() => [computer().length, before().length]).toEqual([2, 1]);
    expect(before()[0]).toContain("En clase");

    // Past ten in an hour: those left out are in the list, and how many they were goes by the same door.
    for (let i = 0; i < NOTICES_PER_HOUR; i++) host.notify(1, `Bucle ${i}`, "own");
    await expect.poll(() => computer().length).toBe(12);
    // They sounded on his computer; with none listening, one is.
    expect((await call(tokens.nuevo, "GET", at)).body.missed).toHaveLength(3);
    // One for the phone alone did not.
    host.door.say(1, { text: "Del móvil", integrity: "own", where: "phone" });
    await expect.poll(async () => (await call(tokens.nuevo, "GET", at)).body.missed.length).toBe(4);
    streams.abort();
    await expect.poll(() => host.listening(1)).toBe(false);
    host.notify(1, "Bucle 10", "own");
    await expect.poll(async () => (await call(tokens.nuevo, "GET", at)).body.missed.length).toBe(5);
    const left = (await call(tokens.nuevo, "GET", at)).body.missed;
    expect(left[0]).toMatchObject({ text: "Bucle 10", how: "no", why: { by: "many" } });
    pushed += 2 * HOUR;
    await call(tokens.nuevo, "PUT", at, { now: null });
    await call(tokens.nuevo, "PUT", at, { situation: id, rule: { notices: "no" } });
    push.say?.(1, "2 avisos más no llegaron");
    expect((await call(tokens.nuevo, "GET", at)).body.missed[0].text).toContain("no llegaron");

    expect((await call(tokens.nuevo, "DELETE", `/api/data/situations/${id}`)).status).toBe(200);
    expect(store.setting("intention")).not.toContain(id);
  } finally {
    streams.abort();
    push.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    distributor.close();
    await host.calls?.close();
    db.close();
  }
});
