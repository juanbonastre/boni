/**
 * What was typed and the server did not take (task 211): the store itself over a transport that answers what each test
 * says, and over the desktop's own list (apps/boni-desktop/unsent.cjs), so what the page settles leaves that too.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textMark } from "@boni/views";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataRow } from "./core/agent.ts";
import { type KeptWrite, rowWrite } from "./core/unsent.ts";
import type { ClientSettings, Host } from "./host.ts";

/** None: the server was not reached; a status of 0: the same, in the words of its body. */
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
/**
 * The timers the stores of this file set. A request a test never answers leaves one that raises the doubt a second later
 * (`reach.waits`): with the file ended it found no page to ask, and the run was red with every test passing.
 */
const timers = new Set<ReturnType<typeof setTimeout>>();
const setReal = globalThis.setTimeout;
beforeAll(() => {
  globalThis.setTimeout = Object.assign((...a: Parameters<typeof setTimeout>) => {
    const timer = setReal(...a);
    timers.add(timer);
    return timer;
  }, setReal);
});
afterAll(() => {
  globalThis.setTimeout = setReal;
  for (const timer of timers) clearTimeout(timer);
});

/** An app over `files` (the device's) and a server that answers a row's writes with `write`. */
async function open(o: {
  write?: (w: Asked) => Answer | Promise<Answer>;
  other?: (w: Asked) => Answer | undefined | Promise<Answer>;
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
  const device = { room: true, listen: (_e: unknown): void => undefined };
  const host = {
    transport: {
      request: async (method: string, path: string, body?: unknown) => {
        const w = { method, path, body: (body ?? {}) as Record<string, unknown> };
        const ticket = shell?.sending(method, path, body);
        let a: Answer;
        if (method === "PUT" && path.startsWith("api/data/rows/")) {
          asked.push(w);
          a = await server.write(w);
        } else a = (await o.other?.(w)) ?? { status: 404, body: { error: "none" } };
        const text = JSON.stringify(a?.body ?? {});
        shell?.answered(ticket, a !== null && shellRules.taken(a.status), text);
        return a?.status
          ? { ok: true, status: a.status, body: text }
          : { ok: false, offline: true, message: a ? String(a.body) : "refused" };
      },
    },
    store: {
      read: async (n: string) => read(n),
      write: async (n: string, t: string) => void files.set(n, t),
      remove: async (n: string) => void files.delete(n),
      names: async () => [...files.keys()],
    },
    keepUnsent: (text: string) => {
      if (!device.room) return false;
      if (shell) shell.keep(text);
      else if (text === "[]") files.delete("unsent.json");
      else files.set("unsent.json", text);
      return true;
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
    onEvent: (listen: (e: unknown) => void) => {
      device.listen = listen;
      return () => undefined;
    },
    desktop: shell ? nothing : null,
    phone: null,
    live: true,
  } as unknown as Host;
  await boni.init("main", host);
  return {
    asked,
    server,
    /** What the device does: whether it has room, and what it tells the page. */
    device: device,
    kept: () => JSON.parse(read("unsent.json") ?? "[]") as KeptWrite[],
    files,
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
    // Something of this account's waits: signing out says so first (DT-50).
    const left = boni.logout();
    await vi.waitFor(() => expect(state().leaving?.n).toBe(1));
    state().leaving?.answer(true);
    await left;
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

  it("DT-44 · DT-50 · signing out takes the account's files, and leaves what was made here and the server has not", async () => {
    const mine = { kind: "row", by: "ejemplo.uno", id: "x" };
    const app = await open({
      files: { "made-offline.json": [mine], "charts.json": [{ name: "Apuntes" }] },
    });
    await boni.logout();
    await vi.waitFor(() => expect(app.files.has("charts.json")).toBe(false));
    expect(app.files.get("made-offline.json")).toBe(JSON.stringify([mine]));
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

describe("a note's text with answers late or lost (task 248)", () => {
  const texts = () =>
    state().rowDoc?.spec.blocks.map((b) => ("text" in b ? (b.text as string) : ""));
  /** The open note's paragraphs as they are being typed, sent as its pause ends. */
  const type = (...lines: string[]) => {
    const now = state().rowDoc?.spec.blocks ?? [];
    boni.setPageBlocks(
      lines.map((text, i) => ({ id: now[i]?.id ?? `nuevo${i}`, type: "text" as const, text })),
    );
    return boni.flushRowBody();
  };
  /** A server with one note, which refuses a text made on another than it has. */
  async function note(text: string) {
    const now = { text, version: 1 };
    const there = (body?: string): Answer => ({
      status: 200,
      body: { row: { id: "r_01", type: LIBRO, values: {}, updated: now.version, body } },
    });
    const take = ({ body }: Asked): Answer => {
      if (!(body.bodyWas as string[]).includes(textMark(now.text)))
        return { status: 409, body: { error: "text-changed", text: now.text } };
      now.text = body.body as string;
      now.version++;
      return there();
    };
    const read = {
      row: async () => {
        const got = there(now.text);
        await new Promise((ok) => setTimeout(ok));
        return got;
      },
      changes: async (): Promise<Answer> => ({
        status: 200,
        body: { version: now.version, types: {} },
      }),
    };
    const elsewhere = (text: string) => {
      now.text = text;
      now.version++;
    };
    const app = await open({
      write: take,
      other: (w) => {
        if (w.path === "api/data/rows/r_01") return read.row();
        if (w.path.startsWith("api/data/changes")) return read.changes();
        return undefined;
      },
    });
    await boni.openRow(LIBRO, "r_01");
    expect(texts()?.join("\n\n")).toBe(text);
    /** The paragraphs the server has. */
    const has = () => now.text.trim().split(/\n{2,}/);
    return { app, now, has, take, read, there, elsewhere };
  }

  it("a paragraph the server took with no answer, gone on with here, stays once", async () => {
    const { app, now, has, take, elsewhere } = await note("Uno.");
    app.server.write = (w) => {
      take(w);
      return null;
    };
    await type("Uno.", "Comprar pan.");
    expect(now.text).toContain("Comprar pan.");
    elsewhere(`${now.text}\n\nLlamar al taller.`);
    app.server.write = take;
    await type("Uno.", "Comprar pan y leche.");
    expect(has()).toEqual(["Uno.", "Comprar pan y leche.", "Llamar al taller."]);
    expect(texts()).toEqual(["Uno.", "Comprar pan y leche.", "Llamar al taller."]);
  });

  it("a text of before that another device puts back is not written over in silence", async () => {
    const { now, has, elsewhere } = await note("Uno.");
    await type("Uno.", "Dos.");
    const before = now.text;
    await type("Uno.", "Dos.", "Tres.");
    elsewhere(before);
    await type("Uno, aquí.", "Dos.", "Tres.");
    expect(has()).toEqual(["Uno, aquí.", "Dos."]);
    expect(texts()).toEqual(["Uno, aquí.", "Dos."]);
  });

  it("typed while the note was in the trash, it goes once another device has restored it", async () => {
    const { app, now, has, take, elsewhere } = await note("Uno.");
    app.server.write = () => ({ status: 410, body: { error: "deleted" } });
    await type("Uno, aquí.");
    expect(state().held).toHaveLength(1);
    app.server.write = take;
    elsewhere(now.text);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(has()).toEqual(["Uno, aquí."]));
    expect(state().held).toEqual([]);
    expect(texts()).toEqual(["Uno, aquí."]);
  });

  it("coming back while a text sent never gets its answer asks for the note once, not without end", async () => {
    const { app, now, take, read, elsewhere } = await note("Uno.");
    let late: (a: Answer) => void = () => undefined;
    app.server.write = () => new Promise<Answer>((ok) => (late = ok));
    void type("Uno, aquí.");
    await Promise.resolve();
    // A cell's save takes the text with it.
    app.server.write = take;
    await boni.editRowValue(LIBRO, "r_01", "lugar", "Sala 2");
    expect(now.text.trim()).toBe("Uno, aquí.");
    elsewhere(`${now.text}\n\nDe fuera.`);
    const row = vi.spyOn(read, "row");
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(row).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok, 50));
    expect(row).toHaveBeenCalledTimes(1);
    late(null);
    await vi.waitFor(() => expect(texts()).toEqual(["Uno, aquí.", "De fuera."]));
  });

  it("what is typed while the same note is opened again stays, there and on the screen (task 267)", async () => {
    const { app, has, take } = await note("Uno.");
    let answer: () => void = () => undefined;
    app.server.write = (w) => new Promise<Answer>((ok) => (answer = () => ok(take(w))));
    void type("Uno.", "Dos.");
    const again = boni.openRow(LIBRO, "r_01");
    app.server.write = take;
    // Its text is still on its way: the note is there, and he goes on.
    boni.setPageBlocks([
      ...(state().rowDoc?.spec.blocks ?? []),
      { id: "nuevo9", type: "text" as const, text: "Tres." },
    ]);
    answer();
    await again;
    expect(texts()).toEqual(["Uno.", "Dos.", "Tres."]);
    await type("Uno.", "Dos.", "Tres.", "Cuatro.");
    expect(has()).toEqual(["Uno.", "Dos.", "Tres.", "Cuatro."]);
  });

  it("the open note is read again once the connection is back (task 267)", async () => {
    const { app, elsewhere } = await note("Uno.");
    elsewhere("Uno.\n\nDe fuera.");
    app.device.listen({ type: "changed", what: "all" });
    await vi.waitFor(() => expect(texts()).toEqual(["Uno.", "De fuera."]));
  });

  it("a change made between the lists read and their version said is asked for the next time (task 267)", async () => {
    const { app, read, elsewhere } = await note("Uno.");
    const { changes } = read;
    let answer: () => void = () => undefined;
    read.changes = () => new Promise<Answer>((ok) => (answer = () => ok(changes())));
    const row = vi.spyOn(read, "row");
    app.device.listen({ type: "changed", what: "all" });
    await vi.waitFor(() => expect(row).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok, 20));
    elsewhere("Uno.\n\nDe fuera.");
    read.changes = changes;
    answer();
    await new Promise((ok) => setTimeout(ok));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(texts()).toEqual(["Uno.", "De fuera."]));
  });

  it("a server that takes a text and does not answer: it is on the device before the app can be killed (task 267)", async () => {
    const { app } = await note("Uno.");
    vi.useFakeTimers();
    app.server.write = () => new Promise<Answer>(() => undefined);
    void type("Uno.", "Dos.");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(app.kept()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(app.kept()).toMatchObject([{ path: ROW, body: "Uno.\n\nDos.\n" }]);
  });

  it("a browser with no room for what waits says so, once, and never that it is kept (task 267)", async () => {
    const { app } = await note("Uno.");
    app.server.write = () => null;
    app.device.room = false;
    await type("Uno.", "Dos.");
    expect(toast()).toBe(state().t("save.noRoom"));
    boni.useStore.setState({ toast: null });
    await type("Uno.", "Dos.", "Tres.");
    expect(toast()).toBeNull();
    // A server that is there and fails, and one that answers late, with the list empty since.
    app.server.write = () => ({ status: 500, body: { error: "x" } });
    await type("Uno.", "Dos.", "Tres.", "¿Qué?");
    expect(toast()).toBeNull();
    app.device.room = true;
    await type("Uno.", "Dos.", "Tres.", "Cuatro.");
    expect(app.kept()).toMatchObject([{ body: "Uno.\n\nDos.\n\nTres.\n\nCuatro.\n" }]);
  });

  it("a refusal that comes after a newer text was taken joins nothing", async () => {
    const { app, now, take } = await note("Uno.");
    let late: (a: Answer) => void = () => undefined;
    app.server.write = () => new Promise<Answer>((ok) => (late = ok));
    const first = type("Uno.", "Dos.");
    await Promise.resolve();
    app.server.write = take;
    await type("Uno.", "Dos.", "Tres.");
    const taken = now.text;
    app.server.write = () => new Promise<Answer>(() => undefined);
    void type("Uno.", "Dos.", "Tres.", "Cuatro.");
    late({ status: 409, body: { error: "text-changed", text: "Otra cosa." } });
    await first;
    expect(now.text).toBe(taken);
    expect(texts()).toEqual(["Uno.", "Dos.", "Tres.", "Cuatro."]);
  });

  it("the note read as the window came back, before what was typed since got there, does not show the old text", async () => {
    const { now, has, read, there, elsewhere } = await note("Uno.");
    elsewhere("Uno.\n\nDe fuera.");
    let answer: () => void = () => undefined;
    const old = there(now.text);
    const next = read.row;
    read.row = () => {
      read.row = next;
      return new Promise<Answer>((ok) => {
        answer = () => ok(old);
      });
    };
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(read.row).toBe(next));
    await type("Uno, aquí.");
    expect(texts()).toEqual(["Uno, aquí.", "De fuera."]);
    await type("Uno, aquí.", "De fuera.", "Más.");
    const row = vi.spyOn(read, "row");
    answer();
    await vi.waitFor(() => expect(row).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok));
    expect(has()).toEqual(["Uno, aquí.", "De fuera.", "Más."]);
    expect(texts()).toEqual(["Uno, aquí.", "De fuera.", "Más."]);
    expect(boni.canUndoPage()).toBe(true);
  });
});

