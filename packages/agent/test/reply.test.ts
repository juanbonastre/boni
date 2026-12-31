/**
 * The answer to a mail (docs/internet.md IN-20 to IN-26, D-146, P32) on the core's side: who may ask for one and leave it,
 * what who writes it is given, and what his card holds. The mailbox is a stand-in: the way into it is @boni/mail's.
 */
import { label } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { type Decision, decide, type Origin } from "../src/policy.ts";
import { fakePlanner, ScriptedProvider } from "../src/providers.ts";
import {
  newWebs,
  REPLY_LIMITS,
  REPLY_TOOL,
  type Replies,
  type ReplyCard,
  replyGap,
  replyText,
} from "../src/reply.ts";
import { ToolError } from "../src/toolError.ts";
import { ToolRegistry } from "../src/tools.ts";
import { codeLabel, leaf, leafFrom, rec, type Val } from "../src/values.ts";
import { type Env, mailLabel, makeEnv, PERSONAL, testRegistry } from "./fixture.ts";

const made: Env[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.close();
});

const SAY = "el jueves me va bien";
const TEXT = `contéstale a Ana que ${SAY}`;
const WRITTEN = "Hola, Ana: el jueves me va bien. Un saludo.";
const MAIL = {
  asunto: "Reunión",
  de: "ana@example.com",
  cuerpo: "¿Te va bien el jueves? Mira https://sala.example.com/plano y contesta.",
};

const inputOf = (r: ScriptedProvider, n = 0) =>
  (r.requests[n]?.input ?? {}) as Record<string, string>;

function setup(
  o: {
    say?: object;
    args?: object;
    gives?: (n: number) => unknown;
    off?: boolean;
    leave?: () => void;
    /** Other mails that are read for it. */
    from?: string[];
    /** Its text was changed since it came. */
    touched?: true;
  } = {},
) {
  const env = makeEnv([MAIL]);
  made.push(env);
  const mail = env.ids.mail0 as string;
  const registry = new ToolRegistry();
  for (const t of testRegistry().all()) registry.register(t);
  registry.register(REPLY_TOOL);
  const reader = new ScriptedProvider("lector", (_r, n) =>
    o.gives ? o.gives(n) : { text: WRITTEN },
  );
  const left: { text: string; mail: string; shown: ReplyCard }[] = [];
  const began: string[] = [];
  let written = 0;
  let prepared = 0;
  let over = false;
  const replies: Replies = {
    of(store, id) {
      const e = store.get(id);
      if (!e) throw new ToolError("reply-closed");
      const at = (f: string, v: string) =>
        leafFrom(v, e.labels[f] ?? mailLabel("m0"), { e: id, v: e.entity.version, f });
      return {
        to: { name: "Ana Ejemplo", address: "ana@example.com" },
        subject: "Re: Reunión",
        warn: { unproved: true, ...(o.touched ? { touched: true as const } : {}) },
        box: "elena@imap.example.net",
        from: [id, ...(o.from ?? [])],
        read: rec(
          {
            mail: rec(
              { text: at("f_cuerpo", String(e.entity.values.f_cuerpo ?? "")) },
              mailLabel("m0"),
            ),
          },
          mailLabel("m0"),
        ),
      };
    },
    left: () => REPLY_LIMITS.writtenPerDay - written,
    wrote: () => void written++,
    preparedLeft: () => REPLY_LIMITS.preparedPerDay - prepared,
    prepared: () => void prepared++,
    began: (_id, text) => void began.push(text),
    async leave({ text, mail: m, shown }) {
      o.leave?.();
      left.push({ text, mail: m, shown });
    },
  };
  const step = (n: number) => ({
    id: `s${n}`,
    op: "call",
    tool: "mail.reply",
    args: { mail: { lit: mail }, say: o.say ?? { quote: SAY }, ...o.args },
  });
  const planner = fakePlanner([{ version: 1, steps: [step(1)] }]);
  const agent = env.agent(planner, reader, {
    registry,
    ...(o.off ? {} : { replies: () => replies }),
    overBudget: () => over,
  });
  const pending = () => env.store.journal.proposals("pending");
  const card = (id = pending().at(-1)?.id) =>
    (pending().find((p) => p.id === id)?.view as { reply: ReplyCard } | undefined)?.reply;
  return {
    env,
    agent,
    reader,
    planner,
    mail,
    left,
    began,
    pending,
    card,
    step,
    spent: () => written,
    prepared: () => prepared,
    over: (v: boolean) => {
      over = v;
    },
  };
}

