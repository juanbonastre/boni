const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const M = require("./mirror.cjs");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 30, 12);
const PART = 4 * 1024 * 1024;
const dayOf = (n) => new Date(NOW - n * DAY).toISOString().slice(0, 10);

test("T-26 · the shell's lengths of time are time.ts's", async () => {
  const { text } = await import("./scripts/time.mjs");
  assert.equal(fs.readFileSync(path.join(__dirname, "time.gen.cjs"), "utf8"), text);
});

test("D-115 · asked again after six hours, sooner what passes by itself, and never while it is off", () => {
  const s = { on: true, last: 0, failedAt: 0, error: "" };
  assert.equal(M.due(s, NOW), true);
  assert.equal(M.due({ ...s, on: false }, NOW), false);
  assert.equal(M.due({ ...s, last: NOW - 5 * HOUR }, NOW), false);
  assert.equal(M.due({ ...s, last: NOW - 6 * HOUR }, NOW), true);
  const failed = (error, ago) => M.due({ ...s, error, failedAt: NOW - ago }, NOW);
  assert.deepEqual([failed("offline", HOUR / 6), failed("no-space", HOUR / 6)], [true, false]);
  assert.equal(failed("no-space", HOUR), true);
  // Failed with the clock ahead: it does not wait for that day.
  assert.equal(failed("offline", -365 * DAY), true);
  // The server's disk rests twice what a part took it, and a minute at most.
  assert.deepEqual([1, 400, 90_000].map(M.pause), [50, 800, 60_000]);
});

test("D-115 · said after seven days without it, once a week, and only when Boni has had its time to try", () => {
  const s = { on: true, last: NOW - 8 * DAY, since: 0, told: 0 };
  assert.equal(M.staleDays(s, NOW - 3 * HOUR, NOW), 8);
  assert.equal(M.staleDays(s, NOW - HOUR, NOW), 0);
  assert.equal(M.staleDays({ ...s, told: NOW - DAY }, NOW - 3 * HOUR, NOW), 0);
  assert.equal(M.staleDays({ ...s, last: NOW - 6 * DAY }, NOW - 3 * HOUR, NOW), 0);
  assert.equal(M.staleDays({ ...s, on: false }, NOW - 3 * HOUR, NOW), 0);
  // Never brought: counted since it is on.
  assert.equal(M.staleDays({ ...s, last: 0, since: NOW - DAY }, NOW - 3 * HOUR, NOW), 0);
  assert.equal(M.staleDays({ ...s, last: 0, since: NOW - 9 * DAY }, NOW - 3 * HOUR, NOW), 9);
  // Asked today, and the server has given nothing newer than ten days ago.
  assert.equal(M.staleDays({ ...s, last: NOW, day: dayOf(10) }, NOW - 3 * HOUR, NOW), 9);
});

const MB = 1024 * 1024;
test("D-115 · what goes: daily ones past the last fourteen, never one far bigger than the newest", () => {
  const daily = (n, size = 2 * MB) => ({ name: `user-1-${dayOf(n)}.db.sealed`, size });
  const sixteen = Array.from({ length: 16 }, (_, n) => daily(n));
  const old = [daily(14).name, daily(15).name];
  assert.deepEqual(M.toDrop(sixteen, new Set(), NOW), { drop: old, held: 0 });
  // The account was emptied (643 KB is one with nothing in it): the ones of before stay, a small account's too.
  for (const size of [2 * MB, 0.8 * MB]) {
    const emptied = sixteen.map((c, n) => ({ ...c, size: n < 14 ? 643 * 1024 : size }));
    assert.deepEqual(M.toDrop(emptied, new Set(), NOW), { drop: [], held: 2 });
  }
  // Fourteen that lack files do not push out the ones that have them all, and are not kept for ever either.
  const lacking = Array.from({ length: 40 }, (_, n) => ({ ...daily(n), full: n >= 20 }));
  assert.deepEqual(
    M.toDrop(lacking, new Set(), NOW).drop,
    lacking.filter((_, n) => (n >= 14 && n < 20) || n >= 34).map((c) => c.name),
  );
  // Made before a change of the data: while the server has it, and thirty days, whatever this computer's clock says.
  const before = (n, size = MB) => ({ name: `user-1-before-facts-${dayOf(n)}.db.sealed`, size });
  const list = [daily(0), before(20), before(40), before(41)];
  for (const now of [NOW, NOW + 365 * DAY])
    assert.deepEqual(M.toDrop(list, new Set([before(40).name]), now).drop, [before(41).name]);
  assert.deepEqual(M.toDrop([before(41)], new Set(), NOW).drop, []);
  assert.deepEqual(M.toDrop([daily(0), before(41, 9 * MB)], new Set(), NOW), { drop: [], held: 1 });
});

