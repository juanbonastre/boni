// The steps that talk to the owner (docs/automatizaciones.md §5.6, AU-125, AU-201, AU-202, AU-203, F15 E4): «Preguntar»
// asks him and the run waits for his answer, «Avisar» sends him a notice, «Responder» sets the run's answer. Their
// parameters, their limits, what a waiting run keeps of a question, and the port the engine tells through.
//
// None of them has a recipient (P2, P14): a notice and a question go to the owner, on his own devices and surfaces, and «Por
// dónde» and «Dónde» are closed lists fixed in the step as saved, never an expression, so nothing from outside and no
// model chooses to whom or by where.
//
// On the screen «Avisar» and «Preguntar» are one step with «Acción» (decision 29 of §10, AU-246): «Avisar» tells and
// the run goes on, «Preguntar» tells and waits. Here they stay two types, and the editor switches between them as
// «Colección» switches its actions (apps/boni-web/src/automations/edit.ts `changeAction`).
// What they say is the step's own text, or the code's words for what the code counts («y 12 más»), and it travels as
// plain text: nothing here is HTML, Markdown or a link.
import { isDay, join, type Label, type Labeled } from "@boni/entities";
import { StepFault } from "./failures.ts";
import type { Cell, Row } from "./rows.ts";

// ---------------------------------------------------------------- the steps

/** Their types, reachable like the AI steps only with their port (`ValidationContext.people`, `RunDeps.people`). */
export const ASK_TYPE = "ask";
export const NOTIFY_TYPE = "notify";
export const REPLY_TYPE = "reply";
export const PEOPLE_TYPES = [ASK_TYPE, NOTIFY_TYPE, REPLY_TYPE] as const;
export const isPeopleType = (type: string): boolean =>
  (PEOPLE_TYPES as readonly string[]).includes(type);

/**
 * «Preguntar»'s parameters by key (catalogue.ts paints them): the three of AU-125; behind «Añadir opción» «Una vez por
 * fila» and «Solo desde un dispositivo personal» (`personal`, decision 26 of §10: off when born, any device signed in
 * to the account answers).
 */
export const ASK_PARAMS = {
  question: "question",
  answer: "answer",
  options: "options",
  waitDays: "waitDays",
  via: "via",
  mode: "mode",
  where: "where",
  personal: "personal",
  collection: "collection",
  /** With «Llamada» in «Por dónde», what the phone shows before it is answered (phoneCall.ts). */
  callName: "callName",
  /** With «Llamada», «Llamar también durante…»: the situations of his it rings in whatever they say (D-171), by their ids. */
  callDuring: "callDuring",
} as const;
/**
 * «Respuesta» (AU-125): the controls the Bandeja already has (a choice or a text), and a number, a civil
 * day, «Una fila de…» a collection and «Un archivo» (AU-222). «Una fila de…» offers the rows of its «Colección» that
 * reach the step (the first `ASK_LIMITS.rows`), each by its title, and its answer is the row's id. «Un archivo» is
 * answered only in a conversation (a run of «Mensaje de chat»), with a file he uploads there: its answer is the id of
 * that file's row.
 */
export const ASK_ANSWERS = [
  "yesNo",
  "one",
  "several",
  "text",
  "number",
  "date",
  "row",
  "file",
] as const;
export type AskAnswer = (typeof ASK_ANSWERS)[number];
/** «Se ejecuta»: once with all the rows (born), or «Una vez por fila». */
export const PEOPLE_MODES = ["all", "perRow"] as const;
/** The output a question leaves by when its wait limit passes or it gets no answer (AU-125). */
export const NO_ANSWER = "noAnswer";
/** The field a row gains with the answer (AU-125). */
export const ANSWER_FIELD = "respuesta";

/**
 * «Preguntar»'s limits (AU-125, AU-203): 20 questions per run, 20 runs of an automation waiting at once, a wait of 1
 * to 30 days (born 1: a day is 24 hours of instants, not of the wall clock), and 2 MB of what a waiting run keeps
 * (reasoned, not measured).
 */
export const ASK_LIMITS = {
  questions: 20,
  waiting: 20,
  waitDays: { born: 1, max: 30 },
  keptBytes: 2 * 1024 * 1024,
  /** «Una fila de…»: the rows it offers, at most (the old turn's choices, `MAX_EACH`). */
  rows: 50,
} as const;
export const DAY_MS = 86_400_000;

/**
 * «Avisar»'s parameters (AU-201): **Texto** and «Por dónde», and behind «Añadir opción» «Una vez por fila» and «Dónde».
 */
export const NOTIFY_PARAMS = { text: "text", via: "via", mode: "mode", where: "where" } as const;

