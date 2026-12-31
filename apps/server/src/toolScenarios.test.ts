import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EFFECTS, READERS } from "@boni/agent";
import { describe, expect, it } from "vitest";
import { serverRegistry } from "./actions.ts";

/**
 * A-18 (docs/principios.md; decided 2026-11-05, task 64, measure E): every tool a model can call has its scenario, a test
 * that runs it for real through the agent and checks what reaches the owner or whoever reads it afterwards (the planner,
 * the scheduler, a device). A tool without one does not go in: `jobs.create` saved jobs that nothing ever ran, and no
 * test noticed (audit of 2026-11-05, task 63). Here each tool names its scenarios by file and exact title; adding a
 * tool means writing its scenario, and the review of that scenario is where «who runs this?» gets asked.
 */
const ROOT = join(import.meta.dirname, "..", "..", "..");
const ACCOUNT = "apps/server/src/accountActions.test.ts";
const WHERE_TEST =
  "«¿cuántas horas desde el 4 de noviembre?», «la más larga»: several conditions, days between two and the order, counted and summed by the code";
const AGENT = "packages/agent/test/agent.test.ts";
const MAIL = "apps/server/src/mail.test.ts";
const AUTOMATION_ROUTES = "apps/server/src/automations/routes.test.ts";
const AUTOMATION_TEST =
  "AU-62 · create, read, keep the draft and its boxes, duplicate, delete and restore, as the editor calls them";
const AUTOMATION_PROBAR =
  "AU-90 · «Probar», «Probar paso», the rows and the sample, as the editor calls them";
const FUNCTIONS = "apps/server/src/functionSteps.test.ts";
/** «Publicar» and the switch (F14d P1), over HTTP as the editor calls them, from a shared and a personal device. */
const AUTOMATION_PUBLISH = "apps/server/src/automations/publish.test.ts";
const PUBLISH_TEST =
  "AU-188 · setting a «Sí» and publishing are refused from a device that is not personal; reading and testing are not";

/** «Ejecutar», «Reintentar», «Deshacer lo que hizo» and «Fijar» (F14d P2), over HTTP as the app calls them. */
const AUTOMATION_RUNS = "apps/server/src/automations/runs.test.ts";
const RUNS_TEST =
  "AU-97 AU-18 AU-100 AU-93 · the touches over HTTP as the app calls them: «Ejecutar», «Reintentar», «Deshacer lo que hizo» and «Fijar», refused from a shared device and done from his own";

/** The pieces of «Revisar instrucciones», all three in one review (D-51). */
const REVIEW_TEST =
  "AU-211 D-51 · his decisions start «Revisar instrucciones»: a run of its five steps reviews the panels, measures dry from its own cap and leaves a change of the draft, never of the published version; at most one a day, and off with «Aprender» or its switch";
/** The text with his free hours, closed to every model (task 372). */
const FREE = "apps/server/src/free.test.ts";
const FREE_TEST =
  "DT-55 · in the conversation he gets the same text, and no model does: not the one that asked, nor a reader, nor the next turn";
/** A month closed with the bank by talking (D-152), in the conversation and with his cards. */
const MONTH = "apps/server/src/money/monthActions.test.ts";
const MONTH_TEST =
  "D-152 · says how it stands, brings in on his «Sí», asks what is missing, writes it and closes; Undo takes it all back";
/** The list of actions in the conversation (F10): pages, their blocks and views, the Bandeja's cards. */
const ACTIONS = "apps/server/src/pageActions.test.ts";
const PAGE_TEST =
  "«hazme una página Gastos con el gasto por categoría» makes the page with its chart, and Undo takes it back";
const TABLE_TEST =
  "a table of a page: added, its view changed, the page renamed and moved, and deleted only on the owner's touch";
/** A page's values (F11, task 87): a control, the blocks that read it, its value set by name. */
const VALUE_TEST =
  "«enséñame solo Café en Gastos del mes»: a control of the category, the number reading it, its value set by the record's title, and Undo takes it back";
