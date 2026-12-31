// The series while the server runs: open and closed months read as one, stretches deleted for good, what is worked out of them made again (DT-24, DT-25, DT-26, DT-29).
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ObsInput,
  openUserStore,
  restoreBackup,
  type Series,
  type UserStore,
} from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Analysis, AnalysisFailed, limitsFrom } from "./analysis.ts";
import { Derived, derivedPath, removeDerived } from "./derived.ts";
import { Keeper, readSummary } from "./keeper.ts";
import { type Segment, Segmenter } from "./segments.ts";
import { dice, LOCATION, life } from "./test-util.ts";

const DAY = 86_400_000;
const JAN = Date.UTC(2026, 0, 1);
const FEB = Date.UTC(2026, 1, 1);
const MAR = Date.UTC(2026, 2, 1);
let clock: number;
let dir: string;
let store: UserStore;
let analysis: Analysis;
let keeper: Keeper;
const said: string[] = [];
const path = () => join(dir, "users", "1.db");

function open(files: "disk" | "db" = "disk") {
  store = openUserStore(path(), { now: () => clock, files });
  analysis = new Analysis({
    limits: limitsFrom(0),
    tmp: join(dir, "tmp"),
    log: (l) => said.push(l),
  });
  keeper = new Keeper({
    stores: { hasStore: () => true, store: () => store, storePath: path },
    analysis,
    now: () => clock,
    log: (l) => said.push(l),
  });
}
function shut() {
  keeper.close();
  store.close();
}
beforeEach(() => {
  clock = JAN;
  said.length = 0;
  dir = mkdtempSync(join(tmpdir(), "boni-keeper-"));
  mkdirSync(join(dir, "users"));
  open();
  obs().open("location", LOCATION);
});
afterEach(() => {
  shut();
  rmSync(dir, { recursive: true, force: true });
});
const obs = () => store.observations;
const series = () => obs().one("location") as Series;
const put = (rows: ObsInput[]) => {
  const out = { added: 0, same: 0, cut: 0, old: 0 };
  for (let i = 0; i < rows.length; i += 5000)
    for (const [k, v] of Object.entries(obs().append("location", rows.slice(i, i + 5000))))
      out[k as keyof typeof out] += v;
  return out;
};
const segments = async (from = 0, to = clock + DAY) =>
  (await keeper.segments(1, series(), from, to)).segments;
const rows = (from = 0, to = clock + DAY) => keeper.rows(1, series(), from, to, 1_000_000);
/** Worked out by hand from a plain list, and looked at apart from the store. */
function plain(list: ObsInput[], cuts: { from: number; to: number }[] = []): Segment[] {
  const w = new Segmenter(cuts);
  for (const r of [...list].sort((a, b) => a.at - b.at || a.n - b.n))
    if (cuts.every((c) => r.at < c.from || r.at >= c.to))
      w.push({
        at: r.at,
        lat: r.values.lat as number,
        lon: r.values.lon as number,
        accuracy: r.values.accuracy as number,
      });
  return w.end();
}
const raw = async () => {
  await segments();
  const d = new Derived(derivedPath(path()));
  try {
    return d.segments("location", 0, Number.MAX_SAFE_INTEGER);
  } finally {
    d.close();
  }
};

