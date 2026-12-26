/**
 * «Hoy» and its ticks (task 325): the store itself, as a widget of the computer and as Boni's window, each a page over
 * the same device (apps/boni-desktop/unsent.cjs) and a server that keeps the boxes, counts what it is sent and can be
 * out of reach, or take a write and lose its answer.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { today as deviceDay } from "./core/clock.ts";
import type { KeptWrite } from "./core/unsent.ts";
import type { ClientSettings, Host } from "./host.ts";

type Store = typeof import("./store.ts");
type Answer = { status: number; body: unknown } | null;
interface Shell {
  sending(method: string, path: string, body: unknown): unknown;
  answered(ticket: unknown, reached: boolean, text: string): void;
  keep(text: string): void;
}
const shellRules = createRequire(import.meta.url)("../../boni-desktop/unsent.cjs") as {
  createUnsent(dir: string): Shell;
  taken(status: number): boolean;
};

const BOX = "f_hecha";
const id = (n: number) => `e_${String(n).padStart(26, "0")}`;
const [CALL, WATER, PILL, TAX, CURE] = [1, 2, 3, 4, 5].map(id) as [
  string,
  string,
  string,
  string,
  string,
];
const DAY = deviceDay();

/** The server: what the day holds, by its box, and every write it was sent. */
function server() {
  const done = new Map([CALL, WATER, TAX].map((x) => [x, false]));
  const s = {
    done,
    /** "out": nobody is there. "lost": it takes what is sent, and its answer does not come. */
    is: "there" as "there" | "out" | "lost",
    /** The writes it took, by what they set; one that changes nothing is no change. */
    changes: [] as string[],
    pill: false,
    asked: 0,
    answer(method: string, path: string, body: Record<string, unknown>): Answer {
      if (s.is === "out") return null;
      const a = s.take(method, path, body);
      return s.is === "lost" && method !== "GET" ? null : a;
    },
    take(method: string, path: string, body: Record<string, unknown>): Answer {
      if (path.startsWith("api/data/today") && method === "GET") {
        s.asked++;
        return { status: 200, body: s.day() };
      }
      if (path.startsWith("api/data/today")) {
        const x = body.id as string;
        if (body.time !== null) s.pill = true;
        else if (done.get(x)) return { status: 409, body: { error: "changed" } };
        else done.set(x, true);
        s.changes.push(`${x} alone`);
        return { status: 200, body: { undo: [7] } };
      }
      const row = /^api\/data\/rows\/(\w+)$/.exec(path)?.[1];
      if (method === "PUT" && row && done.has(row)) {
        const on = (body.values as Record<string, boolean>)[BOX] === true;
        if (done.get(row) !== on) s.changes.push(`${row} ${on}`);
        done.set(row, on);
        const said = { id: row, values: { [BOX]: on }, updated: 2 };
        return {
          status: 200,
          body: body.offer ? { row: said, took: [BOX], clashed: 0 } : { row: said },
        };
      }
      return { status: 404, body: { error: "none" } };
    },
    day() {
      const one = { type: "t_tareas", collection: "Tareas", start: null };
      const today = (x: string, title: string, more = {}) => ({
        ...{ ...one, id: x, title, task: true, done: done.get(x) ?? false, doneField: BOX },
        ...{ time: null, day: null, ...more },
      });
      const left = { ...one, day: "2026-01-02", time: null, moves: true, doneField: BOX };
      return {
        day: DAY,
        items: [
          today(CALL, "Llamar"),
          today(WATER, "Regar"),
          today(PILL, "Pastilla", { time: DAY, day: DAY, done: s.pill }),
        ],
        total: 3,
        left: {
          items: [
            ...(done.get(TAX) ? [] : [{ ...left, id: TAX, title: "Pagar" }]),
            { ...left, id: CURE, title: "Cura", time: "2026-01-02" },
          ],
          total: done.get(TAX) ? 1 : 2,
        },
      };
    },
  };
  return s;
}

