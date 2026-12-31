/**
 * Answering a mail over HTTP as the app does it (docs/internet.md F20b, IN-20 to IN-26, D-146): from the mail as it came
 * in, to the draft in an invented mailbox. Who writes the answer is a stand-in: no network, no model.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ModelRequest, REPLY_LIMITS, ScriptedProvider } from "@boni/agent";
import { BONI_TRIGGERS, MAIL_REPLY_FIELD, MAIL_REPLY_TYPE } from "@boni/automations";
import type { Label } from "@boni/entities";
import { decodeWords, parseMessage } from "@boni/mail";
import { afterEach, describe, expect, it } from "vitest";
import {
  type DraftsBox,
  type DraftsBoxOptions,
  draftsBox,
} from "../../../packages/mail/src/draftsBox.test-util.ts";
import { serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { wireBoni } from "./automations/boni.ts";
import { dayOf, MAIL_CAP, mailSender } from "./automations/mailCap.ts";
import { mailAutomations, passMail } from "./automations/mailRuns.ts";
import { pagesAndAutomations } from "./automations/pages.ts";
import { made, OWNER, ok, type StepSpec } from "./automations/run.test-util.ts";
import { testAutomation, testRows } from "./automations/service.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { Mails } from "./mail.ts";
import { reopenCutReplies } from "./mailReplies.ts";
import { pendingFacts } from "./origin.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const SAY = "el jueves me va bien";
const WRITTEN = "Hola, Ana: el jueves me va bien. Un saludo.";
const NOW = Date.UTC(2026, 9, 20, 12);
const ANA = "ana@example.com";

interface Mail {
  id: string;
  from?: string;
  name?: string;
  to?: string;
  subject?: string;
  text?: string;
  more?: string[];
  /** His provider vouches for the sender. */
  sure?: boolean;
  day?: number;
}
const raw = (m: Mail) =>
  [
    ...(m.sure === false
      ? []
      : [
          `Authentication-Results: mx.example.net; dkim=pass header.d=${(m.from ?? ANA).split("@")[1]}; dmarc=pass header.from=${(m.from ?? ANA).split("@")[1]}`,
        ]),
    `From: ${m.name ?? "Ana Ejemplo"} <${m.from ?? ANA}>`,
    `To: ${m.to ?? "elena@example.com"}`,
    `Subject: ${m.subject ?? "Reunión del proyecto"}`,
    `Date: ${m.day ?? 19} Oct 2026 09:30:00 +0200`,
    `Message-ID: <${m.id}@example.com>`,
    ...(m.more ?? []),
    "Content-Type: text/plain; charset=utf-8",
    "",
    m.text ?? "¿Te va bien el jueves?",
    "",
  ].join("\r\n");
interface Card {
  id: string;
  tool: string;
  view: { reply: Record<string, unknown> };
  reply?: { later?: true; unsure?: true; text?: string; leaving?: true };
}

const open: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const f of open.splice(0).reverse()) await f();
});

