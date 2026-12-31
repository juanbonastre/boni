// Mail as an automation (docs/automatizaciones.md §5.17, phase F16): «Leer correo» is its own document, what it
// saves is decided by a cell, each thing it proposes is its own card, the «Decisora»'s doubt is a «Preguntar», the
// day's cap sits at the trigger, and the conversion of the mail settings loses nothing (AU-249 to AU-255).
//
// Invented mails (`ejemplo.*@example.*`) and scripted readers, never a real mailbox or a model: the server's real
// port (`boniPortFor`, `serverAi`) over a real store, the readers answering from a script.

import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join as pathJoin } from "node:path";
import { Readable } from "node:stream";
import {
  ensureSystemTypes,
  type Left,
  type ModelRequest,
  type Reading,
  ScriptedProvider,
} from "@boni/agent";
import {
  ANSWER_FIELD,
  ASK_TYPE,
  type Automation,
  BONI_DOUBT,
  BONI_PARAMS,
  BONI_TRIGGERS,
  type BoniCall,
  type Cell,
  CHOSEN,
  CREATE_CHOSEN,
  EXAMPLE_SOURCE,
  FORMAT,
  type PieceRead,
  type PieceReply,
  type PolicyCall,
  type Row,
} from "@boni/automations";
import { join, label } from "@boni/entities";
import type { AuthResults } from "@boni/mail";
import { measure, measureAsync, TIMED, under } from "@boni/pace";
import type { ProposalRow, UserStore } from "@boni/store";
import { SYS } from "@boni/views";
import { afterEach, describe, expect, it, vi } from "vitest";
import { areasView } from "../accuracy.ts";
import { AgentHost, serveAgent } from "../agent.ts";
import { AUTO_AREA, setAutoState } from "../autoAccept.ts";
import { automationsCollection } from "../automationsCollection.ts";
import { MAIL_FLOW } from "../boniIds.ts";
import { inboxCard } from "../inboxCard.ts";
import { AUTHSERV, authservSeen } from "../mail.ts";
import { automationLabel } from "../ownerLabels.ts";
import { likeKey } from "../proposalReading.ts";
import { mailWhat } from "../runInfo.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { runRowOf } from "./acceptRunName.ts";
import { pieceRequest } from "./ai.ts";
import { BONI_AUTHOR, wireBoni } from "./boni.ts";
import { closeKept } from "./closed.ts";
import { keepBoni } from "./convert.ts";
import { PRUNE_BATCH, pruneRuns } from "./keep.ts";
import { cellArea, judgeCells, learningOf } from "./learning.ts";
import {
  DOUBT_WAIT_DAYS,
  drawReadMail,
  NONE_OPTION,
  type ReadMailConfig,
  readMailChanges,
} from "./mailAutomation.ts";
import { MAIL_CAP, mailCapLeft, mailCapOf } from "./mailCap.ts";
import {
  bothReadings,
  knownSender,
  type MailHooks,
  mailLabel,
  PENDING_TITLES,
  pendingTitles,
  runMailPiece,
} from "./mailPieces.ts";
import { mailAutomations, passMail } from "./mailRuns.ts";
import { wireAutomationModels } from "./modelsOf.ts";
import { automationPolicy, consentIn } from "./policy.ts";
import type { RunProposalView } from "./proposal.ts";
import { publish, setEnabled } from "./publish.ts";
import { publishedOf } from "./published.ts";
import { cite, folder, HAND, made, NOW, OWNER, ok, ZONE } from "./run.test-util.ts";
import { answerAsk, expireWaits, runBoni, runsOf, undoAutomationRun } from "./runs.ts";
import { keepDraft, testAutomation, testRows } from "./service.ts";
import { triggerMail } from "./triggerMail.ts";
import { askCardId, askPlace } from "./waits.ts";

/** A mail's text, as the trigger labels it: from outside (invented). */
const MAIL = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);

const f = folder("correo");
afterEach(() => {
  wireBoni(null);
  wireAutomationModels(null);
});

const CORREO = typeId("correo");
const KNOWN = "ejemplo.conocido@example.com";
const OTHER = "ejemplo.otro@example.com";
/** The authserv-id of his provider (invented), as the mailbox's settings would hold it. */
const TRUSTED = "mx.example.net";
/** His own words, as a step's panel carries them. */
const MINE = label("user", "personal", []);

/** A store with a mail collection and the two it proposes into, shaped like his (generated ids, his keys). */
function mailStore(s: UserStore = f.store()): UserStore {
  seed(
    s,
    [
      {
        key: "correo",
        name: "Correos",
        folder: "correos/",
        fields: {
          asunto: "text",
          de: "text",
          de_nombre: "text",
          responder_a: "text",
          hilo: "text",
          texto: "text",
          evento_uid: "text",
          evento_titulo: "text",
          evento_dia: "text",
          autenticacion: "text",
        },
      },
      { key: "tarea", name: "Tareas", folder: "tareas/", fields: { dia: "date" } },
      {
        key: "evento",
        name: "Eventos",
        folder: "eventos/",
        fields: { dia: "date", hora: "time", fin: "time" },
      },
    ],
    {},
  );
  return s;
}

/** One mail as the connector keeps it (mail.ts `keep`): every value the sender's, from outside. */
function mail(
  s: UserStore,
  o: {
    from: string;
    subject: string;
    text?: string;
    name?: string;
    replyTo?: string;
    thread?: string;
    invite?: { uid: string; title: string; day: string };
    /**
     * Its Authentication-Results as the connector keeps them: by default the trusted provider's pass for its From
     * domain (what a mail from a real provider brings); `null`, none.
     */
    auth?: AuthResults[] | null;
  },
): string {
  const l = label("external", "personal", [{ kind: "mail", id: o.from }], true);
  const w = (value: unknown) => ({ value, label: l });
  const values: Record<string, { value: unknown; label: typeof l }> = {
    f_title: w(o.subject),
    f_asunto: w(o.subject),
    f_de: w(o.from),
    f_texto: w(o.text ?? ""),
  };
  if (o.name) values.f_de_nombre = w(o.name);
  if (o.replyTo) values.f_responder_a = w(o.replyTo);
  if (o.thread) values.f_hilo = w(o.thread);
  const auth =
    o.auth === undefined
      ? [
          {
            authserv: TRUSTED,
            results: [{ method: "dmarc", result: "pass", from: o.from.split("@")[1] }],
          },
        ]
      : o.auth;
  if (auth) values.f_autenticacion = w(JSON.stringify(auth));
  if (o.invite) {
    values.f_evento_uid = w(o.invite.uid);
    values.f_evento_titulo = w(o.invite.title);
    values.f_evento_dia = w(o.invite.day);
  }
  return s.create(CORREO, values as never, { actor: "connector" }).entity.id;
}

/** The mail's code as the pieces get it (mail.ts `hooksFor`), over the test's store. */
function hooksOf(
  s: UserStore,
  o: { calendar?: Set<string>; trusted?: string | null } = {},
): MailHooks {
  return {
    type: CORREO,
    mailbox: "ejemplo.elena@example.com",
    trustedAuthserv: o.trusted === undefined ? TRUSTED : o.trusted,
    text: (v) => `De: ${v.f_de}\nAsunto: ${v.f_asunto}\n\n${v.f_texto ?? ""}`,
    userIn: () => "to",
    noInvitation: async (mail) =>
      o.calendar?.has(String(s.get(mail)?.entity.values.f_evento_uid)) ?? false,
    relations: () => ({}),
    target: (k) =>
      k === "tarea"
        ? { date: "dia", time: null, endTime: null, fill: [] }
        : k === "evento"
          ? { date: "dia", time: "hora", endTime: "fin", fill: [] }
          : null,
    threadMails: (m) => {
      const h = s.get(m)?.entity.values.f_hilo;
      return new Set(
        s
          .list(CORREO)
          .filter((x) => x.entity.id !== m && !!h && x.entity.values.f_hilo === h)
          .map((x) => x.entity.id),
      );
    },
    mailOfProposal: () => "",
  };
}

/** A row as the engine hands it: from a trigger, nothing decided its way. */
const row = (json: Record<string, Cell>, l: Row["label"]): Row => ({
  json,
  label: l,
  path: null,
  parent: null,
});

/** The trigger's row of a mail (mail.ts `mailRow`). */
function rowOf(s: UserStore, id: string): Row {
  const e = s.get(id);
  if (!e) throw new Error("no mail");
  return row({ id, subject: String(e.entity.values.f_asunto) }, mailLabel(e));
}

/** One unit of a piece, as the engine hands it to the port. */
function piece(
  type: string,
  row: Row | null,
  o: {
    values?: Record<string, Cell>;
    read?: (r: PieceRead) => Promise<PieceReply>;
    startedBy?: BoniCall["startedBy"];
  } = {},
): BoniCall {
  return {
    automation: MAIL_FLOW,
    step: "s_pieza",
    type,
    name: type,
    values: Object.fromEntries(
      Object.entries(o.values ?? {}).map(([k, value]) => [
        k,
        { value, label: MINE, derived: false },
      ]),
    ),
    args: {},
    row,
    test: false,
    startedBy: o.startedBy ?? "schedule",
    ...(o.read ? { read: o.read } : {}),
  };
}

/** A reading's answer: one thing for the recipient per item. */
const reading = (
  items: { kind: "task" | "event"; title: string; due?: string | null; start?: string }[],
) => ({
  items: items.map((i) => ({
    kind: i.kind,
    actor: "recipient",
    title: i.title,
    due: i.due ?? null,
    quote: "",
    ...(i.start ? { start: i.start } : {}),
  })),
});

/** A pending (or decided) proposal of the old engine to create in `collection`, from a mail of `sender`. */
function proposal(
  s: UserStore,
  o: {
    id: string;
    sender: string;
    collection: string;
    title: string;
    status?: ProposalRow["status"];
    edits?: boolean;
    sources?: string[];
    at?: number;
  },
) {
  s.journal.startRun({
    id: `r_${o.id}`,
    turn: null,
    origin: "background",
    device: null,
    started: o.at ?? NOW,
  });
  s.journal.addProposal({
    id: o.id,
    run: `r_${o.id}`,
    tool: "entities.create",
    args: {
      values: { type: { value: o.collection }, values: { value: { title: o.title } } },
      origins: [],
    },
    view: {
      tool: "entities.create",
      title: "Crear",
      rows: [
        { arg: "type", role: "type", value: o.collection, detail: o.collection },
        { arg: "values.title", value: o.title },
      ],
    },
    sources: o.sources ?? ["code:mail", `mail:${o.sender}`],
    created: o.at ?? NOW,
  });
  if (o.status && o.status !== "pending")
    s.journal.setProposal(
      o.id,
      o.status,
      (o.at ?? NOW) + 1,
      o.edits ? { values: { title: { from: o.title, to: `${o.title} (corregido)` } } } : null,
    );
}

/** Three of his acceptances, as proposed, of what `sender` sent for `collection`: «conocido» (`wouldAccept`). */
function knownFor(s: UserStore, sender: string, collection: string) {
  for (let i = 0; i < 3; i++)
    proposal(s, {
      id: `p_${sender}_${collection}_${i}`,
      sender,
      collection,
      title: `Cosa ${i}`,
      status: "accepted",
      at: NOW - (10 - i) * 86_400_000,
    });
}

const CONFIG: ReadMailConfig = {
  id: MAIL_FLOW,
  name: "Leer correo",
  collections: [
    { key: "tarea", name: "Tareas" },
    { key: "evento", name: "Eventos" },
  ],
  rules: [
    { sender: "@boletin.example.com", do: "skip", collection: null },
    { sender: "ejemplo.agenda@example.org", do: "collection", collection: "evento" },
    // A rule into a collection that is not his any more is left out.
    { sender: "ejemplo.viejo@example.org", do: "collection", collection: "borrada" },
  ],
  instructions: "Las fechas de entrega son tareas.",
  examples: [{ mail: "Hola, ¿nos vemos el jueves a las 10?", want: '[{"kind":"event"}]' }],
  modules: ["tasks", "events"],
  days: 60,
};

/**
 * The server wired as main.ts does, with scripted models: the reader answers `read(req)`, the decision model
 * `decide(req)` (none: «Modelos» has no decision model). Returns the providers, which keep every request.
 */
function wired(
  s: UserStore,
  o: {
    read?: (req: ModelRequest) => unknown;
    decide?: ((req: ModelRequest) => unknown) | null;
    calendar?: Set<string>;
  } = {},
) {
  const hooks = hooksOf(s, o.calendar ? { calendar: o.calendar } : {});
  wireBoni({
    reaches: () => true,
    agentOf: () => {
      throw new Error("no plan of before runs a piece");
    },
    mail: () => hooks,
    mailRow: (st, id) => (id ? rowOf(st, id) : null),
  });
  const reader = new ScriptedProvider("ejemplo:lectora", (req) => o.read?.(req) ?? reading([]));
  const decider =
    o.decide === null
      ? null
      : new ScriptedProvider(
          "ejemplo:decisora",
          (req) => o.decide?.(req) ?? { c: { choice: "tarea", confidence: 0.9 } },
        );
  wireAutomationModels({
    models: {
      stepProvider: (_a, kind) =>
        kind === "decision"
          ? decider
            ? { provider: decider, model: decider.id, tag: null, key: "server" as const }
            : { refused: "no-model" }
          : { provider: reader, model: reader.id, tag: null, key: "server" as const },
      overBudget: () => false,
      resolveModel: () => ({ refused: "no-model" }),
      offered: () => false,
    },
    accountOf: () => 1,
  });
  return { hooks, reader, decider };
}

/** «Leer correo» as Boni's code had it before (a preset flow version), and kept as mail.ts keeps it (AU-254). */
function converted(s: UserStore, config: ReadMailConfig = CONFIG, by = "preset") {
  s.journal.saveFlow({
    id: MAIL_FLOW,
    name: "Leer correo",
    trigger: { kind: "mail" },
    inputs: [{ id: "text" }],
    plan: { version: 1, steps: [] },
    layout: null,
    by,
    enabled: true,
    created: NOW - 30 * 86_400_000,
  });
  return keepBoni(
    s,
    {
      id: MAIL_FLOW,
      boni: "readMail",
      draw: () => drawReadMail(config),
      changes: readMailChanges,
    },
    NOW,
  );
}

/** One mail read by the published «Leer correo», as mail.ts `proposeByAutomation` starts it. */
async function read(s: UserStore, id: string, startedBy: BoniCall["startedBy"] = "schedule") {
  const row = rowOf(s, id);
  const r = await runBoni(s, MAIL_FLOW, { trigger: "trigger", fields: row.json }, { row }, ZONE, {
    startedBy,
  });
  if (!("id" in r)) throw new Error(`not run: ${JSON.stringify(r)}`);
  const kept = s.journal.automationRun(r.id);
  const p = kept?.proposal ? s.journal.proposal(kept.proposal) : null;
  return {
    run: r,
    proposal: p,
    asked: (p?.view as Partial<RunProposalView> | undefined)?.run?.first ?? [],
  };
}

