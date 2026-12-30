/**
 * The actions of «Automatizaciones» that F14b makes real (docs/automatizaciones.md §7, AU-168; routes.ts in
 * this folder): reading an automation (its view, a page of its last test's rows, the sample its expressions preview
 * with), making it, keeping its draft and where its boxes are (C2), duplicating, deleting and restoring it, and
 * «Probar» (E). Each runs the function of service.ts its route names. They run only by the owner's hand: the routes reach
 * them through `runAction`, which gives the service `{ store, meta, trust, zone }` with the actor «user»; a turn, a
 * flow or the MCP has no service «automations» in F14b (agent.ts gives none), so the action answers `not-available`
 * there: neither a row nor a count. What a model may read or propose of an automation arrives with F16 and F19.
 */

import {
  codeLabel,
  leaf,
  plain,
  ToolError,
  type ToolRegistry,
  type Trust,
  type Val,
} from "@boni/agent";
import type { Cell } from "@boni/automations";
import type { UserStore } from "@boni/store";
import { askBoni } from "./asking.ts";
import { closeBand, conversionList, convertAgain } from "./conversion.ts";
import { functionsView, keepFunction, setFunctionDeleted, testFunction } from "./functions.ts";
import {
  declineSuggestion,
  learningKey,
  learningOf,
  repause,
  undecline,
  unpause,
} from "./learning.ts";
import { exportPackage } from "./packageExport.ts";
import {
  installPackage,
  packagesView,
  previewPackage,
  removePackage,
  restorePackage,
} from "./packages.ts";
import { pagesAndAutomations } from "./pages.ts";
import { publish, publishView, setEnabled, versionOf, versionsOf } from "./publish.ts";
import { dropInstructions, pendingSuggestion, takeInstructions } from "./review.ts";
import {
  ASK_ACTIONS,
  AUTOMATION_ACTIONS,
  CONVERSION_ACTIONS,
  FUNCTION_ACTIONS,
  PACKAGE_ACTIONS,
  PUBLISH_ACTIONS,
  RUN_ACTIONS,
} from "./routes.ts";
import {
  answerRun,
  askGivenOf,
  pinFromRun,
  pinStep,
  retryRun,
  runAsked,
  runAsks,
  runRows,
  runsOf,
  runView,
  startRun,
  undoAutomationRun,
  unpinStep,
} from "./runs.ts";
import {
  automationOf,
  automationView,
  createAutomation,
  duplicateAutomation,
  type Hand,
  keepDraft,
  placeSteps,
  previewExpression,
  ROWS_PAGE,
  type ServiceError,
  setDeleted,
  type TestRequest,
  testAutomation,
  testLater,
  testRows,
  testSample,
  testSoon,
  withTitles,
} from "./service.ts";

/** What `runAction` gives an action of the owner's hand: his device's trust and the account's zone too. */
interface HandService {
  store: UserStore;
  meta: { actor: "user"; device: string };
  trust?: Trust;
  zone?: string;
  /** The app's word for a start or a first draft (once.ts): the route's, never an argument a model or the MCP could see. */
  once?: string;
  /** «Cancelar la espera» of «Ejecuciones», over the undo's route: the route's too, so the planner is sent nothing new. */
  stopWaiting?: true;
  /** The functions «Publicar» showed (publish.ts): the publish route's, for the same reason. */
  functions?: Readonly<Record<string, string>>;
}
const handOf = (s: unknown): HandService => {
  const x = s as Partial<HandService> | null | undefined;
  if (!x || typeof x !== "object" || !x.store || x.meta?.actor !== "user")
    throw new ToolError("not-available");
  return x as HandService;
};
const hand = (s: HandService): Hand => ({
  device: s.meta.device,
  now: Date.now(),
  ...(s.trust ? { trust: s.trust } : {}),
});
const code = codeLabel("automations");
const idOf = (v: Val | undefined): string => {
  const x = v ? plain(v) : null;
  if (typeof x !== "string" || !x) throw new ToolError("bad-argument");
  return x;
};
/** The service's answer, or its error as the action's code (the route words it). */
function answer<T>(r: T | ServiceError): T {
  if (r && typeof r === "object" && "error" in r && Object.keys(r).length === 1)
    throw new ToolError((r as ServiceError).error);
  return r as T;
}
/**
 * A waiting run says until when it waits (AU-203: «Esperando respuesta · hasta mañana a las 9:40»): the earliest
 * limit of its questions, read from its wait by its id. Only the runs that wait, at most a page of them.
 */
