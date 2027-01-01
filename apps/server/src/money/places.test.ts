import { randomUUID } from "node:crypto";
import { type FieldDef, label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { currencyOf } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createByName } from "../byName.ts";
import { openDb } from "../db.ts";
import { V1Service } from "../v1/service.ts";
import { V1Store } from "../v1/store.ts";
import { StoreMoney } from "../v1/storeMoney.ts";
import { entry, moneyStore, movementsIn } from "./bank.test-util.ts";
import { enterLines, keepEntries, makeBankType, planLines, storedLines } from "./bankLines.ts";
import { closesMonths, monthFacts } from "./month.ts";
import { closeMonthOf, settleMovements } from "./monthWrites.ts";
import { chooseMoney, keepMoney, moneyCandidates, moneyIn, toColumns } from "./places.ts";
import { reconcileImport } from "./service.ts";

/**
 * D-169 · the money's code works in the collection he gave «Dinero» to, called as he likes and with the columns he
 * has. Invented money, in an account that began empty.
 */
const LABEL = label("own", "personal", [{ kind: "code", id: "test" }]);
const META = { actor: "user" as const, device: "prueba" };
const CALLER = { account: 1, device: "prueba" };
const NOW = Date.UTC(2026, 9, 19, 10);
const SPENT = {
  id: "c1",
  title: "x",
  kind: "number",
  period: { kind: "this_month" },
} as never;
const REV = { key: "k1", label: "revolut", on: true, from: "2026-09-01" };

let store: UserStore;
beforeEach(() => {
  store = openUserStore(":memory:");
});
afterEach(() => store.close());

const field = (id: string, name: string, type: FieldDef["type"], options?: string[]): FieldDef => ({
  id: `f_${id}`,
  key: id,
  name,
  type,
  label: LABEL,
  ...(options
    ? { options: options.map((o, i) => ({ id: `o_${id}_${i}`, name: o, label: LABEL })) }
    : {}),
});
/** A table as he makes it, with what he wants to note, and then «Dinero» on. */
function table(
  key: string,
  name: string,
  more: FieldDef[] = [],
  on = true,
  amount: FieldDef["type"] = "number",
): string {
  const id = `t_${key}`;
  store.applySchema(
    {
      op: "create_type",
      type: {
        id,
        key,
        name,
        titleField: `f_${key}_que`,
        sensitivity: "personal",
        schemaVersion: 1,
        label: LABEL,
        fields: [
          field(`${key}_que`, "Qué", "text"),
          field(`${key}_dia`, "Día", "date"),
          field(`${key}_importe`, "Importe", amount),
          ...more,
        ],
      },
    },
    META,
  );
  if (on) give(id, key);
  return id;
}
const give = (id: string, key: string, category?: string) =>
  store.applySchema(
    {
      op: "set_roles",
      type: id,
      roles: {
        date: `f_${key}_dia`,
        amount: `f_${key}_importe`,
        ...(category ? { category } : {}),
      },
    },
    META,
  );
const v1 = () =>
  new V1Service({
    store: new V1Store(openDb(":memory:")),
    tz: "Europe/Madrid",
    writable: true,
    now: () => NOW,
    moneyOf: () => new StoreMoney(store),
    intoBoni: (_account, movement, device) => {
      const type = moneyIn(store).movements as string;
      return createByName(
        store,
        type,
        { ...movement, values: toColumns(store, type, movement.values) },
        device,
      );
    },
  });
const note = (s: V1Service, values: Record<string, unknown>) =>
  s.action(CALLER, {
    action: "expenses.capture",
    client_id: randomUUID(),
    created_at: null,
    values: { kind: "gasto", amount: 12.5, date: "2026-10-19", concept: "Cuerdas", ...values },
  });