describe("P32 · who prepares an answer, and who leaves it", () => {
  const his = label("user", "public", [{ kind: "turn", id: "t" }]);
  const args = (say: Val): Record<string, Val> => ({ mail: leaf("m", mailLabel("m")), say });
  const of = (origin: Origin, a = args(leaf(SAY, his)), more: object = {}): Decision =>
    decide({ tool: REPLY_TOOL, args: a, control: null, ...more }, origin, {
      writes: 0,
      sensitiveReads: 0,
    });
  const on = (kind: Origin["kind"], trust: Origin["trust"] = "personal"): Origin => ({
    kind,
    trust,
  });

  it("D-146 · his turn and his hand only prepare it, his yes to the card leaves it, and nobody else does either", () => {
    expect(of(on("turn"))).toEqual({ kind: "propose", rule: "P32" });
    expect(of(on("hand"))).toEqual({ kind: "propose", rule: "P32" });
    expect(of(on("accepted"))).toEqual({ kind: "allow", rule: "P32" });
    for (const kind of ["background", "miniapp", "assistant", "automation"] as const)
      expect(of(on(kind)).kind, kind).toBe("deny");
    for (const kind of ["turn", "hand", "accepted"] as const)
      for (const trust of ["shared", "ambient"] as const)
        expect(of(on(kind, trust)), `${kind} ${trust}`).toMatchObject({
          kind: "deny",
          rule: "P32",
        });
    expect(of(on("turn"), undefined, { flow: true }).kind).toBe("deny");
    expect(
      of(on("turn"), undefined, { scope: { actions: ["mail.reply"], page: "p", types: [] } }).kind,
    ).toBe("deny");
  });

  it("D-146 · only with his words of that turn, and with no text already written", () => {
    const said = [
      leaf(SAY, label("model", "public", [{ kind: "model", id: "r" }])),
      leaf(SAY, mailLabel("m")),
      leaf(SAY, label("user", "personal", [{ kind: "vault", id: "e" }])),
      leaf(SAY, his, true),
    ];
    for (const say of said)
      expect(of(on("turn"), args(say))).toMatchObject({ kind: "deny", reason: "not-his-words" });
    expect(of(on("turn"), { ...args(leaf(SAY, his)), text: leaf("x", his) })).toMatchObject({
      kind: "deny",
      reason: "draft-written",
    });
  });
});

