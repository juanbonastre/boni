// The server's sealed copies kept on this computer too (task 359, D-115): while Boni is open it brings what the server has
// new (apps/server/src/copiesOut.ts), each file once and a part at a time, and drops the days that are too old here. They
// stay sealed: the key that opens them (secret.key) never comes. A copy cut short never takes the place of a whole one,
// and what goes is decided by what is whole here, never by what the server still has: a server that lost its data does not
// empty this folder. The request, the settings and the notice are main.cjs's.
const { createHash } = require("node:crypto");
const { execFile } = require("node:child_process");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { cleanDir, prepareDir } = require("./backup.cjs");
const { MS_MIN: MINUTE, MS_HOUR: HOUR, MS_DAY: DAY } = require("./time.gen.cjs");

const DEFAULT_DIR = path.join(os.homedir(), "Copias", "Boni servidor");
/** Daily copies kept here, whatever the server keeps. */
const KEEP = 14;
/** What is left free on this disk, always. */
const SPARE = 5 * 1024 ** 3;
/** The server's parts (copiesOut.ts `COPY_PART`). */
const PART = 4 * 1024 * 1024;

/** How often it is looked at whether something is due. */
const LOOK_MS = 10 * MINUTE;
const AGAIN_MS = 6 * HOUR;
/** After this many days without being brought up to date, it is said, and again every so many. */
const STALE_DAYS = 7;
/** Boni has to have been open this long without a stop for that: a computer just opened after a holiday has not tried yet. */
const TRIED_MS = 2 * HOUR;

// ---------- pure rules ----------
/** What passes by itself soon; the rest is tried again after an hour. */
const SOON = new Set(["offline", "changed", "not-ready", "metered", "busy"]);

/** Whether the server is to be asked now. */
function due(s, now) {
  if (!s.on) return false;
  if (s.failedAt)
    return now < s.failedAt || now - s.failedAt >= (SOON.has(s.error) ? LOOK_MS : HOUR);
  return !s.last || now - s.last >= AGAIN_MS || now < s.last;
}

/** When the newest copy here stopped being today's: its day's end, and never after it was last brought. */
const freshUntil = (s) => (s.day ? Math.min(s.last, Date.parse(s.day) + DAY) : s.last);

/**
 * Days without being up to date, when it is time to say so; 0 otherwise. A server that answers and has no newer copy to
 * give counts as well. `awake`: since when Boni is open without a stop.
 */
function staleDays(s, awake, now) {
  if (!s.on || now - awake < TRIED_MS) return 0;
  const days = Math.floor((now - Math.max(freshUntil(s), s.since)) / DAY);
  return days >= STALE_DAYS && now - s.told >= STALE_DAYS * DAY ? days : 0;
}

/** What was noted with the clock ahead, put back to now: it would stop the next try and the notice until that day comes. */
function backInTime(s, now) {
  const out = {};
  for (const k of ["last", "since"]) if (s[k] > now) out[k] = now;
  for (const k of ["told", "failedAt"]) if (s[k] > now) out[k] = 0;
  return Object.keys(out).length ? out : null;
}

const SYSTEM = /^boni-calendar-(\d{4}-\d{2}-\d{2})\.db\.sealed$/;
const COPY = /^user-\d{1,9}-(?:(before-[a-z0-9-]{1,40})-)?(\d{4}-\d{2}-\d{2})\.db\.sealed$/;
const FILE = /^user-\d{1,9}-files\/[0-9a-f]{64}$/;
const HOME = /^servidor-[0-9a-f]{16}$/;

const isFile = (f, name) =>
  f &&
  typeof f.name === "string" &&
  name.test(f.name) &&
  Number.isSafeInteger(f.size) &&
  f.size >= 0 &&
  Number.isSafeInteger(f.made) &&
  f.made > 0;

const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
/** The server's answer with only what it should have: a name is a path here. Null when it is not such an answer. */
function readList(raw) {
  if (!raw || !/^[0-9a-f]{16}$/.test(raw.id)) return null;
  const { id, copies, system, files } = raw;
  if (![copies, system, files].every(Array.isArray)) return null;
  return {
    id,
    copies: copies.filter(
      (c) => isFile(c, COPY) && c.list?.name === `${c.name}.files` && isFile(c.list, /./),
    ),
    system: system.filter((f) => isFile(f, SYSTEM)),
    files: files.filter((f) => isFile(f, FILE)),
    // Of an account that does not keep the server, there is no copy of system.db to wait for.
    keeps: raw.keeps !== false,
  };
}