test("D-115 · a name of the server's that is not a copy's never becomes a path here", () => {
  const f = (name) => ({ name, size: 1, made: 1 });
  const list = { id: "0123456789abcdef", copies: [], system: [], files: [] };
  const ok = `user-1-files/${"a".repeat(64)}`;
  const read = M.readList({
    ...list,
    files: [f(ok), f("user-1-files/../../x"), f("/etc/passwd"), { ...f(ok), size: -1 }],
    system: [f("boni-calendar-2026-12-30.db"), f("boni-calendar-2026-12-30.db.sealed")],
    copies: [
      { ...f("user-1-2026-12-30.db.sealed"), state: "whole", list: f("../../x.files") },
      { ...f("../user-1-2026-12-30.db.sealed"), state: "whole", list: null },
    ],
  });
  assert.deepEqual(read, {
    ...list,
    files: [f(ok)],
    system: [f("boni-calendar-2026-12-30.db.sealed")],
    keeps: true,
  });
  for (const bad of [null, {}, { ...list, id: "../x" }, { ...list, files: null }])
    assert.equal(M.readList(bad), null);
});

/** A server's folder of copies, invented: what it has by name, and how it answers. */
function server() {
  const has = new Map(); // name -> { bytes, made }
  const states = new Map();
  const asked = [];
  const s = { id: "0123456789abcdef", has, states, asked, broken: null };
  const hex = (n) => createHash("sha256").update(`file ${n}`).digest("hex");
  s.file = (n) => `user-1-files/${hex(n)}`;
  const put = (name, bytes, made = NOW - DAY) => has.set(name, { bytes: Buffer.from(bytes), made });
  s.put = put;
  /** The copy of `n` days ago, which names those files. */
  s.day = (n, files, size = 2000) => {
    const name = `user-1-${dayOf(n)}.db.sealed`;
    put(name, Buffer.alloc(size, n + 1), NOW - n * DAY);
    put(`${name}.files`, files.map(hex).join("\n"), NOW - n * DAY);
    for (const f of files) if (!has.has(s.file(f))) put(s.file(f), Buffer.alloc(500, f));
    put(`boni-calendar-${dayOf(n)}.db.sealed`, `system ${n}`, NOW - n * DAY);
    states.set(name, "whole");
    return name;
  };
  s.fetch = async (href) => {
    const url = new URL(href);
    const name = url.searchParams.get("name");
    asked.push(name ?? "list");
    const answer = s.broken?.(name, Number(url.searchParams.get("from")));
    if (answer) return answer;
    const out = (n) => ({ name: n, size: has.get(n).bytes.length, made: has.get(n).made });
    if (!name) {
      const names = [...has.keys()];
      return Response.json({
        id: s.id,
        copies: names
          .filter((n) => /^user-1-.*sealed$/.test(n))
          .map((n) => ({ ...out(n), state: states.get(n), list: out(`${n}.files`) })),
        system: names.filter((n) => n.startsWith("boni-")).map(out),
        files: names.filter((n) => n.includes("/")).map(out),
        ...(s.keeps === undefined ? {} : { keeps: s.keeps }),
      });
    }
    const f = has.get(name);
    if (!f) return new Response("", { status: 404 });
    const from = Number(url.searchParams.get("from"));
    const bytes = f.bytes.subarray(from, from + PART);
    return new Response(bytes, {
      headers: {
        "x-boni-size": String(f.bytes.length),
        "x-boni-made": String(f.made),
        "x-boni-sha256": createHash("sha256").update(bytes).digest("hex"),
      },
    });
  };
  return s;
}