const rows = (type: string) => store.entities(type).map((e) => e.values);
/** Every field id of the form, whatever it is inside of. */
const asked = (s: V1Service): string[] => {
  const ids: string[] = [];
  const walk = (x: unknown): void => {
    if (!x || typeof x !== "object") return;
    const { id } = x as { id?: unknown };
    if (typeof id === "string") ids.push(id);
    Object.values(x).forEach(walk);
  };
  walk(s.screen(CALLER, "capture-expense"));
  return ids;
};

describe("which collection keeps his money (D-169)", () => {
  it("D-169: none in an empty account; the one with a day and an amount he gave «Dinero» to, called as he likes", () => {
    expect(moneyIn(store).movements).toBeNull();
    const id = table("gastos_de_casa", "Gastos de casa", [], false);
    expect(moneyIn(store).movements).toBeNull();
    give(id, "gastos_de_casa");
    expect(moneyIn(store)).toEqual({ movements: id, debts: null, categories: null, rules: null });
  });

  it("D-169: with several, the first stays the one until he chooses another; one that cannot be is refused", () => {
    const a = table("viajes", "Viajes");
    const b = table("casa", "Casa");
    const c = table("libros", "Libros", [], false);
    expect(moneyCandidates(store.schema())).toEqual([a, b]);
    expect(moneyIn(store).movements).toBe(a);
    expect(chooseMoney(store, c)).toBe(false);
    expect(chooseMoney(store, b)).toBe(true);
    expect(moneyIn(store).movements).toBe(b);
    // The chosen one goes to the trash: the other is left.
    store.applySchema({ op: "archive_type", type: b, archived: true } as never, META);
    expect(moneyIn(store).movements).toBe(a);
  });

  it("D-169: «Banco», which has a day and an amount too, is never one of them", () => {
    table("casa", "Casa");
    const bank = makeBankType(store, NOW).id;
    store.applySchema(
      { op: "set_roles", type: bank, roles: { date: "f_banco_fecha", amount: "f_banco_importe" } },
      META,
    );
    expect(moneyCandidates(store.schema())).toEqual(["t_casa"]);
  });
});

describe("what stays where it was (D-169)", () => {
  it("D-169: a table with a day and an amount never takes the money from the one it is in", () => {
    // Made before it gave «Dinero» to it, and with an expense in the other already.
    const early = table("viajes", "Viajes", [], false);
    const id = table("casa", "Casa");
    expect(note(v1(), {}).status).toBe("ok");
    keepMoney(store);
    give(early, "viajes");
    expect(moneyIn(store).movements).toBe(id);
  });

  it("D-169: the collections of the first Boni go before any other, and what is owed is no movement", () => {
    const early = table("viajes", "Viajes");
    moneyStore([], {}, store);
    expect(moneyCandidates(store.schema())).toEqual(["t_movimiento", early]);
    store.applySchema(
      { op: "set_roles", type: "t_deuda", roles: { date: "f_date", amount: "f_amount" } },
      META,
    );
    expect(moneyCandidates(store.schema())).toEqual(["t_movimiento", early]);
    expect(moneyIn(store).debts).toBe("t_deuda");
  });

  it("D-169: with its categories in the trash, a movement goes on being what it was", () => {
    const transfer = `---\ndate: 2026-10-05\namount: -100\ncategory: "[[ahorro]]"\n---\n\n# Hucha\n`;
    const dir = "registros/finanzas";
    moneyStore(
      [{ title: "Cena", date: "2026-10-06", amount: -6 }],
      {
        [`${dir}/categorias/ahorro.md`]: "---\nnombre: transferencia/hucha\n---\n\n# ahorro\n",
        [`${dir}/movimientos/hucha.md`]: transfer,
      },
      store,
    );
    const spent = () => v1().compute(CALLER, SPENT).total;
    expect(spent()).toBe(6);
    store.applySchema({ op: "archive_type", type: "t_categoria", archived: true }, META);
    expect(spent()).toBe(6);
  });
});