/** What a page already has, changed by talking (D-170). */
const BLOCKS = "apps/server/src/pageEditActions.test.ts";
const BLOCKS_TEST =
  "«la cifra, en gráfica; la tabla, en tablero y a su lado; y sin título»: one turn changes, moves and takes off, and its Undo takes it all back";
const INBOX_TEST =
  "«acepta estas dos»: the Bandeja's cards on the screen, accepted on a card that names them, and one rejected";
/** «Datos», «Automatizaciones» and «Corregir» (F10, part 2). */
const DATA_ACTIONS = "apps/server/src/dataActions.test.ts";
const DATA_TEST =
  "«llama Gastos a Movimientos, mete Libros en Lecturas y pasa esta nota a Tareas»: done in his turn, and Undo of the run takes it all back";
const DELETE_TEST =
  "a collection deleted and a field taken out only on the owner's touch, and back with Undo of the run";
const CORRECT_TEST =
  "«corrígela: Pedir cita en el taller el lunes, en Notas»: a proposal accepted corrected on the owner's touch";
/** «Calendarios», a collection's tabs and tree, «Conectores» and «Extensiones» (F10, part 3). */
const CAL_ACTIONS = "apps/server/src/calendarActions.test.ts";
const SCREEN = "apps/server/src/screenActions.test.ts";
const FILTER_TEST =
  "«enséñame los movimientos de restaurantes de octubre»: the collection opened filtered, by ids, and nothing written";
const OPEN_TEST = "«ábreme Agenda»: opened, with today's lit by the rows a tool gave";
const LIT_TEST =
  "what is lit or scrolled to is what the screen or a tool gave, never a model's own key";
const SCREEN_RUN_TEST =
  "«enséñame qué lo apuntó»: a run a tool gave opens drawn over the map; one the model wrote does not";
const CAL_TEST =
  "«pon Viajes como calendario, sepáralo por Tipo, en verde y con aviso un día antes»: done in his turn, taking it away is his card, and Undo of the run takes each back";
const CAL_MCP_TEST =
  "an assistant by the MCP: the calendars, a tab and the tree, and its `undo` takes them back";
const CAL_EDIT_TEST =
  "«llámalo Escapadas y añádele la propiedad Hotel»: done in his turn, a property of the collection is not renamed there, and Undo of the run takes each back";
const TAB_TEST = "a collection's tab and its notes in the tree, in his turn, with Undo";
const EXT_TEST =
  "«desactiva la extensión del correo»: his touch on the card, never alone or in a flow, and Undo switches it back";
const MAIL_ACTIONS_TEST =
  "«lee también Gestiones, y escribe en la guía…»: the owner's touch on the mail's settings and guide, the mail brought and read again from his turn, and Undo of the run";
const VIEWS = "apps/server/src/ownViews.test.ts";
const DRAFT_TEST =
  "«hazme una vista de mis libros»: it is shown with its slots filled, and nothing is saved";
const USED_TEST =
  "the chat reads the ones he has and uses one in a tab and in a page's table, by its name";
