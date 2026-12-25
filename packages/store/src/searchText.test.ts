/** What the search index keeps of a record (searchText.ts): all that is written in it is found, and only that. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type FieldDef, type FieldType, label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS } from "./migrations.ts";
import { searchTextMigration } from "./searchText.ts";
import { openUserStore, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const def = (id: string, fields: Record<string, FieldType>, system?: boolean): TypeDef => ({
  id,
  key: id,
  name: id,
  fields: Object.entries(fields).map(
    ([key, type]): FieldDef => ({ id: `f_${key}`, key, name: key, type, label: OWNER }),
  ),
  titleField: "f_title",
  sensitivity: "public",
  schemaVersion: 1,
  label: OWNER,
  ...(system ? { system } : {}),
});

const dir = () => {
  const d = mkdtempSync(join(tmpdir(), "boni-find-"));
  dirs.push(d);
  return join(d, "boni.db");
};
const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function filled(path: string) {
  const store = openUserStore(path);
  stores.push(store);
  const sys = { actor: "system" as const };
  store.applySchema(
    {
      op: "create_type",
      type: def("t_contacto", {
        title: "text",
        tel: "phone",
        correo: "email",
        web: "url",
        nota: "longtext",
      }),
    },
    { actor: "user" },
  );
  store.applySchema(
    { op: "create_type", type: def("page", { title: "text", spec: "longtext" }, true) },
    sys,
  );
  const make = (type: string, values: Record<string, string>) =>
    store.create(
      type,
      Object.fromEntries(
        Object.entries(values).map(([k, value]) => [`f_${k}`, { value, label: OWNER }]),
      ),
      type === "page" ? sys : { actor: "user" },
    ).entity.id;
  const contact = make("t_contacto", {
    title: "Ana Ejemplo",
    tel: "+34 612 34 56 78",
    correo: "ana.ejemplo@example.com",
    web: "https://taller.example.org/citas",
    nota: '{"text": "lo pegado se queda como está"}',
  });
  const together = make("t_contacto", { title: "Luis Ejemplo", tel: "699887766" });
  const whole = make("t_contacto", { title: "Eva Ejemplo", tel: "+34655443322" });
  const page = make("page", {
    title: "Viaje",
    spec: JSON.stringify({
      version: 1,
      blocks: [
        { id: "b1", type: "text", text: "hola\nadiós" },
        { id: "b2", type: "code", text: "uno\nbarranco", lang: "python" },
        { id: "b3", type: "files", files: [{ file: "e_01file", name: "plano.pdf" }] },
        {
          id: "b4",
          type: "action",
          label: "Reservar",
          does: "open",
          set: { f_sitio: "Mirador" },
        },
        { id: "b5", type: "control", kind: "text", name: "Ciudad", value: "Teruel" },
      ],
    }),
  });
  return { store, contact, together, whole, page };
}

const FOUND = {
  contact: [
    "612 34 56 78",
    "612345678",
    "+34 612 345",
    "34612345678",
    "345678",
    "ana.ejemplo@example",
    "taller.example",
    "citas ana",
    "pegado",
  ],
  together: ["699887766", "699 88 77 66", "luis 699 88", "+34 699 88 77 66", "0034699887766"],
  whole: ["655443322", "655 44 33 22", "+34 655 44 33 22", "34655", "443322"],
  page: [
    "hola",
    "adios",
    "uno",
    "barranco",
    "plano",
    "01file",
    "reservar",
    "mirador",
    "teruel",
    "viaje adiós",
  ],
} as const;
const NOT = ["blocks", "version", "python", "code", "nadios", "nbarranco", "612 34 99", "open"];

function finds({ store, ...ids }: ReturnType<typeof filled>) {
  for (const [who, words] of Object.entries(FOUND))
    for (const q of words) expect(store.search(q), q).toEqual([ids[who as keyof typeof FOUND]]);
  for (const q of NOT) expect(store.search(q), q).toEqual([]);
}

describe("what a search finds of a record (task 274)", () => {
  it("D-93 · its addresses and phones, however they are written, and a page's words, never how it is kept", () => {
    finds(filled(":memory:"));
  });

  it("D-93 · and the records written before it, once the server starts", () => {
    const path = dir();
    const all = filled(path);
    stores.splice(0);
    all.store.close();
    const db = new DatabaseSync(path);
    // As they were indexed: the texts alone, a page as its JSON.
    db.exec(`UPDATE entities_fts SET text = (SELECT coalesce(json_extract(e.vals, '$.f_nota'), json_extract(e.vals,
      '$.f_spec'), '') FROM entities e WHERE e.id = entity)`);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.indexOf(searchTextMigration)}`);
    db.close();
    const again = openUserStore(path);
    stores.push(again);
    finds({ ...all, store: again });
    expect(again.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([{ n: 4 }]);
  });

  it("D-100: without a hidden field all the rest is found as before, and nothing by what it holds", () => {
    const all = filled(":memory:");
    const { store, contact } = all;
    const { access } = store;
    const hide = (actor: string, field: string) => {
      access.setPart({ actor, type: "t_contacto", field, level: "none" }, "user:portatil");
      return access.as([actor]);
    };
    const noNote = hide("mcp:uno", "f_nota");
    const noPhone = hide("mcp:dos", "f_tel");
    for (const [who, words] of Object.entries(FOUND))
      for (const q of words) {
        const id = all[who as keyof typeof FOUND];
        expect(noNote.search(q), q).toEqual(q === "pegado" ? [] : [id]);
        expect(noPhone.search(q), q).toEqual(/\d{2}/.test(q) && id !== all.page ? [] : [id]);
      }
    for (const q of NOT) expect(noPhone.search(q), q).toEqual([]);
    expect(noPhone.search("ana ejemplo", { types: ["t_contacto"], limit: 5 })).toEqual([contact]);
    expect(noPhone.search("ana", { types: [] })).toEqual([]);
  });

  it("D-93 · looks only among the types asked for: the others never take their place", () => {
    const { store, contact } = filled(":memory:");
    for (let i = 0; i < 80; i++)
      store.create(
        "page",
        { f_title: { value: "Ana Ejemplo, Ana Ejemplo", label: OWNER } },
        { actor: "system" },
      );
    expect(store.search("ana ejemplo", { types: ["t_contacto"], limit: 5 })).toEqual([contact]);
    expect(store.search("ana", { types: ["t_contacto"], in: "title" })).toEqual([contact]);
    expect(store.search("ana", { types: [] })).toEqual([]);
  });
});