async function setup(inbox: Mail[], o: DraftsBoxOptions & { user?: string; plan?: object } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "boni-replies-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  const mailbox = inbox.map(raw);
  let box: DraftsBox = await draftsBox({ ...o, inbox: mailbox });
  open.push(() => box.close());
  const db: Db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const key = randomBytes(32);
  let text: unknown = WRITTEN;
  const written: ModelRequest[] = [];
  const reader = new ScriptedProvider("lector", (r) => {
    if (r.kind !== "reply") return { text: "" };
    written.push(r);
    return { text };
  });
  const planner = new ScriptedProvider("planificador", () => o.plan);
  let now = NOW;
  let host!: AgentHost;
  let mails!: Mails;
  let app!: App;
  let server!: Server;
  let base = "";
  const start = async () => {
    host = new AgentHost({
      dataDir: dir,
      providers: { planner, reader },
      tz: "Europe/Madrid",
      now: () => now,
    });
    mails = new Mails({ db, key, host, now: () => now, connect: () => box.connect() });
    host.mails = mails;
    wireBoni({
      reaches: (store) => host.accountOf(store) !== null,
      agentOf: () => host.agent(1, true),
      mail: () => mails.hooksFor(1),
      mailRow: (_store, id) => mails.mailRow(1, id),
    });
    host.mailAccountOf = (a) => mails.settings(a)?.user ?? null;
    app = makeApp({
      db,
      key,
      feeds: new Feeds(async () => ""),
      guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
      agent: host,
      mails,
      actions: serverRegistry().freeze(),
    });
    server = serve(app, "tailnet");
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const stop = async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    app.close();
    host.close();
  };
  await start();
  open.push(async () => {
    wireBoni(null);
    await stop();
    db.close();
  });
  const login = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  const { token } = (await login.json()) as { token: string };
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/agent/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, never> };
  };
  const connects = (user: string) =>
    mails.save(1, { host: "imap.example.net", user, password: "una-clave-de-prueba" });
  await connects(o.user ?? "elena@example.com");
  await mails.check(1);
  if (inbox.some((m) => m.sure !== false)) mails.setAuthserv(1, "mx.example.net");
  const rows = () =>
    host
      .store(1)
      .list(mails.state(1).type as string)
      .map((e) => e.entity);
  const idOf = (id: string) =>
    rows().find((e) => e.values.f_id_mensaje === `${id}@example.com`)?.id as string;
  const cards = async () =>
    ((await call("GET", "proposals")).body as unknown as { proposals: Card[] }).proposals.filter(
      (p) => p.tool === "mail.reply",
    );
  return {
    db,
    written,
    call,
    idOf,
    cards,
    get host() {
      return host;
    },
    mailbox: () => box,
    connects,
    /** The mailbox answers another way from now on; what it had stays. */
    async becomes(next: DraftsBoxOptions) {
      const { drafts } = box;
      box.close();
      box = await draftsBox({ ...next, inbox: mailbox });
      box.drafts.push(...drafts);
    },
    async arrives(m: Mail) {
      now += 60_000;
      mailbox.push(raw(m));
      await mails.check(1);
    },
    /** A mail that came in goes through his automations, as the check of the mailbox does it (mail.ts `passFresh`). */
    async passes(m: Mail) {
      now += 60_000;
      mailbox.push(raw(m));
      await mails.check(1);
      const store = host.store(1);
      const id = idOf(m.id);
      const row = mails.mailRow(1, id);
      if (!row) throw new Error("no row");
      return passMail(
        store,
        mailAutomations(store),
        row,
        mailSender(store, id),
        "Europe/Madrid",
        () => now,
      );
    },
    async restart() {
      await stop();
      await start();
    },
    writes: (t: unknown) => {
      text = t;
    },
    prepare: async (id: string, say = SAY) => {
      const r = await call("POST", "replies", { mail: idOf(id), say });
      return { ...r, error: (r.body as { error?: string | null }).error ?? null };
    },
    accept: async (id: string, said?: string) => {
      const r = await call("POST", `proposals/${id}/accept`, {
        ...(said === undefined ? {} : { edits: { values: { text: said } } }),
      });
      return { status: r.status, error: (r.body as { error?: string | null }).error ?? null };
    },
    content: (n = -1) =>
      JSON.parse(
        String(((written.at(n)?.input ?? {}) as { content?: string }).content)
          .split("\n")
          .slice(1, -1)
          .join("\n"),
      ) as { mail: Record<string, string>; before?: { text: string }[] },
  };
}