describe("an expense and the network going (task 343)", () => {
  const FORM = {
    submit: { action: "gasto.apuntar" },
    sections: [],
    fields: [],
  } as unknown as Parameters<Store["submit"]>[0];
  const DOWN = { status: 0, body: "net::ERR_CONNECTION_REFUSED" };
  const CUT = { status: 0, body: "net::ERR_CONNECTION_RESET" };
  /** The app whose server is down for all but a capture, answered as each test says. */
  async function noting(capture = DOWN) {
    const heard: unknown[] = [];
    const say: { capture: { status: number; body?: unknown } } = { capture };
    const app = await open({
      other: ({ method, path, body }) => {
        if (!path.startsWith("api/v1/actions")) return undefined;
        if (method !== "POST" || path !== "api/v1/actions") return DOWN;
        if (say.capture.status) heard.push(body);
        return say.capture;
      },
    });
    const queue = () => JSON.parse(app.files.get("queue.json") ?? "[]") as { tried?: boolean }[];
    return { app, heard, say, queue };
  }

  it("cut on its way, it may be there: undone with no network, it is not said undone and waits", async () => {
    const { queue } = await noting(CUT);
    const r = await boni.submit(FORM, { importe: 3 });
    expect(r.kind).toBe("queued");
    expect(queue()).toMatchObject([{ tried: true }]);
    if (r.kind === "queued") r.undo?.();
    await vi.waitFor(() => expect(toast()).toBe(state().t("error.offline")));
    expect(queue()).toMatchObject([{ tried: true }]);
  });

  it("never sent, it is undone with no network", async () => {
    const { queue } = await noting();
    const r = await boni.submit(FORM, { importe: 3 });
    if (r.kind === "queued") r.undo?.();
    await vi.waitFor(() => expect(toast()).toBe(state().t("shortcut.undone")));
    expect(queue()).toEqual([]);
  });

  it("opened again with one that waits, it goes at once, not at the next minute", async () => {
    const heard: unknown[] = [];
    const request = { action: "gasto.apuntar", client_id: "k1", values: { importe: 3 } };
    const app = await open({
      files: { "queue.json": [{ request }] },
      other: ({ path, body }) => {
        if (path !== "api/v1/actions") return undefined;
        heard.push(body);
        return { status: 200, body: { status: "ok", message: "" } };
      },
    });
    await vi.waitFor(() => expect(app.files.has("queue.json")).toBe(false));
    expect(heard).toMatchObject([{ client_id: "k1" }]);
  });

  it("signing out counts it too, and signed in again it goes at once", async () => {
    const { app, heard, say, queue } = await noting();
    await boni.submit(FORM, { importe: 3 });
    const out = boni.logout();
    await vi.waitFor(() => expect(state().leaving?.n).toBe(1));
    state().leaving?.answer(true);
    await out;
    await vi.waitFor(() => expect(queue()).toEqual([]));
    say.capture = { status: 200, body: { status: "ok", message: "" } };
    await signIn("ejemplo.uno");
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    await vi.waitFor(() => expect(app.files.has("queue.json")).toBe(false));
  });
});