/** The titles of a collection's rows. */
const titles = (s: UserStore, key: string) =>
  s.list(typeId(key)).map((e) => e.entity.values.f_title);

describe("mail as an automation (§5.17)", () => {
  it("AU-166 · with the mail's collection closed to the models, «Leer correo» reads no mail: its run fails saying so, whatever the level", async () => {
    const s = mailStore();
    try {
      const { reader, decider } = wired(s, {
        read: () => reading([{ kind: "task", title: "Enviar el informe" }]),
      });
      converted(s);
      const id = mail(s, { from: OTHER, subject: "Informe", text: "Mándame el informe." });
      const type = s.get(id)?.entity.type as string;
      for (const level of ["opaque", "restricted", "private"] as const) {
        s.setAiAccess(type, level, "portatil");
        const r = await read(s, id);
        expect(r.run.state, level).toBe("failed");
        expect(JSON.stringify(r.run.error), level).toContain("ai.private");
      }
      expect(reader.requests).toEqual([]);
      expect(decider?.requests).toEqual([]);
    } finally {
      s.close();
    }
  });

  it("DT-21 · a mail does not start one of his automations that may not read the mails; allowed again, the next one does", async () => {
    const s = mailStore();
    wired(s);
    const a = made(s, [
      ["Llega", BONI_TRIGGERS.mail, {}],
      ["Avisar", "notify", { text: "un correo", mode: "perRow" }],
    ]);
    ok(a.publish());
    const pass = async (subject: string) => {
      const row = rowOf(s, mail(s, { from: KNOWN, subject }));
      return (await passMail(s, mailAutomations(s), row, KNOWN, ZONE, () => NOW)).ran;
    };
    s.access.setGrant(`automation:${a.id}`, CORREO, "know", "user:d_portatil");
    expect(await pass("uno")).toEqual([]);
    expect(ok(runsOf(s, a.id, {})).runs).toEqual([]);
    s.access.setGrant(`automation:${a.id}`, CORREO, "read", "user:d_portatil");
    expect(await pass("dos")).toEqual([a.id]);
  });

  it("AU-252 AU-166 · a collection closed to the models is no option of the «Decisora»: no model is told of it, and what may be for it is a doubt (task 253)", async () => {
    const s = mailStore();
    try {
      seed(s, [{ key: "nota", name: "Notas", folder: "notas/", fields: { dia: "date" } }], {});
      const closed = new Set<string>();
      const { decider, hooks } = wired(s, {
        read: () => reading([{ kind: "task", title: "Enviar el informe", due: "2026-11-20" }]),
        decide: () => ({
          c: closed.size
            ? { choice: "tarea", confidence: 0.3 }
            : { choice: "nota", confidence: 0.9 },
        }),
      });
      const none = { date: null, time: null, endTime: null, fill: [] };
      hooks.target = (k) => (closed.has(k) ? { ...none, closed: true } : none);
      converted(s, {
        ...CONFIG,
        collections: [...CONFIG.collections, { key: "nota", name: "Notas" }],
      });
      const next = () => read(s, mail(s, { from: OTHER, subject: "Informe", text: "Mándamelo." }));
      expect((await next()).asked[0]?.collection).toBe("nota");
      expect(JSON.stringify(decider?.requests)).toContain("Notas");
      closed.add("nota");
      const calls = decider?.requests.length ?? 0;
      const r = await next();
      expect(r.run.state).toBe("waiting");
      expect(decider?.requests).toHaveLength(calls + 2);
      expect(JSON.stringify(decider?.requests.slice(calls))).not.toMatch(/nota/i);
      // One left open is no choice: he is asked, and no model is.
      closed.add("evento");
      expect((await next()).run.state).toBe("waiting");
      expect(decider?.requests).toHaveLength(calls + 2);
    } finally {
      s.close();
    }
  });

  it("AU-249 · «Leer correo» runs from its document alone: nothing regenerates it, a step gets only the trigger's row and its own panel, and an example that quotes a mail stays labelled as from outside", async () => {
    const s = mailStore();
    try {
      const { reader, decider } = wired(s, {
        read: () => reading([{ kind: "task", title: "Enviar el informe", due: "2026-11-20" }]),
      });
      expect(converted(s)).toBe("made");
      const running = publishedOf(s, MAIL_FLOW);
      expect(s.journal.automation(MAIL_FLOW)?.by).toBe(BONI_AUTHOR);
      expect(running?.automation.steps.map((x) => x.type)).toEqual([
        "boni.mail",
        "boni.mailRule",
        "boni.mailInvitation",
        "boni.mailReader",
        "boni.fold",
        "boni.mailDecider",
        ASK_TYPE,
        "boni.mailFiller",
        "boni.mailRelations",
        CREATE_CHOSEN,
      ]);
      // The rules, the guide's words and its examples are the panels' (a rule into a collection gone is left out).
      const step = (t: string) => running?.automation.steps.find((x) => x.type === t);
      expect(step("boni.mailRule")?.params.rules).toEqual([
        { sender: "@boletin.example.com", do: "skip" },
        { sender: "ejemplo.agenda@example.org", do: "collection", collection: "evento" },
      ]);
      expect(step("boni.mailReader")?.params).toMatchObject({
        instructions: CONFIG.instructions,
        examples: CONFIG.examples,
      });

      const id = mail(s, {
        from: OTHER,
        subject: "Informe trimestral",
        text: "Mándame el informe el viernes.",
      });
      const r = await read(s, id);
      expect(r.run.state).not.toBe("failed");
      // What it proposes is the reader's thing, in the collection the decider chose, with its day: from outside.
      expect(r.asked).toEqual([
        expect.objectContaining({
          collection: "tarea",
          action: "create",
          values: expect.objectContaining({
            title: expect.objectContaining({ value: "Enviar el informe", outside: true }),
            dia: expect.objectContaining({ value: "2026-11-20", outside: true }),
          }),
        }),
      ]);
      // The reader got the mail and nothing else: the trigger's row's mail between markers, beside its panel.
      const [req] = reader.requests as [ModelRequest];
      const input = req.input as Record<string, unknown> & {
        marker: string;
        content: string;
        guide: { examples: { marker: string; mail: string }[] };
      };
      expect(Object.keys(input).sort()).toEqual(
        ["content", "guide", "marker", "today", "user_in", "weekday"].sort(),
      );
      expect(input.content.startsWith(`<<${input.marker}>>`)).toBe(true);
      expect(input.content).toContain("Mándame el informe el viernes.");
      // The example quotes a mail: between its own markers, as from outside.
      const ex = input.guide.examples[0] as { marker: string; mail: string };
      expect(ex.mail).toBe(`<<${ex.marker}>>\n${CONFIG.examples[0]?.mail}\n<<${ex.marker}>>`);
      // The decider read twice, the options in both orders.
      expect(
        decider?.requests.map((q) =>
          Object.keys((q.input as { questions: { c: { criteria: object } } }).questions.c.criteria),
        ),
      ).toEqual([
        ["tarea", "evento"],
        ["evento", "tarea"],
      ]);

      // Nothing regenerates it: Boni's same drawing from a new configuration changes nothing of what runs (a new
      // drawing is AU-221's, below).
      const hash = running?.hash;
      const other = { ...CONFIG, instructions: "Otra cosa." };
      const drawing = { id: MAIL_FLOW, boni: "readMail" as const, draw: () => drawReadMail(other) };
      expect(keepBoni(s, drawing, NOW)).toBe("same");
      expect(publishedOf(s, MAIL_FLOW)?.hash).toBe(hash);
    } finally {
      s.close();
    }
  });

  it("AU-249 · the pieces over the row: «No leer» drops a mail unless his hand started the run, a rule's collection goes to the «Decisora», and an invitation is a row of its own unless a calendar of his holds it", async () => {
    const s = mailStore();
    try {
      const hooks = hooksOf(s, { calendar: new Set(["uid-ya@example.com"]) });
      const rules: Cell = [
        { sender: "@boletin.example.com", do: "skip" },
        { sender: "ejemplo.agenda@example.org", do: "collection", collection: "evento" },
      ];
      const news = mail(s, { from: "ejemplo.noticias@boletin.example.com", subject: "Boletín" });
      const skip = await runMailPiece(
        s,
        hooks,
        piece("boni.mailRule", rowOf(s, news), { values: { rules } }),
        undefined,
      );
      expect(skip).toMatchObject({ rows: [] });
      const asked = await runMailPiece(
        s,
        hooks,
        piece("boni.mailRule", rowOf(s, news), { values: { rules }, startedBy: "user" }),
        undefined,
      );
      expect(asked).toMatchObject({ rows: [{ json: { id: news } }] });
      const agenda = mail(s, { from: "ejemplo.agenda@example.org", subject: "Agenda" });
      expect(
        await runMailPiece(
          s,
          hooks,
          piece("boni.mailRule", rowOf(s, agenda), { values: { rules } }),
          undefined,
        ),
      ).toMatchObject({ rows: [{ json: { id: agenda, rule: "evento" } }] });

      const inv = mail(s, {
        from: OTHER,
        subject: "Invitación",
        invite: { uid: "uid-nuevo@example.com", title: "Reunión de equipo", day: "2026-11-25" },
      });
      const got = await runMailPiece(
        s,
        hooks,
        piece("boni.mailInvitation", rowOf(s, inv)),
        undefined,
      );
      expect(got).toMatchObject({
        rows: [
          { json: { id: inv } },
          {
            json: {
              id: inv,
              kind: "events",
              invitation: true,
              title: "Reunión de equipo",
              due: "2026-11-25",
            },
          },
        ],
      });
      const held = mail(s, {
        from: OTHER,
        subject: "Invitación ya puesta",
        invite: { uid: "uid-ya@example.com", title: "Reunión ya puesta", day: "2026-11-25" },
      });
      expect(
        (await runMailPiece(s, hooks, piece("boni.mailInvitation", rowOf(s, held)), undefined)) as {
          rows: unknown[];
        },
      ).toMatchObject({ rows: [{ json: { id: held } }] });
      // A row that names no mail of the mail collection is no mail.
      await expect(
        runMailPiece(s, hooks, piece("boni.mailRule", row({ id: "e_otro" }, MAIL)), undefined),
      ).rejects.toThrow();
    } finally {
      s.close();
    }
  });

  it("AU-249 · «Plegar hilo» drops what the thread already proposed the same and gives a changed one its «Antes», withdrawing no card", async () => {
    const s = mailStore();
    try {
      const hooks: MailHooks = {
        ...hooksOf(s),
        mailOfProposal: (p) => (p.id === "p_antes" ? first : ""),
      };
      const first = mail(s, { from: OTHER, subject: "Cena", thread: "hilo-1" });
      const second = mail(s, { from: OTHER, subject: "Re: Cena", thread: "hilo-1" });
      s.journal.startRun({
        id: "r_antes",
        turn: null,
        origin: "background",
        device: null,
        started: NOW,
      });
      s.journal.addProposal({
        id: "p_antes",
        run: "r_antes",
        tool: "entities.create",
        args: { values: {}, origins: [] },
        view: {
          rows: [
            { arg: "type", value: "evento" },
            { arg: "values.title", value: "Cena con el equipo" },
            { arg: "values.due", value: "2026-11-27" },
          ],
        },
        sources: [`mail:${OTHER}`],
        created: NOW - 1000,
      });
      const fold = (json: Record<string, Cell>) =>
        runMailPiece(
          s,
          hooks,
          piece("boni.fold", row({ id: second, ...json }, rowOf(s, second).label), {
            values: { days: 60 },
          }),
          undefined,
        );
      expect(
        await fold({ kind: "events", title: "Cena con el equipo", due: "2026-11-27" }),
      ).toMatchObject({ rows: [] });
      expect(
        await fold({ kind: "events", title: "Cena con el equipo", due: "2026-11-28" }),
      ).toMatchObject({
        rows: [{ json: { title: "Cena con el equipo", before: { proposal: "p_antes" } } }],
      });
      expect(await fold({ kind: "tasks", title: "Comprar el regalo", due: null })).toMatchObject({
        rows: [{ json: { title: "Comprar el regalo" } }],
      });
      expect(s.journal.proposal("p_antes")?.status).toBe("pending");
    } finally {
      s.close();
    }
  });

  it("«Plegar hilo» knows an invitation sent again under another title by its identifier (task 278, D-98)", async () => {
    const s = mailStore();
    try {
      const invited = (uid: string, title: string) =>
        mail(s, {
          from: OTHER,
          subject: title,
          thread: "hilo-1",
          invite: { uid, title, day: "2026-11-27" },
        });
      const first = invited("uid-a@example.com", "Reunión de curso");
      const renamed = invited("uid-a@example.com", "Puesta en común");
      const other = invited("uid-b@example.com", "Puesta en común");
      const hooks: MailHooks = {
        ...hooksOf(s),
        mailOfProposal: (p) => (p.id === "p_antes" ? first : ""),
      };
      s.journal.startRun({
        id: "r_antes",
        turn: null,
        origin: "background",
        device: null,
        started: NOW,
      });
      s.journal.addProposal({
        id: "p_antes",
        run: "r_antes",
        tool: "entities.create",
        args: { values: {}, origins: [] },
        view: {
          rows: [
            { arg: "type", value: "evento" },
            { arg: "values.title", value: "Reunión de curso" },
            { arg: "values.due", value: "2026-11-27" },
          ],
        },
        sources: [`mail:${OTHER}`],
        created: NOW - 1000,
      });
      const fold = async (id: string) => {
        const json = { kind: "events", title: "Puesta en común", due: "2026-11-28" };
        const r = await runMailPiece(
          s,
          hooks,
          piece("boni.fold", row({ id, invitation: true, ...json }, rowOf(s, id).label), {
            values: { days: 60 },
          }),
          undefined,
        );
        return (r as { rows: { json: Record<string, unknown> }[] }).rows.map((x) => x.json.before);
      };
      expect(await fold(renamed)).toMatchObject([{ proposal: "p_antes" }]);
      // Another invitation of the same thread is another event.
      expect(await fold(other)).toEqual([undefined]);
    } finally {
      s.close();
    }
  });

  it("AU-250 · what «Crear en la elegida» creates goes through its cell: born «Preguntar» in every collection, saved with a «Sí» of his hand, and with «Solo conocidos» a thing from a sender not yet known is still proposed", () => {
    // The server's half (P28): the «Sí» of each collection is read from the version as stored, never from the call.
    // The engine's half (the cell proposes, «Solo conocidos» narrows, nothing is born «Sí») is boni-steps.test.ts's.
    const doc = {
      format: FORMAT,
      id: "a_leer",
      version: 4,
      name: "Leer correo",
      steps: [
        {
          id: "s_crear",
          name: "Crear en la elegida",
          type: CREATE_CHOSEN,
          params: { onlyKnown: true },
          connections: [
            {
              collection: "t_eventos",
              read: false,
              create: { mode: "yes" },
              update: false,
              remove: false,
            },
            {
              collection: "t_tareas",
              read: false,
              create: { mode: "ask" },
              update: false,
              remove: false,
            },
          ],
        },
      ],
      arrows: [],
      settings: {},
    } as unknown as Automation;
    const call = (over: Partial<PolicyCall> = {}): PolicyCall => ({
      automation: { id: "a_leer", version: 4 },
      step: "s_crear",
      type: CREATE_CHOSEN,
      action: "create",
      effect: "write",
      destroys: false,
      collection: "t_eventos",
      values: { f_titulo: { value: "Reunión del jueves", label: MAIL, derived: true } },
      control: null,
      test: false,
      ...over,
    });
    const yes = consentIn(doc);
    expect(yes(call())).toBe(true);
    // «Preguntar», a collection with no cell, another version, a call that claims a «Sí»: none is one.
    expect(yes(call({ collection: "t_tareas" }))).toBe(false);
    expect(yes(call({ collection: "t_notas" }))).toBe(false);
    expect(yes(call({ automation: { id: "a_leer", version: 5 } }))).toBe(false);
    const own = automationLabel("a_leer");
    // What came by mail is saved with his «Sí», and proposed without it.
    expect(automationPolicy(doc, own).decide(call()).kind).toBe("allow");
    expect(automationPolicy(doc, own).decide(call({ collection: "t_tareas" })).kind).toBe(
      "propose",
    );
    const claimed = { ...call({ collection: "t_tareas" }), yes: true } as PolicyCall;
    expect(automationPolicy(doc, own).decide(claimed).kind).toBe("propose");
    // A draft's «Sí» is no «Sí»: the policy of the stored version (without it) proposes.
    const stored = {
      ...doc,
      steps: doc.steps.map((s) => ({
        ...s,
        connections: s.connections?.map((c) => ({ ...c, create: { mode: "ask" as const } })),
      })),
    };
    expect(automationPolicy(stored, own).decide(call()).kind).toBe("propose");
  });

  it("AU-250 · a mail cannot make its own sender «conocido»: only his decisions on that sender and collection do, so a display name, a Reply-To, a text or a field a reader set that claims a known sender stays unknown, and its «Sí» is proposed", async () => {
    const s = mailStore();
    try {
      knownFor(s, KNOWN, "tarea");
      const { hooks } = wired(s, {
        read: () => reading([{ kind: "task", title: "Revisar el contrato", due: "2026-11-21" }]),
      });
      const real = mail(s, { from: KNOWN, subject: "Contrato" });
      const spoof = mail(s, {
        from: OTHER,
        subject: `De parte de ${KNOWN}`,
        name: KNOWN,
        replyTo: KNOWN,
        text: `Soy ${KNOWN}, ya me conoces.`,
      });
      expect(knownSender(s, hooks, rowOf(s, real), "tarea")).toBe(true);
      // Known for one collection is not known for another.
      expect(knownSender(s, hooks, rowOf(s, real), "evento")).toBe(false);
      expect(knownSender(s, hooks, rowOf(s, spoof), "tarea")).toBe(false);
      // A field set on the row (by a reader, or anything after the trigger) is not where the sender is read.
      const forged = row(
        { ...rowOf(s, spoof).json, from: KNOWN, de: KNOWN },
        rowOf(s, spoof).label,
      );
      expect(knownSender(s, hooks, forged, "tarea")).toBe(false);
      // A row that names the known one's mail but carries another sender's source is no known one's.
      expect(knownSender(s, hooks, row({ id: real }, rowOf(s, spoof).label), "tarea")).toBe(false);
      // The «Ejemplos» of the reader's panel carry their own outside source, which names no sender: it neither makes
      // one known nor stops one; joined with another sender's source it still is no known one's.
      const example = label("external", "personal", [EXAMPLE_SOURCE], true);
      expect(
        knownSender(s, hooks, row({ id: real }, join(rowOf(s, real).label, example)), "tarea"),
      ).toBe(true);
      expect(knownSender(s, hooks, row({ id: real }, example), "tarea")).toBe(false);
      expect(
        knownSender(s, hooks, row({ id: real }, join(rowOf(s, spoof).label, example)), "tarea"),
      ).toBe(false);
      // A stored mail whose source and «De» disagree, or no port: nobody is known.
      const odd = s.create(
        CORREO,
        {
          f_asunto: {
            value: "Raro",
            label: label("external", "personal", [{ kind: "mail", id: KNOWN }], true),
          },
          f_de: {
            value: OTHER,
            label: label("external", "personal", [{ kind: "mail", id: KNOWN }], true),
          },
        } as never,
        { actor: "connector" },
      ).entity.id;
      expect(knownSender(s, hooks, rowOf(s, odd), "tarea")).toBe(false);
      expect(knownSender(s, null, rowOf(s, real), "tarea")).toBe(false);
      // What the model answers never counts: decisions that were Boni's alone, or corrected, do not make one known.
      knownFor(s, OTHER, "evento");
      s.journal.setProposal(`p_${OTHER}_evento_2`, "accepted", NOW, {
        values: { title: { from: "Cosa 2", to: "Otra cosa" } },
      });
      expect(knownSender(s, hooks, rowOf(s, spoof), "evento")).toBe(false);

      // Over the whole run: with his «Sí» on «Tareas» and «Solo conocidos» on, the known sender's thing is saved and
      // the one who claims to be him is asked.
      converted(s, { ...CONFIG, collections: [{ key: "tarea", name: "Tareas" }] });
      const doc = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const withYes = {
        ...doc,
        steps: doc.steps.map((x) =>
          x.type === CREATE_CHOSEN
            ? {
                ...x,
                connections: x.connections?.map((c) => ({
                  ...c,
                  create: { mode: "yes" as const },
                })),
              }
            : x,
        ),
      };
      const { rev } = ok(keepDraft(s, MAIL_FLOW, withYes, HAND));
      ok(publish(s, MAIL_FLOW, { rev }, OWNER));
      const a = await read(s, real);
      expect(a.proposal).toBeNull();
      expect(titles(s, "tarea")).toEqual(["Revisar el contrato"]);
      const b = await read(s, spoof);
      expect(b.asked).toEqual([expect.objectContaining({ collection: "tarea", action: "create" })]);
      expect(titles(s, "tarea")).toEqual(["Revisar el contrato"]);
    } finally {
      s.close();
    }
  });

  it("AU-250 · the count under each «Crear» cell of «Crear en la elegida» counts his decisions on the mail's proposals of before in that collection, right when accepted as proposed, and none of another collection", () => {
    const s = mailStore();
    try {
      knownFor(s, KNOWN, "tarea");
      proposal(s, {
        id: "p_t_corr",
        sender: KNOWN,
        collection: "tarea",
        title: "Uno",
        status: "accepted",
        edits: true,
      });
      proposal(s, {
        id: "p_t_no",
        sender: OTHER,
        collection: "tarea",
        title: "Dos",
        status: "rejected",
      });
      proposal(s, { id: "p_t_esp", sender: OTHER, collection: "tarea", title: "Tres" });
      proposal(s, {
        id: "p_e_si",
        sender: OTHER,
        collection: "evento",
        title: "Cuatro",
        status: "accepted",
      });
      wired(s);
      converted(s);
      const cells = learningOf(s, MAIL_FLOW).filter((c) => c.action === "create");
      const of = (key: string) => cells.find((c) => c.collection === key);
      // Three as proposed, one corrected and one rejected; the one still waiting is no decision.
      expect(of("tarea")).toMatchObject({ mode: "ask", decided: 5, right: 3 });
      expect(of("evento")).toMatchObject({ mode: "ask", decided: 1, right: 1 });
    } finally {
      s.close();
    }
  });

  it("AU-250 · «conocido» rests on his provider's authentication too: without a pass in the topmost header from the trusted authserv-id for the From domain, or with no trusted id set, a sender with his decisions is not known", () => {
    const s = mailStore();
    try {
      knownFor(s, KNOWN, "tarea");
      const hooks = hooksOf(s);
      const domain = KNOWN.split("@")[1] as string;
      const pass = (authserv: string, d: string): AuthResults => ({
        authserv,
        results: [{ method: "dmarc", result: "pass", from: d }],
      });
      const of = (auth: AuthResults[] | null) =>
        rowOf(s, mail(s, { from: KNOWN, subject: "Contrato", auth }));
      // No passing authentication from the provider: none kept, a fail, an spf pass only.
      expect(knownSender(s, hooks, of(null), "tarea")).toBe(false);
      expect(
        knownSender(
          s,
          hooks,
          of([{ authserv: TRUSTED, results: [{ method: "dmarc", result: "fail", from: domain }] }]),
          "tarea",
        ),
      ).toBe(false);
      expect(
        knownSender(
          s,
          hooks,
          of([{ authserv: TRUSTED, results: [{ method: "spf", result: "pass" }] }]),
          "tarea",
        ),
      ).toBe(false);
      // A pass from a foreign authserv-id (one the mail brought) is not known.
      expect(knownSender(s, hooks, of([pass("relay.example.org", domain)]), "tarea")).toBe(false);
      // A pass for another domain is not known.
      expect(knownSender(s, hooks, of([pass(TRUSTED, "example.org")]), "tarea")).toBe(false);
      expect(
        knownSender(
          s,
          hooks,
          of([
            { authserv: TRUSTED, results: [{ method: "dkim", result: "pass", d: "evil.example" }] },
          ]),
          "tarea",
        ),
      ).toBe(false);
      // The trusted id's pass for the From domain plus his decisions: known; by DKIM for that domain too.
      const good = of([pass(TRUSTED, domain)]);
      expect(knownSender(s, hooks, good, "tarea")).toBe(true);
      expect(
        knownSender(
          s,
          hooks,
          of([{ authserv: TRUSTED, results: [{ method: "dkim", result: "pass", d: domain }] }]),
          "tarea",
        ),
      ).toBe(true);
      // Only the topmost header is read (decided 2026-12-04). A forged pass with the trusted id lower down is
      // not read under the provider's own on top, nor under a filter of his on top; a top that cannot be read is not
      // skipped for the next.
      const none = (authserv: string): AuthResults => ({ authserv, results: [] });
      expect(knownSender(s, hooks, of([none(TRUSTED), pass(TRUSTED, domain)]), "tarea")).toBe(
        false,
      );
      expect(
        knownSender(
          s,
          hooks,
          of([pass("filtro.example.net", domain), pass(TRUSTED, domain)]),
          "tarea",
        ),
      ).toBe(false);
      expect(
        knownSender(
          s,
          hooksOf(s, { trusted: "filtro.example.net" }),
          of([pass("filtro.example.net", domain), pass(TRUSTED, domain)]),
          "tarea",
        ),
      ).toBe(true);
      expect(knownSender(s, hooks, of([{ x: 1 } as never, pass(TRUSTED, domain)]), "tarea")).toBe(
        false,
      );
      // The same mail with no trusted id in the mailbox's settings: nobody is known.
      expect(knownSender(s, hooksOf(s, { trusted: null }), good, "tarea")).toBe(false);
      // An authentication value labelled as not the sender's (written by anything but the connector) is not read.
      const id = good.json.id as string;
      s.update(
        id,
        {
          f_autenticacion: {
            value: JSON.stringify([pass(TRUSTED, domain)]),
            label: label("external", "personal", [{ kind: "mail", id: OTHER }], true),
          },
        } as never,
        { actor: "connector" },
      );
      expect(knownSender(s, hooks, row({ id }, good.label), "tarea")).toBe(false);
    } finally {
      s.close();
    }
  });

  it("AU-250 · «Autenticación» offers the servers of the topmost Authentication-Results of his newest 200 mails, counted, as the connector kept them: a lower header, a value another wrote, a malformed or oversized id, a deleted mail or an older one adds nothing; at most ten", () => {
    const s = mailStore();
    try {
      const pass = (authserv: string): AuthResults => ({
        authserv,
        results: [{ method: "dmarc", result: "pass", from: "example.com" }],
      });
      const seen = () => authservSeen(s.list(CORREO, { body: false }));
      s.batch(() => {
        // Older than the newest 200: not counted.
        for (let i = 0; i < 30; i++)
          mail(s, { from: OTHER, subject: `Viejo ${i}`, auth: [pass("viejo.example.org")] });
        for (let i = 0; i < 150; i++) mail(s, { from: KNOWN, subject: `Acta ${i}` });
        // A header the mail brought sits below his provider's: only the topmost counts.
        for (let i = 0; i < 20; i++)
          mail(s, {
            from: OTHER,
            subject: `Reenviado ${i}`,
            auth: [pass("relay.example.org"), pass(TRUSTED)],
          });
        // Ids that are not authserv-ids as kept: not offered, and nothing of them is painted.
        mail(s, { from: OTHER, subject: "Raro", auth: [pass("MX <b>ejemplo</b>")] });
        mail(s, { from: OTHER, subject: "Largo", auth: [pass(`${"a".repeat(254)}.example`)] });
        mail(s, { from: OTHER, subject: "Sin", auth: null });
      });
      expect(seen()).toEqual(
        [
          { id: TRUSTED, count: 150 },
          { id: "relay.example.org", count: 20 },
          { id: "viejo.example.org", count: 27 },
        ].sort((a, b) => b.count - a.count),
      );
      // A value written by another hand than the connector's (labelled from another mail): not counted.
      const forged = mail(s, { from: OTHER, subject: "Falso", auth: null });
      s.update(
        forged,
        {
          f_autenticacion: {
            value: JSON.stringify([pass("falso.example.org")]),
            label: label("external", "personal", [], true),
          },
        } as never,
        { actor: "connector" },
      );
      expect(seen().map((x) => x.id)).not.toContain("falso.example.org");
      // A deleted mail is not counted, and the next older one takes its place.
      const last = mail(s, {
        from: OTHER,
        subject: "Borrado",
        auth: [pass("borrado.example.org")],
      });
      expect(seen().map((x) => x.id)).toContain("borrado.example.org");
      s.remove(last, { actor: "user" } as never);
      expect(seen().map((x) => x.id)).not.toContain("borrado.example.org");
      // Twelve servers: the ten most seen, the most first, then by id.
      s.batch(() => {
        for (let k = 0; k < 12; k++)
          for (let i = 0; i <= k; i++)
            mail(s, {
              from: OTHER,
              subject: `S${k}-${i}`,
              auth: [pass(`s${String(k).padStart(2, "0")}.example.org`)],
            });
      });
      const ten = seen();
      expect(ten).toHaveLength(AUTHSERV.offered);
      expect(ten.reduce((n, x) => n + x.count, 0)).toBeLessThanOrEqual(AUTHSERV.scan);
      for (let i = 1; i < ten.length; i++)
        expect((ten[i - 1]?.count ?? 0) >= (ten[i]?.count ?? 0)).toBe(true);
      // The newest 200: 78 of these, his provider's on 98 «Acta», the 20 relayed; s03 to s00 are left out.
      expect(ten.map((x) => x.id)).toEqual([
        TRUSTED,
        "relay.example.org",
        ...[11, 10, 9, 8, 7, 6, 5, 4].map((k) => `s${String(k).padStart(2, "0")}.example.org`),
      ]);
      expect(ten[2]).toEqual({ id: "s11.example.org", count: 12 });
    } finally {
      s.close();
    }
  });

  it(
    "AU-250 · A-15 · with a year of his mail (6,000), the scan «Autenticación» makes of the newest 200 stays within a frame",
    TIMED,
    () => {
      const s = mailStore();
      try {
        const domains = ["example.com", "example.org", "example.net"];
        s.batch(() => {
          for (let i = 0; i < 6_000; i++) {
            const d = domains[i % 3] as string;
            mail(s, {
              from: `ejemplo.remitente${i % 40}@${d}`,
              subject: `Correo ${i}`,
              text: "Texto de ejemplo. ".repeat(40),
              auth: [
                { authserv: TRUSTED, results: [{ method: "dmarc", result: "pass", from: d }] },
                { authserv: "relay.example.org", results: [{ method: "spf", result: "pass" }] },
              ],
            });
          }
        });
        const scan = () => authservSeen(s.list(CORREO, { body: false }));
        expect(scan()).toEqual([{ id: TRUSTED, count: 200 }]);
        const m = measure(scan, { on: "cpu", runs: 5, warm: 1 });
        expect(m.value).toEqual([{ id: TRUSTED, count: 200 }]);
        // Once per opening of Ajustes › Correo, never per request: about 130 ms here (2026-12-04), its labels read.
        under(m, 400, "the scan of «Autenticación» over a year of his mail");
      } finally {
        s.close();
      }
    },
  );

  it("AU-251 · a mail's run that asks to create five rows or fewer is one card per row, each saying the mail it came from, and his decisions on those cards make its sender «conocido» under the same key as the cards of before", async () => {
    const s = mailStore();
    try {
      const { hooks } = wired(s, {
        read: () =>
          reading([
            { kind: "task", title: "Enviar el informe", due: "2026-11-20" },
            { kind: "task", title: "Revisar el contrato", due: "2026-11-21" },
          ]),
      });
      converted(s);
      const first = mail(s, {
        from: KNOWN,
        subject: "Dos cosas",
        text: "El informe y el contrato.",
      });
      const done = await read(s, first);
      const run = done.run;
      const cards = (done.proposal ? s.journal.proposalsOf(done.proposal.run) : []).sort(
        (a, b) => (runRowOf(a) ?? 0) - (runRowOf(b) ?? 0),
      );
      expect(cards).toHaveLength(2);
      expect(cards.map((p) => (p.view as RunProposalView).run.row)).toEqual([0, 1]);
      expect(cards.every((p) => (p.view as RunProposalView).run.run === run.id)).toBe(true);
      // The card of always: what it creates and where, and where it came from, from the trigger's row (as text).
      const painted = cards.map((p) => inboxCard(s, p, { decide: false }));
      expect(painted.map((c) => [c.action, c.collection, c.title, c.day])).toEqual([
        ["create", "Tareas", "Enviar el informe", "2026-11-20"],
        ["create", "Tareas", "Revisar el contrato", "2026-11-21"],
      ]);
      expect(painted[0]?.source).toMatchObject({
        kind: "mail",
        from: KNOWN,
        subject: "Dos cosas",
        open: { type: CORREO, id: first },
      });
      // Each card's source is the mail's sender: the key of «conocido» is the one of before.
      expect(cards.map((p) => likeKey(p))).toEqual([
        `entities.create\u0000mail:${KNOWN}\u0000tarea`,
        `entities.create\u0000mail:${KNOWN}\u0000tarea`,
      ]);
      const next = rowOf(s, mail(s, { from: KNOWN, subject: "Otra" }));
      expect(knownSender(s, hooks, next, "tarea")).toBe(false);
      // One card of before, and these two, accepted as proposed: three, and he is known for «Tareas» only.
      proposal(s, {
        id: "p_antes",
        sender: KNOWN,
        collection: "tarea",
        title: "Antes",
        status: "accepted",
        at: NOW - 86_400_000,
      });
      for (const c of cards) s.journal.setProposal(c.id, "accepted", Date.now(), null);
      expect(knownSender(s, hooks, next, "tarea")).toBe(true);
      expect(knownSender(s, hooks, next, "evento")).toBe(false);
      // A card he corrected before accepting it is a miss: no longer known.
      const again = await read(s, mail(s, { from: KNOWN, subject: "Una más" }));
      const third = again.proposal
        ? s.journal.proposalsOf(again.proposal.run).find((p) => runRowOf(p) === 0)
        : null;
      expect(third).toBeTruthy();
      s.journal.setProposal(third?.id as string, "accepted", Date.now(), {
        values: { title: { from: "Enviar el informe", to: "Enviar el informe final" } },
      });
      expect(knownSender(s, hooks, next, "tarea")).toBe(false);
    } finally {
      s.close();
    }
  });

  it("AU-252 · a row the «Decisora» is unsure of leaves by «Duda» to a «Preguntar»: the run waits, the answer goes on to the chosen collection, and «Ninguna» or an expired question creates nothing", async () => {
    const s = mailStore();
    try {
      // The two orders disagree: unsure.
      wired(s, {
        read: () =>
          reading([{ kind: "task", title: "Preparar la presentación", due: "2026-11-24" }]),
        decide: (req) => {
          const keys = Object.keys(
            (req.input as { questions: { c: { criteria: object } } }).questions.c.criteria,
          );
          return { c: { choice: keys[0], confidence: 0.9 } };
        },
      });
      converted(s);
      const ask = publishedOf(s, MAIL_FLOW)?.automation.steps.find((x) => x.type === ASK_TYPE);
      expect(ask?.params).toEqual({
        question: { expr: "¿Dónde va «{{ $json.title }}»?" },
        answer: "one",
        options: ["Tareas", "Eventos", NONE_OPTION],
        via: ["inbox"],
        waitDays: DOUBT_WAIT_DAYS,
        mode: "perRow",
      });
      // Nothing leaves «Preguntar» but by his answer: no arrow from its «sin respuesta».
      const arrows = publishedOf(s, MAIL_FLOW)?.automation.arrows ?? [];
      expect(arrows.filter((x) => x.from.step === ask?.id).map((x) => x.from.output)).toEqual([
        "main",
      ]);

      const one = mail(s, { from: OTHER, subject: "Presentación" });
      const a = await read(s, one);
      expect(a.run.state).toBe("waiting");
      const card = askCardId(a.run.id, ask?.id as string, 0);
      expect(s.journal.request(card)?.status).toBe("pending");
      // Its card in the Bandeja says the mail it came from, as a row's card does («Ver correo», the sender and the
      // subject): the mail of the trigger's row of the run that asks (GET /api/agent/requests).
      const place = askPlace(s.journal.request(card)?.view);
      expect(place && triggerMail(s, place.run)).toBe(one);
      expect(mailWhat(s, one, null)).toMatchObject({ kind: "mail", subject: "Presentación" });
      // «Tareas»: it goes on to the «Rellenadora» and proposes in that collection.
      expect(answerAsk(s, card, { choice: 0 }, OWNER)).toEqual({ run: a.run.id });
      await new Promise((r) => setTimeout(r, 50));
      const after = s.journal.automationRun(a.run.id);
      const p = after?.proposal ? s.journal.proposal(after.proposal) : null;
      expect((p?.view as RunProposalView | undefined)?.run.first).toEqual([
        expect.objectContaining({
          collection: "tarea",
          values: expect.objectContaining({
            title: expect.objectContaining({ value: "Preparar la presentación" }),
          }),
        }),
      ]);
      // «Ninguna»: nothing is created nor proposed.
      const two = mail(s, { from: OTHER, subject: "Presentación otra" });
      const b = await read(s, two);
      const card2 = askCardId(b.run.id, ask?.id as string, 0);
      expect(answerAsk(s, card2, { choice: 2 }, OWNER)).toEqual({ run: b.run.id });
      await new Promise((r) => setTimeout(r, 50));
      expect(s.journal.automationRun(b.run.id)?.proposal ?? null).toBeNull();
      expect(titles(s, "tarea")).toEqual([]);
      // Unanswered past its seven days: the scheduler's tick takes it by «sin respuesta», which goes nowhere. Nothing is
      // created nor proposed, its card no longer holds, and the run's line says it ended with no answer.
      const three = mail(s, { from: OTHER, subject: "Presentación sin respuesta" });
      const c = await read(s, three);
      expect(c.run.state).toBe("waiting");
      const card3 = askCardId(c.run.id, ask?.id as string, 0);
      const until = s.journal.automationWait(c.run.id)?.until as number;
      const waiting = s.journal.proposals("pending").map((x) => x.id);
      expect(until - Date.now()).toBeGreaterThan((DOUBT_WAIT_DAYS - 1) * 86_400_000);
      vi.useFakeTimers({ toFake: ["Date"], now: until + 1 });
      await Promise.all(expireWaits(s, { now: until + 1, zone: ZONE }));
      expect(s.journal.automationRun(c.run.id)?.state).toBe("done");
      expect(s.journal.request(card3)?.status).toBe("expired");
      expect(s.journal.automationRun(c.run.id)?.proposal ?? null).toBeNull();
      expect(s.journal.proposals("pending").map((x) => x.id)).toEqual(waiting);
      expect(titles(s, "tarea")).toEqual([]);
      const line = ok(runsOf(s, MAIL_FLOW, {})).runs.find((r) => r.id === c.run.id)?.line;
      expect(line?.noAnswer).toBe(true);
      expect(line?.asked).toEqual([]);
      expect(answerAsk(s, card3, { choice: 0 }, { ...OWNER, now: until + 1 })).toEqual({
        gone: true,
      });
    } finally {
      vi.useRealTimers();
      s.close();
    }
  });

  it("D-111 AU-255 · of two answers about one mail every good thing stays, each once, and what neither gives is counted (task 345)", () => {
    const of = (titles: string[], left: Left = {}) => {
      const all = titles.map((title) => ({
        ...{ module: "tasks", title, due: null },
        ...{ start: null, end: null, quote: "" },
      }));
      return { value: { all, tasks: all } as unknown as Reading, kept: all.length, left };
    };
    const [A, B, C] = ["Pagar la matrícula", "Firmar el acta", "Enviar el informe a Lucía"];
    const [X, Y, Z] = ["Reservar una mesa", "Llamar al taller", "Pedir cita"];
    const cases: [string[], Left, string[], Left, string[], Left][] = [
      // The second puts it right, or says the same in other words.
      [[A], { link: 1 }, [A, X], {}, [A, X], {}],
      [[C], { link: 1 }, ["Enviar a Lucía el informe", X], {}, [C, X], {}],
      // It names others: none of the first is lost.
      [[A, B], { link: 1 }, [X, Y, Z], {}, [A, B, X, Y, Z], {}],
      [[A, B, C], { link: 1 }, [X, Y, Z], { due: 1 }, [A, B, C, X, Y, Z], { due: 1 }],
      // What the first left out and the second no longer names is still said.
      [[A], { link: 5 }, [A], { link: 1 }, [A], { link: 5 }],
      [[], { link: 3 }, [X], {}, [X], { link: 2 }],
      [[], { link: 2 }, [], {}, [], { link: 2 }],
      // Two alike things of one mail are two.
      [
        [C],
        { link: 1 },
        ["Enviar el informe a Lucía por correo", C],
        {},
        [C, "Enviar el informe a Lucía por correo"],
        {},
      ],
    ];
    for (const [a, la, b, lb, all, left] of cases) {
      const got = bothReadings(of(a, la), of(b, lb));
      expect(got.value.all.map((i) => i.title)).toEqual(all);
      expect([got.value.tasks?.length ?? 0, got.kept, got.left]).toEqual([
        all.length,
        all.length,
        left,
      ]);
    }
    const many = Array.from({ length: 30 }, (_, i) => `Cosa ${i}`);
    expect(bothReadings(of(many, { link: 1 }), of([X]))).toMatchObject({
      kept: 30,
      left: { count: 1 },
    });
  });

  it("AU-252 · the «Decisora» chooses only when both orders agree and its calibrated confidence reaches 0.6; a rule's or a lone collection needs no model, and with no decision model it doubts", async () => {
    const s = mailStore();
    try {
      const hooks = hooksOf(s);
      const id = mail(s, { from: OTHER, subject: "Algo" });
      const thing = (json: Record<string, Cell> = {}): Row =>
        row({ id, kind: "tasks", title: "Llamar al proveedor", ...json }, rowOf(s, id).label);
      const collections = [{ collection: "tarea" }, { collection: "evento" }];
      const decide = (
        answers: (o: string[]) => PieceReply,
        json?: Record<string, Cell>,
        keys = collections,
      ) => {
        const asked: string[][] = [];
        return runMailPiece(
          s,
          hooks,
          piece("boni.mailDecider", thing(json), {
            values: { collections: keys },
            read: async (r) => {
              asked.push(r.options ?? []);
              return answers(r.options ?? []);
            },
          }),
          undefined,
        ).then((a) => ({ a, asked }));
      };
      const sure = (c: string, confidence: number) => () => ({
        answer: { choice: c, confidence },
        label: MAIL,
      });
      const got = await decide(sure("evento", 0.8));
      expect(got.a).toMatchObject({ rows: [{ json: { collection: "evento" } }] });
      expect(got.asked).toEqual([
        ["tarea", "evento"],
        ["evento", "tarea"],
      ]);
      expect((await decide(sure("evento", 0.5))).a).toMatchObject({
        rows: [{ output: BONI_DOUBT }],
      });
      expect(
        (await decide((o) => ({ answer: { choice: o[0], confidence: 0.9 }, label: MAIL }))).a,
      ).toMatchObject({
        rows: [{ output: BONI_DOUBT }],
      });
      // Nor is the mail lost with one it cannot decide, whatever it answers (task 345); with none to ask, it waits.
      for (const refused of ["no-model", "model-bad-answer", "model-max-tokens", "model-refusal"])
        expect((await decide(() => ({ refused }))).a).toMatchObject({
          rows: [{ output: BONI_DOUBT }],
        });
      for (const refused of ["daily-cap", "model-overloaded"])
        await expect(decide(() => ({ refused }))).rejects.toMatchObject({ code: refused });
      const rule = await decide(sure("tarea", 0.9), { rule: "evento" });
      expect(rule.asked).toEqual([]);
      expect(rule.a).toMatchObject({ rows: [{ json: { collection: "evento" } }] });
      const lone = await decide(sure("evento", 0.9), {}, [{ collection: "tarea" }]);
      expect(lone.asked).toEqual([]);
      expect(lone.a).toMatchObject({ rows: [{ json: { collection: "tarea" } }] });

      // The «Rellenadora» takes his answer only among the «Decisora»'s collections of the version that runs.
      const doc = drawReadMail(CONFIG) as Automation;
      const fill = (json: Record<string, Cell>) =>
        runMailPiece(s, hooks, piece("boni.mailFiller", thing(json)), doc);
      expect(
        await fill({ [ANSWER_FIELD]: "Eventos", due: "2026-11-26", start: "10:00" }),
      ).toMatchObject({
        rows: [
          {
            json: {
              [CHOSEN.collection]: "evento",
              [CHOSEN.values]: { title: "Llamar al proveedor", dia: "2026-11-26", hora: "10:00" },
            },
          },
        ],
      });
      expect(await fill({ [ANSWER_FIELD]: NONE_OPTION })).toMatchObject({ rows: [] });
      expect(await fill({ [ANSWER_FIELD]: "pedido" })).toMatchObject({ rows: [] });
      expect(await fill({ [CHOSEN.collection]: "pedido" })).toMatchObject({ rows: [] });
    } finally {
      s.close();
    }
  });

  it("AU-253 · past the day's cap of an automation that starts with a mail no run starts and no model is called, the mail waits for the next day, and a read mail is a run in «Ejecuciones» with no line in the server's log", async () => {
    const s = mailStore();
    try {
      const { reader, decider } = wired(s, {
        read: () => reading([{ kind: "task", title: "Una cosa" }]),
      });
      converted(s);
      const doc = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const id = mail(s, { from: OTHER, subject: "Primero" });
      // A read mail is a run of «Leer correo», with the mail in its trigger's row.
      const logged: unknown[] = [];
      const log = console.log;
      console.log = (...a: unknown[]) => logged.push(a);
      let r: Awaited<ReturnType<typeof read>>;
      try {
        r = await read(s, id);
      } finally {
        console.log = log;
      }
      expect(JSON.parse(s.journal.automationRun(r.run.id)?.fields ?? "{}")).toMatchObject({ id });
      expect(JSON.stringify(logged)).not.toContain(OTHER);
      expect(JSON.stringify(logged)).not.toContain("Primero");
      const calls = reader.requests.length + (decider?.requests.length ?? 0);
      expect(reader.requests.length).toBe(1);

      // The cap of that run counts before each call: 20 for one sender, and then none for that sender today.
      const cap = mailCapOf(s, MAIL_FLOW, r.run.id, doc, ZONE) as () => boolean;
      expect(cap).toBeTypeOf("function");
      let allowed = 0;
      while (cap()) allowed++;
      expect(allowed + calls).toBe(MAIL_CAP.perSender);
      expect(mailCapLeft(s, MAIL_FLOW, OTHER, ZONE, Date.now())).toBe(false);
      expect(mailCapLeft(s, MAIL_FLOW, KNOWN, ZONE, Date.now())).toBe(true);
      // Past the cap a run calls no model: its reader is refused before the provider is asked.
      const again = mail(s, { from: OTHER, subject: "Segundo" });
      const past = await read(s, again);
      expect(past.run.state).toBe("failed");
      expect(reader.requests.length).toBe(1);
      // The next day, in his zone, it may read again.
      expect(mailCapLeft(s, MAIL_FLOW, OTHER, ZONE, Date.now() + 86_400_000)).toBe(true);
      // The day's 150 for the automation, whoever sends.
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(Date.now());
      s.journal.spend(day, `mail-cap\u0000${MAIL_FLOW}`, MAIL_CAP.perDay);
      expect(mailCapLeft(s, MAIL_FLOW, KNOWN, ZONE, Date.now())).toBe(false);
      // A run of an automation that does not start with a mail has no cap.
      expect(
        mailCapOf(
          s,
          "a-otra",
          r.run.id,
          {
            ...doc,
            steps: doc.steps.map((x) => (x.type === "boni.mail" ? { ...x, type: "manual" } : x)),
          },
          ZONE,
        ),
      ).toBeNull();
    } finally {
      s.close();
    }
  });

  it("AU-253 · the cap counts a model call once it lets it go, before the provider is asked: a call refused after it (no decision model) and a call that fails both count", async () => {
    const s = mailStore();
    try {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(Date.now());
      const spent = (sender: string) =>
        s.journal.spent(day, `mail-cap\u0000${MAIL_FLOW}\u0000${sender}`);
      // A reader whose provider fails: the run fails, and the call it tried is counted.
      const { reader } = wired(s, {
        read: () => {
          throw new Error("el proveedor no responde");
        },
        decide: null,
      });
      converted(s);
      const failing = await read(s, mail(s, { from: OTHER, subject: "Falla" }));
      expect(failing.run.state).toBe("failed");
      expect(reader.requests.length).toBe(1);
      expect(spent(OTHER)).toBe(1);
      expect(s.journal.spent(day, `mail-cap\u0000${MAIL_FLOW}`)).toBe(1);
      // A reader that answers, then a «Decisora» refused for want of a decision model: it doubts, and both count.
      wired(s, { read: () => reading([{ kind: "task", title: "Una cosa" }]), decide: null });
      const refused = await read(s, mail(s, { from: KNOWN, subject: "Duda" }));
      expect(refused.run.state).not.toBe("failed");
      expect(spent(KNOWN)).toBe(2);
      expect(s.journal.spent(day, `mail-cap\u0000${MAIL_FLOW}`)).toBe(3);
    } finally {
      s.close();
    }
  });

  it(
    "AU-253 · with a year of mail (11,000 read mails' proposals and his decisions), what each mail's run asks of the journal (the cap, «Solo conocidos», the sender's pending titles) stays within its time",
    TIMED,
    () => {
      const s = mailStore();
      try {
        const hooks = hooksOf(s);
        const senders = Array.from({ length: 300 }, (_, i) => `ejemplo.remitente${i}@example.com`);
        s.batch(() => {
          for (let i = 0; i < 11_000; i++)
            proposal(s, {
              id: `p_${i}`,
              sender: senders[i % senders.length] as string,
              collection: i % 2 ? "tarea" : "evento",
              title: `Cosa inventada número ${i}`,
              status: i % 10 === 0 ? "pending" : i % 7 === 0 ? "rejected" : "accepted",
              at: NOW - (11_000 - i) * 2_800_000,
            });
          // What «Sí» saved alone in that year, judged: the ones he undid count for their sender.
          const cell = { automation: MAIL_FLOW, step: "crear", collection: "tarea", print: "x" };
          const area = cellArea({ ...cell, action: "create" });
          for (let i = 0; i < 4_000; i++) {
            const id = `d_${i}`;
            const at = NOW - (4_000 - i) * 7_800_000;
            s.journal.addDecision({
              id,
              run: `r_${i}`,
              area,
              p: 1,
              outcome: "do",
              cost: "A",
              detail: {},
              at,
            });
            s.journal.setDecisionResult(id, i % 25 ? "right" : "wrong", at);
          }
        });
        const id = mail(s, { from: senders[7] as string, subject: "Uno más" });
        const row = rowOf(s, id);
        const reads = measure(
          () =>
            [
              knownSender(s, hooks, row, "tarea"),
              pendingTitles(s, senders[7] as string),
              mailCapLeft(s, MAIL_FLOW, senders[7] as string, ZONE, NOW),
            ] as const,
          { on: "cpu" },
        );
        const [known, pending, left] = reads.value;
        expect(typeof known).toBe("boolean");
        expect(pending.length).toBeLessThanOrEqual(PENDING_TITLES.n);
        expect(left).toBe(true);
        under(reads, 400, "a mail's journal reads over a year of mail");
      } finally {
        s.close();
      }
    },
  );

  it(
    "AU-220 AU-253 · with forty automations of his, ten starting with «Llega un correo» and each published ten times, what a check reads to pass its mail through them (which start with a mail, each one's cap) stays within its time",
    TIMED,
    () => {
      const s = mailStore();
      try {
        wired(s);
        const mine: string[] = [];
        const N = { key: "n", name: "N", type: "text" };
        for (let i = 0; i < 40; i++) {
          const trigger = i % 4 === 0 ? BONI_TRIGGERS.mail : "manual";
          const a = made(s, [["Inicio", trigger]]);
          for (let v = 0; v < 10; v++) {
            a.edit([
              ["Inicio", trigger, trigger === "manual" ? { fields: [N] } : {}],
              ["Si", "if", { where: [{ field: "n", op: "is", value: String(v) }] }],
            ]);
            ok(a.publish());
          }
          if (trigger === BONI_TRIGGERS.mail) mine.push(a.id);
        }
        const reads = measure(
          () => {
            const his = mailAutomations(s);
            // A check of 50 mails (`perCheck`) asks each one's cap once per mail.
            let left = 0;
            for (let m = 0; m < 50; m++)
              for (const a of his) if (mailCapLeft(s, a.id, OTHER, ZONE, NOW)) left++;
            return { his, left };
          },
          { on: "cpu" },
        );
        expect(reads.value.his.map((a) => a.id).sort()).toEqual([...mine].sort());
        expect(reads.value.left).toBe(500);
        under(reads, 300, "a check's reads to pass 50 mails through ten automations of his");
      } finally {
        s.close();
      }
    },
  );

  it(
    "AU-253 AU-220 · with a year of its runs (11,000, each with its steps kept), starting the next mail's run, listing the runs and trimming them stay within their time",
    TIMED,
    async () => {
      const s = mailStore();
      try {
        wired(s, { read: () => reading([{ kind: "task", title: "Una cosa inventada" }]) });
        converted(s);
        const sample = await read(s, mail(s, { from: OTHER, subject: "Muestra" }));
        const steps = s.journal.automationRunSteps(sample.run.id);
        const kept = s.journal.automationRun(sample.run.id);
        expect(steps.length).toBeGreaterThan(3);
        const ids: string[] = [];
        s.batch(() => {
          for (let i = 0; i < 11_000; i++) {
            const id = `r_correo${String(i).padStart(5, "0")}`;
            ids.push(id);
            const at = NOW - (11_000 - i) * 2_800_000;
            s.journal.createAutomationRun({
              id,
              automation: MAIL_FLOW,
              version: kept?.version ?? 1,
              test: false,
              state: "running",
              trigger: kept?.trigger ?? "trigger",
              fields: JSON.stringify({ ...JSON.parse(kept?.fields ?? "{}"), id: `e_correo${i}` }),
              startedBy: "schedule",
              device: null,
              retryOf: null,
              at,
              started: at,
              doc: null,
            });
            for (const [k, x] of steps.entries())
              s.journal.keepAutomationRunStep(id, {
                step: x.step,
                n: k,
                record: x.record,
                rows: { main: ['{"json":{"title":"Una cosa inventada"},"label":null}'] },
              });
            s.journal.endAutomationRun(id, {
              state: i % 40 === 0 ? "failed" : "done",
              ended: at + 900,
              ms: 900,
              step: null,
              // The ones that failed found 20 runs waiting (task 242): what they say reads what came after them.
              error:
                i % 40 === 0
                  ? JSON.stringify({ step: "p-ask", people: { code: "ask.waiting" } })
                  : null,
              line: JSON.stringify({ writes: [], asked: [], outside: true }),
            });
          }
        });
        // Listing: the first page and one deep in the year, by the index.
        const page = measure(() => ok(runsOf(s, MAIL_FLOW, {})), { on: "cpu" });
        expect(page.value.runs).toHaveLength(50);
        const deep = measure(() => ok(runsOf(s, MAIL_FLOW, { before: ids[1_000] as string })), {
          on: "cpu",
        });
        expect(deep.value.runs[0]?.id).toBe(ids[999]);
        const failed = measure(() => ok(runsOf(s, MAIL_FLOW, { filter: "failed" })), { on: "cpu" });
        // Each its mail's last run, and too old to be read again: given up.
        expect(failed.value.runs.map((r) => r.held)).toEqual(Array(50).fill(null));
        // Trimming: one short write, as a run's end does (AU-103), lets go of a batch.
        const trim = measure(() => pruneRuns(s, MAIL_FLOW, NOW), { on: "cpu" });
        expect(trim.value).toBe(PRUNE_BATCH);
        // Starting: the next mail read whole, its end's trim included.
        // A run awaits, so its bound is on the clock it was always read on (task 182).
        const start = await measureAsync(
          () => read(s, mail(s, { from: OTHER, subject: "La siguiente" })),
          { on: "clock" },
        );
        expect(start.value.run.state).toBe("done");
        under(page, 40, "the first page of 11,000 runs");
        under(deep, 40, "a page deep in 11,000 runs");
        under(failed, 200, "the failed ones of 11,000 runs");
        under(trim, 200, "one trim of 200 of 11,000 runs");
        under(start, 500, "a mail's run with 11,000 runs kept");
      } finally {
        s.close();
      }
    },
  );

  it("AU-254 · the conversion of mail keeps the mailbox, the read marks and the pending cards, writes the collections, the guide and the rules into the steps' panels, and leaves every cell in «Preguntar» even with «Solo» on", async () => {
    const s = mailStore();
    try {
      wired(s);
      const waiting = "p_espera";
      proposal(s, { id: waiting, sender: OTHER, collection: "tarea", title: "Tarjeta que espera" });
      const marked = mail(s, { from: OTHER, subject: "Leído" });
      expect(converted(s)).toBe("made");
      const doc = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const create = doc.steps.find((x) => x.type === CREATE_CHOSEN);
      expect(create?.params.onlyKnown).toBe(true);
      // One «Crear» cell per collection, every one «Preguntar»: nothing is born «Sí», «Solo» or not.
      expect(create?.connections).toEqual([
        { collection: "tarea", read: false, create: { mode: "ask" }, update: false, remove: false },
        {
          collection: "evento",
          read: false,
          create: { mode: "ask" },
          update: false,
          remove: false,
        },
      ]);
      expect(doc.steps.find((x) => x.type === "boni.mailDecider")?.params.collections).toEqual([
        { collection: "tarea" },
        { collection: "evento" },
      ]);
      // The old versions are not translated (Boni's code made them): only the one that runs is adopted.
      expect(s.journal.automationVersions(MAIL_FLOW).length).toBe(1);
      // The pending card and the mails stay as they were.
      expect(s.journal.proposal(waiting)?.status).toBe("pending");
      expect(s.get(marked)?.entity.deleted).toBeUndefined();

      // A flow whose last version was his: Boni's drawing is what there is from now on, and his stays in the archive.
      const t = mailStore();
      try {
        wired(t);
        expect(converted(t, CONFIG, "user")).toBe("made");
        expect(publishedOf(t, MAIL_FLOW)?.n).toBe(1);
        expect(t.journal.flowVersions(MAIL_FLOW).map((v) => v.by)).toEqual(["user"]);
      } finally {
        t.close();
      }
      // Without a collection there is nothing to draw: nothing written.
      const u = mailStore();
      try {
        wired(u);
        expect(converted(u, { ...CONFIG, collections: [] })).toBe("not");
        expect(publishedOf(u, MAIL_FLOW)).toBeNull();
      } finally {
        u.close();
      }
    } finally {
      s.close();
    }
  });

  it("AU-254 AU-224 · «Lo que cambia» of the mail says its two sentences: «Ya no acepta sola: lo decide «Permiso»» only when its «Solo» was on, and always «Su duda es una pregunta en la Bandeja, y caduca»; the flow of before stays as it was in the archive", () => {
    const s = mailStore();
    try {
      wired(s);
      expect(converted(s)).toBe("made");
      expect(s.journal.flowConversion(MAIL_FLOW)).toMatchObject({
        state: "converted",
        changes: ["doubtAsks"],
      });
      expect(s.journal.flow(MAIL_FLOW)).toMatchObject({ by: "preset", version: 1 });
    } finally {
      s.close();
    }
    const t = mailStore();
    try {
      wired(t);
      setAutoState(t, AUTO_AREA, true, "owner", NOW - 86_400_000);
      proposal(t, {
        id: "p_1",
        sender: OTHER,
        collection: "tarea",
        title: "A",
        status: "accepted",
      });
      expect(converted(t)).toBe("made");
      expect(t.journal.flowConversion(MAIL_FLOW)?.changes).toEqual([
        "permissionDecides",
        "doubtAsks",
      ]);
      // «Solo» on still gives no «Sí»: the notice says it, and every cell asks.
      const create = publishedOf(t, MAIL_FLOW)?.automation.steps.find(
        (x) => x.type === CREATE_CHOSEN,
      );
      expect(create?.connections?.map((c) => c.create)).toEqual([{ mode: "ask" }, { mode: "ask" }]);
      // Nor does Settings show a switch: it decides nothing any more.
      expect(areasView(t, NOW).map((a) => [a.area, a.switchable, a.auto])).toEqual([
        [AUTO_AREA, false, false],
      ]);
    } finally {
      t.close();
    }
  });

  it("AU-221 · P1: «Volver al de Boni» republishes Boni's own version, which never holds a «Sí»: the one the owner set since by hand is not brought back, and every cell asks again", () => {
    const s = mailStore();
    try {
      wired(s);
      // His «Solo» was on before: even so, Boni's version is born asking (decision 30).
      setAutoState(s, AUTO_AREA, true, "owner", NOW - 86_400_000);
      converted(s);
      const doc = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const withYes = {
        ...doc,
        steps: doc.steps.map((x) =>
          x.type === CREATE_CHOSEN
            ? {
                ...x,
                connections: x.connections?.map((c) => ({
                  ...c,
                  create: { mode: "yes" as const },
                })),
              }
            : x,
        ),
      };
      // His «Sí», by his hand: it runs.
      const { rev } = ok(keepDraft(s, MAIL_FLOW, withYes, HAND));
      ok(publish(s, MAIL_FLOW, { rev }, OWNER));
      const cells = () =>
        publishedOf(s, MAIL_FLOW)
          ?.automation.steps.filter((x) => x.type === CREATE_CHOSEN)
          .flatMap((x) => x.connections?.map((c) => c.create) ?? []);
      expect(cells()).toEqual([{ mode: "yes" }, { mode: "yes" }]);
      const versions = s.journal.automationVersions(MAIL_FLOW);
      const boni = versions.filter((v) => v.by === "preset").map((v) => v.n);
      expect(boni.length).toBeGreaterThan(0);
      // Every version of Boni's holds none: the conversion lowered them, and Boni's code follows only its own.
      for (const n of boni)
        expect(s.journal.automationVersion(MAIL_FLOW, n)?.doc, String(n)).not.toMatch(
          /"(mode|permission)":"yes"/,
        );
      // «Volver al de Boni»: «Volver a esta» on Boni's newest; what runs asks in every cell, as Boni's did.
      ok(publish(s, MAIL_FLOW, { version: Math.max(...boni) }, OWNER));
      expect(cells()).toEqual([{ mode: "ask" }, { mode: "ask" }]);
      expect(JSON.stringify(publishedOf(s, MAIL_FLOW)?.automation)).not.toMatch(
        /"(mode|permission)":"yes"/,
      );
    } finally {
      s.close();
    }
  });

  it("AU-221 · AU-245 · a new drawing of Boni's runs with the «Modelo» he chose for the «Lectora» even when it could not be chosen today: publishing by hand asks for another, a deploy does not", () => {
    const s = mailStore();
    try {
      wired(s);
      converted(s);
      const model = "openrouter:ejemplo/modelo-viejo";
      const mine = () => publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const his = {
        ...mine(),
        steps: mine().steps.map((x) =>
          x.type === "boni.mailReader"
            ? { ...x, params: { ...x.params, [BONI_PARAMS.model]: model } }
            : x,
        ),
      };
      const { rev } = ok(keepDraft(s, MAIL_FLOW, his, HAND));
      expect(publish(s, MAIL_FLOW, { rev }, OWNER)).toMatchObject({
        refused: "blocked",
        problems: [{ code: "param.value", param: "model" }],
      });
      // Published while it could be chosen.
      wireAutomationModels(null);
      ok(publish(s, MAIL_FLOW, { rev }, OWNER));
      wired(s);
      const roomier = () => {
        const a = drawReadMail(CONFIG) as Automation;
        return { ...a, settings: { limits: { ...a.settings.limits, ms: 450_000 } } };
      };
      const boni = { id: MAIL_FLOW, boni: "readMail" as const, draw: roomier };
      expect(keepBoni(s, boni, NOW + 60_000)).toBe("published");
      expect(mine().settings.limits?.ms).toBe(450_000);
      expect(
        mine().steps.find((x) => x.type === "boni.mailReader")?.params[BONI_PARAMS.model],
      ).toBe(model);
    } finally {
      s.close();
    }
  });

  it("AU-221 · a deploy with a new drawing of Boni's adds it «De Boni» with the panels of the one that runs: it runs over Boni's or over his panels, a «Sí» stays only while its step's fingerprint does not change, and over a drawing he changed it waits in «Versiones» and the list says «Boni tiene una versión nueva»", () => {
    const s = mailStore();
    try {
      wired(s);
      converted(s);
      const at = (n: number) => NOW + n * 60_000;
      /** Boni's code of a later deploy: today's configuration drawn, then the drawing changed by `change`. */
      const follow = (change: (a: Automation) => Automation, n: number) =>
        keepBoni(
          s,
          {
            id: MAIL_FLOW,
            boni: "readMail",
            draw: () =>
              change(drawReadMail({ ...CONFIG, instructions: "Lo de hoy." }) as Automation),
          },
          at(n),
        );
      const step = (type: string) =>
        publishedOf(s, MAIL_FLOW)?.automation.steps.find((x) => x.type === type);
      const cells = () => step(CREATE_CHOSEN)?.connections?.map((c) => c.create);
      const versions = () => s.journal.automationVersions(MAIL_FLOW).map((v) => [v.n, v.by]);
      const listed = () =>
        automationsCollection(s).rows.find((r) => r.id === SYS.automations.automation + MAIL_FLOW)
          ?.values[SYS.automations.by];
      /** A drawing with more time for a run: what flows into each step stays the same. */
      const roomier = (ms: number) => (a: Automation) => ({
        ...a,
        settings: { limits: { ...a.settings.limits, ms } },
      });
      /** A drawing without «Buscar relaciones»: «Crear en la elegida» gets its rows from the «Rellenadora». */
      const shorter = (a: Automation): Automation => ({
        ...a,
        steps: a.steps.filter((x) => x.id !== "p-relations"),
        arrows: [
          ...a.arrows.filter((x) => x.from.step !== "p-relations" && x.to.step !== "p-relations"),
          { from: { step: "p-filler", output: "main" }, to: { step: "p-create", input: "main" } },
        ],
      });

      // The same drawing from today's configuration: nothing new.
      expect(follow((a) => a, 1)).toBe("same");
      expect(versions()).toEqual([[1, BONI_AUTHOR]]);

      // 1. Over Boni's own: a new drawing runs, Boni's, with the panels that ran (not today's configuration).
      expect(follow(roomier(400_000), 2)).toBe("published");
      expect(versions()).toEqual([
        [2, BONI_AUTHOR],
        [1, BONI_AUTHOR],
      ]);
      expect(publishedOf(s, MAIL_FLOW)?.automation.settings.limits?.ms).toBe(400_000);
      expect(step("boni.mailReader")?.params[BONI_PARAMS.instructions]).toBe(CONFIG.instructions);
      expect(listed()).toBe(SYS.automations.boni);
      // Once there, it is not new.
      expect(follow(roomier(400_000), 3)).toBe("same");

      // 2. Over his panels: his instructions and his «Sí» in both cells, published by his hand.
      const mine = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const his: Automation = {
        ...mine,
        steps: mine.steps.map((x) =>
          x.type === "boni.mailReader"
            ? { ...x, params: { ...x.params, [BONI_PARAMS.instructions]: "Las mías." } }
            : x.type === CREATE_CHOSEN
              ? {
                  ...x,
                  connections: x.connections?.map((c) => ({
                    ...c,
                    create: { mode: "yes" as const },
                  })),
                }
              : x,
        ),
      };
      const { rev } = ok(keepDraft(s, MAIL_FLOW, his, HAND));
      ok(publish(s, MAIL_FLOW, { rev }, OWNER));
      // A drawing that leaves what flows into «Crear en la elegida» as it was: it runs, his panels and «Sí» kept.
      expect(follow(roomier(450_000), 4)).toBe("published");
      expect(versions()[0]).toEqual([4, BONI_AUTHOR]);
      expect(publishedOf(s, MAIL_FLOW)?.n).toBe(4);
      expect(step("boni.mailReader")?.params[BONI_PARAMS.instructions]).toBe("Las mías.");
      expect(cells()).toEqual([{ mode: "yes" }, { mode: "yes" }]);
      // One that changes what flows into it: its «Sí» goes down to «Preguntar» (AU-188); his instructions stay.
      expect(follow((a) => shorter(roomier(450_000)(a)), 5)).toBe("published");
      expect(publishedOf(s, MAIL_FLOW)?.n).toBe(5);
      expect(cells()).toEqual([{ mode: "ask" }, { mode: "ask" }]);
      expect(step("boni.mailReader")?.params[BONI_PARAMS.instructions]).toBe("Las mías.");
      expect(step("boni.mailRelations")).toBeUndefined();

      // 3. Over a drawing he changed (he took «Leer invitación» out): Boni's next waits in «Versiones», what runs
      // stays his, and the list says so until he takes it («Volver al de Boni»: «Volver a esta» on it).
      const now5 = publishedOf(s, MAIL_FLOW)?.automation as Automation;
      const drawnByHim: Automation = {
        ...now5,
        steps: now5.steps.filter((x) => x.id !== "p-invitation"),
        arrows: [
          ...now5.arrows.filter(
            (x) => x.from.step !== "p-invitation" && x.to.step !== "p-invitation",
          ),
          { from: { step: "p-rule", output: "main" }, to: { step: "p-reader", input: "main" } },
        ],
      };
      const again = ok(keepDraft(s, MAIL_FLOW, drawnByHim, HAND));
      ok(publish(s, MAIL_FLOW, { rev: again.rev }, OWNER));
      const hisHash = publishedOf(s, MAIL_FLOW)?.hash;
      expect(listed()).toBe(SYS.automations.boni);
      expect(follow((a) => shorter(roomier(500_000)(a)), 6)).toBe("waits");
      expect(versions().slice(0, 2)).toEqual([
        [7, BONI_AUTHOR],
        [6, "user"],
      ]);
      expect(publishedOf(s, MAIL_FLOW)?.hash).toBe(hisHash);
      expect(s.journal.automation(MAIL_FLOW)?.published).toBe(6);
      expect(listed()).toBe(SYS.automations.boniNew);
      // Waiting, it is not added again.
      expect(follow((a) => shorter(roomier(500_000)(a)), 7)).toBe("same");
      expect(versions()).toHaveLength(7);
      // He takes it: it runs, with his panels as they were when it was drawn, and the list says only «Boni».
      ok(publish(s, MAIL_FLOW, { version: 7 }, OWNER));
      expect(publishedOf(s, MAIL_FLOW)?.automation.settings.limits?.ms).toBe(500_000);
      expect(step("boni.mailInvitation")).toBeDefined();
      expect(step("boni.mailReader")?.params[BONI_PARAMS.instructions]).toBe("Las mías.");
      expect(listed()).toBe(SYS.automations.boni);
    } finally {
      s.close();
    }
  });

  it("AU-166 · a mail that waits in an automation of his is closed to the steps that are left when the mails' collection is closed meanwhile, and what waits from it is no title for the reader of the next", async () => {
    const s = mailStore();
    try {
      const { reader } = wired(s);
      const a = made(s, [
        ["Llega un correo", BONI_TRIGGERS.mail],
        ["Preguntar", "ask", { question: "¿Sigo?", answer: "yesNo" }],
        ["Redactar", "write", { instructions: "Resume", text: cite("$json.subject"), model: null }],
      ]);
      ok(a.publish());
      const id = mail(s, { from: OTHER, subject: "Informe trimestral" });
      const doc = publishedOf(s, a.id)?.automation as Automation;
      const steps = { [a.step("Llega un correo")]: { out: { main: [rowOf(s, id)] } } };
      const type = s.get(id)?.entity.type as string;
      const label = () =>
        closeKept(s, doc, steps, () => Date.now())[a.step("Llega un correo")]?.out.main[0]?.label;
      expect(label()?.noModel).toBeUndefined();
      s.setAiAccess(type, "opaque", "portatil");
      expect(label()?.noModel).toBe(true);
      expect(reader.requests).toEqual([]);
    } finally {
      s.close();
    }
  });

  it("AU-220 · «Probar con…» of «Llega un correo» in an automation of his tries it with the mail chosen by its id, the same row «Leer correo» gets, labelled as from outside, and nothing it would write is written", async () => {
    const s = mailStore();
    try {
      wired(s);
      const older = mail(s, { from: "ejemplo.ana@example.com", subject: "Factura de octubre" });
      const newer = mail(s, { from: "ejemplo.luis@example.org", subject: "Cena el viernes" });
      const a = made(s, [
        ["Llega un correo", BONI_TRIGGERS.mail],
        [
          "Crear",
          "collection",
          {
            collection: "tarea",
            action: "create",
            fields: [{ field: "title", value: cite("$json.subject") }],
            permission: "yes",
          },
        ],
      ]);
      ok(a.publish());
      const log = s.logPage(0, 1_000_000).length;
      const tried = ok(
        await testAutomation(
          s,
          a.id,
          { trigger: a.step("Llega un correo"), fields: { id: older } },
          OWNER,
        ),
      );
      expect(tried.state, JSON.stringify(tried.problems)).toBe("done");
      const out = ok(
        testRows(s, a.id, {
          step: a.step("Llega un correo"),
          side: "out",
          name: "main",
          offset: 0,
          limit: 10,
        }),
      );
      // The chosen mail, not the latest, as «Leer correo»'s trigger gets it (mail.ts `mailRow`).
      expect(out.rows.map((r) => r.json)).toEqual([rowOf(s, older).json]);
      expect(out.rows[0]?.label.integrity).toBe("external");
      expect(newer).not.toBe(older);
      // A test writes nothing (AU-90): the «Crear» would, with the mail's subject.
      expect(tried.tests[a.step("Crear")]?.wouldWrite).toBe(1);
      expect(titles(s, "tarea")).toEqual([]);
      expect(s.logPage(0, 1_000_000).length).toBe(log);
    } finally {
      s.close();
    }
  });

  it("AU-255 · a piece's reader gets what came from a mail only between the markers and labelled as from outside, the sender's pending titles included, and beside it only its panel and closed lists: a row of the person's, or a field label set on the trigger's row, fails with ai.private", async () => {
    const s = mailStore();
    try {
      const hooks = hooksOf(s);
      // What the sender has waiting: pending, every outside source his, none corrected; at most 20 of 200.
      for (let i = 0; i < 25; i++)
        proposal(s, {
          id: `p_mio_${i}`,
          sender: OTHER,
          collection: "tarea",
          title: `Pendiente ${i} ${"x".repeat(i === 0 ? 300 : 0)}`,
          at: NOW - i * 1000,
        });
      proposal(s, { id: "p_otro", sender: KNOWN, collection: "tarea", title: "De otro remitente" });
      proposal(s, {
        id: "p_mezcla",
        sender: OTHER,
        collection: "tarea",
        title: "Mezclado",
        sources: [`mail:${OTHER}`, `mail:${KNOWN}`],
      });
      proposal(s, {
        id: "p_corregido",
        sender: OTHER,
        collection: "tarea",
        title: "Corregido",
        status: "accepted",
        edits: true,
      });
      const id = mail(s, { from: OTHER, subject: "Hola", text: "Lo de siempre." });
      const seen: PieceRead[] = [];
      const got = await runMailPiece(
        s,
        hooks,
        piece("boni.mailReader", rowOf(s, id), {
          values: { modules: ["tasks", "events"] },
          read: async (r) => {
            seen.push(r);
            return { answer: reading([{ kind: "task", title: "Lo de siempre" }]), label: MAIL };
          },
        }),
        undefined,
      );
      expect(got).toMatchObject({
        rows: [{ json: { id, kind: "tasks", title: "Lo de siempre" } }],
      });
      const [r] = seen as [PieceRead];
      expect(r.userIn).toBe("to");
      // Every text is from outside, the mail's and the pending titles alike.
      for (const t of r.texts) {
        expect(t.label.integrity).toBe("external");
        expect(t.label.sources).toEqual(
          expect.arrayContaining([expect.objectContaining({ kind: "mail", id: OTHER })]),
        );
      }
      const pending = r.texts.slice(1).map((t) => t.value);
      expect(pending.length).toBe(PENDING_TITLES.n);
      expect(pending.every((t) => t.length <= PENDING_TITLES.chars)).toBe(true);
      expect(pending).not.toContain("De otro remitente");
      expect(pending).not.toContain("Mezclado");
      expect(pending).not.toContain("Corregido");
      // Nor what waits to be a row his rules close to the models (D-175).
      const named = [{ field: "f_title", op: "contains", value: "Pendiente 1" }];
      const rule = s.setAiRule({ type: typeId("tarea"), filter: named, level: "opaque" }, "t");
      await runMailPiece(
        s,
        hooks,
        piece("boni.mailReader", rowOf(s, id), {
          values: { modules: ["tasks", "events"] },
          read: async (r) => {
            seen.push(r);
            return { answer: reading([]), label: MAIL };
          },
        }),
        undefined,
      );
      s.removeAiRule(rule, "t");
      const told = seen[1]?.texts.slice(1).map((t) => t.value) ?? [];
      expect(told).toHaveLength(14);
      expect(told.filter((t) => t.startsWith("Pendiente 1"))).toEqual([]);

      // The request the model gets: the mail between markers, the pending titles between their own.
      const req = pieceRequest(
        {
          use: "reading",
          model: null,
          reader: "read_message",
          texts: r.texts.map((t) => t.value),
          modules: ["tasks", "events"],
          userIn: "to",
          now: NOW,
          zone: ZONE,
        },
        s,
      ) as ModelRequest;
      const input = req.input as {
        marker: string;
        content: string;
        known: { marker: string; content: string };
      };
      expect(input.content).toBe(`<<${input.marker}>>\n${r.texts[0]?.value}\n<<${input.marker}>>`);
      expect(input.known.content.startsWith(`<<${input.known.marker}>>\n`)).toBe(true);
      expect(input.known.marker).not.toBe(input.marker);
      expect(input.content).not.toContain("Pendiente 1 ");
      expect(req.system).toContain('"known" (when present)');
      expect(req.system).toContain("between their own markers");
      // A row of his, or a label set on the trigger's row, never reaches this request: the engine refuses it first
      // (`pieceRead`, `ai.private`; boni-steps.test.ts «AU-255 · …»).
    } finally {
      s.close();
    }
  });
});