describe("a quick expense in a table of his (D-169)", () => {
  it("D-169: the form asks only for what the table has, and what is noted lands in its columns", () => {
    const tipo = field("tipo", "Tipo", "select", ["Comida", "Escalada"]);
    const id = table("casa", "Casa", [tipo]);
    give(id, "casa", tipo.id);
    const s = v1();
    const ids = asked(s);
    expect(ids).toEqual(expect.arrayContaining(["amount", "category", "date"]));
    for (const no of ["account", "merchant", "people", "my_share", "invited"])
      expect(ids).not.toContain(no);
    expect(note(s, { category: "Escalada" }).status).toBe("ok");
    expect(note(s, { category: "Comida", kind: "ingreso", amount: 3 }).status).toBe("ok");
    expect(rows(id)).toEqual([
      expect.objectContaining({ f_casa_que: "Cuerdas", f_casa_importe: -12.5, f_tipo: "o_tipo_1" }),
      expect.objectContaining({ f_casa_importe: 3, f_tipo: "o_tipo_0" }),
    ]);
    // Nothing was added to his table for it.
    expect(store.schema().types[id]?.fields).toHaveLength(4);
    // His categories do not say which are spending: the sign does.
    expect(s.compute(CALLER, SPENT).total).toBe(12.5);
  });

  it("D-169: with no category column none is asked for; what he typed for a column that went is refused, not lost", () => {
    const id = table("casa", "Casa");
    const s = v1();
    expect(asked(s)).not.toContain("category");
    expect(note(s, {}).status).toBe("ok");
    expect(rows(id)).toHaveLength(1);
    const r = note(s, { category: "Comida" });
    expect(r.status).toBe("invalid");
    expect(JSON.stringify(r)).toContain("Ese campo ya no está en el formulario");
    expect(rows(id)).toHaveLength(1);
  });
});

describe("the columns he has (D-169)", () => {
  it("D-169: an amount with its currency inside is written and read like any other", () => {
    const id = table("casa", "Casa", [], false, "money");
    give(id, "casa");
    const s = v1();
    expect(note(s, {}).status).toBe("ok");
    expect(rows(id)[0]?.f_casa_importe).toEqual({ amount: -12.5, currency: "EUR" });
    expect(s.compute(CALLER, SPENT).total).toBe(12.5);
  });

  it("D-169: one called as the money's own, of another type or for something else, is not asked for nor written on", () => {
    const id = table("casa", "Casa", [
      { ...field("account", "Account", "relation"), relation: { target: "t_casa", many: false } },
      field("time", "Time", "number"),
      field("category", "Category", "text"),
      field("status", "Status", "select", ["Pagado"]),
      field("source", "Source", "select", ["Tienda"]),
    ]);
    const s = v1();
    const ids = asked(s);
    for (const no of ["account", "category"]) expect(ids).not.toContain(no);
    expect(note(s, {}).status).toBe("ok");
    expect(note(s, { account: "revolut" }).status).toBe("invalid");
    const [row] = rows(id);
    for (const no of ["f_account", "f_time", "f_category", "f_status", "f_source"])
      expect(row?.[no] ?? null).toBeNull();
    const options = store.schema().types[id]?.fields.flatMap((f) => f.options?.map((o) => o.name));
    expect(options?.filter(Boolean)).toEqual(["Pagado", "Tienda"]);
  });

  it("D-169: his «Cuenta» is the account: a list, its options; a text, the ones he has written", () => {
    const id = table("casa", "Casa", [field("cuenta", "Cuenta", "text")]);
    createByName(store, id, { title: "Pan", values: { Cuenta: "banco azul" } }, "prueba");
    expect(new StoreMoney(store).asks()).toMatchObject({
      accounts: [{ value: "efectivo" }, { value: "banco azul" }],
      anyAccount: true,
    });
    expect(note(v1(), { account: "banco azul" }).status).toBe("ok");
    expect(rows(id).map((r) => r.f_cuenta)).toEqual(["banco azul", "banco azul"]);
    const other = table("otra", "Otra", [field("cuenta2", "Cuenta", "select", ["Tarjeta"])]);
    chooseMoney(store, other);
    expect(new StoreMoney(store).asks()).toMatchObject({
      accounts: [{ value: "Tarjeta" }],
      anyAccount: false,
    });
  });

  it("D-169: a category called as one of the first Boni's does not turn the sign off", () => {
    const tipo = field("tipo", "Tipo", "select", ["Comida", "Nómina", "inversiones"]);
    const id = table("casa", "Casa", [tipo]);
    give(id, "casa", tipo.id);
    const s = v1();
    note(s, { kind: "ingreso", amount: 1000, category: "Nómina" });
    note(s, { category: "Comida" });
    expect(s.compute(CALLER, SPENT).total).toBe(12.5);
    const income = { ...(SPENT as object), measure: "income" } as never;
    expect(s.compute(CALLER, income).total).toBe(1000);
  });
});