/** The desktop's part over it, with a folder of its own. */
function desktop(t, s, more = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "boni-mirror-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // Something beside it, or an empty folder is taken for a disk that is not there.
  fs.writeFileSync(path.join(root, "algo.txt"), "");
  const d = {
    dir: path.join(root, "copias"),
    now: NOW,
    slept: [],
    told: [],
    who: { serverUrl: "http://boni.example", token: "t" },
  };
  d.state = M.cleanState({ dir: d.dir });
  d.home = () => path.join(d.dir, `servidor-${s.id}`);
  /** Boni opened: what is kept in the settings is all it knows. */
  d.open = () => {
    d.mirror = M.createMirror({
      fetch: s.fetch,
      target: () => d.who,
      state: () => d.state,
      keep: (p) => {
        d.state = M.cleanState({ ...d.state, ...p });
      },
      changed: () => undefined,
      tell: (n) => d.told.push(n),
      log: () => undefined,
      now: () => d.now,
      sleep: async (ms) => void d.slept.push(ms),
      metered: async () => false,
      spare: 0,
      ...more,
    });
  };
  d.open();
  /** Every file here under its server's folder, by name. */
  d.files = () => {
    const out = {};
    const walk = (folder, at) => {
      if (!fs.existsSync(folder)) return;
      for (const e of fs.readdirSync(folder, { withFileTypes: true }))
        if (e.isDirectory()) walk(path.join(folder, e.name), `${at}${e.name}/`);
        else out[at + e.name] = fs.readFileSync(path.join(folder, e.name));
    };
    walk(d.home(), "");
    return out;
  };
  return d;
}
const whole = (d, s) => {
  const here = d.files();
  assert.deepEqual(Object.keys(here).sort(), [...s.has.keys()].sort());
  for (const [n, b] of Object.entries(here)) assert.ok(b.equals(s.has.get(n).bytes), n);
};

test("D-115 · brings everything once, then only what is new, for the owner's eyes only", async (t) => {
  const s = server();
  s.day(1, [1, 2]);
  s.day(2, [1]);
  const d = desktop(t, s);
  await d.mirror.run(false);
  whole(d, s);
  assert.equal(d.state.error, "");
  assert.deepEqual([d.state.last, d.state.day], [NOW, dayOf(1)]);
  assert.equal(
    d.state.bytes,
    [...s.has.values()].reduce((n, f) => n + f.bytes.length, 0),
  );
  assert.equal(fs.statSync(d.home()).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(d.home(), s.file(1))).mode & 0o777, 0o600);
  // Nothing new: the list alone.
  s.asked.length = 0;
  await d.mirror.run(false);
  assert.deepEqual(s.asked, ["list"]);
  // The next day's: its own files and the attachment it added, never the shared ones again.
  const name = s.day(0, [1, 2, 3]);
  s.asked.length = 0;
  await d.mirror.run(false);
  whole(d, s);
  assert.deepEqual(
    s.asked.sort(),
    [`boni-calendar-${dayOf(0)}.db.sealed`, "list", name, `${name}.files`, s.file(3)].sort(),
  );
});

test("D-115 · cut half way, it goes on where it was, and nothing half brought has a copy's name", async (t) => {
  const s = server();
  const name = s.day(0, [1], 3 * PART + 7);
  const d = desktop(t, s);
  s.broken = (n, from) => {
    if (n === name && from === 2 * PART) throw new TypeError("the network went");
  };
  await d.mirror.run(false);
  assert.equal(d.state.error, "offline");
  assert.equal(d.state.last, 0);
  assert.ok(!(name in d.files()));
  assert.ok(Object.keys(d.files()).some((n) => n.endsWith(".partial")));
  assert.ok(d.slept.length > 2 && d.slept.every((ms) => ms >= 50));
  s.broken = null;
  s.asked.length = 0;
  // Boni closed and opened in between.
  d.open();
  await d.mirror.run(false);
  whole(d, s);
  // The first part, which was already on the disk, is not asked for again.
  assert.equal(s.asked.filter((n) => n === name).length, 3);
});