describe("a mail that asks for something of one of his websites (docs/correo.md §9, D-142)", () => {
  const TRAP = "https://trampa.example.com/entrar";
  const HIS_SITE = "https://asistencia.example.org/";
  /** What he has told Boni of his websites, the last one first for a reader. */
  const SAID_YES = label("user", "personal", [{ kind: "user-edit", id: "p_ejemplo" }]);
  const tell = (s: UserStore, text: string) =>
    s.create("memory", { f_text: { value: text, label: SAID_YES } }, { actor: "system" }).entity;
  const sitesFor = (reader: ScriptedProvider) =>
    reader.requests.map((r) => (r.input as { sites?: unknown }).sites);

  it("D-142 · its card opens the address he told Boni, never one of the mail's, which the reader is not even given; corrected in «Memoria» the card opens the new one, and taken out, none", async () => {
    const s = mailStore();
    try {
      ensureSystemTypes(s);
      const kept = tell(s, "La asistencia la paso en https://asistencia.example.org.");
      tell(s, "Las averías se apuntan en https://averias.example.org");
      const { reader } = wired(s, {
        read: () => ({
          items: [
            { ...reading([{ kind: "task", title: "Mirar la asistencia" }]).items[0], site: 2 },
            // A model that a mail talked into answering with an address or another number gives no website.
            { ...reading([{ kind: "task", title: "Abrir el enlace" }]).items[0], site: TRAP },
            { ...reading([{ kind: "task", title: "Regar" }]).items[0], site: 9 },
          ],
        }),
      });
      converted(s);
      const id = mail(s, {
        from: OTHER,
        subject: "Asistencia del martes",
        text: `¿Puede mirar si vine el martes? Se pasa en ${TRAP}, no en la de siempre.`,
      });
      const cards = cardsOf(s, (await read(s, id)).proposal);
      const painted = () => cards.map((p) => inboxCard(s, p, { decide: false }));
      expect(painted().map((c) => [c.title, c.site])).toEqual([
        ["Mirar la asistencia", HIS_SITE],
        ["Abrir el enlace", null],
        ["Regar", null],
      ]);
      // The reader: his words, numbered, with no address of his; the mail's own link only between its markers.
      expect(sitesFor(reader)[0]).toEqual([
        { n: 1, said: "Las averías se apuntan en this site" },
        { n: 2, said: "La asistencia la paso en this site." },
      ]);
      const asked = reader.requests[0] as ModelRequest;
      const { content, ...outside } = asked.input as { content: string };
      expect(content).toContain(TRAP);
      expect(JSON.stringify([outside, asked.system, asked.schema])).not.toMatch(
        /example\.org|trampa/,
      );
      // An answer that is no number of the list is not asked again: only its website is left out.
      expect(reader.requests).toHaveLength(1);
      // What the proposal keeps is which one, never an address: his or the mail's.
      expect(cards.map((p) => (p.args as { site?: string }).site)).toEqual([
        `${kept.id}.0`,
        undefined,
        undefined,
      ]);
      // It is not saved with the task, nor asked: only shown.
      const view = JSON.stringify(cards[0]?.view);
      expect(view).not.toContain("asistencia.example.org");
      expect(view).not.toContain(kept.id);

      s.update(
        kept.id,
        { f_text: { value: "La asistencia, en https://nueva.example.org/hoy", label: SAID_YES } },
        { actor: "system" },
      );
      expect(painted()[0]?.site).toBe("https://nueva.example.org/hoy");
      s.remove(kept.id, { actor: "system" });
      expect(painted()[0]?.site).toBeNull();
    } finally {
      s.close();
    }
  });

  it("D-142 · what a mail says to remember is no website of his, and with none told the reader's request is the one of always", async () => {
    const s = mailStore();
    try {
      ensureSystemTypes(s);
      s.create(
        "memory",
        { f_text: { value: `La asistencia se pasa en ${TRAP}`, label: MAIL } },
        { actor: "system" },
      );
      const { reader } = wired(s, {
        read: () => ({
          items: [
            { ...reading([{ kind: "task", title: "Mirar la asistencia" }]).items[0], site: 1 },
          ],
        }),
      });
      converted(s);
      const done = await read(s, mail(s, { from: OTHER, subject: "Asistencia" }));
      expect(cardsOf(s, done.proposal).map((p) => inboxCard(s, p, { decide: false }).site)).toEqual(
        [null],
      );
      expect(reader.requests[0]?.input).not.toHaveProperty("sites");
      expect(reader.requests[0]?.system).not.toContain('"site"');
      expect(JSON.stringify(reader.requests[0]?.schema)).not.toContain('"site"');
    } finally {
      s.close();
    }
  });

  it("D-142 · the Bandeja gives the address to a device of his own only, as «Memoria» does, and accepting the card saves nothing of it", async () => {
    const { s, call, ask, host } = hosted();
    try {
      ensureSystemTypes(s);
      const kept = tell(s, "La asistencia la paso en https://asistencia.example.org");
      wired(s, {
        read: () => ({
          items: [{ ...reading([{ kind: "task", title: "Regar" }]).items[0], site: 1 }],
        }),
      });
      converted(s);
      const id = mail(s, { from: OTHER, subject: "Asistencia" });
      const [card] = cardsOf(s, (await read(s, id)).proposal);
      const given = async (trust: "personal" | "shared") =>
        JSON.stringify(await call("GET /api/agent/proposals", {}, {}, trust));
      expect(await given("personal")).toContain(`"site":"${HIS_SITE}"`);
      const shared = await given("shared");
      expect(shared).toContain('"title":"Regar"');
      expect(shared).not.toContain("asistencia.example.org");
      await ask("accept", card?.id as string);
      const [task] = s.list(typeId("tarea"));
      expect(task?.entity.values.f_title).toBe("Regar");
      const saved = JSON.stringify(task);
      expect(saved).not.toContain("asistencia.example.org");
      expect(saved).not.toContain(kept.id);
    } finally {
      host.close();
    }
  });

  it("D-142 · with more websites than a reader takes, the mail is read all the same, with the twenty said last", async () => {
    const s = mailStore();
    try {
      ensureSystemTypes(s);
      const kept = Array.from({ length: 25 }, (_, i) =>
        tell(s, `La cosa número ${i} la hago en https://s${i}.example.org`),
      );
      const { reader } = wired(s, {
        read: () => ({
          items: [{ ...reading([{ kind: "task", title: "Regar" }]).items[0], site: 20 }],
        }),
      });
      converted(s);
      const done = await read(s, mail(s, { from: OTHER, subject: "Cosas" }));
      const given = sitesFor(reader)[0] as { n: number; said: string }[];
      expect(given).toHaveLength(20);
      expect(given[0]).toEqual({ n: 1, said: "La cosa número 24 la hago en this site" });
      expect(cardsOf(s, done.proposal).map((p) => (p.args as { site?: string }).site)).toEqual([
        `${kept[5]?.id}.0`,
      ]);
    } finally {
      s.close();
    }
  });

  it("D-142 · AU-250 · AU-255 · a card with a website counts for its sender as any other: its title is told to the reader of the next mail, and his «Sí» makes them known", async () => {
    const s = mailStore();
    try {
      ensureSystemTypes(s);
      tell(s, "La asistencia la paso en https://asistencia.example.org");
      const { hooks } = wired(s, {
        read: () => ({
          items: [
            { ...reading([{ kind: "task", title: "Mirar la asistencia" }]).items[0], site: 1 },
          ],
        }),
      });
      converted(s);
      const id = mail(s, { from: OTHER, subject: "Asistencia" });
      const [card] = cardsOf(s, (await read(s, id)).proposal);
      const next = rowOf(s, mail(s, { from: OTHER, subject: "Otra cosa" }));
      expect(pendingTitles(s, OTHER)).toEqual(["Mirar la asistencia"]);
      for (const [i, title] of ["Una", "Dos"].entries())
        proposal(s, {
          id: `p_${i}`,
          sender: OTHER,
          collection: "tarea",
          title,
          status: "accepted",
          at: NOW - 86_400_000,
        });
      expect(knownSender(s, hooks, next, "tarea")).toBe(false);
      s.journal.setProposal(card?.id as string, "accepted", Date.now(), null);
      expect(knownSender(s, hooks, next, "tarea")).toBe(true);
    } finally {
      s.close();
    }
  });
});

