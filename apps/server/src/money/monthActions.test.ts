import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, fakePlanner, type TurnResult } from "@boni/agent";
import { label } from "@boni/entities";
import { setLanguage } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jsBox } from "../../../../packages/agent/test/convert.test-util.ts";
import { AgentHost } from "../agent.ts";
import { createByName } from "../byName.ts";
import { addFile } from "../data.ts";
import { FILE_FIELD, FOLDER_FIELD } from "../paths.ts";
import { screenOf, screenRefs } from "../screen.ts";
import { seed, type TypeSpec } from "../seed.test-util.ts";
import { entry } from "./bank.test-util.ts";
import { enterLines, keepEntries, makeBankType, storedLines } from "./bankLines.ts";
import { bankState, saveBankState } from "./bankState.ts";
import { storeNotes } from "./book.ts";
import { categoryIds, categoryRows } from "./collections.ts";
import { MonthError, monthFacts } from "./month.ts";
import {
  bringIn,
  closeMonthOf,
  type Settle,
  settleBankLine,
  settleMovements,
} from "./monthWrites.ts";
import { planCloseOf } from "./service.ts";

/**
 * D-152 · a month closed by talking: Boni says how it stands, brings in what the bank gave on his «Sí», asks what is
 * missing, writes his answers and closes what is complete. The server's own registry and policy, a planner that gives
 * the plan `money.month` describes, and invented money.
 */
const DIR = "registros/finanzas";
const FILES: Record<string, string> = {
  [`${DIR}/categorias/restaurante.md`]:
    "---\nnombre: comida/restaurante\ntipo: gasto\n---\n\n# comida/restaurante\n",
  [`${DIR}/categorias/caprichos.md`]:
    "---\nnombre: comida/caprichos\ntipo: gasto\n---\n\n# comida/caprichos\n",
  [`${DIR}/categorias/ocio.md`]:
    "---\nnombre: ocio/conciertos\ntipo: gasto\n---\n\n# ocio/conciertos\n",
  [`${DIR}/categorias/nomina.md`]:
    "---\nnombre: ingreso/nomina\ntipo: ingreso\n---\n\n# ingreso/nomina\n",
  [`${DIR}/categorias/suscripciones.md`]:
    "---\nnombre: suscripciones\ntipo: gasto\n---\n\n# suscripciones\n",
  [`${DIR}/categorias/desconocido.md`]:
    "---\nnombre: otros/desconocido\ntipo: gasto\n---\n\n# otros/desconocido\n",
  [`${DIR}/reglas/musica.md`]:
    '---\ntexto: musica ejemplo\ncomercio: Música Ejemplo\ncategoria: "[[suscripciones]]"\n---\n\n# musica\n',
  "registros/personas/ana.md": "---\ntype: person\n---\n\n# Ana Ejemplo\n",
  "registros/personas/luis.md": "---\ntype: person\n---\n\n# Luis Ejemplo\n",
  [`${DIR}/movimientos/concierto.md`]:
    '---\ndate: 2026-08-20\namount: -40\ncurrency: EUR\nmy_share: 20\naccount: revolut\ncategory: ocio/conciertos\nmerchant: Sala Ejemplo\npeople: ["[[ana]]"]\ninvited:\nsettles: x\nstatus: conciliado\nsource: manual\nbank_ref: rev-viejo\nbank_text: SALA\n---\n\n# Concierto\n',
  [`${DIR}/movimientos/cena.md`]:
    '---\ndate: 2026-09-05\namount: -60\ncurrency: EUR\nmy_share:\naccount: revolut\ncategory: comida/restaurante\nmerchant:\npeople: ["[[ana]]", "[[luis]]"]\ninvited:\nsettles:\nstatus: pendiente\nsource: manual\nbank_ref:\nbank_text:\n---\n\n# Cena cumple\n',
  [`${DIR}/movimientos/cafe-1.md`]:
    "---\ndate: 2026-09-08\namount: -1.5\ncurrency: EUR\naccount: revolut\ncategory: comida/restaurante\nstatus: pendiente\nsource: manual\nbank_ref:\n---\n\n# Café uno\n",
  [`${DIR}/movimientos/cafe-2.md`]:
    "---\ndate: 2026-09-08\namount: -1.5\ncurrency: EUR\naccount: revolut\ncategory: comida/restaurante\nstatus: pendiente\nsource: manual\nbank_ref:\n---\n\n# Café dos\n",
  [`${DIR}/deudas/ana.md`]:
    '---\nperson: "[[ana]]"\nmovement: "[[concierto]]"\namount: 20\ndirection: me-deben\nstatus: pendiente\ndate: 2026-08-20\n---\n\n# Ana concierto\n',
};
const HEAD =
  "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n";
const line = (day: string, text: string, amount: string) =>
  `CARD_PAYMENT,Current,2026-09-${day} 12:00:00,2026-09-${day} 13:00:00,${text},${amount},0.00,EUR,COMPLETED,100.00\n`;
const STATEMENT = `${HEAD}${line("02", "MUSICA EJEMPLO", "-10.99")}${line("05", "LA TASCA EJEMPLO", "-60.00")}${line("08", "CAFETERIA EJEMPLO", "-1.50")}${line("10", "KIOSKO EJEMPLO", "-3.50")}${line("12", "KIOSKO EJEMPLO", "-4.00")}${line("20", "Bizum de alguien", "20.00")}`;

