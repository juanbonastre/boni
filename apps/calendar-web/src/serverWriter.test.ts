import { type Row, type RowChange, RULES_READ } from "@boni/calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Outbox, type Remote, RemoteError, WINDOW } from "./remote.ts";
import {
  ANSWER_MS,
  aliases,
  RETRY_FIRST_MS,
  ServerWriter,
  type WriterHooks,
} from "./serverWriter.ts";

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

function writer(remote: Remote | null, version = 7, more: Partial<WriterHooks> = {}) {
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
    ...more,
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

  it("says which windows made what it sends, never two windows' in one request: one's would go over the other's (tasks 245, 246)", async () => {
    const { remote } = fakeServer(() => ({ version: 8, aliases: {} }));
    const hooks: WriterHooks = {
      remote: () => remote,
      version: () => 7,
      save: async () => {},
      sent: () => {},
      rejected: () => {},
    };
    const change = (title: string) => [up(row("a.md", title))];
    const w = new ServerWriter(hooks, [
      { base: 5, changes: change("De antes") },
      { base: 6, changes: change("De otra"), by: "otra" },
    ]);
    // Made with theirs on the screen: what those wrote is no conflict for it, also once it is sent and not back yet.
    // Under them it lacks what they lacked, so it is of their version, the oldest one.
    await w.apply(change("De esta"));
    await w.flush();
    await w.apply(change("De esta, después"));
    await w.flush();
    const sent = () => vi.mocked(remote.apply).mock.calls.map((c) => [c[0], c[3], c[4]]);
    expect(sent()).toEqual([
      [5, [""], []],
      [6, ["otra"], []],
      [5, [WINDOW], ["", "otra"]],
      [5, [WINDOW], ["", "otra"]],
    ]);
    // The server's stream brought it all: from here on it is this window's alone.
    w.over([], 8);
    await w.apply(change("De esta sola"));
    await w.flush();
    expect(sent().at(-1)).toEqual([7, [WINDOW], []]);
    expect(WINDOW).toMatch(/^\w{3,40}$/);
  });

  it("D-107 · says which repetitions this app reads, and sends apart what waited since its app was an older one", async () => {
    const { remote } = fakeServer(() => ({ version: 8, aliases: {} }));
    const hooks: WriterHooks = {
      remote: () => remote,
      version: () => 7,
      save: async () => {},
      sent: () => {},
      rejected: () => {},
    };
    const w = new ServerWriter(hooks, [
      { base: 7, changes: [up(row("a.md", "De la app de antes"))], by: WINDOW },
    ]);
    await w.apply([up(row("b.md", "De esta"))]);
    await w.flush();
    const calls = vi.mocked(remote.apply).mock.calls;
    expect(calls.map((c) => [c[1].length, c[5]])).toEqual([
      [1, 1],
      [1, RULES_READ],
    ]);
  });

  it("sends what a closed window left as that window's, after its own; the same event changed in both is refused, not written over (task 246)", async () => {
    let online = false;
    const { remote, sent } = fakeServer(() =>
      !online
        ? new RemoteError("network", "Failed to fetch")
        : sent.length > 1 && vi.mocked(remote.apply).mock.lastCall?.[3]?.[0] === "otra"
          ? new RemoteError("conflict", "a.md")
          : { version: 9, aliases: {} },
    );
    const { w, saved, rejected } = writer(remote);
    await w.apply([up(row("a.md", "De esta"))]);
    await w.adopt([{ base: 6, changes: [up(row("a.md", "De otra"))], by: "otra" }]);
    expect(saved.at(-1)).toHaveLength(2);
    expect(w.over([row("a.md", "Original")], 7).map((r) => r.values.title)).toEqual(["De otra"]);
    await w.flush();
    online = true;
    await w.flush();
    expect(sent.slice(-2).map((s) => s.base)).toEqual([7, 6]);
    expect([w.outbox, rejected]).toEqual([[], ["conflict"]]);
  });

  it("frozen by the phone while another window took its queue, it does not send it again, and what is changed then goes (task 246)", async () => {
    let online = false;
    let taken = false;
    const { remote, sent } = fakeServer(() =>
      online ? { version: 9, aliases: {} } : new RemoteError("network", "Failed to fetch"),
    );
    const { w } = writer(remote, 7, {
      taken: (o) => taken && o.length > 0,
      // Kept again, the queue is there.
      save: async () => {
        taken = false;
      },
    });
    await w.apply([up(row("a.md", "Antes de congelarse"))]);
    await w.flush();
    const before = sent.length;
    [online, taken] = [true, true];
    await w.flush();
    expect([sent.length, w.outbox, w.waiting]).toEqual([before, [], 0]);
    [online, taken] = [false, false];
    await w.apply([up(row("a.md", "Otra vez"))]);
    await w.flush();
    [online, taken] = [true, true];
    await w.apply([up(row("b.md", "Al volver"))]);
    await w.flush();
    expect(sent.at(-1)?.changes).toEqual([up(row("b.md", "Al volver"))]);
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
    expect(sent.slice(from).map((s) => [s.base, s.changes.length])).toEqual([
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

  it("changes queued while the refused one was on its way go as old too, never in one request with newer ones", async () => {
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
      { base: 9, ids: ["b.md"] },
      { base: 7, ids: ["a.md"] },
    ]);
    expect(rejected).toEqual(["conflict", "conflict"]);
    expect(w.over([], 9).map((r) => r.id)).toEqual(["b.md"]);
  });

  it("a change made on top of another still shown is of that one's version, and goes apart from one made on newer rows", async () => {
    // What the stream brings under a change that is still shown is not in the copy the next one is made on.
    let online = false;
    let version = 10;
    const { remote, sent } = fakeServer(() =>
      online ? { version, aliases: {} } : new RemoteError("network", "Failed to fetch"),
    );
    const at = { version: 7 };
    const { w } = writer(remote, 7, { version: () => at.version });
    await w.apply([up(row("a.md", "Uno"))]);
    at.version = 9;
    await w.apply([up(row("a.md", "Dos"))]);
    await w.apply([up(row("b.md", "Otra"))]);
    online = true;
    await w.flush();
    const bases = () => sent.map((s) => [s.base, s.changes.length]);
    expect(bases().slice(-2)).toEqual([
      [7, 2],
      [9, 1],
    ]);
    // Sent, and its answer read, but not brought by the stream yet: the same.
    version = 11;
    await w.apply([up(row("a.md", "Tres"))]);
    await w.flush();
    expect(bases().at(-1)).toEqual([7, 1]);
    // Brought: from here on it is made on the server's own rows.
    at.version = 11;
    w.over([], 11);
    await w.apply([up(row("a.md", "Cuatro"))]);
    await w.flush();
    expect(bases().at(-1)).toEqual([11, 1]);
  });

  it("one action on two events, one with a change still shown over it: each goes with the version of its own copy", async () => {
    const { remote, sent } = fakeServer(() => ({ version: 12, aliases: {} }));
    const at = { version: 7 };
    const { w } = writer(remote, 7, { version: () => at.version });
    await w.apply([up(row("a.md", "Uno"))]);
    await w.flush();
    // The stream brings another's change of «b», read here, and not this window's own of «a» yet.
    at.version = 9;
    await w.apply([up(row("a.md", "Dos")), up(row("b.md", "Otra"))]);
    await w.flush();
    expect(
      sent.map((s) => [s.base, s.changes.map((c) => (c.op === "upsert" ? c.row.id : c.id))]),
    ).toEqual([
      [7, ["a.md"]],
      [7, ["a.md"]],
      [9, ["b.md"]],
    ]);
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

  describe("a queue that could not be sent (task 215)", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("goes again by itself, waiting longer each time, and once it goes nothing more is asked", async () => {
      let online = false;
      const { remote, sent } = fakeServer(() =>
        online ? { version: 9, aliases: {} } : new RemoteError("network", "Failed to fetch"),
      );
      const held: boolean[] = [];
      const { w } = writer(remote, 7, { held: (_, first) => held.push(first) });
      await w.apply([up(row("a.md", "Uno"))]);
      await vi.advanceTimersByTimeAsync(0);
      expect(w.waiting).toBe(1);
      // At 2, 6, 14 and 30 seconds.
      await vi.advanceTimersByTimeAsync(31_000);
      expect(sent).toHaveLength(5);
      expect(held).toEqual([true, false, false, false, false]);
      online = true;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sent).toHaveLength(6);
      expect([w.outbox, w.waiting]).toEqual([[], 0]);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(sent).toHaveLength(6);
    });

    it("a request that never answers is let go, and at once when the connection is back; a session that ended is not asked again", async () => {
      let answers = false;
      let asked = 0;
      const remote = {
        apply: (_b: number, _c: unknown, signal: AbortSignal) => {
          asked++;
          if (answers) return Promise.resolve({ version: 9, aliases: {} });
          return new Promise((_, no) => {
            signal.addEventListener("abort", () => no(new RemoteError("network", "aborted")));
          });
        },
      } as unknown as Remote;
      const { w } = writer(remote);
      await w.apply([up(row("a.md", "Uno"))]);
      await vi.advanceTimersByTimeAsync(ANSWER_MS - 1);
      expect([asked, w.waiting]).toEqual([1, 0]);
      await vi.advanceTimersByTimeAsync(1);
      expect(w.waiting).toBe(1);
      await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
      expect(asked).toBe(2);
      answers = true;
      w.again();
      await vi.advanceTimersByTimeAsync(0);
      expect([asked, w.outbox.length, w.waiting]).toEqual([3, 0, 0]);

      const ended = fakeServer(() => new RemoteError("unauthorized", "unauthorized"));
      const { w: out } = writer(ended.remote);
      await out.apply([up(row("a.md", "Uno"))]);
      await vi.advanceTimersByTimeAsync(300_000);
      expect([ended.sent.length, out.outbox.length]).toEqual([1, 1]);
    });

    it("a queue the server refused as it came back is no longer held: the next cut is a new one", async () => {
      const answers = [
        new RemoteError("network", "cut"),
        new RemoteError("conflict", "a.md"),
        new RemoteError("network", "cut"),
      ];
      const { remote } = fakeServer(() => answers.shift() ?? { version: 9, aliases: {} });
      const held: boolean[] = [];
      const { w, rejected } = writer(remote, 7, { held: (_, first) => held.push(first) });
      await w.apply([up(row("a.md", "Uno"))]);
      await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
      expect([rejected, w.waiting]).toEqual([["conflict"], 0]);
      await w.apply([up(row("b.md", "Dos"))]);
      await vi.advanceTimersByTimeAsync(0);
      expect(held).toEqual([true, true]);
      await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
      expect(w.outbox).toEqual([]);
    });

    it("what the server left out of a batch it took is told, with what was sent", async () => {
      const { remote } = fakeServer(() => ({
        version: 8,
        aliases: {},
        left: [{ id: "a.md", prop: "cr" }],
      }));
      const told: unknown[] = [];
      const { w } = writer(remote, 7, { left: (left, sent) => told.push([left, sent]) });
      const change = up(row("a.md", "Uno"));
      await w.apply([change]);
      await vi.advanceTimersByTimeAsync(0);
      expect(told).toEqual([[[{ id: "a.md", prop: "cr" }], [change]]]);
    });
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
