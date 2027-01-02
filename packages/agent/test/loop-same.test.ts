// D-193, D-133, P15: two accounts that differ only in something closed or from outside are told the very same by the chat
// that looks first, and what it is told of the turns before is so.
import { afterEach, describe, expect, it } from "vitest";
import type { Agent, AgentOptions } from "../src/agent.ts";
import { ProviderError } from "../src/anthropic.ts";
import { createConversation } from "../src/conversations.ts";
import type { ChatAnswer, ModelRequest } from "../src/providers.ts";
import { ScriptedProvider } from "../src/providers.ts";
import { type Env, makeEnv, OWN, PERSONAL } from "./fixture.ts";

const envs: Env[] = [];
afterEach(() => {
  for (const e of envs.splice(0)) e.close();
});
type Call = [string, unknown];
const calls = (...cs: Call[]): ChatAnswer => ({
  text: "",
  calls: cs.map(([name, args], i) => ({ id: `t${i}`, name, args })),
});
const says = (text: string): ChatAnswer => ({ text, calls: [] });
const turn = (agent: Agent, text: string, conversation?: string) =>
  agent.turn({ text, origin: PERSONAL, looks: true, ...(conversation ? { conversation } : {}) });
type Mails = Parameters<typeof makeEnv>[0];
const MAIL = { asunto: "Informe", de: "lucia@example.org", cuerpo: "¿Me mandas el informe?" };

/** A turn of `steps` and a second one, in an account; all that the model was sent, with the new ids said alike. */
async function world(o: {
  mails?: Mails;
  before?: (env: Env, later: () => void) => void;
  steps: ChatAnswer[];
  read?: (q: ModelRequest) => unknown;
  /** He says yes to every card. */
  yes?: boolean;
  /** Between the two turns. */
  between?: (agent: Agent, run: string, env: Env) => unknown;
  text?: string;
  extra?: Partial<AgentOptions>;
}) {
  let at = Date.UTC(2026, 9, 20, 9);
  const now = () => at;
  const later = () => {
    at += 3_600_000;
  };
  const env = makeEnv(o.mails ?? [], { now });
  envs.push(env);
  o.before?.(env, later);
  later();
  const answers = [...o.steps];
  let n = 0;
  const m = new ScriptedProvider("anthropic/modelo-inventado", (req) => {
    if (!req.chat && req.role !== "planner") return o.read ? o.read(req) : { text: "lo leído" };
    return answers[n++] ?? says("Vale.");
  });
  const agent = env.agent(m, undefined, { now, ...(o.extra ?? {}) });
  const c = createConversation(env.store, { now: 1 });
  let r = await turn(agent, o.text ?? "mira eso", c);
  const cards: string[] = [];
  for (let i = 0; o.yes && r.pending && i < 9; i++) {
    cards.push(r.pending.kind);
    r = await agent.confirm(r.run, r.pending.id, "personal");
  }
  await o.between?.(agent, r.run, env);
  later();
  const first = m.requests.filter((q) => q.chat).length;
  await turn(agent, "¿y ahora?", c);
  const asked = m.requests
    .filter((q) => q.chat)
    .map((q) =>
      JSON.stringify(q.input)
        .replace(/\\"days\\":\{[^}]*\},?/g, "")
        .replace(/e_01[0-9a-z]+/g, "e_new")
        .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "p_new"),
    );
  return { asked, first: asked.slice(0, first), next: asked.slice(first), cards, r, env, m };
}
/** Where two lists of requests part, with a little of what is around. */
function parts(x: readonly string[], y: readonly string[]): [string, string] | null {
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [a, b] = [x[i] ?? "(not asked)", y[i] ?? "(not asked)"];
    if (a === b) continue;
    let at = 0;
    while (a[at] === b[at]) at++;
    const near = (t: string) => `request ${i + 1}: ${t.slice(Math.max(0, at - 60), at + 120)}`;
    return [near(a), near(b)];
  }
  return null;
}
/** `turn`: only what the model was sent in the turn itself, for what the next one tells has tests of its own. */
const same = async (
  a: Parameters<typeof world>[0],
  b: Parameters<typeof world>[0],
  only?: "turn" | "next",
) => {
  const [x, y] = [await world(a), await world(b)];
  const of = (w: typeof x) => (only === "turn" ? w.first : only === "next" ? w.next : w.asked);
  expect(parts(of(x), of(y))).toBeNull();
};