const TYPES: TypeSpec[] = [
  { key: "persona", name: "Persona", folder: "registros/personas/", thirdParty: true },
  {
    key: "categoria",
    name: "Categorías",
    folder: `${DIR}/categorias/`,
    fields: { tipo: { type: "select", options: ["gasto", "ingreso", "otro"] } },
  },
  {
    key: "regla",
    name: "Reglas",
    folder: `${DIR}/reglas/`,
    fields: { categoria: { type: "relation", to: "categoria" } },
  },
  {
    key: "movimiento",
    name: "Movimiento",
    folder: `${DIR}/movimientos/`,
    sensitivity: "sensitive",
    fields: {
      date: "date",
      amount: "number",
      my_share: "number",
      category: { type: "relation", to: "categoria" },
      people: { type: "relation", to: "persona", many: true },
      invited: { type: "relation", to: "persona", many: true },
      settles: "text",
      status: { type: "select", options: ["pendiente", "conciliado"] },
    },
  },
  {
    key: "deuda",
    name: "Deuda",
    folder: `${DIR}/deudas/`,
    sensitivity: "sensitive",
    thirdParty: true,
    fields: {
      date: "date",
      amount: "number",
      person: { type: "relation", to: "persona" },
      movement: { type: "relation", to: "movimiento" },
      status: { type: "select", options: ["pendiente", "pagada"] },
    },
  },
  { key: "archivo", name: "Archivos", folder: `${DIR}/`, files: true },
];

const lit = (v: unknown) => ({ lit: v });
const ref = (v: string) => ({ ref: v });
const personal = { kind: "turn", trust: "personal", device: "portatil-ejemplo" } as const;
const call = (id: string, tool: string, args: Record<string, unknown>, when?: string) => ({
  id,
  op: "call",
  tool,
  args,
  ...(when ? { when: ref(when) } : {}),
});
const say = (id: string, a: string) => ({
  id,
  op: "reply",
  component: "text",
  data: { template: lit("{a}"), a: ref(a) },
});
/** The plan `money.month` tells of, whole. */
const closing = (month = "2026-09") => [
  call("a", "money.month", { month: lit(month) }),
  call("b", "money.bring", { lines: ref("$a.to_bring") }, "$a.to_bring"),
  call("m", "money.month", { month: lit(month) }),
  ...[0, 1, 2, 3, 4].flatMap((i) => {
    const at = `$m.asks[${i}]`;
    return [
      {
        id: `q${i}`,
        op: "ask",
        control: "choice",
        when: ref(`${at}.n`),
        prompt: ref(`${at}.ask`),
        options: ref(`${at}.may`),
      },
      call(
        `s${i}`,
        "money.settle",
        {
          id: ref(`${at}.id`),
          what: ref(`${at}.what`),
          to: ref(`$q${i}.id`),
          seen: ref(`${at}.seen`),
        },
        `${at}.n`,
      ),
    ];
  }),
  {
    id: "ql",
    op: "ask",
    control: "choice",
    when: ref("$m.lines[0].n"),
    prompt: ref("$m.lines[0].ask"),
    options: ref("$m.lines[0].may"),
  },
  call("l", "money.line", { line: ref("$m.lines[0].id"), is: ref("$ql.id") }, "$m.lines[0].n"),
  call("c", "money.close", { month: lit(month), pending: ref("$m.pending") }),
  say("r", "$c.summary"),
];

let dir: string;
let host: AgentHost;
let conversation: string;
let clock: number;
let ids: Map<string, string>;
const plans: unknown[][] = [];
/** What the planner was given each time, but its own words: the tools by their names, the conversation as it came. */
const given: string[] = [];

const store = () => host.store(1);
const turn = (text: string, steps: unknown[], pointed?: string) => {
  plans.push(steps);
  clock += 60_000;
  const refs = pointed ? screenRefs({ pointed: [{ kind: "row", id: pointed }] }) : null;
  const screen = refs ? screenOf(store(), refs) : null;
  return host
    .agent(1)
    .turn({ text, origin: personal, conversation, ...(screen ? { screen } : {}) });
};
const yes = (r: TurnResult) => host.agent(1).confirm(r.run, String(r.pending?.id), "personal");
const shown = (r: TurnResult) => {
  const p = r.pending;
  if (p?.kind !== "ask") throw new Error(`no question: ${r.status} ${r.error} ${p?.kind}`);
  const text = (v: unknown): string => {
    const x = v as { t: string; value?: unknown; fields?: Record<string, unknown> };
    if (x.t === "v") return String(x.value);
    return text(x.fields?.title ?? x.fields?.nombre ?? Object.values(x.fields ?? {})[0]);
  };
  return { prompt: text(p.prompt), options: p.options.map(text) };
};
const pick = (r: TurnResult, option: string) => {
  const choice = shown(r).options.indexOf(option);
  if (choice < 0) throw new Error(`no answer «${option}» in ${shown(r).options.join(" | ")}`);
  return host.agent(1).answer(r.run, String(r.pending?.id), { choice });
};
const texts = (r: TurnResult) =>
  r.replies.flatMap((x) => (x.data as Record<string, { value?: unknown }>).a?.value ?? []);
const movements = () =>
  Object.fromEntries(
    storeNotes(store())("t_movimiento").map((n) => [`${n.title}|${n.fm.date}`, n.fm]),
  );