function withUntil<R extends { id: string; state: string }>(
  store: UserStore,
  r: R,
): R & { until?: number } {
  if (r.state !== "waiting") return r;
  const w = store.journal.automationWait(r.id);
  return w ? { ...r, until: w.until } : r;
}
const textOf = (v: Val | undefined): string | undefined => {
  const x = v ? plain(v) : undefined;
  if (x === undefined || x === null) return undefined;
  if (typeof x !== "string") throw new ToolError("bad-argument");
  return x;
};
const id = {
  role: "option" as const,
  required: true,
  describe: "the automation's id",
};
/** The zone «hoy» is in when the hand brings none: the server's default (agent.ts `tz`). */
const DEFAULT_ZONE = "Europe/Madrid";
const undoOf = (name: string) => ({
  none:
    (
      AUTOMATION_ACTIONS[name] ??
      PUBLISH_ACTIONS[name] ??
      RUN_ACTIONS[name] ??
      CONVERSION_ACTIONS[name] ??
      FUNCTION_ACTIONS[name] ??
      ASK_ACTIONS[name] ??
      PACKAGE_ACTIONS[name]
    )?.undo ?? "",
});
/** A version's number, given as text in a query or as a number in a body; absent is undefined. */
const numberOf = (v: Val | undefined): number | undefined => {
  const x = v ? plain(v) : undefined;
  if (x === undefined || x === null || x === "") return undefined;
  const n = typeof x === "string" ? Number(x) : x;
  if (typeof n !== "number" || !Number.isInteger(n)) throw new ToolError("bad-argument");
  return n;
};

