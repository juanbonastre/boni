/** What the search index keeps of a record (searchText.ts): all that is written in it is found, and only that. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type FieldDef,
  type FieldType,
  foldedText,
  label,
  matching,
  newId,
  searchText,
  type TypeDef,
  type Value,
  withTitle,
} from "@boni/entities";
import { clock, cpu, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS } from "./migrations.ts";
import { indexing, searchRuleMigration, searchSaidMigration, searchTerms } from "./searchText.ts";
import { openUserStore, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
/** The options of the lists called so. */
const OPTIONS: Record<string, [string, string][]> = {
  area: [
    ["o_01doc", "Docencia"],
    ["o_01inv", "Investigación en curso"],
  ],
  marcas: [
    ["o_01urg", "Urgente"],
    ["o_01cur", "Curso 2026-27"],
    ["en-espera Ñ", "Aplazado"],
  ],
};
const def = (id: string, fields: Record<string, FieldType>, system?: boolean): TypeDef => ({
  id,
  key: id,
  name: id,
  fields: Object.entries(fields).map(
    ([key, type]): FieldDef => ({
      id: `f_${key}`,
      key,
      name: key,
      type,
      label: OWNER,
      ...(OPTIONS[key]
        ? { options: OPTIONS[key].map(([id, name]) => ({ id, name, label: OWNER })) }
        : {}),
    }),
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
    {
      op: "create_type",
      type: def("t_recibo", {
        title: "text",
        area: "select",
        marcas: "multiselect",
        importe: "money",
        horas: "number",
        nota: "longtext",
      }),
    },
    { actor: "user" },
  );
  store.applySchema(
    { op: "create_type", type: def("page", { title: "text", spec: "longtext" }, true) },
    sys,
  );
  const make = (type: string, values: Record<string, Value>) =>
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
  const bill = make("t_recibo", {
    title: "Matrícula",
    area: "o_01doc",
    marcas: ["en-espera Ñ", "o_01cur", "o_01urg"],
    importe: { amount: -9876.5, currency: "EUR" },
    horas: 7,
    nota: "Pagar la **inscrip**ción y el [semi](https://example.org/s)*nario*.\n5*3 plazas\n* **pala**bra\n- [ ] [hue](https://e.org/a_(b))lla",
  });
  const other = make("t_recibo", {
    title: "Taxi",
    area: "o_01inv",
    importe: { amount: 45.2, currency: "EUR" },
    horas: 1.005,
  });
  return { store, contact, together, whole, page, bill, other };
}

const FOUND = {
  contact: [
    "612 34 56 78",
    "612345678",
    "+34 612 345",
    "612.345678",
    "612.345.678",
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
  bill: [
    "docencia",
    "matri DOCEN",
    "urgente",
    "aplazado",
    "2026-27",
    "curso 2026",
    "9876,5",
    "9.876,50",
    "9.876,500",
    "9.876",
    "9876",
    "9876.5",
    "9,876.50",
    "-9.876,5 €",
    "docencia 9.876,50",
    "7,00",
    "inscripción",
    "inscrip",
    "seminario",
    "palabra",
    "huella",
    `${"docencia doc d ".repeat(12)}`,
  ],
  other: ["investigacion", "en curso", "45,2", "45,20", "45.2", "1,01", "1,005", "taxi 45"],
} as const;
const NOT = [
  "o_01doc",
  "01doc",
  "doc 01",
  "f_area",
  "espera",
  "53",
  "45,21",
  "4520",
  "9.876,51",
  "98.765",
  "eur",
  "blocks",
  "version",
  "python",
  "code",
  "nadios",
  "nbarranco",
  "612 34 99",
  "open",
];

function finds({ store, ...ids }: ReturnType<typeof filled>) {
  for (const [who, words] of Object.entries(FOUND))
    for (const q of words) expect(store.search(q), q).toEqual([ids[who as keyof typeof FOUND]]);
  for (const q of NOT) expect(store.search(q), q).toEqual([]);
}

describe("what a search finds of a record (task 274)", () => {
  it("D-93 · its addresses and phones, however they are written, and a page's words, never how it is kept", () => {
    finds(filled(":memory:"));
  });

  /** The records as a server of before indexed them: the texts alone, a page as its JSON. */
  const BEFORE = `UPDATE entities_fts SET text = (SELECT coalesce(json_extract(e.vals, '$.f_nota'), json_extract(e.vals,
      '$.f_spec'), '') FROM entities e WHERE e.id = entity)`;
  /** One step of what the server's thread does, for `ms`: one record with none. */
  const step = (path: string, ms = 0) => {
    const index = indexing(path);
    try {
      return index.step(ms);
    } finally {
      index.close();
    }
  };
  const reopened = (all: ReturnType<typeof filled>, path: string, meanwhile: string) => {
    stores.splice(0);
    all.store.close();
    const db = new DatabaseSync(path);
    db.exec(meanwhile);
    db.close();
    const store = openUserStore(path);
    stores.push(store);
    return { ...all, store };
  };

  it("D-93 · and the records written before it, a few at a time while the store serves, also stopped halfway", () => {
    const path = dir();
    let all = reopened(
      filled(path),
      path,
      `${BEFORE}; DROP TRIGGER entities_said; DROP INDEX fts_rows_old; DROP INDEX fts_rows_stale; ALTER TABLE fts_rows DROP COLUMN said;
       PRAGMA user_version = ${MIGRATIONS.indexOf(searchSaidMigration)}`,
    );
    expect(all.store.toIndexAgain()).toBe(6);
    // What they said before is found meanwhile, and what is written now is found whole at once.
    expect(all.store.search("pegado")).toEqual([all.contact]);
    expect(all.store.search("docencia")).toEqual([]);
    all.store.update(all.bill, { f_horas: { value: 7, label: OWNER } }, { actor: "user" });
    expect(all.store.search("docencia")).toEqual([all.bill]);
    // One at a time, with a restart in the middle.
    expect(step(path)).toBe(true);
    expect(step(path)).toBe(true);
    all = reopened(all, path, "");
    expect(all.store.toIndexAgain()).toBe(3);
    const mark = all.store.version();
    while (step(path));
    expect(all.store.toIndexAgain()).toBe(0);
    finds(all);
    // The entries alone were made again: no record was written, and none has two.
    expect(all.store.version()).toBe(mark);
    expect(all.store.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([{ n: 6 }]);
  });

  it("D-93 · after going back to a server of before and coming forward, only what it wrote is indexed again", () => {
    const path = dir();
    const all = reopened(
      filled(path),
      path,
      // As that server writes: the record's row and its entry, and nothing of the rule it was made by.
      `UPDATE entities SET version = version + 1, vals = json_set(vals, '$.f_title', 'Máster') WHERE type = 't_recibo'
         AND json_extract(vals, '$.f_title') = 'Matrícula';
       DELETE FROM entities_fts WHERE title = 'Matrícula';
       INSERT INTO entities_fts (rowid, entity, title, text) SELECT f.rid, f.entity, 'Máster', '' FROM fts_rows f
         JOIN entities e ON e.id = f.entity WHERE json_extract(e.vals, '$.f_title') = 'Máster';
       INSERT INTO entities (id, type, vals, created, updated, version)
         VALUES ('e_01nuevo', 't_recibo', '{"f_title":"Tasas","f_area":"o_01inv"}', 1, 1, 1);
       INSERT INTO entities_fts (rowid, entity, title, text) VALUES (900, 'e_01nuevo', 'Tasas', '');
       INSERT INTO fts_rows (entity, rid) VALUES ('e_01nuevo', 900)`,
    );
    const { store } = all;
    expect(store.search("máster")).toEqual([all.bill]);
    expect(store.search("docencia")).toEqual([]);
    expect(store.toIndexAgain()).toBe(2);
    expect(step(path, 1000)).toBe(false);
    expect(store.search("docencia")).toEqual([all.bill]);
    expect(store.search("investigación").sort()).toEqual([all.other, "e_01nuevo"].sort());
    expect(store.toIndexAgain()).toBe(0);
  });

  it("D-93 · an option called something else is found by its new name at once, and by none of its old one; no record is written", () => {
    const { store, bill, other } = filled(":memory:");
    const called = (doc: string) =>
      store.applySchema(
        {
          op: "set_options",
          type: "t_recibo",
          field: "f_area",
          options: [
            { id: "o_01doc", name: doc, label: OWNER },
            { id: "o_01inv", name: "Investigación en curso", label: OWNER },
          ],
        },
        { actor: "user" },
      );
    const { version } = store.get(bill)?.entity ?? {};
    const seq = called("Clases");
    expect(store.search("clases")).toEqual([bill]);
    expect(store.search("docencia")).toEqual([]);
    expect(store.get(bill)?.entity.version).toBe(version);
    expect(store.toIndexAgain()).toBe(0);
    store.undo(seq, { actor: "user" });
    expect(store.search("docencia")).toEqual([bill]);
    // Taken out of the list, it goes from its records too.
    store.applySchema(
      {
        op: "set_options",
        type: "t_recibo",
        field: "f_area",
        options: [{ id: "o_01inv", name: "Docencia", label: OWNER }],
      },
      { actor: "user" },
    );
    expect(store.search("docencia")).toEqual([other]);
  });

  it("D-93 · with thousands of records, a step holds the store for a moment, and an option many have is found at once", {
    ...TIMED,
    timeout: 60_000,
  }, () => {
    const path = dir();
    const { store } = filled(path);
    const text = "Una línea de ejemplo con sus palabras.\n".repeat(25);
    store.batch(() => {
      for (let i = 0; i < 6000; i++)
        store.create(
          "t_recibo",
          {
            f_title: { value: `Recibo ${i}`, label: OWNER },
            f_area: { value: "o_01doc", label: OWNER },
            f_nota: { value: text, label: OWNER },
          },
          { actor: "user" },
        );
    });
    const db = new DatabaseSync(path);
    db.exec(`${BEFORE}; UPDATE fts_rows SET said = NULL`);
    db.close();
    const index = indexing(path);
    const steps: number[] = [];
    for (let more = true; more; ) {
      const t = clock();
      more = index.step(15);
      steps.push(clock() - t);
    }
    index.close();
    expect(store.toIndexAgain()).toBe(0);
    steps.sort((x, y) => x - y);
    under(steps[steps.length >> 1] as number, 60, "clock", "a step of the index made again");
    const t = clock();
    expect(store.search("docencia", { limit: 30 })).toHaveLength(30);
    under(clock() - t, 250, "clock", "an option that 6,000 records have, sought");
  });

  it("D-93 · a word repeated asks once, whatever options it names: a long paste holds nobody", () => {
    const { store } = filled(":memory:");
    const types = Object.values(store.schema().types);
    const terms = (q: string) => searchTerms(q, types);
    expect(terms("a ".repeat(250))).toBe(terms("a"));
    expect(terms("A cur á curso 7 a 7")).toBe(terms("A curso 7"));
    // Figures one after another are also one number, so theirs stay as they are typed.
    expect(terms("88 88 5")).toBe('(("88"* AND "5"*) OR "88885"*)');
  });

  it("D-93 · a title goes before a number and an option", () => {
    const { store, bill } = filled(":memory:");
    const add = (title: string) =>
      store.create("t_recibo", { f_title: { value: title, label: OWNER } }, { actor: "user" })
        .entity.id;
    const [number, word] = [add("Aula 9876"), add("Docencia de abril")];
    expect(store.search("9876")).toEqual([number, bill]);
    expect(store.search("docencia")).toEqual([word, bill]);
    expect(store.search("docencia", { in: "title" })).toEqual([word]);
  });

  it("D-93 · the index and a text read on its own (a device's copy) say the same of any record and any search", () => {
    const { store } = filled(":memory:");
    let a = 310;
    const dice = (n: number) => {
      a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
      return (a >> 8) % n;
    };
    const pick = <T>(xs: readonly T[]) => xs[dice(xs.length)] as T;
    const PIECES =
      "curso cur docencia inv 45 20 45,20 45.2 1.234 1234 1.234,5 27 2026-27 pa**la**bra *a*b 5*3 [li](https://e.org)no `x`y ~~no~~ta _u_n Ñandú 3,50".split(
        " ",
      );
    const NUMBERS = [0, 7, 45.2, 1234, 1234.5, 0.126, 27, 20, 2026, 1e21, 1e-9, 1234567.891];
    const some = (n: number) => Array.from({ length: 1 + dice(n) }, () => pick(PIECES)).join(" ");
    for (let i = 0; i < 150; i++) {
      const v: Record<string, Value> = {
        f_title: some(2),
        f_nota: some(6),
        f_area: pick(["o_01doc", "o_01inv", null]),
        f_marcas: pick([["o_01cur"], ["o_01cur", "o_01urg"], null]),
        f_horas: pick([...NUMBERS, null]),
        f_importe: pick([{ amount: -pick(NUMBERS), currency: "EUR" }, null]),
      };
      store.create(
        "t_recibo",
        Object.fromEntries(Object.entries(v).map(([k, value]) => [k, { value, label: OWNER }])),
        { actor: "user" },
      );
    }
    const type = store.schema().types.t_recibo as TypeDef;
    const texts = store.list("t_recibo").map(({ entity: e }) => ({
      id: e.id,
      text: foldedText(withTitle(String(e.values.f_title), searchText(type, e.values, e.body))),
    }));
    let found = 0;
    for (let i = 0; i < 600; i++) {
      const q = some(2).slice(0, 1 + dice(14));
      const says = matching(q);
      const here = says ? texts.filter((t) => says(t.text)).map((t) => t.id) : [];
      expect(store.search(q, { type: "t_recibo", limit: 1000 }).sort(), q).toEqual(here.sort());
      found += here.length ? 1 : 0;
    }
    expect(found).toBeGreaterThan(300);
  });

  /** A store with conversations: `say` writes a turn of one, `n` minutes in, as the assistant keeps them. */
  function talks(path: string) {
    const store = openUserStore(path);
    stores.push(store);
    const sys = { actor: "system" as const };
    const fields = {
      request: "text",
      conversation: "text",
      run: "text",
      replies: "longtext",
    } as const;
    const type = { ...def("turn", fields, true), titleField: "f_request" };
    store.applySchema({ op: "create_type", type }, sys);
    const values = (conversation: string, request: string, answer: string) =>
      Object.fromEntries(
        Object.entries({
          f_request: request,
          f_conversation: conversation,
          f_run: "corrida",
          f_replies: answered(answer),
        }).map(([k, value]) => [k, { value, label: OWNER }]),
      );
    return {
      store,
      sys,
      say: (conversation: string, request: string, answer = "", id?: string) =>
        store.create("turn", values(conversation, request, answer), sys, id).entity.id,
    };
  }
  const answered = (text: string) =>
    JSON.stringify([
      {
        component: "text",
        data: { template: { t: "v", value: text, label: { integrity: "model", sources: [] } } },
      },
    ]);

  it("D-93 · what was said in a conversation is found with its last turn that says it, and nothing of how it is kept", () => {
    const { store, sys, say } = talks(":memory:");
    say("c_uno", "¿Cuándo es el dentista?", "El martes.\nLleva la **pala**bra");
    const second = say("c_uno", "cámbialo", "Hecho: dentista el jueves");
    const other = say("c_dos", "Dentista de Eva", "vale");
    const third = say("c_uno", "gracias", "de nada");
    const both = [
      { conversation: "c_dos", turn: other },
      { conversation: "c_uno", turn: second },
    ];
    expect(store.searchTalk("DENTIS")).toEqual(both);
    expect(store.searchTalk("dentista jueves")).toEqual(both.slice(1));
    // After a break of line, and with a format in a part of it.
    for (const q of ["lleva", "palabra"]) expect(store.searchTalk(q), q).toHaveLength(1);
    for (const q of [
      "corrida",
      "integrity",
      "template",
      "c_uno",
      "nlleva",
      "martes jueves",
      "",
      "¿?",
    ])
      expect(store.searchTalk(q), q).toEqual([]);
    // In the trash it is not found; back from it, it is.
    store.remove(second, sys);
    expect(store.searchTalk("jueves")).toEqual([]);
    store.restore(second, sys);
    expect(store.searchTalk("jueves")).toEqual([{ conversation: "c_uno", turn: second }]);
    // One back from the trash is not said last for it.
    expect(store.searchTalk("dentista")).toEqual(both);
    // Written again it says the new, and keeps its place.
    store.update(third, { f_replies: { value: answered("el barranco"), label: OWNER } }, sys);
    expect(store.searchTalk("nada")).toEqual([]);
    expect(store.searchTalk("barranco")).toEqual([{ conversation: "c_uno", turn: third }]);
  });

  it("A-48 · turns of one instant are found in the order they were written, never by their ids' random tail", () => {
    const { store, sys, say } = talks(":memory:");
    const said = Array.from({ length: 24 }, (_, i) => {
      const conversation = `c_${i % 8}`;
      // One instant, and tails that go against the order they are written in.
      const id = newId("e", 1_700_000_000_000, (n) => new Uint8Array(n).fill(31 - i));
      return { conversation, turn: say(conversation, `Dentista ${i}`, "", id) };
    });
    const last = said.slice(-8).reverse();
    expect(store.searchTalk("dentista")).toEqual(last);
    // One back from the trash is not said last for it.
    store.remove(said[17]?.turn as string, sys);
    store.restore(said[17]?.turn as string, sys);
    expect(store.searchTalk("dentista")).toEqual(last);
  });

  it("D-93 · what was said before it is found once indexed again, also what a server of before wrote after going back to it", () => {
    const path = dir();
    const first = talks(path);
    const one = first.say("c_uno", "hola", "El martes.\nLleva el volante");
    const two = first.say("c_dos", "adiós", "hasta luego");
    // The entry of a turn by the rule of before: its values as they are kept.
    const raw = (id: string) =>
      `UPDATE entities_fts SET text = (SELECT json_extract(vals, '$.f_replies') || ' corrida' FROM entities
         WHERE id = '${id}') WHERE entity = '${id}'`;
    let { store } = reopened(
      first as never,
      path,
      `${raw(one)}; ${raw(two)}; DROP INDEX fts_rows_stale; DROP INDEX fts_rows_talk;
       ALTER TABLE fts_rows DROP COLUMN made; ALTER TABLE fts_rows DROP COLUMN talk;
       PRAGMA user_version = ${MIGRATIONS.indexOf(searchRuleMigration)}`,
    );
    expect(store.toIndexAgain()).toBe(2);
    expect(store.searchTalk("volante")).toEqual([]);
    while (step(path));
    expect(store.toIndexAgain()).toBe(0);
    expect(store.searchTalk("lleva volante")).toEqual([{ conversation: "c_uno", turn: one }]);
    const mark = store.version();
    // The server of before (71): it writes `said` with the version, by its own rule, and knows of nothing else.
    ({ store } = reopened(
      { store } as never,
      path,
      `UPDATE fts_rows SET said = said + 1 WHERE entity = '${two}';
       UPDATE entities SET version = version + 1, vals = json_set(vals, '$.f_replies', '${answered("ya\nel barranco")}')
         WHERE id = '${two}';
       ${raw(two)};
       INSERT INTO entities (id, type, vals, created, updated, version) VALUES ('e_01nuevo', 'turn',
         '{"f_request":"nuevo mensaje","f_conversation":"c_tres"}', 1, 1, 1);
       INSERT INTO entities_fts (rowid, entity, title, text) VALUES (900, 'e_01nuevo', 'nuevo mensaje', '');
       INSERT INTO fts_rows (entity, rid, said) VALUES ('e_01nuevo', 900, 1)`,
    ));
    expect(store.toIndexAgain()).toBe(2);
    expect(store.searchTalk("volante")).toHaveLength(1);
    while (step(path));
    expect(store.searchTalk("barranco")).toEqual([{ conversation: "c_dos", turn: two }]);
    expect(store.searchTalk("mensaje")).toEqual([{ conversation: "c_tres", turn: "e_01nuevo" }]);
    expect(store.searchTalk("corrida")).toEqual([]);
    expect(store.toIndexAgain()).toBe(0);
    expect(store.version()).toBe(mark);
  });

  it("D-93 · a word that thousands of turns say is found without reading them", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const { store, say } = talks(":memory:");
    const text = "Una línea de ejemplo con sus palabras.\n".repeat(60);
    store.batch(() => {
      for (let i = 0; i < 8000; i++) say(`c_${i % 400}`, `Mensaje ${i}`, `${text}${i}`);
    });
    const spent = () => {
      const t = cpu();
      expect(store.searchTalk("ejemplo pal")).toHaveLength(400);
      return cpu() - t;
    };
    under(Math.min(spent(), spent(), spent()), 60, "cpu", "a word said in 8,000 turns");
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
    for (const [field, shut, open] of [
      ["f_area", "docencia", "9.876,50"],
      ["f_importe", "9.876,50", "docencia"],
    ] as const) {
      access.setPart(
        { actor: "mcp:tres", type: "t_recibo", field, level: "none" },
        "user:portatil",
      );
      const seen = access.as(["mcp:tres"]);
      expect(seen.search(shut), field).toEqual([]);
      if (field === "f_area") expect(seen.search(open)).toEqual([all.bill]);
    }
    for (const [who, words] of Object.entries(FOUND))
      for (const q of words) {
        const id = all[who as keyof typeof FOUND];
        expect(noNote.search(q), q).toEqual(q === "pegado" ? [] : [id]);
        expect(noPhone.search(q), q).toEqual(
          /\d{2}/.test(q) && [all.contact, all.together, all.whole].includes(id) ? [] : [id],
        );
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