const debts = () => storeNotes(store())("t_deuda");
const statement = (text: string, name: string) =>
  createByName(
    store(),
    "t_archivo",
    {
      title: name,
      values: {
        [FOLDER_FIELD]: `${DIR}/extractos`,
        [FILE_FIELD]: store().putFile(new TextEncoder().encode(text), "text/csv"),
      },
    },
    "portatil-ejemplo",
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-mes-"));
  clock = Date.UTC(2026, 9, 12, 10);
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    const { tools, history, screen } = (req as { input: Record<string, unknown> }).input;
    const names = (tools as { name: string }[]).map((t) => t.name);
    given.push(JSON.stringify({ names, history, screen }));
    return {
      json: { version: 1, steps: plans.shift() ?? [] },
      usage: { input: 1, output: 1 },
      model: "fake",
    };
  };
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    now: () => clock,
    tz: "Europe/Madrid",
  });
  host.turnBox = jsBox();
  ids = seed(store(), TYPES, { ...FILES, [`${DIR}/extractos/2026-09-revolut.csv`]: STATEMENT });
  conversation = createConversation(store(), { now: clock });
  plans.length = given.length = 0;
});
afterEach(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a month closed by talking (D-152)", () => {
  it("D-152 · says how it stands, brings in on his «Sí», asks what is missing, writes it and closes; Undo takes it all back", async () => {
    const before = JSON.stringify(movements());
    let r = await turn("cierra septiembre", closing());
    // Nothing is written until he says yes to what the bank brings.
    expect([r.status, r.error, r.pending?.kind]).toEqual(["waiting", null, "confirm"]);
    const view = r.pending?.kind === "confirm" ? r.pending.view : null;
    expect(view?.title).toBe("Apuntar lo del banco");
    expect(view?.rows.map((x) => [x.value, x.detail])).toEqual([
      [
        "5",
        "4 nuevos y 1 que ya tenías apuntado. Música Ejemplo −10,99 €, Kiosko Ejemplo −3,50 €, Kiosko Ejemplo −4,00 €, Bizum de alguien 20,00 €. En total, salen 18,49 €, entran 20,00 €",
      ],
    ]);
    expect(JSON.stringify(movements())).toBe(before);

    r = await yes(r);
    // The two of the same shop in one question.
    expect(shown(r).prompt).toBe(
      "¿En qué categoría van estos 2?\nKiosko Ejemplo · −3,50 € · −4,00 €",
    );
    r = await pick(r, "comida/caprichos");
    expect(shown(r).prompt).toBe("¿Cómo lo repartís?\n5 sept · −60,00 € · Cena cumple · revolut");
    expect(shown(r).options).toEqual([
      "A partes iguales: tu parte, 20,00 €",
      "Invito yo: nadie me debe nada",
    ]);
    r = await pick(r, "A partes iguales: tu parte, 20,00 €");
    // An income: what it may be paying back.
    expect(shown(r)).toEqual({
      prompt:
        "¿Te devuelven algo con esto? Si no, ¿en qué categoría va?\n20 sept · 20,00 € · Bizum de alguien · revolut",
      options: ["Ana Ejemplo · 20,00 € · Concierto · 20 ago", "ingreso/nomina"],
    });
    r = await pick(r, "Ana Ejemplo · 20,00 € · Concierto · 20 ago");
    // Two coffees noted the same day: which one is it.
    expect(shown(r).options).toEqual([
      "8 sept · −1,50 € · Café uno · revolut",
      "8 sept · −1,50 € · Café dos · revolut",
      "Es otro: apúntalo nuevo",
    ]);
    r = await pick(r, "8 sept · −1,50 € · Café uno · revolut");
    // Which line is which is his touch, on a card with the bank's words as text.
    expect(r.pending?.kind).toBe("confirm");
    expect(r.pending?.kind === "confirm" && r.pending.view.rows.map((x) => x.detail)).toEqual([
      "8 sept · −1,50 € · CAFETERIA EJEMPLO · revolut",
      "8 sept · −1,50 € · Café uno · revolut",
    ]);
    r = await yes(r);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(texts(r)).toEqual([
      "He cerrado 6 movimientos de septiembre de 2026.\nQueda 1 por cerrar: le falta algo.\nPídeme otra vez que cierre el mes y seguimos.\nTe deben: Ana Ejemplo 20,00 €, Luis Ejemplo 20,00 €.",
    ]);

    const now = movements();
    expect(now["Cena cumple|2026-09-05"]).toMatchObject({ status: "conciliado", my_share: 20 });
    expect(now["Café uno|2026-09-08"]).toMatchObject({ status: "conciliado" });
    expect(now["Café dos|2026-09-08"]).toMatchObject({ status: "pendiente", bank_ref: null });
    const kiosk = Object.values(now).filter((m) => m.merchant === "Kiosko Ejemplo");
    expect(kiosk.map((m) => [m.category, m.status])).toEqual([
      ["comida/caprichos", "conciliado"],
      ["comida/caprichos", "conciliado"],
    ]);
    // Paid back: in the category of what it pays back, with who paid, and the debt is settled.
    const bizum = Object.values(now).find((m) => m.amount === 20);
    expect(bizum).toMatchObject({
      category: "ocio/conciertos",
      status: "conciliado",
      settles: ids.get(`${DIR}/deudas/ana.md`),
      people: [ids.get("registros/personas/ana.md")],
    });
    expect(debts().map((d) => [d.title, d.fm.amount, d.fm.status])).toEqual([
      ["Ana concierto", 20, "pagada"],
      ["Ana Ejemplo · Cena cumple", 20, "pendiente"],
      ["Luis Ejemplo · Cena cumple", 20, "pendiente"],
    ]);

    // One turn, one Undo.
    store().undoRun(r.run, { actor: "user", device: "portatil-ejemplo" });
    expect(JSON.stringify(movements())).toBe(before);
    expect(debts().map((d) => d.fm.status)).toEqual(["pendiente"]);
  });

  it("D-152 · the model that plans is given none of what the bank wrote", async () => {
    keepEntriesOf([entry("x", "2026-09-25", -900, "PAGO SECRETO DEL BANCO")]);
    const r = await turn("cómo va septiembre", [
      call("a", "money.month", { month: lit("2026-09") }),
      say("r", "$a.summary"),
      {
        id: "l",
        op: "reply",
        component: "list",
        data: { items: ref("$a.left"), fields: lit("title,needs") },
      },
    ]);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(texts(r)[0]).toBe(
      [
        "En septiembre de 2026 hay 3 movimientos: 3 a falta de algo.",
        "Del banco faltan 6 por apuntar: 5 nuevos y 1 que ya tenías apuntado.",
        "Hay 1 línea dudosa del banco.",
        "Lo que sé del banco llega hasta: revolut, 20 de septiembre.",
      ].join("\n"),
    );
    // It only looks.
    const of = () => Object.values(movements()).filter((m) => String(m.date).startsWith("2026-09"));
    expect(of()).toHaveLength(3);

    await yes(await turn("apunta lo del banco", closing().slice(0, 2)));
    expect(of().some((m) => m.bank_text === "PAGO SECRETO DEL BANCO")).toBe(true);
    const list = {
      id: "l",
      op: "reply",
      component: "list",
      data: { items: ref("$a.left"), fields: lit("title,needs") },
    };
    await turn("qué falta", [call("a", "money.month", { month: lit("2026-09") }), list]);
    await turn("sigue", [say("r", "$x")]).catch(() => null);
    // What he noted, it reads; the bank's words are a mark.
    expect(given.at(-1)).toContain("Cena cumple");
    expect(given.at(-1)).toMatch(/\$handle[^}]*"integrity":"external"/);
    expect(given.join("\n")).not.toMatch(/pago secreto/i);
  });
  it("D-152 · «cierra el mes» with a statement he drops: it is counted, kept with the others on his «Sí», and what is no statement is said", async () => {
    const drop = (name: string, text: string) => {
      const data = Buffer.from(text).toString("base64");
      const made = addFile(store(), { name, data }, "portatil-ejemplo");
      if (!("id" in made)) throw new Error(made.error);
      return made.id;
    };
    const october = `${HEAD}CARD_PAYMENT,Current,2026-10-02 10:00:00,2026-10-02 11:00:00,MUSICA EJEMPLO,-10.99,0.00,EUR,COMPLETED,1.00\n`;
    // Called as the one there is: another statement all the same.
    const id = drop("2026-09-revolut.csv", october);
    const steps = [
      call("a", "money.month", { month: lit("2026-10"), file: ref("$screen.pointed[0]") }),
      call(
        "b",
        "money.bring",
        { lines: ref("$a.to_bring"), file: ref("$screen.pointed[0]") },
        "$a.to_bring",
      ),
    ];
    const first = await turn("cierra octubre con esto", steps, id);
    expect([first.error, first.pending?.kind]).toEqual([null, "confirm"]);
    expect(first.pending?.kind === "confirm" && first.pending.view.rows[0]?.value).toBe("6");
    expect((await yes(first)).status).toBe("done");
    expect(movements()["Música Ejemplo 10,99 EUR|2026-10-02"]).toBeDefined();
    const kept = store()
      .entities("t_archivo")
      .filter((e) => e.values.f_folder === `${DIR}/extractos`)
      .map((e) => e.values.f_title);
    expect(kept.sort()).toEqual(["2026-09-revolut (2).csv", "2026-09-revolut.csv"]);

    const photo = await turn("y con esto", steps, drop("foto.csv", "hola,que,tal\n"));
    expect([photo.status, photo.error]).toEqual(["stopped", "tool-not-a-statement"]);
  });

  it("D-152 · another statement come in before his «Sí»: the card comes back with what there is now", async () => {
    const r = await turn("cierra septiembre", closing());
    statement(`${HEAD}${line("25", "TIENDA NUEVA", "-7.00")}`, "2026-09-revolut-b.csv");
    const before = JSON.stringify(movements());
    const again = await yes(r);
    expect([again.status, again.error]).toEqual(["waiting", "changed"]);
    expect(again.pending?.kind === "confirm" && again.pending.view.rows[0]?.detail).toBe(
      "5 nuevos y 1 que ya tenías apuntado. Música Ejemplo −10,99 €, Kiosko Ejemplo −3,50 €, Kiosko Ejemplo −4,00 €, Bizum de alguien 20,00 €, Tienda Nueva −7,00 €. En total, salen 25,49 €, entran 20,00 €",
    );
    expect(JSON.stringify(movements())).toBe(before);
    await yes(again);
    expect(Object.values(movements()).some((m) => m.merchant === "Tienda Nueva")).toBe(true);
  });

  it("D-152 · the money kept from the models: the planner is not offered to close a month; with one movement kept, it is told nothing of any", async () => {
    await turn("hola", [say("r", "$x")]).catch(() => null);
    expect(given.at(-1)).toContain("money.month");
    store().setAiAccess("t_deuda", "restricted", "portatil-ejemplo");
    await turn("hola", [say("r", "$x")]).catch(() => null);
    expect(given.at(-1)).not.toContain("money.month");
    const r = await turn("cierra septiembre", closing());
    expect(r.status).toBe("stopped");

    store().setAiAccess("t_deuda", "visible", "portatil-ejemplo");
    const amount = store()
      .schema()
      .types.t_movimiento?.fields.find((f) => f.name === "amount")?.id;
    store().setAiRule(
      {
        type: "t_movimiento",
        filter: [{ id: "f1", fieldId: amount, operator: "less_than", value: -50 }],
        level: "opaque",
      },
      "portatil-ejemplo",
    );
    const look = await turn("cómo va septiembre", [
      call("a", "money.month", { month: lit("2026-09") }),
      say("r", "$a.summary"),
    ]);
    // He reads it whole; the next turn's planner is told nothing of it.
    expect(texts(look)[0]).toContain("En septiembre de 2026 hay 3 movimientos");
    given.length = 0;
    await turn("hola", [say("r", "$x")]).catch(() => null);
    // Nor that Boni said it (D-133).
    expect(given.at(-1)).toContain('{"request":"cómo va septiembre","replies":[]}');
  });

  it("D-152 · the names of people kept from the models: nobody who plans is told who owes him", async () => {
    store().setAiAccess("t_persona", "restricted", "portatil-ejemplo");
    const r = await turn("cierra agosto", [
      call("c", "money.close", { month: lit("2026-08"), pending: lit(0) }),
      say("r", "$c.summary"),
    ]);
    expect(texts(r)).toEqual(["Agosto de 2026 ya estaba cerrado.\nTe deben: Ana Ejemplo 20,00 €."]);
    given.length = 0;
    await turn("hola", [say("r", "$x")]).catch(() => null);
    expect(given.at(-1)).toContain("cierra agosto");
    expect(given.at(-1)).not.toContain("Ana Ejemplo");
  });

  it("D-152 · as many lines and other ones before his «Sí»: the card comes back too", async () => {
    const [name, text] = [
      "2026-10-revolut.csv",
      (shop: string, x: string) => `${HEAD}${line("28", shop, x)}`,
    ];
    const made = statement(text("TIENDA A", "-7.00"), name);
    const r = await turn("cierra septiembre", closing());
    store().update(
      made,
      {
        [FILE_FIELD]: {
          value: store().putFile(new TextEncoder().encode(text("TIENDA B", "-700.00")), "text/csv"),
          label: label("own", "personal", [{ kind: "code", id: "ejemplo" }]),
        },
      },
      { actor: "user" },
    );
    const again = await yes(r);
    expect([again.status, again.error]).toEqual(["waiting", "changed"]);
    expect(Object.values(movements()).some((m) => m.amount === -700)).toBe(false);
  });

  it("D-152 · a doubtful line said to be a new one: what it makes is closed with the rest, and what still waits is said", async () => {
    for (const title of ["Música", "Más música"])
      createByName(
        store(),
        "t_movimiento",
        {
          title,
          values: {
            date: "2026-09-02",
            amount: -10.99,
            category: "suscripciones",
            status: "pendiente",
          },
        },
        "portatil-ejemplo",
      );
    const steps = closing();
    const plan = [steps[0], steps[2], ...steps.slice(-4)];
    let r = await turn("cierra septiembre", plan);
    r = await pick(r, "Es otro: apúntalo nuevo");
    r = await yes(r);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(texts(r)[0]).toMatch(/^He cerrado \d+ movimientos de septiembre de 2026\./);
    expect(texts(r)[0]).toContain(
      "Del banco faltan 4 por apuntar.\nQueda 1 línea dudosa del banco.",
    );
    expect(texts(r)[0]).not.toContain("cerrado entero");
  });

  it("D-152 · a statement he drops with only a doubtful line: his answer is of that file, which is kept", async () => {
    const values = {
      date: "2026-07-03",
      amount: -9,
      account: "revolut",
      category: "suscripciones",
    };
    for (const title of ["Uno", "Otro"])
      createByName(
        store(),
        "t_movimiento",
        { title, values: { ...values, status: "pendiente" } },
        "portatil-ejemplo",
      );
    const july = `${HEAD}CARD_PAYMENT,Current,2026-07-03 10:00:00,2026-07-03 11:00:00,MUSICA EJEMPLO,-9.00,0.00,EUR,COMPLETED,1.00\n`;
    const made = addFile(
      store(),
      { name: "julio.csv", data: Buffer.from(july).toString("base64") },
      "portatil-ejemplo",
    );
    if (!("id" in made)) throw new Error(made.error);
    const file = ref("$screen.pointed[0]");
    const [, , , , , , , , , , , , , ask, tie] = closing();
    const steps = [
      call("m", "money.month", { month: lit("2026-07"), file }),
      ask,
      { ...(tie as { args: object }), args: { ...(tie as { args: object }).args, file } },
    ];
    let r = await turn("cierra julio con esto", steps, made.id);
    r = await pick(r, "3 jul · −9,00 € · Uno · revolut");
    expect(
      r.pending?.kind === "confirm" && r.pending.view.rows.map((x) => [x.arg, x.detail ?? x.value]),
    ).toEqual([
      ["line", "3 jul · −9,00 € · MUSICA EJEMPLO · revolut"],
      ["is", "3 jul · −9,00 € · Uno · revolut"],
      ["file.title", "julio.csv"],
    ]);
    r = await yes(r);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(movements()["Uno|2026-07-03"]?.bank_text).toBe("MUSICA EJEMPLO");
    expect(store().get(made.id)?.entity.values[FOLDER_FIELD]).toBe(`${DIR}/extractos`);
  });

  it("D-152 · answered to what is no longer so, or with words from outside: nothing is written, and it is said", async () => {
    const id = createByName(
      store(),
      "t_movimiento",
      { title: "Cosas", values: { date: "2026-06-03", amount: -9, status: "pendiente" } },
      "portatil-ejemplo",
    );
    const steps = [call("m", "money.month", { month: lit("2026-06") }), ...closing().slice(3, 5)];
    const r = await turn("cierra junio", steps);
    settleMovements(
      store(),
      [id],
      { what: "category", to: "suscripciones" },
      label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]),
      { meta: { actor: "agent", run: "otra" }, today: "2026-10-12" },
    );
    const late = await pick(r, "comida/caprichos");
    expect([late.status, late.error]).toEqual(["stopped", "tool-money-changed"]);
    expect(movements()["Cosas|2026-06-03"]?.category).toBe("suscripciones");

    // The shop as the bank wrote it, which happens to be a category's name.
    keepEntriesOf([{ ...entry("x", "2026-09-25", -900, "PAGO"), party: "ocio/conciertos" }]);
    enterAll();
    const paid = storeNotes(store())("t_movimiento").find((n) => n.fm.bank_text === "PAGO");
    const outside = await turn("ponle esa", [
      call("b", "entities.get", { id: lit(paid?.id) }),
      call("s", "money.settle", {
        id: lit(paid?.id),
        what: lit("category"),
        to: ref("$b.merchant"),
      }),
    ]);
    // It waits for his «Sí» in the Bandeja (P4), as anything from outside.
    expect([outside.status, outside.proposals.length]).toEqual(["done", 1]);
    expect(storeNotes(store())("t_movimiento").find((n) => n.id === paid?.id)?.fm.category).toBe(
      "otros/desconocido",
    );
    const brought = statement(`${HEAD}${line("29", "SUSCRIPCIONES", "-3.00")}`, "b.csv");
    expect(brought).toBeTruthy();
    await yes(await turn("apunta lo del banco", closing().slice(0, 2)));
    const theirs = storeNotes(store())("t_movimiento").find((n) => n.fm.amount === -3);
    const words = await turn("ponle esa", [
      call("b", "entities.get", { id: lit(theirs?.id) }),
      call("s", "money.settle", {
        id: lit(theirs?.id),
        what: lit("category"),
        to: ref("$b.merchant"),
      }),
    ]);
    expect([words.status, words.error]).toEqual(["stopped", "tool-money-bad-answer"]);
    expect(movements()["Cosas|2026-06-03"]?.category).toBe("suscripciones");
  });

  it("D-152 · more than twenty pending: closing the month is his card too, with how many at most", async () => {
    for (let i = 1; i <= 25; i++)
      createByName(
        store(),
        "t_movimiento",
        {
          title: `Comida ${i}`,
          values: {
            date: `2026-07-${String(i).padStart(2, "0")}`,
            amount: -i,
            account: "efectivo",
            category: "comida/restaurante",
            status: "pendiente",
          },
        },
        "portatil-ejemplo",
      );
    setLanguage(store(), "en");
    const r = await turn("cierra julio", [
      call("m", "money.month", { month: lit("2026-07") }),
      call("c", "money.close", { month: lit("2026-07"), pending: ref("$m.pending") }),
      say("a", "$c.summary"),
    ]);
    expect(r.pending?.kind === "confirm" && r.pending.view.rows).toMatchObject([
      { arg: "month", detail: "July 2026" },
      { arg: "pending", value: "25" },
    ]);
    expect(texts(await yes(r))).toEqual([
      "I have closed 25 movements of July 2026.\nThe whole month is closed.\nYou are owed: Ana Ejemplo €20.00.",
    ]);
  });
});