describe("a month closed (DT-24)", () => {
  it("answers the same from its file as it did from the database, and leaves the database", async () => {
    const jan = life(JAN, FEB, 3);
    clock = FEB + DAY;
    put(jan);
    const [before, told] = [await rows(), await segments()];
    expect(before).toHaveLength(jan.length);
    await keeper.tidy(1);
    expect(obs().months("location")).toEqual([]);
    clock = FEB + 4 * DAY;
    await keeper.tidy(1);
    const [m] = obs().months("location");
    expect(m).toMatchObject({ month: "2026-01", rows: jan.length, first: before[0]?.at });
    expect(obs().rows("location", { from: 0, to: clock, limit: 10 })).toEqual([]);
    expect(await rows()).toEqual(before);
    expect(await segments()).toEqual(told);
    expect(m?.bytes).toBeLessThan(jan.length * 40);
  });

  it("what comes late is read with the rest at once, and joins its file the next time", async () => {
    const jan = life(JAN, FEB, 4);
    const late = jan.filter((_, i) => i % 9 === 0);
    clock = FEB + 4 * DAY;
    put(jan.filter((r) => !late.includes(r)));
    await keeper.tidy(1);
    const first = obs().months("location")[0]?.sha256;
    expect(put(late).added).toBe(late.length);
    expect(put(jan.slice(0, 20)).same).toBeGreaterThan(0);
    expect(await raw()).toEqual(plain(jan));
    expect((await rows()).map((r) => r.at)).toEqual(jan.map((r) => r.at));
    await keeper.tidy(1);
    expect(obs().months("location")[0]?.rows).toBe(jan.length);
    expect(obs().months("location")[0]?.sha256).not.toBe(first);
    expect(await raw()).toEqual(plain(jan));
  });

  it("works with the files inside the database too (the way back of D1)", async () => {
    shut();
    rmSync(join(dir, "users"), { recursive: true });
    mkdirSync(join(dir, "users"));
    open("db");
    obs().open("location", LOCATION);
    const jan = life(JAN, FEB, 5);
    clock = FEB + 4 * DAY;
    put(jan);
    await keeper.tidy(1);
    expect(obs().months("location")).toHaveLength(1);
    expect(await rows()).toHaveLength(jan.length);
  });
});