/** The automations' actions of C1, C2 and E, added to a registry. */
export function withAutomationActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.read",
    icon: "Eye",
    effect: "read",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.read"),
    title: "Abrir automatización",
    describe:
      "Open one of the owner's automations in its editor: its draft, where its boxes are and its last tests; with part rows, a page of a step's last test (step, side in or out, name of the input or output, offset); with part sample, what a step's expressions preview with (step); with part preview, what one expression is worth with one row of its last test (step, param, row, and expr: the text being typed); with part publish, what «Publicar» shows for the draft or, with version, for that version's document; with part versions, its versions without their documents; with part version, one version (version); with part runs, a page of its runs, 50 at a time, the newest first (filter all, failed or tests; before, the last run of the page before); with part run, one run (run); with part runRows, a page of one of a run's steps' rows (run, step, side, name, offset); with part asked, a page of what a run asked, as its card in the inbox shows it (run, offset); with part learning, the cells of its published version with their counts, pauses and suggestions; with part conversion (any id), every flow the conversion reached with «Lo que cambia», its runs since and how many failed, and whether the band was closed; with part pages (any id), the automations a page's button may start and the buttons of his pages that name each; with part functions (any id), his saved functions and the automations that call each; with part packages (any id), the packages installed",
    args: {
      id,
      part: {
        role: "option",
        describe:
          "view (the default), rows, sample, preview, publish, versions, version, runs, run, runRows, asked, learning, conversion, pages, functions or packages",
      },
      run: { role: "option", describe: "run, runRows and asked: the run's id" },
      filter: { role: "option", describe: "runs: all (the default), failed or tests" },
      before: { role: "option", describe: "runs: the id of the last run of the page before" },
      version: { role: "option", describe: "publish and version: a version's number" },
      step: { role: "option", describe: "rows, sample and preview: the step's id" },
      // The editor's alone, as `later` below: neither is told to the planner, whose tests take as long as they take.
      test: {
        role: "option",
        acceptedOnly: true,
        describe:
          "part test, the answer of a test that was answered running: the id it was answered with",
      },
      side: { role: "option", describe: "rows: in or out" },
      name: { role: "option", describe: "rows: the input's or output's name" },
      offset: { role: "option", describe: "rows, runRows and asked: the first row, from 0" },
      param: { role: "option", describe: "preview: the path to the value in the step" },
      row: { role: "option", describe: "preview: which row of the step's input, from 0" },
      expr: { role: "definition", describe: "preview: the expression as it is being typed" },
    },
    async run(c, a) {
      const s = handOf(c.service);
      const automation = idOf(a.id);
      const part = textOf(a.part) ?? "view";
      // What connects his pages and the automations (pages.ts, F17): the ones a button may start, the buttons of each.
      if (part === "pages")
        return leaf(pagesAndAutomations(s.store, s.trust === "personal") as never, code);
      if (part === "functions") return leaf(functionsView(s.store) as never, code);
      if (part === "packages") return leaf(packagesView(s.store) as never, code);
      if (part === "conversion") return leaf(conversionList(s.store) as never, code);
      if (part === "view") return leaf(answer(automationView(s.store, automation)) as never, code);
      if (part === "publish")
        return leaf(answer(publishView(s.store, automation, numberOf(a.version))) as never, code);
      if (part === "versions") return leaf(answer(versionsOf(s.store, automation)) as never, code);
      if (part === "version") {
        const n = numberOf(a.version);
        if (n === undefined) throw new ToolError("bad-argument");
        return leaf(answer(versionOf(s.store, automation, n)) as never, code);
      }
      if (part === "runs") {
        const before = textOf(a.before);
        const page = answer(
          runsOf(s.store, automation, {
            filter: textOf(a.filter) ?? "all",
            ...(before ? { before } : {}),
          }),
        );
        return leaf({ ...page, runs: page.runs.map((r) => withUntil(s.store, r)) } as never, code);
      }
      if (part === "run") {
        const view = answer(runView(s.store, automation, textOf(a.run) ?? ""));
        // The questions it waits for, answered from the run (AU-247), and whether this device answers them.
        const asks = runAsks(s.store, view.run.id, s.trust ?? "ambient");
        return leaf(
          { ...view, run: withUntil(s.store, view.run), ...(asks.length ? { asks } : {}) } as never,
          code,
        );
      }
      if (part === "runRows") {
        const offset = a.offset ? plain(a.offset) : 0;
        if (typeof offset !== "number") throw new ToolError("bad-argument");
        const at = {
          step: textOf(a.step) ?? "",
          side: textOf(a.side) ?? "",
          name: textOf(a.name) ?? "",
          offset,
        };
        const page = answer(runRows(s.store, automation, textOf(a.run) ?? "", at));
        return leaf(withTitles(s.store, page) as never, code);
      }
      if (part === "asked") {
        const offset = a.offset ? plain(a.offset) : 0;
        if (typeof offset !== "number") throw new ToolError("bad-argument");
        return leaf(
          answer(runAsked(s.store, automation, textOf(a.run) ?? "", offset)) as never,
          code,
        );
      }
      // The cells of its published version with their counts, pauses and suggestions (AU-208 to AU-210).
      if (part === "learning")
        return leaf(answer({ cells: learningOf(s.store, automation) }) as never, code);
      if (part === "test")
        return leaf(
          answer(await testLater(s.store, automation, textOf(a.test) ?? "")) as never,
          code,
        );
      const step = textOf(a.step);
      if (!step) throw new ToolError("bad-argument");
      if (part === "sample")
        return leaf(answer(testSample(s.store, automation, step)) as never, code);
      if (part === "preview") {
        const row = a.row ? plain(a.row) : 0;
        const expr = textOf(a.expr);
        if (typeof row !== "number") throw new ToolError("bad-argument");
        const request = {
          step,
          param: textOf(a.param) ?? "",
          row,
          ...(expr !== undefined ? { expr } : {}),
        };
        const r = await previewExpression(s.store, automation, request, {
          ...hand(s),
          zone: s.zone ?? DEFAULT_ZONE,
        });
        return leaf(answer(r) as never, code);
      }
      if (part !== "rows") throw new ToolError("bad-argument");
      const side = textOf(a.side);
      const offset = a.offset ? plain(a.offset) : 0;
      if ((side !== "in" && side !== "out") || typeof offset !== "number")
        throw new ToolError("bad-argument");
      const at = { step, side, name: textOf(a.name) ?? "", offset, limit: ROWS_PAGE } as const;
      return leaf(withTitles(s.store, answer(testRows(s.store, automation, at))) as never, code);
    },
  });
  r.register({
    name: "automations.test",
    icon: "Play",
    effect: "read",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.test"),
    title: "Probar automatización",
    describe:
      "Test an automation's draft from a trigger with the fields the owner typed, or only one step (and what it lacks): it reads and computes for real and writes in no collection; it keeps each step's last test. With fn, a saved function of «Funciones» as its screen has it, with its own tests",
    args: {
      id,
      trigger: { role: "option", describe: "the trigger's step id it starts in" },
      fields: { role: "definition", describe: "what that trigger asks, by field key" },
      fn: { role: "definition", describe: "the function, whole, with its tests (any id)" },
      step: { role: "option", describe: "«Probar paso»: only that step's id" },
      later: {
        role: "option",
        acceptedOnly: true,
        describe:
          "true: one that takes long is answered running, with its id, and its answer is asked for (automations.read, part test)",
      },
      answers: {
        role: "definition",
        describe:
          "the answers to the test that waits, by «Preguntar» step id: what its panel gave (AU-203)",
      },
    },
    async run(c, a) {
      const s = handOf(c.service);
      if (a.fn)
        return leaf(answer(await testFunction(s.store, plain(a.fn), runHand(s))) as never, code);
      const fields = a.fields ? plain(a.fields) : null;
      const step = textOf(a.step);
      const answers = a.answers ? plain(a.answers) : undefined;
      const request = {
        trigger: textOf(a.trigger) ?? "",
        fields: fields as Record<string, Cell>,
        ...(step !== undefined ? { step } : {}),
        ...(answers !== undefined ? { answers: answers as TestRequest["answers"] } : {}),
      };
      // A hand that does not say its device's trust is not one `runAction` gave: nothing runs.
      if (!s.trust) throw new ToolError("not-available");
      const testing = testAutomation(s.store, idOf(a.id), request, {
        ...hand(s),
        trust: s.trust,
        zone: s.zone ?? DEFAULT_ZONE,
      });
      // An app of before task 347 does not ask again: it gets the whole answer, however long it takes.
      const later = a.later !== undefined && plain(a.later) === true;
      const r = await (later ? testSoon(s.store, idOf(a.id), testing) : testing);
      return leaf(answer(r) as never, code);
    },
  });
  r.register({
    name: "automations.create",
    icon: "SquarePlus",
    // A proposal outside the owner's hand (AU-140, P19): a turn and the MCP propose it, his «Abrir borrador» keeps it.
    effect: "flow_save",
    area: "flows",
    // No `service`: a flow_save call of the agent gets none (tools.ts), and his hand's `runAction` gives it.
    undo: undoOf("automations.create"),
    title: "Proponer automatización",
    describe:
      'Propose a new automation for the user, something that runs on its own trigger or by hand: it waits as a card until he opens it as a draft, never on. name: a few words; trigger: {"lit": {"manual": true, "inputs": [{"name": "..."}]}} (by hand, with a form) or {"lit": {"schedule": {"every": "day" | "week" | "hour", "at": "HH:MM", "day": 0-6}}}; plan: {"lit": {"version": 1, "steps": [...]}} in this same plan language, its form\'s names and $today (on a schedule) as refs',
    args: {
      automation: {
        role: "definition",
        describe: "the whole automation, in the format (his hand)",
      },
      name: { role: "content", describe: "its name, in a few words" },
      trigger: { role: "definition", describe: "what starts it" },
      plan: { role: "definition", describe: "what it does, in the plan language" },
      page: { role: "option", describe: "the id of the page it is made from (his hand)" },
    },
    // Run only by his hand's route (`runAction` gives it the service): a turn's or the MCP's call stays a proposal,
    // which `acceptAutomationProposal` takes from the Bandeja (a flow_save call carries no service: never run here).
    run(c, a) {
      const s = handOf((c as { service?: unknown }).service);
      const doc = a.automation ? plain(a.automation) : null;
      // Sent again with its word, it is the one it made, however long ago; deleted since, it is not made again.
      const id = automationOf(s.once);
      if (id && s.store.journal.automation(id))
        return leaf(answer(automationView(s.store, id)) as never, code);
      const of = id ? { id } : undefined;
      return leaf(
        answer(createAutomation(s.store, doc, hand(s), textOf(a.page), of)) as never,
        code,
      );
    },
  });
  r.register({
    name: "automations.edit",
    icon: "PencilLine",
    // A proposal outside the owner's hand (AU-140, P19): over his draft of now, «Caducada» once it changes.
    effect: "flow_save",
    area: "flows",
    // No `service`: a flow_save call of the agent gets none (tools.ts), and his hand's `runAction` gives it.
    undo: undoOf("automations.edit"),
    title: "Proponer un cambio de automatización",
    describe:
      'Propose a change of one of the user\'s automations (id: one of "flows"): name, trigger and plan as automations.create, the whole of it as it should be; it waits as a card until he opens it in his draft, never published',
    args: {
      id,
      automation: {
        role: "definition",
        describe: "the whole automation, in the format (his hand)",
      },
      name: { role: "content", describe: "its name, in a few words" },
      trigger: { role: "definition", describe: "what starts it" },
      plan: { role: "definition", describe: "what it does, in the plan language" },
      rev: {
        role: "option",
        describe: "the draft's rev it was made over (set by the code): a newer draft refuses it",
      },
    },
    run(c, a) {
      const s = handOf((c as { service?: unknown }).service);
      const doc = a.automation ? plain(a.automation) : null;
      const over = numberOf(a.rev);
      return leaf(answer(keepDraft(s.store, idOf(a.id), doc, hand(s), over)) as never, code);
    },
  });
  r.register({
    name: "automations.arrange",
    icon: "LayoutGrid",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.arrange"),
    title: "Ordenar automatización",
    describe:
      "Keep where an automation's boxes are: each step named with its place; the draft and its tests do not change",
    args: {
      id,
      places: { role: "definition", required: true, describe: "the boxes: [{step, x, y}]" },
    },
    run(c, a) {
      const s = handOf(c.service);
      const places = a.places ? plain(a.places) : null;
      return leaf(answer(placeSteps(s.store, idOf(a.id), places as never)) as never, code);
    },
  });
  r.register({
    name: "automations.duplicate",
    icon: "Copy",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.duplicate"),
    title: "Duplicar automatización",
    describe:
      "Make a copy of an automation with the name given, its steps, arrows and places, and no tests",
    args: { id, name: { role: "content", required: true, describe: "the copy's name" } },
    run(c, a) {
      const s = handOf(c.service);
      const name = a.name ? plain(a.name) : null;
      if (typeof name !== "string") throw new ToolError("bad-argument");
      return leaf(answer(duplicateAutomation(s.store, idOf(a.id), name, hand(s))) as never, code);
    },
  });
  r.register({
    name: "automations.delete",
    icon: "Trash",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.delete"),
    title: "Eliminar automatización",
    describe:
      "Take an automation out of the list, with everything it had; automations.restore brings it back",
    args: { id },
    run(c, a) {
      const s = handOf(c.service);
      return leaf(answer(setDeleted(s.store, idOf(a.id), true)), code);
    },
  });
  r.register({
    name: "automations.restore",
    icon: "RotateCcw",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.restore"),
    title: "Restaurar automatización",
    describe: "Bring back an automation «Eliminar» took out of the list",
    args: { id },
    run(c, a) {
      const s = handOf(c.service);
      return leaf(answer(setDeleted(s.store, idOf(a.id), false)), code);
    },
  });
  return r;
}