describe("what his answers write (D-152)", () => {
  const FROM = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
  let n = 0;
  const how = () => ({
    meta: { actor: "agent" as const, run: `run-${++n}` },
    today: "2026-10-12",
  });
  const note = (title: string, date: string, more: Record<string, unknown>) => {
    const values = { date, currency: "EUR", status: "pendiente", account: "efectivo", ...more };
    return createByName(store(), "t_movimiento", { title, values } as never, "portatil-ejemplo");
  };
  const of = (id: string) => storeNotes(store())("t_movimiento").find((x) => x.id === id)?.fm ?? {};
  const person = (name: string) => ids.get(`registros/personas/${name}.md`) as string;
  const settle = (id: string | string[], s: Settle) =>
    settleMovements(store(), [id].flat(), s, FROM, how());
  const refused = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return e instanceof MonthError ? e.code : e;
    }
    return "done";
  };

  it("D-152 · a split goes to the cent: his part said in a number, the debts there are counted, the rest among the others", () => {
    const id = note("Taxi", "2026-09-15", {
      amount: -10,
      category: "ocio/conciertos",
      people: [person("ana"), person("luis")],
    });
    settle(id, { what: "share", to: "equal" });
    const owed = () =>
      debts()
        .filter((d) => d.fm.movement === id)
        .map((d) => d.fm.amount);
    expect([of(id).my_share, owed()]).toEqual([3.33, [3.34, 3.33]]);

    const other = note("Mercado", "2026-09-16", {
      amount: -50,
      category: "ocio/conciertos",
      my_share: 12.5,
      people: [person("ana")],
    });
    const asked = monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).asks.find((q) =>
      q.ids.includes(other),
    );
    expect(asked?.may.map((x) => "id" in x && [x.id, x.title.text])).toEqual([
      ["noted", "Como está apuntado: te deben 37,50 €"],
      ["invite", "Invito yo: nadie me debe nada"],
    ]);
    expect(refused(() => settle(other, { what: "share", to: 51 }))).toBe("bad-answer");
    settle(other, { what: "share", to: "noted" });
    expect(debts().at(-1)?.fm).toMatchObject({ amount: 37.5, person: person("ana") });
    // Said twice, nobody owes him twice.
    settle(other, { what: "share", to: "noted" });
    expect(debts().filter((d) => d.fm.movement === other)).toHaveLength(1);

    const treat = note("Merienda", "2026-09-17", {
      amount: -8,
      category: "ocio/conciertos",
      people: [person("ana")],
    });
    settle(treat, { what: "share", to: "invite" });
    expect(of(treat)).toMatchObject({ invited: [person("ana")] });
    expect(planCloseOf(store(), "2026-09").ready).toContain(treat);
  });

  it("D-152 · an income pays back a purchase or a debt whole; less than the debt, or one paid already, is refused", () => {
    const back = note("Devolución", "2026-09-15", { amount: 40, category: "otros/desconocido" });
    const asked = monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).asks.find((q) =>
      q.ids.includes(back),
    );
    const bought = ids.get(`${DIR}/movimientos/concierto.md`) as string;
    const pay = categoryIds(store()).get("ingreso/nomina") as string;
    expect(asked?.may.map((x) => "id" in x && x.id)).toEqual([bought, pay]);
    settle(back, { what: "repays", to: bought });
    expect(of(back)).toMatchObject({ category: "ocio/conciertos", settles: bought });

    const debt = ids.get(`${DIR}/deudas/ana.md`) as string;
    const less = note("Bizum", "2026-09-16", { amount: 15 });
    expect(refused(() => settle(less, { what: "repays", to: debt }))).toBe("bad-answer");
    const whole = note("Bizum", "2026-09-17", { amount: 20 });
    settle(whole, { what: "repays", to: debt });
    const twice = note("Bizum", "2026-09-18", { amount: 20 });
    expect(refused(() => settle(twice, { what: "repays", to: debt }))).toBe("settled");
  });

  it("D-152 · one thing is paid back once, in its own money, and never what he owes", () => {
    const bought = ids.get(`${DIR}/movimientos/concierto.md`) as string;
    const debt = ids.get(`${DIR}/deudas/ana.md`) as string;
    const [a, b] = [15, 16].map((d) => note("Devolución", `2026-09-${d}`, { amount: 40 })) as [
      string,
      string,
    ];
    const asks = () => monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).asks;
    const about = () =>
      asks()
        .filter((q) => q.what === "repays")
        .flatMap((q) => q.ids);
    // Two incomes it could be of: one at a time.
    expect(about()).toEqual([a]);
    settle(a, { what: "repays", to: bought });
    expect(refused(() => settle(b, { what: "repays", to: bought }))).toBe("settled");
    expect(refused(() => settle(a, { what: "repays", to: debt }))).toBe("settled");
    // The other is asked as any income; its category is an answer too, and it is asked no more.
    settle(b, { what: "repays", to: "ingreso/nomina" });
    expect(of(b)).toMatchObject({ category: "ingreso/nomina", settles: null });
    expect(asks().flatMap((q) => q.ids)).not.toContain(b);

    const dollars = note("Cash", "2026-09-17", { amount: 20, currency: "USD" });
    expect(refused(() => settle(dollars, { what: "repays", to: debt }))).toBe("foreign");
    expect(refused(() => settle(dollars, { what: "repays", to: bought }))).toBe("foreign");
    expect(debts()[0]?.fm.status).toBe("pendiente");
  });

  it("D-152 · a split where something is noted already: what does not fit is not offered nor written", () => {
    const dinner = note("Cena", "2026-09-22", {
      amount: -60,
      category: "comida/restaurante",
      people: [person("ana"), person("luis")],
    });
    const owes = (who: string, amount: number) =>
      createByName(
        store(),
        "t_deuda",
        {
          title: who,
          values: { person: person(who), movement: dinner, amount, status: "pendiente" },
        },
        "portatil-ejemplo",
      );
    const may = () =>
      monthFacts(store(), { month: "2026-09", today: "2026-10-12" })
        .asks.find((q) => q.ids.includes(dinner))
        ?.may.map((x) => ("id" in x ? x.title.text : ""));
    owes("ana", 30);
    // Not equal parts any more: nothing is offered, and it stays among what is left.
    expect(may()).toBeUndefined();
    expect(refused(() => settle(dinner, { what: "share", to: "equal" }))).toBe("bad-answer");
    expect(refused(() => settle(dinner, { what: "share", to: "invite" }))).toBe("bad-answer");
    expect(refused(() => settle(dinner, { what: "share", to: 30 }))).toBe("bad-answer");
    owes("luis", 10);
    expect(may()).toEqual(["Como está apuntado: te deben 40,00 €"]);
    settle(dinner, { what: "share", to: "noted" });
    expect(of(dinner)).toMatchObject({ my_share: 20 });
    expect(debts()).toHaveLength(3);

    // Somebody invited, and one's fair part noted: an equal split of the rest still is one.
    const eva = createByName(
      store(),
      "t_persona",
      { title: "Eva", values: {} },
      "portatil-ejemplo",
    );
    const four = note("Cena de cuatro", "2026-09-24", {
      amount: -80,
      category: "comida/restaurante",
      people: [person("ana"), person("luis"), eva],
      invited: [eva],
    });
    createByName(
      store(),
      "t_deuda",
      {
        title: "a",
        values: { person: person("ana"), movement: four, amount: 20, status: "pendiente" },
      },
      "portatil-ejemplo",
    );
    settle(four, { what: "share", to: "equal" });
    expect(of(four).my_share).toBe(40);
    expect(debts().at(-1)?.fm).toMatchObject({ person: person("luis"), amount: 20 });
    expect(debts()).toHaveLength(5);

    // All of it his: nobody owes, and no debt of nothing.
    const whole = note("Comida", "2026-09-23", { amount: -60, people: [person("ana")] });
    settle(whole, { what: "share", to: 60 });
    expect(of(whole).invited).toEqual([person("ana")]);
    expect(debts()).toHaveLength(5);
  });

  it("D-152 · «No, son dos distintos» is kept: that line is asked no more, and both stay", () => {
    keepEntriesOf([entry("p", "2026-09-26", -200, "PANADERIA")]);
    enterAll();
    note("Pan", "2026-09-26", { amount: -2, account: "revolut" });
    const twice = () =>
      monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).lines.filter((q) =>
        q.may.some((x) => "id" in x && x.id === "none"),
      );
    const [q] = twice();
    // After the ones that wait to come in.
    expect(
      monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).lines.at(-1)?.ids,
    ).toEqual(q?.ids);
    settleBankLine(store(), q?.ids[0] as string, "none", how());
    expect(twice()).toEqual([]);
    expect(refused(() => settleBankLine(store(), q?.ids[0] as string, "none", how()))).toBe(
      "settled",
    );
    expect(Object.values(movements()).filter((m) => m.date === "2026-09-26")).toHaveLength(2);
    // Which is not to say that its line was not to be entered.
    const [row] = storedLines(store(), String(bankState(store()).type));
    expect([row?.skip, row?.apart, !!row?.movement]).toEqual([false, true, true]);
  });

  it("D-152 · with a statement and lines Boni read waiting at once: only what he said comes in, and Undo takes it all back", () => {
    keepEntriesOf([entry("p", "2026-09-26", -900, "PANADERIA")]);
    const before = JSON.stringify(movements());
    const undo = (run: string) => store().undoRun(run, { actor: "user" });
    const [coffee] = monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).lines;
    const one = how();
    settleBankLine(store(), coffee?.ids[0] as string, "new", one);
    // The bread Boni read was not in his card.
    expect(Object.values(movements()).filter((m) => m.amount === -9)).toEqual([]);
    undo(one.meta.run);
    expect(JSON.stringify(movements())).toBe(before);

    const all = how();
    bringIn(store(), all);
    expect(Object.values(movements()).filter((m) => m.amount === -9)).toHaveLength(1);
    undo(all.meta.run);
    expect(JSON.stringify(movements())).toBe(before);
  });

  it("D-152 · a statement he drops is kept too when the first line he is asked of is one Boni read", () => {
    for (const title of ["Pan uno", "Pan dos"])
      note(title, "2026-09-26", { amount: -2, account: "revolut" });
    keepEntriesOf([entry("p", "2026-09-26", -200, "PANADERIA")]);
    const text = `${HEAD}${line("27", "OTRA TIENDA", "-3.00")}`;
    const data = Buffer.from(text).toString("base64");
    const made = addFile(store(), { name: "otro.csv", data }, "portatil-ejemplo");
    if (!("id" in made)) throw new Error(made.error);
    const row = store()
      .entities(String(bankState(store()).type))
      .at(0)?.id as string;
    settleBankLine(store(), row, "skip", { ...how(), file: made.id });
    expect(store().get(made.id)?.entity.values[FOLDER_FIELD]).toBe(`${DIR}/extractos`);
  });

  it("D-152 · an income: only categories that close it, also when what it paid back is gone; a debt changed since is asked again", () => {
    const asks = () => monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).asks;
    // Used before for an income, and it would not close this one.
    note("Reembolso", "2026-07-02", { amount: 7, category: "ocio/conciertos" });
    const lost = note("Ingreso", "2026-09-15", {
      amount: 13,
      category: "ocio/conciertos",
      settles: "e_ejemplo",
    });
    const q = asks().find((x) => x.ids.includes(lost));
    expect(q?.may.map((x) => ("record" in x ? x.record : x.id))).toEqual([
      categoryIds(store()).get("ingreso/nomina"),
    ]);
    settle(lost, { what: "category", to: "ingreso/nomina" });
    expect(of(lost).settles).toBeNull();
    expect(planCloseOf(store(), "2026-09").ready).toContain(lost);

    const debt = ids.get(`${DIR}/deudas/ana.md`) as string;
    const paid = note("Bizum", "2026-09-16", { amount: 20 });
    const seen = asks().find((x) => x.ids.includes(paid))?.seen as string;
    const amount = store()
      .schema()
      .types.t_deuda?.fields.find((f) => f.name === "amount")?.id as string;
    const lower = (value: number) =>
      store().update(debt, { [amount]: { value, label: FROM } }, { actor: "user" });
    const answer = () =>
      refused(() =>
        settleMovements(store(), [paid], { what: "repays", to: debt }, FROM, { ...how(), seen }),
      );
    lower(5);
    expect(answer()).toBe("changed");
    expect(debts()[0]?.fm.status).toBe("pendiente");
    lower(20);
    expect(answer()).toBe("done");
    expect(debts()[0]?.fm.status).toBe("pagada");
  });

  it("D-152 · closing says it when there is nothing in the month, or it was closed already", () => {
    const close = (month: string) =>
      closeMonthOf(store(), month, { ...how(), atMost: 0 }).summary.text.split("\n")[0];
    expect(close("2026-03")).toBe("En marzo de 2026 no hay movimientos.");
    expect(close("2026-08")).toBe("Agosto de 2026 ya estaba cerrado.");
  });

  it("D-152 · a category by its name or made just now in the card; a movement closed already is not touched", () => {
    const id = note("Bus", "2026-09-15", { amount: -2 });
    settle(id, { what: "category", to: "Ocio/Conciertos" });
    expect(of(id).category).toBe("ocio/conciertos");
    expect(refused(() => settle(id, { what: "category", to: "no existe" }))).toBe("bad-answer");
    // «Nueva…» gives the row its title alone: the money goes by its name and kind.
    const def = store().schema().types.t_categoria;
    const made = store().create(
      "t_categoria",
      { [def?.titleField ?? ""]: { value: "transporte/bus", label: FROM } },
      { actor: "user" },
    ).entity.id;
    settle(id, { what: "category", to: made });
    expect(of(id).category).toBe("transporte/bus");
    expect(categoryRows(store())).toContainEqual({ name: "transporte/bus", kind: "gasto" });
    expect(planCloseOf(store(), "2026-09").ready).toContain(id);
    const closed = ids.get(`${DIR}/movimientos/concierto.md`) as string;
    expect(refused(() => settle(closed, { what: "category", to: made }))).toBe("settled");
    // All of them or none.
    expect(refused(() => settle([id, closed], { what: "category", to: "suscripciones" }))).toBe(
      "settled",
    );
    expect(of(id).category).toBe("transporte/bus");
  });

  it("D-152 · a doubtful line, of a statement or read by Boni: that one, a new one or none; decided once", () => {
    const lines = () => monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).lines;
    const say = (id: string, is: string) => refused(() => settleBankLine(store(), id, is, how()));
    const [coffee] = lines();
    expect(coffee?.may.map((x) => "id" in x && x.id).at(-1)).toBe("new");
    const id = coffee?.ids[0] as string;
    expect(say(id, "none")).toBe("bad-answer");
    expect(say(id, person("ana"))).toBe("bad-answer");
    expect(say(id, "new")).toBe("done");
    expect(say(id, "new")).toBe("settled");
    expect(
      Object.values(movements()).filter((m) => m.merchant === "Cafeteria Ejemplo"),
    ).toHaveLength(1);

    note("Pan uno", "2026-09-26", { amount: -2, account: "revolut" });
    note("Pan dos", "2026-09-26", { amount: -2, account: "revolut" });
    keepEntriesOf([entry("p", "2026-09-26", -200, "PANADERIA")]);
    const [bread] = lines();
    expect(bread?.may.map((x) => ("id" in x ? x.title.text : ""))).toEqual([
      "26 sept · −2,00 € · Pan uno · revolut",
      "26 sept · −2,00 € · Pan dos · revolut",
      "Es otro: apúntalo nuevo",
      "No lo apuntes",
    ]);
    expect(say(bread?.ids[0] as string, "skip")).toBe("done");
    expect(lines()).toEqual([]);
  });

  it("D-152 · the movements a doubtful line could be are offered as he noted them, also when they are of one moment", () => {
    // Of one moment, what tells their ids apart is chance.
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 9, 12, 10));
    const noted = ["uno", "dos", "tres", "cuatro", "cinco", "seis"].map((x) =>
      note(`Pan ${x}`, "2026-09-26", { amount: -2, account: "revolut" }),
    );
    now.mockRestore();
    keepEntriesOf([entry("p", "2026-09-26", -200, "PANADERIA")]);
    const [bread] = monthFacts(store(), { month: "2026-09", today: "2026-10-12" }).lines.filter(
      (q) => q.title.text.includes("PANADERIA"),
    );
    expect(bread?.may.map((x) => "id" in x && x.id)).toEqual([...noted, "new", "skip"]);
  });
});

/** What waits in «Banco», entered. */
function enterAll() {
  const { type, accounts } = bankState(store());
  enterLines(store(), String(type), accounts, { rules: [], today: "2026-10-12", run: "entrar" });
}

/** «Banco» with those lines, of an account called revolut read whole. */
function keepEntriesOf(entries: ReturnType<typeof entry>[]) {
  const type = makeBankType(store(), clock).id;
  keepEntries(store(), type, { key: "k1", label: "revolut" }, entries, new Set());
  saveBankState(store(), {
    ...bankState(store()),
    type,
    accounts: [
      {
        key: "k1",
        connection: "c1",
        name: "Cuenta",
        iban4: null,
        currency: "EUR",
        label: "revolut",
        on: true,
        from: "2026-09-21",
        upTo: null,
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
}
