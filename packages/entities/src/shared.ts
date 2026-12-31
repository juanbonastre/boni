/**
 * The closed lists that cross between Boni's server and its apps, each written once (T-31). The app keeps of an answer
 * only the words it knows: with the list written on both sides, a word added to the server's alone was dropped by the
 * app in silence. The types come from the lists, so a new word is asked for wherever each is told apart.
 *
 * It imports nothing and does nothing: a browser, the server and the core read it alike. A word added here is not known
 * by an app from before, which leaves it out: never reuse one, nor take away one that an app or saved data still says.
 */

/** Whether a value is one of a list; the value, typed, or null. */
export const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  list.find((x) => x === v) ?? null;

// ---------------------------------------------------------------- the data and who reaches it

/**
 * How much of a collection the models may see (the owner's choice; docs/nucleo.md 7.3): `visible`; `opaque` (the
 * planner knows it, code computes with it, no model reads its values); `restricted` (closed to them as if it did
 * not exist; one conversation may open it when the owner says so); `private` (closed, and locked: only an explicit
 * unlock lowers it, so it is not undone by a slip). From the most open to the most closed.
 */
export const AI_LEVELS = ["visible", "opaque", "restricted", "private"] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

/** What somebody may do in a collection (docs/datos.md §4.5, DT-20), from nothing to everything. */
export const ACCESS_LEVELS = ["none", "know", "read", "propose", "write", "admin"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
/** A part of a collection is hidden, only read, or changed by asking. What is let more needs no part. */
export const PART_LEVELS = ["none", "read", "propose"] as const satisfies readonly AccessLevel[];
export type PartLevel = (typeof PART_LEVELS)[number];
/** Of those who reach a collection, the ones whose level the owner chooses. */
export const ACCESS_KINDS = ["assistant", "automation", "extension", "connection"] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];

/** Who read or wrote a collection. `flow`: an automation (its name from when they were flows). */
export const WHO_KINDS = ["flow", "user", "assistant", "model", "boni"] as const;
export type WhoKind = (typeof WHO_KINDS)[number];
/**
 * Who made a record: an automation's run (`flow`), the conversation, the user, an assistant by the MCP, another
 * account's person, an import, the mail's connector, or Boni's own code.
 */
export const ORIGIN_BY = [
  "flow",
  "chat",
  "user",
  "assistant",
  "guest",
  "import",
  "connector",
  "boni",
] as const;
export type OriginBy = (typeof ORIGIN_BY)[number];
/** The colours an option of a list may have, by name: the app's palette (its `--opt-…`). */
export const OPTION_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];
/** What the Papelera holds. */
export const TRASH_KINDS = [
  "row",
  "page",
  "conversation",
  "automation",
  "collection",
  "view",
] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];
/** What was done to a record, as the log keeps it and the Registro lists it. */
export const RUN_ACTIONS = ["create", "update", "delete", "restore"] as const;
export type RunAction = (typeof RUN_ACTIONS)[number];

// ---------------------------------------------------------------- the Bandeja