/**
 * «Publicar» and «Volver a esta» (one action: with `version`, that version's document) and the switch (F14d S1:
 * AU-95, AU-98, AU-194). The owner's touch, from a personal device only (decision 13). Not in the registry yet: the
 * repo's checks want each registered action's control in the app (actions.test.ts), and the screen that has them is
 * P1's (pantalla 10, «Versiones», the switch). P1 calls this beside `withAutomationActions` and adds the routes of
 * `PUBLISH_ROUTES` to `ROUTES`, `ROUTE_RUNS` and http.ts with the controls, in one PR.
 */
export function withPublishActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.publish",
    icon: "Upload",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.publish"),
    title: "Publicar automatización",
    describe:
      "Publish an automation's draft as its next version, the one that runs (rev: the draft's rev the screen showed); with version, publish that old version's document again as a new one, leaving the draft as it is",
    args: {
      id,
      rev: { role: "option", describe: "the draft's rev the screen showed" },
      version: { role: "option", describe: "«Volver a esta»: the old version's number" },
    },
    run(c, a) {
      const s = handOf(c.service);
      if (!s.trust) throw new ToolError("not-available");
      const rev = numberOf(a.rev);
      const version = numberOf(a.version);
      const r = publish(
        s.store,
        idOf(a.id),
        {
          ...(rev !== undefined ? { rev } : {}),
          ...(version !== undefined ? { version } : {}),
          ...(s.functions ? { functions: s.functions } : {}),
        },
        { ...hand(s), trust: s.trust },
      );
      return leaf(answer(r) as never, code);
    },
  });
  r.register({
    name: "automations.enable",
    icon: "Power",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.enable"),
    title: "Encender o apagar automatización",
    describe:
      "Turn a published automation on or off (enabled): off, no run starts for real; turning it on runs nothing that was due",
    args: { id, enabled: { role: "option", required: true, describe: "true on, false off" } },
    run(c, a) {
      const s = handOf(c.service);
      if (!s.trust) throw new ToolError("not-available");
      const on = a.enabled ? plain(a.enabled) : null;
      if (typeof on !== "boolean") throw new ToolError("bad-argument");
      return leaf(
        answer(setEnabled(s.store, idOf(a.id), on, { ...hand(s), trust: s.trust })) as never,
        code,
      );
    },
  });
  return r;
}

