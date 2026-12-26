/**
 * Random lives of three devices and an automation over the real server (docs/datos.md §11.9): the network is cut at any
 * request, answers are lost, apps are closed, rows are moved and deleted and columns taken out and brought back. In a
 * slow one, the server has what an app gave up much later, and in any order; with windows, each app has another beside;
 * in a waiting one, what each app reads comes some steps later, over what it showed of its copy meanwhile (DT-52); in one
 * of phones left behind, the copy goes on with the page still there and what it shows is of before (DT-51).
 * At the end, with all of it sent, nothing written was lost or written over in silence, and every device has what the
 * server has.
 */
import { describe, expect, it } from "vitest";
import {
  type Any,
  type App,
  type Device,
  type Net,
  until,
  type World,
  world,
} from "./devices.test-util.ts";

/** The same life again from its number (mulberry32). */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What else a life has: a slow network, a window of its own beside each app's, answers that come steps later, or phones
 * whose copy the app brings with the page left behind (DT-51).
 */
type Kind = "slow" | "windows" | "waiting" | "behind" | null;
interface Life {
  w: World;
  kind: Kind;
  devices: Device[];
  /**
   * What was written: in which row, which column (the text's, `$body`), by whom. `said`: refused at once,
   * with him in front, so it need not be anywhere; but it took the place of what he had written there before.
   */
  wrote: { id: string; field: string; value: string; by: string; said?: boolean }[];
  /** What each device has had on its screen of each cell. */
  seen: Map<string, Set<string>>;
  /** The rows each one deleted. */
  gone: Set<string>;
  /** The devices where something was undone: what they wrote last is not what they left. */
  undid: Set<string>;
  /** The rows moved to the other collection, which has not every column. */
  moved: Set<string>;
  log: string[];
}

const COLUMNS = ["titulo", "lugar", "nota"];
/** Rows by their title, as any screen of them; what each device shows is what he has seen there. */
function look(l: Life) {
  for (const d of l.devices) {
    if (!d.app) continue;
    const windows = [d.state, ...(d.own ? [d.own.app.useStore.getState()] : [])];
    for (const r of windows.flatMap((s) => [
      ...(s.rows[l.w.T]?.rows ?? []),
      ...(s.row ? [s.row] : []),
    ]))
      for (const [f, v] of Object.entries(r.values)) {
        const at = `${d.name} ${r.id} ${f}`;
        const known = l.seen.get(at) ?? new Set();
        known.add(String(v));
        l.seen.set(at, known);
      }
  }
}

