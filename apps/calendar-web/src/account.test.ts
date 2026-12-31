/**
 * External calendars and the server account (task 209): the calendars a device had before it ever met an account
 * join the first one that logs in; another account's (their private addresses, their copies) never reach the next
 * account in the same browser, whether the first one logged out or not, whether its first sync failed half-way, and
 * whatever another tab of the browser still holds; logging out takes them off the device. Also what a record made
 * from an external event copies of it.
 */

import type { RowChange } from "@boni/calendar";
import { MAX_TEXT } from "@boni/entities";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ExternalCal } from "./external.ts";
import type { HostStorage } from "./host.ts";

// IndexedDB in memory: one map per database and store (the feeds' copies, the server's snapshot, the queue).
const idb = vi.hoisted(() => ({ stores: new Map<string, Map<string, unknown>>() }));
vi.mock("./idb.ts", () => ({
  kvStore: (db: string, store: string) => {
    const name = `${db}/${store}`;
    const data = idb.stores.get(name) ?? new Map<string, unknown>();
    idb.stores.set(name, data);
    return {
      get: async (key: string) => data.get(key) ?? null,
      put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
      delete: async (key: string) => void data.delete(key),
      keys: async () => [...data.keys()],
      clear: async () => data.clear(),
    };
  },
}));
const feeds = () => idb.stores.get("boni-calendar-external/feeds") ?? new Map();

const URL_ = "https://boni.example.test";
const SETTINGS = "boni-calendar:settings";
const SYNCED = "boni-calendar:account-synced";
const ext = (id: string, name: string): ExternalCal => ({
  id,
  name,
  url: `https://calendar.example.com/ical/${id}/private-5f2c9a/basic.ics`,
  color: "#3b82f6",
});
const ANA = ext("ext-k3v9q2m1", "Trabajo de ejemplo");
const BEA = ext("ext-p7x2w8d4", "Club de ejemplo");
const OWN = ext("ext-a1b2c3d4", "Festivos de ejemplo");

const PASSWORD = "una contraseña larga de ejemplo";

/**
 * A server with two accounts, each with its own external calendars; records what devices send to it. With `offline`
 * set, every request fails as with no connection; with `drop` set, the requests it names do (each recorded in
 * `failed`); those `hold` names wait for `release`. The sessions of `over`'s account are closed; it can sign in again. `accountChanged` says it on every stream open now. No other
 * session ends here: a device that logged out without a connection leaves its own valid.
 */
function fakeServer(accounts: Record<string, ExternalCal[]>, calendars = {}) {
  /** The changes of events taken, by whose session they came. */
  const applied: { user: string; titles: unknown[] }[] = [];
  const put: { user: string; externals: ExternalCal[] }[] = [];
  const failed: string[] = [];
  /** What an account has of preferences, by whose. */
  const prefs: Record<string, object> = {};
  const net: { offline: boolean; drop?: string; hold: string[]; over?: string } = {
    offline: false,
    hold: [],
  };
  const held: (() => void)[] = [];
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const tokens = new Map<string, string>();
  const fetch = vi.fn(async (input: string, init: RequestInit = {}) => {
    const u = new URL(input);
    const request = `${init.method ?? "GET"} ${u.pathname}`;
    if (net.offline || net.drop === request) {
      failed.push(request);
      throw new TypeError("Failed to fetch");
    }
    if (net.hold.includes(request)) await new Promise<void>((go) => held.push(go));
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const auth = new Headers(init.headers).get("authorization")?.slice(7) ?? "";
    const user = tokens.get(auth) ?? "";
    if (user && user === net.over) return new Response("{}", { status: 401 });
    switch (`${init.method ?? "GET"} ${u.pathname}`) {
      case "POST /api/login": {
        const { user: name } = JSON.parse(String(init.body)) as { user: string };
        const token = `token-${name}-${tokens.size}`;
        tokens.set(token, name);
        return json({ token });
      }
      case "GET /api/snapshot":
        return json({
          version: 1,
          accounts: [],
          collections: [],
          views: [],
          rows: [],
          ignored: [],
          problems: [],
          ...calendars,
        });
      case "POST /api/apply": {
        const { changes } = JSON.parse(String(init.body)) as { changes: RowChange[] };
        const titles = changes.map((c) => (c.op === "remove" ? null : c.row.values.title));
        applied.push({ user, titles });
        return json({ version: 1 + applied.length, aliases: {} });
      }
      case "GET /api/account":
        return json({ prefs: prefs[user] ?? {}, externals: accounts[user] ?? [], updated: 1 });
      case "PUT /api/account/externals": {
        const { externals } = JSON.parse(String(init.body)) as { externals: ExternalCal[] };
        put.push({ user, externals });
        accounts[user] = externals;
        return json({ updated: 2 });
      }
      case "PUT /api/account/prefs":
        prefs[user] = (JSON.parse(String(init.body)) as { prefs: object }).prefs;
        return json({ updated: 2 });
      case "GET /api/external":
        return json({ text: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", at: 1 });
      case "POST /api/logout":
        return json({});
      case "GET /api/stream":
        // Live until the app stops following.
        return new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              streams.add(c);
              init.signal?.addEventListener("abort", () => {
                streams.delete(c);
                c.error(new Error("aborted"));
              });
            },
          }),
        );
      default:
        return new Response("{}", { status: 404 });
    }
  });
  return {
    fetch,
    put,
    prefs,
    applied,
    failed,
    net,
    held,
    streams,
    release: () => {
      net.hold = [];
      for (const go of held.splice(0)) go();
    },
    accountChanged: () => {
      for (const c of streams) c.enqueue(new TextEncoder().encode("event: account\ndata: {}\n\n"));
    },
  };
}

function memoryStorage(seed: Record<string, string>): HostStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

