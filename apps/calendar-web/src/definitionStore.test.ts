/**
 * A change of a calendar's definition in the store, over a server that answers when the test says (task 210): only the
 * properties screen shows it before a snapshot has it, it holds back no other write, it does not wait for ever, and
 * Ctrl+Z after it writes no event in its old form.
 */
import type { Collection, Column, Row, RowChange } from "@boni/calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RemoteSnapshot } from "./remote.ts";

vi.mock("./idb.ts", () => ({
  kvStore: () => ({
    get: async () => null,
    put: async () => {},
    delete: async () => {},
    keys: async () => [],
    clear: async () => {},
  }),
}));
const { useApp } = await import("./store.ts");
const app = () => useApp.getState();

const AULA: Column = { id: "p-mx1", name: "Aula", type: "text" };
const row = (id: string, title: string): Row => ({
  id,
  collectionId: "docencia",
  values: { title, date: "2026-10-22" },
  created: 0,
  updated: 0,
});

/** The server: what it has, what it was sent, and `hold`: its answer to a definition or a colour waits for this. */
let snap: RemoteSnapshot;
let sent: RowChange[][];
let hold: Promise<void> | null;
/** The server refuses the snapshot: the only calendar has no date (`no-calendar`). */
let refused: boolean;
/** The account's external calendars. */
let externals: object[];
/** With no calendar the stream opens all the same, for the account (task 338; an older server refuses it too). */
let opens: boolean;
/** No connection to the server. */
let cut: boolean;
/** So many snapshots not answered yet (a server on its way). */
let failing = 0;
/** An event of the stream, and its end. */
let tell: (event: string, data: unknown) => void;
let drop: () => void;
let push: (event: unknown) => void;
/** The server's definitions changed: a new version, and every device told to take a snapshot. */
const define = (change: (c: Collection, s: RemoteSnapshot) => void) => {
  snap = structuredClone(snap);
  change(snap.collections[0] as Collection, snap);
  snap.version++;
  push({ version: snap.version, full: true, upserts: [], removes: [] });
};
const settle = () => vi.advanceTimersByTimeAsync(20);