/**
 * «Volver al formato anterior» and «Convertir otra vez» (decision 21), and «Cerrar» on the conversion's band (F16 P1,
 * AU-225; conversion.ts). The owner's touch, from a personal device only (decision 13): neither way sets a «Sí».
 */
export function withConversionActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.convert",
    icon: "Undo2",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.convert"),
    title: "Volver al formato anterior o a la automatización",
    describe:
      "do back: a converted flow runs again as it was and its automation is off; do again: back to its automation, on from now; do close (no id): the conversion's band is not shown again",
    args: {
      id: { role: "option", describe: "the automation's id (back and again)" },
      do: { role: "option", required: true, describe: "back, again or close" },
    },
    run(c, a) {
      const s = handOf(c.service);
      if (!s.trust) throw new ToolError("not-available");
      const step = textOf(a.do);
      if (step === "close")
        return leaf(closeBand(s.store, { ...hand(s), trust: s.trust }) as never, code);
      if (step !== "back" && step !== "again") throw new ToolError("bad-argument");
      return leaf(
        answer(convertAgain(s.store, idOf(a.id), step, { ...hand(s), trust: s.trust })) as never,
        code,
      );
    },
  });
  return r;
}

/** «Funciones» (AU-147; functions.ts): the owner's touch, from a personal device only. */
export function withFunctionActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.function",
    icon: "Code",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.function"),
    title: "Guardar o eliminar función de automatización",
    describe:
      "Save, delete or bring back one of the owner's saved functions, the code with a name his automations call",
    args: {
      do: { role: "option", required: true, describe: "save, delete or restore" },
      id: { role: "option", describe: "its id; none: a new one" },
      rev: { role: "option", describe: "save: the rev its screen showed" },
      fn: { role: "definition", describe: "save: the whole function" },
    },
    run(c, a) {
      const s = handOf(c.service);
      const h = runHand(s);
      const what = textOf(a.do);
      if (what === "save") {
        const fn = textOf(a.id);
        const rev = numberOf(a.rev);
        const request = {
          fn: a.fn ? plain(a.fn) : null,
          ...(fn !== undefined ? { id: fn } : {}),
          ...(rev !== undefined ? { rev } : {}),
        };
        return leaf(answer(keepFunction(s.store, request, h)) as never, code);
      }
      if (what !== "delete" && what !== "restore") throw new ToolError("bad-argument");
      return leaf(
        answer(setFunctionDeleted(s.store, idOf(a.id), what === "delete", h)) as never,
        code,
      );
    },
  });
  return r;
}