/**
 * «Por dónde» (AU-246, decision 29 of §10): the surfaces of the owner's own a notice or a question reaches him by, one or
 * both, a closed list fixed in the step. `notification`: a notification on the devices «Dónde» names. `inbox`: a card
 * in the Bandeja (a notice's, with its text and nothing to answer; a question's, with its controls). `call`: a question
 * only, his phone rings and it is asked aloud (phoneCall.ts, D-127). The list grows only by code.
 */
export const PEOPLE_VIA = ["notification", "inbox", "call"] as const;
export type PeopleVia = (typeof PEOPLE_VIA)[number];
/** What «Por dónde» holds when born, and what a step saved without it reads: «Avisar» notifies, «Preguntar» does both. */
export const VIA_BORN: Readonly<Record<"ask" | "notify", readonly PeopleVia[]>> = {
  notify: ["notification"],
  ask: ["notification", "inbox"],
};
/**
 * A step's «Por dónde» as saved, in the list's order; its born value when it has none. Validation refuses anything
 * but distinct entries of `PEOPLE_VIA`, at least one, so a run never meets another.
 */
export function viaOf(type: "ask" | "notify", v: unknown): PeopleVia[] {
  if (!Array.isArray(v)) return [...VIA_BORN[type]];
  return PEOPLE_VIA.filter((x) => v.includes(x));
}
/**
 * «Dónde» (AU-201, decision 17 of §10): the owner's own devices, never one named. `all` (born) is the desktop app and the
 * phone; `desktop` only the app; `phone` only the phone.
 */
export const NOTIFY_WHERE = ["all", "desktop", "phone"] as const;
export type NotifyWhere = (typeof NOTIFY_WHERE)[number];
/** «Avisar»'s limits (AU-201): 5 notices per step and run, then one that groups the rest; 300 characters each. */
export const NOTIFY_LIMITS = { notices: 5, chars: 300 } as const;

/**
 * «Responder»'s parameters (AU-202): **Respuesta**, and «Se ve como» behind «Añadir opción» (AU-222); with «Gráfica»,
 * «Etiqueta» and «Valor», the fields of the rows that are each point's.
 */
export const REPLY_PARAMS = {
  text: "text",
  as: "as",
  label: "label",
  value: "value",
  mode: "mode",
} as const;
/**
 * «Se ve como» (AU-222): how a chat paints the answer, always by code. `text` (born): «Respuesta», each `{a}`…`{d}` a
 * figure the «Agente» cited; `number`: «Respuesta» is the number; `list`, `table` and `chart`: the rows that come in,
 * «Respuesta» their caption (a chart: `ReplyChart` says which fields it draws).
 */
export const REPLY_AS = ["text", "number", "list", "table", "chart"] as const;
export type ReplyAs = (typeof REPLY_AS)[number];
/**
 * The fields a «Gráfica» draws (AU-222), by key: «Etiqueta», which may be a number (a year), and «Valor». One not given
 * is the first text (the first number) of the rows, the other one's field aside.
 */
export interface ReplyChart {
  label?: string;
  value?: string;
}
/** The rows a list, table or chart keeps of what comes in (AU-222): the first 200. */
export const REPLY_ROWS = 200;
/** What the run's line shows of its answer (AU-202): its first 200 characters. The answer itself is kept whole. */
export const REPLY_LINE = 200;

// ---------------------------------------------------------------- what a run keeps

/** One option of a question, with the label of where it came from: the automation's, or its expression's. */
export interface AskOption {
  value: string;
  label: Label;
  /** «Una fila de…»: the row's title, plain, which the card shows; `value` is its id. */
  text?: string;
}

/**
 * One question of a «Preguntar» (AU-125): its text as plain text, with the label of what it cites, and for «Una
 * opción» and «Varias opciones» its options (an expression may give each row its own).
 */
export interface AskQuestion {
  text: string;
  label: Label;
  options?: AskOption[];
}

/**
 * What a «Preguntar» keeps while its run waits (AU-203): the questions it made (one, or one per row), what kind of
 * answer each takes, its options, and until when it waits. Its rows are not here: they are the outputs of the steps
 * before it, kept in the run.
 */
