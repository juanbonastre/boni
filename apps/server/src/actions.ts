import {
  coreTools,
  type Decision,
  decide,
  leaf,
  PAGE_TOOL,
  plain,
  REPLY_TOOL,
  type ReadStore,
  SEARCH_TOOL,
  type ToolDef,
  ToolError,
  ToolRegistry,
  type Trust,
  type UndoWay,
  type Val,
} from "@boni/agent";
import type { UserStore } from "@boni/store";
import { withAccountActions } from "./accountActions.ts";
import {
  withAskActions,
  withAutomationActions,
  withConversionActions,
  withFunctionActions,
  withPackageActions,
  withPublishActions,
  withRunActions,
} from "./automations/actions.ts";
import { withRunProposal } from "./automations/proposal.ts";
import { NOT_IN_MCP } from "./automations/routes.ts";
import { withCalendarActions } from "./calendarActions.ts";
import { calendarDefs } from "./calendarStore.ts";
import { withClashes } from "./clashes.ts";
import { withConnectorActions } from "./connectorActions.ts";
import { withDataActions } from "./dataActions.ts";
import { withFailureActions } from "./failureActions.ts";
import { withFileActions } from "./fileActions.ts";
import { withFreeActions } from "./free.ts";
import { withFunctionSteps } from "./functionSteps.ts";
import { withInboxActions } from "./inboxActions.ts";
import { withInvitations } from "./invitationEvents.ts";
import { withMoneyActions } from "./money/monthActions.ts";
import { handLabel } from "./ownerLabels.ts";
import { withOwnViewActions } from "./ownViewActions.ts";
import { withPageActions } from "./pageActions.ts";
import { withPageEditActions } from "./pageEditActions.ts";
import { withPieces } from "./pieces.ts";
import { withKept } from "./runUndo.ts";
import { withTurnActions } from "./turnActions.ts";

/**
 * The list of actions (docs/sistema.md §4.1, F10; D-41): one for the app, the planner, the automations and the MCP. The
 * registry is the list (the core's tools, Boni's pieces, an extension's steps, the pages'); this file says, for each
 * route of the API that changes something, which action it runs (the same code, with the origin «The owner desde este
 * dispositivo»), or why it is none; and, for each action, its tool in the MCP or why it has none. `actions.test.ts`
 * holds them to it: a route that changes something without its action, or an action without its control in the app
 * and its tool, does not merge.
 */