beforeEach(async () => {
  vi.useFakeTimers();
  sent = [];
  hold = null;
  refused = false;
  externals = [];
  opens = false;
  cut = false;
  snap = {
    accounts: [{ id: "acc-boni", name: "Boni", email: "Boni" }],
    collections: [
      {
        id: "docencia",
        name: "Docencia",
        columns: [
          { id: "title", name: "Título", type: "text" },
          { id: "date", name: "Fecha", type: "date" },
        ],
      },
    ],
    views: [
      {
        id: "docencia",
        collectionId: "docencia",
        accountId: "acc-boni",
        color: "#60a5fa",
        visible: true,
        mapping: { title: "title", when: { kind: "split", date: "date" } },
      },
    ],
    rows: [row("e_a", "A"), row("e_b", "B")],
    version: 7,
    ignored: [],
    problems: [],
  };
  const json = (x: unknown) => new Response(JSON.stringify(x));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    if (cut) throw new TypeError("Failed to fetch");
    switch (new URL(url).pathname) {
      case "/api/login":
        return json({ token: "t" });
      case "/api/snapshot":
        if (failing > 0) {
          failing--;
          return new Response("", { status: 502 });
        }
        if (refused) return new Response('{"error":"no-calendar"}', { status: 403 });
        return json(snap);
      case "/api/account":
        return json({ prefs: {}, externals, updated: 1 });
      case "/api/external":
        return json({ text: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR", at: 1 });
      case "/api/account/externals":
        externals = body.externals;
        return json({ updated: 2 });
      case "/api/stream":
        if (refused && !opens) return new Response('{"error":"no-calendar"}', { status: 403 });
        return new Response(
          new ReadableStream({
            start(c) {
              tell = (event, data) =>
                c.enqueue(
                  new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
                );
              push = (e) => tell("changes", e);
              drop = () => c.close();
            },
          }),
        );
      case "/api/changes":
        if (refused) return new Response('{"error":"no-calendar"}', { status: 403 });
        return json({ version: snap.version, full: true });
      case "/api/apply":
        if (refused) return new Response('{"error":"no-calendar"}', { status: 403 });
        sent.push(body.changes);
        return json({ version: snap.version, aliases: {} });
      case "/api/collections/definition":
        define((c) => {
          if (body.name) c.name = body.name;
          c.columns = c.columns.filter((x) => !body.remove?.includes(x.id));
          for (const p of body.set ?? []) c.columns.push(p);
        });
        break;
      case "/api/collections/color":
        define((_, s) => {
          for (const v of s.views) v.color = body.color;
        });
        break;
      default:
        return json({});
    }
    const { version } = snap;
    await Promise.race([
      hold,
      new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new Error("abort")))),
    ]);
    return json({ version });
  });
  await app().connectServer("http://server.example", "elena", "x");
  await settle();
});
afterEach(async () => {
  await app().disconnectServer();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const schema = () => app().data.calendars[0]?.schema ?? [];
const pending = () => app().edits.map((e) => e.edit);

describe("the only calendar loses its date column and gets it back (task 244)", () => {
  it("is live again with the snapshot that comes after, not offline until it is reloaded", async () => {
    expect(app().remote.status).toBe("live");
    refused = true;
    define(() => {});
    await settle();
    // Said as what it is, not as «Sin conexión» over its last copy (task 245).
    expect(app().remote).toEqual({ status: "undated" });
    expect([app().collections, app().views, app().data.events]).toEqual([[], [], []]);
    refused = false;
    define(() => {});
    await settle();
    expect(app().remote.status).toBe("live");
    expect(app().data.events.map((e) => e.title)).toEqual(["A", "B"]);
  });

  it("a device that opens without a calendar says so too, and shows it when its date is back", async () => {
    await app().disconnectServer();
    refused = true;
    await app().connectServer("https://boni.example.com", "elena", "x");
    await settle();
    expect(app().remote).toEqual({ status: "undated" });
    refused = false;
    // The stream, refused for the same, tries again by itself.
    await vi.advanceTimersByTimeAsync(3000);
    expect(app().remote.status).toBe("live");
    expect(app().data.events.map((e) => e.title)).toEqual(["A", "B"]);
  });

  it("with none it has the account's external calendars, and its first one shows as soon as it is added (task 338)", async () => {
    await app().disconnectServer();
    refused = opens = true;
    externals = [{ id: "x_1", name: "Festivos", url: "https://example.com/f.ics", color: "#f00" }];
    await app().connectServer("https://boni.example.com", "elena", "x");
    await settle();
    expect(app().remote).toEqual({ status: "undated" });
    expect(app().settings.externals.map((c) => c.name)).toEqual(["Festivos"]);
    expect(app().external.status.x_1?.state).toBe("ok");
    refused = false;
    await app().addCalendar("t_docencia");
    await settle();
    expect(app().remote.status).toBe("live");
    expect(app().views.map((v) => v.id)).toContain("docencia");
  });

  it("with none, what another device adds comes at once, and one added here never takes it off the account (task 338)", async () => {
    const ext = (id: string) => ({
      id,
      name: id,
      url: `https://example.com/${id}.ics`,
      color: "#f00",
    });
    const names = () => app().settings.externals.map((c) => c.name);
    await app().disconnectServer();
    refused = opens = true;
    await app().connectServer("https://boni.example.com", "elena", "x");
    await settle();
    expect(app().remote).toEqual({ status: "undated" });
    externals = [ext("suyo")];
    tell("account", { updated: 2 });
    await settle();
    expect(names()).toEqual(["suyo"]);
    app().addExternal({ name: "mio", url: "https://example.com/mio.ics", color: "#0f0" });
    await settle();
    expect(externals).toMatchObject([{ name: "suyo" }, { name: "mio" }]);
    // Said while its stream was down: asked for as it opens again.
    drop();
    externals = [...externals, ext("tercero")];
    await vi.advanceTimersByTimeAsync(3000);
    expect(app().remote).toEqual({ status: "undated" });
    expect(names()).toEqual(["suyo", "mio", "tercero"]);
    // With no connection it is said, and one added then goes when there is.
    cut = true;
    drop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(app().remote.status).toBe("offline");
    app().addExternal({ name: "sin red", url: "https://example.com/red.ics", color: "#00f" });
    await settle();
    expect(externals).toHaveLength(3);
    cut = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(app().remote).toEqual({ status: "undated" });
    expect(externals).toMatchObject([{}, {}, {}, { name: "sin red" }]);
    // Its first calendar, made elsewhere.
    refused = false;
    define(() => {});
    await settle();
    expect(app().remote.status).toBe("live");
    expect(app().views.map((v) => v.id)).toContain("docencia");
  });

  it("opened as the server did not answer, it reads the account as the stream opens, before anything is sent (task 338)", async () => {
    await app().disconnectServer();
    refused = opens = true;
    externals = [{ id: "x_1", name: "suyo", url: "https://example.com/f.ics", color: "#f00" }];
    failing = 1;
    await app().connectServer("https://boni.example.com", "elena", "x");
    await settle();
    expect(app().remote).toEqual({ status: "undated" });
    app().addExternal({ name: "mio", url: "https://example.com/mio.ics", color: "#0f0" });
    await settle();
    expect(externals).toMatchObject([{ name: "suyo" }, { name: "mio" }]);
  });

  it("what was changed before is kept to be sent, not dropped as refused", async () => {
    refused = true;
    app().updateEvent("e_a", { title: "A nueva" });
    await settle();
    expect(sent).toEqual([]);
    expect(app().unsent).toBe(1);
    refused = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(sent.flat()).toMatchObject([{ op: "upsert", row: { values: { title: "A nueva" } } }]);
    expect(app().unsent).toBe(0);
  });
});

describe("a change of a definition with a server", () => {
  it("is only in the properties screen until a snapshot has it, and holds back no event's write", async () => {
    const before = [app().collections, app().views, app().data.calendars];
    // Asked and not heard of yet: neither the stream nor the answer.
    const told = push;
    push = () => {};
    hold = new Promise(() => {});
    void app().setSchema("docencia", [AULA as never]);
    await settle();
    expect(pending()).toEqual([{ set: [AULA] }]);
    expect([app().collections, app().views, app().data.calendars]).toEqual(before);
    app().updateEvent("e_a", { title: "A nueva" });
    await settle();
    expect(sent.flat()).toMatchObject([{ op: "upsert", row: { values: { title: "A nueva" } } }]);
    // The snapshot has it: the whole app does.
    told({ version: snap.version, full: true, upserts: [], removes: [] });
    await settle();
    expect(schema().map((p) => p.name)).toEqual(["Aula"]);
  });

  it("with no answer it fails in seconds: said, and the screen is the server's again", async () => {
    push = () => {};
    hold = new Promise(() => {});
    const saved = app().updateCalendar("docencia", { color: "#22aa55" });
    let done = false;
    void saved.then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(14_000);
    expect([done, pending()]).toEqual([false, [{ color: "#22aa55" }]]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(2_000);
    expect([done, pending()]).toEqual([true, []]);
    expect(app().toast?.text).toBe("vault.saveFailed");
  });

  it("is saved the moment its answer comes when the snapshot came first", async () => {
    let answer = () => {};
    hold = new Promise((r) => {
      answer = r;
    });
    void app().setCalendarColor("docencia", "#22aa55");
    await settle();
    expect(app().views[0]?.color).toBe("#22aa55");
    expect(pending()).toHaveLength(1);
    answer();
    await settle();
    expect(pending()).toEqual([]);
  });

  it("Ctrl+Z after a change of the columns writes nothing; after a name or a colour it still takes back the last edit", async () => {
    app().updateEvent("e_a", { title: "A nueva" });
    await settle();
    await app().updateCalendar("docencia", { name: "Clases" });
    await app().setCalendarColor("docencia", "#22aa55");
    await settle();
    expect(app().past).toHaveLength(1);
    // The rows come back in another form: the column of a property that shows a field of theirs.
    define((c, s) => {
      c.columns.push({ id: "p-tipo", name: "tipo", type: "text" });
      for (const r of s.rows) r.values["p-tipo"] = "clase";
    });
    await settle();
    sent = [];
    app().undo();
    await settle();
    expect(sent).toEqual([]);
    expect(app().rows.every((r) => r.values["p-tipo"] === "clase")).toBe(true);
  });
});