/** A computer: its files, its list of what waits, and the pages opened over them. */
function computer(srv: ReturnType<typeof server>) {
  const dir = mkdtempSync(join(tmpdir(), "boni-today-"));
  const shell = shellRules.createUnsent(dir);
  const files = new Map<string, string>();
  const unsent = () => {
    try {
      return readFileSync(join(dir, "unsent.json"), "utf8");
    } catch {
      return null;
    }
  };
  let user = "ejemplo.uno";
  const page = async (kind: "main" | "widget") => {
    vi.resetModules();
    const boni: Store = await import("./store.ts");
    let listen: (e: unknown) => void = () => undefined;
    const nothing = new Proxy({}, { get: () => () => undefined });
    await boni.init(kind, {
      transport: {
        request: async (method: string, path: string, body?: Record<string, unknown>) => {
          const ticket = shell.sending(method, path, body);
          const a = srv.answer(method, path, body ?? {});
          const text = JSON.stringify(a?.body ?? {});
          shell.answered(ticket, a !== null && shellRules.taken(a.status), text);
          return a
            ? { ok: true, status: a.status, body: text }
            : { ok: false, offline: true, message: "refused" };
        },
      },
      store: {
        read: async (n: string) => (n === "unsent.json" ? unsent() : (files.get(n) ?? null)),
        write: async (n: string, t: string) => void files.set(n, t),
        remove: async (n: string) => void files.delete(n),
        names: async () => [...files.keys()],
      },
      keepUnsent: (text: string) => shell.keep(text),
      getSettings: async () =>
        ({
          ...{
            serverUrl: "https://boni.example.com",
            hasToken: user !== "",
            user,
            device: "equipo",
          },
          ...{ language: "es", theme: "dark", live: true, hiddenWidgets: [] },
        }) as unknown as ClientSettings,
      onEvent: (l: (e: unknown) => void) => {
        listen = l;
        return () => undefined;
      },
      desktop: nothing,
      phone: null,
      live: true,
    } as unknown as Host);
    const state = () => boni.useStore.getState();
    const item = (x: string) => state().today?.find((y) => y.id === x);
    return {
      boni,
      state,
      item,
      say: (e: unknown) => listen(e),
      tick: async (x: string) => {
        const it = item(x);
        if (it) await boni.tickToday(it);
        await settled();
      },
      left: () => state().todayLeft.map((x) => x.title),
      toast: () => state().toast?.text,
      undo: async () => {
        state().toast?.action?.run();
        await settled();
      },
    };
  };
  return {
    page,
    files,
    kept: () => JSON.parse(unsent() ?? "[]") as KeptWrite[],
    signIn: (as: string) => {
      user = as;
    },
  };
}
const settled = () => new Promise((ok) => setTimeout(ok, 20));

let srv: ReturnType<typeof server>;
let pc: ReturnType<typeof computer>;
beforeEach(() => {
  srv = server();
  pc = computer(srv);
});
/** A widget of the day with the server's list. */
async function widget() {
  const w = await pc.page("widget");
  await w.boni.openToday();
  await w.boni.loadToday();
  return w;
}