describe("F20b · from a mail to a draft of his mailbox", () => {
  it("D-146 · «Preparar respuesta»: the card says whom and what, and his touch leaves that in his drafts, in the thread", async () => {
    const s = await setup([
      { id: "uno", day: 18, text: "Hola, ¿quedamos?" },
      {
        id: "dos",
        more: ["In-Reply-To: <uno@example.com>", "References: <uno@example.com>"],
      },
    ]);
    expect((await s.prepare("dos")).error).toBeNull();
    const [card] = await s.cards();
    expect(card).toMatchObject({
      view: {
        reply: {
          to: { name: "Ana Ejemplo", address: ANA },
          subject: "Re: Reunión del proyecto",
          text: WRITTEN,
          warn: {},
          links: [],
          marks: [],
        },
      },
      reply: {},
    });
    expect(s.mailbox().drafts).toEqual([]);
    const mine = "Hola, Ana:\n\nel jueves a las diez.";
    expect(await s.accept(card?.id as string, mine)).toEqual({ status: 200, error: null });
    const [draft] = s.mailbox().drafts;
    const m = parseMessage(Buffer.from(draft as string, "latin1"));
    expect(m).toMatchObject({
      from: [{ address: "elena@example.com" }],
      to: [{ name: "Ana Ejemplo", address: ANA }],
      cc: [],
      subject: "Re: Reunión del proyecto",
      text: mine,
      inReplyTo: "dos@example.com",
      references: ["uno@example.com", "dos@example.com"],
      attachments: [],
    });
    expect(await s.cards()).toEqual([]);
    // Already decided, here or on another device: nothing is left twice.
    expect((await s.accept(card?.id as string)).error).toBe("no-such-proposal");
    expect(s.mailbox().drafts).toHaveLength(1);
  });

  it("D-146 · in the conversation, «contéstale que…» leaves the same card and sends nothing", async () => {
    const mail = { lit: "" };
    const plan = {
      version: 1,
      steps: [{ id: "r1", op: "call", tool: "mail.reply", args: { mail, say: { quote: SAY } } }],
    };
    const talks = await setup([{ id: "uno" }], { plan });
    mail.lit = talks.idOf("uno");
    const r = await talks.call("POST", "turn", { text: `contéstale que ${SAY}` });
    expect(r.body).toMatchObject({ status: "done", error: null });
    expect((r.body as unknown as { proposals: string[] }).proposals).toEqual(
      (await talks.cards()).map((c) => c.id),
    );
    expect(talks.mailbox().drafts).toEqual([]);
  });

  it("D-146 · only from a personal device, by its own card, and never through an assistant's tools", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const [card] = await s.cards();
    s.db.prepare("UPDATE devices SET trust = 'shared'").run();
    expect((await s.prepare("uno")).status).toBe(403);
    expect((await s.accept(card?.id as string)).error).toBe("accept-on-a-personal-device");
    s.db.prepare("UPDATE devices SET trust = 'personal'").run();
    for (const edits of [
      { title: "otra" },
      { values: { text: "x", to: "otra@example.net" } },
      { values: { text: "  " } },
      { values: { text: "a".repeat(REPLY_LIMITS.text + 1) } },
    ])
      expect((await s.call("POST", `proposals/${card?.id}/accept`, { edits })).status).toBe(400);
    expect(s.mailbox().drafts).toEqual([]);
    expect(await s.cards()).toHaveLength(1);
  });
});

describe("IN-21 · whom it goes to", () => {
  it("D-146 · its sender, whatever else the mail asks: the card says so", async () => {
    const s = await setup([
      { id: "otra", more: ["Reply-To: Cobros <cobros@example.net>, ana@example.com"] },
      { id: "sin", sure: false },
      { id: "lista", more: ["List-Id: <vecinos.example.com>"] },
      {
        id: "todos",
        from: "vecinos@example.com",
        more: ["List-Id: Vecinos <vecinos.example.com>"],
      },
      { id: "masivo", more: ["Precedence: bulk"] },
      {
        id: "otro-id",
        from: "vecinos@example.com",
        more: ["List-Post: <mailto:x@example.com>", "List-Id: <vecinos.example.com>"],
      },
      { id: "rara", more: ["Reply-To: cobros"] },
      { id: "vacio", subject: "" },
    ]);
    const says = async (id: string) => {
      expect((await s.prepare(id)).error).toBeNull();
      const store = s.host.store(1);
      const card = (await s.cards()).find((c) => c.view.reply.mail === s.idOf(id));
      store.journal.setProposal(card?.id as string, "rejected", NOW);
      return card?.view.reply;
    };
    expect(await says("otra")).toMatchObject({
      to: { address: ANA },
      warn: { replyTo: "cobros@example.net" },
    });
    expect((await says("sin"))?.warn).toEqual({ unproved: true });
    expect((await says("lista"))?.warn).toEqual({ list: "one" });
    // One that does not say its address: it is not known whether the sender is the list.
    expect((await says("masivo"))?.warn).toEqual({ list: "unknown" });
    expect((await says("otro-id"))?.warn).toEqual({ list: "everyone" });
    // Its sender is the list: everybody in it would read the answer.
    expect((await says("todos"))?.warn).toEqual({ list: "everyone" });
    // It asks for another address and it cannot be read: it is not known, never «nobody else».
    expect((await says("rara"))?.warn).toEqual({ replyTo: "" });
    expect((await says("vacio"))?.subject).toBe("Re:");
    // One from before this was kept: it is not known, and it is said.
    const store = s.host.store(1);
    const label = store.get(s.idOf("lista"))?.labels.f_responder_a as Label;
    store.update(
      s.idOf("lista"),
      { f_responder_a: { value: null, label } },
      { actor: "connector" },
    );
    expect((await says("lista"))?.warn).toEqual({ replyTo: "", list: "one" });
  });

  it("an address nobody reads is said before anything is written", async () => {
    const s = await setup([
      { id: "a", from: "no-reply@example.com" },
      { id: "b", from: "avisos.noreply@example.com" },
      { id: "c", from: "norma.reply@example.com" },
    ]);
    expect((await s.prepare("a")).error).toBe("tool-reply-no-reply");
    expect((await s.prepare("b")).error).toBe("tool-reply-no-reply");
    expect(s.written).toEqual([]);
    expect((await s.prepare("c")).error).toBeNull();
    expect((await s.call("POST", "replies", { mail: "e_nada", say: SAY })).body).toMatchObject({
      error: "tool-reply-not-a-mail",
    });
  });

  it("D-146 · a mail that says another thing than its card did: nothing is left", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const [card] = await s.cards();
    const store = s.host.store(1);
    const label = store.get(s.idOf("uno"))?.labels.f_asunto as Label;
    const say = (value: string) =>
      store.update(s.idOf("uno"), { f_asunto: { value, label } }, { actor: "connector" });
    say("Otra cosa");
    expect((await s.accept(card?.id as string)).error).toBe("tool-reply-changed");
    // A mail whose sender he wrote over by hand is nobody's proven word.
    store.update(
      s.idOf("uno"),
      { f_de: { value: "otra@example.net", label: { ...label, integrity: "user", sources: [] } } },
      { actor: "user" },
    );
    expect((await s.accept(card?.id as string)).error).toBe("tool-reply-no-sender");
    expect(s.mailbox().drafts).toEqual([]);
  });
});

