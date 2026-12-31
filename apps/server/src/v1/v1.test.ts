import { readFileSync } from "node:fs";
import { parseNote } from "@boni/calendar";
import { openUserStore, type UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb } from "../db.ts";
import { DEBT_COLUMNS, MOVEMENT_COLUMNS, seed } from "../seed.test-util.ts";
import { captureScreen, validateCapture } from "./capture.ts";
import { CATALOG, normalizeSpec } from "./contract.ts";
import { money, parseDec, share } from "./decimal.ts";
import { parseDebt, parseMovement } from "./finanzas.ts";
import { FIRST_CHARTS } from "./firstCharts.test-util.ts";
import { movementRecord, slug } from "./movement.ts";
import { V1Service } from "./service.ts";
import { V1Store } from "./store.ts";
import { type MoneyAsks, StoreMoney } from "./storeMoney.ts";

/**
 * The port against the ORIGINAL Python server: golden/v1.json is what the first Boni's server (archived repo boni-pruebas) answered for
 * the same cases (golden/make_golden.py). Every value must be the same.
 */
const golden = JSON.parse(readFileSync(new URL("./golden/v1.json", import.meta.url), "utf8"));
const CATS = [
  "comida/restaurante",
  "comida/supermercado",
  "bebida/cafe",
  "ingreso/nomina",
  "transferencia/ahorro",
  "ocio/cine",
];
/** The accounts that server had written in its code: here they are the ones his movements name (D-169). */
const ACCOUNTS: MoneyAsks = {
  accounts: [
    { value: "efectivo", label: "Efectivo" },
    { value: "revolut", label: "Revolut" },
    { value: "ing", label: "ING" },
  ],
  anyAccount: false,
  category: true,
  merchant: true,
  people: true,
  share: true,
  invited: true,
};
const PEOPLE = new Map(["lucia-ferri", "tomas", "pablo-soler-gil"].map((p) => [p, p]));
/** "[[name|alias]]" → "name": how the Python server named a linked note. */
const unlink = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(unlink)
    : typeof v === "string"
      ? (/^\[\[([^\]|#]+)/.exec(v)?.[1]?.trim() ?? v)
      : v;
const given = (o: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(o).filter(
      ([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0),
    ),
  );
const noteName = (path: string) => (path.split("/").pop() ?? "").replace(/\.md$/, "");

describe("the Boni API v1 gives the Python server's answers", () => {
  it("the capture form, the chart catalogue and the charts it began with", () => {
    expect(captureScreen(null, [], ACCOUNTS)).toEqual(golden.screen);
    expect(captureScreen("revolut", [], ACCOUNTS)).toEqual(golden.screen_revolut);
    expect(CATALOG).toEqual(golden.catalog);
    expect(FIRST_CHARTS.map(normalizeSpec)).toEqual(golden.default_charts);
  });

  it("reads chart definitions as the Pydantic model did, old keys upgraded", () => {
    for (const s of golden.specs) expect(normalizeSpec(s.raw), s.raw.title).toEqual(s.spec);
  });

  it("checks a capture and makes the movement the Python server's note was (its title and properties)", () => {
    for (const c of golden.captures) {
      const created = c.created_at
        ? { date: c.created_at.slice(0, 10), time: c.created_at.slice(11, 16) }
        : null;
      const { draft, errors } = validateCapture(c.values, {
        categories: c.lists ? CATS : null,
        people: c.lists ? PEOPLE : null,
        asks: ACCOUNTS,
        createdAt: created,
        today: c.today,
      });
      const what = JSON.stringify(c.values);
      expect(errors, what).toEqual(c.errors);
      if (c.note === undefined) expect(draft, what).toBeNull();
      else {
        expect(draft, what).not.toBeNull();
        if (!draft) continue;
        const rec = movementRecord(draft, "2026-10-19");
        const note = parseNote(c.note);
        // Its title was the concept and the amount; now the concept alone (problem 308).
        expect(rec.title, what).toBe(/^# (.+) [\d.,]+ EUR$/m.exec(note.body)?.[1]);
        // People are records (here, their ids are the slugs the form offered).
        const { type: _type, ...props } = note.values as Record<string, unknown>;
        const want = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, unlink(v)]));
        expect(given(rec.values), what).toEqual(given(want));
      }
    }
  });

  it("shares, names, categories, movements and debts", () => {
    for (const s of golden.shares)
      expect(money(share(parseDec(s.amount) ?? { n: 0n, scale: 0 }, s.people, s.invited))).toBe(
        s.share,
      );
    for (const s of golden.slugs) expect(slug(s.text, s.max), s.text).toBe(s.slug);
    // A row as Boni reads it: named by its record (here, the note's name), people and links by what they name.
    const asRead = (row: Record<string, unknown> & { path: string }) => ({
      ...(Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k, k === "path" ? v : unlink(v)]),
      ) as Record<string, unknown>),
      id: noteName(row.path),
    });
    for (const m of golden.movements)
      expect(parseMovement(asRead(m.row)), m.row.path).toEqual(m.movement);
    for (const d of golden.debts) expect(parseDebt(asRead(d.row)), d.row.path).toEqual(d.debt);
  });

  describe("option lists, over invented money in Boni", () => {
    let store: UserStore;
    let svc: V1Service;
    let ids: Map<string, string>;
    beforeAll(() => {
      const notes: Record<string, string> = {
        "registros/personas/lucia-ferri.md":
          "---\ntype: person\nsummary: Amiga\n---\n\n# Lucia Ferri\n",
        "registros/personas/tomas.md": "---\ntype: person\n---\n\n# Tomas\n",
        // A debt too, so both lists are read.
        "registros/finanzas/deudas/2026-10-01-lucia-ferri-cena.md":
          '---\ntype: debt\ndate: 2026-10-01\nmovement: "[[2026-10-01-cena]]"\namount: 12.5\ndirection: me-deben\nstatus: pendiente\n---\n',
      };
      for (const c of CATS)
        notes[`registros/finanzas/categorias/${slug(c)}.md`] = `---\nnombre: ${c}\n---\n\n# ${c}\n`;
      for (const m of golden.movements_for_options) {
        const related = m.related.length
          ? `related:\n${m.related.map((r: string) => `  - "[[${r}]]"`).join("\n")}\n`
          : "related: []\n";
        notes[
          `registros/finanzas/movimientos/${m.date.slice(0, 4)}/${m.date.slice(5, 7)}/${m.name}.md`
        ] =
          `---\ntype: movement\ndate: ${m.date}\namount: ${m.amount}\ncategory: ${m.category}\nmerchant: "${m.merchant}"\n${related}status: ${m.status}\nsource: ${m.source}\n---\n`;
      }
      store = openUserStore(":memory:");
      ids = seed(
        store,
        [
          { key: "persona", name: "Persona", folder: "registros/personas/", thirdParty: true },
          { key: "categoria", name: "Categorías", folder: "registros/finanzas/categorias/" },
          {
            key: "movimiento",
            name: "Movimiento",
            folder: "registros/finanzas/movimientos/",
            // Links to notes that are not here stay what they say (as the import kept them).
            fields: {
              ...MOVEMENT_COLUMNS,
              date: "date",
              category: { type: "relation", to: "categoria" },
              related: { type: "multiselect" },
            },
          },
          {
            key: "deuda",
            name: "Deuda",
            folder: "registros/finanzas/deudas/",
            fields: {
              ...DEBT_COLUMNS,
              date: "date",
              movement: { type: "relation", to: "movimiento" },
            },
          },
          { key: "nota", name: "Nota", folder: "" },
        ],
        notes,
      );
      const own = new StoreMoney(store);
      expect(own.debts()).toHaveLength(1);
      svc = new V1Service({
        store: new V1Store(openDb(":memory:")),
        tz: "Europe/Madrid",
        writable: false,
        now: () => Date.UTC(2026, 9, 19, 10, 0),
        moneyOf: () => Object.assign(own, { asks: () => ACCOUNTS }),
      });
    });
    afterAll(() => store.close());

    it("are the Python server's lists, in its order (the categories as a set)", () => {
      const caller = { account: 1, device: "prueba" };
      // Boni keeps a list as a set: the categories (and their groups) come in alphabetical order, not in
      // categorias.md's (a known, accepted difference); every other list is the Python server's, in its order.
      const byValue = (l: { value: string }[]) =>
        [...l].sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
      // A person is offered as her record (its id), named by its title.
      const person = (slugName: string) => ids.get(`registros/personas/${slugName}.md`) ?? slugName;
      for (const o of golden.options) {
        const got = svc.options(caller, o.source, o.q, o.limit) as { value: string }[];
        const want =
          o.source === "people"
            ? o.options.map((x: { value: string }) => ({ ...x, value: person(x.value) }))
            : o.options;
        if (o.source === "categories" || o.source === "groups")
          expect(byValue(got), `${o.source} ${o.q}`).toEqual(byValue(want));
        else expect(got, `${o.source} ${o.q}`).toEqual(want);
      }
    });
  });
});