describe("«Hoy» in a widget (task 325)", () => {
  it("a tick goes to the server once, and what it says after is what is there", async () => {
    const w = await widget();
    await w.tick(CALL);
    expect(srv.changes).toEqual([`${CALL} true`]);
    expect(w.item(CALL)?.done).toBe(true);
    expect(w.toast()).toBe("Hecha: Llamar");
    await w.undo();
    expect(srv.changes).toEqual([`${CALL} true`, `${CALL} false`]);
    expect(pc.kept()).toEqual([]);
  });

  it("with no network a tick stays, on the device too, shown so by the next widget, and Boni's window sends it once", async () => {
    let w = await widget();
    srv.is = "out";
    await w.tick(CALL);
    await w.tick(WATER);
    expect(w.item(CALL)?.done).toBe(true);
    expect(w.toast()).toBe("Hecha, y se guardará al volver la red: Regar");
    expect(pc.kept()).toHaveLength(2);
    // The computer started again with no network: the list it kept, with its hour, and the ticks over it.
    w = await widget();
    expect([w.item(CALL)?.done, w.item(WATER)?.done, w.item(PILL)?.done]).toEqual([
      true,
      true,
      false,
    ]);
    expect(w.state()).toMatchObject({ todayKept: true, todayMissed: { why: "offline" } });
    // The window opens with the server back.
    srv.is = "there";
    await pc.page("main");
    await vi.waitFor(() => expect(pc.kept()).toEqual([]));
    expect(srv.changes.sort()).toEqual([`${CALL} true`, `${WATER} true`]);
    // Unticked on the phone since: the widget does not say otherwise, nor sends its own again.
    srv.done.set(CALL, false);
    w.say({ type: "changed", what: "records" });
    await w.boni.loadToday();
    expect(w.item(CALL)?.done).toBe(false);
    await w.tick(WATER);
    expect(srv.done.get(CALL)).toBe(false);
    expect(srv.done.get(WATER)).toBe(false);
  });

  it("a tick whose answer was lost is not made twice", async () => {
    const w = await widget();
    srv.is = "lost";
    await w.tick(CALL);
    expect(pc.kept()).toHaveLength(1);
    srv.is = "there";
    await pc.page("main");
    await vi.waitFor(() => expect(pc.kept()).toEqual([]));
    expect(srv.changes).toEqual([`${CALL} true`]);
  });

  it("ticked and unticked with no network: as it was, once the network is back", async () => {
    const w = await widget();
    srv.is = "out";
    await w.tick(CALL);
    await w.undo();
    expect(w.item(CALL)?.done).toBe(false);
    srv.is = "there";
    await pc.page("main");
    await vi.waitFor(() => expect(pc.kept()).toEqual([]));
    expect(srv.done.get(CALL)).toBe(false);
  });

  it("one left undone, ticked with no network: out of its list, and back in it with «Deshacer»", async () => {
    const w = await widget();
    const pay = w.state().todayLeft[0];
    srv.is = "out";
    if (pay) await w.boni.changeLeft(pay, "done");
    expect(w.left()).toEqual(["Cura"]);
    expect(w.state().todayLeftTotal).toBe(1);
    expect(w.toast()).toBe("Hecha, y se guardará al volver la red: Pagar");
    await w.undo();
    expect(w.left()).toEqual(["Pagar", "Cura"]);
    if (pay) await w.boni.changeLeft(pay, "done");
    srv.is = "there";
    await pc.page("main");
    await vi.waitFor(() => expect(pc.kept()).toEqual([]));
    expect(srv.done.get(TAX)).toBe(true);
    await w.boni.loadToday();
    expect(w.left()).toEqual(["Cura"]);
  });

  it("of a series kept in one record, that day's alone; with no network it is not ticked, and says so", async () => {
    const w = await widget();
    srv.is = "out";
    await w.tick(PILL);
    expect(w.item(PILL)?.done).toBe(false);
    expect(w.toast()).toBe("Sin conexión: no se ha hecho nada");
    const cure = w.state().todayLeft[1];
    if (cure) expect(await w.boni.changeLeft(cure, "done")).toBe(false);
    expect(pc.kept()).toEqual([]);
    srv.is = "there";
    await w.tick(PILL);
    expect(srv.changes).toEqual([`${PILL} alone`]);
    expect(w.item(PILL)?.done).toBe(true);
  });

  it("the list it kept is only of its day, its zone and its account", async () => {
    const w = await widget();
    const kept = JSON.parse(pc.files.get("today.json") as string);
    srv.is = "out";
    for (const other of [{ day: "2026-01-01" }, { of: "x|ejemplo.dos" }, { zone: "Asia/Tokyo" }]) {
      pc.files.set("today.json", JSON.stringify({ ...kept, ...other }));
      const again = await widget();
      expect(again.state()).toMatchObject({ today: null, todayLeft: [] });
    }
    expect(w.state().today).toHaveLength(3);
  });

  it("asks again when the server says that something changed, and Boni's window does not", async () => {
    const w = await widget();
    const heard = vi.fn();
    const stop = w.boni.watchDay(heard);
    w.say({ type: "changed", what: "records" });
    await settled();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    const main = await pc.page("main");
    await settled();
    const { asked } = srv;
    main.say({ type: "changed", what: "records" });
    await settled();
    expect(srv.asked).toBe(asked);
  });

  it("signing out takes the kept list with it, and leaves what waits", async () => {
    const w = await widget();
    srv.is = "out";
    await w.tick(CALL);
    expect(pc.files.has("today.json")).toBe(true);
    pc.signIn("");
    await pc.page("main");
    expect(pc.files.has("today.json")).toBe(false);
    expect(pc.kept()).toMatchObject([{ values: { [BOX]: true }, by: "ejemplo.uno" }]);
  });
});