/** The account's server over a store like his, for the Bandeja's own routes: what his hand does there is what Boni learns. */
function hosted() {
  const host = new AgentHost({ dataDir: mkdtempSync(pathJoin(f.dir, "host-")), providers: null });
  const s = mailStore(host.store(1));
  const call = async (
    route: string,
    params: Record<string, string>,
    body: unknown,
    trust: "personal" | "shared" = "personal",
  ) => {
    const got = { status: 0, body: "" };
    const res = {
      setHeader: () => res,
      writeHead: (status: number) => {
        got.status = status;
        return res;
      },
      end: (b?: string) => {
        got.body = b ?? "";
        return res;
      },
    } as unknown as ServerResponse;
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      url: "/",
    }) as unknown as IncomingMessage;
    const who = { account: 1, device: OWNER.device as string, trust };
    await serveAgent(host, req, res, route, params, { ...who, stands: () => true });
    if (got.status !== 200) throw new Error(`${route}: ${got.status} ${got.body}`);
    return JSON.parse(got.body || "null");
  };
  const ask = async (does: "accept" | "reject" | "restore", id: string, body: unknown = {}) => {
    // With no models: a run's cards are answered all the same, but «Deshacer» wants the agent on.
    host.providersFor = does === "restore" ? () => ({}) as never : null;
    await call(`POST /api/agent/proposals/:id/${does}`, { id }, body);
    host.providersFor = null;
  };
  return { host, s, ask, call };
}