describe("a stretch deleted (DT-26)", () => {
  it("for good, nothing of it is left on disk, and what is around it is as it was", async () => {
    const jan = life(JAN, FEB, 6);
    clock = FEB + 4 * DAY;
    put(jan);
    await keeper.tidy(1);
    const files = () => {
      const base = join(dir, "users", "1", "files");
      return readdirSync(base).flatMap((d) => (d.length === 2 ? readdirSync(join(base, d)) : []));
    };
    const had = files();
    expect(had).toHaveLength(1);
    const cut = obs().cut("location", JAN + 5 * DAY, JAN + 8 * DAY, "user:pc");
    const left = jan.filter((r) => r.at < cut.from || r.at >= cut.to);
    expect((await rows()).map((r) => r.at)).toEqual(left.map((r) => r.at));
    expect(await raw()).toEqual(plain(jan, [cut]));
    expect(await keeper.count(1, series(), cut.from, cut.to)).toBe(0);
    // Its 30 days, a day at most each time it is looked at.
    for (let d = 0; d < 32; d++) {
      clock += DAY;
      await keeper.tidy(1);
    }
    expect(obs().cuts()[0]?.state).toBe("gone");
    expect(obs().months("location")[0]?.rows).toBe(left.length);
    expect(files()).toHaveLength(1);
    expect(files()).not.toEqual(had);
    expect((await rows()).map((r) => r.at)).toEqual(left.map((r) => r.at));
    expect(await raw()).toEqual(plain(jan, [cut]));
    expect(store.audit.actions({ by: "system" }).map((a) => a.tool)).toContain(
      "observations.purge",
    );
    expect(put(jan).cut).toBe(jan.length - left.length);
  });

  it("DT-24: a sealed copy brings the closed months back, and what is worked out of them is in no copy (DT-29)", async () => {
    clock = FEB + 4 * DAY;
    put(life(JAN, FEB + 3 * DAY, 9));
    await keeper.tidy(1);
    const [before, told] = [await rows(), await segments()];
    const key = Buffer.alloc(32, 7);
    const copies = join(dir, "copies");
    mkdirSync(copies);
    store.backupTo(join(copies, "1.sealed"), key, join(copies, "files"));
    expect(existsSync(derivedPath(path()))).toBe(true);
    shut();
    rmSync(join(dir, "users"), { recursive: true });
    mkdirSync(join(dir, "users"));
    expect(restoreBackup(join(copies, "1.sealed"), key, path(), join(copies, "files"))).toEqual({
      files: 1,
      missing: [],
    });
    expect(existsSync(derivedPath(path()))).toBe(false);
    open();
    expect(await rows()).toEqual(before);
    expect(await segments()).toEqual(told);
  });

  it("deleted while the answer was on its way, it is not in it", async () => {
    clock = JAN + 5 * DAY;
    put(life(JAN, clock, 13));
    const asked = segments();
    const cut = obs().cut("location", JAN + DAY, JAN + 2 * DAY, "user:pc");
    const inside = (await asked).filter((x) => x.from < cut.to && x.to > cut.from);
    expect(inside).toEqual([]);
  });

  it("one damaged file keeps no other month from closing, nor a stretch from being deleted", async () => {
    clock = FEB + 4 * DAY;
    put(life(JAN, FEB, 14));
    await keeper.tidy(1);
    const { sha256 } = obs().months("location")[0] as { sha256: string };
    const [file] = readdirSync(join(dir, "users", "1", "files"), { recursive: true })
      .map(String)
      .filter((f) => f.includes(sha256.slice(2, 20)));
    const at = join(dir, "users", "1", "files", file as string);
    chmodSync(at, 0o600);
    writeFileSync(at, "not a month of anything");
    put([{ at: JAN + DAY, n: 999_999, values: { lat: 1, lon: 1, accuracy: 5 } }]);
    put(life(FEB, MAR, 15).filter((r) => r.at <= clock));
    clock = MAR + 4 * DAY;
    await expect(keeper.tidy(1)).rejects.toThrow();
    expect(
      obs()
        .months("location")
        .map((m) => m.month),
    ).toEqual(["2026-01", "2026-02"]);
    // What he deleted for good is done; the file that cannot be made again is for the next time, and it is told.
    const cut = obs().cut("location", JAN + DAY, JAN + 2 * DAY, "user:pc");
    await keeper.purge(1, cut.id, "user:pc");
    expect(obs().cuts()[0]?.state).toBe("gone");
    expect(said.join("\n")).toContain("left for later");
  });

  it("a month with nothing left has no file", async () => {
    clock = FEB + 4 * DAY;
    put(life(JAN, FEB, 7));
    await keeper.tidy(1);
    const cut = obs().cut("location", 0, FEB, "user:pc");
    await keeper.purge(1, cut.id, "user:pc");
    expect(obs().months("location")).toEqual([]);
    expect(await rows()).toEqual([]);
    expect(await segments()).toEqual([]);
  });
});

