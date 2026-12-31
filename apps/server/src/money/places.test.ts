import { randomUUID } from "node:crypto";
import { type FieldDef, label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createByName } from "../byName.ts";
import { openDb } from "../db.ts";
import { V1Service } from "../v1/service.ts";
import { V1Store } from "../v1/store.ts";
import { StoreMoney } from "../v1/storeMoney.ts";
import { entry, moneyStore, movementsIn } from "./bank.test-util.ts";
import { enterLines, keepEntries, makeBankType, planLines, storedLines } from "./bankLines.ts";
import { chooseMoney, moneyCandidates, moneyIn, toColumns } from "./places.ts";

/**
 * D-169 · the money's code works in the collection he gave «Dinero» to, called as he likes and with the columns he
 * has. Invented money, in an account that began empty.
 */
const LABEL = label("own", "personal", [{ kind: "code", id: "test" }]);
const META = { actor: "user" as const, device: "prueba" };
const CALLER = { account: 1, device: "prueba" };
const NOW = Date.UTC(2026, 9, 19, 10);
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
function table(key: string, name: string, more: FieldDef[] = [], on = true): string {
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
          field(`${key}_importe`, "Importe", "number"),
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
    const spent = { id: "c1", title: "x", kind: "number", period: { kind: "this_month" } } as never;
    expect(s.compute(CALLER, spent).total).toBe(12.5);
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
      expect.arrayContaining(["Cuenta", "Estado", "Referencia del banco", "Texto del banco"]),
    );
    expect(names).not.toContain("Moneda");
    const [row] = rows(id);
    expect(row).toMatchObject({ f_casa_importe: -6, f_casa_dia: "2026-10-06" });
    expect(row?.f_tipo ?? null).toBeNull();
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