describe("D-193 · from outside: whether there is a mail, or what it says", () => {
  it("UNSEEN · a place of his answer that a mail fills, and the same place with no mail, in the next turn", async () => {
    const steps = [
      calls(["entities_query", { type: "correo", field: "asunto", contains: "informe" }]),
      says("Te escribió esto: {{$c1[0].asunto}}"),
    ];
    await same({ mails: [MAIL], steps }, { mails: [{ ...MAIL, asunto: "Otra" }], steps });
  });

  it("still_at_hand · a search, of which it is «never told whether there are any», in the next turn", async () => {
    const steps = [
      calls(["entities_search", { text: "informe" }]),
      says("No hay nada."),
      says("No hay nada."),
    ];
    await same(
      { mails: [MAIL], steps },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], steps },
    );
  });

  it("cut · a search that reaches its limit with what is his, and one mail more", async () => {
    const before = (env: Env) => {
      for (let i = 0; i < 20; i++)
        env.store.create(
          "t_tarea",
          { f_titulo: { value: `informe ${100 + i}`, label: OWN } },
          { actor: "user" },
          `e_t${100 + i}`,
        );
    };
    const steps = [calls(["entities_search", { text: "informe" }]), says("Hay veinte.")];
    await same(
      { mails: [MAIL], before, steps },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], before, steps },
      "turn",
    );
  });

  it("cut · a mail that takes the place of one of his in a search at its limit", async () => {
    const before = (env: Env) => {
      for (let i = 0; i < 20; i++)
        env.store.create(
          "t_tarea",
          {
            f_titulo: {
              value: `una tarea larga con muchas palabras de relleno informe ${100 + i}`,
              label: OWN,
            },
          },
          { actor: "user" },
          `e_t${100 + i}`,
        );
    };
    const steps = [calls(["entities_search", { text: "informe" }]), says("Hay veinte.")];
    await same(
      { mails: [{ asunto: "informe", de: "informe", cuerpo: "informe informe" }], before, steps },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], before, steps },
      "turn",
    );
  });

  it("READER_FAILED · a mail that makes the reader refuse, or write what is not let through", async () => {
    const steps = [
      calls(["entities_query", { type: "correo" }]),
      calls(["read_outside", { path: "$c1", want: "answer", question: "¿qué dice?" }]),
      says("Dice: {{$c2.text}}"),
    ];
    const read = (q: ModelRequest) => {
      if (JSON.stringify(q.input).includes("MARCA")) throw new ProviderError("refused");
      return { text: "lo leído" };
    };
    await same(
      { mails: [MAIL], steps, read },
      { mails: [{ ...MAIL, cuerpo: "MARCA" }], steps, read },
    );
  });

  it("READER_FAILED · after it, what the turn writes waits for his yes (P15)", async () => {
    const w = await world({
      mails: [MAIL],
      steps: [
        calls(["entities_query", { type: "correo" }]),
        calls(["read_outside", { path: "$c1", want: "answer", question: "¿qué dice?" }]),
        calls(["entities_create", { type: "tarea", values: { titulo: "x" } }]),
        says("Vale."),
      ],
      read: () => {
        throw new ProviderError("refused");
      },
    });
    expect([w.env.store.list("t_tarea").length, w.r.proposals.length]).toEqual([1, 1]);
  });

  it("read_outside «lines» on a search with no mail in it and on one with a mail", async () => {
    const steps = [
      calls(["entities_search", { text: "informe" }]),
      calls(["read_outside", { path: "$c1", want: "lines" }]),
      says("Vale."),
    ];
    const read = () => ({ items: [{ line: "uno" }] });
    await same(
      { mails: [MAIL], steps, read },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], steps, read },
      "turn",
    );
  });

  it.each(["answer", "tasks", "summary"])("read_outside «%s» the same", async (want) => {
    const steps = [
      calls(["entities_search", { text: "informe" }]),
      calls(["read_outside", { path: "$c1", want, question: "¿qué dice?" }]),
      says("Vale."),
    ];
    const read = () => (want === "tasks" ? { tasks: [] } : { text: "lo leído" });
    await same(
      { mails: [MAIL], steps, read },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], steps, read },
      "turn",
    );
  });

  it("an empty answer of a reader, cited, and one with words", async () => {
    const steps = [
      calls(["entities_query", { type: "correo" }]),
      calls(["read_outside", { path: "$c1", want: "answer", question: "¿qué dice?" }]),
      says("Dice: {{$c2.text}}"),
    ];
    const read = (q: ModelRequest) => ({
      text: JSON.stringify(q.input).includes("MARCA") ? "" : "lo leído",
    });
    await same(
      { mails: [MAIL], steps, read },
      { mails: [{ ...MAIL, cuerpo: "MARCA" }], steps, read },
    );
  });

  it("a field of a mail that is empty, cited, and one with words", async () => {
    const steps = [
      calls(["entities_query", { type: "correo", field: "cuerpo", contains: "informe" }]),
      says("Dice: {{$c1[0].asunto}}"),
    ];
    const before = (env: Env) => {
      const l = env.store.get("e_mail0")?.labels.f_asunto;
      env.store.update("e_mail0", { f_asunto: { value: null, label: l } } as never, {
        actor: "user",
      });
    };
    await same({ mails: [MAIL], steps }, { mails: [MAIL], steps, before });
  });

  it("notAsked · mails looked for twice: it is asked to look the same way, whatever there is", async () => {
    const steps = [
      calls(["entities_query", { type: "correo", field: "asunto", contains: "informe" }]),
      calls(["entities_search", { text: "informe" }]),
      says("No hay nada."),
      says("No hay nada."),
    ];
    await same(
      { mails: [MAIL], steps },
      { mails: [{ ...MAIL, asunto: "Otra", cuerpo: "nada" }], steps },
      "turn",
    );
  });
});