/** The app as it starts on a device with `seed` in its storage and `feedIds` copies in IndexedDB. */
async function start(
  seed: Record<string, string>,
  feedIds: string[],
  server: ReturnType<typeof fakeServer>,
  feed = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
) {
  vi.resetModules();
  idb.stores.clear();
  vi.stubGlobal("fetch", server.fetch);
  const host = await import("./host.ts");
  const storage = memoryStorage(seed);
  host.setHost({ notes: null, storage, keys: "window" });
  const { saveFeed } = await import("./external.ts");
  for (const id of feedIds) await saveFeed(id, feed, 1);
  const { useApp } = await import("./store.ts");
  return { app: useApp, storage };
}

/** Another tab of the same browser: the app started again over the same storage and IndexedDB. */
async function openTab(storage: HostStorage) {
  vi.resetModules();
  const host = await import("./host.ts");
  host.setHost({ notes: null, storage, keys: "window" });
  return (await import("./store.ts")).useApp;
}

/** A calendar of the account, with nothing in it. */
const DOCENCIA = {
  accounts: [{ id: "boni", name: "Boni" }],
  collections: [
    {
      id: "docencia",
      name: "Docencia",
      columns: [
        { id: "title", name: "Nombre", type: "text" },
        { id: "date", name: "Fecha", type: "date" },
      ],
    },
  ],
  views: [
    {
      id: "docencia",
      collectionId: "docencia",
      accountId: "boni",
      color: "#3b82f6",
      visible: true,
      mapping: { title: "title", when: { kind: "split", date: "date" } },
    },
  ],
};

const ids = (list: readonly ExternalCal[]) => list.map((c) => c.id);
const stored = (storage: HostStorage) =>
  ids((JSON.parse(storage.get(SETTINGS) ?? "{}") as { externals?: ExternalCal[] }).externals ?? []);

// The app's first import compiles it, seconds on a loaded machine: once here, under the hook's limit, not a test's.
beforeAll(async () => {
  await import("./store.ts");
});
afterEach(() => vi.unstubAllGlobals());