/** «Pedir a Boni» and «Escribir con IA» (AU-141, AU-39; asking.ts): the owner's touch, from a personal device only. */
export function withAskActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.ask",
    icon: "Sparkles",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.ask"),
    title: "Pedir un cambio de una automatización",
    describe:
      "Inside the automations' editor: ask a model for a change of the open draft, or for one code; it only proposes",
    args: {
      id: { role: "option", required: true, describe: "the automation's id" },
      what: { role: "option", required: true, describe: "change or code" },
      rev: { role: "option", required: true, describe: "the draft's rev its screen shows" },
      text: { role: "definition", required: true, describe: "what he wants" },
      step: { role: "option", describe: "code: the step's id" },
      param: { role: "option", describe: "code: the parameter of an expression" },
    },
    async run(c, a) {
      const s = handOf(c.service);
      if (!s.trust) throw new ToolError("not-available");
      const what = textOf(a.what);
      const step = textOf(a.step);
      if (what !== "change" && (what !== "code" || !step)) throw new ToolError("bad-argument");
      const said = { rev: numberOf(a.rev), text: textOf(a.text) };
      const r = await askBoni(
        s.store,
        idOf(a.id),
        what === "change"
          ? { ...said, what }
          : { ...said, what: "code", step: step as string, param: textOf(a.param) },
        { now: Date.now(), zone: s.zone ?? DEFAULT_ZONE, trust: s.trust },
      );
      return leaf(answer(r) as never, code);
    },
  });
  return r;
}

/** A list of an action's argument, each read by `one`; anything else in it is a bad argument. */
function listOf<X>(v: Val | undefined, one: (x: unknown) => X | null): X[] {
  const x = v ? plain(v) : [];
  if (!Array.isArray(x)) throw new ToolError("bad-argument");
  return x.map((y) => {
    const made = one(y);
    if (made === null) throw new ToolError("bad-argument");
    return made;
  });
}
const wordOf = (x: unknown) => (typeof x === "string" ? x : null);

/** «Paquetes» (AU-145; packages.ts, packageExport.ts): the owner's touch, from a personal device only. */
export function withPackageActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.package",
    icon: "Package",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.package"),
    title: "Crear, instalar o quitar paquete de automatización",
    describe:
      "Make a file of the owner's automations and pages with what they need, look at one, install it, take an installed one away or bring it back",
    args: {
      do: { role: "option", required: true, describe: "file, preview, install, remove or restore" },
      id: { role: "option", describe: "remove and restore: the package's id" },
      name: { role: "definition", describe: "file: its name" },
      about: { role: "definition", describe: "file: what it is for" },
      automations: { role: "definition", describe: "file: [{ id, template? }]" },
      pages: { role: "definition", describe: "file: the pages' ids" },
      text: { role: "definition", describe: "preview and install: the file's text" },
      choose: {
        role: "definition",
        describe:
          "preview and install: the ids of its collections he wants new although his would do",
      },
      seen: { role: "option", describe: "install: what the preview was signed with" },
    },
    run(c, a) {
      const s = handOf(c.service);
      const h = runHand(s);
      const what = textOf(a.do);
      const out = <R>(r: R | ServiceError) => leaf(answer(r) as never, code);
      if (what === "file")
        return out(
          exportPackage(
            s.store,
            {
              name: textOf(a.name) ?? "",
              about: textOf(a.about) ?? "",
              automations: listOf(a.automations, (x) => {
                const o = x as { id?: unknown; template?: unknown } | null;
                return typeof o?.id === "string"
                  ? { id: o.id, template: o.template === true }
                  : null;
              }),
              pages: listOf(a.pages, wordOf),
            },
            h,
          ),
        );
      const file = { text: textOf(a.text), choose: listOf(a.choose, wordOf) };
      if (what === "preview") return out(previewPackage(s.store, file, h));
      if (what === "install")
        return out(installPackage(s.store, { ...file, seen: textOf(a.seen) }, h));
      if (what === "remove") return out(removePackage(s.store, idOf(a.id), h));
      if (what === "restore") return out(restorePackage(s.store, idOf(a.id), h));
      throw new ToolError("bad-argument");
    },
  });
  return r;
}

