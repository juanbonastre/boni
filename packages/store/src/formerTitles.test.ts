/** Which record had a title that nobody has now (task 341, D-71), with invented data only. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { HELD_MS } from "./formerTitles.ts";
import { type OpMeta, openUserStore, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const w = (value: string) => ({ value, label: OWNER });
const text = (id: string, name: string) => ({
  id,
  key: id.slice(2),
  name,
  type: "text" as const,
  label: OWNER,
});
const type = (id: string, name: string, system = false): TypeDef => ({
  id,
  key: id.replace(/^t_/, ""),
  name,
  fields: [text("f_titulo", "Título"), text("f_lugar", "Lugar")],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
  ...(system ? { system } : {}),
});

const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
/** A store with a clock of its own, `wait` puts on. */
function fresh(history?: "ops") {
  const dir = mkdtempSync(join(tmpdir(), "boni-titles-"));
  dirs.push(dir);
  const path = join(dir, "boni.db");
  let at = Date.UTC(2026, 11, 26, 10);
  const open = (history?: "ops") => {
    const s = openUserStore(path, { now: () => at, ...(history ? { history } : {}) });
    stores.push(s);
    return s;
  };
  const s = open(history);
  s.applySchema({ op: "create_type", type: type("t_nota", "Notas") }, me);
  s.applySchema({ op: "create_type", type: type("t_turno", "Turnos", true) }, { actor: "system" });
  const add = (title: string) => s.create("t_nota", { f_titulo: w(title) }, me).entity.id;
  const name = (id: string, title: string) => s.update(id, { f_titulo: w(title) }, me);
  const wait = (ms = 2 * HELD_MS) => {
    at += ms;
  };
  return { s, path, open, add, name, wait, now: () => at };
}
/** What had that title, once all is looked at. */
function had(s: UserStore, title: string) {
  while (s.learnTitles());
  return s.titledBefore(title);
}