describe("external calendars and the account", () => {
  it("the calendars a device had before any account join the first account that logs in", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.put).toEqual([{ user: "ana", externals: [ANA, OWN] }]));
    expect(storage.get(SYNCED)).toBe(`${URL_}|ana`);
    expect(ids(app.getState().settings.externals)).toEqual([ANA.id, OWN.id]);
  });

  it("logging out takes the account's calendars, their copies and their downloads off the device", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
    expect(stored(storage)).toEqual([ANA.id]);

    await app.getState().disconnectServer();
    expect(app.getState().settings.externals).toEqual([]);
    expect(stored(storage)).toEqual([]);
    expect(app.getState().external.byCal).toEqual({});
    await vi.waitFor(() => expect(feeds().size).toBe(0));
    // Nothing of it is downloaded any more.
    server.fetch.mockClear();
    await app.getState().loadExternal(undefined, { fresh: true });
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it("A-61 · logging out, or another account logging in, signs out the small window of the notes too (task 280)", async () => {
    const server = fakeServer({ ana: [], bea: [] });
    const { app, storage } = await start({}, [], server);
    const signedOut = vi.fn(async () => ({ ok: true as const, value: null }));
    const { setHost } = await import("./host.ts");
    setHost({ notes: { signedOut }, storage, keys: "window" });
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    // The same account again, in the same place.
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    expect(signedOut).not.toHaveBeenCalled();
    await app.getState().connectServer(URL_, "bea", PASSWORD);
    expect(signedOut.mock.calls).toEqual([[URL_]]);
    await app.getState().disconnectServer();
    expect(signedOut.mock.calls).toEqual([[URL_], [URL_]]);
  });

  it("A-61 · logging out, another account logging in or the session closed from elsewhere takes the reminders away (task 319)", async () => {
    const server = fakeServer({ ana: [], bea: [] });
    const { app, storage } = await start({}, [], server);
    const clear = vi.fn();
    const { setHost } = await import("./host.ts");
    setHost({ notes: null, notify: { schedule: () => {}, clear }, storage, keys: "window" });
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    expect(clear).not.toHaveBeenCalled();
    await app.getState().connectServer(URL_, "bea", PASSWORD);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(app.getState().accountLeft).toBe(false);
    // Another tab logged out: this one finds its session gone.
    await vi.waitFor(() => expect(app.getState().remote.status).toBe("live"));
    storage.set("boni-calendar:server-token", "");
    server.accountChanged();
    await vi.waitFor(() => expect(app.getState().remote.status).toBe("login"));
    expect(clear).toHaveBeenCalledTimes(2);
    expect(app.getState().accountLeft).toBe(true);
    await app.getState().connectServer(URL_, "bea", PASSWORD);
    expect(clear).toHaveBeenCalledTimes(2);
    await app.getState().disconnectServer();
    expect(clear).toHaveBeenCalledTimes(3);
  });

  it("D-97 · in again and its events cannot be read then: they are asked for until they come, and remind again (task 319)", async () => {
    const server = fakeServer({ ana: [], bea: [] });
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    server.net.drop = "GET /api/snapshot";
    const going = app.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(server.failed).toContain("GET /api/snapshot"));
    expect(app.getState().accountLeft).toBe(true);
    await going;
    server.net.drop = undefined;
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(app.getState().accountLeft).toBe(false));
  });

  for (const [from, to, mine, theirs] of [
    ["ana", "bea", ANA, BEA],
    ["bea", "ana", BEA, ANA],
  ] as const) {
    it(`${to} logging in where ${from} was, without logging out, never gets ${from}'s calendars`, async () => {
      const server = fakeServer({ ana: [ANA], bea: [BEA] });
      // The device as the first account left it: its calendars, its copies, its session (not logged out).
      const { app, storage } = await start(
        {
          [SETTINGS]: JSON.stringify({ externals: [mine], server: { url: URL_, user: from } }),
          [SYNCED]: `${URL_}|${from}`,
        },
        [mine.id],
        server,
      );
      await app.getState().connectServer(URL_, to, PASSWORD);
      await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|${to}`));
      expect(server.put).toEqual([]); // nothing of the first account is sent to the second
      expect(ids(app.getState().settings.externals)).toEqual([theirs.id]);
      expect(stored(storage)).toEqual([theirs.id]);
      expect(feeds().has(mine.id)).toBe(false);
      expect(JSON.stringify([...storage.data.values()])).not.toContain(mine.url);
    });
  }

  it("an account whose first sync failed half-way never passes its calendars to the next one", async () => {
    const server = fakeServer({ ana: [ANA], bea: [BEA] });
    const { app, storage } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    // The connection drops while the device's calendars are being sent to ana.
    server.net.drop = "PUT /api/account/externals";
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.failed).toContain("PUT /api/account/externals"));
    expect(ids(app.getState().settings.externals)).toEqual([ANA.id, OWN.id]);

    await app.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|bea`));
    expect(server.put).toEqual([]);
    // What ana never got leaves the device, and that is said.
    expect(app.getState().toast?.text).toBe("account.unsent");
    expect(ids(app.getState().settings.externals)).toEqual([BEA.id]);
    expect(JSON.stringify([...storage.data.values()])).not.toContain(ANA.url);
  });

  it("the device's own calendars that a first sync could not send reach that account when another one logs in", async () => {
    const server = fakeServer({ ana: [ANA], bea: [BEA] });
    const { app, storage } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    server.net.drop = "PUT /api/account/externals";
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.failed).toContain("PUT /api/account/externals"));
    server.net.drop = undefined;

    await app.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|bea`));
    expect(server.put).toEqual([{ user: "ana", externals: [ANA, OWN] }]);
    expect(ids(app.getState().settings.externals)).toEqual([BEA.id]);
    expect(app.getState().toast?.text).not.toBe("account.unsent");
  });

  it("a first sync that failed is sent when the app starts again", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    server.net.drop = "PUT /api/account/externals";
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.failed).toContain("PUT /api/account/externals"));
    server.net.drop = undefined;

    const again = await openTab(storage);
    await again.getState().loadServer();
    await vi.waitFor(() => expect(server.put).toEqual([{ user: "ana", externals: [ANA, OWN] }]));
  });

  it("a second tab never writes back, nor passes on, the calendars of an account another tab logged out", async () => {
    const server = fakeServer({ ana: [ANA], bea: [BEA] });
    const { app, storage } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(stored(storage)).toEqual([ANA.id]));
    const second = await openTab(storage);
    expect(ids(second.getState().settings.externals)).toEqual([ANA.id]);

    await app.getState().disconnectServer();
    // The second tab, still holding ana's calendars, saves a setting of its own.
    second.getState().setSettings({ theme: "light" });
    expect(stored(storage)).toEqual([]);
    expect(JSON.stringify([...storage.data.values()])).not.toContain(ANA.url);
    expect(second.getState().settings.externals).toEqual([]);

    // And bea logging in there gets only hers.
    await second.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|bea`));
    expect(server.put).toEqual([]);
    expect(ids(second.getState().settings.externals)).toEqual([BEA.id]);
  });

  type App = Awaited<ReturnType<typeof openTab>>;
  it.each([
    [
      "added",
      (app: App) =>
        void app.getState().addExternal({ name: "Otro", url: OWN.url, color: OWN.color }),
    ],
    ["changed", (app: App) => app.getState().updateExternal(ANA.id, { name: "Otro nombre" })],
    ["taken away", (app: App) => app.getState().removeExternal(BEA.id)],
  ])(
    "a calendar %s in a second tab after another tab logged out does not bring the old account's back",
    async (_, change) => {
      const server = fakeServer({ ana: [ANA, BEA], bea: [] });
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(stored(storage)).toEqual([ANA.id, BEA.id]));
      const second = await openTab(storage);

      await app.getState().disconnectServer();
      change(second);
      expect(JSON.stringify([...storage.data.values()])).not.toContain(ANA.url);
      // Bea logs in where the calendar is opened again: it takes what the storage holds.
      const later = await openTab(storage);
      await later.getState().connectServer(URL_, "bea", PASSWORD);
      await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|bea`));
      expect(JSON.stringify([...storage.data.values()])).not.toContain(ANA.url);
      expect(JSON.stringify(server.put)).not.toContain(ANA.url);
    },
  );

  it("a tab whose session is still the old account's never sends it the next account's calendars", async () => {
    const server = fakeServer({ ana: [ANA], bea: [BEA] });
    const { app: second, storage } = await start({}, [], server);
    await second.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(stored(storage)).toEqual([ANA.id]));
    // Another tab logs in as bea, without logging ana out: this one still follows ana's.
    const first = await openTab(storage);
    await first.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(stored(storage)).toEqual([BEA.id]));

    const id = second.getState().addExternal({ name: OWN.name, url: OWN.url, color: OWN.color });
    expect(stored(storage)).toEqual([BEA.id, id]);
    await second.getState().disconnectServer();
    expect(server.put.filter((p) => p.user === "ana")).toEqual([]);
  });

  it("logging out without a connection says that the account's unsent changes were not saved", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|ana`));
    server.net.offline = true;
    app.getState().addExternal({ name: "Otro de ejemplo", url: BEA.url, color: BEA.color });
    await vi.waitFor(() => expect(server.failed).toContain("PUT /api/account/externals"));

    await app.getState().disconnectServer();
    expect(stored(storage)).toEqual([]);
    expect(app.getState().toast?.text).toBe("account.unsent");
  });

  it.each([
    ["nobody", null, []],
    ["another account", "bea", [BEA.id]],
  ] as const)(
    "a tab still following an account logged out without a connection stops at its next word, with %s logged in",
    async (_, next, left) => {
      const server = fakeServer({ ana: [ANA], bea: [BEA] });
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(stored(storage)).toEqual([ANA.id]));
      const second = await openTab(storage);
      await second.getState().loadServer();
      await vi.waitFor(() => expect(second.getState().remote.status).toBe("live"));

      server.net.offline = true;
      await app.getState().disconnectServer();
      server.net.offline = false;
      if (next) await app.getState().connectServer(URL_, next, PASSWORD);
      await vi.waitFor(() => expect(stored(storage)).toEqual(left));

      // The server still takes ana's session: her account changes on another device, and the second tab hears it.
      server.accountChanged();
      await vi.waitFor(() => expect(second.getState().remote.status).toBe("login"));
      expect(server.streams.size).toBe(next ? 1 : 0); // it follows no more
      await new Promise((go) => setTimeout(go));
      expect(stored(storage)).toEqual(left);
      expect(storage.get(SYNCED)).toBe(next ? `${URL_}|${next}` : "");
      expect(server.put).toEqual([]);
      expect(ids(second.getState().settings.externals)).toEqual(left);
      expect(JSON.stringify([...storage.data.values()])).not.toContain(ANA.url);
      // Nor do its own look for fresh calendars put a copy back.
      await second.getState().loadExternal(undefined, { fresh: true });
      expect(feeds().has(ANA.id)).toBe(false);
    },
  );

  it("an account's answer that arrives after logging out puts nothing back", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start({}, [], server);
    server.net.hold = ["GET /api/account"];
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.held).toHaveLength(1));
    await app.getState().disconnectServer();
    server.release();
    await new Promise((go) => setTimeout(go));
    expect(stored(storage)).toEqual([]);
    expect(storage.get(SYNCED) ?? "").toBe("");
    expect(app.getState().settings.externals).toEqual([]);
    expect(app.getState().remote.status).toBe("off");
  });

  it.each(["failed", "has not answered"])(
    "logging out when the account's first answer %s keeps the device's own calendars and their copies",
    async (how) => {
      const server = fakeServer({ ana: [ANA] });
      const { app, storage } = await start(
        { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
        [OWN.id],
        server,
      );
      if (how === "failed") server.net.drop = "GET /api/account";
      else server.net.hold = ["GET /api/account"];
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(server.failed.length + server.held.length).toBe(1));

      await app.getState().disconnectServer();
      server.release();
      await new Promise((go) => setTimeout(go));
      expect(stored(storage)).toEqual([OWN.id]);
      expect(ids(app.getState().settings.externals)).toEqual([OWN.id]);
      expect(feeds().has(OWN.id)).toBe(true);
      expect(server.put).toEqual([]);
      expect(app.getState().toast?.text).not.toBe("account.unsent");
      // Another account that logs in later gets them, as the device's own they are.
      server.net.drop = undefined;
      await app.getState().connectServer(URL_, "bea", PASSWORD);
      await vi.waitFor(() => expect(server.put).toEqual([{ user: "bea", externals: [OWN] }]));
    },
  );

  it("logging out when the first sync could not send the device's own calendars keeps those, and only those", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    server.net.drop = "PUT /api/account/externals";
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
    expect(stored(storage)).toEqual([ANA.id, OWN.id]);

    await app.getState().disconnectServer();
    expect(stored(storage)).toEqual([OWN.id]);
    expect(ids(app.getState().settings.externals)).toEqual([OWN.id]);
    expect(storage.get(SYNCED)).toBe("");
    await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(false));
    expect(feeds().has(OWN.id)).toBe(true);
    // Once an account has them they are its own: they leave with it.
    server.net.drop = undefined;
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.put).toEqual([{ user: "ana", externals: [ANA, OWN] }]));
    await vi.waitFor(() =>
      expect(storage.get("boni-calendar:account-pending")).not.toContain("true"),
    );
    await app.getState().disconnectServer();
    expect(stored(storage)).toEqual([]);
  });

  it("logging out from a server that never answers ends anyway, and says what was not saved", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|ana`));
    server.net.hold = ["PUT /api/account/externals", "POST /api/logout"];
    app.getState().addExternal({ name: "Otro de ejemplo", url: BEA.url, color: BEA.color });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const out = app.getState().disconnectServer();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(app.getState().remote.status).toBe("off");
      expect(app.getState().source).toBe("none");
      expect(stored(storage)).toEqual([]);
      expect(app.getState().toast?.text).toBe("account.unsent");
      await vi.advanceTimersByTimeAsync(10_000);
      await out;
    } finally {
      vi.useRealTimers();
    }
  });

  it("a change still waiting when its account logged out never goes to the next one, nor do its undo steps", async () => {
    const server = fakeServer({ ana: [], bea: [] }, DOCENCIA);
    const { app } = await start({}, [], server);
    const when = { kind: "allday", startDay: 20_440, endDay: 20_440 } as const;
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    server.net.hold = ["POST /api/apply"];
    app.getState().addEvent({ calendarId: "docencia", title: "Primera", when });
    await vi.waitFor(() => expect(server.held).toHaveLength(1));
    app.getState().addEvent({ calendarId: "docencia", title: "Segunda", when });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const out = app.getState().disconnectServer();
      await vi.advanceTimersByTimeAsync(10_000);
      await out;
    } finally {
      vi.useRealTimers();
    }
    await app.getState().connectServer(URL_, "bea", PASSWORD);
    expect(app.getState().source).toBe("server");
    // Ana's first save is answered only now.
    server.release();
    await vi.waitFor(() => expect(server.applied).toHaveLength(1));
    await new Promise((go) => setTimeout(go, 20));
    expect(server.applied).toEqual([{ user: "ana", titles: ["Primera"] }]);

    // And from the login form of an account whose session ended, with no logout between.
    app.getState().addEvent({ calendarId: "docencia", title: "De Bea", when });
    expect(app.getState().past).toHaveLength(1);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    expect(app.getState().past).toEqual([]);
  });

  describe("the session closed from elsewhere (A-61, task 328)", () => {
    const when = { kind: "allday", startDay: 20_440, endDay: 20_440 } as const;
    const snapshots = () => [...(idb.stores.get("boni-calendar-server/snapshots")?.keys() ?? [])];
    const seen = (app: Awaited<ReturnType<typeof start>>["app"]) => {
      const { data, collections, rows, settings, remote } = app.getState();
      return {
        status: remote.status,
        events: data.events.length,
        calendars: data.calendars.map((c) => c.name),
        held: collections.length + rows.length,
        externals: ids(settings.externals),
      };
    };
    const NOTHING = { status: "login", events: 0, calendars: [], held: 0, externals: [] };

    it("nothing of the account stays on the screen nor on the device, but what it had not sent, which goes when it is back", async () => {
      const server = fakeServer({ ana: [ANA] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      app.getState().toggleCalendar("docencia");
      expect(snapshots()).toEqual([`${URL_}|ana`]);
      server.net.over = "ana";
      app.getState().addEvent({ calendarId: "docencia", title: "Escrita entonces", when });
      await vi.waitFor(() => expect(seen(app)).toEqual(NOTHING));
      expect(app.getState().past).toEqual([]);
      await vi.waitFor(() => expect([snapshots(), feeds().size]).toEqual([[], 0]));
      expect(stored(storage)).toEqual([]);
      // Something of the screen is kept: not over the calendars it had hidden.
      app.getState().toggleSidebar();

      const again = await openTab(storage);
      await again.getState().loadServer();
      expect(seen(again)).toEqual(NOTHING);
      expect(again.getState().source).toBe("server");

      server.net.over = undefined;
      await again.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(server.applied).toEqual([{ user: "ana", titles: ["Escrita entonces"] }]),
      );
      await vi.waitFor(() => expect(seen(again).externals).toEqual([ANA.id]));
      expect(again.getState().views.map((v) => v.visible)).toEqual([false]);
    });

    it("a change to its external calendars that was not sent waits for it, unseen", async () => {
      const server = fakeServer({ ana: [ANA] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      server.net.over = "ana";
      app.getState().addExternal({ name: BEA.name, url: BEA.url, color: BEA.color });
      await vi.waitFor(() => expect(seen(app)).toMatchObject({ status: "login", calendars: [] }));
      const { externalsShown } = await import("./store.ts");
      expect(externalsShown(app.getState())).toEqual([]);
      // Nor when the app starts again with no connection, and cannot ask whether its session is over.
      server.net.offline = true;
      const again = await openTab(storage);
      await again.getState().loadServer();
      expect(again.getState().remote.status).toBe("offline");
      expect(seen(again).calendars).toEqual([]);
      expect((await import("./store.ts")).externalsShown(again.getState())).toEqual([]);
      server.net.offline = false;
      server.net.over = undefined;
      await again.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(server.put.at(-1)?.externals.map((c) => c.name)).toEqual([ANA.name, BEA.name]),
      );
      expect(seen(again).calendars).toEqual(["Docencia", ANA.name, BEA.name]);
    });

    it("D-147 · a phone that cannot open its session loses nothing that was not sent, and the session is there again when it can", async () => {
      const server = fakeServer({ ana: [ANA] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      server.net.offline = true;
      app.getState().addExternal({ name: BEA.name, url: BEA.url, color: BEA.color });
      await vi.waitFor(() =>
        expect(storage.get("boni-calendar:account-pending")).toContain('"externals":true'),
      );
      const token = storage.get("boni-calendar:server-token") ?? "";
      storage.set("boni-calendar:server-token", "");
      const shut = await openTab(storage);
      await shut.getState().loadServer();
      expect(seen(shut)).toMatchObject({ status: "login", events: 0, calendars: [], held: 0 });
      expect((await import("./store.ts")).externalsShown(shut.getState())).toEqual([]);
      server.net.offline = false;
      storage.set("boni-calendar:server-token", token);
      const again = await openTab(storage);
      await again.getState().loadServer();
      await vi.waitFor(() =>
        expect(server.put.at(-1)?.externals.map((c) => c.name)).toEqual([ANA.name, BEA.name]),
      );
      expect(seen(again).calendars).toEqual(["Docencia", ANA.name, BEA.name]);
    });

    it("D-147 · a phone whose key is gone asks to sign in, and the event that was waiting goes then", async () => {
      const server = fakeServer({ ana: [] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      server.net.offline = true;
      app.getState().addEvent({ calendarId: "docencia", title: "Sin enviar", when });
      await vi.waitFor(() => expect(app.getState().unsent).toBe(1));
      storage.set("boni-calendar:server-token", "");
      server.net.offline = false;
      const again = await openTab(storage);
      await again.getState().loadServer();
      expect(seen(again)).toEqual(NOTHING);
      expect(server.applied).toEqual([]);
      await again.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(server.applied).toEqual([{ user: "ana", titles: ["Sin enviar"] }]),
      );
    });

    it("an external calendar added while it is out joins the account's, and never takes their place", async () => {
      const server = fakeServer({ ana: [ANA], bea: [BEA] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      // A preference changed as it ends waits for its own account.
      server.net.over = "ana";
      app.getState().setSettings({ weekNumbers: true });
      app.getState().addEvent({ calendarId: "docencia", title: "Escrita entonces", when });
      await vi.waitFor(() => expect(seen(app)).toEqual(NOTHING));
      app.getState().addExternal({ name: OWN.name, url: OWN.url, color: OWN.color });
      // It is the device's own: seen, as before any account.
      expect(seen(app).calendars).toEqual([OWN.name]);
      // The app opened again finds the session closed again, and keeps it.
      const again = await openTab(storage);
      await again.getState().loadServer();
      expect(seen(again)).toMatchObject({ status: "login", calendars: [OWN.name] });
      server.net.over = undefined;
      await again.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(server.put.at(-1)?.externals.map((c) => c.name)).toEqual([ANA.name, OWN.name]),
      );
      expect(server.put.every((p) => p.externals[0]?.id === ANA.id)).toBe(true);
      expect(seen(again).calendars).toEqual(["Docencia", ANA.name, OWN.name]);
      await vi.waitFor(() => expect(server.prefs.ana).toMatchObject({ weekNumbers: true }));
    });

    it("a preference changed as it ended is never another account's, also when that one's first sync fails", async () => {
      const server = fakeServer({ ana: [], bea: [] }, DOCENCIA);
      const bea = { weekNumbers: false, snap: 15 };
      server.prefs.bea = bea;
      const { app } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      server.net.over = "ana";
      app.getState().setSettings({ weekNumbers: true });
      app.getState().addEvent({ calendarId: "docencia", title: "Escrita entonces", when });
      await vi.waitFor(() => expect(seen(app)).toEqual(NOTHING));
      server.net.drop = "GET /api/account";
      await app.getState().connectServer(URL_, "bea", PASSWORD);
      app.getState().setSettings({ h24: false });
      // Past the pause a preference is sent after.
      await new Promise((r) => setTimeout(r, 600));
      expect(server.prefs.bea).toBe(bea);
      server.net.drop = undefined;
      server.accountChanged();
      await vi.waitFor(() => expect(server.prefs.bea).toMatchObject({ ...bea, h24: false }));
    });

    it("an external calendar it had hidden is hidden when it is back, whatever is touched before it comes", async () => {
      const server = fakeServer({ ana: [ANA] }, DOCENCIA);
      const { app } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      const shown = () =>
        app
          .getState()
          .data.calendars.filter((c) => c.visible)
          .map((c) => c.name);
      const cal = app.getState().data.calendars.find((c) => c.name === ANA.name);
      app.getState().toggleCalendar(cal?.id ?? "");
      server.net.over = "ana";
      server.accountChanged();
      await vi.waitFor(() => expect(seen(app)).toEqual(NOTHING));
      server.net.over = undefined;
      server.net.hold.push("GET /api/account");
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      app.getState().toggleSidebar();
      server.release();
      await vi.waitFor(() => expect(seen(app).externals).toEqual([ANA.id]));
      expect(shown()).toEqual(["Docencia"]);
    });

    it("what is hidden of an external calendar stays so while the account's cannot be read", async () => {
      const server = fakeServer({ ana: [ANA] });
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      expect(app.getState().collections).toEqual([]);
      const [cal] = app.getState().data.calendars;
      app.getState().toggleCalendar(cal?.id ?? "");
      expect(JSON.parse(storage.get("boni-calendar:ui") ?? "{}").hiddenCalendars).toEqual([
        cal?.id,
      ]);
    });

    it("signed out by hand, the device's own calendars stay on it, unseen until somebody is in (A-64)", async () => {
      const server = fakeServer({ ana: [] }, DOCENCIA);
      server.net.drop = "GET /api/account";
      const { app, storage } = await start(
        { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
        [OWN.id],
        server,
      );
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await app.getState().disconnectServer();
      expect(app.getState().data.calendars).toEqual([]);
      expect(stored(storage)).toEqual([OWN.id]);
      server.net.drop = undefined;
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(app.getState().data.calendars.map((c) => c.name)).toContain(OWN.name),
      );
    });

    it("a new event being named when it ends is saved with its name, not discarded", async () => {
      const server = fakeServer({ ana: [] }, DOCENCIA);
      const { app } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      const id = app.getState().addEvent({ calendarId: "docencia", title: "", when });
      app.getState().set({ popoverId: id, selectedId: id, newEventId: id });
      // The detail's field, in this test without a page: leaving it saves what was typed.
      const blur = vi.fn(() => {
        app.getState().updateEvent(id, { title: "Tutoría de ejemplo" });
      });
      vi.stubGlobal("document", { activeElement: { blur } });
      server.net.over = "ana";
      server.accountChanged();
      await vi.waitFor(() => expect(seen(app)).toEqual(NOTHING));
      server.net.over = undefined;
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() =>
        expect(server.applied.at(-1)).toEqual({ user: "ana", titles: ["Tutoría de ejemplo"] }),
      );
    });

    it("closed by another tab, this one shows nothing of it and leaves the device to that tab", async () => {
      const server = fakeServer({ ana: [ANA] }, DOCENCIA);
      const { app, storage } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await vi.waitFor(() => expect(feeds().has(ANA.id)).toBe(true));
      const other = await openTab(storage);
      await other.getState().loadServer();
      await other.getState().connectServer(URL_, "ana", PASSWORD);
      server.accountChanged();
      await vi.waitFor(() => expect(seen(app)).toMatchObject({ ...NOTHING, externals: [ANA.id] }));
      expect([snapshots(), feeds().size, stored(storage)]).toEqual([[`${URL_}|ana`], 1, [ANA.id]]);
    });

    it("another account that signs in then leaves no copy of the one before", async () => {
      const server = fakeServer({ ana: [], bea: [] }, DOCENCIA);
      const { app } = await start({}, [], server);
      await app.getState().connectServer(URL_, "ana", PASSWORD);
      await app.getState().connectServer(URL_, "bea", PASSWORD);
      await vi.waitFor(() => expect(snapshots()).toEqual([`${URL_}|bea`]));
    });
  });

  it("a reload in the middle of a logout leaves the session whole while it waits, and nothing of the account after", async () => {
    const server = fakeServer({ ana: [ANA] });
    const { app, storage } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(storage.get(SYNCED)).toBe(`${URL_}|ana`));
    app.getState().addExternal({ name: "Otro de ejemplo", url: BEA.url, color: BEA.color });
    await vi.waitFor(() => expect(server.put).toHaveLength(1));
    // The server holds what the logout sends first: the app is opened again before it ends.
    server.net.hold = ["PUT /api/account/externals", "POST /api/logout"];
    app.getState().addExternal({ name: "Uno más", url: `${BEA.url}?2`, color: BEA.color });
    const out = app.getState().disconnectServer();
    const waiting = memoryStorage(Object.fromEntries(storage.data));
    const again = await openTab(waiting);
    await again.getState().loadServer();
    expect(again.getState().source).toBe("server");
    expect(stored(waiting)).toHaveLength(3);
    // Its answer comes, the device forgets the account, and only the session's end on the server is pending.
    server.held.shift()?.();
    await vi.waitFor(() => expect(app.getState().remote.status).toBe("off"));
    const after = await openTab(memoryStorage(Object.fromEntries(storage.data)));
    await after.getState().loadServer();
    expect(after.getState().source).toBe("none");
    expect(after.getState().settings.externals).toEqual([]);
    server.release();
    await out;
  });

  it("a device that logged out with an app that left the account's calendars there forgets them when it starts", async () => {
    const server = fakeServer({});
    const { app, storage } = await start(
      {
        [SETTINGS]: JSON.stringify({ externals: [ANA], server: null }),
        [SYNCED]: `${URL_}|ana`,
        "boni-calendar:server-token": "",
      },
      [ANA.id],
      server,
    );
    await app.getState().loadServer();
    expect(app.getState().settings.externals).toEqual([]);
    expect(stored(storage)).toEqual([]);
    expect(storage.get(SYNCED)).toBe("");
    await vi.waitFor(() => expect(feeds().size).toBe(0));
    expect(app.getState().toast?.text).toBe("account.forgotten");
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it("a calendar taken away while its copy is being read is not shown", async () => {
    const server = fakeServer({});
    const { app } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    const loading = app.getState().loadExternal(OWN.id);
    app.getState().removeExternal(OWN.id);
    await loading;
    expect(app.getState().external).toEqual({ byCal: {}, status: {} });
  });
});

describe("nobody signed in (A-64, task 360)", () => {
  const day = 20_440;
  const FROM_ACCOUNT = {
    ...DOCENCIA,
    rows: [
      {
        id: "e_1",
        collectionId: "docencia",
        values: { title: "De la cuenta", date: "2025-12-18" },
      },
    ],
  };
  type App = Awaited<ReturnType<typeof start>>["app"];
  const painted = (app: App) => {
    const { data } = app.getState();
    return [...data.calendars.map((c) => c.name), ...data.events.map((e) => e.title)];
  };

  it("A-64 · there is nothing to show, invented or of the device's, and nothing is asked for", async () => {
    const server = fakeServer({});
    const { app } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
    );
    await app.getState().loadServer();
    await app.getState().loadExternal(undefined, { fresh: true });
    expect(app.getState().source).toBe("none");
    expect(painted(app)).toEqual([]);
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it("A-64 · signing in, signing out and a session that ends show the account's events or none, at every step", async () => {
    const server = fakeServer({ ana: [] }, FROM_ACCOUNT);
    const { app, storage } = await start({}, [], server);
    const seen = new Set(painted(app));
    const off = app.subscribe(() => {
      for (const name of painted(app)) seen.add(name);
    });
    // A wrong password leaves the way in where it was.
    server.net.drop = "POST /api/login";
    await expect(app.getState().connectServer(URL_, "ana", PASSWORD)).rejects.toThrow();
    expect(app.getState().source).toBe("none");
    // In, with its calendar still on its way: empty, and no longer the way in.
    server.net.drop = undefined;
    server.net.hold = ["GET /api/snapshot"];
    const into = app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(server.held).toHaveLength(1));
    expect(app.getState()).toMatchObject({ source: "server", remote: { status: "connecting" } });
    expect(painted(app)).toEqual([]);
    server.release();
    await into;
    expect(painted(app)).toEqual(["Docencia", "De la cuenta"]);
    app.getState().toggleCalendar("docencia");
    app.getState().set({ settingsOpen: true });
    await app.getState().disconnectServer();
    expect(app.getState()).toMatchObject({ source: "none", settingsOpen: false });
    expect(painted(app)).toEqual([]);
    // The calendar it had hidden is still so when it is back.
    app.getState().toggleSidebar();
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    expect(app.getState().data.calendars[0]?.visible).toBe(false);
    // Closed from elsewhere, also when the app is opened again.
    server.net.over = "ana";
    server.accountChanged();
    await vi.waitFor(() => expect(app.getState().remote.status).toBe("login"));
    const again = await openTab(storage);
    expect(painted(again)).toEqual([]);
    await again.getState().loadServer();
    expect(again.getState()).toMatchObject({ source: "server", remote: { status: "login" } });
    expect(painted(again)).toEqual([]);
    off();
    expect([...seen]).toEqual(["Docencia", "De la cuenta"]);
  });

  it("A-64 · signed out from the drawer's Settings on a phone, Back leaves the app; and a window made narrow meanwhile opens on today", async () => {
    const server = fakeServer({ ana: [] }, FROM_ACCOUNT);
    const { app } = await start({}, [], server);
    const { phoneBack } = await import("./back.ts");
    const today = app.getState().nav.day;
    app.getState().setView("week");
    app.getState().set({ nav: { ...app.getState().nav, day: today } });
    app.getState().setWidth(390);
    expect(app.getState().nav.day).toBe(today);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    app.getState().set({ sidebarOpen: true, settingsOpen: true });
    expect(phoneBack()).toBe(true);
    await app.getState().disconnectServer();
    expect(app.getState()).toMatchObject({ source: "none", sidebarOpen: false });
    expect(phoneBack()).toBe(false);
  });

  it("A-64 · what was tried in the invented calendar never reaches an account, nor can be undone into it", async () => {
    const server = fakeServer({ ana: [] }, FROM_ACCOUNT);
    vi.stubGlobal("location", { search: "?sample" });
    const { app } = await start({}, [], server);
    const s = app.getState();
    expect(s.source).toBe("sample");
    s.addEvent({ title: "Probada", when: { kind: "allday", startDay: day, endDay: day } });
    s.updateEvent(s.data.events[0]?.id ?? "", { title: "Cambiada" });
    s.removeEvents([s.data.events[1]?.id ?? ""]);
    s.undo();
    expect(app.getState().past.length).toBeGreaterThan(0);
    expect(app.getState().future.length).toBeGreaterThan(0);
    await s.connectServer(URL_, "ana", PASSWORD);
    expect(app.getState()).toMatchObject({ past: [], future: [], unsent: 0 });
    s.undo();
    s.redo();
    expect(painted(app)).toEqual(["Docencia", "De la cuenta"]);
    // What the account's own calendar sends goes, and alone.
    s.updateEvent("e_1", { title: "Cambiada en la cuenta" });
    await vi.waitFor(() =>
      expect(server.applied).toEqual([{ user: "ana", titles: ["Cambiada en la cuenta"] }]),
    );
  });
});

describe("a record made from an external event", () => {
  it("takes its title and place cut to what a text property holds", async () => {
    const long = (c: string) => c.repeat(MAX_TEXT + 2_000);
    const feed = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:largo-1@example.com",
      "DTSTART:20261215T100000Z",
      "DTEND:20261215T110000Z",
      `SUMMARY:${long("t")}`,
      `LOCATION:${long("l")}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const server = fakeServer({});
    vi.stubGlobal("location", { search: "?sample" });
    const { app } = await start(
      { [SETTINGS]: JSON.stringify({ externals: [OWN] }) },
      [OWN.id],
      server,
      feed,
    );
    await app.getState().loadExternal(OWN.id);
    const outside = app.getState().data.events.find((e) => e.id.startsWith(`ext:${OWN.id}:`));
    const calendar = app
      .getState()
      .data.calendars.find((c) => !c.readOnly && !c.id.startsWith("ext-"));
    expect(outside?.title).toHaveLength(MAX_TEXT + 2_000);
    const id = await app.getState().createLinked(outside?.id ?? "", calendar?.id ?? "");
    const made = app.getState().getEvent(id ?? "");
    expect(made?.title).toBe("t".repeat(MAX_TEXT));
    expect(made?.location).toBe("l".repeat(MAX_TEXT));
  });
});