test("D-115 · a request that never answers, or an answer cut in its middle, is no connection", async (t) => {
  const s = server();
  s.day(0, [1]);
  const d = desktop(t, s, {
    patience: 20,
    fetch: (href, { signal }) =>
      new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason))),
  });
  await d.mirror.run(false);
  assert.equal(d.state.error, "offline");
  const half = desktop(t, s);
  for (const at of ["list", "part"]) {
    s.broken = (n) =>
      (n ? "part" : "list") === at
        ? new Response(new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) }))
        : null;
    await half.mirror.run(false);
    assert.equal(half.state.error, "offline", at);
  }
});

test("D-115 · bytes that are not those the server read, or of another copy, are not kept", async (t) => {
  const s = server();
  const name = s.day(1, [1]);
  const d = desktop(t, s);
  await d.mirror.run(false);
  const good = d.files()[name];
  // Made again that day, and it arrives damaged.
  s.put(name, Buffer.alloc(2000, 77), NOW);
  const said = (made, sha) =>
    new Response(Buffer.alloc(2000, 78), {
      headers: { "x-boni-size": "2000", "x-boni-made": String(made), "x-boni-sha256": sha },
    });
  const sha = createHash("sha256").update(Buffer.alloc(2000, 78)).digest("hex");
  for (const [answer, error] of [
    [() => said(NOW, "0".repeat(64)), "offline"],
    [() => said(NOW + 5000, sha), "changed"],
    [() => new Response("", { status: 404 }), "changed"],
    [() => new Response("", { status: 500 }), "server"],
  ]) {
    s.broken = (n) => (n === name ? answer() : null);
    await d.mirror.run(false);
    assert.equal(d.state.error, error);
    assert.ok(d.files()[name].equals(good));
  }
  s.broken = null;
  await d.mirror.run(false);
  whole(d, s);
});

test("D-115 · a damaged copy, or one that lacks files, never takes the place of the one here", async (t) => {
  const s = server();
  const name = s.day(1, [1]);
  const d = desktop(t, s);
  await d.mirror.run(false);
  const good = d.files()[name];
  for (const state of ["damaged", "incomplete", null]) {
    s.put(name, Buffer.alloc(1500, 9), NOW);
    s.states.set(name, state);
    await d.mirror.run(false);
    assert.ok(d.files()[name].equals(good), String(state));
    // Not opened yet by the server: it is not up to date until it says how it came out.
    assert.equal(
      d.state.error,
      { damaged: "damaged", incomplete: "", null: "not-ready" }[String(state)],
    );
  }
});

test("D-115 · a file damaged on the server never takes the place of the one here, which every day shares", async (t) => {
  const s = server();
  const name = s.day(1, [1, 2]);
  const d = desktop(t, s);
  await d.mirror.run(false);
  const good = d.files();
  s.put(s.file(1), Buffer.alloc(100, 9), NOW);
  // Copied again as it was: nothing to bring.
  s.put(s.file(2), good[s.file(2)], NOW);
  // And its list, of the same copy, came out empty.
  s.put(`${name}.files`, "", NOW);
  s.asked.length = 0;
  await d.mirror.run(false);
  assert.deepEqual(s.asked, ["list"]);
  assert.deepEqual(d.files(), good);
  // It was the first to come that was cut: the whole one takes its place.
  const other = desktop(t, s);
  s.put(`${name}.files`, good[`${name}.files`], NOW);
  await other.mirror.run(false);
  s.put(s.file(1), good[s.file(1)], NOW + 5000);
  await other.mirror.run(false);
  assert.ok(other.files()[s.file(1)].equals(good[s.file(1)]));
});