const dayIn = (name) => /(\d{4}-\d{2}-\d{2})\.db\.sealed$/.exec(name)?.[1] ?? "";
const isDaily = (name) => COPY.test(name) && !COPY.exec(name)[1];

/** What an account with nothing in it takes sealed, more or less (measured: 643 KB), and a change too small to tell. */
const EMPTY = 640 * 1024;
const LITTLE = 64 * 1024;
const holds = (size) => Math.max(LITTLE, size - EMPTY);
/** The first has over twice what the second has: between them the account was emptied, or its server lost its store. */
const farBigger = (a, b) => holds(a.size) > 2 * holds(b.size);

/**
 * Of the copies here ({ name, size, full }; `full` false: it lacks files it names), those that go: daily ones past the
 * newest `keep`, counting apart those that are full, and one made before a change of the data once the server has none and
 * 30 days went by. One far bigger than the newest stays (`held`): it may be what is wanted back.
 */
function toDrop(here, listed, now, keep = KEEP) {
  const byDay = (a, b) => (dayIn(a.name) < dayIn(b.name) ? 1 : -1);
  const daily = here.filter((c) => isDaily(c.name)).sort(byDay);
  const full = daily.filter((c) => c.full !== false);
  const kept = new Set([...daily.slice(0, keep), ...full.slice(0, keep)]);
  // By the copies' own days too: this computer's clock may be ahead.
  const newest = daily.length ? Math.min(now, Date.parse(dayIn(daily[0].name))) : 0;
  const month = newest - 30 * DAY;
  const old = [
    ...daily.filter((c) => !kept.has(c)),
    ...here.filter(
      (c) =>
        COPY.exec(c.name)?.[1] &&
        !listed.has(c.name) &&
        daily.length &&
        Date.parse(dayIn(c.name)) < month,
    ),
  ];
  const held = old.filter((c) => farBigger(c, daily[0]));
  const system = here.filter((c) => SYSTEM.test(c.name)).sort(byDay);
  return {
    drop: [...old.filter((c) => !held.includes(c)), ...system.slice(keep)].map((c) => c.name),
    held: held.length,
  };
}

/** How long to leave the server's disk alone after a part that took `ms`: twice that, so a slow one is asked less. */
const pause = (ms) => Math.min(MINUTE, Math.max(50, 2 * ms));

/** Whether NetworkManager says the connection costs by what it carries (a phone's); a computer without it says nothing. */
const metered = () =>
  new Promise((done) =>
    execFile(
      "busctl",
      [
        "get-property",
        "org.freedesktop.NetworkManager",
        "/org/freedesktop/NetworkManager",
        "org.freedesktop.NetworkManager",
        "Metered",
      ],
      { timeout: 3000 },
      // 1, yes; 3, it guesses so.
      (e, out) => done(!e && /^u [13]\s*$/.test(String(out))),
    ),
  );

// ---------- the work ----------
const failed = (code) => Object.assign(new Error(code), { code, said: true });
/** The codes a person is told (i18n's `mirror.error.*`); anything else of the disk's is `disk`. */
const DISK = {
  ENOSPC: "no-space",
  EDQUOT: "no-space",
  EACCES: "not-writable",
  EROFS: "not-writable",
};
const codeOf = (e) => (e?.syscall ? (DISK[e.code] ?? "disk") : e?.said ? e.code : "server");
/** What a request to the server that got no answer, or half of one, fails with. */
const cut = () => {
  throw failed("offline");
};

const statOf = (file) => fsp.stat(file).catch(() => null);
/** The copy here is the server's: its size, and its instant, which was given to it (a USB disk keeps every other second). */
const same = (st, f) => Boolean(st) && st.size === f.size && Math.abs(st.mtimeMs - f.made) <= 2000;

/** Some disks (a network's) do not sync a folder: what is in it was synced already. */
async function syncDir(dir) {
  const d = await fsp.open(dir, "r").catch(() => null);
  await d?.sync().catch(() => undefined);
  await d?.close();
}