describe("P36 · an answer an automation prepares", () => {
  const own = label("user", "personal", [{ kind: "user-edit", id: "automation:a" }]);
  const auto: Origin = { kind: "automation", trust: "personal" };
  const call = (more: object = {}, say = leaf(SAY, own), args: Record<string, Val> = {}) =>
    decide(
      {
        tool: REPLY_TOOL,
        args: { mail: leaf("m", codeLabel("mail")), say, ...args },
        control: null,
        flow: true,
        prepares: true,
        ...more,
      },
      auto,
      { writes: 0, sensitiveReads: 0 },
    );

  it("D-157 · P36 · only the server's own «Preparar respuesta», with his words fixed in it, and never more than a card", () => {
    expect(call()).toEqual({ kind: "propose", rule: "P36" });
    // Whatever decided that it runs: a mail's words choose no more than whether a card waits.
    expect(call({ control: mailLabel("m") })).toEqual({ kind: "propose", rule: "P36" });
    expect(call({ prepares: undefined })).toMatchObject({
      rule: "P28",
      reason: "automation-draft",
    });
    expect(call({ byAgent: true })).toMatchObject({ rule: "P28", reason: "automation-draft" });
    for (const say of [
      leaf(SAY, mailLabel("m")),
      leaf(SAY, label("model", "public", [{ kind: "model", id: "r" }])),
      leaf(SAY, label("external", "personal", [{ kind: "code", id: "package:k" }])),
    ])
      expect(call({}, say)).toMatchObject({ kind: "deny", rule: "P36", reason: "not-his-words" });
    expect(call({}, undefined, { text: leaf("x", own) })).toMatchObject({
      kind: "deny",
      reason: "draft-written",
    });
    expect(call({ control: { ...own, noModel: true } })).toMatchObject({
      kind: "deny",
      reason: "kept-from-models",
    });
    // The mark opens nothing to any other origin.
    for (const kind of ["background", "miniapp", "assistant"] as const)
      expect(
        decide(
          { tool: REPLY_TOOL, args: { say: leaf(SAY, own) }, control: null, prepares: true },
          { kind, trust: "personal" },
          { writes: 0, sensitiveReads: 0 },
        ).kind,
        kind,
      ).toBe("deny");
  });

  const given = (s: ReturnType<typeof setup>, more: object = {}) => ({
    mail: leaf(s.mail, codeLabel("mail")),
    say: leaf(SAY, own),
    control: null,
    by: { id: "a_1", name: "Contestar" },
    as: [],
    test: false,
    may: () => true,
    ...more,
  });

  it("D-157 · its card says which automation, it spends none of his own answers, and nothing leaves", async () => {
    const s = setup();
    const r = await s.agent.prepareFromRun(given(s));
    expect(r).toMatchObject({ card: { text: WRITTEN, by: { id: "a_1", name: "Contestar" } } });
    expect("label" in r && r.label.integrity).toBe("external");
    expect(s.card()).toMatchObject({ say: SAY, text: WRITTEN, by: { name: "Contestar" } });
    expect(s.spent()).toBe(0);
    expect(s.left).toEqual([]);
    // Another run of the same mail writes no other.
    expect(await s.agent.prepareFromRun(given(s))).toEqual({ error: "tool-reply-waits" });
    expect(s.reader.requests).toHaveLength(1);
  });

  it("D-157 · the one he asks for while it is written is the one that waits", async () => {
    // His card is there by the time the model answers.
    const s = setup({
      gives: () => {
        const { store } = s.env;
        store.journal.startRun({ id: "his", turn: null, origin: "hand", device: "d", started: 1 });
        store.journal.addProposal({
          id: "p_his",
          run: "his",
          tool: REPLY_TOOL.name,
          args: { values: {}, origins: [] },
          view: { tool: REPLY_TOOL.name, title: "", rows: [], reply: { mail: s.mail } },
          sources: [],
          created: 1,
        });
        return { text: WRITTEN };
      },
    });
    expect(await s.agent.prepareFromRun(given(s))).toEqual({ error: "tool-reply-waits" });
    expect(s.pending()).toHaveLength(1);
    expect(s.card()?.by).toBeUndefined();
  });

  it("D-157 · past the mail's day cap, the month's budget or its own twenty, no model is asked; a test leaves no card", async () => {
    const s = setup();
    expect(await s.agent.prepareFromRun(given(s, { may: () => false }))).toEqual({
      error: "daily-cap",
    });
    let asked = 0;
    const may = () => {
      asked++;
      return true;
    };
    s.over(true);
    expect(await s.agent.prepareFromRun(given(s, { may }))).toEqual({ error: "P13-month-budget" });
    s.over(false);
    // What the budget refuses is counted nowhere.
    expect([asked, s.prepared()]).toEqual([0, 0]);
    expect(s.reader.requests).toHaveLength(0);
    expect(await s.agent.prepareFromRun(given(s, { test: true }))).toMatchObject({
      card: { text: WRITTEN },
    });
    expect(s.pending()).toEqual([]);
    expect(s.prepared()).toBe(1);
  });

  it("D-157 · each one written counts towards the twenty, and past them none is", async () => {
    const s = setup();
    for (let n = 0; n < REPLY_LIMITS.preparedPerDay; n++)
      expect(await s.agent.prepareFromRun(given(s, { test: true }))).toHaveProperty("card");
    expect(await s.agent.prepareFromRun(given(s))).toEqual({ error: "tool-reply-day" });
    expect(s.reader.requests).toHaveLength(REPLY_LIMITS.preparedPerDay);
  });

  it("D-157 · a test is written though one already waits, and who writes it does not get that one", async () => {
    const s = setup();
    await s.agent.prepareFromRun(given(s));
    expect(await s.agent.prepareFromRun(given(s, { test: true }))).toMatchObject({
      card: { text: WRITTEN },
    });
    expect(inputOf(s.reader).content).not.toContain("draft");
    expect(s.pending()).toHaveLength(1);
  });

  it("D-157 · nothing is written where he does not let the actors it is for, or by what is closed to the models", async () => {
    const s = setup();
    const type = s.env.store.get(s.mail)?.entity.type as string;
    s.env.store.access.setGrant("automation:a_1", type, "none", "user:portatil");
    expect(await s.agent.prepareFromRun(given(s, { as: ["automation:a_1"] }))).toHaveProperty(
      "error",
    );
    const control = { ...own, noModel: true };
    expect(await s.agent.prepareFromRun(given(s, { control }))).toHaveProperty("error");
    expect(s.reader.requests).toHaveLength(0);
    expect(s.pending()).toEqual([]);
  });
});