describe("closing a month in a table of his (D-169)", () => {
  const write = { meta: { ...META, actor: "agent" as const, run: "r1" }, today: "2026-10-19" };
  it("D-169: with neither categories nor debts nothing of them is missing, and the month closes", () => {
    const id = table("casa", "Casa");
    note(v1(), {});
    expect(closesMonths(store)).toBe(true);
    const facts = monthFacts(store, { month: "2026-10", today: "2026-10-19" });
    expect(facts).toMatchObject({ ready: 1, pending: 1, left: [], asks: [] });
    expect(closeMonthOf(store, "2026-10", { ...write, atMost: 1 }).closed).toBe(1);
    expect(closeMonthOf(store, "2026-10", { ...write, atMost: 1 }).closed).toBe(0);
    expect(rows(id)).toEqual([expect.objectContaining({ f_money_status: "conciliado" })]);
  });

  it("D-169: a category that is a list is asked with its options, and his answer goes in it", () => {
    const tipo = field("tipo", "Tipo", "select", ["Comida", "Escalada"]);
    const id = table("casa", "Casa", [tipo]);
    give(id, "casa", tipo.id);
    const made = createByName(
      store,
      id,
      { title: "Cuerdas", values: { f_casa_dia: "2026-10-05", f_casa_importe: -9 } },
      "prueba",
    );
    const { asks } = monthFacts(store, { month: "2026-10", today: "2026-10-19" });
    expect(asks).toMatchObject([
      { what: "category", ids: [made], may: [{ id: "Comida" }, { id: "Escalada" }] },
    ]);
    const answer = (to: string) =>
      settleMovements(store, [made], { what: "category", to }, LABEL, {
        ...write,
        seen: asks[0]?.seen ?? "",
      });
    expect(() => answer("Otra")).toThrow("bad-answer");
    expect(answer("Escalada")).toBe(1);
    expect(rows(id)[0]?.f_tipo).toBe("o_tipo_1");
    expect(closeMonthOf(store, "2026-10", { ...write, atMost: 1 }).closed).toBe(1);
  });
});

