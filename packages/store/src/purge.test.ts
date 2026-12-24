import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StoreError } from "./errors.ts";
import type { HistoryMode } from "./history.ts";
import { BODY, type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** «Borrar para siempre» in the store (task 238, D-73), with invented data only. */
const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const SECRET = "membrillo";
const type = (id: string, name: string): TypeDef => ({
  id,
  key: id.slice(2),
  name,
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_estado", key: "estado", name: "Estado", type: "text", label: OWNER },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const w = (value: string) => ({ value, label: OWNER });

const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
let clock = Date.UTC(2026, 11, 24, 10);
/** The form of the history the store of a test starts with (docs/datos.md §6.2): both take a deletion for good. */
let history: HistoryMode = "facts";
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-purge-"));
  dirs.push(dir);
  const path = join(dir, "boni.db");
  const s = openUserStore(path, { now: () => (clock += 1000), history });
  stores.push(s);
  s.applySchema({ op: "create_type", type: type("t_nota", "Notas") }, { actor: "system" });
  return { s, path };
};
/** A note with that word in its values, its text and what it was before, and what a change of its column kept. */
function secretNote(s: UserStore) {
  const { id } = s.create(
    "t_nota",
    { f_titulo: w(`Receta de ${SECRET}`), f_estado: w("1") },
    me,
  ).entity;
  s.update(id, { [BODY]: w(`Con ${SECRET} y azúcar`), f_estado: w(`${SECRET} 2`) }, me);
  s.applySchema(
    { op: "change_field_type", type: "t_nota", field: "f_estado", to: "number" } as never,
    me,
  );
  s.update(id, { f_titulo: w("Otra cosa") }, me);
  return id;
}

describe.each(["facts", "ops"] as const)(
  "D-73 · what is deleted for good is gone, from its history too, and the log still holds (%s)",
  (form) => {
    beforeEach(() => {
      history = form;
    });
    it("leaves no word of it in the store's file, only that each operation happened, when and by whom", () => {
      const { s, path } = fresh();
      const other = s.create("t_nota", { f_titulo: w("La que se queda") }, me).entity.id;
      const id = secretNote(s);
      const before = s.log({ target: id }).map(({ seq, at, kind, by }) => ({ seq, at, kind, by }));
      s.remove(id, me);
      expect(s.purge([id], me)).toEqual([id]);
      expect(s.get(id)).toBeNull();
      const after = s.log({ target: id });
      expect(after.slice(0, before.length)).toMatchObject(before);
      expect(after.map((o) => o.kind)).toEqual(["create", "update", "update", "delete", "purge"]);
      expect(after.slice(0, -1).every((o) => !o.before && !o.after && !o.label)).toBe(true);
      expect(s.audit.verify()).toMatchObject({ ok: true, broken: null });
      expect(s.get(other)?.entity.values.f_titulo).toBe("La que se queda");
      expect(s.search(SECRET)).toEqual([]);
      s.close();
      stores.length = 0;
      // The whole file, packed (the search index's words and the free space, which are written over with use).
      const db = new DatabaseSync(path);
      db.exec("INSERT INTO entities_fts(entities_fts) VALUES ('optimize')");
      db.exec("VACUUM");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      db.close();
      expect(readFileSync(path).includes(SECRET)).toBe(false);
    });

    it("A-28 · takes it out of the storage figures too, counted already or not", () => {
      const { s, path } = fresh();
      s.create("t_nota", { f_titulo: w("La que se queda") }, me);
      const counted = secretNote(s);
      const later = s.create("t_nota", { f_titulo: w("Otra que se va") }, me).entity.id;
      s.audit.storage();
      s.update(later, { f_titulo: w("Cambiada después de contar") }, me);
      s.remove(counted, me);
      s.remove(later, me);
      s.purge([counted, later], me);
      s.audit.storage();
      s.close();
      stores.length = 0;
      const db = new DatabaseSync(path);
      const each = "SELECT target, bytes FROM storage_history ORDER BY target";
      const kept = db.prepare(each).all();
      db.exec("DELETE FROM storage_sums; DELETE FROM storage_history");
      db.close();
      // The same as counting the whole log again.
      const again = openUserStore(path);
      again.audit.storage();
      again.close();
      const recount = new DatabaseSync(path);
      expect(kept).toEqual(recount.prepare(each).all());
      recount.close();
    });

    it("only takes what is in the trash, many at once, and nothing brings it back", () => {
      const { s } = fresh();
      const live = s.create("t_nota", { f_titulo: w("Viva") }, me).entity.id;
      const ids = ["Una", "Dos"].map((x) => s.create("t_nota", { f_titulo: w(x) }, me).entity.id);
      for (const id of ids) s.remove(id, me);
      const deleted = s.log({ target: ids[0] as string }).at(-1)?.seq as number;
      expect(s.purge([live, ...ids, "e_nada", ids[0] as string], me)).toEqual(ids);
      expect(s.get(live)?.entity.deleted).toBeUndefined();
      expect(s.purge(ids, me)).toEqual([]);
      const refused = (f: () => unknown) => {
        try {
          f();
        } catch (e) {
          return (e as StoreError).code;
        }
        return "done";
      };
      expect(refused(() => s.restore(ids[0] as string, me))).toBe("not-found");
      expect(refused(() => s.undo(deleted, me))).toBe("conflict");
      expect(refused(() => s.undo(s.version(), me))).toBe("undo");
      expect(s.audit.verify().ok).toBe(true);
    });

    it("tells who kept it that it went, and of which collection it was", () => {
      const { s } = fresh();
      const id = s.create("t_nota", { f_titulo: w("Una") }, me).entity.id;
      const seen = s.version();
      s.remove(id, me);
      s.purge([id], me);
      expect(s.changesSince(seen).entities).toEqual([
        {
          entity: expect.objectContaining({
            id,
            type: "t_nota",
            values: {},
            deleted: expect.any(Number),
          }),
          labels: {},
        },
      ]);
      expect(s.typesOf([id]).get(id)).toBe("t_nota");
      // «Auditoría»: one line, that it was deleted for good; a collection's own list has it too.
      for (const q of [{}, { type: "t_nota" }])
        expect(
          s
            .handOps({ limit: 50, ...q })
            .filter((o) => o.target === id)
            .map((o) => o.kind),
        ).toEqual(["purge"]);
    });

    it("a change of the column still comes back for the rest, and the change of theirs it kept stays checked", () => {
      const { s } = fresh();
      const kept = s.create("t_nota", { f_titulo: w("Queda"), f_estado: w("doce") }, me).entity.id;
      const gone = s.create("t_nota", { f_titulo: w("Se va"), f_estado: w("trece") }, me).entity.id;
      const seq = s.applySchema(
        { op: "change_field_type", type: "t_nota", field: "f_estado", to: "number" } as never,
        me,
      );
      s.remove(gone, me);
      s.purge([gone], me);
      expect(JSON.stringify(s.log())).not.toContain("trece");
      expect(s.audit.verify().ok).toBe(true);
      s.undo(seq, me);
      expect(s.get(kept)?.entity.values.f_estado).toBe("doce");
      expect(s.audit.verify().ok).toBe(true);
    });

    it("where it came from goes too: no label of it is left, unless something else has it", () => {
      const { s, path } = fresh();
      const mail = (id: string) => ({
        value: "Uno",
        label: label("external", "personal", [{ kind: "mail", id }]),
      });
      s.create("t_nota", { f_titulo: mail("correo-de-otra") }, me);
      const id = s.create("t_nota", { f_titulo: mail("correo-secreto") }, me).entity.id;
      s.update(id, { f_titulo: mail("correo-de-otra") }, me);
      s.remove(id, me);
      s.purge([id], me);
      expect(s.audit.verify().ok).toBe(true);
      const db = new DatabaseSync(path);
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      for (const { name } of db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%fts%'")
        .all() as { name: string }[])
        expect(JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all()), name).not.toContain(
          "correo-secreto",
        );
      db.close();
      expect(s.log().some((o) => JSON.stringify(o.label ?? "").includes("correo-de-otra"))).toBe(
        true,
      );
    });

    it("an operation changed by hand is still found: of a record that is there, of one deleted for good, or of a collection", () => {
      const { s, path } = fresh();
      s.create("t_nota", { f_titulo: w("Queda"), f_estado: w("doce") }, me);
      const id = s.create("t_nota", { f_titulo: w("Se va"), f_estado: w("trece") }, me).entity.id;
      const seq = s.applySchema(
        { op: "change_field_type", type: "t_nota", field: "f_estado", to: "number" } as never,
        me,
      );
      s.remove(id, me);
      s.purge([id], me);
      const db = new DatabaseSync(path);
      const [first] = db.prepare("SELECT min(seq) AS n FROM ops WHERE target = ?").all(id) as [
        { n: number },
      ];
      const broken = (sql: string, back: string) => {
        db.exec(sql);
        const r = s.audit.verify();
        db.exec(back);
        expect(s.audit.verify().ok).toBe(true);
        return r.ok;
      };
      const at = (db.prepare("SELECT at FROM ops WHERE seq = ?").get(first.n) as { at: number }).at;
      const was = (
        db.prepare("SELECT before FROM ops WHERE seq = ?").get(seq) as { before: string }
      ).before;
      expect(
        broken(
          `UPDATE ops SET at = 1 WHERE seq = ${first.n}`,
          `UPDATE ops SET at = ${at} WHERE seq = ${first.n}`,
        ),
      ).toBe(false);
      expect(
        broken(
          `UPDATE ops SET before = '{}' WHERE seq = ${seq}`,
          `UPDATE ops SET before = '${was}' WHERE seq = ${seq}`,
        ),
      ).toBe(false);
      // Emptying one of a record that is still there is not a deletion for good.
      db.exec(
        history === "ops"
          ? `UPDATE ops SET before = NULL, after = NULL, label = NULL WHERE seq = ${first.n - 1}`
          : `DELETE FROM facts WHERE change = ${first.n - 1}`,
      );
      expect(s.audit.verify()).toMatchObject({ ok: false, broken: `ops:${first.n - 1}` });
      db.close();
    });

    it("its file goes at the next sweep, unless another record, in the trash or not, still names it", () => {
      const { s } = fresh();
      const files = ["a", "b", "c"].map((x) =>
        s.putFile(Buffer.from(`fichero ${x}`), "text/plain"),
      );
      const [a, b, c] = files as [string, string, string];
      const going = s.create("t_nota", { f_titulo: w("Se va"), [BODY]: w(`${a} ${b} ${c}`) }, me)
        .entity.id;
      s.create("t_nota", { f_titulo: w("Viva"), [BODY]: w(b) }, me);
      const waits = s.create("t_nota", { f_titulo: w("Espera"), [BODY]: w(c) }, me).entity.id;
      s.remove(going, me);
      s.remove(waits, me);
      s.files.sweep(clock);
      s.purge([going], me);
      s.files.sweep(clock);
      expect([a, b, c].map((x) => !!s.fileInfo(x))).toEqual([false, true, true]);
    });

    it("its file stays while a change that can still be undone names it, also at the start of a long text, or whose text does not hold", () => {
      const { s, path } = fresh();
      const sha = s.putFile(Buffer.from("fichero"), "text/plain");
      const b = s.create("t_nota", { [BODY]: w(`${sha} ${"Línea.\n".repeat(80)}`) }, me).entity.id;
      s.update(b, { [BODY]: w("Sin él.") }, me);
      const gone = (f: string) => {
        const a = s.create("t_nota", { [BODY]: w(f) }, me).entity.id;
        s.remove(a, me);
        s.purge([a], me);
        s.files.sweep(clock);
      };
      gone(sha);
      expect(s.fileInfo(sha)).toBeTruthy();
      if (history === "ops") return;
      const other = s.putFile(Buffer.from("otro"), "text/plain");
      const c = s.create("t_nota", { [BODY]: w(`${"Línea.\n".repeat(80)}`) }, me).entity.id;
      const db = new DatabaseSync(path);
      db.prepare(
        "UPDATE facts SET value = 'g' || substr(value, 2) WHERE record = ? AND kind = 2",
      ).run(c);
      db.close();
      clock += 31 * 86_400_000;
      s.update(c, { [BODY]: w("Corto.") }, me);
      gone(other);
      expect(s.fileInfo(other)).toBeTruthy();
    });

    it("its file stays while a change of another record that can be undone names it (DT-03)", () => {
      const { s } = fresh();
      const sha = s.putFile(Buffer.from("fichero"), "text/plain");
      const a = s.create("t_nota", { f_titulo: w("A"), [BODY]: w(sha) }, me).entity.id;
      s.update(a, { [BODY]: w("sin él") }, me);
      const b = s.create("t_nota", { f_titulo: w("B"), [BODY]: w(sha) }, me).entity.id;
      s.remove(b, me);
      s.purge([b], me);
      s.files.sweep(clock);
      expect(s.fileInfo(sha)).toBeTruthy();
      s.files.sweep(clock + 31 * 86_400_000);
      expect(s.fileInfo(sha)).toBeNull();
    });

    it("one brought back with its id by an import can be deleted for good again; the log and what is told of it hold", () => {
      const { s, path } = fresh();
      const id = s.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
      for (let i = 0; i < 2; i++) {
        if (i) s.create("t_nota", { f_titulo: w("Uno otra vez") }, me, id);
        s.remove(id, me);
        expect(s.purge([id], me)).toEqual([id]);
        expect(s.audit.verify()).toMatchObject({ ok: true });
        expect(s.changesSince(0).entities.map((e) => e.entity.id)).toEqual([id]);
      }
      // The note of a deletion for good emptied by hand is told, not a crash.
      const db = new DatabaseSync(path);
      db.exec("UPDATE ops SET after = NULL WHERE kind = 'purge'");
      db.close();
      expect(s.audit.verify().ok).toBe(false);
      expect(s.changesSince(0).entities).toEqual([]);
    });

    it("t01-05 · a relation that names one deleted for good, or in the trash, is changed without it or with it; no other gone one enters", () => {
      const { s } = fresh();
      const task = type("t_tarea", "Tareas");
      task.fields.push({
        id: "f_notas",
        key: "notas",
        name: "Notas",
        type: "relation",
        relation: { target: "t_nota", many: true },
        label: OWNER,
      });
      s.applySchema({ op: "create_type", type: task }, { actor: "system" });
      const note = (title: string) => s.create("t_nota", { f_titulo: w(title) }, me).entity.id;
      const [gone, binned, here, other] = ["Ida", "Tirada", "Aquí", "Otra"].map(note) as [
        string,
        string,
        string,
        string,
      ];
      const rel = (...ids: string[]) => ({ f_notas: { value: ids, label: OWNER } });
      const id = s.create("t_tarea", { f_titulo: w("Una"), ...rel(gone, binned) }, me).entity.id;
      s.remove(gone, me);
      s.remove(binned, me);
      s.purge([gone], me);
      expect(s.update(id, rel(gone, binned, here), me).entity.values.f_notas).toEqual([
        gone,
        binned,
        here,
      ]);
      // Taken out, it is one more that is not there: it does not come back in.
      expect(s.update(id, rel(binned, here), me).entity.values.f_notas).toEqual([binned, here]);
      expect(() => s.update(id, rel(gone, here), me)).toThrow();
      s.remove(other, me);
      expect(() => s.update(id, rel(binned, here, other), me)).toThrow();
      expect(() => s.create("t_tarea", { f_titulo: w("Dos"), ...rel(binned) }, me)).toThrow();
    });
  },
);