describe("IN-20 to IN-23 · preparing and leaving an answer", () => {
  it("D-146 · who writes it gets the mail and his words and nothing else; it waits on a card with all it will be", async () => {
    const s = setup();
    const r = await s.agent.turn({ text: TEXT, origin: PERSONAL });
    expect(r).toMatchObject({ status: "done", error: null, pending: null });
    expect(r.proposals).toEqual([s.pending()[0]?.id]);
    expect(s.left).toEqual([]);
    const [req] = s.reader.requests;
    expect(req).toMatchObject({ role: "reader", kind: "reply" });
    const { content, marker, ...rest } = inputOf(s.reader);
    expect(rest).toEqual({ say: SAY, today: expect.any(String), weekday: expect.any(String) });
    expect(content).toBe(
      `<<${marker}>>\n${JSON.stringify({ mail: { text: MAIL.cuerpo } })}\n<<${marker}>>`,
    );
    expect(s.card()).toEqual({
      mail: s.mail,
      to: { name: "Ana Ejemplo", address: "ana@example.com" },
      subject: "Re: Reunión",
      box: "elena@imap.example.net",
      say: SAY,
      text: WRITTEN,
      warn: { unproved: true },
      links: [],
      asks: [],
      marks: [],
    });
  });

  it("D-146 · his yes leaves that text, or the one he wrote over it, once", async () => {
    const s = setup();
    const id = (await s.agent.turn({ text: TEXT, origin: PERSONAL })).proposals[0] as string;
    const mine = "Hola, Ana. Mejor el viernes.";
    // Whatever changed in the row on its own (opened, its thread found) takes nothing of what he saw.
    const field = Object.keys(s.env.store.get(s.mail)?.entity.values ?? {})[0] as string;
    const row = s.env.store.get(s.mail);
    s.env.store.update(
      s.mail,
      { [field]: { value: row?.entity.values[field], label: mailLabel("m0") } },
      { actor: "connector" },
    );
    const [a, b] = await Promise.all([
      s.agent.acceptProposal(id, "personal", { values: { text: mine } }),
      s.agent.acceptProposal(id, "personal"),
    ]);
    expect(a).toMatchObject({ status: "done", error: null });
    expect(b).toMatchObject({ error: "no-such-proposal" });
    expect(s.began).toEqual([mine]);
    expect(s.left).toMatchObject([
      { text: mine, mail: s.mail, shown: { to: { address: "ana@example.com" }, text: WRITTEN } },
    ]);
    // What was left is in his mailbox: there is nothing here to take back.
    expect(s.agent.restoreProposal(id, a.run)).toBe("cannot-undo");
    expect(() => s.agent.undoRun(a.run)).toThrow();
    expect(s.pending()).toEqual([]);
  });

  it("D-146 · not from another device, nor by an edit of anything but its text", async () => {
    const s = setup();
    const id = (await s.agent.turn({ text: TEXT, origin: PERSONAL })).proposals[0] as string;
    expect((await s.agent.acceptProposal(id, "shared")).error).toBe("accept-on-a-personal-device");
    for (const edits of [
      { type: "tarea" },
      { values: { mail: "otro" } },
      { values: { to: "x" } },
    ] as { type?: string; values?: Record<string, string> }[])
      expect((await s.agent.acceptProposal(id, "personal", edits)).error).toBe("edit-not-allowed");
    expect(s.left).toEqual([]);
    expect(s.pending()).toHaveLength(1);
  });

  it("D-146 · with a gap, or a mailbox that fails, nothing is left and the card goes on waiting", async () => {
    const gap = setup({ gives: () => ({ text: "Mi cuenta es [falta: tu número de cuenta]." }) });
    const id = (await gap.agent.turn({ text: TEXT, origin: PERSONAL })).proposals[0] as string;
    expect((await gap.agent.acceptProposal(id, "personal")).error).toBe("tool-reply-gap");
    expect(gap.left).toEqual([]);
    expect(gap.pending()).toHaveLength(1);
    const filled = await gap.agent.acceptProposal(id, "personal", {
      values: { text: "Mi cuenta es la de siempre." },
    });
    expect(filled.error).toBeNull();
    let fails = true;
    const cut = setup({
      leave: () => {
        if (fails) throw new ToolError("reply-unsure");
      },
    });
    const c = (await cut.agent.turn({ text: TEXT, origin: PERSONAL })).proposals[0] as string;
    expect((await cut.agent.acceptProposal(c, "personal")).error).toBe("tool-reply-unsure");
    expect(cut.pending()).toHaveLength(1);
    fails = false;
    expect((await cut.agent.acceptProposal(c, "personal")).error).toBeNull();
    expect(cut.left).toHaveLength(1);
  });

  it("D-146 · from the button of a mail, the same: his words and a card", async () => {
    const s = setup();
    const r = await s.agent.prepareReply(s.mail, "dile que sí", { trust: "personal", device: "d" });
    expect(r).toMatchObject({ status: "done", error: null });
    expect(s.card()).toMatchObject({ say: "dile que sí", text: WRITTEN });
    expect((await s.agent.prepareReply(s.mail, "sí", { trust: "shared" })).error).toBe(
      "P32-draft-device",
    );
  });

  it("D-146 · asked to change it, who writes it has the one that waits; the one that waits stays", async () => {
    const s = setup({ gives: (n) => ({ text: n ? "Hola: sí." : WRITTEN }) });
    await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    await s.agent.prepareReply(s.mail, "más corta", { trust: "personal" });
    expect(inputOf(s.reader, 1).content).toContain(JSON.stringify({ draft: WRITTEN }).slice(1, -1));
    expect(
      s
        .pending()
        .map((p) => (p.view as { reply: ReplyCard }).reply.text)
        .sort(),
    ).toEqual([WRITTEN, "Hola: sí."]);
  });

  it("D-146 · one written from a mail closed to the models since is not given to who writes the next", async () => {
    const from: string[] = [];
    const s = setup({ from });
    from.push(s.env.ids.tarea1 as string);
    await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    const type = s.env.store.get(from[0] as string)?.entity.type as string;
    s.env.store.setAiAccess(type, "opaque", "ejemplo");
    from.length = 0;
    expect(
      (await s.agent.prepareReply(s.mail, "más corta", { trust: "personal" })).error,
    ).toBeNull();
    expect(inputOf(s.reader, 1).content).not.toContain("draft");
  });

  it("D-146 · what a mail wrote is never his words, and a plan that brings the text is stopped", async () => {
    const model = setup({ say: { lit: "dile que sí" } });
    expect((await model.agent.turn({ text: TEXT, origin: PERSONAL })).error).toBe(
      "P32-not-his-words",
    );
    const text = setup({ args: { text: { quote: SAY } } });
    expect((await text.agent.turn({ text: TEXT, origin: PERSONAL })).error).toBe(
      "P32-draft-written",
    );
    for (const s of [model, text]) {
      expect(s.reader.requests).toEqual([]);
      expect(s.pending()).toEqual([]);
    }
  });

  it("R3 · a mail he keeps from the models reaches none", async () => {
    for (const level of ["opaque", "restricted", "private"] as const) {
      const s = setup();
      const type = s.env.store.get(s.mail)?.entity.type as string;
      s.env.store.setAiAccess(type, level, "ejemplo");
      const r = await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
      expect(r.status, level).toBe("stopped");
      expect(s.reader.requests).toEqual([]);
    }
  });

  it("«acepta estas» of the conversation leaves none: only its own card does", async () => {
    const s = setup();
    const id = (await s.agent.turn({ text: TEXT, origin: PERSONAL })).proposals[0] as string;
    s.planner.complete = async () => ({
      json: {
        version: 1,
        steps: [{ id: "a1", op: "call", tool: "inbox.accept", args: { proposal: { lit: id } } }],
      },
      usage: { input: 1, output: 1 },
      model: "x",
    });
    const r = await s.agent.turn({ text: "acéptala", origin: PERSONAL });
    if (r.pending) await s.agent.confirm(r.run, (r.pending as { id: string }).id, "personal");
    expect(s.left).toEqual([]);
    expect(s.pending().map((p) => p.id)).toContain(id);
  });

  it("three in a turn and forty in a day, a request too long, and no mailbox: said, and none written", async () => {
    const s = setup();
    s.planner.complete = async () => ({
      json: { version: 1, steps: [1, 2, 3, 4].map(s.step) },
      usage: { input: 1, output: 1 },
      model: "x",
    });
    expect((await s.agent.turn({ text: TEXT, origin: PERSONAL })).error).toBe("tool-reply-turn");
    expect(s.spent()).toBe(REPLY_LIMITS.perTurn);
    while (s.spent() < REPLY_LIMITS.writtenPerDay)
      await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    const over = await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(over.error).toBe("tool-reply-day");
    expect(s.reader.requests).toHaveLength(REPLY_LIMITS.writtenPerDay);
    const long = await setup().agent.prepareReply(s.mail, "a".repeat(REPLY_LIMITS.say + 1), {
      trust: "personal",
    });
    expect(long.error).toBe("tool-reply-say");
    const off = await setup({ off: true }).agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(off.error).toBe("tool-reply-off");
  });
});