describe("D-193 · closed to the models: whether there is something, or what", () => {
  const shut = (value: unknown) => ({ value, label: { ...OWN, noModel: true as const } });
  const closes =
    (value: string) =>
    (env: Env, later: () => void): void => {
      env.store.update("e_mov1", { f_concepto: { value, label: OWN } }, { actor: "user" });
      env.store.setAiAccess("t_mov", "opaque", "portatil");
      later();
    };
  const find = { type: "movimiento", field: "concepto", equals: "Cena" };

  it("corrected · «Deshacer» of a turn that went by a closed list, in both", async () => {
    const steps = [
      calls(["entities_query", find]),
      calls(["entities_create", { type: "tarea", values: { titulo: "pan" }, for_each: "$c1" }]),
      says("Vale."),
    ];
    const between = (agent: Agent, run: string) => {
      try {
        agent.undoRun(run);
      } catch {
        // Nothing was done in it: there is nothing to take back.
      }
    };
    const o = { steps, yes: true, between };
    await same({ ...o, before: closes("Cena") }, { ...o, before: closes("Otra") });
  });

  it("notAsked · a record of a query with a closed field that holds something, and one that has none", async () => {
    const steps = [
      calls(["entities_query", { type: "tarea" }]),
      calls(["entities_search", { text: "informe" }]),
      says("Solo el pan."),
      says("Solo el pan."),
    ];
    const before = (env: Env) =>
      void env.store.update("e_tarea1", { f_hecho: shut(true) } as never, { actor: "user" });
    await same({ steps, before }, { steps }, "turn");
  });
  it("still_at_hand · the same record, in the next turn", async () => {
    const steps = [calls(["entities_query", { type: "tarea" }]), says("Solo el pan.")];
    const before = (env: Env) =>
      void env.store.update("e_tarea1", { f_hecho: shut(true) } as never, { actor: "user" });
    await same({ steps, before }, { steps });
  });
  it("notAsked · closed collection", async () => {
    const steps = [
      calls(["entities_query", find]),
      calls(["entities_search", { text: "cena" }]),
      says("Nada."),
      says("Nada."),
    ];
    await same({ steps, before: closes("Cena") }, { steps, before: closes("Otra") });
  });

  it("the card of a closed record (`detail`, `of`, `when`) is told to no model", async () => {
    const w = await world({
      steps: [calls(["entities_delete", { id: "e_tarea1" }]), says("Vale.")],
      before: (env, later) => {
        env.store.setAiAccess("t_tarea", "opaque", "portatil");
        later();
      },
      yes: true,
    });
    expect(w.cards).toEqual(["confirm"]);
    expect(w.m.requests.map((q) => q.system + JSON.stringify(q.input)).join()).not.toMatch(
      /Comprar pan|e_tarea1.{0,80}2026-10-21/,
    );
  });

  it("automations.create · a closed value is never given to who checks and writes it", async () => {
    const given: string[] = [];
    const steps = [
      calls(["entities_query", { type: "movimiento" }]),
      calls([
        "automations_create",
        { name: "$c1[0].concepto", trigger: { at: "x" }, plan: { does: "y" } },
      ]),
      says("Vale."),
    ];
    await world({
      steps,
      before: closes("SECRETO7"),
      extra: {
        proposalCheck: (_, args) => {
          given.push(JSON.stringify(args));
          return { errors: ["words:cannot"] };
        },
      },
    });
    expect(given.join()).not.toContain("SECRETO7");
  });
});