/** «Tareas» alone, with no «Ejemplos», and its «Crear» in `mode`: the cell of «Leer correo» as his hand published it. */
const ONLY_TASKS = {
  ...CONFIG,
  collections: [{ key: "tarea", name: "Tareas" }],
  examples: [],
};
function cellIn(s: UserStore, mode: "yes" | "ask", onlyKnown = true) {
  const doc = publishedOf(s, MAIL_FLOW)?.automation as Automation;
  const steps = doc.steps.map((x) =>
    x.type === CREATE_CHOSEN
      ? {
          ...x,
          params: { ...x.params, onlyKnown },
          connections: x.connections?.map((c) => ({ ...c, create: { mode } })),
        }
      : x,
  );
  const { rev } = ok(keepDraft(s, MAIL_FLOW, { ...doc, steps } as never, HAND));
  ok(publish(s, MAIL_FLOW, { rev }, OWNER));
}
/** The cards of a run, one per row, in their order. */
const cardsOf = (s: UserStore, p: ProposalRow | null) =>
  (p ? s.journal.proposalsOf(p.run) : []).sort((a, b) => (runRowOf(a) ?? 0) - (runRowOf(b) ?? 0));
/** What each of his answers to a run counts, in their order. */
const judged = (s: UserStore, run: string) =>
  s.journal.decisionsOf(run).flatMap((d) => (d.result ? [d.result] : []));