/** The files that a copy's list names, as they are called here. */
const namedIn = (copy, text) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((n) => `${copy.replace(/^(user-\d+)-.*/, "$1-files")}/${n}`);
const textOf = (file) => fsp.readFile(file, "utf8").catch(() => null);

/** The copies and the files in a server's folder here. Only one brought whole has a copy's name. */
async function lookIn(home) {
  const names = await fsp.readdir(home);
  const files = new Set();
  for (const n of names)
    if (/^user-\d+-files$/.test(n))
      for (const f of await fsp.readdir(path.join(home, n))) files.add(`${n}/${f}`);
  const copies = [];
  for (const name of names) {
    if (!COPY.test(name) && !SYSTEM.test(name)) continue;
    const size = (await statOf(path.join(home, name)))?.size ?? 0;
    const list = COPY.test(name) ? await textOf(path.join(home, `${name}.files`)) : "";
    const full = list !== null && namedIn(name, list).every((f) => files.has(f));
    copies.push({ name, size, full });
  }
  return { copies, files };
}

/** Files the server may refuse in a round before the round is left: one it cannot read does not keep the others from coming. */
const REFUSED = 5;
/** The server's newest copy of more days ago than these: it is not making them. */
const NO_NEW_DAYS = 3;

/**
 * Brings what is new into `dir`. `get(path)`: a request to the server with the account's session, or an error with its
 * code; `wanted()`: whether to go on, or an error; `progress(done, total)`; `had`: copies were brought there before. Gives
 * { id, day, bytes, held, error }, with the code of what keeps it from being up to date, or throws an error with one.
 */
