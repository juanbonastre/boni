import type { Row, RowChange } from "@boni/calendar";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Outbox, type Remote, RemoteError } from "./remote.ts";
import { aliases, ServerWriter } from "./serverWriter.ts";

const row = (id: string, title: string): Row => ({
  id,
  collectionId: "docencia",
  values: { title, date: "2026-10-19" },
  created: 0,
  updated: 0,
});
const up = (r: Row): RowChange => ({ op: "upsert", row: r });

/** A server that answers with `answer` (or throws it) and records what it was sent. */
function fakeServer(answer: (base: number, changes: readonly RowChange[]) => unknown) {
  const sent: { base: number; changes: readonly RowChange[] }[] = [];
  const remote = {
    apply: vi.fn(async (base: number, changes: readonly RowChange[]) => {
      sent.push({ base, changes });
      const a = answer(base, changes);
      if (a instanceof Error) throw a;
      return a;
    }),
  } as unknown as Remote;
  return { remote, sent };
}

function writer(remote: Remote | null, version = 7) {
  const saved: Outbox[][] = [];
  const rejected: string[] = [];
  const w = new ServerWriter({
    remote: () => remote,
    version: () => version,
    save: async (o) => {
      saved.push(structuredClone(o));
    },
    sent: () => {},
    rejected: (why) => rejected.push(why),
  });
  return { w, saved, rejected };
}

afterEach(() => aliases.clear());

