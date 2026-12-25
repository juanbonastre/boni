/** Who reaches what (access.ts, docs/datos.md §4.5): the actors, the one list of permissions, and the floor under every write. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { type ActorRow, actorOf } from "./access.ts";
import { LEVELS, type Level, least, reaches } from "./levels.ts";
import { MIGRATIONS } from "./migrations.ts";
import { AI_LEVELS, type OpMeta, openUserStore, StoreError, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const hand: OpMeta = { actor: "user", device: "portatil" };
const bot: OpMeta = { actor: "agent", device: "lector", by: "mcp:lector", run: "mcp-1" };
const BOT = "mcp:lector";
const AUTO = "automation:a1";

const type = (id: string, parent?: string): TypeDef => ({
  id: `t_${id}`,
  key: id,
  name: id,
  ...(parent ? { parent: `t_${parent}` } : {}),
  fields: parent
    ? []
    : [
        { id: "f_t", key: "t", name: "Título", type: "text", label: OWNER },
        {
          id: "f_s",
          key: "s",
          name: "Estado",
          type: "select",
          options: [{ id: "o1", name: "Uno", label: OWNER }],
          label: OWNER,
        },
      ],
  titleField: "f_t",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const w = (t: string) => ({ f_t: { value: t, label: OWNER } });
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
/** Two collections, one inside the other, and one apart. */
function seeded() {
  const s = start();
  for (const t of [type("madre"), type("hija", "madre"), type("otra")])
    s.applySchema({ op: "create_type", type: t }, hand);
  return s;
}
const inFile = () => {
  const d = mkdtempSync(path(tmpdir(), "boni-access-"));
  dirs.push(d);
  return path(d, "1.db");
};
const code = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    if (e instanceof StoreError) return e.code;
    throw e;
  }
};

describe("the actors", () => {
  it("DT-19: whoever makes a change has a row, and every change cites its own", () => {
    const s = seeded();
    const metas: OpMeta[] = [
      hand,
      bot,
      { actor: "connector" },
      { actor: "import" },
      { actor: "system" },
      { actor: "agent", run: "t1" },
      { actor: "agent", by: "extension:casa/ordenar", run: "ext-1" },
      { actor: "agent", by: "extension:casa/otra", run: "ext-2" },
    ];
    for (const m of metas) s.create("t_otra", w("x"), m);
    const rows = new Map(s.access.actors().map((a) => [a.id, a]));
    const cited = s.access.actorsOf(s.log().map((o) => o.seq));
    expect(cited.size).toBe(s.version());
    for (const id of cited.values()) expect([id, rows.has(id)]).toEqual([id, true]);
    expect([...rows.values()].map((a) => [a.id, a.kind, a.owner])).toEqual([
      ["agent", "assistant", "user"],
      ["connector", "connection", "user"],
      ["extension:casa", "extension", "user"],
      ["import", "system", "user"],
      [BOT, "assistant", "user"],
      ["system", "system", "user"],
      ["user", "person", null],
      ["user:portatil", "person", "user"],
    ]);
  });

  it("DT-19: the five texts of a store from before become actors, and what a server from before writes after, too", () => {
    const file = inFile();
    const s = start(file);
    s.applySchema({ op: "create_type", type: type("otra") }, hand);
    for (const actor of ["user", "agent", "import", "connector", "system"] as const)
      s.create("t_otra", w(actor), { actor });
    s.close();
    open.splice(0);
    // As a store that no server with actors has opened: without its tables, and one version before.
    const db = new DatabaseSync(file);
    db.exec(
      `DROP VIEW permissions; DROP TABLE actors; DROP TABLE grants;
       DELETE FROM settings WHERE key = 'actors/upTo';
       PRAGMA user_version = ${MIGRATIONS.findIndex((m) => String(m).includes("CREATE TABLE IF NOT EXISTS actors"))}`,
    );
    db.close();
    const again = start(file);
    const ids = () => again.access.actors().map((a) => a.id);
    expect(ids()).toEqual([
      "agent",
      "connector",
      "import",
      "system",
      "user",
      "user:?",
      "user:portatil",
    ]);
    // One from before writes in the same store, and leaves no row of its actor.
    const other = new DatabaseSync(file);
    other.exec(
      "INSERT INTO ops (at, actor, device, by, kind, target) VALUES (9, 'agent', 'otro', 'mcp:otro', 'delete', 'x')",
    );
    other.close();
    expect(ids()).toContain("mcp:otro");
  });

  it("DT-19: an actor's name stays, and a change that is taken back takes the row it made with it", () => {
    const s = seeded();
    s.access.nameActor(BOT, "Lector");
    s.access.nameActor(BOT, null);
    const named = () => s.access.actors().find((a: ActorRow) => a.id === BOT)?.name;
    expect(named()).toBe("Lector");
    expect(() =>
      s.batch(() => {
        s.create("t_otra", w("x"), { actor: "connector" });
        throw new Error("no");
      }),
    ).toThrow("no");
    s.create("t_otra", w("y"), { actor: "connector" });
    expect(s.access.actors().map((a) => a.id)).toContain("connector");
  });

  it("an automation is known by its run, whatever device it ran for; a model's call is the assistant's", () => {
    expect(actorOf({ actor: "user", device: "p", by: "user:p", automation: "a1" })).toBe(AUTO);
    expect(actorOf({ actor: "agent", by: "model:planner:x/y" })).toBe("agent");
    expect(actorOf({ actor: "user" })).toBe("user:?");
  });
});