async function step(l: Life, rnd: () => number, n: number, words: readonly string[] | null) {
  const { w } = l;
  const pick = <X>(list: readonly X[]): X => list[Math.floor(rnd() * list.length)] as X;
  const word = () => (words ? pick(words) : `v${n}`);
  const f = (key: string) => w.F[key] as string;
  const d = pick(l.devices);
  const say = (what: string) => l.log.push(`${n} ${d.name} ${what}`);
  /** What reads from the server: in a waiting life, only until its copy had time to show. */
  const reading = (all: Promise<unknown>) =>
    l.kind === "waiting"
      ? Promise.race([all, new Promise((go) => setTimeout(go, 70))])
      : (all as Promise<unknown>);
  if (l.kind === "waiting" && rnd() < 0.5) {
    if (d.waiting) say("(what it read comes)");
    d.arrive();
    if (rnd() < 0.7)
      d.holds = (m, path) => m === "GET" && /api\/data\/(rows|types\/[^/]+\/rows)/.test(path);
  }
  if (!d.app) {
    say("opens");
    const opened = await d.open();
    await reading(opened.loadRows(w.T));
    return;
  }
  if (l.kind === "windows" && rnd() < 0.08) {
    say(`${d.own ? "closes" : "opens"} a window of its own`);
    if (d.own) d.own.close();
    else await (await d.openOwn(w.T)).loadRows(w.T);
    return;
  }
  if (l.kind === "behind" && rnd() < 0.2) {
    d.behind(true);
    const { net } = d;
    d.net = "up";
    say(`is left behind, and its copy is brought: ${await d.unseen()}`);
    d.net = net;
    d.behind(false);
    return;
  }
  if (l.kind === "slow" && d.slow && rnd() < 0.15) {
    say("(what it gave up gets there)");
    await d.deliver(Math.floor(rnd() * d.slow));
    return;
  }
  const inOwn = !!d.own && rnd() < 0.5;
  if (inOwn) say("in its own window:");
  const app = (inOwn ? d.own?.app : d.app) as App;
  const state = () => app.useStore.getState();
  /** The columns of the table as this device has it: no other can be written in. */
  const shown =
    state()
      .dataTypes?.find((x) => x.id === w.T)
      ?.fields.map((x) => x.id) ?? [];
  const columns = COLUMNS.map(f).filter((x) => shown.includes(x));
  const rows = state().rows[w.T]?.rows ?? [];
  const row = rows.length ? pick(rows) : null;
  const p = rnd();
  if (p < 0.2 || !row) {
    const title = word();
    const made = await app.addRow(w.T, { [f("titulo")]: title });
    say(`adds ${made?.id} ${title}`);
    if (made) l.wrote.push({ id: made.id, field: f("titulo"), value: title, by: d.name });
  } else if (p < 0.42) {
    if (!columns.length) return;
    const field = pick(columns);
    const value = word();
    say(`writes ${row.id} ${field} ${value}`);
    const type = w.store.get(row.id)?.entity.type;
    const his: Life["wrote"][number] = { id: row.id, field, value, by: d.name };
    l.wrote.push(his);
    await app.editRowValue(w.T, row.id, field, value);
    // With network, a column its collection of now has not is refused at once, with him in front: kept or not, he knows.
    const unfit = !!type && w.store.misfit(type, field, value, row.id) !== null;
    if (unfit && d.net !== "down" && !keeps(d, row.id, field, value)) l.wrote.pop();
    else if (unfit && d.net === "up") his.said = true;
  } else if (p < 0.55) {
    const value = word();
    await reading(app.openRow(w.T, row.id));
    // What is on the screen, not what is left in memory: gone on the server after its copy showed, the note is closed.
    const doc = app.editingDoc();
    const blocks = doc?.id === `row:${row.id}` ? doc.spec.blocks : undefined;
    if (!blocks) return void say(`cannot open ${row.id}`);
    say(`types in ${row.id} ${value}`);
    l.wrote.push({ id: row.id, field: "$body", value, by: d.name });
    const at = Math.floor(rnd() * (blocks.length + 1));
    const block = { id: `b${n}`, type: "text" as const, text: value };
    app.setPageBlocks([...blocks.slice(0, at), block, ...blocks.slice(at)]);
    await app.flushRowBody();
  } else if (p < 0.61) {
    say(`deletes ${row.id}`);
    l.gone.add(`${d.name} ${row.id}`);
    await app.deleteRows(w.T, [row.id], true);
  } else if (p < 0.64) {
    const undo = state().toast?.action;
    say(`${undo?.label ?? "nothing"} (toast)`);
    if (undo?.label === "Deshacer") {
      l.undid.add(d.name);
      undo.run();
    }
  } else if (p < 0.78) {
    const slow = l.kind === "slow";
    const nets = slow
      ? (["up", "up", "down", "late", "late", "cut"] as const)
      : (["up", "up", "down", "lost", "cut"] as const);
    const cut = slow ? (["up", "late", "lost"] as const) : (["up", "down", "lost"] as const);
    const net = pick<(typeof nets)[number]>(nets);
    say(net);
    d.net = net === "cut" ? () => pick<Net>(cut) : net;
    if (net === "up") d.tick();
  } else if (p < 0.83) {
    say("closes");
    d.close();
  } else if (p < 0.87) {
    say("reads");
    await reading(app.loadRows(w.T));
  } else if (p < 0.92) {
    const e = w.store.get(row.id);
    if (!e || e.entity.deleted !== undefined) return;
    const field = f(pick(COLUMNS));
    if (w.store.misfit(e.entity.type, field, "x", row.id) !== null) return;
    const value = word();
    say(`(the automation writes ${row.id} ${field} ${value})`);
    l.wrote.push({ id: row.id, field, value, by: "automation" });
    w.store.update(
      row.id,
      { [field]: { value, label: w.byAutomation } },
      { actor: "system", run: `r${n}`, by: "automation:a_ejemplo" },
    );
  } else if (p < 0.95) {
    say(`(moved ${row.id})`);
    l.moved.add(row.id);
    const to = w.store.get(row.id)?.entity.type === w.T ? "t_evento" : w.T;
    await w.call("PUT", `data/rows/${row.id}/type`, { type: to });
  } else if (p < 0.975) {
    const out = w.store.schema().types[w.T].fields.find((x: Any) => x.id === f("lugar")).archived;
    say(`(column ${out ? "back" : "out"})`);
    await w.call(
      out ? "POST" : "DELETE",
      `data/types/${w.T}/fields/${f("lugar")}${out ? "/restore" : ""}`,
      out ? {} : undefined,
    );
  } else {
    const gone = w.store.get(row.id)?.entity.deleted !== undefined;
    say(`(${gone ? "restores" : "deletes"} ${row.id} elsewhere)`);
    await w.call(gone ? "POST" : "DELETE", `data/rows/${row.id}${gone ? "/restore" : ""}`);
  }
}