test("D-115 · a copy made again the same day: with its list or not at all, and not one of an emptied account", async (t) => {
  const s = server();
  const name = s.day(1, [1, 2], 2 * MB);
  const d = desktop(t, s);
  await d.mirror.run(false);
  const good = d.files();
  // Made again without the second file; cut between its list and it, and then damaged there.
  s.has.delete(s.file(2));
  s.day(1, [1, 3], 2 * MB + 1);
  s.broken = (n) => {
    if (n === name) throw new TypeError("the network went");
  };
  await d.mirror.run(false);
  s.broken = null;
  s.states.set(name, "damaged");
  await d.mirror.run(false);
  for (const n of [name, `${name}.files`, s.file(1), s.file(2)])
    assert.ok(d.files()[n]?.equals(good[n]), n);
  s.states.set(name, "whole");
  await d.mirror.run(false);
  whole(d, s);
  // Cut just after it came, before its list took its place: the next round puts it there.
  const list = path.join(d.home(), `${name}.files`);
  fs.copyFileSync(list, `${list}.next`);
  fs.utimesSync(`${list}.next`, new Date(), fs.statSync(list).mtime);
  fs.writeFileSync(list, good[`${name}.files`]);
  await d.mirror.run(false);
  whole(d, s);
  // The server lost the account's store that day and made its copy again, of nothing.
  const full = d.files();
  s.has.clear();
  s.day(1, [], 1000);
  await d.mirror.run(false);
  for (const n of [name, `${name}.files`, s.file(1), s.file(3)])
    assert.ok(d.files()[n]?.equals(full[n]), n);
  assert.equal(d.state.held, 1);
});

test("DT-54 · an account that does not keep the server has its copies whole without system.db's; its keeper waits for it", async (t) => {
  for (const [keeps, error] of [
    [false, ""],
    [true, "not-ready"],
  ]) {
    const s = server();
    s.keeps = keeps;
    const name = s.day(1, [1]);
    s.has.delete(`boni-calendar-${dayOf(1)}.db.sealed`);
    const d = desktop(t, s);
    await d.mirror.run(false);
    assert.equal(d.state.error, error);
    assert.equal(name in d.files(), !keeps);
  }
});

test("D-115 · a first time cut and a server started again: what came is not thrown away", async (t) => {
  const s = server();
  const name = s.day(1, [1, 2, 3]);
  const d = desktop(t, s);
  s.broken = (n) => {
    if (n === name) throw new TypeError("the network went");
  };
  await d.mirror.run(false);
  s.broken = null;
  // It has not opened its copies yet.
  s.states.set(name, null);
  await d.mirror.run(false);
  assert.equal(d.state.error, "not-ready");
  s.states.set(name, "whole");
  s.asked.length = 0;
  await d.mirror.run(false);
  whole(d, s);
  assert.ok(![1, 2, 3].some((n) => s.asked.includes(s.file(n))));
});

test("D-115 · what the server cannot give does not keep the rest from coming, and is said", async (t) => {
  const s = server();
  const last = s.day(1, [1, 2]);
  const before = s.day(2, [2, 3]);
  const d = desktop(t, s);
  s.broken = (n) => (n === s.file(1) ? new Response("", { status: 500 }) : null);
  await d.mirror.run(false);
  assert.deepEqual([d.state.error, d.state.last], ["server", 0]);
  const here = d.files();
  assert.ok(last in here && before in here && s.file(3) in here && !(s.file(1) in here));
  // The day it says is of one with everything.
  assert.equal(d.state.day, dayOf(2));
  s.broken = null;
  await d.mirror.run(false);
  whole(d, s);
  // All of it refused: a few are enough to leave it.
  const none = desktop(t, s);
  s.asked.length = 0;
  s.broken = (n) => (n ? new Response("", { status: 500 }) : null);
  await none.mirror.run(false);
  assert.equal(none.state.error, "server");
  assert.ok(s.asked.length < 9);
  // Files that no copy to be brought names do not count for the room.
  const small = desktop(t, s, { spare: 0 });
  s.broken = null;
  s.has.set(s.file(9), { bytes: { length: Number.MAX_SAFE_INTEGER }, made: NOW });
  await small.mirror.run(false);
  assert.equal(small.state.error, "");
});