describe("IN-23 · the text", () => {
  it("is plain, with nothing hidden in it, the same letters shown and left", () => {
    expect(
      replyText("Hola,\u200b Ana\u202e:\r\n\r\n\r\n\r\n\r\nsí\u0007 \u{E0041}\ufff9\u{13430}\t. "),
    ).toBe("Hola, Ana:\n\n\nsí   .");
    expect(replyText("Vamos 👨‍👩‍👧 y ❤️")).toBe("Vamos 👨‍👩‍👧 y ❤️");
    expect(replyText("  \n ")).toBeNull();
    expect(replyText({})).toBeNull();
    expect(replyText("a".repeat(REPLY_LIMITS.text + 1))).toBeNull();
  });

  it("a gap is seen however it is written, and a web neither he nor the mail gave is marked", () => {
    expect(replyGap("el [falta: día]")).toBe(true);
    expect(replyGap("el [ Falta : día]")).toBe(true);
    for (const x of [
      "[falta]",
      "[falta tu DNI]",
      "[faltan: las fechas]",
      "(falta: x)",
      "[**falta: x**]",
      "［falta: x］",
    ])
      expect(replyGap(x)).toBe(true);
    for (const x of ["me falta: el día", "[faltaba]", "[Faltas] de ayer", "(falta poco)"])
      expect(replyGap(x)).toBe(false);
    expect(newWebs("Entra en pago.cloud o en premio.sh", [])).toEqual(["pago.cloud", "premio.sh"]);
    expect(newWebs("banco.com.ar, bit.ly, tienda.cl/x y pago.xn--p1ai", [])).toHaveLength(4);
    const known = ["Mira https://sala.example.com/plano.", "va a https://mia.example.org"];
    expect(newWebs("EE.UU., p.ej. a las 10.30: S.L. informe.pdf…", [])).toEqual([]);
    expect(
      newWebs("Paga en (malo.com) o a cobros@malo.example, puerto pago.example:8443/x", []),
    ).toEqual(["malo.com", "cobros@malo.example", "pago.example:8443/x"]);
    expect(newWebs("En https://sala.example.com/plano, y https://mia.example.org.", known)).toEqual(
      [],
    );
    expect(
      newWebs("https://sala.example.com/otra www.malo.example pago.example.net/x", known),
    ).toEqual(["https://sala.example.com/otra", "www.malo.example", "pago.example.net/x"]);
  });

  it("what the mail asked for and he did not say is told, unless the text has its gap", async () => {
    let gives: object = {
      missing: ["DNI", 3, "https://malo.example/x", "", "x".repeat(300)],
      text: "Sí.",
    };
    const s = setup({ gives: () => gives });
    await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(s.card()?.asks).toEqual(["DNI", "x".repeat(100)]);
    gives = { missing: ["DNI"], text: "Sí. Mi DNI es [falta: DNI]." };
    gives = { missing: ["DNI", "teléfono"], text: "Mi DNI es [falta: DNI]." };
    const one = await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(s.card(one.proposals[0])?.asks).toEqual(["teléfono"]);
    gives = { missing: ["DNI"], text: "Sí. Mi DNI es [falta: el número]." };
    const next = await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(s.card(next.proposals[0])?.asks).toEqual([]);
  });

  it("D-146 · one that was in the mail is his sender's only while the mail is as it came", async () => {
    const text = "Está en https://sala.example.com/plano";
    for (const touched of [undefined, true] as const) {
      const s = setup({ gives: () => ({ text }), ...(touched ? { touched } : {}) });
      await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
      expect(s.card()?.links).toEqual(touched ? ["https://sala.example.com/plano"] : []);
    }
  });

  it("D-146 · one that a model put in is on the card", async () => {
    const s = setup({ gives: () => ({ text: "Paga en https://pago.example.net/x" }) });
    await s.agent.prepareReply(s.mail, SAY, { trust: "personal" });
    expect(s.card()?.links).toEqual(["https://pago.example.net/x"]);
  });
});