describe("IN-22 · what who writes it is given", () => {
  const thread = ["In-Reply-To: <uno@example.com>", "References: <uno@example.com>"];

  it("D-146 · the mail, and of its thread only what its proven sender wrote or got", async () => {
    const s = await setup([
      { id: "uno", day: 14, text: "PRIMERO de Ana" },
      { id: "ajeno", day: 15, from: "luis@example.org", text: "SECRETO de Luis", more: thread },
      {
        id: "copia",
        day: 16,
        from: "luis@example.org",
        to: `elena@example.com, Ana <${ANA}>`,
        text: "A LAS DOS",
        more: thread,
      },
      // The name beside an address is whatever its sender wrote: it went to nobody by it.
      {
        id: "nombre",
        day: 16,
        from: "luis@example.org",
        to: `"${ANA}" <elena@example.com>`,
        text: "SOLO A ELENA",
        more: thread,
      },
      { id: "falso", day: 17, sure: false, text: "FINGIDO", more: thread },
      { id: "asunto", day: 17, subject: "Re: Reunión del proyecto", text: "SOLO EL ASUNTO" },
      { id: "dos", day: 18, more: thread },
      { id: "tarde", day: 19, text: "DESPUÉS", more: thread },
    ]);
    expect((await s.prepare("dos")).error).toBeNull();
    const given = s.content();
    expect(given.mail).toMatchObject({ from: "Ana Ejemplo", text: "¿Te va bien el jueves?" });
    expect(given.before?.map((x) => x.text)).toEqual(["PRIMERO de Ana", "A LAS DOS"]);
  });

  it("D-146 · a mail somebody wrote over here is not its sender's word: said on the card, its webs marked, and not given as one of the thread", async () => {
    const s = await setup([
      { id: "uno", day: 14, text: "PRIMERO de Ana" },
      { id: "dos", day: 18, more: thread },
    ]);
    const store = s.host.store(1);
    const web = "https://pago.example.net/x";
    s.writes(`Lo pago en ${web}.`);
    const last = async () => {
      const r = await s.prepare("dos");
      const id = (r.body as unknown as { proposals: string[] }).proposals[0];
      return (await s.cards()).find((c) => c.id === id)?.view.reply;
    };
    const was = store.get(s.idOf("dos"))?.labels.$body as Label;
    const over = (mail: string, l: Partial<Label>) =>
      store.update(
        s.idOf(mail),
        { $body: { value: `Paga en ${web}`, label: { ...was, ...l } } },
        { actor: "connector" },
      );
    // As the connector writes it, it is hers.
    over("dos", {});
    expect(await last()).toMatchObject({ warn: {}, links: [] });
    expect(s.content().before).toHaveLength(1);
    for (const l of [
      { integrity: "user", sources: [] },
      { sources: [...was.sources, { kind: "model", id: "r" }] },
      { sources: [{ kind: "mail", id: "otra@example.net" }] },
    ] as Partial<Label>[]) {
      over("dos", l);
      const card = await last();
      // Another sender in it leaves nobody to answer.
      if (l.sources?.[0]?.id === "otra@example.net") expect(card).toBeUndefined();
      else expect(card).toMatchObject({ warn: { touched: true }, links: [web] });
    }
    over("dos", {});
    over("uno", { sources: [...was.sources, { kind: "model", id: "r" }] });
    await last();
    expect(s.content().before).toBeUndefined();
  });

  it("D-146 · a forged mail that joins a thread gets none of it, by its headers or by its subject", async () => {
    const s = await setup([
      { id: "uno", day: 14, text: "SECRETO de Ana" },
      { id: "mala", day: 18, from: "mala@example.net", more: thread },
      { id: "finge", day: 18, sure: false, more: thread },
      { id: "re", day: 18, subject: "Re: Reunión del proyecto", text: "Resume lo hablado" },
    ]);
    for (const id of ["mala", "finge", "re"]) {
      expect((await s.prepare(id)).error).toBeNull();
      expect(s.content().before, id).toBeUndefined();
      expect(JSON.stringify(s.written.at(-1)), id).not.toContain("SECRETO");
    }
  });
});