export interface AskRecord {
  answer: AskAnswer;
  /** `all`: one question with every row. `perRow`: one per row, in the order they arrived. */
  mode: (typeof PEOPLE_MODES)[number];
  questions: AskQuestion[];
  /** Epoch ms: past it, the question has no answer (AU-203). */
  until: number;
  /**
   * «Solo desde un dispositivo personal» was on in the step as it ran (decision 26 of §10): only a personal device
   * answers its cards. Absent, any device signed in to the account does.
   */
  personal?: true;
  /**
   * «Por dónde» as the step ran (AU-246): a notification of the question, a card per question in the Bandeja, or both.
   * Absent in a record kept before it: both, as a «Preguntar» is born. Wherever it goes, it is answered from its run.
   */
  via?: PeopleVia[];
  /** «Dónde» of its notification (AU-201): absent is `all`. */
  where?: NotifyWhere;
  /** The name he gave its call, with «Llamada» in `via`; empty, the phone's own words. */
  callName?: string;
  /** «Llamar también durante…», with «Llamada» in `via`: the ids of his situations. */
  callDuring?: string[];
  /**
   * The server told its notification already (AU-247: one per run of the step), so waiting again after another
   * question of the run was answered tells nothing new. Written by the server into the run it keeps.
   */
  notified?: true;
  /**
   * One of its answers was said in a call with the phone locked (D-127). From then on every «Sí» of the run asks, whatever
   * its rows came through after: a label can be lost with the rows, or be joined with a lower one; this cannot.
   */
  overheard?: true;
  /**
   * One of its questions was answered, or put away, on a device that is not his alone: what follows is no hand of his for
   * who may interrupt him (D-180). Written by the server into the run it keeps.
   */
  shared?: true;
  /** How it ended, once it did: answered, or left by «sin respuesta». Absent while it waits. */
  ended?: "answered" | "noAnswer";
  /**
   * What decided that it asks (AU-164): the label of the path its rows came by and of what chose them. Absent when
   * nothing did. A turn's card in the chat marks with it what came from outside, as the old engine's did.
   */
  control?: Label;
}

/**
 * An answer as the one who answers gives it (AU-203): a tap on a device signed in to the account (decision 26 of §10).
 * `by` is the label of that hand, which the server gives by the device's trust; an answer he writes carries it, and
 * one he chooses carries the option's (AU-125). Null: that question had no answer, and its row leaves by «sin
 * respuesta».
 */
export interface GivenAnswer {
  value: Cell;
  by: Label;
  /** Said in a call with the phone locked (D-127): a chosen answer carries `by` too, so what follows from it is proposed. */
  overheard?: true;
}

/** What the run counted before it waited, carried across the wait (AU-203): only its running time adds up. */
export interface RunCounts {
  ran: number;
  written: number;
  models: number;
  /** «Como mucho» (AU-196), by `${step}\0${collection}\0${action}`. */
  actionRows: Record<string, number>;
  /** Of its time, what the automations it called took (AU-112). Absent with none, and in a wait of before. */
  inOthers?: number;
}

/** The run's answer (AU-202): the text of the last «Responder» that ran, whole and plain, with its label. */
export interface RunReply {
  step: string;
  text: string;
  label: Label;
  /** «Se ve como» (AU-222), when it is not «Texto». */
  as?: Exclude<ReplyAs, "text">;
  /** «Texto» with figures: «Respuesta» before they were put in, `{a}`…`{d}` where each goes. */
  template?: string;
  /** Each figure of `template` as the code gave it, with its label and which rows it is (D-62). */
  slots?: Record<string, ReplySlot>;
  /** «Número»: the number. */
  value?: ReplySlot;
  /** «Lista», «Tabla», «Gráfica»: the rows that came in, at most `REPLY_ROWS`, each field with its label. */
  rows?: ReplyRow[];
  /** «Gráfica»: the fields its step names. Absent when it names none. */
  chart?: ReplyChart;
}
/** A figure of a reply: its value, its label, and which rows it is when a block's numbers gave it (D-62). */
export interface ReplySlot {
  value: Cell;
  label: Label;
  rows?: Cell;
}
/** A row of a reply: its fields, each with its label. */
export type ReplyRow = Record<string, { value: Cell; label: Label }>;

/** A notice «Avisar» sends, or in a test would send (AU-201). The server says which run it opens. */
export interface Notice {
  automation: string;
  step: string;
  /** The step's text, plain, cut to `NOTIFY_LIMITS.chars`. Empty in the notice that groups the rest. */
  text: string;
  label: Label;
  where: NotifyWhere;
  /** «Por dónde» (AU-246): a notification, a card in the Bandeja with its text, or both. */
  via: PeopleVia[];
  /** The notice that groups the rest: how many more there were («y 12 más»: the app's words). */
  more?: number;
  /**
   * A «Preguntar»'s notification (AU-247), one per run of the step: with one question, its text; with several, empty
   * text and how many there are (the app's words: «3 preguntas»). Its questions wait in the run, which it opens.
   */
  questions?: number;
}

