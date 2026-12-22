/**
 * What was typed and the server did not take (task 211): the store itself over a transport that answers what each test
 * says, and over the desktop's own list (apps/boni-desktop/unsent.cjs), so what the page settles leaves that too.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataRow } from "./core/agent.ts";
import { type KeptWrite, rowWrite } from "./core/unsent.ts";
import type { ClientSettings, Host } from "./host.ts";

type Answer = { status: number; body?: unknown } | null;
type Asked = { method: string; path: string; body: Record<string, unknown> };
type Store = typeof import("./store.ts");
interface Shell {
  sending(method: string, path: string, body: unknown): unknown;
  answered(ticket: unknown, reached: boolean, text: string): void;
  keep(text: string): void;
}
const shellRules = createRequire(import.meta.url)("../../boni-desktop/unsent.cjs") as {
  createUnsent(dir: string): Shell;
  taken(status: number): boolean;
};

const ROW = "api/data/rows/r_01";
const LIBRO = "t_libro";
const row = (values: DataRow["values"], updated = 1) => ({ id: "r_01", values, updated });
const ok = (values: DataRow["values"], updated = 2): Answer => ({
  status: 200,
  body: { row: row(values, updated) },
});
const changed = (fields: string[], values: DataRow["values"]): Answer => ({
  status: 409,
  body: { error: "changed", fields, row: row(values, 3) },
});
const bad: Answer = { status: 400, body: { error: "bad-values" } };

let boni: Store;
beforeEach(async () => {
  vi.resetModules();
  boni = await import("./store.ts");
});
afterEach(() => vi.useRealTimers());

/** An app over `files` (the device's) and a server that answers a row's writes with `write`. */
async function open(o: {
  write?: (w: Asked) => Answer | Promise<Answer>;
  other?: (w: Asked) => Answer | undefined;
  files?: Record<string, unknown>;
  user?: string;
  desktop?: boolean;
}) {
  const files = new Map(Object.entries(o.files ?? {}).map(([k, v]) => [k, JSON.stringify(v)]));
  const asked: Asked[] = [];
  const dir = o.desktop ? mkdtempSync(join(tmpdir(), "boni-store-")) : "";
  const shell = o.desktop ? shellRules.createUnsent(dir) : null;
  if (shell && files.has("unsent.json")) shell.keep(files.get("unsent.json") as string);
  const read = (name: string) => {
    if (!shell || name !== "unsent.json") return files.get(name) ?? null;
    try {
      return readFileSync(join(dir, name), "utf8");
    } catch {
      return null;
    }
  };
  let settings = {
    serverUrl: "https://boni.example.com",
    hasToken: true,
    user: o.user ?? "ejemplo.uno",
    device: "equipo",
    language: "es",
    theme: "dark",
    live: true,
    hiddenWidgets: [],
  } as unknown as ClientSettings;
  const nothing = new Proxy({}, { get: () => () => undefined });
  const server = { write: o.write ?? (() => null) };
  const host = {
    transport: {
      request: async (method: string, path: string, body?: unknown) => {
        const w = { method, path, body: (body ?? {}) as Record<string, unknown> };
        const ticket = shell?.sending(method, path, body);
        let a: Answer;
        if (method === "PUT" && path.startsWith("api/data/rows/")) {
          asked.push(w);
          a = await server.write(w);
        } else a = o.other?.(w) ?? { status: 404, body: { error: "none" } };
        const text = JSON.stringify(a?.body ?? {});
        shell?.answered(ticket, a !== null && shellRules.taken(a.status), text);
        return a
          ? { ok: true, status: a.status, body: text }
          : { ok: false, offline: true, message: "refused" };
      },
    },
    store: {
      read: async (n: string) => read(n),
      write: async (n: string, t: string) => void files.set(n, t),
      remove: async (n: string) => void files.delete(n),
    },
    keepUnsent: (text: string) => {
      if (shell) shell.keep(text);
      else if (text === "[]") files.delete("unsent.json");
      else files.set("unsent.json", text);
    },
    getSettings: async () => settings,
    login: async (form: { user: string }) => {
      settings = { ...settings, user: form.user, hasToken: true, sessionEnded: false };
      return { ok: true, settings };
    },
    logout: async () => {
      settings = { ...settings, user: "", hasToken: false };
      return settings;
    },
    onEvent: () => () => undefined,
    desktop: shell ? nothing : null,
    phone: null,
    live: true,
  } as unknown as Host;
  await boni.init("main", host);
  return {
    asked,
    server,
    kept: () => JSON.parse(read("unsent.json") ?? "[]") as KeptWrite[],
    cells: () => JSON.parse(files.get("held-cells.json") ?? "[]") as { typed: unknown }[],
  };
}
const state = () => boni.useStore.getState();
const toast = () => state().toast?.text ?? null;
const show = (values: DataRow["values"]) =>
  boni.useStore.setState({
    rows: { [LIBRO]: { rows: [row(values)], titles: {}, ghosts: [], columns: {} } },
  } as never);