/** All that a device keeps of what was written on it and is not on the server. */
const keptBy = (d: Device) =>
  JSON.stringify([
    d.waits(),
    d.app ? d.state.held : [],
    d.own?.app.useStore.getState().held,
    d.files.get("held-cells.json"),
  ]);
/** The device keeps this very value, waiting to be sent or for him to decide; the same word may wait in another row. */
const keeps = (d: Device, id: string, field: string, value: string) =>
  d.waits().some((x) => x.id === id && x.values?.[field] === value) ||
  [...(d.app ? d.state.held : []), ...(d.own?.app.useStore.getState().held ?? [])].some(
    (h: Any) => h.id === id && h.field === field && h.typed === value,
  );
/** Every device with network and all that can go, gone. */
async function settle(l: Life) {
  const { w } = l;
  for (const d of l.devices) {
    d.arrive();
    d.net = "up";
    if (!d.app) await d.open();
    d.tick();
  }
  const waits = (d: Device) =>
    d.waits().filter((x, _, all) => {
      if (x.gone || x.why || all.some((y) => y.gone && y.path === x.path)) return false;
      // A closed window's cell waits while he has not decided about another of its column (D-83).
      const of = d.state.held.filter((h) => h.kind === "cell").map((h) => JSON.stringify(h));
      const its = Object.keys(x.values ?? {});
      return !of.some((h) => h.includes(x.id) && its.some((c) => h.includes(c)));
    });
  await until(() => {
    for (const d of l.devices) {
      if (d.state.lost || waits(d).length) d.tick();
      expect([d.name, d.state.lost, waits(d)]).toEqual([d.name, false, []]);
    }
  });
  // What was given up and is still on its way finds all of it there.
  for (const d of l.devices) await d.deliver();
  for (const d of l.devices) {
    await d.copied();
    await d.app?.loadRows(w.T);
  }
}

function check(l: Life, words: boolean) {
  const { w } = l;
  const asked = JSON.stringify([
    ...w.store.journal.proposals("pending"),
    ...w.store.journal.decidedOf("records.take_other", 0, 1000),
  ]);
  const kept = l.devices.map(keptBy).join();
  for (const [i, x] of l.wrote.entries()) {
    if (x.said) continue;
    // Written again by the same one before it went: it is that one's to replace.
    const again = (y: Life["wrote"][number]) =>
      y.id === x.id && y.field === x.field && y.by === x.by && x.field !== "$body";
    if (l.wrote.slice(i + 1).some(again)) continue;
    // He deleted the row there himself, before that had gone: what the trash has no place for goes with it.
    const trashed = w.store.get(x.id)?.entity.deleted !== undefined || !w.store.madeWith(x.id);
    if (trashed && l.gone.has(`${x.by} ${x.id}`)) continue;
    const all = w.store.putSince(x.id, x.field, () => false) as Any[];
    const texts = all.map((p) => String(p.now ?? ""));
    const there =
      texts.some((t) => (x.field === "$body" ? t.includes(x.value) : t === x.value)) ||
      kept.includes(x.value) ||
      asked.includes(x.value);
    if (!there) throw new Error(`lost: ${JSON.stringify(x)}`);
    if (x.field !== "$body" || words) continue;
    // A paragraph nobody took out is in the note as it is now, once.
    const e = w.store.get(x.id)?.entity;
    const now = (e?.body ?? "").split(/\n+/).filter((t: string) => t === x.value).length;
    if (now !== 1 && !kept.includes(x.value)) throw new Error(`${now} times: ${JSON.stringify(x)}`);
  }
  // With nobody else writing there, it is what he left: his own earlier words are no one else's.
  for (const [i, x] of l.wrote.entries()) {
    const its = l.wrote.filter((y) => y.id === x.id && y.field === x.field);
    if (x.said || x.field === "$body" || l.wrote.lastIndexOf(its.at(-1) ?? x) !== i) continue;
    if (
      its.some((y) => y.by !== x.by) ||
      l.undid.has(x.by) ||
      l.moved.has(x.id) ||
      // Written in one of its windows over what the other had not shown yet: the Bandeja has it.
      (l.kind === "windows" && asked.includes(x.value)) ||
      kept.includes(x.value)
    )
      continue;
    const e = w.store.get(x.id)?.entity;
    if (!e || e.deleted !== undefined) continue;
    const now = String(e.values[x.field] ?? "");
    if (now !== x.value) throw new Error(`${now} is there, and he left: ${JSON.stringify(x)}`);
  }
  // Nobody wrote over what another had written without having seen it.
  for (const id of new Set(l.wrote.map((x) => x.id)))
    for (const field of COLUMNS.map((k) => w.F[k] as string))
      for (const p of w.store.putSince(id, field, () => false) as Any[]) {
        const who = /^user:(\w+)$/.exec(p.by.by)?.[1];
        if (!who || who === "otro" || p.was === null || p.was === undefined) continue;
        const was = String(p.was);
        const its = l.wrote.some((x) => x.id === id && x.value === was && x.by === who);
        if (its || l.seen.get(`${who} ${id} ${field}`)?.has(was) || asked.includes(was)) continue;
        throw new Error(`${who} wrote ${p.now} over ${was}, never seen there (${id} ${field})`);
      }
  // Every device shows what the server has.
  const rows = w.store
    .list(w.T)
    .map((e: Any) => [e.entity.id, e.entity.values])
    .toSorted((a: Any, b: Any) => (a[0] < b[0] ? -1 : 1));
  const clean = (values: Any) =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([k, v]) => v !== null && v !== "" && COLUMNS.includes(k.slice(2)))
        .toSorted(),
    );
  for (const d of l.devices) {
    const its = (d.state.rows[w.T]?.rows ?? []).map((r) => [r.id, r.values] as [string, Any]);
    const gone = new Set(d.state.held.filter((h) => h.kind === "row").map((h) => h.id));
    const why = new Set(d.waits().map((x) => x.id));
    const of = (list: [string, Any][]) =>
      list
        .filter(([id]) => !gone.has(id) && !why.has(id))
        .map(([id, v]) => [id, clean(v)])
        .toSorted((a: Any, b: Any) => (a[0] < b[0] ? -1 : 1));
    expect([d.name, of(its)]).toEqual([d.name, of(rows)]);
  }
}