describe("the places he named (DT-26, D-99)", () => {
  const name = (own = false) => {
    obs().putPlace({ id: "a", name: "Casa inventada", lat: 40.4, lon: -3.7, own });
    obs().putPlace({ id: "b", name: "Consulta inventada", lat: 40.5, lon: -3.7, own });
  };
  const names = () =>
    obs()
      .places()
      .map((p) => p.name);
  /** A stay of half an hour at an hour of the first of January. */
  const stay = (hour: number, lat: number) =>
    [0, 5, 10, 15, 20, 25, 30].map((m, n) => ({
      at: JAN + (hour * 60 + m) * 60_000,
      n,
      values: { lat, lon: -3.7, accuracy: 10 },
    }));

  it("one whose last stay was deleted for good goes with it, not while it can be taken back; the others stay", async () => {
    clock = JAN + 2 * DAY;
    put([...stay(8, 40.4), ...stay(12, 40.5), ...stay(16, 40.4)]);
    name();
    const cut = (from: number, to: number) =>
      obs().cut("location", JAN + from * 3_600_000, JAN + to * 3_600_000, "user:pc").id;
    const [one, two] = [cut(7, 9), cut(11, 13)];
    await keeper.purge(1, one, "user:pc");
    // The other stretch can still be taken back, with its place's name.
    expect(names()).toEqual(["Casa inventada", "Consulta inventada"]);
    await keeper.purge(1, two, "user:pc");
    expect(names()).toEqual(["Casa inventada"]);
  });

  it("D-99 · asked which are forgotten with a stretch, only those he says go, and come back with it; one of his own goes with none", async () => {
    clock = JAN + 2 * DAY;
    put([...stay(8, 40.4), ...stay(12, 40.5)]);
    name();
    obs().putPlace({ id: "c", name: "Otro sitio", lat: 41, lon: -3.7, own: true });
    const all = ["Casa inventada", "Consulta inventada", "Otro sitio"];
    const [from, to] = [JAN + 7 * 3_600_000, JAN + 13 * 3_600_000];
    const ids = async (a: number, b: number) =>
      (await keeper.placesIn(1, series(), a, b)).map((p) => p.id);
    expect(await ids(from, to)).toEqual(["a", "b"]);
    expect(await ids(from, JAN + 9 * 3_600_000)).toEqual(["a"]);
    const cut = (forget?: string[], keep: string[] = []) =>
      obs().cut("location", from, to, "user:pc", forget && { forget, keep }).id;
    const one = cut(["b"]);
    expect(names()).toEqual(["Casa inventada", "Otro sitio"]);
    obs().uncut(one);
    expect(names()).toEqual(all);
    // The app of before does not ask: the rule of then, but for his own and for what he had said that stays.
    await keeper.purge(1, cut([], ["b"]), "user:pc");
    expect(names()).toEqual(all);
    await keeper.purge(1, cut(), "user:pc");
    expect(names()).toEqual(["Consulta inventada", "Otro sitio"]);
  });
});

describe("what is kept (DT-26)", () => {
  it("past its months only the stays and trips are left, and it is said", async () => {
    const all = life(JAN, Date.UTC(2026, 3, 1), 8, 10);
    clock = Date.UTC(2026, 3, 5);
    put(all);
    const before = await segments();
    obs().set("location", { keepMonths: 1 });
    const cut = obs().cut("location", JAN + 40 * DAY, JAN + 41 * DAY, "user:pc");
    await keeper.tidy(1);
    // February waits: what he deleted there can still be taken back.
    expect(
      obs()
        .months("location")
        .map((m) => m.summary),
    ).toEqual([true, false, false]);
    obs().uncut(cut.id);
    await keeper.tidy(1);
    expect(
      obs()
        .months("location")
        .map((m) => m.summary),
    ).toEqual([true, true, false]);
    expect((await rows())[0]?.at).toBeGreaterThanOrEqual(MAR);
    const told = (s: Segment[]) => s.map((x) => `${x.kind} ${x.from} ${x.to}`);
    const stays = (s: Segment[]) => told(s.filter((x) => x.kind === "stay"));
    // A stay over midnight of the last day is told as one all the same, but for the row it was cut at.
    const now = await segments();
    expect(stays(now).filter((x) => !stays(before).includes(x)).length).toBeLessThanOrEqual(3);
    expect(Math.abs(now.length - before.length)).toBeLessThanOrEqual(4);
    const kept = store.audit
      .actions({ by: "system" })
      .filter((a) => a.tool === "observations.expire");
    expect(kept.map((a) => a.rule)).toEqual(["keep 1 months", "keep 1 months"]);
    // Deleting reaches what was summed up too, and what is asked first says that there is something there.
    const of = (from: number, to: number) => keeper.count(1, series(), from, to);
    expect(await of(JAN + DAY, JAN + 3 * DAY)).toBeGreaterThan(0);
    const c = obs().cut("location", JAN + DAY, JAN + 3 * DAY, "user:pc");
    const inside = (s: Segment[]) => s.filter((x) => x.from < c.to && x.to > c.from);
    expect(inside(await segments())).toEqual([]);
    expect(await of(c.from, c.to)).toBe(0);
    await keeper.purge(1, c.id, "user:pc");
    const [m] = obs().months("location");
    expect(inside(readSummary(store, m as never))).toEqual([]);
    expect(inside(await segments())).toEqual([]);
    // And without its file of what is worked out, it is made again from what is left.
    const was = await raw();
    keeper.close();
    removeDerived(path());
    shut2();
    open();
    expect(await raw()).toEqual(was);
  });
  const shut2 = () => store.close();
});