/**
 * The notification of a waiting «Preguntar» (AU-247): one per run of the step, never one per question. With one
 * question it says it, plain and cut as a notice is; with several, how many (`questions`: the words are the app's).
 * Null when its «Por dónde» has no notification. The label is the question's, or the automation's for a count.
 */
export function askNotice(
  automation: string,
  step: string,
  ask: AskRecord,
  own: Label,
): Notice | null {
  const via = ask.via ?? VIA_BORN.ask;
  if (!via.includes("notification") || !ask.questions.length) return null;
  // His phone rings: a notification beside it would show the question that the call does not. The computer has it.
  const where = ask.where ?? "all";
  if (via.includes("call") && where === "phone") return null;
  const one = ask.questions.length === 1 ? ask.questions[0] : undefined;
  return {
    automation,
    step,
    text: one ? cut(one.text, NOTIFY_LIMITS.chars) : "",
    label: one ? one.label : own,
    where: via.includes("call") ? "desktop" : where,
    via: ["notification"],
    ...(one ? {} : { questions: ask.questions.length }),
  };
}

/** What an «Avisar» did in its run: each notice, sent or (in a test) what it would send. */
export interface NoticeRecord {
  notices: Notice[];
  sent: boolean;
  /** Those whose text came out empty: none was sent, as it would say nothing and the phone would not show it. */
  empty?: number;
}

// ---------------------------------------------------------------- the port

/**
 * How the steps that talk to the owner reach him (S2: the server's `notify` and its Bandeja; a test's recorder). Without
 * one, «Preguntar», «Avisar» and «Responder» do not run: validation refuses them (`step.unknownType`).
 */
export interface PeoplePort {
  /** Sends a notice to the owner's own devices that `where` says. Never called in a test. */
  notify(notice: Notice): Promise<void>;
  /** How many runs of this automation wait for an answer now, this one not counted (AU-203). */
  waiting(automation: string): number | Promise<number>;
}

// ---------------------------------------------------------------- failures

/** Why one of these steps failed, while `failure.code` is `other` (as `AiFailure` for an AI step). */
export const PEOPLE_FAILURES = [
  /** «Una vez por fila» with more questions than `ASK_LIMITS.questions`. `detail.got`, `detail.max`. */
  "ask.questions",
  /** The automation already has `ASK_LIMITS.waiting` runs waiting. `detail.max`. */
  "ask.waiting",
  /** What the run would keep to wait passes `ASK_LIMITS.keptBytes`. `detail.max`. */
  "ask.kept",
  /** The options are not a list of texts, or none: `param` is `options`. */
  "ask.options",
  /** «Una fila de…» with no row of its «Colección» among the rows that reach it (AU-222): `param` is `collection`. */
  "ask.noRows",
  /**
   * «Un archivo» in a run that did not start in «Mensaje de chat», or in «Probar» (AU-222): a file is answered only in
   * a conversation. `param` is `answer`.
   */
  "ask.fileNotChat",
  /** No port: the step cannot reach the owner. */
  "people.unavailable",
  /** «Se ve como» «Número» with a «Respuesta» that is no number (AU-222): `param` is `text`. */
  "reply.notNumber",
  // «Mostrar en un bloque» (pageShow.ts, AU-134)
  "show.unavailable", // no port: nothing reaches his pages here
  "show.noBlock", // the page or the block went while the run ran. `param` is `block`
  "show.noNumber", // a number or a chart with no number in the rows that reach it. `param` is `value`; detail: field
  "show.noLabel", // a chart with nothing to name its points by. `param` is `label`
  // «Leer valores» and «Poner valor» (pageControls.ts, AU-134)
  "values.noPage", // the page went while the run ran. `param` is `page`
  "set.noControl", // the control went. `param` is `control`
  "set.value", // the value is none of the control's kind. `param` is `value`
  "set.outside", // a text from outside, for a control of text. `param` is `value`
  "set.closed", // a value of what the owner keeps from the models. `param` is `value`
  // «Empezar o acabar una situación» (situationSet.ts, D-180)
  "situation.none", // no port: nothing reaches his situations here
  "situation.gone", // he deleted it while the run ran. `param` is `situation`
  "situation.outside", // the run read something from outside, or was started by it
] as const;
export type PeopleFailureCode = (typeof PEOPLE_FAILURES)[number];
export interface PeopleFailure {
  code: PeopleFailureCode;
  param?: string;
  detail?: Record<string, string | number>;
}