describe("D-71 · the record that had a title before it was renamed (task 341)", () => {
  it("is found by any title it had for a while, by capitals and accents as mentions are, with its name of now", () => {
    const { s, add, name, wait, now } = fresh();
    const id = add("Reunión del martes");
    wait();
    name(id, "Reunión del jueves");
    const until = now();
    wait();
    name(id, "Reunión del viernes");
    const is = { id, type: "t_nota", title: "Reunión del viernes" };
    expect(had(s, " reunión del MARTES ")).toEqual({
      renamed: [{ ...is, until }],
      unsure: false,
      partial: false,
    });
    expect(had(s, "Reunión del jueves").renamed).toMatchObject([is]);
    // What it is called now is no title of before, nor is what nobody was ever called.
    for (const none of ["Reunión del viernes", "Reunión", "Reunion del martes", ""])
      expect(had(s, none)).toEqual({ renamed: [], unsure: false, partial: false });
  });

  it("a title on its way as it was typed names nothing", () => {
    const { s, add, name, wait } = fresh();
    const id = add("");
    for (const typed of ["A", "Ana", "Ana Gar", "Ana García"]) {
      wait(HELD_MS / 4);
      name(id, typed);
    }
    wait();
    name(id, "Ana García Ejemplo");
    expect(had(s, "Ana").renamed).toEqual([]);
    expect(had(s, "Ana García").renamed).toHaveLength(1);
  });

  it("a renaming undone leaves nothing to find; what it was called for a while in between is found", () => {
    const { s, add, name, wait } = fresh();
    const id = add("Uno");
    wait();
    name(id, "Dos");
    const { seq } = s.lastChange(id) as { seq: number };
    wait(HELD_MS / 2);
    s.undo(seq, me);
    expect(had(s, "Uno").renamed).toEqual([]);
    expect(had(s, "Dos").renamed).toEqual([]);
    wait();
    name(id, "Dos");
    wait();
    name(id, "Uno");
    expect(had(s, "Uno").renamed).toEqual([]);
    expect(had(s, "Dos").renamed).toMatchObject([{ id, title: "Uno" }]);
  });

  it("two that had it are both there, the last to lose it first; one in the trash makes it unsure", () => {
    const { s, add, name, wait } = fresh();
    const [one, two] = [add("Plan"), add("Plan")];
    wait();
    name(one, "Plan de enero");
    wait();
    name(two, "Plan de febrero");
    expect(had(s, "Plan").renamed.map((r) => r.id)).toEqual([two, one]);
    s.remove(two, me);
    expect(had(s, "Plan")).toMatchObject({ renamed: [{ id: one }], unsure: true });
    // Also one that has it still, in the trash.
    const three = add("Lista");
    const four = add("Lista");
    wait();
    name(three, "Lista de la compra");
    s.remove(four, me);
    expect(had(s, "Lista")).toMatchObject({ renamed: [{ id: three }], unsure: true });
    s.restore(two, me);
    expect(had(s, "Plan")).toMatchObject({ renamed: [{ id: two }, { id: one }], unsure: false });
  });

  it("deleted for good, none of its titles is kept anywhere (D-73)", () => {
    const { s, path, add, name, wait } = fresh();
    const id = add("Membrillo");
    wait();
    name(id, "Otra cosa");
    expect(had(s, "Membrillo").renamed).toHaveLength(1);
    s.remove(id, me);
    s.purge([id], me);
    expect(had(s, "Membrillo")).toEqual({ renamed: [], unsure: false, partial: false });
    const raw = new DatabaseSync(path);
    expect(raw.prepare("SELECT count(*) AS n FROM former_titles").get()).toEqual({ n: 0 });
    raw.close();
  });

  it("another column's text, or a record of Boni's own, names nothing", () => {
    const { s, add, wait } = fresh();
    const id = add("Uno");
    s.update(id, { f_lugar: w("Biblioteca") }, me);
    const boni: OpMeta = { actor: "system" };
    const turn = s.create("t_turno", { f_titulo: w("Hola") }, boni).entity.id;
    wait();
    s.update(id, { f_lugar: w("Parque") }, me);
    s.update(turn, { f_titulo: w("Adiós") }, boni);
    expect(had(s, "Biblioteca").renamed).toEqual([]);
    expect(had(s, "Hola").renamed).toEqual([]);
  });

  it("the renamings of before this version, and those a server from before it wrote later, are found", () => {
    const { s, path, open, add, name, wait } = fresh();
    const id = add("Uno");
    wait();
    name(id, "Dos");
    s.close();
    stores.splice(0);
    const raw = new DatabaseSync(path);
    const { user_version: version } = raw.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    raw.exec(
      `DROP TABLE former_titles; DROP TABLE former_titles_upto; PRAGMA user_version = ${version - 1}`,
    );
    raw.close();
    const again = open();
    expect(had(again, "Uno").renamed).toMatchObject([{ id, title: "Dos" }]);
    wait();
    again.update(id, { f_titulo: w("Tres") }, me);
    expect(had(again, "Dos").renamed).toMatchObject([{ id, title: "Tres" }]);
  });

  it("one moved to another collection keeps the titles it had in the first, asked before the move or only after it", () => {
    for (const asked of [false, true]) {
      const { s, add, name, wait } = fresh();
      const other = type("t_libro", "Libros");
      other.fields = [text("f_nombre", "Nombre"), text("f_titulo", "Subtítulo")];
      other.titleField = "f_nombre";
      s.applySchema({ op: "create_type", type: other }, me);
      const [id, stays] = [add("Uno"), add("Uno")];
      wait();
      name(id, "Dos");
      name(stays, "Se queda");
      wait();
      if (asked) had(s, "Uno");
      s.retype(id, "t_libro", me, { f_nombre: w("Tres"), f_titulo: w("Un subtítulo") });
      wait();
      s.update(id, { f_titulo: w("Otro subtítulo") }, me);
      wait();
      expect(
        had(s, "Uno")
          .renamed.map((r) => r.id)
          .sort(),
      ).toEqual([id, stays].sort());
      expect(had(s, "Dos").renamed).toMatchObject([{ id, type: "t_libro", title: "Tres" }]);
      expect(had(s, "Un subtítulo").renamed).toEqual([]);
    }
  });

  it("a title too long to be mentioned ends the one before it", () => {
    const { s, add, name, wait } = fresh();
    const id = add("Uno");
    wait();
    const long = "Una frase pegada. ".repeat(20).trim();
    name(id, long);
    wait();
    expect(had(s, "Uno").renamed).toMatchObject([{ id, title: long }]);
    name(id, "Dos");
    expect(had(s, "Uno").renamed).toMatchObject([{ id, title: "Dos" }]);
  });

  it("one the history does not tell of is known by what it was found with; a long one stops nothing", () => {
    const { s, path, open, add, name, wait } = fresh();
    const [short, long] = [add("Uno"), add("Otro")];
    wait();
    name(short, "Dos");
    name(long, "Tres");
    s.close();
    stores.splice(0);
    // As a store moved from the form of before has them (history.ts, `check`): found at change 0, whole.
    const raw = new DatabaseSync(path);
    const found = raw.prepare(
      `UPDATE facts SET change = 0, kind = ?, value = ? WHERE record = ? AND field = 'f_titulo'
         AND change = (SELECT min(change) FROM facts WHERE record = ?3)`,
    );
    expect(found.run(11, '"Uno"', short).changes).toBe(1);
    expect(found.run(12, `0123456789abcdef${"Una frase. ".repeat(40)}`, long).changes).toBe(1);
    raw.close();
    const again = open();
    expect(had(again, "Uno").renamed).toMatchObject([{ id: short, title: "Dos" }]);
    wait();
    again.update(long, { f_titulo: w("Cuatro") }, me);
    expect(had(again, "Tres").renamed).toMatchObject([{ id: long, title: "Cuatro" }]);
  });

  it("while its history is still being made facts it says another may have had it", () => {
    const { s, path, open, add, name, wait } = fresh("ops");
    const id = add("Uno");
    wait();
    name(id, "Dos");
    const last = add("Tres");
    s.close();
    stores.splice(0);
    const again = open();
    again.history.begin();
    while (again.titledBefore("Uno").renamed.length === 0) {
      again.history.step(0);
      while (again.learnTitles());
    }
    expect(again.titledBefore("Uno")).toMatchObject({ unsure: false, partial: true });
    while (again.history.status().phase !== "both") again.history.step(50);
    expect(had(again, "Uno")).toMatchObject({ renamed: [{ id }], partial: false });
    expect(last).not.toBe(id);
  });

  it("asking writes nothing of the person's: no change in the history, no new version", () => {
    const { s, add, name, wait } = fresh();
    const id = add("Uno");
    wait();
    name(id, "Dos");
    const was = [s.version(), s.log().length, s.get(id)?.entity.version];
    had(s, "Uno");
    expect([s.version(), s.log().length, s.get(id)?.entity.version]).toEqual(was);
  });

  it("A-15 · with years of changes each step is short, and then a title is asked at no cost", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const { s, add, name, wait } = fresh();
    const ids = s.batch(() => Array.from({ length: 5000 }, (_, i) => add(`Nota ${i}`)));
    for (let round = 0; round < 6; round++) {
      wait();
      s.batch(() => {
        for (const [i, id] of ids.entries())
          if (i % 5 === 0) name(id, `Nota ${i} de la ronda ${round}`);
          else s.update(id, { f_lugar: w(`Lugar ${round}`) }, me);
      });
    }
    let worst = 0;
    let left = true;
    while (left) {
      const step = measure(() => s.learnTitles(), { on: "cpu" });
      worst = Math.max(worst, step.ms);
      left = step.value;
    }
    expect(s.titledBefore("Nota 5").renamed).toMatchObject([{ title: "Nota 5 de la ronda 5" }]);
    const all = measure(
      () => {
        for (let i = 0; i < 2000; i++) s.titledBefore(`Nota ${i}`);
      },
      { on: "cpu" },
    );
    console.log(`a step: ${worst.toFixed(1)} ms at most; 2,000 titles: ${all.ms.toFixed(1)} ms`);
    under(worst, 100, "cpu", "a step of the titles of before");
    under(all, 150, "2,000 titles asked");
  });
});