describe("the bank in a table of his (D-169)", () => {
  const bank = () => {
    const type = makeBankType(store, NOW).id;
    keepEntries(store, type, REV, [entry("a", "2026-10-06", -600)], new Set());
    return type;
  };
  let n = 0;
  const enter = (type: string) =>
    enterLines(store, type, [REV], {
      rules: [],
      today: "2026-10-19",
      run: `bancos-${++n}`,
      alone: false,
    });

  it("D-169: a line goes into its columns, and what the bank needs is made there with a name he can read", () => {
    const tipo = field("tipo", "Tipo", "select", ["Comida"]);
    const id = table("casa", "Casa", [tipo]);
    give(id, "casa", tipo.id);
    const type = bank();
    expect(enter(type)).toMatchObject({ created: 1 });
    expect(enter(type)).toMatchObject({ created: 0 });
    const names = store.schema().types[id]?.fields.map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining(["Cuenta", "Conciliación", "Referencia del banco", "Texto del banco"]),
    );
    expect(names).not.toContain("Moneda");
    const [row] = rows(id);
    expect(row).toMatchObject({ f_casa_importe: -6, f_casa_dia: "2026-10-06" });
    expect(row?.f_tipo ?? null).toBeNull();
  });

  it("D-169: a currency that is not the euro gets its column; undone, the columns stay for what came later", () => {
    const id = table("casa", "Casa");
    const type = bank();
    enter(type);
    keepEntries(
      store,
      type,
      REV,
      [{ ...entry("j", "2026-10-07", -90000), currency: "JPY" }],
      new Set(),
    );
    enter(type);
    const run = `bancos-${n - 1}`;
    store.undoRun(run, { actor: "user" });
    expect(rows(id)).toHaveLength(1);
    expect(rows(id)[0]).toMatchObject({ f_money_currency: "JPY", f_money_account: "revolut" });
    // Read from that column by every total and chart: a yen is not a euro.
    const fields = store.schema().types[id]?.fields ?? [];
    expect(currencyOf(fields, rows(id)[0] ?? {}, -90000)).toBe("JPY");
  });

  it("D-169: what a statement brought to one table does not come in again to another", () => {
    const [a, b] = [table("viajes", "Viajes"), table("casa", "Casa")];
    const csv = [
      "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
      "CARD_PAYMENT,Current,2026-10-05 10:00:00,2026-10-05 12:00:00,Tienda Ejemplo,-9.00,0.00,EUR,COMPLETED,1.00",
    ].join("\n");
    const files = {
      files: () => ["revolut.csv"],
      readBytes: () => new TextEncoder().encode(csv),
    };
    const bring = () => reconcileImport(store, files, { apply: true, today: "2026-10-19" });
    expect(bring().created).toHaveLength(1);
    chooseMoney(store, b);
    expect(bring().created).toHaveLength(0);
    expect([a, b].map((t) => rows(t).length)).toEqual([1, 0]);
  });

  it("D-169: choosing another table leaves what is entered where it is, and enters none of it again", () => {
    const [a, b, c] = [table("viajes", "Viajes"), table("casa", "Casa"), table("otra", "Otra")];
    const type = bank();
    enter(type);
    for (const [place, ref] of [
      [b, "b"],
      [c, "c"],
    ] as const) {
      chooseMoney(store, place);
      keepEntries(store, type, REV, [entry(ref, "2026-10-08", -100)], new Set());
      expect(enter(type)).toMatchObject({ created: 1 });
      expect(planLines(store, storedLines(store, type), [REV]).create).toEqual([]);
    }
    expect([a, b, c].map((t) => rows(t).length)).toEqual([1, 1, 1]);
    // Back in the first, nothing comes in again either.
    chooseMoney(store, a);
    expect(enter(type)).toMatchObject({ created: 0 });
    // Each line still says which movement it is.
    const tied = storedLines(store, type).map((l) => store.get(l.movement ?? "")?.entity.type);
    expect(tied.sort()).toEqual([a, b, c].sort());
  });

  it("D-169: an account with the columns of always keeps its collections, and gains no column", () => {
    store.close();
    store = moneyStore([{ title: "Cena", date: "2026-10-06", amount: -6 }]);
    expect(moneyIn(store)).toMatchObject({
      movements: "t_movimiento",
      debts: "t_deuda",
      categories: "t_categoria",
      rules: "t_regla",
    });
    const before = store.schema().types.t_movimiento?.fields.map((f) => f.id);
    expect(enter(bank())).toMatchObject({ joined: 1, created: 0 });
    expect(movementsIn(store)).toHaveLength(1);
    expect(store.schema().types.t_movimiento?.fields.map((f) => f.id)).toEqual(before);
  });
});