describe("what is worked out is nobody's only copy (DT-29)", () => {
  it("lost, broken or of a store put back from a copy, it is made again the same", async () => {
    const jan = life(JAN, FEB, 9);
    clock = FEB + 4 * DAY;
    put(jan.slice(0, 2000));
    await keeper.tidy(1);
    shut();
    const copy = join(dir, "copy.db");
    copyFileSync(path(), copy);
    open();
    put(life(FEB, clock, 10));
    const all = await raw();
    shut();
    removeDerived(path());
    expect(existsSync(derivedPath(path()))).toBe(false);
    open();
    expect(await raw()).toEqual(all);
    shut();
    writeFileSync(
      derivedPath(path()),
      "not a database at all, and long enough to be read as one".repeat(99),
    );
    open();
    expect(await raw()).toEqual(all);
    shut();
    // The store of before under what was worked out of the one of after.
    copyFileSync(copy, path());
    open();
    expect(await raw()).toEqual(plain(jan.slice(0, 2000)));
  });

  it("in many random lives it is what a plain list says, whatever was closed, deleted or came late", async () => {
    for (let seed = 1; seed <= 3; seed++) {
      const id = `s${seed}`;
      const rnd = dice(seed * 31);
      const pick = (n: number) => Math.floor(rnd() * n);
      clock = JAN;
      obs().open(id, LOCATION);
      const all = life(JAN, JAN + 75 * DAY, seed, 20);
      let sent = 0;
      const kept: ObsInput[] = [];
      const waiting: ObsInput[] = [];
      let cuts: { id: number; from: number; to: number; gone: boolean }[] = [];
      const send = (list: ObsInput[]) => {
        // Of a stretch still in the trash it is kept, unseen; of one deleted for good, never.
        const good = list.filter((r) =>
          cuts.every((c) => !c.gone || r.at < c.from || r.at >= c.to),
        );
        for (let i = 0; i < list.length; i += 5000) obs().append(id, list.slice(i, i + 5000));
        kept.push(...good);
      };
      for (let step = 0; step < 14; step++) {
        clock = Math.min(clock + pick(12) * DAY, JAN + 80 * DAY);
        const now = all.slice(sent).filter((r) => r.at <= clock);
        sent += now.length;
        const late = now.filter(() => rnd() < 0.1);
        waiting.push(...late);
        send(now.filter((r) => !late.includes(r)));
        const what = pick(5);
        if (what === 0) send(waiting.splice(0));
        else if (what === 1 && clock > JAN) {
          const from = JAN + pick(clock - JAN);
          const c = obs().cut(id, from, from + pick(6) * DAY + 1, "user:pc");
          cuts.push({ id: c.id, from: c.from, to: c.to, gone: false });
        } else if (what === 2) {
          const c = cuts.find((x) => !x.gone);
          if (c && rnd() < 0.5) {
            obs().uncut(c.id);
            cuts = cuts.filter((x) => x !== c);
          } else if (c) {
            await keeper.purge(1, c.id, "user:pc");
            c.gone = true;
            for (let i = kept.length - 1; i >= 0; i--) {
              const { at } = kept[i] as ObsInput;
              if (at >= c.from && at < c.to) kept.splice(i, 1);
            }
          }
        } else if (what === 3) await keeper.tidy(1);
        const got = await keeper.segments(1, obs().one(id) as Series, 0, clock + DAY);
        expect(got.late).toBe(false);
        const d = new Derived(derivedPath(path()));
        const kept_ = d.segments(id, 0, Number.MAX_SAFE_INTEGER);
        d.close();
        expect(kept_, `seed ${seed}, step ${step}`).toEqual(plain(kept, cuts));
      }
    }
  });
});