const shown = () => state().rows[LIBRO]?.rows[0]?.values;
const signIn = (user: string) =>
  boni.login({ serverUrl: "https://boni.example.com", user, password: "x", device: "equipo" });

describe("a write the server did not take (task 211)", () => {
  for (const desktop of [false, true])
    for (const status of [401, 403, 408, 429])
      it(`a ${status} keeps what was typed, on the device too${desktop ? " (desktop)" : ""}`, async () => {
        const app = await open({
          desktop,
          write: () => ({ status, body: { error: "unauthorized" } }),
        });
        show({ lugar: "Sala 1" });
        await boni.editCell(LIBRO, "r_01", "lugar", "Sala 2");
        expect(shown()).toEqual({ lugar: "Sala 2" });
        expect(app.kept()).toMatchObject([{ path: ROW, values: { lugar: "Sala 2" } }]);
      });

  it("signed in again, what was kept goes at once", async () => {
    const app = await open({ write: () => ({ status: 401, body: { error: "unauthorized" } }) });
    show({ lugar: "Sala 1" });
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 2");
    app.server.write = () => ok({ lugar: "Sala 2" });
    await signIn("ejemplo.uno");
    await vi.waitFor(() => expect(app.kept()).toEqual([]));
    expect(app.asked.at(-1)?.body).toMatchObject({ values: { lugar: "Sala 2" } });
  });

  it("the desktop's list loses what the page settles itself: a refused value, a cell held in the notice", async () => {
    const app = await open({ desktop: true });
    show({ lugar: "Sala 1", hora: "10:00" });
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 2");
    expect(app.kept()).toHaveLength(1);
    app.server.write = () => bad;
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 3");
    expect(app.kept()).toEqual([]);
    expect(toast()).toBe(state().t("db.refused"));

    app.server.write = () => null;
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 4");
    await boni.editCell(LIBRO, "r_01", "hora", "11:00");
    app.server.write = ({ body }) =>
      "lugar" in (body.values as object)
        ? changed(["lugar"], { lugar: "Patio", hora: "10:00" })
        : null;
    await boni.editCell(LIBRO, "r_01", "hora", "12:00");
    expect(state().held).toMatchObject([{ field: "lugar", typed: "Sala 4", now: "Patio" }]);
    await vi.waitFor(() => expect(app.kept()[0]).toMatchObject({ values: { hora: "12:00" } }));
    expect(app.cells()).toMatchObject([{ typed: "Sala 4" }]);
  });

  it("one refused field of a kept write is the only one lost, and it is said once", async () => {
    const write = ({ body }: Asked): Answer =>
      "borrada" in (body.values as object) ? bad : ok(body.values as DataRow["values"]);
    const app = await open({
      write,
      files: {
        "unsent.json": [
          rowWrite("r_01", { lugar: "Sala 2", borrada: "x" }, "Texto", 10, { lugar: ["Sala 1"] }),
        ],
      },
    });
    await vi.waitFor(() => expect(app.asked).toHaveLength(4));
    expect(app.asked.slice(1).map((a) => a.body)).toEqual([
      { values: { lugar: "Sala 2" }, was: { lugar: ["Sala 1"] } },
      { values: { borrada: "x" } },
      { values: {}, body: "Texto" },
    ]);
    await vi.waitFor(() => expect(toast()).toBe(state().t("db.refused")));
    expect(app.kept()).toEqual([]);
  });

  it("a cell typed now stays when it is another kept one that is refused, and goes back when it is itself", async () => {
    const app = await open({});
    show({ lugar: "Sala 1", borrada: "a" });
    await boni.editCell(LIBRO, "r_01", "borrada", "x");
    app.server.write = ({ body }) =>
      "borrada" in (body.values as object) ? bad : ok({ lugar: "Sala 2", borrada: "a" });
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 2");
    expect(shown()).toEqual({ lugar: "Sala 2", borrada: "a" });
    expect(toast()).toBe(state().t("db.refused"));
    expect(app.kept()).toEqual([]);
  });

  for (const inTable of [true, false])
    it(`a value refused on the open row goes back there too, ${inTable ? "with" : "without"} its table loaded`, async () => {
      await open({ write: () => bad });
      if (inTable) show({ lugar: "Sala 1" });
      boni.useStore.setState({ row: row({ lugar: "Sala 1" }) });
      await boni.editRowValue(LIBRO, "r_01", "lugar", "Sala 2", "Sala 1");
      expect(state().row?.values).toEqual({ lugar: "Sala 1" });
      expect(toast()).toBe(state().t("db.refused"));
    });

  it("two quick edits of a cell answered out of order are not a change made elsewhere", async () => {
    const answers: ((a: Answer) => void)[] = [];
    await open({ write: () => new Promise<Answer>((done) => answers.push(done)) });
    show({ lugar: "A" });
    const first = boni.editCell(LIBRO, "r_01", "lugar", "B");
    const second = boni.editCell(LIBRO, "r_01", "lugar", "C");
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    // The second reached the server first: the first one, which knew only «A», is refused after it.
    answers[1]?.(ok({ lugar: "C" }));
    await second;
    answers[0]?.(changed(["lugar"], { lugar: "C" }));
    await first;
    expect(state().held).toEqual([]);
    expect(shown()).toEqual({ lugar: "C" });
    // One changed elsewhere since is still said.
    const third = boni.editCell(LIBRO, "r_01", "lugar", "D");
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]?.(changed(["lugar"], { lugar: "Patio" }));
    await third;
    expect(state().held).toMatchObject([{ typed: "D", now: "Patio" }]);
  });
});