/** A failure of one of these steps: a `StepFault` with code `other`, and `people` saying which. */
export class PeopleFault extends StepFault {
  readonly people: PeopleFailure;
  constructor(message: string, people: PeopleFailure) {
    super(message, { code: "other", ...(people.param ? { param: people.param } : {}) });
    this.name = "PeopleFault";
    this.people = people;
  }
}

/** A value as text, the way a question, a notice or an answer says it: plain, never markup. */
export const asPlainText = (v: Cell): string =>
  v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

/** The slots a chat's «Texto» cites its figures in (AU-137): `{a}`…`{d}`, as `CITE_SLOTS` of agent.ts. */
const SLOT = /\{([abcd])\}/g;
/** The fields a row of a reply keeps (AU-222): the first 12. */
const REPLY_FIELDS = 12;

/**
 * The answer of a «Responder» of a run that started in a chat (AU-222), painted by code: «Respuesta» `said` and the
 * rows that came in. «Texto» puts each `{a}`…`{d}` of the words with the field of that name of the first row (the
 * figure the «Agente» cited, D-62), its label and its rows; «Número» is `said`, which must be a number; a list, a table
 * and a chart are the rows, at most `REPLY_ROWS`, with `said` as their caption, the chart with the fields it draws
 * (`chart`). Null: «Número» with no number.
 */
export function chatReplyOf(
  step: string,
  as: ReplyAs,
  said: Labeled<Cell>,
  rows: readonly Row[],
  chart: ReplyChart = {},
): RunReply | null {
  const text = asPlainText(said.value);
  if (as === "number") {
    const v = said.value;
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    // A figure of the row that came in with its rows (a block's, D-08): the number is that one, so it lists them.
    const first = rows[0];
    const of = first
      ? Object.entries(first.fields ?? {}).find(
          ([k, f]) => f.rows !== undefined && first.json[k] === v,
        )
      : undefined;
    return {
      step,
      text,
      label: said.label,
      as,
      value: {
        value: v,
        label: said.label,
        ...(of?.[1].rows !== undefined ? { rows: of[1].rows } : {}),
      },
    };
  }
  if (as !== "text") {
    const named = as === "chart" ? [chart.label, chart.value].filter((k) => k !== undefined) : [];
    const kept = rows.slice(0, REPLY_ROWS).map((r) =>
      Object.fromEntries(
        Object.entries(r.json)
          // A field the chart names is kept wherever it comes.
          .filter(([k], i) => i < REPLY_FIELDS || named.includes(k))
          .map(([k, v]) => [k, { value: v, label: r.fields?.[k]?.label ?? r.label }]),
      ),
    );
    const label = join(said.label, ...rows.slice(0, REPLY_ROWS).map((r) => r.label));
    return { step, text, label, as, rows: kept, ...(named.length ? { chart } : {}) };
  }
  const first = rows[0];
  const slots: Record<string, ReplySlot> = {};
  for (const [, k] of text.matchAll(SLOT))
    if (first && k && Object.hasOwn(first.json, k) && !slots[k]) {
      const f = first.fields?.[k];
      slots[k] = {
        value: first.json[k] as Cell,
        label: f?.label ?? first.label,
        ...(f?.rows !== undefined ? { rows: f.rows } : {}),
      };
    }
  const keys = Object.keys(slots);
  if (!keys.length) return { step, text, label: said.label };
  const filled = text.replace(SLOT, (all, k: string) =>
    slots[k] ? asPlainText(slots[k].value) : all,
  );
  return {
    step,
    text: filled,
    label: join(said.label, ...keys.map((k) => (slots[k] as ReplySlot).label)),
    template: text,
    slots,
  };
}

/** At most `n` characters, by code points (a cut never splits one). */
export function cut(text: string, n: number): string {
  const points = Array.from(text);
  return points.length <= n ? text : points.slice(0, n).join("");
}

/**
 * Whether an answer fits the question (AU-125): «Sí o no» a boolean, «Una opción» one of the options, «Varias
 * opciones» distinct options (at least one), «Texto» a text. Anything else is refused before the run goes on.
 */
export function answerFits(question: AskQuestion, kind: AskAnswer, value: Cell): boolean {
  const offered = new Set((question.options ?? []).map((o) => o.value));
  switch (kind) {
    case "yesNo":
      return typeof value === "boolean";
    case "one":
      return typeof value === "string" && offered.has(value);
    case "several":
      return (
        Array.isArray(value) &&
        value.length > 0 &&
        new Set(value).size === value.length &&
        value.every((v) => typeof v === "string" && offered.has(v))
      );
    case "text":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "row":
      return typeof value === "string" && offered.has(value);
    case "file":
      return typeof value === "string" && value.length > 0 && value.length <= 200;
    case "date":
      return isDay(value);
  }
}