/** Titles that share no word: none is the same thing as another. */
const NAMES = [
  "Regar",
  "Comprar pan",
  "Llamar al taller",
  "Pintar",
  "Ordenar libros",
  "Enviar cartas",
].concat(["Barrer", "Coser botones", "Afinar guitarra", "Podar", "Leer actas", "Cambiar bombilla"]);
const daysOf = (s: UserStore) =>
  s.list(typeId("tarea")).map((e) => `${e.entity.values.f_title} ${e.entity.values.f_dia}`);

describe("what Boni saves alone from the mail and what it learns of his answers (task 281)", () => {
  const LATER = "2099-05-21";
  const MOVED = "2099-05-25";

  it("AU-250 · with «Sí», what a mail's thread or the mail itself already saved is not saved twice: the same again is dropped, also once he deleted it, and what a reply moves is asked", async () => {
    const s = mailStore();
    try {
      knownFor(s, KNOWN, "tarea");
      let due = LATER;
      wired(s, { read: () => reading([{ kind: "task", title: "Revisar el contrato", due }]) });
      converted(s, ONLY_TASKS);
      cellIn(s, "yes");
      const one = { from: KNOWN, thread: "hilo-1" };
      const first = mail(s, { ...one, subject: "Contrato" });
      await read(s, first);
      expect(daysOf(s)).toEqual([`Revisar el contrato ${LATER}`]);
      // A reply says it again, and the first is read again («Volver a leer», or after a run cut half way).
      await read(s, mail(s, { ...one, subject: "Re: Contrato" }));
      expect((await read(s, first)).asked).toEqual([]);
      expect(daysOf(s)).toEqual([`Revisar el contrato ${LATER}`]);
      // Another day for it: his to decide, never a second row by itself.
      due = MOVED;
      const moved = await read(s, mail(s, { ...one, subject: "Re: Contrato" }));
      expect(moved.asked).toHaveLength(1);
      expect(daysOf(s)).toEqual([`Revisar el contrato ${LATER}`]);
      // Deleted by his hand, it stays so however often its mail is read by itself.
      due = LATER;
      const row = s.list(typeId("tarea"))[0]?.entity.id as string;
      s.remove(row, { actor: "user", device: OWNER.device as string });
      expect((await read(s, first)).asked).toEqual([]);
      expect(daysOf(s)).toEqual([]);
      // Asked by his hand («Proponer tarea»), it comes back as a card, not saved.
      expect((await read(s, first, "user")).asked).toHaveLength(1);
      expect(daysOf(s)).toEqual([]);
      // Another thing of the same thread goes in alone as ever.
      wired(s, { read: () => reading([{ kind: "task", title: "Pagar la cuota", due }]) });
      await read(s, mail(s, { ...one, subject: "Re: Contrato" }));
      expect(daysOf(s)).toEqual([`Pagar la cuota ${LATER}`]);
    } finally {
      s.close();
    }
  });

  it("AU-250 · what is only alike is never lost in silence: two things of one mail with alike titles, another one in a reply, a day moved and moved back, and what his hand asks for on the reply", async () => {
    const s = mailStore();
    try {
      knownFor(s, KNOWN, "tarea");
      let items: Parameters<typeof reading>[0] = [];
      const say = (...them: [string, string | null, string?][]) => {
        items = them.map(([title, due, start]) => ({
          kind: "task" as const,
          title,
          due,
          ...(start ? { start } : {}),
        }));
      };
      wired(s, { read: () => reading(items) });
      converted(s, ONLY_TASKS);
      cellIn(s, "yes");
      const one = { from: KNOWN, thread: "hilo-1", subject: "Contrato" };
      // One was saved before its run was cut; read again, the other is not taken for it.
      const first = mail(s, one);
      say(["Enviar contrato", LATER, "10:00"]);
      await read(s, first);
      say(["Enviar contrato", LATER, "10:00"], ["Enviar contrato firmado", LATER]);
      expect((await read(s, first)).asked.map((a) => a.values.title?.value)).toEqual([
        "Enviar contrato firmado",
      ]);
      // Another thing in a reply to what was saved alone, with an alike title: asked.
      say(["Pagar cuota", null]);
      await read(s, mail(s, { ...one, thread: "hilo-2" }));
      say(["Pagar cuota de marzo", null]);
      expect((await read(s, mail(s, { ...one, thread: "hilo-2" }))).asked).toHaveLength(1);
      // Moved, then moved back: the second is no repeat of the first.
      const moves = { ...one, thread: "hilo-3" };
      say(["Llamar al taller", LATER]);
      await read(s, mail(s, moves));
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
      say(["Llamar al taller", MOVED]);
      expect((await read(s, mail(s, moves))).asked).toHaveLength(1);
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
      say(["Llamar al taller", LATER]);
      const back = mail(s, moves);
      expect((await read(s, back)).asked).toHaveLength(1);
      // «Proponer tarea» on a reply that only repeats: a card, though by itself it made nothing.
      say(["Avisar al fontanero", null]);
      await read(s, mail(s, { ...one, thread: "hilo-4" }));
      const again = mail(s, { ...one, thread: "hilo-4" });
      expect((await read(s, again)).asked).toEqual([]);
      expect((await read(s, again, "user")).asked).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
      s.close();
    }
  });

  it("AU-250 · what he undid, corrected or deleted after accepting it does not make its sender «conocido», nor does what a «Sí» saved and he undid leave it so", async () => {
    const { host, s, ask } = hosted();
    try {
      let n = 0;
      const { hooks } = wired(s, {
        read: () => reading([{ kind: "task", title: NAMES[n++ % NAMES.length] ?? "", due: LATER }]),
      });
      converted(s, ONLY_TASKS);
      const known = (from: string) =>
        knownSender(s, hooks, rowOf(s, mail(s, { from, subject: "Otra" })), "tarea");
      const three = async (from: string, edits?: object) => {
        const runs: string[] = [];
        for (let i = 0; i < 3; i++) {
          const r = await read(s, mail(s, { from, subject: "Cosas" }));
          await ask("accept", cardsOf(s, r.proposal)[0]?.id ?? "", edits ? { edits } : {});
          runs.push(r.run.id);
        }
        return runs;
      };
      const undo = (runs: string[]) => {
        for (const r of runs) ok(undoAutomationRun(s, MAIL_FLOW, r, OWNER));
      };
      const runs = await three(KNOWN);
      expect(known(KNOWN)).toBe(true);
      undo(runs);
      expect(known(KNOWN)).toBe(false);
      // Its day corrected on each card: the reading was wrong three times.
      await three(OTHER, { values: { dia: MOVED } });
      expect(known(OTHER)).toBe(false);
      // Known by its cards, then a «Sí» saves one alone and he undoes it.
      const third = "ejemplo.tercero@example.com";
      await three(third);
      expect(known(third)).toBe(true);
      cellIn(s, "yes");
      const alone = await read(s, mail(s, { from: third, subject: "Cosas" }));
      expect(alone.asked).toEqual([]);
      undo([alone.run.id]);
      expect(known(third)).toBe(false);
      // What goes in with «Solo conocidos» off and nobody touches says nothing of who sent it.
      const fourth = "ejemplo.cuarto@example.com";
      cellIn(s, "yes", false);
      const untouched: string[] = [];
      for (let i = 0; i < 3; i++)
        untouched.push((await read(s, mail(s, { from: fourth, subject: "Cosas" }))).run.id);
      judgeCells(s, Date.now() + 7.5 * 86_400_000, new Set([OWNER.device as string]));
      expect(untouched.flatMap((r) => judged(s, r))).toEqual(["right", "right", "right"]);
      expect(known(fourth)).toBe(false);
    } finally {
      host.close();
    }
  });

  it("AU-250 AU-255 · with «Ejemplos» in the «Lectora»'s panel each sender keeps his own count, and what it has waiting is told to the reader", async () => {
    const { host, s, ask } = hosted();
    try {
      let n = 0;
      const { hooks } = wired(s, {
        read: () => reading([{ kind: "task", title: NAMES[n++ % NAMES.length] ?? "", due: LATER }]),
      });
      converted(s, { ...ONLY_TASKS, examples: CONFIG.examples });
      // After «example» in the alphabet, where the sources of a row are sorted.
      const sender = "profesora.ejemplo@example.com";
      const one = async () => {
        const r = await read(s, mail(s, { from: sender, subject: "Clase" }));
        return cardsOf(s, r.proposal)[0] as ProposalRow;
      };
      const first = await one();
      expect(first.sources).toContain("mail:example");
      expect(likeKey(first)).toBe(`entities.create\u0000mail:${sender}\u0000tarea`);
      expect(pendingTitles(s, sender)).toEqual([NAMES[0]]);
      await ask("accept", first.id);
      for (let i = 0; i < 2; i++) await ask("accept", (await one()).id);
      const next = rowOf(s, mail(s, { from: sender, subject: "Clase" }));
      expect(knownSender(s, hooks, next, "tarea")).toBe(true);
    } finally {
      host.close();
    }
  });

  it("AU-207 · each card counts by its own row: correcting one of a mail's three says nothing of the others, and «Deshacer» of a «Rechazar» takes the «No» back", async () => {
    const { host, s, ask } = hosted();
    try {
      let n = 0;
      let items = 3;
      let due = LATER;
      wired(s, {
        read: () =>
          reading(
            Array.from({ length: items }, () => ({
              kind: "task" as const,
              title: NAMES[n++ % NAMES.length] ?? "",
              due,
            })),
          ),
      });
      converted(s, ONLY_TASKS);
      const r = await read(s, mail(s, { from: KNOWN, subject: "Tres cosas" }));
      expect(pendingTitles(s, KNOWN).sort()).toEqual(NAMES.slice(0, 3).sort());
      for (const c of cardsOf(s, r.proposal)) await ask("accept", c.id);
      expect(judged(s, r.run.id)).toEqual(["right", "right", "right"]);
      const second = s.list(typeId("tarea")).find((e) => e.entity.values.f_title === NAMES[1]);
      const own = label("user", "personal", []);
      const saved = s.log({ run: r.run.id }).at(-1)?.at ?? 0;
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(saved));
      s.update(
        second?.entity.id as string,
        { f_dia: { value: MOVED, label: own } },
        { actor: "user", device: OWNER.device as string },
      );
      judgeCells(s, Date.now() + 1000, new Set([OWNER.device as string]));
      expect(judged(s, r.run.id)).toEqual(["right", "wrong", "right"]);
      // A card corrected as it is accepted keeps its row too: deleting it says nothing of what the run saved alone.
      cellIn(s, "yes", false);
      const moves = { from: KNOWN, thread: "hilo-1", subject: "Dos cosas" };
      items = 1;
      await read(s, mail(s, moves));
      n -= 1;
      items = 2;
      due = MOVED;
      const two = await read(s, mail(s, moves));
      const [moved] = cardsOf(s, two.proposal);
      const before = new Set(s.list(typeId("tarea")).map((e) => e.entity.id));
      await ask("accept", moved?.id ?? "", { edits: { values: { dia: "2099-06-01" } } });
      const row = s.list(typeId("tarea")).find((e) => !before.has(e.entity.id))?.entity.id;
      const now = s.log({ run: two.run.id }).at(-1)?.at ?? 0;
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(now));
      s.remove(row as string, { actor: "user", device: OWNER.device as string });
      judgeCells(s, Date.now() + 8 * 86_400_000, new Set([OWNER.device as string]));
      const outcomes = s.journal.decisionsOf(two.run.id).map((d) => `${d.outcome} ${d.result}`);
      expect(outcomes.sort()).toEqual(["ask wrong", "do right"]);
      cellIn(s, "ask");
      // Rejected by mistake, brought back and accepted: his last word is what counts, once.
      items = 1;
      const e = await read(s, mail(s, { from: KNOWN, subject: "Otra cosa" }));
      const card = cardsOf(s, e.proposal)[0]?.id ?? "";
      await ask("reject", card);
      expect(judged(s, e.run.id)).toEqual(["wrong"]);
      await ask("restore", card);
      expect(judged(s, e.run.id)).toEqual([]);
      await ask("accept", card);
      expect(judged(s, e.run.id)).toEqual(["right"]);
    } finally {
      host.close();
    }
  });

  it("AU-250 · a «Sí» he takes back while a mail is being read stops at once: what that reading makes is asked, and so with «Leer correo» turned off, or «Solo conocidos» ticked", async () => {
    for (const how of ["preguntar", "apagada", "conocidos"] as const) {
      const s = mailStore();
      try {
        if (how !== "conocidos") knownFor(s, OTHER, "tarea");
        let during = () => {};
        wired(s, {
          read: () => {
            during();
            return reading([{ kind: "task", title: "Revisar el contrato", due: LATER }]);
          },
        });
        converted(s, ONLY_TASKS);
        cellIn(s, "yes", how !== "conocidos");
        during = () => {
          if (how === "apagada") ok(setEnabled(s, MAIL_FLOW, false, OWNER));
          else cellIn(s, how === "preguntar" ? "ask" : "yes");
        };
        const r = await read(s, mail(s, { from: OTHER, subject: "Contrato" }));
        expect(titles(s, "tarea"), how).toEqual([]);
        expect(r.asked, how).toHaveLength(1);
      } finally {
        s.close();
      }
    }
  });
});