async function bringAll({ dir, get, wanted, progress, now, sleep, had = false, spare = SPARE }) {
  const text = await (await get("api/backups")).text().catch(cut);
  const list = readList(parsed(text));
  if (!list) throw failed("server");
  if (!list.copies.length) throw failed("none");
  const missing = prepareDir(dir, 0);
  if (missing) throw failed(missing);
  // The folder is where a disk is mounted, and the disk is not there.
  if (had && !(await fsp.readdir(dir)).length) throw failed("not-mounted");
  // Its own folder for each server's data: another one never prunes nor mixes with what is here.
  const home = path.join(dir, `servidor-${list.id}`);
  await fsp.mkdir(home, { recursive: true, mode: 0o700 });

  const at = (f) => path.join(home, f.name);
  const partialOf = (f, to = at(f)) => `${to}.${f.size}-${f.made}.partial`;
  /**
   * A copy is brought when it is another. A file never changes under its name, which says what is in it: one here is
   * brought again only when it is shorter, and a damaged one of the server's never takes its place.
   */
  const lacks = async (f, to = at(f)) => {
    const st = await statOf(to);
    return FILE.test(f.name) ? !st || st.size < f.size : !same(st, f);
  };

  const listed = new Set(list.copies.map((c) => c.name));
  const before = (await lookIn(home)).copies;
  const newestFirst = [...list.copies].sort((a, b) => (dayIn(a.name) < dayIn(b.name) ? 1 : -1));
  const can = [];
  let guarded = 0;
  for (const c of newestFirst) {
    const here = await statOf(at(c));
    const other = here && !same(here, c);
    // One that lacks files never takes the place of the one here, which may have them all.
    if (c.state !== "whole" && !(c.state === "incomplete" && !other)) continue;
    // Nor one made that day after the account was emptied.
    if (other && farBigger(here, c)) guarded++;
    else can.push(c);
  }
  // One that would go as soon as it came (the server may keep more days) is not brought.
  const all = new Map(before.map((c) => [c.name, c]));
  for (const c of can) all.set(c.name, { name: c.name, size: c.size, full: c.state === "whole" });
  for (const f of list.system) all.set(f.name, f);
  const late = new Set(toDrop([...all.values()], listed, now()).drop);
  const good = can.filter((c) => !late.has(c.name));
  const system = list.system.filter((f) => !late.has(f.name));
  if (list.keeps && !list.system.length) throw failed("not-ready");

  let done = 0;
  let total = 0;
  const bring = async (f, to = at(f)) => {
    if (!(await lacks(f, to))) return;
    const partial = partialOf(f, to);
    await fsp.mkdir(path.dirname(partial), { recursive: true, mode: 0o700 });
    // Goes on where it was, but for the last part: a power cut may have left it without its bytes.
    const was = (await statOf(partial))?.size ?? 0;
    let from = Math.max(0, Math.floor(Math.min(was, f.size) / PART) - 1) * PART;
    const out = await fsp.open(partial, was ? "r+" : "w", 0o600);
    try {
      await out.truncate(from);
      done += from;
      while (from < f.size) {
        if (!(await wanted())) throw failed("stopped");
        const t0 = performance.now();
        const r = await get(`api/backups/part?name=${encodeURIComponent(f.name)}&from=${from}`);
        const said = (h) => r.headers.get(`x-boni-${h}`);
        const bytes = Buffer.from(await r.arrayBuffer().catch(cut));
        if (Number(said("size")) !== f.size || Number(said("made")) !== f.made)
          throw failed("changed");
        const whole = bytes.length === Math.min(PART, f.size - from);
        if (!whole || createHash("sha256").update(bytes).digest("hex") !== said("sha256"))
          throw failed("offline");
        for (let at = 0; at < bytes.length; )
          at += (await out.write(bytes, at, bytes.length - at, from + at)).bytesWritten;
        await out.sync();
        from += bytes.length;
        done += bytes.length;
        progress(done, total);
        await sleep(pause(performance.now() - t0));
      }
      if ((await out.stat()).size !== f.size) throw failed("disk");
      await out.utimes(new Date(), new Date(f.made));
      await out.sync();
    } finally {
      await out.close();
    }
    await fsp.rename(partial, to);
    await syncDir(path.dirname(partial));
  };
  let refused = 0;
  /** Brings it, or goes on without it when the server cannot give that one. */
  const tried = async (f, to) => {
    try {
      await bring(f, to);
      return true;
    } catch (e) {
      if (!e?.said || e.code !== "server" || ++refused > REFUSED) throw e;
      return false;
    }
  };
  const room = async (need) => {
    total += need;
    const disk = await fsp.statfs(home);
    if (need && disk.bavail * disk.bsize < need + spare) throw failed("no-space");
  };

  // First what is small: the lists, which say the files that are wanted.
  const lists = [];
  for (const c of good) {
    const own = at(c.list);
    const next = `${own}.next`;
    const here = await statOf(at(c));
    // The list of a copy made again waits beside until the copy comes: the one here goes on with its own.
    if (here && !same(here, c)) lists.push([c, next]);
    else {
      // Cut after that copy came and before its list took its place.
      if (here && same(await statOf(next), c.list)) await fsp.rename(next, own);
      if (!here || !(await statOf(own))) lists.push([c, own]);
    }
  }
  let small = 0;
  for (const f of system) if (await lacks(f)) small += f.size;
  for (const [c, to] of lists) if (await lacks(c.list, to)) small += c.list.size;
  await room(small);
  for (const f of system) await tried(f);
  const listOf = new Map(good.map((c) => [c, at(c.list)]));
  for (const [c, to] of lists) listOf.set(c, (await tried(c.list, to)) ? to : null);

  const files = new Map(list.files.map((f) => [f.name, f]));
  const wants = new Set();
  const plan = [];
  for (const c of good) {
    const file = listOf.get(c);
    const names = file && (await textOf(file));
    if (typeof names !== "string") continue;
    const its = [];
    for (const n of namedIn(c.name, names)) {
      const f = files.get(n);
      if (!f || !(await lacks(f))) continue;
      if (!wants.has(f)) its.push(f);
      wants.add(f);
    }
    if (await lacks(c)) wants.add(c);
    plan.push({ c, file, its });
  }

  // What an earlier round left half brought and is not wanted any more.
  const partials = new Set([...wants].map((f) => partialOf(f)));
  const folders = [home];
  for (const n of await fsp.readdir(home))
    if (/^user-\d+-files$/.test(n)) folders.push(path.join(home, n));
  let got = 0;
  for (const folder of folders)
    for (const n of await fsp.readdir(folder)) {
      if (!n.endsWith(".partial")) continue;
      const file = path.join(folder, n);
      if (partials.has(file)) got += (await statOf(file))?.size ?? 0;
      else await fsp.rm(file, { force: true });
    }
  let need = 0;
  for (const f of wants) need += f.size;
  await room(Math.max(0, need - got));
  total += Math.min(got, need);

  for (const { c, file, its } of plan) {
    // A copy gets its name here only after its list and every file of it that the server can give.
    for (const f of its) await tried(f);
    if ((await tried(c)) && file !== at(c.list)) {
      await fsp.rename(file, at(c.list));
      await syncDir(home);
    }
  }

  // Only now, with everything here, the old ones go.
  const here = (await lookIn(home)).copies;
  const { drop, held } = toDrop(here, listed, now());
  for (const name of drop) {
    await fsp.rm(path.join(home, name), { force: true });
    await fsp.rm(path.join(home, `${name}.files`), { force: true });
  }
  const left = here.filter((c) => !drop.includes(c.name));
  await dropFiles(
    home,
    left.map((c) => c.name).filter((n) => COPY.test(n)),
    files,
  );

  const daily = left.filter((c) => isDaily(c.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
  const newest = newestFirst.find((c) => isDaily(c.name));
  const behind = newest && !same(await statOf(at(newest)), newest);
  let error = "";
  if (refused) error = "server";
  else if (behind && newest.state === null) error = "not-ready";
  else if (behind && newest.state === "damaged") error = "damaged";
  else if (!newest || now() - Date.parse(dayIn(newest.name)) > (NO_NEW_DAYS + 1) * DAY)
    error = "no-new";
  return {
    id: list.id,
    day: dayIn((daily.find((c) => c.full) ?? daily[0])?.name ?? ""),
    bytes: await sizeOf(dir),
    held: held + guarded,
    error,
  };
}

/**
 * The files that no copy kept here names, nor the server has any more, go; none, when a copy has no list: it may name any
 * of them. One the server still has may be of a copy that is still coming.
 */
async function dropFiles(home, copies, served) {
  const kept = new Set();
  for (const c of copies) {
    const list = await textOf(path.join(home, `${c}.files`));
    if (list === null) return;
    for (const f of namedIn(c, list)) kept.add(f);
  }
  for (const folder of await fsp.readdir(home)) {
    if (!/^user-\d+-files$/.test(folder)) continue;
    for (const n of await fsp.readdir(path.join(home, folder))) {
      const name = `${folder}/${n}`;
      if (FILE.test(name) && !kept.has(name) && !served.has(name))
        await fsp.rm(path.join(home, name), { force: true });
    }
  }
  // A list whose copy is not here: it was brought and the copy went from the server before it could be.
  for (const n of await fsp.readdir(home)) {
    const copy = /^(.*\.sealed)\.files(?:\.next)?$/.exec(n)?.[1];
    if (copy && !copies.includes(copy)) await fsp.rm(path.join(home, n), { force: true });
  }
}

const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
/** What is kept of it in the settings, each value checked. On until the owner turns it off. */
function cleanState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    on: s.on !== false,
    who: typeof s.who === "string" ? s.who.slice(0, 400) : "",
    dir: cleanDir(s.dir) ?? DEFAULT_DIR,
    last: num(s.last),
    since: num(s.since),
    day: /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : "",
    bytes: num(s.bytes),
    held: num(s.held),
    error: typeof s.error === "string" ? s.error.slice(0, 40) : "",
    failedAt: num(s.failedAt),
    told: num(s.told),
  };
}