describe("the permissions", () => {
  it("DT-20: the levels are in order, and the least of several is theirs", () => {
    for (const [i, a] of LEVELS.entries())
      for (const [j, b] of LEVELS.entries()) {
        expect(reaches(a, b)).toBe(i >= j);
        expect(least(a, b)).toBe(LEVELS[Math.min(i, j)]);
      }
    expect(least()).toBe("admin");
  });

  it("DT-20: what the models see, whole and by parts, is in the one list with what each actor was given", () => {
    const s = seeded();
    const [visible, opaque, restricted, priv] = AI_LEVELS;
    s.setAiAccess("t_madre", opaque as never, "p");
    s.setAiAccess("t_otra", priv as never, "p");
    s.setAiRule(
      {
        type: "t_madre",
        filter: [{ field: "f_t", op: "is", value: "a" }],
        level: restricted as never,
      },
      "p",
    );
    s.setAiAccess("t_hija", visible as never, "p");
    s.access.setGrant(BOT, "t_hija", "read", "user:p");
    const list = s.access
      .permissions()
      .map((p) => [p.type, p.actor, p.filter === null, p.level, p.locked])
      .sort();
    expect(list).toEqual([
      ["t_hija", BOT, true, "read", false],
      ["t_hija", "models", true, "admin", false],
      ["t_madre", "models", false, "none", false],
      ["t_madre", "models", true, "know", false],
      ["t_otra", "models", true, "none", true],
    ]);
  });

  it("DT-20: an actor with no row reaches what the models do, and its own row can only take from it", () => {
    const s = seeded();
    expect(s.access.level([BOT], "t_madre")).toBe("admin");
    s.setAiAccess("t_madre", "opaque", "p");
    expect(s.access.level([BOT], "t_madre")).toBe("know");
    // The mother's level is her daughter's too (A-06), the models' and its own.
    expect(s.access.level([BOT], "t_hija")).toBe("know");
    s.access.setGrant(BOT, "t_madre", "write", "user:p");
    expect(s.access.level([BOT], "t_madre")).toBe("know");
    s.setAiAccess("t_madre", "visible", "p");
    expect(s.access.level([BOT], "t_hija")).toBe("write");
    s.access.setGrant(BOT, "t_hija", "none", "user:p");
    expect(s.access.level([BOT], "t_hija")).toBe("none");
    expect(s.access.level([BOT], "t_madre")).toBe("write");
    // Everything, or nothing said, is no row.
    for (const back of [null, "admin"] as const) {
      s.access.setGrant(BOT, "t_madre", back, "user:p");
      s.access.setGrant(BOT, "t_hija", back, "user:p");
      expect(s.access.grants()).toEqual([]);
    }
    expect(s.access.limited([BOT])).toBe(false);
  });

  it("DT-20: only an assistant, an automation, an extension or a connection has rows, in the owner's collections", () => {
    const s = seeded();
    for (const id of ["user", "user:p", "agent", "models", "system", "import"])
      expect([id, code(() => s.access.setGrant(id, "t_otra", "read", "p"))]).toEqual([
        id,
        "invalid",
      ]);
    expect(code(() => s.access.setGrant(BOT, "t_no", "read", "p"))).toBe("not-found");
    expect(code(() => s.access.setGrant(BOT, "t_otra", "owner" as Level, "p"))).toBe("invalid");
    expect(code(() => s.access.setGrant(BOT, "page", "read", "p"))).toMatch(/invalid|not-found/);
  });

  it("DT-20: an earlier server reads and writes the models' levels where they were, and this one sees it", () => {
    const file = inFile();
    const s = start(file);
    s.applySchema({ op: "create_type", type: type("otra") }, hand);
    const other = new DatabaseSync(file);
    other.exec(
      "INSERT INTO ai_access (type, level, at, by) VALUES ('t_otra', 'restricted', 5, 'p')",
    );
    other.close();
    expect(s.aiAccess().t_otra).toBe("restricted");
    expect(s.access.level([BOT], "t_otra")).toBe("none");
  });
});