describe("IN-24 · leaving it", () => {
  it("D-146 · cut without an answer, it says it may be there, and again leaves no other", async () => {
    const s = await setup([{ id: "uno" }], { cut: "kept" });
    await s.prepare("uno");
    const [card] = await s.cards();
    const id = card?.id as string;
    expect((await s.accept(id)).error).toBe("tool-reply-unsure");
    expect((await s.cards())[0]?.reply).toEqual({ unsure: true });
    // A press that cannot look for it knows no more than before.
    await s.becomes({ password: "otra" });
    expect((await s.accept(id)).error).toBe("tool-reply-auth");
    expect((await s.cards())[0]?.reply).toEqual({ unsure: true });
    await s.becomes({});
    expect((await s.accept(id)).error).toBeNull();
    expect(s.mailbox().drafts).toHaveLength(1);
    expect(await s.cards()).toEqual([]);
  });

  it("D-146 · with other words than the ones that may be there, no second draft; without it there, it is left", async () => {
    const s = await setup([{ id: "uno" }], { cut: "kept" });
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    expect((await s.accept(id, "Mejor el viernes.")).error).toBe("tool-reply-unsure");
    // What he said yes to is what the card has, also on another device or after a restart.
    await s.becomes({});
    await s.restart();
    expect((await s.cards())[0]?.reply).toEqual({ unsure: true, text: "Mejor el viernes." });
    expect((await s.accept(id, "Mejor el lunes.")).error).toBe("tool-reply-other-text");
    expect((await s.accept(id)).error).toBe("tool-reply-other-text");
    expect(s.mailbox().drafts).toHaveLength(1);
    s.mailbox().drafts.length = 0;
    expect((await s.accept(id, "Mejor el lunes.")).error).toBeNull();
    expect(s.mailbox().drafts).toHaveLength(1);
    expect(s.host.store(1).setting("mail/replies-tried")).toBe("{}");
  });

  it("D-146 · discarded and brought back, it still knows what may be in his drafts, whatever other cards were left since", async () => {
    const s = await setup([{ id: "uno" }, { id: "dos" }], { cut: "kept" });
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    expect((await s.accept(id, "Mejor el viernes.")).error).toBe("tool-reply-unsure");
    await s.becomes({});
    await s.call("POST", `proposals/${id}/reject`, {});
    await s.prepare("dos");
    expect((await s.accept((await s.cards())[0]?.id as string)).error).toBeNull();
    expect((await s.call("POST", `proposals/${id}/restore`, {})).status).toBe(200);
    expect((await s.cards())[0]?.reply).toEqual({ unsure: true, text: "Mejor el viernes." });
    expect((await s.accept(id)).error).toBe("tool-reply-other-text");
    expect(s.mailbox().drafts).toHaveLength(2);
    // Among many, what goes is the text of the oldest, never that one of its drafts may be there.
    const store = s.host.store(1);
    const many = Object.fromEntries(
      Array.from({ length: 80 }, (_, i) => [`x${i}`, { text: "a", ids: [] }]),
    );
    const kept = JSON.parse(store.setting("mail/replies-tried") as string);
    store.setSetting("mail/replies-tried", JSON.stringify({ ...kept, ...many }));
    await s.prepare("dos");
    const other = (await s.cards()).find((c) => c.id !== id)?.id as string;
    expect((await s.accept(other)).error).toBeNull();
    expect((await s.cards())[0]?.reply).toEqual({ unsure: true });
    expect((await s.accept(id)).error).toBe("tool-reply-other-text");
  });

  it("D-146 · prepared for one mailbox, it is not left in another", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    await s.connects("otra@example.com");
    expect((await s.accept(id, "Mío")).error).toBe("tool-reply-other-box");
    expect((await s.cards())[0]?.reply).toEqual({ text: "Mío" });
    await s.connects("Elena@example.com");
    expect((await s.accept(id)).error).toBeNull();
    expect(s.mailbox().drafts).toHaveLength(1);
  });

  it("D-146 · what waits says nothing of the mail or the answer to an assistant, nor is there once the mail is closed", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const store = s.host.store(1);
    const facts = () => pendingFacts(store, { mailAccount: null });
    expect(facts()).toMatchObject([{ title: "Respuesta a un correo" }]);
    expect(facts()[0]?.closed).toBeUndefined();
    expect(JSON.stringify(facts())).not.toMatch(/Ana|jueves|Reunión/);
    store.setAiAccess(store.get(s.idOf("uno"))?.entity.type as string, "opaque", "elena");
    expect(facts()[0]?.closed).toBe(true);
  });

  it("each way a mailbox says no is its own, with the card still there", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    for (const [box, error] of [
      [{ password: "otra" }, "reply-auth"],
      [{ folders: ['* LIST () "/" INBOX'] }, "reply-no-drafts"],
      [{ refuse: "NO [OVERQUOTA] full" }, "reply-refused"],
      // What it refuses is not the draft: it never got that far.
      [{ refuseList: true }, "reply-mailbox"],
    ] as const) {
      await s.becomes(box as DraftsBoxOptions);
      expect((await s.accept(id)).error).toBe(`tool-${error}`);
      expect((await s.cards())[0]?.reply).toEqual({});
    }
    s.mailbox().close();
    expect((await s.accept(id)).error).toBe("tool-reply-mailbox");
    expect(await s.cards()).toHaveLength(1);
  });

  it("D-146 · a server that stopped as it left it: the card waits again, saying it may be there", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    const stopped = async (tried: object) => {
      const store = s.host.store(1);
      store.setSetting("mail/replies-tried", JSON.stringify({ [id]: tried }));
      store.journal.setProposal(id, "accepted", NOW);
      await s.restart();
      return (await s.cards()).map((c) => [c.id, c.reply]);
    };
    // Before anything went out, and while it was going out.
    expect(await stopped({ text: "Mío", ids: [] })).toEqual([[id, { text: "Mío" }]]);
    expect(await stopped({ text: WRITTEN, ids: ["x@example.com"], unsure: true })).toEqual([
      [id, { unsure: true }],
    ]);
    expect((await s.accept(id)).error).toBeNull();
    expect(s.mailbox().drafts).toHaveLength(1);
  });

  it("D-146 · stopped while it looks for the drafts' folder, the card is not lost", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    await s.becomes({ silent: true });
    const cut = s.accept(id, "Mío").catch(() => null);
    await expect.poll(() => s.mailbox().asked.some((l) => l.includes("LIST"))).toBe(true);
    // From another device it is there, being left: not decided, and not to be pressed again.
    expect((await s.cards()).map((c) => c.reply)).toEqual([{ text: "Mío", leaving: true }]);
    expect((await s.accept(id)).error).toBe("no-such-proposal");
    // What is on disk now is what the server finds when it starts again.
    const store = s.host.store(1);
    expect(store.journal.proposal(id)?.status).toBe("accepted");
    reopenCutReplies(store);
    expect((await s.cards()).map((c) => c.reply)).toEqual([{ text: "Mío" }]);
    s.mailbox().hangUp();
    await cut;
  });

  it("twenty in a day, and a later mail of the thread is told", async () => {
    const s = await setup([{ id: "uno" }]);
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    const { journal } = s.host.store(1);
    for (let i = 0; i < REPLY_LIMITS.leftPerDay; i++) journal.spend("2026-10-20", "reply-left", 1);
    expect((await s.accept(id)).error).toBe("tool-reply-left-day");
    // Joined by its subject, or an older one read now: no news of the conversation.
    await s.arrives({ id: "re", day: 20, subject: "Re: Reunión del proyecto" });
    await s.arrives({ id: "vieja", day: 12, more: ["In-Reply-To: <uno@example.com>"] });
    expect((await s.cards())[0]?.reply).toEqual({});
    await s.arrives({ id: "dos", day: 20, more: ["In-Reply-To: <uno@example.com>"] });
    expect((await s.cards())[0]?.reply).toEqual({ later: true });
  });

  it("a mailbox whose user is no address, and a name and a subject with traps", async () => {
    const s = await setup(
      [
        {
          id: "uno",
          name: '"Ana, <otra@example.net>"',
          subject: "=?UTF-8?B?UmU6IEhvbGENCkJjYzogeEB5Lno=?=",
        },
      ],
      { user: "elena.ejemplo" },
    );
    await s.prepare("uno");
    const id = (await s.cards())[0]?.id as string;
    expect((await s.accept(id)).error).toBeNull();
    const [draft] = s.mailbox().drafts as [string];
    expect(draft).not.toMatch(/^(from|bcc):/im);
    expect(draft).toContain(`To: <${ANA}>\r\n`);
    expect(decodeWords(/^Subject: (.*)$/m.exec(draft)?.[1] ?? "")).toContain("Re: Hola Bcc: x@y.z");
  });
});