describe("the analysis process (DT-25)", () => {
  const month = async () => {
    clock = FEB + 4 * DAY;
    put(life(JAN, FEB, 11));
    await keeper.tidy(1);
  };
  it("DT-25: starts when it is needed, and what is recent does without it", async () => {
    put(life(JAN - 2 * DAY, JAN, 12));
    await segments();
    await rows();
    expect(analysis.running).toBe(false);
    await month();
    expect(analysis.running).toBe(true);
  });

  it("ended in the middle of a question, that one fails, the server goes on and the next one is answered", async () => {
    await month();
    const asked = rows();
    await new Promise((r) => setImmediate(r));
    process.kill(analysis.pid as number, "SIGKILL");
    await expect(asked).rejects.toThrow(AnalysisFailed);
    expect(await rows()).not.toHaveLength(0);
    // What is worked out says what it had while the closed months cannot be read.
    const had = await segments();
    put([{ at: JAN + DAY, n: 999_999, values: { lat: 1, lon: 1, accuracy: 5 } }]);
    analysis.close();
    const { late, segments: s } = await keeper.segments(1, series(), 0, clock);
    expect(late).toBe(true);
    expect(s).toEqual(had);
  });

  it("goes when nobody asks, is ended when it takes too long, and holds none of the server's secrets", async () => {
    const program = join(dir, "slow.mjs");
    writeFileSync(
      program,
      `process.on("message", (m) => { if (m.ask.op === "count") process.send({ id: m.id, out: Object.keys(process.env).length });
        else if (m.ask.op === "rows") { const all = []; setInterval(() => all.push(Buffer.alloc(16e6, 1)), 5); } });
      process.on("disconnect", () => process.exit(0));`,
    );
    const limits = { duck: 1, process: 200 * 1024 * 1024 };
    const a = new Analysis({
      limits,
      tmp: join(dir, "t2"),
      program,
      idleMs: 50,
      log: (l) => said.push(l),
    });
    const short = new Analysis({
      limits,
      tmp: join(dir, "t3"),
      program,
      longestMs: 200,
      log: () => {},
    });
    process.env.OBS_TEST_SECRET = "1";
    const count = { op: "count", files: [], from: 0, to: 1, not: [] } as const;
    const n = await a.ask({ ...count, files: [], not: [] });
    delete process.env.OBS_TEST_SECRET;
    expect(n).toBeLessThanOrEqual(5);
    await expect.poll(() => a.running).toBe(false);
    const heavy = {
      op: "rows",
      file: "",
      columns: [],
      from: 0,
      to: 1,
      after: null,
      limit: 1,
    } as const;
    await expect(a.ask({ ...heavy, columns: [] })).rejects.toThrow("too much memory");
    await expect(
      short.ask({
        op: "close",
        db: "",
        series: "",
        from: 0,
        to: 1,
        upto: 0,
        old: null,
        columns: [],
        gone: [],
        out: "",
      }),
    ).rejects.toThrow("too long");
    expect(await a.ask({ ...count, files: [], not: [] })).toBe(n);
    a.close();
    short.close();
  });

  it("its limits come from the memory the server sees (DT-07)", () => {
    const MB = 1024 * 1024;
    expect(limitsFrom(2048 * MB)).toEqual({ duck: 256 * MB, process: 384 * MB });
    expect(limitsFrom(4096 * MB).duck).toBe(512 * MB);
    expect(limitsFrom(64 * 1024 * MB).duck).toBe(1024 * MB);
  });
});
