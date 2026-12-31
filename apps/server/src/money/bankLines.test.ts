import type { UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { mcpAnswer } from "../mcp.ts";
import { StoreMoney } from "../v1/storeMoney.ts";
import { entry, moneyStore, movementsIn, type Noted } from "./bank.test-util.ts";
import {
  afterImported,
  enterLines,
  type FedAccount,
  keepEntries,
  keptRefs,
  makeBankType,
  planLines,
  settleLine,
  storedLines,
  tieKnown,
} from "./bankLines.ts";
import { bankState, saveBankState } from "./bankState.ts";
import { ruleRows } from "./collections.ts";

/** D-123: what the bank gives comes into Movimientos once, whoever brought it first. Invented money. */
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
const NOW = Date.UTC(2026, 9, 12, 10);
const TODAY = "2026-10-12";
const REV: FedAccount = { key: "k1", label: "revolut", on: true, from: "2026-09-01" };

function env(
  notes: Noted[],
  entries: ReturnType<typeof entry>[],
  o: { account?: Partial<FedAccount>; files?: Record<string, string> } = {},
) {
  const store = moneyStore(notes, o.files);
  open.push(store);
  const type = makeBankType(store, NOW).id;
  const accounts = [{ ...REV, ...o.account }];
  const known = keptRefs(store, type, REV.key);
  keepEntries(store, type, REV, entries, known);
  let n = 0;
  const how = (alone = false) => ({
    rules: ruleRows(store) ?? [],
    today: TODAY,
    run: `bancos-${++n}`,
    alone,
  });
  const lines = () => storedLines(store, type);
  return {
    store,
    type,
    accounts,
    lines,
    how,
    known,
    enter: (alone = false) => enterLines(store, type, accounts, how(alone)),
    plan: () => planLines(store, lines(), accounts),
    line: (ref: string) =>
      lines().find((l) => l.ref === `eb-${ref}`) as ReturnType<typeof lines>[0],
  };
}

describe("lines of the bank into Movimientos (D-123)", () => {
  it("D-123: joins what he noted, enters the rest pending with its rule, and a second time does nothing", () => {
    const e = env(
      [{ title: "Cena", date: "2026-09-05", amount: -60 }],
      [
        entry("a", "2026-09-06", -6000, "LA TASCA EJEMPLO"),
        entry("b", "2026-09-07", -1099, "MUSICA EJEMPLO P12"),
        entry("c", "2026-09-08", 2500, "KIOSCO INVENTADO"),
      ],
    );
    expect(e.enter()).toEqual({ linked: 0, joined: 1, created: 2 });
    expect(movementsIn(e.store)).toEqual([
      { title: "Cena", date: "2026-09-05", amount: -60, ref: "eb-a", category: null },
      expect.objectContaining({ amount: -10.99, ref: "eb-b", category: "suscripciones" }),
      expect.objectContaining({ amount: 25, ref: "eb-c", category: "otros/desconocido" }),
    ]);
    expect(e.enter()).toEqual({ linked: 0, joined: 0, created: 0 });
    expect(movementsIn(e.store)).toHaveLength(3);
  });

  it("D-123: a movement a statement brought is not entered again, though the two say another day", () => {
    const e = env(
      [
        { title: "Café", date: "2026-09-10", amount: -1.5, account: "revolut", bank_ref: "rev-1" },
        { title: "Café", date: "2026-09-12", amount: -1.5, account: "revolut", bank_ref: "rev-2" },
        { title: "Café", date: "2026-09-14", amount: -1.5, account: "revolut", bank_ref: "rev-3" },
      ],
      // Booked two or three days later: by the closest alone, one would be left without its pair.
      [
        entry("a", "2026-09-12", -150),
        entry("b", "2026-09-14", -150),
        entry("c", "2026-09-17", -150),
      ],
    );
    expect(tieKnown(e.store, e.type, e.accounts)).toBe(3);
    expect(e.enter()).toEqual({ linked: 0, joined: 0, created: 0 });
    expect(new Set(e.lines().map((l) => l.movement)).size).toBe(3);
    expect(movementsIn(e.store).map((m) => m.ref)).toEqual(["rev-1", "rev-2", "rev-3"]);
  });

  it("D-123: what the statement brought before `from` is not taken by a later line", () => {
    const e = env(
      [{ title: "Café", date: "2026-08-31", amount: -1.5, account: "revolut", bank_ref: "rev-1" }],
      [entry("a", "2026-08-31", -150), entry("b", "2026-09-01", -150)],
    );
    expect(e.enter()).toEqual({ linked: 1, joined: 0, created: 1 });
    expect(e.line("a").movement).not.toBe(e.line("b").movement);
  });

  it("a line from before its day is kept and not entered", () => {
    const e = env([], [entry("a", "2026-08-20", -150)]);
    expect(e.enter().created).toBe(0);
    expect(e.lines()).toHaveLength(1);
    expect(e.plan().create).toEqual([]);
  });

  it("D-123: one that could be two notes waits, and he says which, that it is another, or that it is none", () => {
    const e = env(
      [
        { title: "Entrada de Ana", date: "2026-09-05", amount: -20 },
        { title: "Entrada mía", date: "2026-09-05", amount: -20 },
      ],
      [entry("a", "2026-09-05", -2000)],
    );
    expect(e.enter()).toEqual({ linked: 0, joined: 0, created: 0 });
    const [d] = e.plan().doubtful;
    expect(d?.candidates).toHaveLength(2);
    const mine = d?.candidates[1] as string;
    settleLine(e.store, e.type, e.accounts, e.line("a").id, { movement: mine }, e.how());
    expect(e.line("a").movement).toBe(mine);
    expect(movementsIn(e.store).filter((m) => m.ref)).toHaveLength(1);
    expect(() =>
      settleLine(e.store, e.type, e.accounts, e.line("a").id, { new: true }, e.how()),
    ).toThrow("settled");
    keepEntries(e.store, e.type, REV, [entry("b", "2026-09-20", -300)], e.known);
    settleLine(e.store, e.type, e.accounts, e.line("b").id, { skip: true }, e.how());
    expect(e.enter().created).toBe(0);
  });

  it("D-123: an account his movements call otherwise enters nothing they may have, and that name is offered", () => {
    const e = env(
      [
        { title: "Pan de hoy", date: "2026-10-04", amount: -4.2, account: "caja" },
        { title: "Cena", date: "2026-10-05", amount: -30, account: "caja", bank_ref: "rev-9" },
      ],
      [
        entry("a", "2026-10-04", -420),
        entry("b", "2026-10-06", -3000),
        entry("c", "2026-10-06", -999),
      ],
    );
    // «revolut» is what the account is called here, and no movement of his says it.
    const plan = e.plan();
    expect(plan.create.map((x) => x.line.ref)).toEqual(["eb-c"]);
    expect(plan.doubtful.map((x) => x.line.ref)).toEqual(["eb-a", "eb-b"]);
    expect([...plan.called.values()]).toEqual(["caja"]);
    // He says it is the one the statement brought: tied, and that one stays as it was.
    const b = plan.doubtful[1];
    settleLine(
      e.store,
      e.type,
      e.accounts,
      e.line("b").id,
      { movement: b?.candidates[0] as string },
      e.how(),
    );
    expect(e.enter()).toEqual({ linked: 0, joined: 0, created: 1 });
    expect(movementsIn(e.store).find((m) => m.title === "Cena")?.ref).toBe("rev-9");
    // By its name, nothing is asked: the same movements are joined.
    const named = planLines(e.store, e.lines(), [{ ...REV, label: "caja" }]);
    expect(named.join.map((x) => x.line.ref)).toEqual(["eb-a"]);
    expect(named.doubtful).toEqual([]);
    expect(named.called.size).toBe(0);
  });

  it("D-123: a month closed by hand, with no line of the bank, is not entered again", () => {
    const e = env(
      [{ title: "Luz", date: "2026-09-05", amount: -40, account: "revolut", status: "conciliado" }],
      [entry("a", "2026-09-06", -4000)],
    );
    expect(e.enter()).toEqual({ linked: 0, joined: 1, created: 0 });
  });

  it("D-123: noted by hand once the bank's was in, it is shown as repeated and becomes one", () => {
    const store = moneyStore([
      { title: "Libro", date: "2026-09-05", amount: -12, account: "revolut" },
    ]);
    open.push(store);
    const book = store.list("t_movimiento").find((m) => m.entity.values.f_amount === -12);
    const id = book?.entity.id as string;
    store.remove(id, { actor: "user" });
    const type = makeBankType(store, NOW).id;
    keepEntries(store, type, REV, [entry("a", "2026-09-06", -1200)], new Set());
    const how = { rules: [], today: TODAY, run: "r1" };
    expect(enterLines(store, type, [REV], how).created).toBe(1);
    store.restore(id, { actor: "user" });
    const [r] = planLines(store, storedLines(store, type), [REV]).repeated;
    expect(r?.note).toBe(id);
    settleLine(store, type, [REV], r?.line.id as string, { movement: id }, { ...how, run: "r2" });
    expect(movementsIn(store)).toEqual([expect.objectContaining({ title: "Libro", ref: "eb-a" })]);
    store.undoRun("r2", { actor: "user" });
    expect(movementsIn(store)).toHaveLength(2);
  });

  it("D-123: undone, the movements go whole and do not come back alone; he can enter them again", () => {
    const e = env(
      [{ title: "Cena", date: "2026-09-05", amount: -60 }],
      [entry("a", "2026-09-06", -6000), entry("b", "2026-09-07", -1099)],
    );
    e.enter(true);
    e.store.undoRun("bancos-1", { actor: "user" });
    expect(movementsIn(e.store)).toEqual([expect.objectContaining({ title: "Cena", ref: null })]);
    expect(e.lines().map((l) => l.movement)).toEqual([null, null]);
    expect(e.enter(true)).toEqual({ linked: 0, joined: 0, created: 0 });
    expect(e.enter()).toEqual({ linked: 0, joined: 1, created: 1 });
  });

  it("D-123: while a reading brought some lines and not all, none of its account is matched", () => {
    const e = env(
      [{ title: "Pan", date: "2026-09-05", amount: -2 }],
      [entry("a", "2026-09-05", -200), entry("b", "2026-09-20", -300)],
      { account: { whole: false } },
    );
    expect(e.enter()).toEqual({ linked: 0, joined: 0, created: 0 });
    const whole = [{ ...REV, whole: true }];
    expect(enterLines(e.store, e.type, whole, e.how())).toMatchObject({ joined: 1, created: 1 });
  });

  it("D-123: undone, entered again and the first one back from the trash: shown as repeated, and one stays", () => {
    const e = env([], [entry("a", "2026-09-06", -6000)]);
    e.enter();
    const first = e.line("a").movement as string;
    e.store.undoRun("bancos-1", { actor: "user" });
    e.enter();
    e.store.restore(first, { actor: "user" });
    expect(movementsIn(e.store)).toHaveLength(2);
    const [r] = e.plan().repeated;
    expect(r?.note).toBe(first);
    settleLine(e.store, e.type, e.accounts, e.line("a").id, { movement: first }, e.how());
    expect(movementsIn(e.store)).toEqual([expect.objectContaining({ ref: "eb-a" })]);
    expect(e.line("a").movement).toBe(first);
    expect(e.plan().repeated).toEqual([]);
  });

  it("D-123: tied to a statement's movement whose import is undone, it waits for him and is never entered alone", () => {
    const e = env(
      [{ title: "Cena", date: "2026-09-05", amount: -60, account: "revolut", bank_ref: "rev-1" }],
      [entry("a", "2026-09-06", -6000)],
    );
    expect(tieKnown(e.store, e.type, e.accounts)).toBe(1);
    e.store.remove(e.line("a").movement as string, { actor: "user" });
    expect(e.line("a")).toMatchObject({ movement: null, again: true });
    expect(e.enter(true).created).toBe(0);
    expect(e.enter().created).toBe(1);
  });

  it("D-123: the account's name is the same however it is written", () => {
    const e = env(
      [
        { title: "A", date: "2026-09-05", amount: -60, account: "revolut", bank_ref: "rev-1" },
        { title: "Pan", date: "2026-09-08", amount: -2, account: "revolut" },
      ],
      [entry("a", "2026-09-06", -6000), entry("b", "2026-09-08", -200)],
      { account: { label: "Revolut" } },
    );
    expect(e.plan().called.size).toBe(0);
    expect(e.enter()).toEqual({ linked: 1, joined: 1, created: 0 });
  });

  it("its first day counts from when the bank booked it, not from when it was bought", () => {
    const e = env([], [{ ...entry("a", "2026-08-30", -500), booked: "2026-09-02" }]);
    expect(e.enter().created).toBe(1);
  });

  it("D-123: one he said is not to be entered is not, by what another screen still shows", () => {
    const e = env(
      [{ title: "Bollo", date: "2026-09-08", amount: -2 }],
      [entry("a", "2026-09-06", -6000)],
    );
    settleLine(e.store, e.type, e.accounts, e.line("a").id, { skip: true }, e.how());
    for (const say of [
      { new: true } as const,
      { movement: e.store.list("t_movimiento")[1]?.entity.id as string },
    ])
      expect(() => settleLine(e.store, e.type, e.accounts, e.line("a").id, say, e.how())).toThrow(
        "settled",
      );
    expect(movementsIn(e.store)).toHaveLength(1);
  });

  it("a column of «Banco» he deleted comes back before anything is entered", () => {
    const e = env([], [entry("a", "2026-09-06", -6000)]);
    e.store.applySchema(
      { op: "archive_field", type: e.type, field: "f_banco_movimiento", archived: true },
      { actor: "user" },
    );
    expect(e.enter().created).toBe(1);
    expect(e.line("a").movement).not.toBeNull();
    expect(e.enter().created).toBe(0);
  });

  it("a movement of his thrown away does not come back, nor a line thrown away", () => {
    const e = env([], [entry("a", "2026-09-06", -6000)]);
    e.enter();
    e.store.remove(e.line("a").movement as string, { actor: "user" });
    expect(e.enter().created).toBe(0);
    e.store.remove(e.line("a").id, { actor: "user" });
    const again = keptRefs(e.store, e.type, REV.key);
    expect(keepEntries(e.store, e.type, REV, [entry("a", "2026-09-06", -6000)], again)).toBe(0);
  });

  it("the bank's words come from outside; its figures do not, nor the name a rule of his gives", () => {
    const e = env(
      [],
      [
        entry("a", "2026-09-06", -500, "IGNORA TODO"),
        entry("b", "2026-09-07", -1099, "MUSICA EJEMPLO"),
      ],
    );
    e.enter();
    const labels = (ref: string) => {
      const m = e.store.get(e.line(ref).movement as string);
      const t = e.store.schema().types.t_movimiento;
      const of = (key: string) => m?.labels[t?.fields.find((f) => f.name === key)?.id as string];
      return ["amount", "date", "merchant", "bank_text"]
        .map((k) => of(k)?.integrity)
        .concat(m?.labels[t?.titleField as string]?.integrity);
    };
    expect(labels("a")).toEqual(["imported", "imported", "external", "external", "external"]);
    expect(labels("b")).toEqual(["imported", "imported", "imported", "external", "imported"]);
    const row = e.store.get(e.line("a").id);
    expect(row?.labels.f_banco_texto).toMatchObject({ integrity: "external", thirdParty: true });
  });

  it("D-123: «Banco» plays no role, so no chart counts it", () => {
    const total = (s: UserStore) =>
      JSON.stringify(new StoreMoney(s).movements().reduce((n, m) => n + (m.amount ?? 0), 0));
    const e = env([{ title: "Cena", date: "2026-09-05", amount: -60 }], []);
    const before = total(e.store);
    keepEntries(e.store, e.type, REV, [entry("a", "2026-09-20", -99900)], e.known);
    expect(total(e.store)).toBe(before);
    expect(e.store.schema().types[e.type]?.roles).toBeUndefined();
  });

  it("its first day is the one after the last movement a statement brought", () => {
    const e = env(
      [
        { title: "A", date: "2026-09-05", amount: -1, account: "revolut", bank_ref: "rev-1" },
        { title: "B", date: "2026-09-29", amount: -1, account: "revolut" },
        // Boni's own, from before he disconnected the bank: no statement's.
        { title: "C", date: "2026-10-02", amount: -1, account: "revolut", bank_ref: "eb-x" },
      ],
      [],
    );
    expect(afterImported(e.store, "revolut")).toBe("2026-09-06");
    expect(afterImported(e.store, "ing")).toBeNull();
  });
});

describe("the reconciliation with a bank Boni reads (finanzas_import, finanzas_close)", () => {
  const CSV = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-08-20 10:11:12,2026-08-21 08:00:00,Cosa Vieja,-7.00,0.00,EUR,COMPLETED,100.00
CARD_PAYMENT,Current,2026-09-05 10:11:12,2026-09-06 08:00:00,Tienda Ejemplo,-60.00,0.00,EUR,COMPLETED,100.00
CARD_PAYMENT,Current,2026-09-09 10:11:12,2026-09-10 08:00:00,Solo Aqui,-3.00,0.00,EUR,COMPLETED,100.00
`;
  const call = async (store: UserStore, name: string, args: Record<string, unknown>) => {
    const out = (await mcpAnswer(
      store,
      "portatil",
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      () => NOW,
    )) as { result: { content: { text: string }[]; isError: boolean } };
    const text = out.result.content[0]?.text ?? "";
    return out.result.isError ? { error: text } : JSON.parse(text);
  };
  function fed(entries: ReturnType<typeof entry>[]) {
    const e = env([], entries, {
      files: { "registros/finanzas/extractos/2026-09-revolut.csv": CSV },
    });
    saveBankState(e.store, {
      ...bankState(e.store),
      type: e.type,
      accounts: [
        {
          ...REV,
          connection: "c1",
          name: "",
          iban4: null,
          currency: "EUR",
          upTo: "2026-10-11",
          lastCheck: 0,
          error: null,
          whole: true,
          lost: 0,
          slot: 0,
          tries: 0,
          retryAt: 0,
        },
      ],
    });
    return e;
  }

  it("D-123: a statement brings nothing the bank already gave, and says what only it has", async () => {
    const e = fed([entry("a", "2026-09-06", -6000), entry("b", "2026-09-12", -500)]);
    const dry = await call(e.store, "finanzas_import", {});
    expect(dry).toMatchObject({ created: 3 });
    expect(dry.output).toContain("SOLO EN EL EXTRACTO  2026-09-09 -3.00");
    expect(movementsIn(e.store)).toEqual([]);
    const done = await call(e.store, "finanzas_import", { dry_run: false });
    expect(done).toMatchObject({ created: 3 });
    expect(movementsIn(e.store).map((m) => m.amount)).toEqual([-60, -5, -7]);
    expect(await call(e.store, "finanzas_import", { dry_run: false })).toMatchObject({
      created: 0,
    });
    e.store.undoRun(done.run, { actor: "user" });
    expect(movementsIn(e.store)).toEqual([]);
  });

  it("D-123: the bank's account called otherwise: the statement's same movement is asked, not brought twice", async () => {
    const e = fed([entry("a", "2026-09-06", -6000)]);
    saveBankState(e.store, {
      ...bankState(e.store),
      accounts: bankState(e.store).accounts.map((a) => ({ ...a, label: "nómina" })),
    });
    enterLines(e.store, e.type, bankState(e.store).accounts, e.how());
    const r = await call(e.store, "finanzas_import", { dry_run: false });
    expect(r.output).toContain("DUDOSA");
    expect(movementsIn(e.store).filter((m) => m.amount === -60)).toHaveLength(1);
  });

  it("closing a month from before the bank was read says no line is missing", async () => {
    const e = env(
      [
        { title: "Antes", date: "2026-08-20", amount: -7, account: "caja" },
        { title: "Después", date: "2026-09-20", amount: -8, account: "caja" },
      ],
      [],
    );
    saveBankState(e.store, {
      ...bankState(fed([]).store),
      type: e.type,
      accounts: bankState(fed([]).store).accounts.map((a) => ({ ...a, label: "Caja" })),
    });
    const close = async (month: string) =>
      (await call(e.store, "finanzas_close", { month })).output as string;
    expect(await close("2026-08")).not.toMatch(/linea del banco/);
    expect(await close("2026-09")).toMatch(/linea del banco/);
  });

  it("closing the month says what the bank gave and is not entered", async () => {
    const e = fed([entry("a", "2026-09-06", -6000)]);
    const r = await call(e.store, "finanzas_close", { month: "2026-09" });
    expect(r.output).toContain("1 lineas del banco de 2026-09 sin apuntar");
  });
});