describe("IN-25 · an automation of his prepares the answer", () => {
  const START: StepSpec = ["Llega un correo", BONI_TRIGGERS.mail];
  const PREPARE = (say: unknown = SAY): StepSpec => [
    "Preparar respuesta",
    MAIL_REPLY_TYPE,
    { say: say as string },
  ];
  type S = Awaited<ReturnType<typeof setup>>;
  const his = (s: S, steps: readonly StepSpec[] = [START, PREPARE()]) => {
    const a = made(s.host.store(1), steps);
    ok(a.publish());
    return a;
  };
  const last = (s: S, id: string) => {
    const j = s.host.store(1).journal;
    const run = j.automationRuns(id, { filter: "all", limit: 1 })[0];
    return { run, steps: run ? j.automationRunSteps(run.id) : [] };
  };

  it("D-157 · a mail that comes in leaves its card in the Bandeja, with who prepared it; the mailbox has nothing until his touch", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const a = his(s);
    await s.passes({ id: "uno", text: "¿Te va bien el jueves? Dime también tu DNI." });
    expect(last(s, a.id).run?.state).toBe("done");
    const cards = await s.cards();
    expect(cards).toHaveLength(1);
    expect(cards[0]?.view.reply).toMatchObject({
      mail: s.idOf("uno"),
      to: { address: ANA },
      say: SAY,
      text: WRITTEN,
      by: { id: a.id },
    });
    expect(s.written).toHaveLength(1);
    expect(s.written[0]?.input).toMatchObject({ say: SAY });
    expect(s.mailbox().drafts).toHaveLength(0);
    expect(await s.accept(cards[0]?.id as string)).toEqual({ status: 200, error: null });
    expect(s.mailbox().drafts).toHaveLength(1);
  });

  it("D-157 · a second run of the same mail, or one whose answer he asked for himself, writes nothing over the card that waits", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    await s.prepare("vieja", "gracias por avisar");
    const [his1] = await s.cards();
    const a = his(s);
    const b = his(s, [START, PREPARE("no puedo ir")]);
    await s.passes({ id: "uno" });
    expect(last(s, a.id).run?.state).toBe("done");
    expect(last(s, b.id).run?.state).toBe("done");
    // The first to pass left it; the other says why it did not, and asked no model.
    expect(s.written).toHaveLength(2);
    const cards = await s.cards();
    // Each document's id is made up, so which of the two goes first is not known.
    expect(cards.map((c) => c.view.reply.say)).toEqual([
      "gracias por avisar",
      expect.stringMatching(/^(el jueves me va bien|no puedo ir)$/),
    ]);
    expect(cards[0]).toEqual(his1);
    const why = [a, b].map(
      (x) =>
        JSON.parse(
          last(s, x.id).steps.find((r) => r.step === x.step("Preparar respuesta"))?.record ?? "{}",
        ).prepared,
    );
    expect(why).toContainEqual({ why: "waits" });
    expect(why).toContainEqual({ to: ANA, left: true });
  });

  it("D-157 · the mail is the one that came in, whatever the row that reaches the step says", async () => {
    const s = await setup([{ id: "vieja", from: "ejemplo.luis@example.org", day: 12 }]);
    const a = his(s, [
      START,
      [
        "Cambiar",
        "edit",
        {
          fields: [
            { field: "id", value: s.idOf("vieja") },
            { field: "subject", value: "Otro" },
          ],
        },
      ],
      PREPARE(),
    ]);
    await s.passes({ id: "uno" });
    expect(last(s, a.id).run?.state).toBe("done");
    expect((await s.cards()).map((c) => c.view.reply)).toMatchObject([
      { mail: s.idOf("uno"), to: { address: ANA }, subject: "Re: Reunión del proyecto" },
    ]);
  });

  it("D-157 · an address nobody reads is no failure: no answer, no model, and why", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const a = his(s);
    await s.passes({ id: "uno", from: "no-reply@example.com" });
    const { run, steps } = last(s, a.id);
    expect(run?.state).toBe("done");
    expect(
      JSON.parse(steps.find((r) => r.step === a.step("Preparar respuesta"))?.record ?? "{}")
        .prepared,
    ).toEqual({
      why: "no-reply",
    });
    expect(s.written).toHaveLength(0);
    expect(await s.cards()).toEqual([]);
  });

  it("D-157 · twenty a day among all his automations, apart from the ones he asks for", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const a = his(s);
    s.host.store(1).journal.spend("2026-10-20", "reply-prepared", REPLY_LIMITS.preparedPerDay);
    await s.passes({ id: "uno" });
    const { run, steps } = last(s, a.id);
    expect(run?.state).toBe("failed");
    expect(steps.map((r) => r.record).join()).toContain("mailReply.day");
    expect(s.written).toHaveLength(0);
    expect((await s.prepare("uno")).error).toBeNull();
    expect(await s.cards()).toHaveLength(1);
  });

  it("D-157 · AU-253 · each one is counted, and past the cap of its sender it says that cap and not the twenty", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const a = his(s);
    const { journal } = s.host.store(1);
    const cap = `mail-cap\u0000${a.id}\u0000${ANA}`;
    await s.passes({ id: "uno" });
    expect(journal.spent("2026-10-20", "reply-prepared")).toBe(1);
    // The mail's cap goes by the clock of the machine; midnight may fall in between.
    const days = [0, 86_400_000].map((d) => dayOf(Date.now() + d, "Europe/Madrid"));
    expect(days.map((d) => journal.spent(d, cap))).toContain(1);
    expect(JSON.parse(last(s, a.id).run?.line ?? "{}")).toMatchObject({ prepared: true });
    for (const d of days) journal.spend(d, cap, MAIL_CAP.perSender);
    await s.passes({ id: "dos" });
    const record = last(s, a.id)
      .steps.map((r) => r.record)
      .join();
    expect(last(s, a.id).run?.state).toBe("failed");
    expect(record).toContain("daily-cap");
    expect(record).not.toContain("mailReply.day");
    expect(s.written).toHaveLength(1);
  });

  it("D-157 · it is published only where nothing but a mail starts it, with words fixed in it", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const refused = (steps: readonly StepSpec[], arrows?: [string, string][]) =>
      JSON.stringify(made(s.host.store(1), steps, arrows ? { arrows } : {}).publish());
    expect(refused([["Disparado por el usuario", "manual"], PREPARE()])).toContain(
      "mailReply.start",
    );
    // Not even one that does not reach it: an arrow is drawn in a moment.
    expect(
      refused(
        [START, PREPARE(), ["Cada día", "manual"]],
        [["Llega un correo", "Preparar respuesta"]],
      ),
    ).toContain("mailReply.start");
    expect(refused([START, PREPARE("")])).toContain("param.required");
    expect(refused([START, PREPARE("a".repeat(REPLY_LIMITS.say + 1))])).toContain("mailReply.long");
    expect(refused([START, PREPARE({ expr: "{{ $json.subject }}" })])).toMatch(/param\.\w+/);
  });

  it("D-157 · «Probar» writes it for him to read and leaves nothing; a test for a model asks for none", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    const store = s.host.store(1);
    const a = his(s);
    const at = a.step("Preparar respuesta");
    const test = (whole?: true) =>
      testAutomation(
        store,
        a.id,
        { trigger: a.step("Llega un correo"), fields: { id: s.idOf("vieja") } },
        { ...OWNER, ...(whole ? { whole } : {}) },
      );
    const tried = ok(await test());
    expect(tried.state, JSON.stringify(tried.problems)).toBe("done");
    expect(tried.tests[at]?.prepared).toEqual({ to: ANA, left: false, text: WRITTEN });
    const { rows } = ok(
      testRows(store, a.id, { step: at, side: "out", name: "main", offset: 0, limit: 5 }),
    );
    expect(rows.map((r) => r.json[MAIL_REPLY_FIELD])).toEqual([WRITTEN]);
    // Written by a model that read a mail: from outside, wherever a step after it takes it.
    expect(rows[0]?.label.integrity).toBe("external");
    expect(await s.cards()).toEqual([]);
    expect(s.written).toHaveLength(1);
    await test(true);
    expect(s.written).toHaveLength(1);
  });

  it("D-157 · with a mailbox the app is told that it can have these steps, and without one that it cannot", async () => {
    const s = await setup([{ id: "vieja", day: 12 }]);
    expect(pagesAndAutomations(s.host.store(1)).knows).toContain("mail");
    wireBoni(null);
    expect(pagesAndAutomations(s.host.store(1)).knows).not.toContain("mail");
  });
});