/** His answers to a pause or a suggestion of a cell (AU-209, AU-210), each with what takes it back. */
const CELL_ACTS = {
  unpause: { run: unpause, undo: "repause" },
  decline: { run: declineSuggestion, undo: "undecline" },
  repause: { run: repause, undo: null },
  undecline: { run: undecline, undo: null },
} as const;
type CellAct = keyof typeof CELL_ACTS;

/** The hand of a run's touch: his device's trust, which `runAction` gives, and his zone. */
const runHand = (s: HandService) => {
  if (!s.trust) throw new ToolError("not-available");
  return { ...hand(s), trust: s.trust, zone: s.zone ?? DEFAULT_ZONE };
};

/**
 * «Ejecutar» and «Reintentar», «Deshacer lo que hizo», «Fijar» and «Abrir en el editor con estos datos» (F14d S2:
 * AU-97, AU-18, AU-100, AU-93; runs.ts). The owner's touch, from a personal device only (decision 13). Registered
 * beside `withAutomationActions` (actions.ts), each with its control in the app: «Ejecuciones» and «Fijar» (P2).
 */
export function withRunActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "automations.run",
    icon: "Play",
    // By his hand, as he presses it (P25); in a turn, one that lets the assistant, on his card (P8, AU-142).
    effect: "flow",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.run"),
    title: "Ejecutar automatización",
    describe:
      "Run one of the owner's automations, its published version, for real: id and fields, in a turn only one of «automations» that lets the assistant; he confirms it, and its answers come to the turn. trigger, retry (a run's id: again with its trigger and fields) and undo (with retry: undo what that run saved first) are his hand's alone",
    args: {
      id,
      trigger: { role: "option", describe: "his hand's: the trigger's step id it starts in" },
      fields: {
        role: "content",
        describe:
          "what it asks for, obj(field key, value, ...): one of type row takes a record of its collection, whole; date is YYYY-MM-DD",
      },
      retry: { role: "option", describe: "his hand's, «Reintentar»: the id of the run to repeat" },
      undo: { role: "option", describe: "his hand's, with retry, «Deshacer y reintentar»: true" },
    },
    async run(c, a) {
      // A turn has no hand's service: the core starts it, checked and confirmed (assistantRuns.ts).
      if (!c.service) return c.flows.start(a.id as Val, a.fields);
      const s = handOf(c.service);
      const h = runHand(s);
      const retry = textOf(a.retry);
      if (retry) {
        const undo = a.undo ? plain(a.undo) : false;
        if (typeof undo !== "boolean") throw new ToolError("bad-argument");
        const o = { undo, ...(s.once ? { once: s.once } : {}) };
        return leaf(answer(await retryRun(s.store, idOf(a.id), retry, o, h)) as never, code);
      }
      const fields = a.fields ? plain(a.fields) : null;
      const request = { trigger: textOf(a.trigger) ?? "", fields: fields as Record<string, Cell> };
      const started = await startRun(
        s.store,
        idOf(a.id),
        request,
        h,
        s.once ? { once: s.once } : {},
      );
      return leaf(answer(started) as never, code);
    },
  });
  r.register({
    name: "automations.undo_run",
    icon: "Undo2",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.undo_run"),
    title: "Deshacer lo que hizo una ejecución de una automatización",
    describe:
      "Undo everything one run of an automation saved, in one go, or nothing: when a row changed since, it says which",
    args: { id, run: { role: "option", required: true, describe: "the run's id" } },
    run(c, a) {
      const s = handOf(c.service);
      const wait = s.stopWaiting === true;
      return leaf(
        answer(undoAutomationRun(s.store, idOf(a.id), idOf(a.run), runHand(s), { wait })) as never,
        code,
      );
    },
  });
  r.register({
    name: "automations.answer",
    icon: "ClipboardCheck",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.answer"),
    title: "Responder una pregunta de una ejecución de una automatización",
    describe:
      "Answer one question a waiting run of an automation asks (step, i: its place among the step's questions), with yes, choice, choices or text as its «Respuesta» takes, or put it away with none: as its card in the inbox would. Any device of the account unless the step asks for a personal one",
    args: {
      id,
      run: { role: "option", required: true, describe: "the run's id" },
      step: { role: "option", required: true, describe: "the «Preguntar»'s step id" },
      i: { role: "option", required: true, describe: "the question's place, from 0" },
      answer: {
        role: "option",
        describe: "{yes}, {choice}, {choices} or {text}; absent puts the question away",
      },
    },
    run(c, a) {
      const s = handOf(c.service);
      const i = numberOf(a.i);
      if (i === undefined) throw new ToolError("bad-argument");
      const raw = a.answer ? plain(a.answer) : null;
      const given = raw === null || raw === undefined ? null : askGivenOf(raw);
      if (raw !== null && raw !== undefined && !given) throw new ToolError("bad-argument");
      const r = answerRun(s.store, idOf(a.id), idOf(a.run), idOf(a.step), i, given, runHand(s));
      // As its card's: a device its step does not let answer is refused with the Bandeja's word.
      if ("refused" in r) throw new ToolError("personal-device-only");
      return leaf(answer(r) as never, code);
    },
  });
  r.register({
    name: "automations.learn",
    icon: "Lightbulb",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.learn"),
    title: "Quitar la pausa de una celda de una automatización o decir «No» a su sugerencia",
    describe:
      "Lift the pause of one cell of an automation's published version (do unpause), or say «No» to its suggestion (do decline), or take either back (do repause, do undecline): the step, the collection and the action name the cell. Or answer what «Revisar instrucciones» suggests for the automation (AU-211): do take puts the change into its draft for him to publish, do drop turns it down for a week (suggestion: its id). It never sets a «Sí»",
    args: {
      id,
      do: {
        role: "option",
        required: true,
        describe: "unpause, decline, repause, undecline, take or drop",
      },
      step: { role: "option", describe: "the step's id (a cell's)" },
      collection: { role: "option", describe: "the collection's key (a cell's)" },
      action: { role: "option", describe: "create, update or remove (a cell's)" },
      suggestion: { role: "option", describe: "the suggestion's id (take, drop)" },
    },
    run(c, a) {
      const s = handOf(c.service);
      const h = runHand(s);
      const what = textOf(a.do);
      if (what === "take" || what === "drop") {
        const automation = idOf(a.id);
        const suggestion = idOf(a.suggestion);
        if (pendingSuggestion(s.store)?.automation !== automation) throw new ToolError("not-found");
        const r =
          what === "take"
            ? takeInstructions(s.store, suggestion, h)
            : dropInstructions(s.store, suggestion, h);
        return leaf(answer(r ?? { done: true }) as never, code);
      }
      const act = what && Object.hasOwn(CELL_ACTS, what) ? CELL_ACTS[what as CellAct] : null;
      if (!act) throw new ToolError("bad-argument");
      // The print is the published version's (learningKey): the screen only names the cell.
      const key = learningKey(s.store, idOf(a.id), {
        step: idOf(a.step),
        collection: idOf(a.collection),
        action: idOf(a.action),
      });
      if (!key) throw new ToolError("not-found");
      // `undo`: what takes it back, for the app's «Deshacer»; a server from before says none.
      return leaf(
        answer(act.run(s.store, key, h) ?? { done: true, undo: act.undo }) as never,
        code,
      );
    },
  });
  r.register({
    name: "automations.pin",
    icon: "Pin",
    effect: "touch",
    area: "flows",
    service: "automations",
    undo: undoOf("automations.pin"),
    title: "Fijar la salida de un paso de una automatización",
    describe:
      "Pin a step's last tested output on the draft, so tests take it instead of running the step (step); with off, release it; with run, pin the output the trigger gave in that run",
    args: {
      id,
      step: { role: "option", describe: "the step's id" },
      off: { role: "option", describe: "true: release the pin" },
      run: { role: "option", describe: "«Abrir en el editor con estos datos»: the run's id" },
    },
    run(c, a) {
      const s = handOf(c.service);
      const h = runHand(s);
      const automation = idOf(a.id);
      const run = textOf(a.run);
      if (run) return leaf(answer(pinFromRun(s.store, automation, run, h)) as never, code);
      const step = idOf(a.step);
      const off = a.off ? plain(a.off) : false;
      if (typeof off !== "boolean") throw new ToolError("bad-argument");
      return leaf(
        answer(
          off ? unpinStep(s.store, automation, step, h) : pinStep(s.store, automation, step, h),
        ) as never,
        code,
      );
    },
  });
  return r;
}