const SCENARIOS: Record<string, { file: string; test: string }[]> = {
  "calendar.free": [{ file: FREE, test: FREE_TEST }],
  "money.month": [{ file: MONTH, test: MONTH_TEST }],
  "money.bring": [{ file: MONTH, test: MONTH_TEST }],
  "money.line": [{ file: MONTH, test: MONTH_TEST }],
  "money.settle": [{ file: MONTH, test: MONTH_TEST }],
  "money.close": [{ file: MONTH, test: MONTH_TEST }],
  "calendars.list": [
    { file: CAL_ACTIONS, test: CAL_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "calendars.add": [
    { file: CAL_ACTIONS, test: CAL_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "calendars.remove": [{ file: CAL_ACTIONS, test: CAL_TEST }],
  "calendars.split": [
    { file: CAL_ACTIONS, test: CAL_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "calendars.color": [
    { file: CAL_ACTIONS, test: CAL_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "calendars.edit": [{ file: CAL_ACTIONS, test: CAL_EDIT_TEST }],
  "calendars.reminders": [
    { file: CAL_ACTIONS, test: CAL_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "schema.set_view": [
    { file: CAL_ACTIONS, test: TAB_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "schema.set_roles": [{ file: CAL_ACTIONS, test: CAL_MCP_TEST }],
  "schema.set_tree": [
    { file: CAL_ACTIONS, test: TAB_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "schema.set_quick": [
    { file: CAL_ACTIONS, test: TAB_TEST },
    { file: CAL_ACTIONS, test: CAL_MCP_TEST },
  ],
  "extensions.enable": [{ file: CAL_ACTIONS, test: EXT_TEST }],
  "connectors.mail_view": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_check": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_propose": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_reread": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_guide": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_review": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "connectors.mail_suggestion": [{ file: MAIL, test: MAIL_ACTIONS_TEST }],
  "schema.rename_type": [{ file: DATA_ACTIONS, test: DATA_TEST }],
  "schema.move_type": [{ file: DATA_ACTIONS, test: DATA_TEST }],
  "schema.update_field": [{ file: DATA_ACTIONS, test: DATA_TEST }],
  "entities.move": [{ file: DATA_ACTIONS, test: DATA_TEST }],
  "schema.delete_type": [{ file: DATA_ACTIONS, test: DELETE_TEST }],
  "schema.remove_field": [{ file: DATA_ACTIONS, test: DELETE_TEST }],
  "server.failures": [
    {
      file: "apps/server/src/failures.test.ts",
      test: "A-53 · «¿por qué falló a las 16:32?»: in his chat, what failed then and what the disk did reaches the reader; with nothing failed the planner is not offered it",
    },
  ],
  "mail.reply": [
    {
      file: "apps/server/src/mailReplies.test.ts",
      test: "D-146 · in the conversation, «contéstale que…» leaves the same card and sends nothing",
    },
  ],
  "web.read": [
    {
      file: "apps/server/src/webPage.test.ts",
      test: "D-154 · he pastes an address with his question: the page is read by the reader alone, and the answer comes with which page it was",
    },
  ],
  "web.search": [
    {
      file: "apps/server/src/webSearch.test.ts",
      test: "D-121 · «busca a qué hora cierra…»: his words go out, the answer comes with its pages, and its cost is in «Modelos»",
    },
  ],
  "screen.open": [
    { file: SCREEN, test: OPEN_TEST },
    { file: SCREEN, test: SCREEN_RUN_TEST },
  ],
  "screen.filter": [{ file: SCREEN, test: FILTER_TEST }],
  "screen.highlight": [
    { file: SCREEN, test: OPEN_TEST },
    { file: SCREEN, test: LIT_TEST },
  ],
  "screen.scroll": [{ file: SCREEN, test: LIT_TEST }],
  "screen.draft_view": [{ file: VIEWS, test: DRAFT_TEST }],
  "views.list": [{ file: VIEWS, test: USED_TEST }],
  "files.read": [
    {
      file: "apps/server/src/fileActions.test.ts",
      test: "«¿cuánto es el total?» over a dropped invoice: its text reaches the reader as data, never the planner",
    },
    {
      file: "apps/server/src/fileActions.test.ts",
      test: "«¿qué pone en esta foto del tique?»: the photo reaches a reader that sees it; the journal keeps its ref, not its bytes",
    },
  ],
  "inbox.correct": [{ file: DATA_ACTIONS, test: CORRECT_TEST }],
  "pages.create": [{ file: ACTIONS, test: PAGE_TEST }],
  "pages.add_block": [{ file: ACTIONS, test: PAGE_TEST }],
  "pages.set_view": [{ file: ACTIONS, test: TABLE_TEST }],
  "pages.change_block": [{ file: BLOCKS, test: BLOCKS_TEST }],
  "pages.move_block": [{ file: BLOCKS, test: BLOCKS_TEST }],
  "pages.remove_block": [{ file: BLOCKS, test: BLOCKS_TEST }],
  "pages.set_value": [{ file: ACTIONS, test: VALUE_TEST }],
  "pages.update": [{ file: ACTIONS, test: TABLE_TEST }],
  "pages.figures": [
    {
      file: "apps/server/src/automations/page.test.ts",
      test: "AU-137 D-62 · a chat that reads its figures answers with them, and a figure in its reply is the code's: the model's words are a template, the figure goes in its slot by ref to what «Esta página» computed and is painted with the rows it is, kept so; a digit of the model's own, in its words or in a slot, is refused and nothing of it reaches the chat",
    },
  ],
  "pages.delete": [{ file: ACTIONS, test: TABLE_TEST }],
  "inbox.accept": [{ file: ACTIONS, test: INBOX_TEST }],
  "inbox.reject": [{ file: ACTIONS, test: INBOX_TEST }],
  "entities.dated": [
    {
      file: ACCOUNT,
      test: "«¿qué tengo hoy y mañana?»: a repeated event on its day and a task of another collection, the same as the MCP says, and nothing closed",
    },
  ],
  "entities.changes": [
    {
      file: ACCOUNT,
      test: "«¿qué ha cambiado?»: each record once, who did it, and nothing of what is closed to the models",
    },
  ],
  "pages.read": [
    {
      file: ACCOUNT,
      test: "a page that is not open is read as the screen says it, in parts, and one closed to the models is not there",
    },
  ],
  "entities.query": [
    { file: ACCOUNT, test: WHERE_TEST },
    {
      file: AGENT,
      test: "reads several mails in one call: a line per mail, and the counts by kind are the code's",
    },
  ],
  "entities.get": [
    {
      file: AGENT,
      test: "every task of every mail in one loop, a mail with none included (the plan the real planner wrote)",
    },
  ],
  "entities.aggregate": [
    { file: ACCOUNT, test: WHERE_TEST },
    { file: AGENT, test: "answers about data with numbers the code computed" },
  ],
  "entities.origin": [
    {
      file: AGENT,
      test: "says where a record comes from: the flow that proposed it, its mail as the models may see it, and the «Aceptar» (entities.origin)",
    },
  ],
  "inbox.pending": [
    {
      file: AGENT,
      test: "says where a proposal waiting in the Bandeja comes from: the flow and its mail, found by its title's words (inbox.pending)",
    },
  ],
  "entities.search": [
    {
      file: AGENT,
      test: "every task of every mail in one loop, a mail with none included (the plan the real planner wrote)",
    },
    {
      file: AGENT,
      test: "entities.search with since: only what came in within the days asked, newest first, then the limit",
    },
  ],
  "schema.describe": [
    {
      file: AGENT,
      test: "says what collections the owner has and their fields, from the schema (schema.describe)",
    },
  ],
  "entities.create": [
    { file: AGENT, test: "creates what the owner asks for, quoting him, and undoes the whole run" },
  ],
  "entities.update": [
    {
      file: AGENT,
      test: "changes a record at the owner's request, in his words, and Undo puts it back as it was",
    },
  ],
  "entities.append": [
    {
      file: "apps/server/src/whereItGoes.test.ts",
      test: "D-128 · an idea about a task he has is added at the end of its text, which stays as it was; it is said which, and Undo takes it back",
    },
  ],
  "entities.delete": [
    { file: AGENT, test: "asks the owner to confirm a deletion, bound to those values, once" },
  ],
  "schema.create_type": [
    { file: AGENT, test: "changes the schema at the owner's request and says so" },
    {
      file: "apps/server/src/whereItGoes.test.ts",
      test: "D-128 · a new collection is his to see whole on a card, with its columns; on his «Sí» it is made with what he said in it, and Undo takes back both",
    },
  ],
  "schema.add_field": [
    { file: AGENT, test: "changes the schema at the owner's request and says so" },
  ],
  "memory.save": [
    {
      file: AGENT,
      test: "a memory in the owner's own words reaches the planner in the turns after (A11)",
    },
    {
      file: AGENT,
      test: "what a model wants to remember in its own words asks first: nothing is kept until the owner says yes, and then it is his (A-11)",
    },
  ],
  // «Automatizaciones» (C1 and C2 of F14b): the editor's own routes, each run as its action (AU-168).
  "automations.read": [
    { file: AUTOMATION_ROUTES, test: AUTOMATION_TEST },
    // A page of the last test's rows and the sample: automations.read, told which part.
    { file: AUTOMATION_ROUTES, test: AUTOMATION_PROBAR },
  ],
  "automations.test": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_PROBAR }],
  "automations.create": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.edit": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.arrange": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.duplicate": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.delete": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.restore": [{ file: AUTOMATION_ROUTES, test: AUTOMATION_TEST }],
  "automations.publish": [{ file: AUTOMATION_PUBLISH, test: PUBLISH_TEST }],
  "automations.enable": [{ file: AUTOMATION_PUBLISH, test: PUBLISH_TEST }],
  "automations.ask": [
    {
      file: "apps/server/src/automations/asking.test.ts",
      test: "AU-141: the route's action answers the proposal or why not, keeps nothing, and only from a personal device",
    },
  ],
  "automations.function": [
    {
      file: "apps/server/src/automations/functions.test.ts",
      test: "AU-147: the route's action keeps, lists, tries and deletes one, and answers the refusals",
    },
  ],
  "automations.package": [
    {
      file: "apps/server/src/automations/packages.test.ts",
      test: "AU-145: the route's action makes a file, looks at it, installs it, takes it away and brings it back, from a personal device only",
    },
  ],
  "automations.run": [{ file: AUTOMATION_RUNS, test: RUNS_TEST }],
  "automations.undo_run": [{ file: AUTOMATION_RUNS, test: RUNS_TEST }],
  "automations.learn": [
    {
      file: "apps/server/src/automations/learning.test.ts",
      test: "AU-209 · AU-210 · the Bandeja lists the pause and the suggestion that wait; «Quitar pausa» and «No» go through their action from a personal device only, and the screen names the cell but never its print",
    },
  ],
  "automations.pin": [{ file: AUTOMATION_RUNS, test: RUNS_TEST }],
  "automations.convert": [
    {
      file: "apps/server/src/automations/convert.test.ts",
      test: "AU-225 · P1: «Cerrar» on the band goes through its action from a personal device only, and is kept for the account; the list stays",
    },
  ],
  "automations.answer": [
    {
      file: "apps/server/src/automations/ai.test.ts",
      test: "AU-247 · a «Preguntar»'s question lives in its run: one notification per run of the step that opens it, a card only with «Bandeja», and answered from the run by any device of the account, never a speaker, its card ending with it",
    },
  ],
  "records.take_other": [
    {
      file: "apps/server/src/clashes.test.ts",
      test: "DT-16 · D-88 · the same field: the person's stays in both orders, and the automation's waits in the Bandeja, once",
    },
  ],
  "records.drop_anyway": [
    {
      file: "apps/server/src/offlineWrites.test.ts",
      test: "DT-48 · changed since on another device it stays, and the Bandeja asks, once: «Borrar» or «Dejar»",
    },
  ],
  "records.follow_invitation": [
    {
      file: "apps/server/src/mail.test.ts",
      test: "D-101 · an event he accepted that its invitation moves waits as a change to it, and changes with his «Sí» alone",
    },
  ],
  "automations.accept_run": [
    {
      file: "apps/server/src/automations/proposal.test.ts",
      test: "AU-193 · accepting it passes through the policy again as accepted, from a personal device only, and saves every change in one transaction with the run in the log; with one change that cannot be saved, none is",
    },
  ],
  notify: [
    {
      file: "apps/server/src/agent.test.ts",
      test: "tells the account's devices what the agent notifies",
    },
    {
      file: "apps/server/src/reminders.test.ts",
      test: "a scheduled automation's «Avisar» reaches the phone with Boni closed, sealed for it alone; the calendar's address only hears «reminders»",
    },
  ],
  // Boni's pieces (docs/sistema.md §4.2): no model calls them; the flow «Leer correo» runs each, for real.
  "function.run": [
    {
      file: FUNCTIONS,
      test: "in the background its changes wait in the Bandeja as one proposal, applied when the owner accepts it",
    },
    {
      file: FUNCTIONS,
      test: "«Probar» runs the function and says what it would change, writing nothing and proposing nothing",
    },
  ],
  "function.apply": [
    {
      file: FUNCTIONS,
      test: "in the background its changes wait in the Bandeja as one proposal, applied when the owner accepts it",
    },
  ],
  "guide.decisions": [{ file: MAIL, test: REVIEW_TEST }],
  "guide.measure": [{ file: MAIL, test: REVIEW_TEST }],
  "guide.suggest": [{ file: MAIL, test: REVIEW_TEST }],
  "mail.save": [
    {
      file: MAIL,
      test: "brings the mail through its piece «Guardar en Correos»: a look that finds mail is a run, one that finds none is not, and turned off it brings nothing",
    },
  ],
  "turns.undo": [
    {
      file: "apps/server/src/agent.test.ts",
      test: "«antes te he dicho X, pero es Y»: the planner asks to take back that turn, the owner says yes on a card, and it is corrected as editing it would (C1)",
    },
  ],
};
/**
 * Effects no tool of the registry has yet, with their policy ready (docs/nucleo.md §7.5): a write with no Undo
 * (deleting goes to the trash), and a tool that sends, registered only on purpose.
 */
const NO_TOOL_YET = ["write_irreversible", "send"];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("every tool a model can call has its scenario (A-18)", () => {
  // The server's registry: the list of actions (actions.ts).
  const tools = serverRegistry()
    .all()
    .map((t) => t.name)
    .sort();

  it("each tool of the registry names its scenarios, and nothing else is named", () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(tools);
  });

  it("each scenario is a test that exists, by its exact title", () => {
    const missing: string[] = [];
    for (const [tool, list] of Object.entries(SCENARIOS)) {
      expect(list.length, tool).toBeGreaterThan(0);
      for (const s of list) {
        const path = join(ROOT, s.file);
        const text = existsSync(path) ? readFileSync(path, "utf8") : "";
        if (!new RegExp(`\\b(?:it|test)\\(\\s*"${escapeRe(s.test)}"`).test(text))
          missing.push(`${tool}: ${s.file} «${s.test}»`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("every effect has a tool that runs it, or is one no tool has yet", () => {
    const used = new Set(
      serverRegistry()
        .all()
        .map((t) => t.effect as string),
    );
    expect(EFFECTS.filter((e) => !used.has(e))).toEqual(NO_TOOL_YET);
  });
});

/** What he only asks for in a turn, never a step: the mail's own work sooner, starting an automation (AU-142), what failed, when he is free, the answer to a mail, a month closed by his answers. */
const TURN_ONLY = new Set([
  "mail.reply",
  "web.read",
  "web.search",
  "connectors.mail_check",
  "connectors.mail_propose",
  "connectors.mail_reread",
  "connectors.mail_review",
  "automations.run",
  "server.failures",
  "calendar.free",
  "money.month",
  "money.settle",
  "money.close",
]);

describe("every step a flow may have says in one line what it does (I-27)", () => {
  it("each tool of the registry and each reader has its `flow.desc` line, in Spanish and in English", () => {
    const words = readFileSync(join(ROOT, "apps/boni-web/src/i18n.ts"), "utf8");
    const steps = [
      // The owner's touch is no flow's step (P21), nor what only a turn asks (`TURN_ONLY`), nor accepting a run's
      // proposal (`acceptsRun`, P28): not in «Añadir paso».
      ...serverRegistry()
        .all()
        .filter(
          (t) => t.effect !== "touch" && !TURN_ONLY.has(t.name) && !t.acceptsRun && !t.acceptedOnly,
        )
        .map((t) => t.name),
      ...READERS,
      "op.ask",
      "op.reply",
    ];
    const missing = steps.filter(
      (s) => (words.match(new RegExp(`"flow\\.desc\\.${escapeRe(s)}":`, "g")) ?? []).length !== 2,
    );
    expect(missing).toEqual([]);
  });
});