/** What every server's copies here take, in bytes. */
async function sizeOf(dir) {
  let sum = 0;
  const add = async (folder) => {
    for (const e of await fsp.readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, e.name);
      if (e.isDirectory()) await add(file);
      else if (e.isFile()) sum += (await statOf(file))?.size ?? 0;
    }
  };
  for (const n of await fsp.readdir(dir)) if (HOME.test(n)) await add(path.join(dir, n));
  return sum;
}

/**
 * When it is brought, and what is kept of how it went. `state()`: what `cleanState` gives; `keep` writes a patch of it;
 * `target()`: { serverUrl, token, who }, with `who` one for each server and account, or null with nobody in; `changed()`:
 * what the page shows is another; `tell(days)`: the notice.
 */
function createMirror(o) {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const isMetered = o.metered ?? metered;
  let running = false;
  let done = 0;
  let total = 0;
  let shown = 0;
  let awake = now();
  let looked = now();

  /** Another account says nothing of how it went for the one before; and a clock that was ahead does not count. */
  function settle(me) {
    const s = o.state();
    const t = now();
    const who = me.who ?? "";
    if (s.who !== who)
      o.keep({ who, last: 0, day: "", held: 0, error: "", failedAt: 0, told: 0, since: t });
    else {
      const back = backInTime(s, t);
      if (back || !s.since) o.keep({ ...(s.since ? {} : { since: t }), ...back });
    }
  }

  async function run(asked) {
    const me = o.target();
    if (running || !me || !o.state().on) return;
    settle(me);
    const { dir, day } = o.state();
    let looked = now();
    running = true;
    done = 0;
    total = 0;
    o.changed();
    const still = () => {
      const t = o.target();
      const s = o.state();
      return s.on && s.dir === dir && t?.token === me.token && t.serverUrl === me.serverUrl;
    };
    /** Whether to go on; a connection that began to cost since is found on the way. */
    const wanted = async () => {
      if (!asked && now() - looked >= LOOK_MS) {
        looked = now();
        if (await isMetered()) throw failed("metered");
      }
      return still();
    };
    try {
      if (!asked && (await isMetered())) throw failed("metered");
      const r = await bringAll({
        dir,
        now,
        sleep,
        spare: o.spare,
        wanted,
        // Asked by hand, an empty folder is filled again: he may have emptied it.
        had: !asked && Boolean(day),
        progress: (d, t) => {
          done = d;
          total = t;
          if (now() - shown < 5000) return;
          shown = now();
          o.changed();
        },
        get: async (p) => {
          let r;
          try {
            r = await o.fetch(new URL(p, `${me.serverUrl}/`).href, {
              headers: { Authorization: `Bearer ${me.token}`, "X-Boni-Client": "boni-desktop" },
              signal: AbortSignal.timeout(o.patience ?? 2 * MINUTE),
            });
          } catch {
            throw failed("offline");
          }
          if (r.status === 401) throw failed("forbidden");
          if (r.status === 403) throw failed("not-personal");
          if (r.status === 429) throw failed("busy");
          // A server from before this has no such route; a part that is gone is of a copy dropped meanwhile.
          if (r.status === 404) throw failed(p === "api/backups" ? "old-server" : "changed");
          if (r.status === 503) throw failed("none");
          if (!r.ok) throw failed("server");
          return r;
        },
      });
      running = false;
      const kept = { day: r.day, bytes: r.bytes, held: r.held };
      if (!still()) return;
      if (r.error) o.keep({ ...kept, error: r.error, failedAt: now() });
      else o.keep({ ...kept, last: now(), error: "", failedAt: 0, told: 0 });
      o.log(
        `copies of the server: up to ${r.day}, ${r.bytes} bytes${r.held ? `, ${r.held} held` : ""}${r.error ? ` (${r.error})` : ""}`,
      );
    } catch (e) {
      running = false;
      const code = codeOf(e);
      if (code !== "stopped" && still()) {
        o.log(`copies of the server: ${code}${e?.said ? "" : ` (${e?.message})`}`);
        // With a server that has none to give, nothing is late.
        const nothing = code === "old-server" || code === "none";
        o.keep({ error: code, failedAt: now(), ...(nothing ? { since: now() } : {}) });
      }
    } finally {
      running = false;
      o.changed();
    }
  }

  return {
    /** What the page shows besides what is kept. */
    view: () => ({ running, done, total }),
    run,
    /** Every `LOOK_MS`: brings what is due, and says when it is late. */
    async look() {
      const t = now();
      // The computer slept in between: it has not had its time to try.
      if (t - looked > 3 * LOOK_MS || t < looked) awake = t;
      looked = t;
      const me = o.target();
      if (!me) return;
      settle(me);
      if (due(o.state(), t)) await run(false);
      const days = running ? 0 : staleDays(o.state(), awake, now());
      if (!days) return;
      o.keep({ told: now() });
      o.tell(days);
    },
  };
}

module.exports = {
  DEFAULT_DIR,
  KEEP,
  cleanState,
  LOOK_MS,
  bringAll,
  createMirror,
  due,
  pause,
  readList,
  staleDays,
  toDrop,
};