/** What a card asks to do, and what kind of entry it is about. */
export const CARD_ACTIONS = ["create", "update", "delete", "other"] as const;
export type CardAction = (typeof CARD_ACTIONS)[number];
export const CARD_KINDS = ["event", "task", "item"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
/** A card's word on what it proposes: the same is done, it is in the calendar, or its day or hour has passed. */
export const CARD_STATES = ["done", "calendar", "past"] as const;
export type CardState = (typeof CARD_STATES)[number];
/** What an automation's step, or an «Agente»'s round, does with a row. */
export const ASKED_ACTIONS = ["create", "update", "trash"] as const;
export type AskedAction = (typeof ASKED_ACTIONS)[number];

// ---------------------------------------------------------------- the conversation

/**
 * The controls of a question (docs/conversacion.md §3.4): choose one or several, words, a number, a civil day, a file,
 * yes or no, and the rehearsal (what the rest of the plan would do, saved or not with one button). Only a turn asks.
 */
export const ASK_CONTROLS = [
  "choice",
  "several",
  "text",
  "number",
  "date",
  "file",
  "yesno",
  "rehearsal",
] as const;
export type AskControl = (typeof ASK_CONTROLS)[number];
/** The parts of an answer that a plan may ask for. */
export const REPLY_COMPONENTS = ["text", "number", "list", "table", "chart", "run"] as const;
/**
 * The parts that code adds by itself: what Boni does on the screen (F9), done once when the turn comes; what the internet
 * answered, with its pages, from outside always (`web`, D-121); the web page Boni read (`page`, D-154); a question
 * it asked, kept as text once answered (`asked`, docs/conversacion.md §3.4, rule 3); and a view of the owner's own, drawn
 * with the rows and not saved until its button is pressed (`draft_view`, docs/vistas.md).
 */
export const CODE_COMPONENTS = [
  "open",
  "filter",
  "highlight",
  "scroll",
  "web",
  "page",
  "asked",
  "draft_view",
] as const;
export type ReplyComponent = (typeof REPLY_COMPONENTS)[number] | (typeof CODE_COMPONENTS)[number];

/**
 * The two parts of what Boni remembers (docs/preferencias.md §4): `you`, «Sobre ti», how the owner wants Boni to talk to
 * him; `fact`, «Hechos», what Boni knows of him, which is what everything kept without a part is.
 */
export const MEMORY_PARTS = ["you", "fact"] as const;
export type MemoryPart = (typeof MEMORY_PARTS)[number];
/**
 * Whether what Boni remembers is used (docs/preferencias.md §4). `used`: the planner has it. `asks`: a model wrote it
 * before Boni asked («¿Lo recuerdo?»), and nobody said yes (A-11). `closed`: it comes from something the owner keeps from
 * the models, now or when it was read.
 */
export const MEMORY_STATES = ["used", "asks", "closed"] as const;
export type MemoryState = (typeof MEMORY_STATES)[number];
/**
 * Where a memory comes from. `asked`: a «¿Lo recuerdo?» he said yes to; `words`: his own words, quoted from what he asked;
 * `model`: a model's, kept before Boni asked.
 */
export const MEMORY_FROM = ["asked", "words", "model"] as const;
export type MemoryFrom = (typeof MEMORY_FROM)[number];
/**
 * Who reads the answer to a mail that came through a list: one person, or, its sender being the list itself, everyone in
 * it; or the list does not say its address and it is not known which.
 */
export const LIST_READERS = ["one", "everyone", "unknown"] as const;
export type ListReaders = (typeof LIST_READERS)[number];

// ---------------------------------------------------------------- the models

/** What the owner's models read: understand his requests, read mail, decide among options, review what was learned. */
export const MODEL_ROLES = ["planner", "reader", "decider", "reviewer"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export const MODEL_CONNECTIONS = ["openrouter", "anthropic", "typesafe"] as const;
export type ModelConnection = (typeof MODEL_CONNECTIONS)[number];
/**
 * The kinds of call (docs/automatizaciones.md §5.16): an «Agente» calls by rounds with tools within its connections, a reader gives a text with
 * no tools and asks for a closed shape, the «Decisora» chooses among the code's options. The step's type fixes the
 * kind, never the model, a tag or the person: reading outside content without tools is how a step calls the model.
 */
export const MODEL_KINDS = ["agent", "reading", "decision"] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];
/** What a route does with the data, as code knows it (never a model's claim). */
export const MODEL_PRIVACIES = [
  "keeps-nothing",
  "deletes-in-30-days",
  "may-keep",
  "unknown",
] as const;
export type ModelPrivacy = (typeof MODEL_PRIVACIES)[number];
/** Whether a tag's model answers: it does, it has none, or its model is no longer offered. */
export const TAG_STATES = ["ok", "no-model", "expired"] as const;
export type TagState = (typeof TAG_STATES)[number];

// ---------------------------------------------------------------- the map (docs/sistema.md §4.4)

export const MAP_KINDS = [
  "connector",
  "collection",
  /** An automation, as its published version is (docs/automatizaciones.md AU-47): never one never published. */
  "automation",
  "boni",
  "actor",
  "page",
  /** A block of a page that paints a collection, or a value of the page (a «Control»): §4.6 point 7. */
  "block",
  "device",
] as const;
export type MapKind = (typeof MAP_KINDS)[number];
/** What an arrow says: data flows along it, from → to. */
export const MAP_EDGES = [
  "brings",
  "starts",
  "reads",
  "writes",
  /** Into the Bandeja: what an automation or the conversation proposes waits there. */
  "proposes",
  /** Out of the Bandeja: what was accepted into a collection. */
  "accepts",
  /** The user's decisions in the Bandeja. */
  "decides",
  /** What the guide's reviewer learns from: the decisions taken in the Bandeja. */
  "learns",
  "improves",
  "shows",
  /** A page's value to a block of that page that reads it («controla», §4.6 point 7). */
  "controls",
  /** An automation's «Abrir página» (docs/automatizaciones.md AU-134). */
  "opens",
  /** Out to the account's devices: what an automation's «Avisar» or a turn of the conversation told them. */
  "tells",
] as const;
export type MapEdgeKind = (typeof MAP_EDGES)[number];
/** A node of the map that is none of the account's records: a connector, a piece of Boni, someone, the devices. */
export const MAP_NODE = /^(conn|boni|actor|dev)(:[A-Za-z0-9_.-]{1,60}){0,2}$/;

// ---------------------------------------------------------------- the app's screen, as a message brings it (§4.7)

/** What may be open. A server refuses the whole message for a kind it does not know: a new one goes in `OPEN_SCREENS`. */
export const OPEN_KINDS = [
  "home",
  "chat",
  "inbox",
  "log",
  "audit",
  "page",
  "row",
  "allPages",
  "flows",
  "collection",
  "proposal",
  "chart",
] as const;
export type OpenKind = (typeof OPEN_KINDS)[number];
/** Screens said beside `kind`, for a server from before (task 351). */
export const OPEN_SCREENS = ["today", "memory"] as const;
export type OpenScreen = (typeof OPEN_SCREENS)[number];
/** What may be open in the right panel. */
export const PANEL_KINDS = [
  "screen",
  "edit",
  "shortcut",
  "block",
  "opening",
  "rows",
  "chartRows",
  "row",
] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];