describe("D-193 · says what is so", () => {
  it("hisWords · his message of more than 500 letters: a reader can still be asked after something of his was seen", async () => {
    const long =
      `¿qué me pedía Lucía en el correo? ${"y otra cosa que te cuento ".repeat(25)}`.trim();
    const steps = [
      calls(["entities_query", { type: "correo" }]),
      calls(["entities_query", { type: "tarea" }]),
      calls(["read_outside", { path: "$c1", want: "answer", question: "¿qué pide Lucía?" }]),
      says("Dice: {{$c3.text}}"),
    ];
    const w = await world({ mails: [MAIL], steps, text: long });
    expect(w.asked[3]).not.toContain("error");
  });

  it("taken_back · a turn that also sent a mail is not told as taken back whole by «Deshacer»", async () => {
    const steps = [
      calls(
        ["entities_create", { type: "tarea", values: { titulo: "pan" } }],
        ["mail_send", { to: "ana@example.com", subject: "Hola", body: "Nos vemos" }],
      ),
      says("Apuntado y enviado."),
    ];
    const w = await world({
      steps,
      yes: true,
      text: "apunta pan y escribe a ana@example.com, asunto Hola: Nos vemos",
      between: (agent, run) => void agent.undoRun(run),
    });
    expect(w.env.sent).toHaveLength(1);
    expect(w.asked.at(-1)).not.toContain("taken_back");
  });

  it("onHisClock · an instant that is none does not end the turn", async () => {
    const before = (env: Env) =>
      void env.store.update(
        "e_tarea1",
        { f_titulo: { value: "2026-99-99T99:99:99Z", label: OWN } },
        { actor: "user" },
      );
    const w = await world({
      steps: [calls(["entities_query", { type: "tarea" }]), says("Eso.")],
      before,
    });
    expect(w.r.status).toBe("done");
  });

  it("wrongDays · a true date with «del» and its year, and a count after a weekday, are left alone", async () => {
    const { wrongDays } = await import("../src/loop.ts");
    expect(wrongDays("Fue el lunes 3 de marzo del 2025.", "2027-01-02")).toEqual([]);
  });
  it("his_yes · what a turn proposed and he accepted in the Bandeja is told as done, and not while it waits", async () => {
    const steps = [
      calls(["entities_query", { type: "correo" }]),
      calls(["entities_create", { type: "tarea", values: { titulo: "$c1[0].asunto" } }]),
      says("Espera tu sí."),
    ];
    const waits = await world({ mails: [MAIL], steps });
    expect(waits.r.proposals).toHaveLength(1);
    expect(waits.asked.at(-1)).not.toContain("his_yes");
    const between = (agent: Agent, run: string, env: Env) =>
      agent.acceptProposal(env.store.journal.proposalsOf(run)[0]?.id ?? "", "personal");
    const done = await world({ mails: [MAIL], steps, between });
    expect(done.env.store.list("t_tarea")).toHaveLength(2);
    expect(done.asked.at(-1)).toContain("his_yes");
  });

  it("taken_back · what a turn undone with the button gave is not still at hand", async () => {
    const w = await world({
      steps: [
        calls(["entities_update", { id: "e_tarea1", values: { titulo: "leche" } }]),
        says("Cambiado."),
      ],
      between: (agent, run) => void agent.undoRun(run),
    });
    expect(w.env.store.get("e_tarea1")?.entity.values.f_titulo).toBe("Comprar pan");
    expect(w.asked.at(-1)).toContain("taken_back");
    expect(w.asked.at(-1)).not.toContain('titulo\\":\\"leche');
  });
});