describe("the floor under every write", () => {
  it("D-92 · DT-21: what an actor may not do in a collection is not done, whatever the code above it decided", () => {
    const s = seeded();
    const id = s.create("t_otra", w("a"), hand).entity.id;
    for (const level of ["none", "know", "read", "propose"] as const) {
      s.access.setGrant(BOT, "t_otra", level, "p");
      const before = s.version();
      expect([
        code(() => s.create("t_otra", w("b"), bot)),
        code(() => s.update(id, w("b"), bot)),
        code(() => s.merge(id, w("b"), bot, { version: 1 })),
        code(() => s.remove(id, bot)),
        code(() => s.applySchema({ op: "archive_type", type: "t_otra", archived: true }, bot)),
      ]).toEqual(Array(5).fill("forbidden"));
      expect(s.version()).toBe(before);
    }
    s.access.setGrant(BOT, "t_otra", "write", "p");
    s.update(id, w("c"), bot);
    // Its columns are for «administra»; one more option is part of a value that needs it.
    const options = [
      { id: "o1", name: "Uno", label: OWNER },
      { id: "o2", name: "Dos", label: OWNER },
    ];
    const set = (o: typeof options) =>
      code(() =>
        s.applySchema({ op: "set_options", type: "t_otra", field: "f_s", options: o }, bot),
      );
    expect(set(options)).toBe(null);
    expect(set(options.slice(1))).toBe("forbidden");
    expect(
      code(() => s.applySchema({ op: "archive_type", type: "t_otra", archived: true }, bot)),
    ).toBe("forbidden");
    // The others are not touched by it, nor is what the owner does, or accepts.
    s.access.setGrant(BOT, "t_otra", "none", "p");
    s.update(id, w("d"), hand);
    s.update(id, w("e"), { ...bot, accepted: true });
    s.create("t_madre", w("x"), bot);
    s.create("t_otra", w("x"), { ...bot, by: "mcp:otro", device: "otro" });
  });

  it("DT-21: a record is not moved into a collection the actor may not write in, nor out of one", () => {
    const s = seeded();
    const id = s.create("t_madre", w("a"), hand).entity.id;
    s.access.setGrant(BOT, "t_hija", "read", "p");
    expect(code(() => s.retype(id, "t_hija", bot))).toBe("forbidden");
    s.retype(id, "t_hija", hand);
    expect(code(() => s.retype(id, "t_madre", bot))).toBe("forbidden");
  });

  it("DT-21: several actors together do no more than the least of them", () => {
    const s = seeded();
    s.access.setGrant(BOT, "t_otra", "read", "p");
    s.access.setGrant(AUTO, "t_otra", "propose", "p");
    expect(s.access.granted([AUTO], "t_otra")).toBe("propose");
    expect(s.access.granted([AUTO, BOT], "t_otra")).toBe("read");
    expect(s.access.granted([], "t_otra")).toBe("admin");
  });
});

describe("the store as an assistant has it", () => {
  it("DT-22: it says of each collection the most closed of the models' level and its own, as a change applies", () => {
    const s = seeded();
    expect(s.access.as([BOT])).toBe(s);
    s.access.setGrant(BOT, "t_madre", "know", "p");
    s.access.setGrant(BOT, "t_otra", "none", "p");
    s.setAiAccess("t_otra", "private", "p");
    const seen = s.access.as([BOT]);
    expect(seen.aiAccess()).toEqual({ t_madre: "opaque", t_hija: "opaque", t_otra: "private" });
    expect(seen.aiFloor()).toEqual({ t_madre: "opaque", t_hija: "opaque", t_otra: "restricted" });
    expect(s.aiFloor()).toEqual({});
    // Read each time, and only levels: the rest is the store itself.
    s.access.setGrant(BOT, "t_madre", "none", "p");
    expect(seen.aiAccess().t_madre).toBe("restricted");
    expect(seen.create("t_madre", w("x"), hand).entity.type).toBe("t_madre");
    expect(s.count("t_madre")).toBe(1);
  });
});