describe("what one account typed on a device another one uses (task 211)", () => {
  const held = {
    kind: "cell",
    path: "api/data/rows/r_02",
    id: "r_02",
    field: "lugar",
    typed: "Sala 2",
    now: "Patio",
  };

  it("is not shown nor sent to the other, and is back with its own", async () => {
    const app = await open({
      write: () => ({ status: 401, body: { error: "unauthorized" } }),
      files: { "held-cells.json": [{ ...held, by: "ejemplo.uno" }] },
    });
    expect(state().held).toEqual([held]);
    show({ lugar: "Sala 1" });
    await boni.editCell(LIBRO, "r_01", "lugar", "Sala 3");
    await boni.logout();
    app.server.write = () => ok({ lugar: "Sala 3" });
    const sent = app.asked.length;
    await signIn("ejemplo.dos");
    expect(state().held).toEqual([]);
    // What this one types goes; the other's waits.
    await boni.editRowValue(LIBRO, "r_03", "lugar", "C", "A");
    const after = new Set(app.asked.slice(sent).map((a) => a.path));
    expect([...after]).toEqual(["api/data/rows/r_03"]);
    const second = app.asked.length;
    expect(app.kept()).toMatchObject([{ path: ROW, by: "ejemplo.uno" }]);
    expect(app.cells()).toEqual([{ ...held, by: "ejemplo.uno" }]);

    await signIn("ejemplo.uno");
    await vi.waitFor(() => expect(app.kept()).toEqual([]));
    expect(app.asked.slice(second).map((a) => a.path)).toEqual([ROW]);
    await vi.waitFor(() => expect(state().held).toEqual([held]));
  });

  it("a start as another account leaves them on the device, unseen", async () => {
    const files = {
      "held-cells.json": [{ ...held, by: "ejemplo.uno" }],
      "unsent.json": [{ ...rowWrite("r_01", { lugar: "B" }, undefined, 10), by: "ejemplo.uno" }],
    };
    const app = await open({ files, user: "ejemplo.dos", write: () => ok({ lugar: "B" }) });
    show({ lugar: "A" });
    expect(state().held).toEqual([]);
    await boni.editRowValue(LIBRO, "r_03", "lugar", "C", "A");
    expect(app.asked.map((a) => a.path)).not.toContain(ROW);
    expect(app.kept()).toMatchObject([{ by: "ejemplo.uno" }]);
  });

  it("a held cell whose write arrives at the start leaves the notice, on the device too", async () => {
    const mine = { ...held, path: ROW, id: "r_01" };
    const app = await open({
      write: () => ok({ lugar: "Sala 2" }),
      files: {
        "held-cells.json": [mine],
        "unsent.json": [rowWrite("r_01", { lugar: "Sala 2" }, undefined, 10)],
      },
    });
    await vi.waitFor(() => expect(app.asked).toHaveLength(1));
    await vi.waitFor(() => expect(app.cells()).toEqual([]));
    expect(state().held).toEqual([]);
  });
});