describe("ServerWriter", () => {
  it("sends changes with the version the device had, and empties the queue", async () => {
    const { remote, sent } = fakeServer(() => ({ version: 8, aliases: {} }));
    const { w, saved } = writer(remote);
    await w.apply([up(row("a.md", "Uno"))]);
    await w.flush();
    expect(sent).toEqual([{ base: 7, changes: [up(row("a.md", "Uno"))] }]);
    expect(w.outbox).toEqual([]);
    expect(saved.at(-1)).toEqual([]);
  });

  it("keeps the queue without a connection, shows it over the server's rows, and sends it later", async () => {
    let online = false;
    const { remote, sent } = fakeServer(() =>
      online ? { version: 9, aliases: {} } : new RemoteError("network", "Failed to fetch"),
    );
    const { w, saved, rejected } = writer(remote);
    await w.apply([up(row("a.md", "Editado"))]);
    await w.apply([{ op: "remove", collectionId: "docencia", id: "b.md" }]);
    await w.flush();
    expect(w.outbox).toHaveLength(2);
    expect(saved.at(-1)).toHaveLength(2); // on the device, for the next start
    expect(rejected).toEqual([]);

    const server = [row("a.md", "Original"), row("b.md", "Otra"), row("c.md", "Tercera")];
    const shown = w.over(server, 7);
    expect(shown.map((r) => r.values.title)).toEqual(["Editado", "Tercera"]);
    expect(shown[1]).toBe(server[2]); // untouched rows keep their object

    online = true;
    await w.flush();
    // Everything waiting goes in one request, with the oldest version.
    expect(sent.at(-1)).toEqual({
      base: 7,
      changes: [up(row("a.md", "Editado")), { op: "remove", collectionId: "docencia", id: "b.md" }],
    });
    expect(w.outbox).toEqual([]);
  });

  it("keeps the queue while the server is on its way (502, 503, 504, too many), drops it on a failure of its own", async () => {
    let status = 502;
    const { remote } = fakeServer(() =>
      status === 200
        ? { version: 9, aliases: {} }
        : status === 429
          ? new RemoteError("too-many", "too-many")
          : new RemoteError("server", `HTTP ${status}`, status),
    );
    const { w, rejected } = writer(remote);
    await w.apply([up(row("a.md", "Editado"))]);
    for (status of [502, 503, 504, 429]) {
      await w.flush();
      expect(w.outbox).toHaveLength(1);
      expect(rejected).toEqual([]);
    }
    status = 200;
    await w.flush();
    expect(w.outbox).toEqual([]);
    // A 500 is the server failing at this very change: dropped and said, so the queue does not stop for good.
    status = 500;
    await w.apply([up(row("a.md", "Otra vez"))]);
    await w.flush();
    expect(w.outbox).toEqual([]);
    expect(rejected).toEqual(["failed"]);
  });

  it("learns the path of a new row and uses it from then on", async () => {
    const { remote, sent } = fakeServer((_, changes) => ({
      version: 8,
      aliases: changes.some((c) => c.op === "upsert" && c.row.id === "ev-1")
        ? { "ev-1": "agenda/docencia/2026-10-19 Nueva.md" }
        : {},
    }));
    const { w } = writer(remote);
    await w.apply([up(row("ev-1", "Nueva"))]);
    await w.flush();
    await w.apply([up(row("ev-1", "Nueva, cambiada"))]);
    await w.flush();
    expect(sent[1]?.changes).toEqual([
      up(row("agenda/docencia/2026-10-19 Nueva.md", "Nueva, cambiada")),
    ]);
  });

  it("keeps showing a sent change until the server's stream brings its version", async () => {
    const { remote } = fakeServer(() => ({ version: 8, aliases: { "ev-1": "b.md" } }));
    const { w } = writer(remote);
    await w.apply([up(row("ev-1", "Nueva"))]);
    await w.flush();
    expect(w.outbox).toEqual([]);
    // The stream is still at 7: the new row shows, already by its path (never twice).
    expect(w.over([row("a.md", "Uno")], 7).map((r) => r.id)).toEqual(["a.md", "b.md"]);
    const server8 = [row("a.md", "Uno"), row("b.md", "Nueva")];
    expect(w.over(server8, 8)).toBe(server8);
  });

  it("keeps a new row without a note (no title yet) on the device until it gets one", async () => {
    const { remote } = fakeServer((_, changes) => ({
      version: 7, // nothing changed on the server
      aliases: changes.some((c) => c.op === "upsert" && c.row.values.title)
        ? { "ev-2": "c.md" }
        : {},
    }));
    const { w } = writer(remote);
    const server = [row("a.md", "Uno")];
    w.over(server, 7);
    await w.apply([up({ ...row("ev-2", ""), values: { title: "" } })]);
    await w.flush();
    expect(w.over(server, 7).map((r) => r.id)).toEqual(["a.md", "ev-2"]);
    expect(w.over(server, 9).map((r) => r.id)).toEqual(["a.md", "ev-2"]); // also after newer versions

    await w.apply([up(row("ev-2", "Ya tiene título"))]);
    await w.flush();
    const withNote = [row("a.md", "Uno"), row("c.md", "Ya tiene título")];
    expect(w.over(withNote, 10)).toBe(withNote); // the note's row replaces the draft, never both
  });

  it("a refused change in the middle of the queue is the only one dropped: the others are sent, in order", async () => {
    const stale = { op: "remove", collectionId: "docencia", id: "01JEJEMPLO0BORRADA" } as const;
    let online = false;
    // The server refuses any request that carries the stale removal (another tab already sent it).
    const { remote, sent } = fakeServer((_, changes) =>
      !online
        ? new RemoteError("network", "Failed to fetch")
        : changes.some((c) => c.op === "remove" && c.id === stale.id)
          ? new RemoteError("conflict", stale.id)
          : { version: 9, aliases: {} },
    );
    const { w, saved, rejected } = writer(remote);
    await w.apply([up(row("ev-antes", "Antes"))]);
    await w.apply([stale]);
    await w.apply([up(row("ev-nuevo", "Nuevo"))]);
    await w.apply([up(row("ev-despues", "Después"))]);
    online = true;
    const from = sent.length;
    await w.flush();
    expect(rejected).toEqual(["conflict"]);
    expect(w.outbox).toEqual([]);
    expect(saved.at(-1)).toEqual([]);
    // The first request carries all four; then each batch on its own, in the order they were made.
    expect(sent[from]?.changes).toHaveLength(4);
    expect(sent.slice(from + 1).map((s) => s.changes)).toEqual([
      [up(row("ev-antes", "Antes"))],
      [stale],
      [up(row("ev-nuevo", "Nuevo"))],
      [up(row("ev-despues", "Después"))],
    ]);
    // The kept ones show over the server's rows until its stream brings them.
    expect(w.over([], 7).map((r) => r.id)).toEqual(["ev-antes", "ev-nuevo", "ev-despues"]);

    // Once past the refused one, the queue goes in one request again.
    online = false;
    await w.apply([up(row("ev-1", "Uno"))]);
    await w.apply([up(row("ev-2", "Dos"))]);
    online = true;
    await w.flush();
    expect(sent.at(-1)?.changes).toHaveLength(2);
  });

  it("a refused change does not get in with a later one of the same record: that one goes as old and is refused too", async () => {
    // Another device changed «a» at version 8; this one, at 7, has changed it already, and changes it again at 9.
    let online = false;
    const { remote, sent } = fakeServer((base, changes) =>
      !online
        ? new RemoteError("network", "Failed to fetch")
        : base < 8 && changes.some((c) => c.op === "upsert" && c.row.id === "a.md")
          ? new RemoteError("conflict", "a.md")
          : { version: 10, aliases: {} },
    );
    const at = { version: 7 };
    const rejected: string[] = [];
    const saved: Outbox[][] = [];
    const w = new ServerWriter({
      remote: () => remote,
      version: () => at.version,
      save: async (o) => {
        saved.push(structuredClone(o));
      },
      sent: () => {},
      rejected: (why) => rejected.push(why),
    });
    await w.apply([up(row("a.md", "Mío"))]);
    at.version = 9;
    await w.apply([up(row("b.md", "Otra"))]);
    await w.apply([up(row("a.md", "Mío, otra vez"))]);
    online = true;
    const from = sent.length;
    await w.flush();
    expect(sent.slice(from + 1).map((s) => [s.base, s.changes.length])).toEqual([
      [7, 1],
      [9, 1],
      [7, 1],
    ]);
    expect(rejected).toEqual(["conflict", "conflict"]);
    // Nothing of «a» stays on top of the server's copy, and what waits is on the device with that version.
    expect(w.over([], 9).map((r) => r.id)).toEqual(["b.md"]);
    expect(
      saved.some((o) =>
        o.some(
          (b) =>
            b.base === 7 &&
            b.changes[0]?.op === "upsert" &&
            b.changes[0].row.values.title === "Mío, otra vez",
        ),
      ),
    ).toBe(true);
  });

  it("changes queued while the refused one was on its way go as old too, though they leave in one request with newer ones", async () => {
    // «a» goes alone and is refused (another device changed it at 8); before that answer came, two more changes
    // were queued at 9, and only the second is of «a».
    let refuse = () => {};
    const answer = new Promise<void>((go) => {
      refuse = go;
    });
    const sent: { base: number; ids: string[] }[] = [];
    const remote = {
      apply: async (base: number, changes: RowChange[]) => {
        const ids = changes.map((c) => (c.op === "remove" ? c.id : c.row.id));
        sent.push({ base, ids });
        if (sent.length === 1) await answer;
        if (base < 8 && ids.includes("a.md")) throw new RemoteError("conflict", "a.md");
        return { version: 10, aliases: {} };
      },
    } as unknown as Remote;
    const at = { version: 7 };
    const rejected: string[] = [];
    const w = new ServerWriter({
      remote: () => remote,
      version: () => at.version,
      save: async () => {},
      sent: () => {},
      rejected: (why) => rejected.push(why),
    });
    await w.apply([up(row("a.md", "Mío"))]);
    at.version = 9;
    await w.apply([up(row("b.md", "Otra"))]);
    await w.apply([up(row("a.md", "Mío, otra vez"))]);
    refuse();
    await w.flush();
    expect(sent).toEqual([
      { base: 7, ids: ["a.md"] },
      { base: 7, ids: ["b.md", "a.md"] },
      { base: 9, ids: ["b.md"] },
      { base: 7, ids: ["a.md"] },
    ]);
    expect(rejected).toEqual(["conflict", "conflict"]);
    expect(w.over([], 9).map((r) => r.id)).toEqual(["b.md"]);
  });

  it("a batch over a limit of the server is dropped alone and said as a failure", async () => {
    let online = false;
    const { remote, sent } = fakeServer((_, changes) =>
      !online
        ? new RemoteError("network", "Failed to fetch")
        : changes.some((c) => c.op === "upsert" && String(c.row.values.title).length > 20)
          ? new RemoteError("server", "title: text too long", 400)
          : { version: 9, aliases: {} },
    );
    const { w, rejected } = writer(remote);
    await w.apply([up(row("ev-largo", "x".repeat(21)))]);
    await w.apply([up(row("ev-bien", "Bien"))]);
    online = true;
    const from = sent.length;
    await w.flush();
    // Refused together, then each on its own.
    expect(sent.slice(from).map((s) => s.changes.length)).toEqual([2, 1, 1]);
    expect(rejected).toEqual(["failed"]);
    expect(w.outbox).toEqual([]);
    expect(w.over([], 7).map((r) => r.id)).toEqual(["ev-bien"]);
  });

  it("drops a batch the server refuses and says why", async () => {
    const { remote } = fakeServer(() => new RemoteError("conflict", "a.md"));
    const { w, rejected } = writer(remote);
    await w.apply([up(row("a.md", "Pisada"))]);
    await w.flush();
    expect(rejected).toEqual(["conflict"]);
    expect(w.outbox).toEqual([]);
  });
});
