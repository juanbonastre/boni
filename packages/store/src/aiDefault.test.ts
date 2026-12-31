/** The level of the models for all the collections (D-134): who follows it, and that nothing opens by itself. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ancestors, label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { type AiLevel, levelRank, type OpMeta, openUserStore, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const hand: OpMeta = { actor: "user", device: "portatil" };
const type = (id: string, parent?: string): TypeDef => ({
  id: `t_${id}`,
  key: id,
  name: id,
  ...(parent ? { parent: `t_${parent}` } : {}),
  fields: parent ? [] : [{ id: "f_t", key: "t", name: "Título", type: "text", label: OWNER }],
  titleField: "f_t",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const open: UserStore[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function start(file = ":memory:") {
  let at = 1_000;
  const s = openUserStore(file, { now: () => ++at });
  open.push(s);
  return s;
}
const add = (s: UserStore, id: string, parent?: string) =>
  s.applySchema({ op: "create_type", type: type(id, parent) }, hand);
const move = (s: UserStore, id: string, parent: string | null) =>
  s.applySchema({ op: "set_parent", type: `t_${id}`, parent: parent && `t_${parent}` }, hand);
const level = (s: UserStore, id: string) => s.aiAccess()[`t_${id}`] ?? "visible";
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
};

describe("the level for all the collections (D-134)", () => {
  it("never chosen, every collection is as it was; chosen, only those with none of their own follow it", () => {
    const s = start();
    for (const id of ["libre", "elegida", "cerrada"]) add(s, id);
    s.setAiAccess("t_elegida", "visible", "p");
    s.setAiAccess("t_cerrada", "private", "p");
    expect(s.aiDefault()).toBe("visible");
    expect(s.aiAccess()).toEqual({ t_elegida: "visible", t_cerrada: "private" });

    s.setAiDefault("restricted");
    expect(s.aiAccess()).toEqual({
      t_libre: "restricted",
      t_elegida: "visible",
      t_cerrada: "private",
    });
    expect(s.aiOwn()).toEqual({ t_elegida: "visible", t_cerrada: "private" });
    // A new one takes it, and is never seen open.
    add(s, "nueva");
    expect(level(s, "nueva")).toBe("restricted");

    // Lowered, it opens those that follow it and no other, and says which before.
    expect(s.aiOpens("opaque").sort()).toEqual(["t_libre", "t_nueva"]);
    s.setAiDefault("opaque");
    expect([level(s, "libre"), level(s, "nueva"), level(s, "cerrada")]).toEqual([
      "opaque",
      "opaque",
      "private",
    ]);
    s.setAiDefault("visible");
    expect(s.aiAccess()).toEqual({ t_elegida: "visible", t_cerrada: "private" });
  });

  it("«Privada» is no level for all, and one that is private follows the rest only with an unlock", () => {
    const s = start();
    add(s, "diario");
    expect(code(() => s.setAiDefault("private"))).toBe("invalid");
    s.setAiAccess("t_diario", "private", "p");
    expect(code(() => s.setAiAccess("t_diario", null, "p"))).toBe("locked");
    expect(level(s, "diario")).toBe("private");
    s.setAiAccess("t_diario", null, "p", { unlock: true });
    expect(s.aiOwn()).toEqual({});
    expect(level(s, "diario")).toBe("visible");
  });

  it("one inside another is at least as closed as its mother, and with none of its own goes by her", () => {
    const s = start();
    add(s, "madre");
    add(s, "hija", "madre");
    s.setAiAccess("t_hija", "visible", "p");
    s.setAiDefault("restricted");
    expect([level(s, "madre"), level(s, "hija")]).toEqual(["restricted", "restricted"]);
    s.setAiAccess("t_hija", null, "p");
    s.setAiAccess("t_madre", "visible", "p");
    expect([level(s, "madre"), level(s, "hija")]).toEqual(["visible", "visible"]);
    s.setAiAccess("t_madre", null, "p");
    expect([level(s, "madre"), level(s, "hija")]).toEqual(["restricted", "restricted"]);
  });

  it("moving a collection opens nothing: in to an open one, and out of one that follows the rest", () => {
    const s = start();
    for (const id of ["abierta", "suelta"]) add(s, id);
    s.setAiAccess("t_abierta", "visible", "p");
    s.setAiDefault("restricted");
    move(s, "suelta", "abierta");
    expect(level(s, "suelta")).toBe("restricted");
    // Out again, by hand or undone, as closed.
    move(s, "suelta", null);
    expect(level(s, "suelta")).toBe("restricted");

    add(s, "sigue");
    add(s, "dentro", "sigue");
    s.setAiAccess("t_dentro", "visible", "p");
    expect(level(s, "dentro")).toBe("restricted");
    move(s, "dentro", null);
    expect(level(s, "dentro")).toBe("restricted");

    // One that only followed goes on following: it takes no level of its own.
    add(s, "otra", "sigue");
    move(s, "otra", null);
    expect(s.aiOwn()).not.toHaveProperty("t_otra");
    expect(level(s, "otra")).toBe("restricted");
  });

  it("a server from before reads them as closed, and what it made or moved is closed on coming back", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-ai-all-"));
    dirs.push(dir);
    const file = join(dir, "boni.db");
    const s = start(file);
    for (const id of ["una", "otra", "madre"]) add(s, id);
    s.setAiAccess("t_madre", "visible", "p");
    s.setAiDefault("restricted");
    s.close();
    open.splice(0);
    const old = new DatabaseSync(file);
    expect(old.prepare("SELECT type, level FROM ai_access ORDER BY type").all()).toMatchObject([
      { type: "t_madre", level: "visible" },
      { type: "t_otra", level: "restricted" },
      { type: "t_una", level: "restricted" },
    ]);
    const put = (t: TypeDef) =>
      old
        .prepare(
          "INSERT INTO types (id, def) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def",
        )
        .run(t.id, JSON.stringify(t));
    put(type("suya"));
    put({ ...type("otra", "madre") });
    old.prepare("UPDATE ai_access SET level = 'opaque', by = 'movil' WHERE type = 't_una'").run();
    old.close();
    const again = start(file);
    expect(level(again, "suya")).toBe("restricted");
    expect(level(again, "otra")).toBe("restricted");
    // Chosen there, it is its own.
    expect(again.aiOwn()).toMatchObject({ t_una: "opaque" });
  });

  it("a zone stays closed whatever the level for all says after", () => {
    const s = start();
    add(s, "zona");
    s.setAiDefault("restricted");
    s.setZone("t_zona", "restricted", "import");
    s.setAiDefault("visible");
    expect(level(s, "zona")).toBe("restricted");
  });

  it("what was read before it closed counts as read open, from when it closed", () => {
    const s = start();
    add(s, "una");
    expect(s.aiClosedAt().get("t_una")).toBeUndefined();
    s.setAiDefault("restricted");
    const first = s.aiClosedAt().get("t_una") as number;
    s.setAiAccess("t_una", "visible", "p");
    s.setAiAccess("t_una", null, "p");
    expect(s.aiClosedAt().get("t_una")).toBeGreaterThan(first);
  });

  it("in 2,000 random changes, only what opens says so, and exactly what it said", () => {
    let seed = 380;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const s = start();
    const ids = Array.from({ length: 9 }, (_, i) => `c${i}`);
    for (const id of ids) add(s, id);
    const LEVELS: AiLevel[] = ["visible", "opaque", "restricted", "private"];
    let moved = 0;
    for (let i = 0; i < 2_000; i++) {
      const id = ids[rnd(ids.length)] as string;
      const before = ids.map((x) => levelRank(level(s, x)));
      const opened = () =>
        ids.filter((x, k) => levelRank(level(s, x)) < (before[k] as number)).map((x) => `t_${x}`);
      const what = rnd(4);
      if (what === 0) {
        const said = LEVELS[rnd(3)] as AiLevel;
        const will = s.aiOpens(said).sort();
        s.setAiDefault(said);
        expect(opened().sort()).toEqual(will);
      } else if (what === 1) {
        const parent = rnd(3) ? (ids[rnd(ids.length)] as string) : null;
        if (code(() => move(s, id, parent)) === "ok") moved++;
        expect(opened()).toEqual([]);
      } else {
        const said = rnd(3) ? (LEVELS[rnd(4)] as AiLevel) : null;
        s.setAiAccess(`t_${id}`, said, "p", { unlock: true });
      }
      const { types } = s.schema();
      const own = s.aiOwn();
      const all = s.aiAccess();
      for (const x of Object.keys(types).filter((x) => x.startsWith("t_c"))) {
        const line = [x, ...ancestors(s.schema(), x)];
        // The rule itself: the most closed of its own and its mothers', and the one for all at a top with none.
        const top = line.at(-1) as string;
        const want = Math.max(
          ...line.map((t) => levelRank(own[t])),
          top in own ? 0 : levelRank(s.aiDefault()),
        );
        expect(levelRank(all[x])).toBe(want);
      }
    }
    expect(moved).toBeGreaterThan(50);
  });

  it("what is moved, or left with none of its own, goes on closed since when it was, not since a mother closed long before", () => {
    const s = start();
    for (const id of ["madre", "suelta", "abierta", "propia"]) add(s, id);
    add(s, "hija", "madre");
    s.setAiAccess("t_madre", "restricted", "p");
    const mother = s.aiClosedAt().get("t_madre") as number;
    s.setAiDefault("restricted");
    s.setAiAccess("t_hija", "restricted", "p");
    const since = s.aiClosedAt();
    expect(since.get("t_suelta")).toBeGreaterThan(mother);
    move(s, "suelta", "madre");
    s.setAiAccess("t_hija", null, "p");
    expect(s.aiClosedAt().get("t_suelta")).toBe(since.get("t_suelta"));
    expect(s.aiClosedAt().get("t_hija")).toBe(since.get("t_hija"));
    // One open that goes into a closed one is closed since then.
    s.setAiAccess("t_abierta", "visible", "p");
    const before = s.aiClosedAt();
    expect(before.has("t_abierta")).toBe(false);
    move(s, "abierta", "madre");
    expect(s.aiClosedAt().get("t_abierta")).toBeGreaterThan(Math.max(...before.values()));
  });

  it("a more open level for all opens nothing it does not count: not one in the trash, nor a zone of the vault", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-ai-all-"));
    dirs.push(dir);
    const file = join(dir, "x.db");
    const s = start(file);
    for (const id of ["vista", "borrada", "zona"]) add(s, id);
    s.setAiDefault("restricted");
    s.applySchema({ op: "archive_type", type: "t_borrada", archived: true }, hand);
    // An older server found it closed and wrote no level of the zone's own.
    const old = new DatabaseSync(file);
    old.exec("INSERT INTO zones (type, zone, at, by) VALUES ('t_zona', 'restricted', 1, 'import')");
    old.close();
    expect(s.aiOpens("visible")).toEqual(["t_vista"]);
    s.setAiDefault("visible");
    s.applySchema({ op: "archive_type", type: "t_borrada", archived: false }, hand);
    expect([level(s, "vista"), level(s, "borrada"), level(s, "zona")]).toEqual([
      "visible",
      "restricted",
      "restricted",
    ]);
  });

  it("a level an older server let a device called «*» set is that collection's own", () => {
    const s = start();
    add(s, "b");
    s.setAiAccess("t_b", "private", "*");
    s.setAiDefault("opaque");
    s.setAiDefault("visible");
    expect(level(s, "b")).toBe("private");
  });

  it("one moved by another connection is as closed at every read", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-ai-all-"));
    dirs.push(dir);
    const a = start(join(dir, "x.db"));
    for (const id of ["madre", "d"]) add(a, id);
    a.setAiDefault("restricted");
    const b = start(join(dir, "x.db"));
    b.schema();
    move(a, "d", "madre");
    expect(level(b, "d")).toBe("restricted");
    move(a, "d", null);
    expect(level(b, "d")).toBe("restricted");
  });
});