async function live(
  seed: number,
  steps: number,
  words: readonly string[] | null,
  kind: Kind = null,
) {
  const w = await world();
  const l: Life = {
    w,
    kind,
    devices: ["portatil", "movil", "tableta"].map((n) => w.device(n)),
    wrote: [],
    seen: new Map(),
    gone: new Set(),
    undid: new Set(),
    moved: new Set(),
    log: [],
  };
  const rnd = dice(seed);
  try {
    for (const d of l.devices) {
      d.phone = kind === "behind";
      await d.open();
      await d.copied();
      await d.app?.loadRows(w.T);
    }
    for (let n = 1; n <= steps; n++) {
      await step(l, rnd, n, words);
      look(l);
    }
    await settle(l);
    check(l, !!words);
  } catch (e) {
    throw new Error(`life ${seed}: ${(e as Error).message}\n${l.log.join("\n")}`);
  } finally {
    await w.end();
  }
}

const more = Number(process.env.BONI_LIVES ?? 0);
const from = Number(process.env.BONI_LIVES_FROM ?? 1);
const seeds = Array.from({ length: more || 5 }, (_, i) => from + i);
describe("D-106 · random lives of three devices (docs/datos.md §11.9)", () => {
  it.each(seeds)(
    "DT-47 · DT-48 · DT-49 · nothing written is lost, nor written over in silence (%i)",
    (n) => live(n, 45, null),
  );
  it.each(seeds.slice(0, more || 2))("DT-48 · nor with words that are repeated (%i)", (n) =>
    live(n + 10_000, 45, ["pan", "leche", "sal"]),
  );
  it.each(seeds.slice(0, more || 3))(
    "DT-47 · DT-48 · nor when the server has what was given up later, and in any order (%i)",
    (n) => live(n, 45, null, "slow"),
  );
  it.each(seeds.slice(0, more || 2))(
    "DT-52 · nor when what is read comes over what the copy showed meanwhile (%i)",
    (n) => live(n, 45, null, "waiting"),
  );
  it.each(seeds.slice(0, more || 2))(
    "DT-51 · nor when a phone's copy is brought with its page left behind (%i)",
    (n) => live(n, 45, null, "behind"),
  );
  it.each(seeds.slice(0, more || 2))("DT-48 · nor with two windows of the same app (%i)", (n) =>
    live(n, 45, null, "windows"),
  );
});