test("D-115 · a server whose copies are damaged or that makes none is not «up to date»", async (t) => {
  const s = server();
  // The last fourteen damaged: the ones before them come.
  for (let n = 0; n < 20; n++) {
    const name = s.day(n, []);
    if (n < 14) s.states.set(name, "damaged");
  }
  const d = desktop(t, s);
  await d.mirror.run(false);
  assert.deepEqual([d.state.error, d.state.last, d.state.day], ["damaged", 0, dayOf(14)]);
  s.asked.length = 0;
  await d.mirror.run(false);
  assert.deepEqual(s.asked, ["list"]);
  const old = server();
  old.day(10, [1]);
  const e = desktop(t, old);
  await e.mirror.run(false);
  assert.deepEqual([e.state.error, e.state.last, e.state.day], ["no-new", 0, dayOf(10)]);
});

test("D-115 · a clock that was ahead stops neither the next try nor the notice", async (t) => {
  const s = server();
  s.day(0, [1]);
  s.broken = () => {
    throw new TypeError("no network");
  };
  const d = desktop(t, s);
  d.now = NOW + 365 * DAY;
  await d.mirror.look();
  assert.equal(d.state.error, "offline");
  d.now = NOW;
  for (let i = 0; i < 8 * 24 * 6; i++) {
    d.now += M.LOOK_MS;
    await d.mirror.look();
  }
  assert.deepEqual(d.told, [7]);
  s.broken = null;
  d.now += M.LOOK_MS;
  await d.mirror.look();
  assert.ok(s.file(1) in d.files());
});

test("D-115 · another account on this computer: what is said and when it is asked are its own", async (t) => {
  const s = server();
  s.day(0, [1]);
  const d = desktop(t, s);
  d.who.who = "ejemplo";
  await d.mirror.look();
  assert.equal(d.state.last, NOW);
  d.who = { ...d.who, token: "u", who: "otra" };
  s.broken = () => new Response("", { status: 503 });
  s.asked.length = 0;
  await d.mirror.look();
  assert.deepEqual([d.state.last, d.state.day, d.state.error], [0, "", "none"]);
  assert.deepEqual(s.asked, ["list"]);
});

test("D-115 · a server that lost its data, or another one, takes nothing away from here", async (t) => {
  const s = server();
  for (let n = 0; n < 16; n++) s.day(n + 20, [1, n + 2], 2 * MB);
  const d = desktop(t, s);
  await d.mirror.run(false);
  const full = d.files();
  // The last fourteen, with their files alone; the server keeps more, and they are not brought to be dropped.
  s.asked.length = 0;
  await d.mirror.run(false);
  assert.deepEqual(s.asked, ["list"]);
  const copies = (f) => Object.keys(f).filter((n) => /^user-1-.*sealed$/.test(n));
  assert.equal(copies(full).length, 14);
  assert.ok(s.file(15) in full && !(s.file(16) in full) && !(s.file(17) in full));
  assert.equal(Object.keys(full).filter((n) => n.startsWith("boni-")).length, 14);
  // Its store lost, it makes copies of an empty one for more than fourteen days, and has no other.
  s.has.clear();
  for (let n = 0; n < 15; n++) s.day(n, [], 100);
  await d.mirror.run(false);
  const after = d.files();
  for (const n of copies(full)) assert.ok(after[n]?.equals(full[n]), n);
  for (const f of [s.file(1), s.file(15)]) assert.ok(f in after);
  assert.equal(d.state.held, 14);
  // No copies at all, or another account's data: nothing here changes.
  s.has.clear();
  await d.mirror.run(false);
  assert.equal(d.state.error, "none");
  assert.deepEqual(Object.keys(d.files()).sort(), Object.keys(after).sort());
  const old = d.home();
  s.id = "fedcba9876543210";
  s.day(0, [4]);
  await d.mirror.run(false);
  whole(d, s);
  assert.equal(copies(Object.fromEntries(fs.readdirSync(old).map((n) => [n, 1]))).length, 28);
});