it("problem 22 · a page's table seen again asks what changed meanwhile and goes on asking (task 211)", async () => {
  vi.useFakeTimers();
  let version = 5;
  let rows = [row({ lugar: "A" })];
  const since: string[] = [];
  await open({
    other: ({ path }) => {
      if (path.startsWith("api/data/blocks/rows"))
        return { status: 200, body: { rows, titles: {}, columns: {}, total: 1, version } };
      if (!path.startsWith("api/data/changes")) return undefined;
      const q = new URLSearchParams(path.split("?")[1]);
      // The window's own question as it starts (task 220) is of no collection.
      if (q.get("types")) since.push(q.get("since") ?? "");
      return {
        status: 200,
        body: { version, types: { [LIBRO]: { rows, gone: [], titles: {}, columns: {} } } },
      };
    },
  });
  const place = () => state().tables.b1?.rows[0]?.values.lugar;
  const visit = () => {
    const stop = boni.watchRows(LIBRO);
    void boni.loadTableRows("b1", LIBRO, [], []);
    return stop;
  };
  const stop = visit();
  await vi.waitFor(() => expect(place()).toBe("A"));
  stop();
  // Changed elsewhere while it was not on the screen.
  rows = [row({ lugar: "B" }, 6)];
  version = 6;
  const again = visit();
  await vi.waitFor(() => expect(place()).toBe("B"));
  rows = [row({ lugar: "C" }, 7)];
  version = 7;
  await vi.advanceTimersByTimeAsync(5_000);
  await vi.waitFor(() => expect(place()).toBe("C"));
  expect(since.slice(0, 2)).toEqual(["5", "6"]);
  again();
});

describe("the numbers and charts of a collection (task 213)", () => {
  it("count again a row brought back from «Papelera»", async () => {
    await open({ other: () => ({ status: 200, body: { ok: true } }) });
    const ticks = () => state().rowTicks[LIBRO] ?? 0;
    const before = ticks();
    await boni.restoreFromTrash({
      kind: "row",
      id: "r_01",
      title: "Rayuela",
      icon: "",
      type: LIBRO,
      collection: "Libros",
      deleted: 1,
      lost: false,
    });
    expect(ticks()).toBeGreaterThan(before);
  });
});