/** The server's registry: the planner's, «Acción de Boni»'s (D-41) and the MCP's. */
export function serverRegistry(): ToolRegistry {
  const all = withFreeActions(
    withMoneyActions(
      withInvitations(
        withClashes(
          withRunProposal(
            withRunActions(
              withConversionActions(
                withPackageActions(
                  withAskActions(
                    withFunctionActions(
                      withPublishActions(
                        withAutomationActions(
                          withConnectorActions(
                            withCalendarActions(
                              withInboxActions(
                                withFileActions(
                                  withFailureActions(
                                    withTurnActions(
                                      withDataActions(
                                        withAccountActions(
                                          withOwnViewActions(
                                            withPageEditActions(
                                              withPageActions(
                                                withFunctionSteps(withPieces(coreTools())),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  // What each action rewrites beside the log is kept with its run by its definition (`keeps`, runUndo.ts).
  const out = new ToolRegistry();
  for (const t of all.all()) out.register(withKept(t));
  // Asking the internet from the chat (D-121): in the owner's own turn only, whoever plans it.
  out.register(SEARCH_TOOL);
  // Reading a web page whole at an address he writes (D-154): the same.
  out.register(PAGE_TOOL);
  // Answering a mail, to his drafts (D-146): prepared in his turn or by his hand, left by his touch on its card.
  out.register(REPLY_TOOL);
  return out;
}

/** A route that changes something, and the actions it runs: the same code as the action's (its area's module). */
export const ROUTE_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  "POST /api/pages": ["pages.create"],
  "POST /api/pages/:id/copy": ["pages.create"],
  // The editor saves the whole page: what «/» adds, a table's view, its name, icon and place.
  "PUT /api/pages/:id": [
    "pages.update",
    "pages.add_block",
    "pages.change_block",
    "pages.move_block",
    "pages.remove_block",
    "pages.set_view",
    "pages.set_value",
  ],
  "DELETE /api/pages/:id": ["pages.delete"],
  // The owner's corrections (title, collection, «Enlazar», «Es el mismo») go with it; the acceptance is the agent's.
  // An automation a model proposed is opened as a draft by his hand here too (AU-140): automations/assistant.ts.
  "POST /api/agent/proposals/:id/accept": [
    "inbox.accept",
    "inbox.correct",
    "automations.create",
    "automations.edit",
  ],
  "POST /api/agent/proposals/:id/reject": ["inbox.reject"],
  // «Datos» (dataActions.ts and the core's): a collection, its fields, a record. A row of «Automatizaciones», «Mis datos» or
  // «Páginas» is that area's own (automation, collection, page), as the route runs it.
  // One of the sample tables (D-181) comes with its roles and its form.
  "POST /api/data/types": ["schema.create_type", "schema.set_roles", "schema.set_quick"],
  "DELETE /api/data/types/:type": ["schema.delete_type"],
  "PUT /api/data/types/:type/parent": ["schema.move_type"],
  "PUT /api/data/types/:type/name": ["schema.rename_type"],
  // «Duplicar» a column copies its values into the new one (task 76).
  "POST /api/data/types/:type/fields": ["schema.add_field", "entities.update"],
  "PUT /api/data/types/:type/fields/:field": ["schema.update_field"],
  "DELETE /api/data/types/:type/fields/:field": ["schema.remove_field"],
  "PUT /api/data/rows/:id/type": ["entities.move"],
  "POST /api/data/types/:type/rows": ["entities.create", "schema.create_type", "pages.create"],
  "PUT /api/data/rows/:id": ["entities.update", "schema.rename_type", "pages.update"],
  "DELETE /api/data/rows/:id": [
    "entities.delete",
    "schema.delete_type",
    "pages.delete",
    "automations.delete",
  ],
  // «Automatizaciones» (automations/actions.ts, AU-168): each route is its action, run by `runAction`.
  "POST /api/agent/automations": ["automations.create"],
  // «Guardar como automatización» (AU-143): a turn's plan as a draft.
  "POST /api/agent/runs/:id/automation": ["automations.create"],
  "PUT /api/agent/automations/:id/draft": ["automations.edit"],
  "PUT /api/agent/automations/:id/layout": ["automations.arrange"],
  "POST /api/agent/automations/:id/duplicate": ["automations.duplicate"],
  "DELETE /api/agent/automations/:id": ["automations.delete"],
  "POST /api/agent/automations/:id/restore": ["automations.restore"],
  "POST /api/agent/automations/:id/test": ["automations.test"],
  "POST /api/agent/automations/:id/publish": ["automations.publish"],
  "PUT /api/agent/automations/:id/enabled": ["automations.enable"],
  "POST /api/agent/automations/:id/run": ["automations.run"],
  "POST /api/agent/automations/:id/runs/:run/retry": ["automations.run"],
  "POST /api/agent/automations/:id/runs/:run/undo": ["automations.undo_run"],
  "POST /api/agent/automations/:id/learning": ["automations.learn"],
  // «Pedir a Boni» and «Escribir con IA» (automations/asking.ts, AU-141, AU-39).
  "POST /api/agent/automations/:id/ask": ["automations.ask"],
  "POST /api/agent/automations/:id/runs/:run/answer": ["automations.answer"],
  "PUT /api/agent/automations/:id/pins/:step": ["automations.pin"],
  "DELETE /api/agent/automations/:id/pins/:step": ["automations.pin"],
  "POST /api/agent/automations/:id/runs/:run/pin": ["automations.pin"],
  // F16 P1: «Cerrar» on the band (automations/conversion.ts).
  "POST /api/agent/automations/conversion": ["automations.convert"],
  // «Funciones» (automations/functions.ts, AU-147).
  "POST /api/agent/automations/functions": ["automations.function"],
  "POST /api/agent/automations/functions/test": ["automations.test"],
  "PUT /api/agent/automations/functions/:fn": ["automations.function"],
  "DELETE /api/agent/automations/functions/:fn": ["automations.function"],
  "POST /api/agent/automations/functions/:fn/restore": ["automations.function"],
  // «Paquetes» (automations/packages.ts, AU-145).
  "POST /api/agent/automations/packages": ["automations.package"],
  "POST /api/agent/automations/packages/file": ["automations.package"],
  "POST /api/agent/automations/packages/preview": ["automations.package"],
  "DELETE /api/agent/automations/packages/:pack": ["automations.package"],
  "POST /api/agent/automations/packages/:pack/restore": ["automations.package"],
  // A page's chat (automations/newChat.ts, D-61) is an automation, made for its page.
  "POST /api/agent/chats": ["automations.create"],
  "PUT /api/agent/chats/:id": ["automations.publish"],
  // A page's button (buttons.ts, D-60): the action it names, as a turn of the owner's, or its automation.
  "POST /api/agent/press": [
    "entities.create",
    "entities.update",
    "entities.delete",
    "automations.run",
  ],
  // Boni Calendar: a record moved, made or deleted in the grid; a calendar of the list (calendarActions.ts).
  "POST /api/apply": ["entities.create", "entities.update", "entities.delete"],
  // «Hoy»: a task left undone, ticked or put on today; one day of a series in one record is made an event apart.
  "POST /api/data/today": ["entities.create", "entities.update"],
  // One day of a repeated event changed or deleted, with those of its series that he says (seriesEdit.ts).
  "POST /api/data/series": ["entities.create", "entities.update", "entities.delete"],
  // A stay or a trip made an event of his (docs/datos.md DT-28).
  "POST /api/observations/:series/promote": ["entities.create"],
  "POST /api/collections/add": ["calendars.add"],
  "POST /api/collections/remove": ["calendars.remove"],
  "POST /api/collections/split": ["calendars.split"],
  "POST /api/collections/done": ["schema.set_roles"],
  "POST /api/collections/color": ["calendars.color"],
  "POST /api/collections/definition": ["calendars.edit"],
  "PUT /api/collections/reminders": ["calendars.reminders"],
  // Boni's first screens (v1): a movement written from the money screen.
  "POST /api/v1/actions": ["entities.create"],
  // Ajustes «Correo» and «Extensiones» (connectorActions.ts).
  "PUT /api/mail": ["connectors.mail"],
  "POST /api/mail/check": ["connectors.mail_check"],
  "POST /api/mail/reread": ["connectors.mail_reread"],
  "PUT /api/mail/guide": ["connectors.mail_guide"],
  "POST /api/mail/review": ["connectors.mail_review"],
  "POST /api/mail/suggestion": ["connectors.mail_suggestion"],
  "POST /api/mail/propose": ["connectors.mail_propose"],
  "PUT /api/agent/extensions/:id": ["extensions.enable"],
  // A collection's tabs and its notes in the sidebar tree (dataActions.ts).
  "PUT /api/data/types/:type/row-ui": ["schema.set_view"],
  "PUT /api/data/types/:type/tree": ["schema.set_tree"],
  // Its form in the «+» (quickForm.ts, D-177).
  "PUT /api/data/types/:type/quick": ["schema.set_quick"],
  // What a collection can do (docs/clases.md §6): Calendario, Tareas, Dinero, from its page.
  "PUT /api/data/types/:type/roles": ["schema.set_roles"],
};

/**
 * The routes that are an Undo, each with the way of undoing it is (`UndoWay`, docs/sistema.md §4.1). Which actions each
 * takes back is each action's own word (`ToolDef.undo`), so a new action says it once, where it is defined. What comes
 * back from the trash comes back by the route of what the action's arguments name: a page, a column, else a record (a
 * note, a collection, an automation).
 */
const UNDO_WAY_ROUTES: Readonly<Record<string, { way: UndoWay; of?: (t: ToolDef) => boolean }>> = {
  // The run's operations, and what it changed beside the log (runUndo.ts, AgentHost.undoKept): a
  // calendar's definition, a collection's tabs or tree, the mail's settings and guide.
  "POST /api/agent/runs/:id/undo": { way: "run" },
  // Of a turn, only the records he marks («Elegir», D-195).
  "POST /api/agent/runs/:id/undo-some": { way: "run" },
  // A movement of the money screen, taken back there.
  "DELETE /api/v1/actions/:id": { way: "screen" },
  "POST /api/pages/:id/restore": { way: "trash", of: (t) => t.area === "pages" },
  "POST /api/data/rows/:id/restore": {
    way: "trash",
    of: (t) => t.area !== "pages" && !namesAField(t),
  },
  "POST /api/data/types/:type/fields/:field/restore": { way: "trash", of: namesAField },
  "POST /api/agent/proposals/:id/restore": { way: "bandeja" },
};
function namesAField(t: ToolDef): boolean {
  return Object.values(t.args).some((a) => a.role === "field");
}
/** The ways an action says it is undone (none for one that only reads, or says why there is nothing to undo). */
export const undoWays = (t: Pick<ToolDef, "undo">): readonly UndoWay[] =>
  Array.isArray(t.undo) ? t.undo : [];

/** The registry the routes and the MCP reach their actions by: what the server runs. */
export const ACTIONS: ToolRegistry = serverRegistry().freeze();

/** A route that is the Undo of actions, and the actions it takes back: computed from each action's `undo`. */
export const UNDO_ROUTES: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(UNDO_WAY_ROUTES).map(([route, w]) => [
    route,
    ACTIONS.all()
      .filter((t) => undoWays(t).includes(w.way) && (!w.of || w.of(t)))
      .map((t) => t.name),
  ]),
);

/**
 * The owner's hand on a route that changes something (docs/sistema.md §4.1, P25): each action the route runs
 * (`ROUTE_ACTIONS`) is asked of the policy engine with the origin «El dueño desde este dispositivo» before the route runs
 * it. The first decision that does not allow it, or null when the route runs. A route whose action is not registered
 * is refused (P0), so no route that changes something runs around the list.
 */
export function routeDecision(
  route: string,
  who: { trust: Trust; device: string },
  registry: ToolRegistry = ACTIONS,
): Exclude<Decision, { kind: "allow" }> | null {
  const names = Object.hasOwn(ROUTE_ACTIONS, route) ? (ROUTE_ACTIONS[route] ?? []) : [];
  for (const name of names) {
    const d = decide(
      { tool: registry.get(name), args: {}, control: null },
      { kind: "hand", trust: who.trust, device: who.device },
      { writes: 0, sensitiveReads: 0 },
    );
    if (d.kind !== "allow") return d;
  }
  return null;
}

/**
 * The routes that run their action itself (`def.run`), through `runAction` (docs/sistema.md §4.1): the route only
 * reads its body and words the answer. The policy decides each one there, with the real arguments, and not before
 * routing (never twice).
 */
export const ROUTE_RUNS: Readonly<Record<string, string>> = {
  "POST /api/collections/add": "calendars.add",
  "POST /api/collections/remove": "calendars.remove",
  "POST /api/collections/split": "calendars.split",
  "POST /api/collections/done": "schema.set_roles",
  "POST /api/collections/color": "calendars.color",
  "POST /api/collections/definition": "calendars.edit",
  "PUT /api/data/types/:type/tree": "schema.set_tree",
  "PUT /api/data/types/:type/quick": "schema.set_quick",
  "PUT /api/data/types/:type/roles": "schema.set_roles",
  "PUT /api/data/types/:type/name": "schema.rename_type",
  "PUT /api/data/types/:type/parent": "schema.move_type",
  "DELETE /api/data/types/:type": "schema.delete_type",
  "DELETE /api/data/types/:type/fields/:field": "schema.remove_field",
  "PUT /api/data/rows/:id/type": "entities.move",
  "DELETE /api/pages/:id": "pages.delete",
  "POST /api/mail/check": "connectors.mail_check",
  "POST /api/mail/review": "connectors.mail_review",
  "POST /api/mail/reread": "connectors.mail_reread",
  "POST /api/mail/propose": "connectors.mail_propose",
  "POST /api/agent/automations": "automations.create",
  "PUT /api/agent/automations/:id/draft": "automations.edit",
  "PUT /api/agent/automations/:id/layout": "automations.arrange",
  "POST /api/agent/automations/:id/duplicate": "automations.duplicate",
  "DELETE /api/agent/automations/:id": "automations.delete",
  "POST /api/agent/automations/:id/restore": "automations.restore",
  "POST /api/agent/automations/:id/test": "automations.test",
  "POST /api/agent/automations/:id/publish": "automations.publish",
  "PUT /api/agent/automations/:id/enabled": "automations.enable",
  "POST /api/agent/automations/:id/run": "automations.run",
  "POST /api/agent/automations/:id/runs/:run/retry": "automations.run",
  "POST /api/agent/automations/:id/runs/:run/undo": "automations.undo_run",
  "POST /api/agent/automations/:id/learning": "automations.learn",
  "POST /api/agent/automations/:id/ask": "automations.ask",
  "POST /api/agent/automations/:id/runs/:run/answer": "automations.answer",
  "PUT /api/agent/automations/:id/pins/:step": "automations.pin",
  "DELETE /api/agent/automations/:id/pins/:step": "automations.pin",
  "POST /api/agent/automations/:id/runs/:run/pin": "automations.pin",
  "POST /api/agent/automations/conversion": "automations.convert",
  "POST /api/agent/automations/functions": "automations.function",
  "POST /api/agent/automations/functions/test": "automations.test",
  "PUT /api/agent/automations/functions/:fn": "automations.function",
  "DELETE /api/agent/automations/functions/:fn": "automations.function",
  "POST /api/agent/automations/functions/:fn/restore": "automations.function",
  "POST /api/agent/automations/packages": "automations.package",
  "POST /api/agent/automations/packages/file": "automations.package",
  "POST /api/agent/automations/packages/preview": "automations.package",
  "DELETE /api/agent/automations/packages/:pack": "automations.package",
  "POST /api/agent/automations/packages/:pack/restore": "automations.package",
};

/**
 * The routes that change something and run their area's module after the policy decides their actions: why each is not
 * its action's `def.run` (docs/sistema.md §4.1, «La tercera parte»).
 */
export const ROUTE_MODULES: Readonly<Record<string, string>> = {
  "POST /api/pages":
    "the app shows the page before it is made: with the id it gave it (D-70) and its first blocks, which the action does not take",
  "POST /api/pages/:id/copy":
    "it makes the copy of a page and of all the pages under it in one step, which no action does",
  "PUT /api/pages/:id":
    "the editor saves the whole page at once: four actions (name, blocks, a view, a value) in one write",
  "POST /api/agent/proposals/:id/accept":
    "The owner's corrections (title, collection, «Enlazar», «Es el mismo») go with the acceptance: inbox.accept and inbox.correct in one; an automation's proposal is opened as a draft from what is stored (AU-140)",
  "POST /api/agent/runs/:id/automation":
    "it makes the draft from a turn's plan through the translator (AU-143), not from a document the app sends",
  "POST /api/agent/proposals/:id/reject":
    "what code or an assistant proposed is refused here with Boni's models off too, and what Boni learns from the «No» is noted with it",
  "POST /api/data/types":
    "the owner makes it with its name and where it goes, or from one of the sample tables (D-181), nothing else; the action is a model's whole proposal, with what goes in it and its columns, for his card",
  "POST /api/data/types/:type/fields":
    "«Duplicar» a column copies its values: schema.add_field and entities.update in one",
  "PUT /api/data/types/:type/fields/:field":
    "the table sends its options by their ids, with their colours, and takes it back by the operation it answers (the action: their names)",
  "POST /api/data/types/:type/rows":
    "a row of «Mis datos» or «Páginas» is that area's own: three actions by the collection's kind; made on the device with its id, once (DT-47)",
  "PUT /api/data/rows/:id":
    "a row's change is its area's own by the row's kind: three actions; joined with what others wrote meanwhile (DT-48)",
  "DELETE /api/data/rows/:id":
    "a row's deletion is its area's own by the row's kind: four actions; not when somebody changed it meanwhile (DT-48)",
  "POST /api/agent/chats": "a page's chat is made with Boni's own document, published and on",
  "PUT /api/agent/chats/:id":
    "a page's chat changed in its block: only what the block shows, published over the version that runs",
  "POST /api/agent/press":
    "a page's button runs what it is set to do: one of four actions, chosen by the button",
  "POST /api/observations/:series/promote":
    "the event is made as the calendar makes its own (its defaults, where a split puts it), with what the series says",
  "POST /api/data/today":
    "a task, in a calendar or in none, ticked or put on today as Boni Calendar does it, one day of a series alone (leftUndone.ts)",
  "POST /api/data/series":
    "events of a series changed or deleted as Boni Calendar does it, each record by its own values (seriesEdit.ts)",
  "POST /api/apply":
    "Boni Calendar's batch of changes, with its version: many creates, updates and deletes",
  "PUT /api/collections/reminders":
    "it also maps the event column, and takes what an app from before task 380 sends, which the action does not",
  "POST /api/v1/actions": "the money screen's movement (v1), with its own answer and Undo there",
  "PUT /api/mail":
    "it also sets the mailbox's server, user and password, which are only the owner's (A-05)",
  "PUT /api/mail/guide": "it takes the guide's every part (the action, only its instructions)",
  "POST /api/mail/suggestion":
    "it names the suggestion the owner saw, and says whether he changed it before taking it",
  "PUT /api/agent/extensions/:id":
    "by id, and switching to what it already is is fine here (the action refuses it)",
  "PUT /api/data/types/:type/row-ui":
    "the table saves all its tabs at once (the action, one tab by name)",
};

/**
 * A route names a collection and a field by id, and an action looks for whatever it is told, name or id (`called`):
 * the id of one that is there, else what no name is, so what a page still open says of one deleted meanwhile is never
 * done to another with its name.
 */
export function argNames(store: UserStore): {
  type: (id: string) => string;
  /** A field of that collection only: one of another, even with the same name, stays an id the action refuses. */
  field: (type: string | undefined, id: string) => string;
  /** The collection a calendar shows (any calendar it makes, or its definition). */
  calendarType: (id: string) => string | undefined;
  /** The one its tasks are kept in: another when it makes them in a daughter (`make.task`). */
  taskType: (id: string) => string | undefined;
} {
  const none = (id: string) => `\u0000${id}`;
  const { types } = store.schema();
  const typeOf = (id: string) => (Object.hasOwn(types, id) ? types[id] : undefined);
  const placed = (id: string) =>
    calendarDefs(store).find((p) => p.def.id === id || p.path?.some((x) => x.id === id));
  return {
    calendarType: (id) => placed(id)?.type,
    taskType: (id) => {
      const p = placed(id);
      return p?.make?.task ?? p?.type;
    },
    type: (id) => {
      const t = typeOf(id);
      return t && !t.system && !t.archived ? id : none(id);
    },
    field: (type, id) => {
      const f = type ? typeOf(type)?.fields.find((x) => x.id === id) : undefined;
      return f && !f.archived && !f.hidden ? id : none(id);
    },
  };
}

/**
 * The MCP's tools that are actions and still run the MCP's own code after the policy decides them (with the real
 * arguments, P24), not the action's `def.run`: why (docs/sistema.md §4.1, «La tercera parte»).
 */
export const MCP_MODULES: Readonly<Record<string, string>> = {
  guide:
    "it answers the owner's instructions, his collections and the tools in one, for an assistant",
  collections: "it answers each collection with what goes in it, in the MCP's own words",
  search: "it answers notes with their snippets, cut for an assistant",
  query:
    "it answers whole notes in the MCP's own shape, with how many there are (what two actions read)",
  read: "it reads a note by id or by its collection and title, with its text whole",
  origin: "it says where a note came from in the MCP's own words",
  timeline:
    "it answers his dated notes, from the same code as the action (datedRecords), together with what Boni records by itself",
  free_time:
    "not the action's hours, which count what is closed and no model reads: worked out from what this assistant may read (DT-55, freeSeen)",
  recent_changes:
    "it answers the log's operations one by one with their numbers, to ask again from one, in the MCP's own words",
  inbox: "it answers the Bandeja's cards with their day, in the MCP's own words",
  create:
    "the MCP's writer names properties by their names, makes an option that is missing and links by title, as an assistant; the core's refuses those",
  upload_file: "it receives the file's bytes and makes the note that keeps them",
  edit: "it changes a note's text by replacing a piece of it, which no action does",
  append:
    "it finds the note by id or by its collection and title, and says when the text was there already",
  set_properties:
    "the MCP's writer names properties by their names, makes an option that is missing and links by title; the core's refuses those",
  trash: "it takes the note by id or by its collection and title, and says what went",
  set_description: "it changes only a collection's description, by its name",
  create_collection:
    "it answers the properties it made and names what is wrong in one, over the same newCollection as schema.create_type",
  finanzas_import: "the money's import: many movements read from a bank's file, with their rules",
  finanzas_close: "the money's month closed: many movements updated at once",
  automations_describe:
    "it answers the catalogue, the collections and his published documents, never a draft (D-55)",
  automations_propose:
    "it leaves an inert proposal, its «Sí» lowered, that only the owner's hand accepts (AU-140, AU-144)",
  automations_test: "it tries his draft and keeps nothing, answering facts: codes and counts",
  automations_runs: "it answers runs in the MCP's own words, codes and counts and no texts",
};

/** The store as the owner's own hand reads it: all of it (the models' view hides what is closed to them). */
export function handStore(store: UserStore): ReadStore {
  return {
    schema: () => store.schema(),
    get: (id) => store.get(id),
    getMany: (ids) => ids.map((id) => store.get(id)),
    list: (type, o) => store.list(type, { deep: !!o?.deep }),
    search: (text, o) => store.search(text, o),
  };
}

/**
 * A route's one path to its action (`ROUTE_RUNS`, docs/sistema.md §4.1, P25): the policy decides it with the real
 * arguments, labelled as the owner's, and then the action itself runs, writing as the owner from his device. What it answers,
 * or the policy's refusal, or the action's error code (the route words each one as it always did).
 */
export async function runAction(
  name: string,
  args: Readonly<Record<string, unknown>>,
  hand: {
    store: UserStore;
    trust: Trust;
    device: string;
    registry?: ToolRegistry;
    zone?: string;
    once?: string;
    stopWaiting?: true;
    functions?: Readonly<Record<string, string>>;
    /** What else its area's actions run with (the mailbox's: `MailService`). */
    service?: object;
  },
): Promise<{ out: unknown } | { refused: string } | { error: string; cause?: unknown }> {
  const def = (hand.registry ?? ACTIONS).get(name);
  const typed = handLabel(hand.device);
  const vals: Record<string, Val> = {};
  for (const [k, v] of Object.entries(args)) if (v !== undefined) vals[k] = leaf(v as never, typed);
  const d = decide(
    { tool: def, args: vals, control: null },
    { kind: "hand", trust: hand.trust, device: hand.device },
    { writes: 0, sensitiveReads: 0 },
  );
  if (d.kind !== "allow" || !def) return { refused: d.rule };
  const meta = { actor: "user" as const, device: hand.device };
  // The device's trust and the account's zone go with the hand: what an action that tests something runs with.
  const service = {
    store: hand.store,
    meta,
    trust: hand.trust,
    ...(hand.zone ? { zone: hand.zone } : {}),
    ...(hand.once ? { once: hand.once } : {}),
    ...(hand.stopWaiting ? { stopWaiting: hand.stopWaiting } : {}),
    ...(hand.functions ? { functions: hand.functions } : {}),
    ...hand.service,
  };
  try {
    const out = await def.run({ store: handStore(hand.store), service } as never, vals, typed);
    return { out: plain(out) };
  } catch (e) {
    // `cause`: what its area's code answered, whole (which columns do not fit), for the route to say it as it is.
    if (e instanceof ToolError) return { error: e.code, ...(e.cause ? { cause: e.cause } : {}) };
    throw e;
  }
}

/**
 * «Solo él, en su sitio» (docs/sistema.md §4.1): what no model may do at all, not even prepared for his touch. The
 * AI may take him there («te abro su página para que la desbloquees»), never do it.
 */
export const OWNER_ONLY: Readonly<Record<string, string>> = {
  "POST /api/login": "entrar es del dueño",
  "POST /api/logout": "salir es del dueño",
  "POST /api/v1/login": "entrar es del dueño",
  "POST /api/v1/logout": "salir es del dueño",
  "GET /api/push": "sus dispositivos",
  "PUT /api/push": "sus dispositivos",
  "DELETE /api/push": "sus dispositivos",
  "DELETE /api/data/devices/:id":
    "quién sigue dentro de su cuenta: cierra la sesión de otro dispositivo (D-137)",
  "PUT /api/agent/visibility": "el nivel de todas las colecciones para la IA (D-134)",
  "PUT /api/agent/visibility/:type": "el nivel de una colección para la IA (A-04)",
  "POST /api/observations": "qué recoge Boni solo, desde el dispositivo que lo recoge (DT-23)",
  "PUT /api/observations/:series": "qué recoge Boni solo, cuánto lo guarda y quién lo ve (DT-23)",
  "PUT /api/observations/:series/place": "cómo llama él a un sitio donde ha estado",
  "POST /api/observations/:series/rows":
    "lo que recoge su dispositivo: ningún modelo lo escribe (DT-23)",
  "POST /api/observations/:series/cuts": "borra un tramo de lo que Boni recoge (DT-26)",
  "POST /api/observations/cuts/:cut/restore": "recupera un tramo que borró (DT-26)",
  "DELETE /api/observations/cuts/:cut": "borra un tramo para siempre, sin Deshacer (DT-26)",
  "PUT /api/agent/search": "si la conversación busca en internet (D-121)",
  "PUT /api/agent/webs/keys/:key": "las claves de las webs que consulta (A-05, IN-30)",
  "DELETE /api/agent/webs/keys/:key": "las claves de las webs que consulta (A-05, IN-30)",
  "PUT /api/agent/webs": "si sus automatizaciones salen a internet (IN-13)",
  "PUT /api/agent/access/:type": "quién llega a una colección y con qué nivel (DT-20)",
  "PUT /api/shares/:type/:account": "con quién comparte una colección y qué ve de ella (D-139)",
  "DELETE /api/shares/:type/:account": "con quién comparte una colección (D-139)",
  "POST /api/shared/:owner/:type/rows": "lo de otra persona: lo cambia él, no su IA (D-139)",
  "PUT /api/shared/:owner/:type/rows/:id": "lo de otra persona: lo cambia él, no su IA (D-139)",
  "DELETE /api/shared/:owner/:type/rows/:id": "lo de otra persona: lo cambia él, no su IA (D-139)",
  "POST /api/shared/:owner/:type/rows/:id/restore":
    "lo de otra persona: lo cambia él, no su IA (D-139)",
  "POST /api/data/types/:type/rules": "el nivel de una parte de una colección para la IA (A-04)",
  "PUT /api/data/rules/:id": "el nivel de una parte de una colección para la IA (A-04)",
  "DELETE /api/data/rules/:id": "el nivel de una parte de una colección para la IA (A-04)",
  "PUT /api/data/types/:type/protection": "la zona peligrosa (A-05)",
  "PUT /api/agent/models/keys/:connection": "las claves (A-05)",
  "PUT /api/agent/models/roles/:role": "qué modelos usa la IA",
  "PUT /api/agent/models/budget": "lo que la IA puede gastar (P13)",
  "PUT /api/agent/models/chat": "si el modelo del chat ve sus datos antes de contestar (D-176)",
  "PUT /api/agent/models/plan":
    "si el chat gasta los límites de su propio plan, y si mira antes de contestar (D-126, D-191)",
  "PUT /api/agent/models/chatgpt": "si el chat gasta los límites de su propio plan (D-185)",
  "POST /api/agent/models/chatgpt/begin": "su sesión en ChatGPT (D-185)",
  "POST /api/agent/models/chatgpt/finish": "su sesión en ChatGPT (D-185)",
  "POST /api/agent/models/chatgpt/leave": "su sesión en ChatGPT (D-185)",
  "POST /api/agent/models/evaluate": "gasta su presupuesto en modelos",
  // «Modelos» without uses (AU-243): a model does not choose where a text goes nor what it costs.
  "POST /api/agent/models/list": "qué modelos tiene cargados",
  "POST /api/agent/models/list/remove": "qué modelos tiene cargados",
  "PUT /api/agent/models/order": "qué modelo contesta en una etiqueta",
  "POST /api/agent/models/tags": "las etiquetas de sus modelos",
  "PUT /api/agent/models/tags/:tag": "las etiquetas de sus modelos",
  "PUT /api/agent/models/tagged": "las etiquetas de sus modelos",
  "PUT /api/agent/models/account/:kind": "qué modelo contesta por la cuenta",
  "POST /api/agent/models/list/evaluate": "gasta su presupuesto en modelos",
  "PUT /api/data/audit/settings": "la auditoría que vigila a la IA",
  "POST /api/data/server/look": "mira si hay una versión nueva del servidor (A-51)",
  "POST /api/data/server/install":
    "una versión del servidor se instala con su código de un solo uso, en Ajustes (A-05, A-51)",
  "POST /api/data/audit/undo": "deshace un cambio suyo hecho a mano",
  "POST /api/data/audit/undo-by": "deshace lo que hizo uno desde un momento, desde «Auditoría»",
  "PUT /api/data/memories/:id": "lo que Boni sabe de él lo corrige él (A-11)",
  "DELETE /api/data/memories/:id": "lo que Boni sabe de él lo quita él (A-11)",
  "PUT /api/agent/learning": "lo que Boni aprende solo (D-54)",
  "PUT /api/account/externals": "sus calendarios de fuera: su dirección es su clave (A-05)",
  "POST /api/mail/forget": "la cuenta de correo, su servidor y su contraseña (A-05)",
  // The banks: a key, a consent at his bank, and what of it becomes his money. In the chat a model
  // only prepares the card he touches to bring it in (`money.bring`, `money.line`, D-152).
  "PUT /api/agent/banks/app": "la clave con la que Boni lee sus bancos (A-05)",
  "DELETE /api/agent/banks/app": "la clave con la que Boni lee sus bancos (A-05)",
  "POST /api/agent/banks/link": "el permiso para leer un banco lo da él, en la web de su banco",
  "DELETE /api/agent/banks/:id": "el permiso para leer un banco lo quita él",
  "POST /api/agent/banks/sync": "lee sus bancos ahora: hay pocas lecturas al día",
  "PUT /api/agent/banks/alone": "lo que Boni hace solo (docs/fiabilidad.md)",
  "PUT /api/agent/banks/money": "en cuál de sus colecciones va su dinero lo elige él (D-169)",
  "PUT /api/agent/banks/accounts/:key": "qué cuentas del banco lee Boni y desde cuándo",
  "POST /api/agent/banks/enter": "lo que dio el banco pasa a ser dinero suyo cuando él lo dice",
  "POST /api/agent/banks/lines/:id": "qué movimiento es cada línea del banco lo dice él",
  "POST /api/agent/banks/undo": "deshace lo que él apuntó de sus bancos",
  "PUT /api/mail/authserv":
    "de qué servidor de correo se fía Boni para saber quién escribe un correo (AU-250): lo elige él",
  "POST /api/agent/extensions/:id/activate":
    "una versión de una extensión se acepta viendo su código, en Ajustes (P16)",
  "POST /api/agent/extensions/:id/reject":
    "una versión de una extensión se acepta viendo su código, en Ajustes (P16)",
  "POST /api/agent/extensions/:id/revert":
    "una versión de una extensión se acepta viendo su código, en Ajustes (P16)",
  "DELETE /api/pages/:id/shown/:block":
    "quita lo que una automatización mostró en un bloque: volver a pulsar su botón lo muestra otra vez (AU-134)",
  "POST /api/views": "guarda una vista que ha visto dibujada: solo su mano (D-170)",
  "POST /api/views/:id/tab": "pone una vista suya en otra colección, que ha visto dibujada (D-170)",
  "PUT /api/views/:id": "cambia una vista suya allí donde se usa, y la ha visto dibujada (D-170)",
  "DELETE /api/views/:id": "lleva una vista suya a la papelera: solo su mano (D-170)",
  "POST /api/views/:id/restore": "la trae de la papelera: solo su mano (D-170)",
  "DELETE /api/pages-trash": "vacía la papelera para siempre, sin Deshacer (D-73)",
  "DELETE /api/pages-trash/:id": "borra algo para siempre, sin Deshacer (D-73)",
  "DELETE /api/agent/conversations/:id": "lo que dijo en una conversación lo borra él",
  "POST /api/agent/conversations/:id/restore": "lo que dijo en una conversación lo recupera él",
};

/** A route that changes something and is no action: how an action is asked, confirmed or computed. */
export const NOT_ACTIONS: Readonly<Record<string, string>> = {
  "POST /api/agent/turn":
    "the conversation: how the planner is asked (a corrected message takes its turn back, as its «Deshacer»)",
  "POST /api/agent/replies":
    "how his hand asks for the answer to a mail (D-146): the policy decides `mail.reply` inside (P32), and it only leaves its card",
  "POST /api/agent/answer": "the conversation: the owner answers a question of a turn",
  "POST /api/agent/confirm": "the conversation: the owner's touch on a card",
  "POST /api/agent/decline": "the conversation: the owner's touch on a card",
  "POST /api/agent/live/:id/stop": "the conversation: «Parar» a turn",
  "POST /api/agent/requests/:id/answer": "an automation's question, answered",
  "POST /api/agent/requests/:id/dismiss": "an automation's question, set aside",
  "POST /api/pages/:id/feed":
    "what a page's blocks take from automations, computed as it opens (AU-135): each runs only to read, changes nothing",
  "POST /api/data/files": "a file's bytes from the owner's device: no model has them",
  "POST /api/data/files/upload": "a file's bytes from the owner's device: no model has them",
  "POST /api/data/files/uses": "counts the pages that show a file, changes nothing",
  "POST /api/v1/charts/preview": "computes a chart, changes nothing",
  "POST /api/data/blocks": "computes a page's numbers, changes nothing",
  "POST /api/views/calc":
    "works out a view's calculations in the code box, reads and changes nothing",
  "POST /api/data/blocks/rows": "computes the rows a number counts, changes nothing",
  "POST /api/data/named": "says what the records some titles named are called now, changes nothing",
  "POST /api/mcp": "the MCP: one more way to the actions",
  "POST /api/agent/conversations": "the conversation: a new one is where the owner asks",
  "PUT /api/agent/conversations/:id":
    "the conversation itself: its name, its pin and the model that answers in it",
  "POST /api/collections/link-column":
    "made with «Enlazar» when the owner accepts a card linked to an external event (inbox.accept, task 50)",
  "POST /api/collections/zone-column":
    "made when the owner chooses a time zone for an event in Boni Calendar, before the event is written (D-141)",
  "POST /api/data/uses":
    "how many times the app counted that each of its parts was used (D-199): nothing of the owner's changes",
  "PUT /api/data/language": "the app's own language, chosen in its «Ajustes»",
  "PUT /api/data/free":
    "the hours, days and calendars «Cuándo estás libre» works with, chosen in its own window (DT-55)",
  "PUT /api/data/left-notice":
    "whether his devices are told each day of what was left undone, and when, chosen in «Ajustes» (A-17)",
  "POST /api/data/places": "where he is now, by the name he gives it (D-179)",
  "PUT /api/data/places/:id": "another name for a place of his",
  "DELETE /api/data/places/:id": "a place of his, forgotten",
  "POST /api/data/situations":
    "a situation of his («En el coche»), made in «Ajustes» on the very device that tells of it (D-127)",
  "PUT /api/data/situations/:id":
    "that situation's name or its signs, or that it goes on or not by his hand",
  "DELETE /api/data/situations/:id": "a situation of his taken away in «Ajustes»",
  "POST /api/data/situations/signs":
    "one of his devices tells that what it noticed began or ended: what he set for then starts",
  "PUT /api/data/intention":
    "whether Boni may interrupt him, now and in each situation of his, said in «Ajustes» (D-171)",
  "PUT /api/data/calls":
    "which of his phones Boni may ring to ask him something, and within what limits, chosen in «Ajustes» (D-127)",
  "PUT /api/data/calls/trials":
    "his phone gives the logs of the calls he tried, to be looked at for a week (D-186)",
  "PUT /api/data/calls/trials/:id/sound":
    "he sends the sound of one call he tried, for an assistant of his to hear it (D-186)",
  "POST /api/data/calls/:id": "his phone says how a call goes: it rings, he takes it, it is over",
  "POST /api/data/calls/:id/answer": "an automation's question, answered aloud in a call",
  "PUT /api/account/prefs":
    "how Boni Calendar shows itself on his devices (a screen's own, docs/sistema.md §4.7)",
  // What he puts on Inicio and in his widgets (v1): saved charts of any collection (D-178), shortcuts and the widgets
  // themselves are how his screens are laid out; the AI draws a chart on a page (pages.add_block).
  "POST /api/v1/charts": "how his Inicio is laid out (v1); the AI's charts go on pages",
  "POST /api/v1/charts/restore": "how his Inicio is laid out (v1); the AI's charts go on pages",
  "PUT /api/v1/charts/order": "how his Inicio is laid out (v1); the AI's charts go on pages",
  "PUT /api/v1/charts/:id": "how his Inicio is laid out (v1); the AI's charts go on pages",
  "DELETE /api/v1/charts/:id": "how his Inicio is laid out (v1); the AI's charts go on pages",
  "POST /api/v1/shortcuts": "how his Inicio is laid out (v1)",
  "PUT /api/v1/shortcuts/order": "how his Inicio is laid out (v1)",
  "PUT /api/v1/shortcuts/:id": "how his Inicio is laid out (v1)",
  "DELETE /api/v1/shortcuts/:id": "how his Inicio is laid out (v1)",
  "POST /api/v1/widgets": "how his Inicio is laid out (v1)",
  "PUT /api/v1/widgets/:id": "how his Inicio is laid out (v1)",
  "DELETE /api/v1/widgets/:id": "how his Inicio is laid out (v1)",
};

/**
 * Each action's tool in Boni's MCP, or why it has none: the owner's touch needs his card, which an assistant cannot
 * paint; Boni's own pieces and an extension's steps run only in an automation (A-19), which the MCP proposes
 * with `automations_propose`.
 */
export const ACTION_MCP: Readonly<Record<string, string | { why: string }>> = {
  "entities.query": "query",
  "entities.get": "read",
  "entities.origin": "origin",
  "entities.dated": "timeline",
  "entities.changes": "recent_changes",
  // Not the same hours: an assistant is told only of what it may read (DT-55, `freeSeen`).
  "calendar.free": "free_time",
  "pages.read": {
    why: "no tool of the MCP reads a page: an assistant reads the rows it shows with query, and writes pages by their id",
  },
  "inbox.pending": "inbox",
  "inbox.accept": { why: "The owner's touch: his card, in his app" },
  "inbox.reject": { why: "The owner's touch: his card, in his app" },
  "turns.undo": {
    why: "The owner's touch on a turn of his own conversation (P21): an assistant's turns are its own chat's",
  },
  "server.failures": "server_failures",
  // A month closed with the bank (D-152): an assistant has the reconciliation whole, with its own report.
  "money.month": { why: "finanzas_import and finanzas_close say it to an assistant, tried dry" },
  "money.bring": {
    why: "The owner's touch: his card, in his app; an assistant has finanzas_import",
  },
  "money.line": { why: "The owner's touch: his card, in his app (P21)" },
  "money.settle": { why: "an assistant writes a movement's properties with set_properties" },
  "money.close": { why: "an assistant closes a month with finanzas_close" },
  "mail.reply": {
    why: "only the owner's own turn or hand prepares an answer, with his words, and only his touch leaves it (D-146, P24)",
  },
  "web.search": {
    why: "only the owner's own turn asks the internet, with his key and his day's limit (D-121); an assistant has its own search",
  },
  "web.read": {
    why: "only the owner's own turn has a page read, at an address he wrote (D-154); an assistant opens its own",
  },
  "entities.aggregate": "query",
  "entities.search": "search",
  "schema.describe": "collections",
  "entities.create": "create",
  "entities.update": "set_properties",
  "entities.append": "append",
  "entities.delete": "trash",
  "schema.create_type": "create_collection",
  "schema.add_field": {
    why: "an assistant gives a collection its properties when it makes it (create_collection)",
  },
  "schema.rename_type": "rename_collection",
  "schema.move_type": "move_collection",
  "schema.update_field": "change_property",
  "schema.delete_type": { why: "deleting is the owner's touch: his card, in his app" },
  "schema.remove_field": { why: "deleting is the owner's touch: his card, in his app" },
  "entities.move": "move_note",
  "files.read": {
    why: "a file the owner drops is read in his own turn, from his screen (P23): an assistant has no screen of his",
  },
  "screen.open": {
    why: "The owner's screen is his app's: an assistant has its own chat, not his screen (P22)",
  },
  "screen.scroll": {
    why: "The owner's screen is his app's: an assistant has its own chat, not his screen (P22)",
  },
  "screen.highlight": {
    why: "The owner's screen is his app's: an assistant has its own chat, not his screen (P22)",
  },
  "screen.draft_view": {
    why: "it is shown in the owner's conversation and saved by his hand (P22, D-170); an assistant uses the ones he has with set_view and pages_set_view",
  },
  "views.list": "views_list",
  "screen.filter": {
    why: "The owner's screen is his app's: an assistant has its own chat, not his screen (P22)",
  },
  "inbox.correct": { why: "The owner's touch: his card, in his app (P21)" },
  "memory.save": { why: "an assistant writes the owner's instructions with edit (guide)" },
  notify: { why: "Boni tells the owner; an assistant answers in its own chat" },
  "pages.create": "pages_create",
  "pages.add_block": "pages_add_block",
  "pages.change_block": "pages_change_block",
  "pages.move_block": "pages_move_block",
  "pages.remove_block": "pages_remove_block",
  "pages.set_view": "pages_set_view",
  "pages.set_value": "pages_set_value",
  "pages.figures": {
    why: "a page's numbers are its chat's to read in the owner's turn; an assistant counts the same rows with query",
  },
  "pages.update": "pages_update",
  "pages.delete": { why: "deleting is the owner's touch: his card, in his app" },
  "calendars.list": "calendars",
  "calendars.add": "calendars_add",
  "calendars.remove": { why: "taking a calendar away is the owner's card, in his app (P5)" },
  "calendars.split": "calendars_split",
  "calendars.color": "calendars_color",
  "calendars.edit": {
    why: "a calendar's properties are arranged on its screen; an assistant changes the collection's own with change_property",
  },
  "calendars.reminders": "calendars_reminders",
  "automations.read": "automations_describe",
  "automations.test": "automations_test",
  "automations.create": "automations_propose",
  "automations.edit": "automations_propose",
  "automations.arrange": { why: NOT_IN_MCP },
  "automations.duplicate": { why: NOT_IN_MCP },
  "automations.delete": { why: NOT_IN_MCP },
  "automations.restore": { why: NOT_IN_MCP },
  "automations.publish": { why: NOT_IN_MCP },
  "automations.enable": { why: NOT_IN_MCP },
  "automations.run": { why: NOT_IN_MCP },
  "automations.undo_run": { why: NOT_IN_MCP },
  "automations.learn": { why: NOT_IN_MCP },
  "automations.answer": { why: NOT_IN_MCP },
  "automations.pin": { why: NOT_IN_MCP },
  "automations.convert": { why: NOT_IN_MCP },
  "automations.function": { why: NOT_IN_MCP },
  "automations.ask": { why: NOT_IN_MCP },
  "automations.package": { why: NOT_IN_MCP },
  "automations.accept_run": {
    why: "The owner's touch: a run's proposal is his card in the Bandeja, accepted from a personal device (AU-193)",
  },
  "records.take_other": {
    why: "The owner's touch: two values for one field are his card in the Bandeja, accepted from a personal device (DT-16)",
  },
  "records.drop_anyway": {
    why: "The owner's touch: what he deleted without network and somebody changed is his card in the Bandeja (DT-48)",
  },
  "records.follow_invitation": {
    why: "The owner's touch: an event moved or called off by its invitation is his card in the Bandeja, accepted from a personal device (D-101)",
  },
  "schema.set_view": "collection_view",
  "schema.set_tree": "notes_in_tree",
  "schema.set_quick": "quick_form",
  "schema.set_roles": "set_roles",
  "connectors.mail_view": { why: "an assistant reads the mail Boni brought with query" },
  "connectors.mail": { why: "The owner's touch: his card, in his app (P21)" },
  "connectors.mail_guide": { why: "The owner's touch: his card, in his app (P21)" },
  "connectors.mail_suggestion": { why: "The owner's touch: his card, in his app (P21)" },
  "connectors.mail_check": {
    why: "Boni brings the mail every few minutes; an assistant reads it with query",
  },
  "connectors.mail_propose": {
    why: "Boni's own models read mail for the Bandeja, on its budget, from the owner's turn",
  },
  "connectors.mail_reread": {
    why: "Boni's own models read mail again on its budget: his card, in his app",
  },
  "connectors.mail_review": { why: "Boni's own reviewer, on its budget, from the owner's turn" },
  "extensions.enable": { why: "The owner's touch: his card, in his app (P21)" },
};
/** The areas whose actions run only inside an automation (A-19): their control is «Añadir paso», and no MCP tool. */
export const FLOW_ONLY_AREAS: readonly string[] = ["boni", "extensions"];
/**
 * Whether an action runs only inside an automation: Boni's pieces and an extension's steps. The owner's touch on an
 * extension (switching it on or off) is his, in Ajustes, not a step; and what Boni says of itself is read from his chat.
 */
export const flowOnly = (t: Pick<ToolDef, "area" | "effect">): boolean =>
  FLOW_ONLY_AREAS.includes(t.area) &&
  t.effect !== "touch" &&
  !(t.area === "boni" && t.effect === "read");