test("D-115 · no room, no disk or no session: said by its name, and what is here stays", async (t) => {
  const s = server();
  s.day(1, [1]);
  const full = desktop(t, s, { spare: Number.MAX_SAFE_INTEGER });
  await full.mirror.run(false);
  assert.equal(full.state.error, "no-space");
  assert.deepEqual(full.files(), {});
  const d = desktop(t, s);
  await d.mirror.run(false);
  const here = Object.keys(d.files());
  for (const [status, error] of [
    [401, "forbidden"],
    [403, "not-personal"],
    [429, "busy"],
    [404, "old-server"],
    [503, "none"],
    [500, "server"],
  ]) {
    s.broken = () => new Response("", { status });
    await d.mirror.run(false);
    assert.equal(d.state.error, error);
  }
  s.broken = () => new Response("<html>");
  await d.mirror.run(false);
  assert.equal(d.state.error, "server");
  assert.deepEqual(Object.keys(d.files()), here);
  // An external disk that is not there: its mount point is an empty folder.
  s.broken = null;
  const mount = fs.mkdtempSync(path.join(os.tmpdir(), "boni-mount-"));
  t.after(() => fs.rmSync(mount, { recursive: true, force: true }));
  d.state = { ...d.state, dir: path.join(mount, "Boni") };
  await d.mirror.run(false);
  assert.equal(d.state.error, "not-mounted");
  assert.deepEqual(fs.readdirSync(mount), []);
  // The folder is the mount point itself: copies were brought there, and it is empty. Asked by hand, they are again.
  d.state = { ...d.state, dir: mount, day: dayOf(1) };
  await d.mirror.run(false);
  assert.equal(d.state.error, "not-mounted");
  assert.deepEqual(fs.readdirSync(mount), []);
  await d.mirror.run(true);
  assert.equal(d.state.error, "");
});

test("D-115 · turned off or signed out half way, it stops and says no error", async (t) => {
  for (const change of [{ state: { on: false } }, { who: null }]) {
    const s = server();
    s.day(0, [1], 2 * PART);
    const d = desktop(t, s);
    s.broken = (n, from) => {
      if (from !== PART) return;
      if (change.state) d.state = { ...d.state, ...change.state };
      else d.who = null;
    };
    await d.mirror.run(false);
    assert.deepEqual([d.state.error, d.state.last, d.mirror.view().running], ["", 0, false]);
    s.asked.length = 0;
    await d.mirror.look();
    assert.deepEqual(s.asked, []);
  }
});

test("D-115 · a connection that costs waits, unless he asks for it", async (t) => {
  const s = server();
  s.day(0, [1]);
  const d = desktop(t, s, { metered: async () => true });
  await d.mirror.look();
  assert.deepEqual([d.state.error, s.asked.length], ["metered", 0]);
  await d.mirror.run(true);
  whole(d, s);
  // It begins to cost half way.
  let costs = false;
  const e = desktop(t, s, { metered: async () => costs });
  s.broken = (n) => {
    if (n !== s.file(1)) return;
    costs = true;
    e.now += M.LOOK_MS;
  };
  await e.mirror.run(false);
  assert.equal(e.state.error, "metered");
  assert.ok(
    s.file(1) in e.files() && !Object.keys(e.files()).some((n) => /^user-1-.*sealed$/.test(n)),
  );
});

test("D-115 · days without it are said with the app open, not on waking up, and not of a server that has none", async (t) => {
  const s = server();
  s.day(0, [1]);
  const d = desktop(t, s);
  const looks = async (hours) => {
    for (let i = 0; i < hours * 6; i++) {
      d.now += M.LOOK_MS;
      await d.mirror.look();
    }
  };
  await looks(1);
  s.broken = () => {
    throw new TypeError("no network");
  };
  // Nine days asleep: at first nothing; with two hours open and no way to bring it, once.
  d.now += 9 * DAY;
  await looks(1);
  assert.deepEqual(d.told, []);
  await looks(3);
  assert.deepEqual(d.told, [9]);
  s.broken = null;
  s.day(-9, [1]);
  await looks(1);
  assert.deepEqual([d.state.error, d.state.told], ["", 0]);
  s.broken = () => new Response("", { status: 404 });
  await looks(24 * 9);
  assert.deepEqual(d.told, [9]);
});