describe("the reminders for all the calendars, between devices (D-134)", () => {
  const NONE = { timedReminders: "none", allDayReminders: "none" };
  const forAll = (app: Awaited<ReturnType<typeof start>>["app"]) => {
    const { timedReminders, allDayReminders } = app.getState().settings;
    return { timedReminders, allDayReminders };
  };

  it("one that was away sends only what it changed: it never puts an old one back", async () => {
    const server = fakeServer({ ana: [] }, DOCENCIA);
    server.prefs.ana = { ...NONE, h24: true };
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(app.getState().heldAccount).not.toBe(""));
    server.net.offline = true;
    app.getState().setSettings({ h24: false });
    await vi.waitFor(() => expect(server.failed).toContain("PUT /api/account/prefs"));
    // Meanwhile another device chose the reminders for all.
    server.prefs.ana = { ...NONE, h24: true, timedReminders: "10m" };
    server.net.offline = false;
    server.accountChanged();
    await vi.waitFor(() => expect(server.prefs.ana).toMatchObject({ h24: false }));
    // What it does not say stays in the server as it was (`keepReminderPrefs`).
    expect(server.prefs.ana).not.toHaveProperty("timedReminders");
    expect(forAll(app)).toEqual({ ...NONE, timedReminders: "10m" });
    expect(app.getState().remindersOf("docencia").timed).toEqual([{ kind: "before", minutes: 10 }]);
  });

  it("chosen here twice in a row, the last one arrives, also when the first was still on its way", async () => {
    const server = fakeServer({ ana: [] }, DOCENCIA);
    server.prefs.ana = NONE;
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(app.getState().heldAccount).not.toBe(""));
    server.net.hold = ["PUT /api/account/prefs"];
    app.getState().setSettings({ timedReminders: "10m" });
    await vi.waitFor(() => expect(server.held).toHaveLength(1));
    app.getState().setSettings({ timedReminders: "10m, 1h" });
    server.release();
    await vi.waitFor(() => expect(server.prefs.ana).toMatchObject({ timedReminders: "10m, 1h" }));
  });

  it("another account's are never this one's, and a server from before them keeps none", async () => {
    const server = fakeServer({ ana: [], bea: [] }, DOCENCIA);
    server.prefs.ana = { ...NONE, timedReminders: "1h" };
    server.prefs.bea = NONE;
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(forAll(app).timedReminders).toBe("1h"));
    await app.getState().connectServer(URL_, "bea", PASSWORD);
    await vi.waitFor(() => expect(forAll(app)).toEqual(NONE));
    // An older server says nothing of them.
    server.prefs.bea = { h24: true };
    server.accountChanged();
    await vi.waitFor(() =>
      expect(forAll(app)).toEqual({ timedReminders: null, allDayReminders: null }),
    );
    expect(app.getState().remindersOf("docencia")).toMatchObject({ timed: [], allDay: [] });
  });

  it("a calendar's own go with which lists follow the rest; an older server is told null when both do", async () => {
    const server = fakeServer({ ana: [] }, DOCENCIA);
    server.prefs.ana = NONE;
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(forAll(app)).toEqual(NONE));
    const sent = async (follows: ("timed" | "allDay")[]) => {
      const timed = [{ kind: "before" as const, minutes: 10 }];
      await app.getState().setCalendarReminders("docencia", { timed, allDay: [], follows });
      const [, init] = server.fetch.mock.calls.findLast(([u]) =>
        u.endsWith("/api/collections/reminders"),
      ) as [string, RequestInit];
      return (JSON.parse(String(init.body)) as { reminders: unknown }).reminders;
    };
    expect(await sent(["allDay"])).toEqual({ timed: "10m", follows: ["allDay"] });
    expect(await sent(["timed", "allDay"])).toEqual({ follows: ["timed", "allDay"] });
    server.prefs.ana = { h24: true };
    server.accountChanged();
    await vi.waitFor(() => expect(forAll(app).timedReminders).toBeNull());
    expect(await sent(["timed", "allDay"])).toBeNull();
  });

  it("an external calendar given with the reminders of all is not taken as having its own", async () => {
    const all = { timed: "10m", allDay: "none" };
    const given = { ...ANA, reminders: all, follows: all } as ExternalCal;
    const mine = {
      ...OWN,
      reminders: { timed: "1h", allDay: "none" },
      follows: { allDay: "none" },
    };
    const server = fakeServer({ ana: [given, mine] }, DOCENCIA);
    server.prefs.ana = { ...NONE, timedReminders: "10m" };
    const { app } = await start({}, [], server);
    await app.getState().connectServer(URL_, "ana", PASSWORD);
    await vi.waitFor(() => expect(app.getState().settings.externals).toHaveLength(2));
    expect(app.getState().settings.externals).toEqual([
      ANA,
      { ...OWN, reminders: { timed: "1h" } },
    ]);
    app.getState().setSettings({ timedReminders: "5m" });
    expect(app.getState().remindersOf(ANA.id).timed).toEqual([{ kind: "before", minutes: 5 }]);
    expect(app.getState().remindersOf(OWN.id).timed).toEqual([{ kind: "before", minutes: 60 }]);
  });
});
