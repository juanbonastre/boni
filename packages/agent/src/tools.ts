import {
  ancestors,
  called,
  type FieldDef,
  type FieldType,
  isTurn,
  join,
  type Label,
  label,
  MAX_NEW_COLUMNS,
  NEW_COLUMN_TYPES,
  NewCollectionError,
  type NewColumn,
  nameTaken,
  newCollection,
  newColumn,
  newId,
  newOption,
  plannerMaySee,
  raiseSensitivity,
  sameName,
  type TypeDef,
} from "@boni/entities";
import type { AskedAction, CardState, OriginBy } from "@boni/entities/shared";
import {
  type AiLevel,
  BODY,
  type Clash,
  closedToAi,
  filterReads,
  levelRank,
  type OpMeta,
  type StoredEntity,
  StoreError,
  titleColumn,
  type UserStore,
  wholeOf,
} from "@boni/store";
import {
  addDays,
  appendMarkdown,
  boxSaid,
  type DatabaseFilter,
  type DayClock,
  isoWeekday,
  matchesFilters,
  sortRows,
  VIEW_FROM_OUTSIDE,
  wallClock,
} from "@boni/views";
// The screen's actions import this module's helpers; coreTools only calls them, once everything is loaded.
import { TURN } from "./conversations.ts";
import type { MemoryPart } from "./memories.ts";
import { memoryPart } from "./memoryPart.ts";
import { namedAddresses } from "./namedAddresses.ts";
import { type OwnRecords, ownRecords } from "./ownRecords.ts";
import type { PageRead } from "./page.ts";
import {
  asPlanned,
  fieldByName,
  fieldName,
  namedValue,
  typeByKey,
  typeName,
} from "./schemaNames.ts";
import { withScreenActions } from "./screen.ts";
import { ToolError } from "./toolError.ts";
import {
  asKey,
  codeLabel,
  deepLabel,
  flowLabel,
  type Json,
  leaf,
  leafFrom,
  list,
  originsOf,
  plain,
  readFrom,
  rec,
  type Val,
} from "./values.ts";
import { comparedFields, filterRules, WHERE_DESCRIBE } from "./where.ts";

/**
 * The tool registry (docs/nucleo.md, 7.5 and 7.9). A whitelist that fails closed: a tool, an effect or
 * an argument without a classification does not register, and the server does not start. The effect
 * class is enforced with capabilities, not only declared: a tool receives only the objects its class
 * allows (a `read` gets a read-only view of the store and no network), so a misclassified tool fails
 * when it runs instead of doing what it did not declare (A10).
 */
export const EFFECTS = [
  "read",
  "write",
  "write_irreversible",
  "egress",
  "send",
  // Leaves the answer to a mail in the owner's own drafts (docs/internet.md F20b): it reaches nobody, and it is always a card
  // first, his touch on it what leaves it (P32).
  "draft",
  "schema",
  "memory",
  "notify",
  // Runs one of the user's automations (AU-142): only from his turn, confirmed (P8).
  "flow",
  // Saves an automation a model wrote (AU-140): it is only proposed; it is saved when the user accepts it (P19).
  "flow_save",
  // A piece of Boni (docs/sistema.md §4.2): Boni's own code as a step of an automation (the guide's rules, a mail's
  // invitation, folding a thread…). It runs only in one (P20); the server gives it what it works with.
  "piece",
  // The owner's touch (docs/sistema.md §4.1, F10): what only he decides, prepared by a model and confirmed by him on a card
  // the code paints from the real arguments (accepting or rejecting what waits in the Bandeja). Only from his own
  // turn on a personal device, never from outside (P21).
  "touch",
  // Boni over the screen (docs/sistema.md §4.7, F9): what the app opens, scrolls to, lights or filters on the owner's
  // screen; nothing is written. Only from his own turn, never from outside (P22).
  "screen",
] as const;
export type Effect = (typeof EFFECTS)[number];
/**
 * The areas of the list of actions (docs/sistema.md §4.1, F10): one list for the app, «Añadir paso», Boni over the
 * screen and the MCP, by what each action works on. `boni` is Boni's own work (its pieces, a notification) and
 * `extensions` an extension's functions.
 */
export const AREAS = [
  "data",
  "pages",
  "inbox",
  "flows",
  "calendars",
  "connectors",
  "extensions",
  "boni",
  // What Boni does on the screen (screen.ts).
  "screen",
] as const;
export type Area = (typeof AREAS)[number];
export const ARG_ROLES = [
  "destination",
  "url",
  "path",
  "recipient",
  "query",
  "content",
  "entity",
  "type",
  "field",
  "value",
  "option",
  "limit",
  // A proposal waiting in the Bandeja, by its id (`inbox.accept`): the card names it by its title.
  "proposal",
  // One of the user's pages, by its id (`pages.*`): the card names it by its title.
  "page",
  // A JSON object given as it is (an automation's trigger and plan, `automations.create`): the plan language lets {"lit": {...}}
  // only here, and the tool checks it whole.
  "definition",
  // Something on the screen or a run, as the screen or a tool gave it (`screen.*`): never a model's own id.
  "target",
] as const;
export type ArgRole = (typeof ARG_ROLES)[number];
/**
 * How an action is undone (docs/sistema.md §4.1), declared by the action itself: `run`, Undo of the run that did it
 * (its operations in the store's log, and what `runUndo.ts` keeps beside them); `trash`, what it removed comes back
 * from the trash (the record, page or column its arguments name); `version`, its previous version comes back (a flow
 * saved again); `bandeja`, the proposal it decided goes back to the Bandeja; `screen`, the screen that wrote it takes
 * it back there (Boni's first money screen, v1). The server says which of its routes is each way (`actions.ts`).
 */
export const UNDO_WAYS = ["run", "trash", "version", "bandeja", "screen"] as const;
export type UndoWay = (typeof UNDO_WAYS)[number];

/** Roles whose value says where something goes: only a value taken as it is from the owner or his data (P2, P14). */
export const DESTINATION_ROLES: readonly ArgRole[] = ["destination", "url", "path", "recipient"];

export interface ArgSpec {
  role: ArgRole;
  required?: boolean;
  describe: string;
  /** Only the owner's acceptance of a proposal gives it (`acceptsRun`, P28): it is told to no planner. */
  acceptedOnly?: true;
  /** What the owner's screens give and a model is not told of: it says the same in words (`automations.create`). */
  byHand?: true;
}

/** The read-only view of the store every tool gets. */
export interface ReadStore {
  schema(): ReturnType<UserStore["schema"]>;
  get(id: string): StoredEntity | null;
  /** Several by id, as `get` gives each, judged against one reading of the rules (a turn's rows, AU-257). */
  getMany(ids: readonly string[]): (StoredEntity | null)[];
  /**
   * `deep`: the collection's whole branch (docs/clases.md §2.3), each record judged by its own collection; `body:
   * false`: without their texts, which are not read (task 173, A-49).
   */
  list(type: string, opts?: { deep?: boolean; body?: boolean }): StoredEntity[];
  search(text: string, opts?: { type?: string; limit?: number }): string[];
  /**
   * Whether one of these collections holds a record the models only know to exist: what is found there tells of it. Only
   * the models' view has it (`readStore`): to his own hand and his code nothing is closed.
   */
  opaqueIn?(types: readonly string[]): boolean;
}
/** Writes made by a tool: each value with its own label, the run's meta, P17 applied. */
export interface Writer {
  create(type: string, values: Val, extra: Label): Val;
  /** `read`: the version of the record the call was decided on: what others wrote since is not written over (DT-15). */
  update(id: string, values: Val, extra: Label, read?: number): Val;
  remove(id: string): void;
}
export interface SchemaWriter {
  /**
   * A collection made whole (`newCollection`, D-128), once the owner said yes to its card: what goes in it is then his
   * to tell the models, as a memory he accepted (A-11).
   */
  createType(c: NewCollectionSaid, l: Label): Val;
  /** `options`: the names of a select's options (text separated by commas, or a list of text). */
  addField(type: string, key: string, name: string, kind: FieldType, l: Label, options?: Val): Val;
}
/** A new collection as a call says it: its mother by the name a model knows her by, its columns read (`columnsSaid`). */
export interface NewCollectionSaid {
  name: string;
  about: string;
  inside?: string;
  title?: string;
  columns: readonly NewColumn[];
}
export interface MemoryWriter {
  save(text: Val, extra: Label): Val;
}
/**
 * Why a proposal could not be decided: it changed since, it no longer waits, only his hand opens it, its card's word is
 * another than the one he said yes to (`ProposalWord`), or it failed.
 */
export type Undecided = "stale" | "gone" | "by-hand" | "changed" | "failed";
/** What a card of the Bandeja says of its proposal now: the same is done, it is in the calendar, or its time has gone. */
export type ProposalWord = CardState;
/** The same, from the code `acceptProposal` stopped with. */
export const undecidedBy = (code: string): Undecided =>
  code === "stale"
    ? "stale"
    : code === "no-such-proposal"
      ? "gone"
      : code === "P0-unregistered-tool"
        ? "by-hand"
        : "failed";
/** Accepts or rejects what waits in the Bandeja (`inbox.accept`, `inbox.reject`): the agent's own, as the Bandeja's
 * buttons do; what came of each, with `error` (`Undecided`) when nothing did. */
export interface InboxDecider {
  accept(proposal: string): Promise<Val>;
  reject(proposal: string): Val;
}
/**
 * What a turn may start, once the user confirmed it (P8): one of his automations that lets the assistant (`automations.run`, AU-142). What came of it.
 */
export interface AutomationStarter {
  start(automation: Val, fields: Val | undefined): Promise<Val>;
}
/**
 * Where a record comes from («¿De dónde viene?», docs/sistema.md §4.4), as the server reads it from its operation log
 * and journal (the core knows no app, A-02): facts the code keeps, never a model's word.
 */
export interface RecordOrigin {
  /** Who made it: a flow's run, the conversation, the user, an assistant by the MCP, another account's person he shares
   * the collection with, an import, the mail's connector, or Boni's own code. */
  by: OriginBy;
  at: number;
  /** The user's device, or the name of the assistant or of the other person. */
  device: string | null;
  /**
   * The flow or the automation whose run made or proposed it. `outside`: its name is of whoever made the package it came
   * in, never the owner's words (AU-145).
   */
  flow: { id: string; name: string; version: number | null; outside?: true } | null;
  /** The record that started that run (a mail), by id: the tool reads it as the models may see it. */
  input: string | null;
  /** It came through the Bandeja: when it was proposed and decided, and whether Boni accepted it alone. */
  proposal: { created: number; decided: number | null; alone: boolean } | null;
  /** The run that made or proposed it: a reply «run» draws it (task 92); null for an automation's, which it does not draw. */
  run: string | null;
}
/** A proposal waiting in the Bandeja, with where it comes from (`inbox.pending`). */
export interface PendingProposal {
  id: string;
  /** Its title as the Bandeja shows it: a reader's words, from what it read. */
  title: string;
  /** The collection it would go to (its id), when the tool says one. */
  type: string | null;
  /** When it would be: its day (YYYY-MM-DD) and its time (HH:MM), as its card in the Bandeja says them. */
  day?: string;
  start?: string;
  created: number;
  by: RecordOrigin["by"];
  flow: RecordOrigin["flow"];
  input: string | null;
  run: string | null;
  /** What it carries comes from something the owner keeps from the models: no model reads its title. */
  closed?: true;
  /** `closed` only by the rules of the row it would become (D-175): whoever proposed it may go on seeing it. */
  byRow?: true;
  /**
   * Something he keeps from them decided that it was made (`RunState.closed`), or the row it would become does not exist
   * for them: no model is told that it waits.
   */
  decided?: true;
  /** The changes a run of an automation asked for, when it is their proposal: only his card reads them, never a model. */
  asks?: RunAsks;
}
/** What the proposal of a run would do, for the card that asks his yes to it (`inbox.accept`): the app words it. */
export interface RunAsks {
  /** The automation's name. */
  name: string;
  /** How many changes of each kind; a change of a page has no collection, and `name` is the page's title. */
  counts: {
    collection: string;
    name: string | null;
    action: AskedAction;
    n: number;
  }[];
  /** The titles of the first rows it changes. */
  rows: string[];
}
export interface OriginReader {
  of(id: string): RecordOrigin | null;
  /** The proposals waiting in the Bandeja, newest first. */
  pending(): readonly PendingProposal[];
  /** The word on the card of each of these that waits and has one, checked now, all at once. */
  wordsOf?(proposals: readonly string[]): ReadonlyMap<string, ProposalWord>;
}
export interface Notifier {
  /** To the devices of this account only: the recipient is the code's, never an argument. */
  notify(text: Val): void;
}
/** Network access: only `egress` and `send` tools get one (none is registered in production yet). */
export interface Net {
  fetchText(url: string): Promise<string>;
  send(message: { to: string; subject: string; body: string }): Promise<void>;
}

export interface Caps {
  /** `origin`: where a record comes from (`entities.origin`), when the server gives it. */
  /** `service`: what the server gives an action that declares one (`ToolDef.service`), for this run. */
  read: {
    store: ReadStore;
    origin?: OriginReader;
    now?: () => number;
    /** The owner's zone: the day «hoy» is, and the one a date-time falls on. */
    zone?: string;
    /** A turn that looks first: what a search finds of his is counted apart from what is from outside (P15). */
    apart?: true;
    functions?: unknown;
    service?: unknown;
  };
  write: { store: ReadStore; writer: Writer; functions?: unknown; service?: unknown };
  write_irreversible: { store: ReadStore; writer: Writer; service?: unknown };
  egress: {
    store: ReadStore;
    net: Pick<Net, "fetchText">;
    /** Only for the tool that searches (`ToolDef.search`), in a turn that may: one question, answered from outside. */
    search?: (query: string) => Promise<{
      found: { answer: string; sources: readonly { url: string; title: string }[] };
      label: Label;
    }>;
    /** Only for the tool that reads a page (`ToolDef.page`): that one page's text, from outside. */
    page?: (address: string) => Promise<{ found: PageRead; label: Label }>;
  };
  send: { store: ReadStore; net: Pick<Net, "send"> };
  /** `leave`: only once he said yes to the card, that text to that mail's sender (reply.ts). */
  draft: { store: ReadStore; leave?: (text: string) => Promise<void> };
  schema: { store: ReadStore; schema: SchemaWriter; service?: unknown };
  memory: { store: ReadStore; memory: MemoryWriter };
  notify: { store: ReadStore; notifier: Notifier };
  /** `service`: given to the owner's hand, which starts one of his automations by his own way (P25); never in a turn. */
  flow: { store: ReadStore; flows: AutomationStarter; service?: unknown };
  flow_save: { store: ReadStore };
  /** What the server gives Boni's pieces for this account (opaque here: the core knows no app, A-02), and the
   * proposals this run has made so far. */
  piece: { pieces: unknown; proposals: () => readonly string[]; dry: boolean };
  touch: { store: ReadStore; inbox: InboxDecider; service?: unknown };
  /** The screen's actions only read: what they give, the app does (screen.ts). */
  screen: { store: ReadStore };
}

export interface ToolDef<E extends Effect = Effect> {
  name: string;
  effect: E;
  /** What it works on, in the list of actions (docs/sistema.md §4.1). */
  area: Area;
  /**
   * The server's service it runs on (pages, docs/sistema.md §4.1), opaque to the core (A-02): the caps of its effect
   * carry it as `service`, made for the run (so what it writes is the run's, and Undo takes it back).
   */
  service?: string;
  /** One line, for the planner's index. */
  describe: string;
  args: Readonly<Record<string, ArgSpec>>;
  /**
   * How it is confirmed (docs/sistema.md §4.1): P5, the owner confirms every call (deleting at the agent's request); the
   * policy decides the rest by its effect (the owner's touch is always his card, P21), and the card is painted by the code
   * from the real arguments by their roles (`confirmView`).
   */
  alwaysConfirm?: boolean;
  /**
   * In the owner's own turn it is his card first, though its effect would be done at once there (P10): what it makes is
   * for him to see whole. An assistant of the MCP, which has no card, does it as its effect says.
   */
  cardInTurn?: boolean;
  /**
   * How it is undone (`UndoWay`), or why there is nothing to undo (`none`). Every action that changes something says
   * it; one that only reads needs not.
   */
  undo?: readonly UndoWay[] | { none: string };
  /**
   * What its Undo takes back that is not in the store's operation log: the store's settings it rewrites (by key: a
   * calendar's definition, a collection's tabs). The server keeps each one it changed with the run, around `run`
   * (apps/server/src/runUndo.ts), so the action's own code never does (docs/sistema.md §4.1).
   */
  keeps?(c: { store: ReadStore }, args: Readonly<Record<string, Val>>): readonly string[];
  /**
   * Its icon in the app (a lucide-react icon's name, «Plus»): what «Buscar», «Añadir paso» and a turn's steps show by
   * its name (docs/sistema.md §4.1).
   */
  icon?: string;
  /**
   * How its card names what its arguments point at, when the core cannot read it (a calendar of Boni Calendar, by its
   * name: its id is its collection's key): by argument, the text the owner reads next to the value. Its own code, from the
   * store and the server's service, never a model's words (docs/sistema.md §4.1).
   */
  names?(
    c: { store: ReadStore; service?: unknown },
    args: Readonly<Record<string, Val>>,
  ): Readonly<Record<string, string>>;
  /**
   * What its card says of an argument that is several things in one text (a new collection's columns), read by its own
   * code: the app words it, and the text stays as the row's value.
   */
  shows?(args: Readonly<Record<string, Val>>): Readonly<Record<string, { columns: NewColumn[] }>>;
  /**
   * What the steps after it get when it was only proposed, instead of the proposal's id: a new collection's name, so that
   * what goes in it is proposed for it, and accepted after it (D-128).
   */
  proposed?(args: Readonly<Record<string, Val>>): Val | undefined;
  /**
   * The record it would leave, by field, when it was only proposed: what a step after it that names one of its fields
   * has (D-158). With no id when there is no record yet.
   */
  asked?(args: Readonly<Record<string, Val>>, store: ReadStore): Record<string, Val> | undefined;
  /** How the confirmation names the action ("Borrar", "Enviar correo"). */
  title: string;
  /** A piece that changes something (the inbox): «Probar» says what it would do instead of running it. */
  changes?: boolean;
  /** A piece that works on the record that started the flow: only in a flow a record starts (`created`). */
  record?: boolean;
  /** It runs an extension's function (the steps «Función» and «Aplicar cambios», task 93): its caps carry the
   * server's functions (`functions`), as a piece's carry Boni's pieces. */
  functions?: boolean;
  /** How many rows one call writes, when it may be more than one (a function's change set, task 93): the policy
   * counts each for P11. */
  rows?(args: Readonly<Record<string, Val>>): number;
  /** What a confirmation and a proposal leave out of the arguments (`arg` or `arg.field`), declared by the tool's own
   * code, never by a plan: what it keeps only to make the call, which says nothing to the owner (a function's data and the
   * fingerprint of its set, task 93). The policy still sees them whole. */
  hide?: readonly string[];
  /**
   * What it gives may be shown to a reader whole, images too (`files.read`: a file the owner dropped; A-24): only in his own
   * turn, on a file the screen gave, never in a flow or from outside (P23). Its `{ image: ref }` are the only images
   * a reader of the run is shown.
   */
  sees?: boolean;
  /**
   * What it gives joins values of its own code with texts from outside, each with its label (`money.month`: how many
   * lines are left, and what the bank wrote on them), and the next steps go by the first. A turn's rows label an
   * action's answer whole, so its plan runs step by step (`TURN_STEPS`, «tool»).
   */
  mixed?: boolean;
  /**
   * It asks the internet through the account's own searcher (`web.search`, docs/internet.md IN-32): where it goes is the
   * code's and no argument, and P33 alone decides it.
   */
  search?: boolean;
  /**
   * It reads one page of the internet at the address he wrote (`web.read`, docs/internet.md IN-33): P35 alone decides it.
   */
  page?: boolean;
  /**
   * It reads across the whole account without naming a collection (what falls on some days, the last changes, a page):
   * only in the owner's own turn on a personal device, or for one of his assistants (P30). Whatever runs by itself
   * says which collections it reads, so its page can say what it reaches (`accessList.ts`).
   */
  wide?: boolean;
  /**
   * What it gives is only for him to see (`calendar.free`, DT-55): a plan may put it whole in a text reply and nowhere
   * else. With a condition, a function or a write on it, whether a step ran or what it left would tell a model what it
   * is. The names are the parts that may go in a text he sends to somebody (`copy`).
   */
  onlyShown?: readonly string[];
  /** The parts a plan may ask of the one value it gives, each that value itself: "$s1.id" is "$s1" (D-156). */
  goesBy?: readonly string[];
  /**
   * It saves what an automation's run proposed (AU-193): only the owner's acceptance of that proposal runs it (origin
   * `accepted`, P28), and its removals are the confirmation P5 asks for (`Call.ofRun`). Any other origin is refused.
   */
  acceptsRun?: boolean;
  /**
   * Only the owner's acceptance of a proposal made by code runs it, as `acceptsRun`'s (P28), and it is told to no planner
   * and no flow. Its Undo brings the proposal back.
   */
  acceptedOnly?: boolean;
  run(caps: Caps[E], args: Readonly<Record<string, Val>>, extra: Label): Val | Promise<Val>;
}

/**
 * A piece of Boni ends its run here, as done (docs/sistema.md §4.2: the guide's rule says not to read this sender):
 * the steps after it do not run, and the run's log says where and why. Only a piece may end a run.
 */
export class EndRun extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** The owner does not let those a step is for (an automation, an assistant) do it in that collection (DT-21). */
export const NOT_LET = "not-let";

export class ToolRegistry {
  private tools = new Map<string, ToolDef>();
  private frozen = false;

  /** Every tool's name. */
  names(): string[] {
    return [...this.tools.keys()];
  }

  /** Refuses (throws) anything not fully classified: the server must not start with it. */
  register<E extends Effect>(def: ToolDef<E>): this {
    if (this.frozen) throw new Error("the registry is frozen");
    if (!/^[a-z]+(\.[a-z_]+)+$|^[a-z]+$/.test(def.name)) throw new Error(`tool name ${def.name}`);
    if (this.tools.has(def.name)) throw new Error(`tool ${def.name} twice`);
    if (!(EFFECTS as readonly string[]).includes(def.effect))
      throw new Error(`tool ${def.name}: unclassified effect`);
    if (!(AREAS as readonly string[]).includes(def.area))
      throw new Error(`tool ${def.name}: no area`);
    if (
      def.service &&
      !["read", "write", "write_irreversible", "schema", "touch", "flow"].includes(def.effect)
    )
      throw new Error(`tool ${def.name}: a service in a ${def.effect} tool`);
    if (!def.describe || !def.title) throw new Error(`tool ${def.name}: no description`);
    for (const [name, a] of Object.entries(def.args)) {
      if (!/^[a-z][a-z_]{0,30}$/.test(name))
        throw new Error(`tool ${def.name}: argument name ${name}`);
      if (!(ARG_ROLES as readonly string[]).includes(a?.role))
        throw new Error(`tool ${def.name}: argument ${name} has no role`);
      if (!a.describe) throw new Error(`tool ${def.name}: argument ${name} has no description`);
      // Somewhere to send things is only for tools that send things.
      if (DESTINATION_ROLES.includes(a.role) && def.effect !== "egress" && def.effect !== "send")
        throw new Error(`tool ${def.name}: a destination in a ${def.effect} tool`);
    }
    if ((def.search || def.page) && def.effect !== "egress")
      throw new Error(`tool ${def.name}: a search or a page in a ${def.effect} tool`);
    if (
      (def.effect === "egress" || def.effect === "send") &&
      !def.search &&
      !Object.values(def.args).some((a) => DESTINATION_ROLES.includes(a.role))
    )
      throw new Error(`tool ${def.name}: ${def.effect} without a destination argument`);
    this.tools.set(def.name, def as unknown as ToolDef);
    return this;
  }
  freeze(): this {
    this.frozen = true;
    return this;
  }
  get(name: string): ToolDef | null {
    return Object.hasOwn(Object.fromEntries(this.tools), name)
      ? (this.tools.get(name) ?? null)
      : null;
  }
  all(): ToolDef[] {
    return [...this.tools.values()];
  }
  args(name: string) {
    const t = this.get(name);
    if (!t) return null;
    return {
      names: Object.keys(t.args),
      required: Object.entries(t.args)
        .filter(([, a]) => a.required)
        .map(([n]) => n),
      objects: Object.entries(t.args)
        .filter(([, a]) => a.role === "definition")
        .map(([n]) => n),
      ...(t.onlyShown ? { onlyShown: t.onlyShown } : {}),
      ...(t.goesBy ? { goesBy: t.goesBy } : {}),
    };
  }
}

// ---------------------------------------------------------------- entities as values

/**
 * A new collection's columns as a model writes them, «Autor: text; Estado: select (Por leer, Leído)»: one is its name,
 * its kind and, for a list, its options. What does not read so is refused, never guessed.
 */
export function columnsSaid(text: Json): NewColumn[] {
  if (text === null || text === "") return [];
  if (typeof text !== "string") throw new ToolError("bad-argument");
  // Cut at «;» and at each line, but not inside a list's options.
  const cut = [""];
  let inside = false;
  for (const ch of text) {
    if (ch === "(" || ch === ")") inside = ch === "(";
    if (!inside && (ch === ";" || ch === "\n")) cut.push("");
    else cut[cut.length - 1] += ch;
  }
  const parts = cut.map((p) => p.trim()).filter(Boolean);
  if (parts.length > MAX_NEW_COLUMNS) throw new ToolError("too-many-columns");
  const columns = parts.map((p) => {
    // Its kind is after a colon; its name may have one, or a parenthesis («Nota (1-5): number»).
    for (let i = p.indexOf(":"); i > 0; i = p.indexOf(":", i + 1)) {
      const m = /^([a-z]+)\s*(?:\(([^)]*)\))?$/.exec(p.slice(i + 1).trim());
      if (!m) continue;
      const options = m[2]?.split(",").filter((o) => o.trim());
      try {
        return newColumn({
          name: p.slice(0, i),
          type: m[1] as string,
          ...(options ? { options } : {}),
        });
      } catch (e) {
        if (e instanceof NewCollectionError) throw new ToolError(e.code);
        throw e;
      }
    }
    throw new ToolError("bad-columns");
  });
  if (columns.some((c, i) => columns.findIndex((x) => sameName(x.name, c.name)) !== i))
    throw new ToolError("column-taken");
  return columns;
}

/** A flow's name is the owner's, or Boni's: he saved it (D-41); a package's automation's, of whoever made it. */
const flowName = (f: NonNullable<RecordOrigin["flow"]>): Val =>
  leaf(f.name, {
    ...flowLabel(f.id),
    ...(f.outside ? { integrity: "external" as const } : {}),
  });

/**
 * A proposal waiting in the Bandeja as a model may see it (`inbox.pending`, and the screen's cards, F9): its title as
 * a reader's words from what it read (from outside), its collection by the name a model knows it by, when, who, the
 * record that started it and its run; never what it would write. Null for one whose collection the models may not see,
 * and for one that is there for something closed to them.
 */
export function pendingVal(p: PendingProposal, store: ReadStore): Val | null {
  if (p.decided) return null;
  const code = codeLabel("inbox");
  const types = store.schema().types;
  const def = p.type ? types[p.type] : undefined;
  if (p.type && !def) return null;
  const m = p.input ? store.get(p.input) : null;
  return rec(
    {
      id: leaf(p.id, code),
      // A reader's words from what it read (a mail): marked as from outside.
      title: leaf(p.title, {
        ...label("external", "personal", [{ kind: "model", id: p.id }]),
        ...(p.closed ? { noModel: true as const } : {}),
      }),
      collection: leaf(def ? typeName(def) : null, code),
      proposed: leaf(new Date(p.created).toISOString(), code),
      by: leaf(p.by, code),
      who: p.flow ? flowName(p.flow) : leaf(null, code),
      run: leaf(p.run, code),
      flow: p.flow
        ? rec(
            {
              id: leaf(p.flow.id, code),
              name: flowName(p.flow),
              version: leaf(p.flow.version, code),
            },
            code,
          )
        : leaf(null, code),
      input:
        m && m.entity.deleted === undefined ? entityVal(m, types[m.entity.type]) : leaf(null, code),
    },
    code,
  );
}

/** An entity as a record: one value per field (by key) with that field's label, read at this version. */
export function entityVal(s: StoredEntity, def: TypeDef | undefined): Val {
  const code = codeLabel("store");
  const at = { e: s.entity.id, v: s.entity.version, t: s.entity.type };
  const fields: Record<string, Val> = {
    id: leafFrom(s.entity.id, code, at),
    type: leaf(def ? typeName(def) : s.entity.type, code),
  };
  for (const f of def?.fields ?? []) {
    if (f.hidden || f.archived) continue;
    const v = s.entity.values[f.id];
    if (v === undefined) continue;
    const l = s.labels[f.id] ?? code;
    const from = { ...at, f: f.id };
    // A select's value by its option's name ("Leído", not "o_leido"); writes take the name back.
    const option = (id: unknown) => f.options?.find((o) => o.id === id);
    if (f.type === "select" && option(v)) {
      const o = option(v) as NonNullable<ReturnType<typeof option>>;
      fields[fieldName(f)] = leafFrom(o.name, join(l, o.label), from);
    } else if (f.type === "multiselect" && Array.isArray(v)) {
      const opts = v.map(option);
      fields[fieldName(f)] = leafFrom(
        v.map((id, i) => opts[i]?.name ?? id) as Json,
        join(l, ...opts.flatMap((o) => (o ? [o.label] : []))),
        from,
      );
    } else fields[fieldName(f)] = leafFrom(v as Json, l, from);
  }
  if (s.entity.body !== undefined)
    fields.body = leafFrom(s.entity.body, s.labels[BODY] ?? code, { ...at, f: BODY });
  return rec(fields, code);
}

/**
 * A record as a write would leave it (`entityVal`), for a write that was only proposed: the one there is, if any, with
 * each value asked for by its field's name and its own label. One left empty is not there, as in any record (`emptyField`).
 */
function askedFields(
  store: ReadStore,
  def: TypeDef | undefined,
  values: Val | undefined,
  had?: StoredEntity,
): Record<string, Val> | undefined {
  if (!def || values?.t !== "rec") return undefined;
  const now = had ? entityVal(had, def) : null;
  const fields: Record<string, Val> =
    now?.t === "rec" ? { ...now.fields } : { type: leaf(typeName(def), codeLabel("store")) };
  const shut = closedHere(store, def, had);
  // As the store would label it, and as the models would read it from there.
  const seen = (l: Label, f?: FieldDef | null): Label => ({
    ...raiseSensitivity(raiseSensitivity(l, def.sensitivity), f?.sensitivity ?? "public"),
    ...(shut || l.noModel ? { noModel: true as const } : {}),
  });
  for (const [k, v] of Object.entries(values.fields)) {
    const l = deepLabel(v);
    const f = k === "body" || k === "$body" ? null : fieldByName(def, k);
    if (f === undefined) return undefined;
    const said = f ? namedValue(store, f, plain(v)) : plain(v);
    const options = (Array.isArray(said) ? said : [said]).map((id) =>
      f?.options?.find((o) => o.id === id),
    );
    const named = (id: unknown, i: number) => options[i]?.name ?? id;
    const value = Array.isArray(said) ? said.map(named) : named(said, 0);
    if (value === null) {
      delete fields[f ? fieldName(f) : "body"];
      continue;
    }
    const refs = readFrom(v);
    const kept: Val =
      v.t === "v" ? v : { ...leaf(null, l, v.derived), ...(refs.length ? { refs } : {}) };
    // The text it had is in how the new one is made safe, so it is made of both.
    const was = f ? undefined : had?.labels[BODY];
    fields[f ? fieldName(f) : "body"] = {
      ...(kept as Extract<Val, { t: "v" }>),
      value: (typeof value === "string" && lowIntegrity(l)
        ? neutralize(value, f ? undefined : had?.entity.body)
        : value) as Json,
      label: seen(
        join(l, ...(was ? [was] : []), ...options.flatMap((o) => (o ? [o.label] : []))),
        f,
      ),
    };
  }
  return fields;
}

/** The record an argument names by its id, if it is there. */
const recordAt = (store: ReadStore, id: Val | undefined): StoredEntity | undefined => {
  const s = id?.t === "v" && typeof id.value === "string" ? store.get(id.value) : undefined;
  return s && s.entity.deleted === undefined ? s : undefined;
};

/**
 * What an answer has of a field that a record a step gave, or that was only asked for (`Val.asked`), does not carry: null
 * when it is empty (`entityVal` leaves out what is), closed as the record is, also one with nothing else in it (D-133).
 * Undefined for a field its collection has not, or hidden from the models, and for one the record does have: some
 * tools give a record in part (what is on his screen).
 */
export function emptyField(store: ReadStore, row: Val, name: string): Val | undefined {
  const fields = row.t === "rec" ? row.fields : row.t === "v" ? row.asked : undefined;
  if (!fields) return undefined;
  const s = recordAt(store, fields.id);
  const { types } = store.schema();
  const type = row.t === "v" && fields.type ? plain(fields.type) : null;
  const def = s ? types[s.entity.type] : Object.values(types).find((t) => typeName(t) === type);
  const shown = (f: FieldDef) => !f.hidden && !f.archived && fieldName(f) === name;
  if (!def || !(name === "body" || def.fields.some(shown))) return undefined;
  const now = s && row.t === "rec" ? entityVal(s, def) : null;
  if (now?.t === "rec" && now.fields[name]) return undefined;
  const l = deepLabel(row);
  return leaf(null, closedHere(store, def, s) ? { ...l, noModel: true } : l);
}

/** Whether the models only know that a record exists, or that one made now in its collection would. */
const closedHere = (store: ReadStore, def: TypeDef, s: StoredEntity | undefined): boolean =>
  s ? Object.values(s.labels).some((l) => l.noModel) : !!store.opaqueIn?.([def.id]);

const KEY = /^[a-z][a-z0-9_]{0,40}$/;

/**
 * Every collection a word may mean, whoever may know of it: for what the owner lets do there, asked before the tool
 * looks for it in what is left to whom it is for.
 */
export const typesCalled = (types: readonly TypeDef[], said: string): TypeDef[] => [
  ...new Set([
    ...types.filter((t) => t.key === said || t.id === said),
    // Among those a tool would look in: one in the trash with that very name hides none of them.
    ...called(
      types.filter((t) => !t.system && !t.archived),
      said,
      (t) => asPlanned(t, typeName(t)),
    ),
  ]),
];

/** A collection's name as `typeName`, however it was said; as it came when it is none, or may be several. */
export function typeSaid(store: ReadStore, said: string): string {
  try {
    return typeName(typeByKey(store, said));
  } catch {
    return said;
  }
}
/** The same for a field of `def` (`fieldName`); "title", "body" and an id stay. */
export function fieldSaid(def: TypeDef, said: string): string {
  if (said === "title" || said === "body" || said === "$body") return said;
  if (def.fields.some((f) => !f.archived && (f.id === said || f.key === said))) return said;
  const f = fieldByName(def, said);
  return f ? fieldName(f) : said;
}

/**
 * A call's arguments with the collection and the fields they name by the names the tools go by, however they were said
 * (D-103): done once, before anything judges the call, keeps it or shows it, so what is asked for «Libros leídos» is
 * asked for `libro` to the policy, to what the owner lets do there and on the card. A name that is none, or may be
 * several, stays as it came: the tool refuses it.
 */
export function asNamed(
  store: ReadStore,
  tool: Pick<ToolDef, "args">,
  args: Record<string, Val>,
): Record<string, Val> {
  const out = { ...args };
  const types = store.schema().types;
  const word = (v: Val | undefined) =>
    v?.t === "v" && typeof v.value === "string" ? v.value : null;
  const said = (v: Val, name: string): Val => (v.t === "v" ? { ...v, value: name } : v);
  let def: TypeDef | undefined;
  for (const [k, v] of Object.entries(args)) {
    const role = tool.args[k]?.role;
    const type = role === "type" ? word(v) : null;
    if (type !== null) {
      const name = typeSaid(store, type);
      def ??= Object.values(types).find((t) => typeName(t) === name);
      if (name !== type) out[k] = said(v, name);
    }
    if (role === "entity") {
      const of = store.get(word(v) ?? "")?.entity.type;
      if (of) def ??= types[of];
    }
    // A block of a page names its collection inside.
    if (role === "definition" && v.t === "rec") {
      const at = v.fields.collection;
      const type = word(at);
      if (at && type !== null)
        out[k] = { ...v, fields: { ...v.fields, collection: said(at, typeSaid(store, type)) } };
    }
  }
  if (!def) return out;
  for (const [k, v] of Object.entries(args)) {
    const role = tool.args[k]?.role;
    const field = role === "field" ? word(v) : null;
    if (field !== null) out[k] = said(v, fieldSaid(def, field));
    if (k !== "values" || v.t !== "rec") continue;
    const fields: Record<string, Val> = {};
    for (const [name, x] of Object.entries(v.fields)) {
      const now = fieldSaid(def, name);
      // Said twice, each its way, both stay as they came: the write refuses them (`toWrites`).
      fields[now in fields || (now !== name && now in v.fields) ? name : now] = x;
    }
    out[k] = { ...v, fields };
  }
  return out;
}

/**
 * A call in the owner's words while it runs (docs/conversacion.md §3.5): each argument by its role, as the owner named what it
 * points at (a collection's name, a record's title, a field's name) or as the text it is. Data that each app words in
 * its language; what cannot be read yet (a reference to a step still to run, an unknown key) is left out.
 */
export interface StepWords {
  tool: string;
  args: Record<string, string>;
  /** The action's icon, from its definition (`ToolDef.icon`): what the turn's step shows beside its words. */
  icon?: string;
}
const WORD_MAX = 60;
const cut = (s: string) => (s.length > WORD_MAX ? `${s.slice(0, WORD_MAX - 1)}…` : s);
const titleIn = (def: TypeDef, values: Record<string, unknown>): string | null => {
  for (const [k, v] of Object.entries(values)) {
    const f = fieldByName(def, k) ?? def.fields.find((x) => x.id === k);
    if (f?.id === def.titleField && typeof v === "string" && v) return v;
  }
  return null;
};

/** The names of the fields a filter written by a model compares, in its order, each once. */
function fieldsNamed(def: TypeDef, where: unknown): string[] {
  if (!where || typeof where !== "object" || Array.isArray(where)) return [];
  const names = Object.entries(where).flatMap(([k, v]) => {
    const f = fieldByName(def, k);
    if (f) return [f.name];
    return k === "or" && Array.isArray(v) ? v.flatMap((x) => fieldsNamed(def, x)) : [];
  });
  return [...new Set(names)];
}

export function stepWords(
  store: ReadStore,
  tool: ToolDef,
  args: Readonly<Record<string, Val>>,
): StepWords {
  const out: Record<string, string> = {};
  let def: TypeDef | undefined;
  for (const [k, spec] of Object.entries(tool.args)) {
    const v = args[k];
    if (spec.role !== "type" || !v) continue;
    try {
      def = typeByKey(store, str(v));
      out[k] = cut(def.name);
    } catch {
      // A collection the planner named wrong: the step says so when it runs.
    }
  }
  for (const [k, spec] of Object.entries(tool.args)) {
    const v = args[k];
    if (!v || spec.role === "type" || spec.role === "limit") continue;
    const x = plain(v);
    if (spec.role === "entity" || spec.role === "page") {
      // By its id, or a record a tool gave whole (`screen.open`).
      const id =
        typeof x === "string"
          ? x
          : x && typeof x === "object" && !Array.isArray(x) && typeof x.id === "string"
            ? x.id
            : null;
      const s = id ? store.get(id) : null;
      const d = s ? store.schema().types[s.entity.type] : undefined;
      const title = s && d ? s.entity.values[d.titleField] : undefined;
      if (typeof title === "string" && title) out[k] = cut(title);
      def ??= d;
    } else if (spec.role === "field") {
      const f = def && typeof x === "string" ? fieldByName(def, x) : undefined;
      if (f) out[k] = cut(f.name);
    } else if (k === "where" && spec.role === "definition") {
      // What a filter goes by, in the names of its fields: its values are many and in the model's own form.
      const names = def ? fieldsNamed(def, x) : [];
      if (names.length) out[k] = cut(names.join(", "));
    } else if (x && typeof x === "object" && !Array.isArray(x)) {
      // The values a record is written with: its title among them.
      const title = def ? titleIn(def, x) : null;
      if (title) out.title = cut(title);
    } else if (typeof x === "string" || typeof x === "number" || typeof x === "boolean")
      out[k] = cut(String(x));
  }
  return { tool: tool.name, args: out, ...(tool.icon ? { icon: tool.icon } : {}) };
}

const str = (v: Val | undefined, code = "bad-argument"): string => {
  const x = v ? plain(v) : null;
  if (typeof x !== "string" || !x) throw new ToolError(code);
  return x;
};
const optNum = (v: Val | undefined, def: number, max: number): number => {
  if (!v) return def;
  const x = plain(v);
  if (typeof x !== "number" || !Number.isInteger(x) || x < 1) throw new ToolError("bad-limit");
  return Math.min(x, max);
};

/** Text compared without case or accents ("Ána" contains "ana"). */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();

/** The day and the zone a filter's «today» and its date-times go by. */
const clockOf = (c: Caps["read"]): DayClock => {
  const zone = c.zone ?? "Europe/Madrid";
  return { today: wallClock(new Date((c.now ?? Date.now)()).toISOString(), zone).day, zone };
};

/**
 * The label of a record's field for what goes by it: its value's, or, of one the models only know to exist, closed also
 * when it has no such value, since that it has none is something of it.
 */
const labelIn = (s: StoredEntity, field: string): Label | undefined =>
  s.labels[field] ?? (s.labels[BODY]?.noModel ? s.labels[BODY] : undefined);

/**
 * The rows found, cut to `limit`. Cut among some closed to the models (`l`), which ones are left is something of those,
 * so each is closed as a record; the ones that are open anyway stay so when nothing is cut.
 */
function cutRows(rows: Val[], limit: number, l: Label): Val {
  const more = rows.length > limit;
  const cut = l.noModel && more;
  return {
    ...list(
      rows.slice(0, limit).map((r) => (cut ? { ...r, label: { ...r.label, noModel: true } } : r)),
      l,
    ),
    ...(more ? { more: true } : {}),
  };
}

/**
 * The records `field` with `equals` or `contains` and `where` keep, both holding, and the labels the decision read: of
 * every record, those of every field compared, kept or not (what is left out says something too).
 */
function matching(
  store: ReadStore,
  def: TypeDef,
  a: Readonly<Record<string, Val>>,
  clock: DayClock,
): { kept: StoredEntity[]; read: Label[] } {
  // Their values alone: a text is read only for the records a query gives back (task 173, A-49).
  let kept = store.list(def.id, { body: false });
  const read: Label[] = [];
  const reads = (field: string, rows: readonly StoredEntity[]) => {
    for (const s of rows) {
      const l = labelIn(s, field);
      if (l) read.push(l);
    }
  };
  if (a.where) {
    const rules = filterRules(store, typeName(def), plain(a.where));
    const typeOf = (id: string) => def.fields.find((f) => f.id === id)?.type;
    for (const f of comparedFields(rules)) reads(f, kept);
    kept = kept.filter((s) => matchesFilters(s.entity.values, typeOf, rules, clock));
  }
  // Something to compare and no field: its title. Left out in silence, every record came back as if it had it.
  const field = a.field ? str(a.field) : a.equals || a.contains ? "title" : null;
  if (field === null) return { kept, read };
  const f = fieldByName(def, field);
  if (!f) throw new ToolError("unknown-field");
  const said = a.equals ? plain(a.equals) : null;
  // A done box is ticked or not, however it is said; anything else would quietly find nothing (D-156).
  const box =
    f.type === "checkbox" && a.equals ? (said === null ? false : boxSaid(said)) : undefined;
  if (f.type === "checkbox" && a.equals && box === undefined) throw new ToolError("unknown-value");
  const given = box ?? said;
  // A day is asked for as in `where`: «today» and «next_7_days» are those days, and what is no day is refused.
  if ((f.type === "date" || f.type === "datetime") && a.equals && said !== null) {
    const rules = filterRules(store, typeName(def), { [f.key]: { is: said } });
    reads(f.id, kept);
    const kind = () => f.type;
    return { kept: kept.filter((s) => matchesFilters(s.entity.values, kind, rules, clock)), read };
  }
  const want = JSON.stringify(namedValue(store, f, given));
  const { contains } = a;
  reads(f.id, kept);
  return {
    kept: kept.filter((s) => {
      const v = s.entity.values[f.id] ?? null;
      if (contains) {
        const part = plain(contains);
        if (typeof part !== "string" || !part) throw new ToolError("bad-argument");
        return typeof v === "string" && fold(v).includes(fold(part));
      }
      // A checkbox nobody has ever ticked holds no value: it is unticked, as the views' `unchecked` says.
      if (f.type === "checkbox" && given === false) return v !== true;
      return JSON.stringify(v) === want;
    }),
    read,
  };
}

/** What a list is ordered by (`sort`), with the labels of what the order read: which come first says something too. */
function ordered(
  def: TypeDef,
  a: Readonly<Record<string, Val>>,
  rows: StoredEntity[],
): { rows: StoredEntity[]; read: Label[] } {
  if (!a.sort) return { rows, read: [] };
  const f = fieldByName(def, str(a.sort));
  // By the names of the records it points to, which this list does not have.
  if (!f || f.type === "relation") throw new ToolError("unknown-field");
  const order = a.order ? plain(a.order) : "asc";
  if (order !== "asc" && order !== "desc") throw new ToolError("bad-option");
  const by = new Map(rows.map((s) => [s.entity.id, s]));
  const sorted = sortRows(
    rows.map((s) => ({ id: s.entity.id, values: s.entity.values })),
    def,
    { layout: "table", sort: { field: f.id, desc: order === "desc" } },
  );
  return {
    rows: sorted.map((r) => by.get(r.id) as StoredEntity),
    read: rows.flatMap((s) => labelIn(s, f.id) ?? []),
  };
}

/** The label of what `entities.query` finds: the query's, with every value its filter and its order compared. */
const queryListLabel = (read: readonly Label[]): Label =>
  read.length ? join(codeLabel("query"), ...read) : codeLabel("query");

/** What `entities.query` finds, all of it in its order, and the label of the list. */
function queried(
  store: ReadStore,
  a: Readonly<Record<string, Val>>,
  clock: DayClock,
): { def: TypeDef; rows: StoredEntity[]; label: Label } {
  const def = typeByKey(store, str(a.type));
  const { kept, read } = matching(store, def, a, clock);
  const { rows, read: sorted } = ordered(def, a, kept);
  return { def, rows, label: queryListLabel([...read, ...sorted]) };
}

/**
 * The label `entities.query` gives the list it finds, with these arguments, over the store as it is: what a turn on the
 * new engine gives each item of that list walked as what decided it (AU-143, `TurnOnNew.walked`), as the old one did.
 */
export function queryLabel(store: ReadStore, a: Record<string, Val>, clock: DayClock): Label {
  return queried(store, a, clock).label;
}

/** How many groups a count by a field gives at most: what a chart of the conversation draws. */
const MAX_GROUPS = 40;
/** The day, the Monday of the week or the month («2026-10») that a date falls on. */
function spanStart(day: string, every: string): string {
  if (every === "day") return day;
  return every === "week" ? addDays(day, 1 - isoWeekday(day)) : day.slice(0, 7);
}
/**
 * The groups of `kept` by a field, a number each, as a chart's two lists (D-192): a date by its month, week or day in
 * order; an option in the options' order; anything else the most first. All of it goes by every value read: which
 * groups there are, and how many, says something of each (as a count, `entities.aggregate`).
 */
function grouped(
  c: { store: ReadStore } & Parameters<typeof clockOf>[0],
  f: FieldDef,
  every: string,
  kept: readonly StoredEntity[],
  number: (rows: readonly StoredEntity[]) => number,
  read: Label[],
): Val {
  if (!["day", "week", "month"].includes(every)) throw new ToolError("bad-option");
  const dated = f.type === "date" || f.type === "datetime" || f.type === "dates";
  const { zone } = clockOf(c);
  const schema = c.store.schema();
  const nameOf = (v: unknown): Json => {
    if (v === undefined || v === null || v === "") return f.type === "checkbox" ? false : NO_VALUE;
    if (dated) return spanStart(wallClock(String(v), zone).day, every);
    const option = f.options?.find((o) => o.id === v);
    if (option) {
      read.push(option.label);
      return option.name;
    }
    // An option taken away since: its id says nothing to anybody.
    if (f.options) return NO_VALUE;
    if (f.type === "relation") {
      const to = c.store.get(String(v));
      const title = to && schema.types[to.entity.type]?.titleField;
      if (!to || !title) return NO_VALUE;
      // Whether it is still there is something of it too.
      read.push(labelIn(to, title) ?? codeLabel("store"));
      if (to.entity.deleted !== undefined) return NO_VALUE;
      return String(to.entity.values[title] ?? NO_VALUE);
    }
    return typeof v === "object" ? JSON.stringify(v) : (v as Json);
  };
  const groups = new Map<Json, StoredEntity[]>();
  for (const s of kept) {
    const l = labelIn(s, f.id);
    if (l) read.push(l);
    const v = s.entity.values[f.id];
    // Once in each group, whatever it has of it: two days of one month are one record of that month.
    for (const name of new Set((Array.isArray(v) ? (v.length ? v : [""]) : [v]).map(nameOf))) {
      const had = groups.get(name);
      if (had) had.push(s);
      else groups.set(name, [s]);
    }
  }
  const all = [...groups].map(([name, rows]) => ({ name, value: number(rows) }));
  const order = (x: Json) =>
    x === NO_VALUE ? Number.MAX_SAFE_INTEGER : (f.options?.findIndex((o) => o.name === x) ?? 0);
  if (dated)
    // The ones with no day go last: in the options' order, as they do below.
    all.sort((a, b) =>
      a.name === NO_VALUE ? 1 : b.name === NO_VALUE ? -1 : String(a.name) < String(b.name) ? -1 : 1,
    );
  else if (f.options) all.sort((a, b) => order(a.name) - order(b.name));
  else all.sort((a, b) => b.value - a.value);
  // Of many days, the last ones; of many names, the biggest.
  const shown = dated ? all.slice(-MAX_GROUPS) : all.slice(0, MAX_GROUPS);
  const l = join(codeLabel("count"), ...read);
  return rec(
    {
      labels: list(
        shown.map((g) => leaf(g.name, l)),
        l,
      ),
      values: list(
        shown.map((g) => leaf(g.value, l)),
        l,
      ),
      total: leaf(number(kept), l),
      ...(all.length > shown.length ? { left_out: leaf(all.length - shown.length, l) } : {}),
    },
    l,
  );
}
/** The group of what has nothing in the field. */
const NO_VALUE = "—";

// ---------------------------------------------------------------- the first tools

export const FIELD_KINDS: readonly FieldType[] = [
  "text",
  "longtext",
  "number",
  "money",
  "checkbox",
  "date",
  "time",
  "datetime",
  "url",
  "email",
  "phone",
  "select",
  "multiselect",
];

/**
 * Several conditions, days and amounts between two, one or another: only for what is asked in a turn. An automation's
 * plan says them in its «Colección» step, so one with it is told that it cannot be said (`convert.ts`).
 */
const WHERE = `not in an automation's plan. Several rules at once, from a day or an amount, or one of several: {"lit": {field: value, field: {"op": value}, "or": [{field: value}, {field: {"op": value}}]}}, ${WHERE_DESCRIBE}`;

export function coreTools(): ToolRegistry {
  const r = new ToolRegistry();
  r.register({
    name: "entities.query",
    icon: "ListFilter",
    effect: "read",
    area: "data",
    title: "Consultar",
    describe:
      "Entities of a type: those whose field equals a value or contains a text, and those that hold every rule of where; sort gives their order",
    args: {
      type: { role: "type", required: true, describe: "type key" },
      field: { role: "field", describe: "field key to compare (the title without it)" },
      equals: { role: "value", describe: "the value it must have" },
      contains: { role: "value", describe: "or: text the field contains (any case, any accents)" },
      where: { role: "definition", describe: WHERE },
      sort: { role: "field", describe: "field key they are ordered by" },
      order: {
        role: "option",
        describe: '"asc" (the default) or "desc" (the last or the most first)',
      },
      limit: { role: "limit", describe: "at most this many (default 50, max 200)" },
    },
    run(c, a) {
      const { store } = c;
      const { def, rows, label } = queried(store, a, clockOf(c));
      const limit = optNum(a.limit, 50, 200);
      // One more than fit, to know that it is cut: a text is read only for those given back.
      return cutRows(
        rows.slice(0, limit + 1).map((s) => entityVal(store.get(s.entity.id) ?? s, def)),
        limit,
        label,
      );
    },
  });
  r.register({
    name: "entities.get",
    icon: "FileText",
    effect: "read",
    area: "data",
    title: "Leer",
    describe: "One entity by id",
    args: { id: { role: "entity", required: true, describe: "entity id" } },
    run({ store }, a) {
      const s = store.get(str(a.id));
      if (!s || s.entity.deleted !== undefined) throw new ToolError("not-found");
      return entityVal(s, store.schema().types[s.entity.type]);
    },
  });
  r.register({
    name: "entities.origin",
    icon: "Route",
    effect: "read",
    area: "data",
    title: "De dónde viene",
    describe:
      "Where a record comes from (the owner asks «¿de dónde viene?», «¿quién lo apuntó?»): who made it, in a word (who: the flow's name, the assistant's or the device's; when null, say by in words: chat is the conversation, user is the owner himself, boni is Boni on its own, import an import, connector the mail's connector; never show by's code), when (at), the flow whose run made or proposed it (flow.name), the record that started that run (input: the mail, as entities.get gives it), when it was proposed and accepted from the inbox (proposed, accepted; alone: Boni accepted it on its own), and its run (a reply «run» draws it)",
    args: { id: { role: "entity", required: true, describe: "entity id" } },
    run({ store, origin }, a) {
      const id = str(a.id);
      const s = store.get(id);
      if (!s || s.entity.deleted !== undefined) throw new ToolError("not-found");
      const o = origin?.of(id);
      if (!o) throw new ToolError("not-found");
      const code = codeLabel("origin");
      const when = (ms: number | null) =>
        leaf(ms === null ? null : new Date(ms).toISOString(), code);
      // What started it, only as the models may see it: closed to them, it is not named.
      const m = o.input ? store.get(o.input) : null;
      const input =
        m && m.entity.deleted === undefined
          ? entityVal(m, store.schema().types[m.entity.type])
          : leaf(null, code);
      return rec(
        {
          by: leaf(o.by, code),
          // Who, in a word: the flow by its name, the assistant or the device; never the code `by` says it with.
          who: o.flow ? flowName(o.flow) : leaf(o.device, code),
          run: leaf(o.run, code),
          at: when(o.at),
          device: leaf(o.device, code),
          flow: o.flow
            ? rec(
                {
                  id: leaf(o.flow.id, code),
                  name: flowName(o.flow),
                  version: leaf(o.flow.version, code),
                },
                code,
              )
            : leaf(null, code),
          input,
          proposed: when(o.proposal?.created ?? null),
          accepted: when(o.proposal?.decided ?? null),
          alone: leaf(o.proposal?.alone ?? false, code),
        },
        code,
      );
    },
  });
  r.register({
    name: "inbox.pending",
    icon: "Inbox",
    effect: "read",
    area: "inbox",
    title: "En la Bandeja",
    describe:
      "The proposals waiting in the owner's inbox (Bandeja), newest first, each with where it comes from: its title and collection, when it was proposed (proposed), who proposed it in a word (who: the flow's name; when null, by in words: chat is the conversation, boni is Boni on its own; never show by's code), the record that started it (input: the mail, as entities.get gives it) and its run (a reply «run» draws it). text: only those whose title has these words. The owner accepts or rejects them himself",
    args: {
      text: { role: "query", describe: "words of its title" },
      limit: { role: "limit", describe: "at most this many (default 20, max 50)" },
    },
    run({ store, origin }, a) {
      if (!origin) throw new ToolError("not-available");
      const fold = (s: string) =>
        s
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
      const words = a.text ? fold(str(a.text)).split(/\s+/).filter(Boolean) : [];
      const limit = optNum(a.limit, 20, 50);
      const code = codeLabel("inbox");
      const out: Val[] = [];
      for (const p of origin.pending()) {
        if (out.length >= limit) break;
        // Words asked of a title closed to the models would say what it says by whether it is found (D-133).
        if (words.length && p.closed) continue;
        if (!words.every((w) => fold(p.title).includes(w))) continue;
        const v = pendingVal(p, store);
        if (v) out.push(v);
      }
      return list(out, code);
    },
  });
  // The owner's touch (P21): accepting or rejecting what waits in the Bandeja, as its buttons do. The model prepares it;
  // the owner confirms it on a card that names each proposal by its title (painted by the code).
  const proposals = {
    role: "proposal" as const,
    required: true,
    describe:
      'the proposals, by their ids as "inbox.pending" gives them: one id, or list(id, id, ...)',
  };
  const each = (v: Val | undefined): string[] => {
    const x = v ? plain(v) : null;
    const ids = (Array.isArray(x) ? x : [x]).filter((y): y is string => typeof y === "string");
    if (!ids.length || ids.length > 50 || ids.length !== (Array.isArray(x) ? x.length : 1))
      throw new ToolError("bad-argument");
    return [...new Set(ids)];
  };
  /**
   * What came of each, when all could be decided. One that could not stops the plan there, saying why: a reply written
   * before it was known («Listo») never says that it was done (task 256).
   */
  const allDecided = (made: Val[]): Val => {
    const why = made.flatMap((v) => {
      const { error } = plain(v) as { error?: unknown };
      return typeof error === "string" ? [error] : [];
    });
    if (!why.length) return list(made, codeLabel("inbox"));
    if (why.length < made.length) throw new ToolError(`proposal-some-${why.length}`);
    throw new ToolError(`proposal-${why.every((x) => x === why[0]) ? why[0] : "failed"}`);
  };
  r.register({
    name: "inbox.accept",
    icon: "Check",
    undo: ["bandeja"],
    effect: "touch",
    area: "inbox",
    title: "Aceptar",
    describe:
      "Accept proposals waiting in the owner's inbox (Bandeja), as its «Aceptar» does: each is made as it was proposed. The owner confirms it on a card",
    args: { proposals },
    async run({ inbox }, a) {
      const out: Val[] = [];
      for (const id of each(a.proposals)) out.push(await inbox.accept(id));
      return allDecided(out);
    },
  });
  r.register({
    name: "inbox.reject",
    icon: "X",
    undo: ["bandeja"],
    effect: "touch",
    area: "inbox",
    title: "Rechazar",
    describe:
      "Reject proposals waiting in the owner's inbox (Bandeja), as its «Rechazar» does: nothing is made. The owner confirms it on a card",
    args: { proposals },
    run({ inbox }, a) {
      return allDecided(each(a.proposals).map((id) => inbox.reject(id)));
    },
  });
  r.register({
    name: "entities.aggregate",
    goesBy: ["value"],
    icon: "Sigma",
    effect: "read",
    area: "data",
    title: "Calcular",
    describe:
      "Count of entities of a type, or the sum of a number or money field: of all, or of those whose field equals a value and that hold every rule of where. With by, one number for each value of a field: labels and values (the two lists a chart takes) and total. Where money that goes out and money that comes in are one field, by its sign, what was spent is only what is below 0 and what was earned only what is above: the sum of all is the balance",
    args: {
      type: { role: "type", required: true, describe: "type key" },
      op: { role: "option", required: true, describe: '"count" or "sum"' },
      of: { role: "field", describe: "field key to sum" },
      field: { role: "field", describe: "field key to compare" },
      equals: { role: "value", describe: "the value it must have" },
      where: {
        role: "definition",
        describe:
          "the rules of entities.query's where, as {\"lit\": {field: value}}; not in an automation's plan either",
      },
      by: { role: "field", describe: "field key to group by, not in an automation's plan" },
      every: {
        role: "option",
        describe: 'when by is a date: "month" (the default), "week" or "day"',
      },
    },
    run(c, a) {
      const { store } = c;
      const def = typeByKey(store, str(a.type));
      const { kept, read } = matching(store, def, a, clockOf(c));
      const op = str(a.op);
      const by = a.by ? fieldByName(def, str(a.by)) : undefined;
      if (a.by && !by) throw new ToolError("unknown-field");
      const every = a.every ? str(a.every) : "month";
      if (op === "count") {
        if (by) return grouped(c, by, every, kept, (rows) => rows.length, read);
        return leaf(
          kept.length,
          read.length ? join(codeLabel("count"), ...read) : codeLabel("count"),
        );
      }
      if (op !== "sum") throw new ToolError("bad-option");
      const f = fieldByName(def, str(a.of));
      if (!f || (f.type !== "number" && f.type !== "money")) throw new ToolError("unknown-field");
      const sumOf = (rows: readonly StoredEntity[]) => {
        let total = 0;
        for (const s of rows) {
          const v = s.entity.values[f.id];
          total +=
            typeof v === "number"
              ? v
              : v && typeof v === "object" && !Array.isArray(v)
                ? v.amount
                : 0;
        }
        return Math.round(total * 100) / 100;
      };
      for (const s of kept) {
        const l = labelIn(s, f.id);
        if (l) read.push(l);
      }
      if (by) return grouped(c, by, every, kept, sumOf, read);
      return leaf(sumOf(kept), read.length ? join(codeLabel("sum"), ...read) : codeLabel("sum"));
    },
  });
  r.register({
    name: "entities.search",
    icon: "Search",
    effect: "read",
    area: "data",
    title: "Buscar",
    describe:
      "Entities whose text has these words anywhere (a mention is not what it is about); with since, only those that came in the last that many days, newest first",
    args: {
      text: { role: "query", required: true, describe: "words to look for" },
      type: { role: "type", describe: "only this type" },
      limit: { role: "limit", describe: "at most this many (default 20, max 100)" },
      since: {
        role: "limit",
        describe:
          "only those that came in (were made) in the last this many days, newest first (1 to 365)",
      },
    },
    run({ store, now, apart }, a) {
      const def = a.type ? typeByKey(store, str(a.type)) : undefined;
      const limit = optNum(a.limit, 20, 100);
      // Recent (task 71, decided 2026-11-05: a search offered too many mails): looked for among many, kept those
      // that came in within the days asked, newest first, then cut to the limit.
      const days = a.since ? optNum(a.since, 14, 365) : 0;
      // What was said to Boni is for his own apps (D-93), and no name opens it here (`typeByKey`).
      const others = Object.keys(store.schema().types).filter((id) => !isTurn({ id }));
      const ids = store.search(str(a.text), {
        ...(def ? { type: def.id } : { types: others }),
        // One more, to know that it is cut.
        limit: days || apart ? 500 : limit + 1,
      });
      const types = store.schema().types;
      let items = ids.map((id) => store.get(id)).filter((s): s is StoredEntity => s !== null);
      if (days) {
        const from = (now ?? Date.now)() - days * 86_400_000;
        items = items
          .filter((s) => s.entity.created >= from)
          .sort((x, y) => y.entity.created - x.entity.created);
      }
      const closed = store.opaqueIn?.(def ? [def.id] : others);
      const valOf = (s: StoredEntity) => entityVal(s, types[s.entity.type]);
      if (apart && !closed) {
        // Each up to the limit by itself: a mail that took the place of one of his, or made it say that there are more,
        // would be told (D-193).
        const all = items.map(valOf);
        const isHis = (v: Val) => plannerMaySee(deepLabel(v));
        const his = all.filter(isHis);
        const rows = [...his.slice(0, limit), ...all.filter((v) => !isHis(v)).slice(0, limit)];
        return {
          ...list(rows, join(codeLabel("search"), ...rows.map(deepLabel))),
          ...(his.length > limit ? { more: true as const } : {}),
        };
      }
      const rows = items.slice(0, limit + 1).map(valOf);
      // Which entities matched says something about their text: the list carries their labels. So does which did not:
      // where some are closed to the models, that none of those was found is theirs too (D-133).
      const found = rows.slice(0, limit).map(deepLabel);
      const l = join(codeLabel("search"), ...found);
      return cutRows(rows, limit, closed ? { ...l, noModel: true } : l);
    },
  });
  r.register({
    name: "schema.describe",
    icon: "Database",
    effect: "read",
    area: "data",
    title: "Ver tipos",
    describe: "The types and their fields",
    args: {},
    run({ store }) {
      const out = Object.values(store.schema().types)
        .filter((t) => !t.system && !t.archived)
        .map((t) =>
          rec(
            {
              key: leaf(t.key, t.label),
              name: leaf(t.name, t.label),
              fields: list(
                t.fields
                  .filter((f) => !f.hidden && !f.archived)
                  .map((f) =>
                    rec(
                      {
                        key: leaf(f.key, f.label),
                        name: leaf(f.name, f.label),
                        type: leaf(f.type, codeLabel("schema")),
                        ...(f.options
                          ? {
                              options: list(
                                f.options.map((o) => leaf(o.name, o.label)),
                                codeLabel("schema"),
                              ),
                            }
                          : {}),
                      },
                      codeLabel("schema"),
                    ),
                  ),
                codeLabel("schema"),
              ),
            },
            codeLabel("schema"),
          ),
        );
      return list(out, codeLabel("schema"));
    },
  });
  r.register({
    name: "entities.create",
    icon: "FilePlus",
    undo: ["run", "screen"],
    effect: "write",
    area: "data",
    title: "Crear",
    describe: "A new entity of a type; values is obj(field key, value, ...)",
    args: {
      type: { role: "type", required: true, describe: "type key" },
      values: { role: "content", required: true, describe: "obj(key, value, ...)" },
    },
    run({ writer }, a, extra) {
      return writer.create(str(a.type), a.values as Val, extra);
    },
    asked(a, store) {
      const type = a.type ? plain(a.type) : null;
      const def = Object.values(store.schema().types).find((t) => typeName(t) === type);
      return askedFields(store, def, a.values);
    },
  });
  r.register({
    name: "entities.update",
    icon: "Pencil",
    undo: ["run"],
    effect: "write",
    area: "data",
    title: "Cambiar",
    describe: "Change some fields of an entity; values is obj(field key, value, ...)",
    args: {
      id: { role: "entity", required: true, describe: "entity id" },
      values: { role: "content", required: true, describe: "obj(key, value, ...)" },
    },
    run({ writer }, a, extra) {
      const id = str(a.id);
      const read = originsOf(a.id as Val).find((o) => o.e === id)?.v;
      return writer.update(id, a.values as Val, extra, read);
    },
    asked(a, store) {
      const s = recordAt(store, a.id);
      return s && askedFields(store, store.schema().types[s.entity.type], a.values, s);
    },
  });
  r.register({
    name: "entities.append",
    icon: "PencilLine",
    undo: ["run"],
    effect: "write",
    area: "data",
    title: "Añadir texto",
    describe:
      "Add text at the end of a record's own text (its body), which stays as it was: an idea or a detail for a task or a note already there",
    args: {
      id: { role: "entity", required: true, describe: "entity id" },
      text: { role: "content", required: true, describe: "what to add, on a line of its own" },
    },
    run({ store, writer }, a, extra) {
      const id = str(a.id);
      const s = store.get(id);
      if (!s || s.entity.deleted !== undefined) throw new ToolError("not-found");
      const had = s.labels[BODY];
      // One they know only to exist keeps its text from them, so nothing they write is joined to it.
      if (had?.noModel || Object.values(s.labels).some((l) => l.noModel))
        throw new ToolError("not-writable");
      const text = str(a.text).trim();
      if (!text) throw new ToolError("bad-argument");
      const l = deepLabel(a.text as Val);
      const body = leaf(appendMarkdown(s.entity.body ?? "", text), had ? join(had, l) : l);
      return writer.update(id, rec({ body }, codeLabel("append")), extra, s.entity.version);
    },
    asked(a, store) {
      const s = recordAt(store, a.id);
      if (!s || !a.text) return undefined;
      const text = appendMarkdown(s.entity.body ?? "", String(plain(a.text)).trim());
      // The note it had is in it: it goes by that record, also if he closes it before a model reads this (task 252).
      const at = { e: s.entity.id, v: s.entity.version, t: s.entity.type, f: BODY };
      const body = { ...leafFrom(text, deepLabel(a.text), at), refs: readFrom(a.text) };
      const def = store.schema().types[s.entity.type];
      return askedFields(store, def, rec({ body }, codeLabel("append")), s);
    },
  });
  r.register({
    name: "entities.delete",
    icon: "Trash",
    undo: ["trash"],
    effect: "write",
    area: "data",
    alwaysConfirm: true,
    title: "Borrar",
    describe: "Move an entity to the trash (the owner confirms)",
    args: { id: { role: "entity", required: true, describe: "entity id" } },
    run({ writer }, a) {
      writer.remove(str(a.id));
      return leaf(true, codeLabel("delete"));
    },
  });
  r.register({
    name: "schema.create_type",
    icon: "FolderPlus",
    undo: ["run"],
    effect: "schema",
    area: "data",
    title: "Crear colección",
    describe:
      "A new collection, only when none there is fits: the user sees it whole on a card and says yes. It gives its key, for the entities.create after it",
    goesBy: ["id", "key"],
    // What a model thinks of making is for him to see whole first (D-128): his structure, not one more record.
    cardInTurn: true,
    args: {
      name: { role: "content", required: true, describe: "name the owner reads, e.g. Libros" },
      about: { role: "content", required: true, describe: "one sentence: what goes in it" },
      columns: {
        role: "content",
        describe: `its properties besides the title, few, as one text: "Autor: text; Estado: select (Por leer, Leído); Fin: date". Kinds: ${NEW_COLUMN_TYPES.join(", ")}`,
      },
      title: { role: "content", describe: "its title's name, when «Título» does not do" },
      inside: { role: "type", describe: "the collection it goes inside, whose fields it has too" },
    },
    shows(a): Record<string, { columns: NewColumn[] }> {
      const columns = a.columns ? columnsSaid(plain(a.columns)) : [];
      return columns.length ? { columns: { columns } } : {};
    },
    proposed: (a) => a.name,
    run({ schema }, a, extra) {
      const given = Object.values(a).map(deepLabel);
      const some = (v: Val | undefined) => (v && plain(v) !== null ? str(v) : undefined);
      const [title, inside] = [some(a.title), some(a.inside)];
      return schema.createType(
        {
          name: str(a.name),
          about: str(a.about).trim(),
          columns: a.columns ? columnsSaid(plain(a.columns)) : [],
          ...(title !== undefined ? { title } : {}),
          ...(inside !== undefined ? { inside } : {}),
        },
        join(extra, ...given),
      );
    },
  });
  r.register({
    name: "schema.add_field",
    icon: "Columns3",
    undo: ["run"],
    effect: "schema",
    area: "data",
    title: "Añadir campo",
    describe: `A new field of a type; kind is one of ${FIELD_KINDS.join(", ")}`,
    args: {
      type: { role: "type", required: true, describe: "type key" },
      key: { role: "value", required: true, describe: "ASCII key" },
      name: { role: "content", required: true, describe: "name the owner reads" },
      kind: { role: "option", required: true, describe: "field kind" },
      options: {
        role: "content",
        describe:
          'select and multiselect only: its options, separated by commas ("Por leer, Leído")',
      },
    },
    run({ schema }, a, extra) {
      const kind = str(a.kind) as FieldType;
      if (!FIELD_KINDS.includes(kind)) throw new ToolError("bad-option");
      return schema.addField(
        str(a.type),
        str(a.key),
        str(a.name),
        kind,
        join(deepLabel(a.key as Val), deepLabel(a.name as Val), extra),
        a.options as Val | undefined,
      );
    },
  });
  r.register({
    name: "memory.save",
    icon: "Brain",
    undo: ["run"],
    effect: "memory",
    area: "data",
    title: "Recordar",
    describe:
      "Remember something for later turns. In the user's own words (a quote of the request) it is kept; in yours, a card asks the user first and it is kept only if they say yes, so never say it is remembered: say that you ask",
    args: { text: { role: "content", required: true, describe: "what to remember" } },
    run({ memory }, a, extra) {
      return memory.save(a.text as Val, extra);
    },
  });
  r.register({
    name: "notify",
    icon: "Bell",
    undo: { none: "a notice on his devices is not taken back" },
    effect: "notify",
    area: "boni",
    title: "Avisar",
    describe: "A notification on the owner's own devices",
    args: { text: { role: "content", required: true, describe: "the text" } },
    run({ notifier }, a) {
      notifier.notify(a.text as Val);
      return leaf(true, codeLabel("notify"));
    },
  });
  return withScreenActions(r);
}

// ---------------------------------------------------------------- capabilities

/** The tags that hold nothing: one is whole where it closes. */
const VOID_TAG = /^<(?:img|embed|link|source|meta|base)\b(?:[^<>"'\n]|"[^"\n]*"|'[^'\n]*')*>/i;

/** An image as it is almost always written, whole in one line; and Obsidian's `![[note]]`, which is of his own. */
const PLAIN_IMAGE = /^!\[[^[\]\n]*\]\([^()\n]*\)/;
const EMBED = /^!\[\[[^[\]\n]*\]\](?![([])/;

/**
 * The images written in the other ways Markdown has: with brackets in their words, over several lines, or with their
 * address under a name elsewhere in the text. They become links, which load nothing by themselves. One in lines that were
 * all there stays, unless a name in the text is new, since it may be its own with another address.
 */
function unloadOddImages(text: string, lines: ReadonlySet<string>): string {
  if (!text.includes("![")) return text;
  const names = namedAddresses(text).map((name) => {
    const end = text.indexOf("\n", name.end);
    const line = text.slice(name.index, end < 0 ? text.length : end);
    return lines.has(line) && line.slice(name.end - name.index).trim() !== "";
  });
  const known = names.every(Boolean);
  return text
    .split(/(\n[ \t\r]*(?=\n))/)
    .map((part) => {
      if (!part.includes("![") || !(names.length || part.includes("]("))) return part;
      const its = part.split("\n");
      if (known && its.every((l) => !l || lines.has(l))) return part;
      return its
        .map((l) =>
          l.replace(/!\[/g, (m, at: number) => {
            const here = l.slice(at);
            return EMBED.test(here) || (PLAIN_IMAGE.test(here) && lines.has(l)) ? m : "! [";
          }),
        )
        .join("\n");
    })
    .join("");
}

/**
 * Remote resources in text that a model or the outside wrote become plain text before it is stored
 * where another program paints it (P17: Obsidian loads `![](https://…)` by itself). `had`: the text it takes the place
 * of; an image in a line that is there again word for word is not the model's, and stays as it was. By whole lines, since
 * less than that lets a model go on with an address, or with what a tag holds, from where the old one is cut.
 */
export function neutralize(text: string, had = ""): string {
  const lines = new Set(had ? had.split("\n") : []);
  const kept = (whole: string, at: number, length: number) => {
    if (!lines.size) return false;
    const from = whole.lastIndexOf("\n", at - 1) + 1;
    const next = whole.indexOf("\n", at);
    const to = next < 0 ? whole.length : next;
    return at + length <= to && lines.has(whole.slice(at === 0 ? 0 : from, to));
  };
  const plainOnes = text.replace(
    // One left open is taken to where it stops and given back: another inside it would stop there too.
    /!\[([^\]]*)(?:\]\(([^)]*)(\))?)?/g,
    (
      m,
      alt: string,
      url: string | undefined,
      end: string | undefined,
      at: number,
      whole: string,
    ) =>
      end && url !== undefined && !kept(whole, at, m.length)
        ? `${alt} (${url.replace(/:\/\//g, ":⁄⁄")})`
        : m,
  );
  return unloadOddImages(plainOnes, lines).replace(
    /<(\/?)(img|iframe|video|audio|embed|object|link|script|source|style|svg|meta|base|form)\b/gi,
    (m, slash: string, tag: string, at: number, whole: string) => {
      const own = lines.size ? VOID_TAG.exec(whole.slice(at))?.[0] : undefined;
      return own && kept(whole, at, own.length) ? m : `&lt;${slash}${tag}`;
    },
  );
}

export interface CapsContext {
  /** A turn that looks first (`Caps.read`). */
  apart?: true;
  leave?: NonNullable<Caps["draft"]["leave"]>;
  search?: NonNullable<Caps["egress"]["search"]>;
  page?: NonNullable<Caps["egress"]["page"]>;
  store: UserStore;
  run: string;
  device?: string;
  now: () => number;
  /** The owner's IANA zone: the day a protection rule's «hoy» is. */
  zone: string;
  notify?: (text: string, l: Label) => void;
  /** The label a value is saved with, given its own: the server's, which knows whose words an automation says. */
  leaves?: (l: Label) => Label;
  /**
   * Offers in the Bandeja what did not stay of a write, a person having written the same field meanwhile (DT-16).
   * Without it such a write is refused.
   */
  clashed?: (id: string, clashes: readonly Clash[], meta: OpMeta) => void;
  net?: Net;
  /** The audit action a change is made in (its operations name it). */
  action?: number;
  /** How this run starts an automation of the user's (the agent's, AU-142). */
  flows?: AutomationStarter;
  /** What the server gives Boni's pieces for this account (docs/sistema.md §4.2). */
  pieces?: unknown;
  /** What the server gives the steps that run an extension's function (task 93), for this account. */
  functions?: unknown;
  /** The proposals the run has made so far (a piece folds or accepts them). */
  proposals?: () => readonly string[];
  /** The run is «Probar»'s (a piece that changes something knows it, and changes nothing). */
  dry?: boolean;
  /** Where a record comes from (the server's, docs/sistema.md §4.4). */
  origin?: OriginReader;
  /** How the owner's touch accepts or rejects what waits in the Bandeja (the agent's, P21). */
  inbox?: InboxDecider;
  /** What the server gives an action that declares a service (`ToolDef.service`), for this run. */
  service?: unknown;
  /** The part the owner chose for a memory as he said «Sí» (never a model's choice). */
  memoryPart?: MemoryPart;
}

const lowIntegrity = (l: Label) => l.integrity === "model" || l.integrity === "external";

/** What decides whether a model may see a record, read at one moment: each collection's level, the rules, the day. */
interface Access {
  levels: Record<string, AiLevel>;
  rules: ReturnType<UserStore["aiRules"]>;
  /** Whether each rule still says what the owner chose (`filterReads`), by its id and a collection's: looked at once. */
  reads: Map<string, boolean>;
  /** What no rule opens: the levels of the assistant the store is for (`access.as`). */
  floor: Record<string, AiLevel>;
  types: Record<string, TypeDef>;
  /**
   * The owner's own store, when this one is without some of its fields (`access.as`, §6.6): his rules for the models go
   * by a record as it is, also by a field the reader does not know of.
   */
  whole: { store: UserStore; types: Record<string, TypeDef> } | null;
  /** Boni's own records, as they are told to whom the owner keeps something from. */
  own: OwnRecords;
  today: string;
  zone: string;
}
const accessNow = (store: UserStore, now: () => number = Date.now, zone = store.zone): Access => ({
  levels: store.aiAccess(),
  rules: store.aiRules(),
  reads: new Map(),
  floor: store.aiFloor(),
  types: store.schema().types,
  whole:
    wholeOf(store) === store
      ? null
      : { store: wholeOf(store), types: wholeOf(store).schema().types },
  own: ownRecords(store),
  today: wallClock(new Date(now()).toISOString(), zone).day,
  zone,
});

/** A record's level: its collection's, or the most closed of the rules it matches (`readStore`), never over the floor. */
function levelOf(s: StoredEntity, v: Access): AiLevel {
  const open = openedTo(s, v);
  const floor = v.floor[s.entity.type];
  return floor && levelRank(floor) > levelRank(open) ? floor : open;
}
function openedTo(s: StoredEntity, v: Access): AiLevel {
  const typeLevel = v.levels[s.entity.type] ?? "visible";
  if (!v.rules.length) return typeLevel;
  const line = [s.entity.type, ...ancestors({ types: v.types }, s.entity.type)];
  const mine = v.rules.filter((r) => line.includes(r.type));
  if (!mine.length) return typeLevel;
  const def = (v.whole?.types ?? v.types)[s.entity.type];
  const { values } = v.whole?.store.get(s.entity.id, { body: false })?.entity ?? s.entity;
  const typeOf = (id: string) => def?.fields.find((f) => f.id === id)?.type;
  let out: AiLevel | null = null;
  // The most closed of those that no longer say what he chose: they hold for every record, only to close it.
  let unread: AiLevel = "visible";
  for (const r of mine) {
    const key = `${r.id} ${s.entity.type}`;
    const ok = v.reads.get(key) ?? filterReads(r.filter, r.kinds, def);
    v.reads.set(key, ok);
    if (!ok) {
      if (levelRank(r.level) > levelRank(unread)) unread = r.level;
    } else if (matchesFilters(values, typeOf, r.filter as DatabaseFilter[], v))
      if (out === null || levelRank(r.level) > levelRank(out)) out = r.level;
  }
  const open = out ?? typeLevel;
  return levelRank(unread) > levelRank(open) ? unread : open;
}

/**
 * The level each record given has for the models now, all of them by the choices of this one moment: for code that reads
 * records whole (an automation) and has to say which of their values no model may have.
 */
export function levelsNow(store: UserStore): (s: StoredEntity) => AiLevel {
  const v = accessNow(store);
  return (s) => levelOf(s, v);
}

/** Whether the models only know that something of his exists: values code reads for them and they never get. */
export const someOpaque = (store: UserStore): boolean =>
  Object.values(store.aiAccess()).includes("opaque") ||
  store.aiRules().some((r) => r.level === "opaque");

/** What the owner keeps from the models now (`closedNow`). */
export interface Closed {
  /** Whether he keeps anything: with nothing closed there is nothing to ask. */
  some: boolean;
  has(id: string): boolean;
  /** Whether one of these records is closed. */
  any(ids: readonly string[]): boolean;
  /** Whether one of these words names, as a plan does, a collection where he closed something from `since` on. */
  named(words: readonly string[], since: number): boolean;
  /** Whether he closed something of any collection from `since` on. */
  since(at: number): boolean;
}

/**
 * The tools that read collections their call does not name: a page's figures, and what looks in the whole account (every
 * `wide` one). What a turn said from them may be of any collection closed since (closedSince.ts).
 */
export const UNNAMED_READS: ReadonlySet<string> = new Set([
  "pages.figures",
  "pages.read",
  "entities.dated",
  "entities.changes",
  // A calendar of a split one is named by a record's title.
  "calendars.list",
  "calendar.free",
  "money.month",
  "money.close",
]);

/**
 * Whether the owner keeps a record from the models now, by its id: what was read of it before (a memory, an answer of
 * the conversation, the rows of a run that waited) is asked this again before a model gets it. In the trash it is as
 * closed as it was. Deleted for good, only its collection is known: closed when that is, or when a rule closes some of
 * it. An id that never was a record is not closed.
 */
export function closedNow(store: UserStore): Closed {
  const v = accessNow(store);
  const byRule = v.rules.filter((r) => r.level !== "visible");
  const some = byRule.length > 0 || Object.values(v.levels).some((l) => l !== "visible");
  if (!some)
    return { some, has: () => false, any: () => false, named: () => false, since: () => false };
  const shut = (type: string) => (v.levels[type] ?? "visible") !== "visible";
  const ruled = (type: string) => {
    const line = [type, ...ancestors({ types: v.types }, type)];
    return byRule.some((r) => line.includes(r.type));
  };
  const known = new Map<string, boolean>();
  /** The records given that are not known yet, their types in one query: a record is read only where a rule may say. */
  const learn = (ids: readonly string[]) => {
    const asked = [...new Set(ids)].filter((id) => !known.has(id));
    if (!asked.length) return;
    const types = store.typesOf(asked);
    for (const id of asked) {
      const type = types.get(id);
      if (!type) known.set(id, false);
      else if (!v.rules.length || !ruled(type)) known.set(id, shut(type));
      else {
        const s = store.get(id, { body: false });
        known.set(id, s ? levelOf(s, v) !== "visible" : true);
      }
    }
  };
  const has = (id: string) => {
    learn([id]);
    return known.get(id) === true;
  };
  return {
    some,
    has,
    any(ids) {
      learn(ids);
      return ids.some((id) => known.get(id) === true);
    },
    since: (from) => [...store.aiClosedAt().values()].some((at) => at >= from),
    named(words, since) {
      const types = [...store.aiClosedAt()].flatMap(([id, at]) =>
        at >= since && v.types[id] ? [v.types[id]] : [],
      );
      return words.some((w) => called(types, w, (t) => asPlanned(t, typeName(t))).length > 0);
    },
  };
}

/**
 * A turn of the conversation keeps its replies whole, each value with its label inside: with one closed to the models
 * among them, the turn is closed too. Read by its id, it would say what no model was given when it was made.
 */
function saidClosed(s: StoredEntity | null): StoredEntity | null {
  if (s?.entity.type !== TURN) return s;
  const labels = { ...s.labels };
  for (const [k, x] of Object.entries(s.entity.values))
    if (typeof x === "string" && x.includes('"noModel":true'))
      labels[k] = { ...(labels[k] ?? codeLabel("store")), noModel: true };
  return { ...s, labels };
}

/** A collection is there unless it and every rule of it are closed. */
const typeShown = (type: string, v: Access): boolean =>
  !closedToAi(v.floor[type]) &&
  (!closedToAi(v.levels[type]) || v.rules.some((r) => r.type === type && !closedToAi(r.level)));
/**
 * Whether a record is a view of his the models are not told of. A view (docs/vistas.md) says, by its name and its slots,
 * what the collection it was made for is like (each of them, when it was made from another), and one a package brought is
 * somebody else's words.
 */
const viewKeptBack = (s: StoredEntity, v: Access): boolean =>
  s.entity.type === "view" &&
  String(s.entity.values.f_for ?? "")
    .split(" ")
    .some((m) => m === VIEW_FROM_OUTSIDE || (!!v.types[m] && !typeShown(m, v)));

/**
 * The read-only view, as the models may see it (the owner's choice, read on every call so a change applies at once).
 * Each entity has a level: its collection's (`store.aiAccess()`), or, when it matches one of the collection's
 * rules (`store.aiRules()`, Notion's filters), the most closed of the rules it matches. A `restricted` or
 * `private` entity does not exist here (not found, not listed, not in a search), and a collection whose every
 * row is closed is not in the schema; an `opaque` one is there, but every value carries `noModel`, so the planner
 * gets handles, no reader gets them, and only code computes with them. A rule that closes and no longer
 * says what he chose (a column gone or made another kind, an option taken out, a bad shape) closes every row; one that
 * opens then opens nothing.
 * A collection is at least as closed as its mother, and her rules reach her daughters' records (A-06): a list of a
 * mother never gives, nor counts, a record of a daughter closed to the models. A rule's «hoy», and the day of a
 * date-time it asks for, are the owner's in `zone` (the store's own when not given).
 */
export function readStore(
  store: UserStore,
  now: () => number = Date.now,
  zone = store.zone,
): ReadStore {
  const kept = (l: Label | undefined): Label => ({ ...(l ?? codeLabel("store")), noModel: true });
  const snapshot = () => accessNow(store, now, zone);
  type Snap = Access;
  const asSeen = (s: StoredEntity | null, v: Snap = snapshot()): StoredEntity | null => {
    if (!s) return null;
    if (viewKeptBack(s, v)) return null;
    const level = levelOf(s, v);
    if (closedToAi(level)) return null;
    if (level === "visible") return saidClosed(v.own.told(s));
    const labels: Record<string, Label> = {};
    for (const k of [...Object.keys(s.entity.values), ...Object.keys(s.labels), BODY])
      labels[k] = kept(s.labels[k]);
    return { ...s, labels };
  };
  /** What an actor given «sabe que existe» finds: nothing, since even which records a filter keeps would tell (DT-22). */
  const found = (s: StoredEntity | null, v: Snap) =>
    s && v.floor[s.entity.type] === "opaque" ? null : asSeen(s, v);
  return {
    schema: () => {
      const v = snapshot();
      return {
        types: Object.fromEntries(Object.entries(v.types).filter(([id]) => typeShown(id, v))),
      };
    },
    get: (id) => asSeen(store.get(id)),
    getMany: (ids) => {
      const v = snapshot();
      return ids.map((id) => asSeen(store.get(id), v));
    },
    list: (type, o) => {
      const v = snapshot();
      if (!typeShown(type, v) && !o?.deep) return [];
      return store.list(type, { deep: !!o?.deep, body: o?.body }).flatMap((s) => {
        const seen = found(s, v);
        return seen ? [seen] : [];
      });
    },
    search: (text, o) => {
      const v = snapshot();
      if (o?.type && !typeShown(o.type, v)) return [];
      return searchOnly(store, text, o, (s) => found(s, v) !== null && v.own.says(s, text));
    },
    opaqueIn: (types) => {
      const v = snapshot();
      const ruled = v.rules.filter((r) => r.level === "opaque");
      return types.some((type) => {
        if (!typeShown(type, v)) return false;
        if (v.levels[type] === "opaque" || v.floor[type] === "opaque") return true;
        const line = [type, ...ancestors({ types: v.types }, type)];
        return (
          ruled.some((r) => line.includes(r.type)) &&
          store.list(type, { body: false }).some((s) => levelOf(s, v) === "opaque")
        );
      });
    },
  };
}

/**
 * For the search of a model that sees what it gives and may try again (D-176): only the records it reads whole. With
 * one that has anything closed, finding it or not would tell what is in it, a word at a time (D-133).
 */
export const openOnly = (store: ReadStore): ReadStore => ({
  ...store,
  opaqueIn: () => false,
  search: (text, o) => {
    const limit = o?.limit ?? 50;
    const open = (id: string) => {
      const s = store.get(id);
      return s !== null && !Object.values(s.labels).some((l) => l.noModel);
    };
    for (let ask = limit; ; ask *= 4) {
      const found = store.search(text, { ...o, limit: ask });
      const out = found.filter(open);
      if (out.length >= limit || found.length < ask) return out.slice(0, limit);
    }
  },
});

/**
 * The ids a search finds among the records `keep` lets through, as many as asked for: what it leaves out is left out
 * before the limit, so closed records that match neither hide the others nor show by the gap they leave (task 266).
 */
function searchOnly(
  store: UserStore,
  text: string,
  o: Parameters<UserStore["search"]>[1],
  keep: (s: StoredEntity) => boolean,
): string[] {
  const limit = o?.limit ?? 50;
  const known = new Map<string, boolean>();
  const kept = (id: string) => {
    let yes = known.get(id);
    if (yes === undefined) {
      const s = store.get(id, { body: false });
      yes = s !== null && keep(s);
      known.set(id, yes);
    }
    return yes;
  };
  for (let ask = limit; ; ask *= 4) {
    const found = store.search(text, { ...o, limit: ask });
    const out = found.filter(kept);
    if (out.length >= limit || found.length < ask) return out.slice(0, limit);
  }
}

/**
 * The store with only the records the models read whole (level `visible`): the others are not found, listed nor
 * searched, those they know only to exist (`opaque`) included. For what a model tries: it chooses the conditions and is told
 * how many rows each step gave, so a row it may not read would say by those counts what it holds (task 266). Only what
 * reads records changes; the schema, the levels and what is written stay the store's.
 */
export function readWhole(
  store: UserStore,
  now: () => number = Date.now,
  zone = store.zone,
): UserStore {
  const whole = (v: Access) => (s: StoredEntity | null) =>
    s !== null && levelOf(s, v) === "visible" && !viewKeptBack(s, v) ? s : null;
  const moment = () => whole(accessNow(store, now, zone));
  const known = <T extends { id: string }>(found: T[]): T[] => {
    const seen = moment();
    return found.filter((x) => seen(store.get(x.id, { body: false })) !== null);
  };
  // Over the store it is given, whatever it is (`access.as` gives one that inherits the account's).
  const only: Partial<UserStore> = {
    get: (id, o) => moment()(store.get(id, o)),
    list: (type, o) => {
      const seen = moment();
      return store.list(type, o).filter((s) => seen(s) !== null);
    },
    entities: (type, o) => {
      const seen = moment();
      const list = store.list(type, o).filter((s) => seen(s) !== null);
      return list.map((s) => s.entity);
    },
    search: (text, o) => {
      const v = accessNow(store, now, zone);
      const seen = whole(v);
      return searchOnly(store, text, o, (s) => seen(s) !== null && v.own.says(s, text));
    },
    findByValue: (field, value) => known(store.findByValue(field, value)),
    findByTitle: (title) => known(store.findByTitle(title)),
  };
  return Object.assign(Object.create(store) as UserStore, only);
}

/**
 * The store for the changes of a plan a model wrote: one that would leave a record more open to the models than it was is
 * refused, and nothing of it stays. A rule closes a record by what a column of it holds, and one they know only to exist
 * can be written by a plan that never reads it (docs/nucleo.md §7.3): without this, its next step would read it.
 */
export function keepsClosed(store: UserStore, now: () => number = Date.now): UserStore {
  const held = <T>(id: string, change: () => T): T => {
    if (!store.aiRules().length) return change();
    const level = () => {
      const s = store.get(id, { body: false });
      return s && levelRank(levelOf(s, accessNow(store, now)));
    };
    return store.batch(() => {
      const was = level();
      const done = change();
      const is = level();
      if (was !== null && is !== null && is < was)
        throw new StoreError(
          "locked",
          "it would open to the models what a rule of the owner's closes",
        );
      return done;
    });
  };
  const only: Partial<UserStore> = {
    update: (id, ...a) => held(id, () => store.update(id, ...a)),
    merge: (id, ...a) => held(id, () => store.merge(id, ...a)),
  };
  return Object.assign(Object.create(store) as UserStore, only);
}

export function makeCaps(c: CapsContext): Caps {
  const ro = readStore(c.store, c.now, c.zone);
  const meta = {
    actor: "agent" as const,
    run: c.run,
    ...(c.device ? { device: c.device } : {}),
    ...(c.action !== undefined ? { action: c.action } : {}),
  };
  const leaves = c.leaves ?? ((l: Label) => l);
  const toWrites = (def: TypeDef, values: Val, extra: Label, had?: string) => {
    if (values.t !== "rec") throw new ToolError("values-not-a-record");
    const writes: Record<string, { value: unknown; label: Label }> = {};
    for (const [k, v] of Object.entries(values.fields)) {
      const l = leaves(join(deepLabel(v), extra));
      let value: unknown = plain(v);
      const text = k === "body" || k === "$body";
      if (typeof value === "string" && lowIntegrity(l))
        value = neutralize(value, text ? had : undefined);
      if (text) {
        writes[BODY] = { value, label: l };
        continue;
      }
      const f = fieldByName(def, k);
      if (!f) throw new ToolError("unknown-field");
      // Named twice, each its own way: neither is taken.
      if (writes[f.id]) throw new ToolError("bad-argument");
      writes[f.id] = { value: namedValue(ro, f, value), label: l };
    }
    return writes;
  };
  const wrap = <T>(f: () => T): T => {
    try {
      return f();
    } catch (e) {
      if (e instanceof StoreError) throw new ToolError(`store-${e.code}`);
      throw e;
    }
  };
  const writer: Writer = {
    create(typeKey, values, extra) {
      const def = typeByKey(ro, typeKey);
      // What comes back is what the models may see of it (an opaque type's values stay kept).
      const made = wrap(() => c.store.create(def.id, toWrites(def, values, extra), meta));
      return entityVal(ro.get(made.entity.id) ?? made, def);
    },
    update(id, values, extra, read) {
      const s = ro.get(id);
      if (!s || s.entity.deleted !== undefined) throw new ToolError("not-found");
      const def = c.store.schema().types[s.entity.type];
      if (!def || def.system) throw new ToolError("not-found");
      // The version the next step of the plan writes over: with something others wrote there, still the one read.
      let seen: number | undefined;
      const changed = wrap(() => {
        const writes = toWrites(def, values, extra, s.entity.body);
        if (read === undefined) return c.store.update(id, writes, meta);
        const { clashed } = c;
        return c.store.batch(() => {
          const done = c.store.merge(
            id,
            writes,
            meta,
            { version: read },
            clashed ? {} : { strict: true },
          );
          if (done.clashes.length) clashed?.(id, done.clashes, meta);
          if (done.unseen.length) seen = read;
          return done.stored;
        });
      });
      const now = ro.get(changed.entity.id) ?? changed;
      return entityVal(
        seen === undefined ? now : { ...now, entity: { ...now.entity, version: seen } },
        def,
      );
    },
    remove(id) {
      const s = ro.get(id);
      const def = s ? c.store.schema().types[s.entity.type] : undefined;
      if (!s || !def || def.system) throw new ToolError("not-found");
      wrap(() => c.store.remove(id, meta));
    },
  };
  /** The model's key made ASCII, or the name's when the key has nothing left. */
  const keyFor = (key: string, name: string) => {
    const k = asKey(key) || asKey(name);
    if (!KEY.test(k)) throw new ToolError("bad-key");
    return k;
  };
  const fieldDef = (
    key: string,
    name: string,
    kind: FieldType,
    l: Label,
    options?: Val,
  ): FieldDef => {
    const def: FieldDef = {
      id: newId("f", c.now()),
      key,
      name: (lowIntegrity(l) ? neutralize(name) : name).slice(0, 80),
      type: kind,
      label: l,
    };
    if (kind !== "select" && kind !== "multiselect") {
      if (options) throw new ToolError("options-not-a-select");
      return def;
    }
    // Text separated by commas (a quote of the owner's words), or a list a step gave.
    const text = options ? plain(options) : null;
    const items: Val[] =
      options?.t === "list"
        ? options.items
        : typeof text === "string"
          ? text
              .split(/[,;\n]/)
              .filter((x) => x.trim())
              .map((x) => leaf(x, deepLabel(options as Val)))
          : [];
    if (!items.length || items.length > 50) throw new ToolError("select-needs-options");
    def.options = [];
    for (const item of items) {
      const n = plain(item);
      if (typeof n !== "string" || !n.trim()) throw new ToolError("bad-option-name");
      const ol = join(deepLabel(item), l);
      const shown = (lowIntegrity(ol) ? neutralize(n.trim()) : n.trim()).slice(0, 80);
      const made = nameTaken(def.options, shown) ? null : newOption(def.options, shown, ol);
      if (made) def.options.push(made);
    }
    return def;
  };
  const schema: SchemaWriter = {
    createType(c0, l) {
      // Among those the models know of: one they do not is not told by this (DT-22).
      const seen = ro.schema().types;
      const said = (x: string) => (lowIntegrity(l) ? neutralize(x) : x);
      const mother = c0.inside === undefined ? undefined : typeByKey(ro, c0.inside);
      let def: TypeDef;
      try {
        def = newCollection(
          c.store.schema().types,
          {
            name: said(c0.name),
            title: c0.title?.trim() ? said(c0.title) : titleColumn(c.store),
            description: said(c0.about),
            ...(mother ? { mother } : {}),
            columns: c0.columns.map((x) => ({
              ...x,
              name: said(x.name),
              ...(x.options ? { options: x.options.map(said) } : {}),
            })),
          },
          l,
          {
            knows: (t) => !!seen[t],
            letters: () => newId("t", c.now()).slice(-4),
            described: l.integrity === "model" ? { ...l, integrity: "user" } : l,
          },
        );
      } catch (e) {
        if (!(e instanceof NewCollectionError)) throw e;
        throw new ToolError(e.code === "taken" ? "type-exists" : e.code);
      }
      wrap(() => c.store.applySchema({ op: "create_type", type: def }, meta));
      return leaf(def.key, l);
    },
    addField(typeKey, raw, name, kind, l, options) {
      const def = typeByKey(ro, typeKey);
      const key = keyFor(raw, name);
      const same =
        def.fields.find((f) => f.key === key || fieldName(f) === key) ??
        def.fields.find((f) => !f.archived && sameName(f.name, name));
      // Asking again for a field it already has, of the same kind (the title of a new type), is done.
      if (
        same &&
        same.type === kind &&
        !same.archived &&
        kind !== "select" &&
        kind !== "multiselect"
      )
        return leaf(fieldName(same), l);
      if (same) throw new ToolError("field-exists");
      wrap(() =>
        c.store.applySchema(
          { op: "add_field", type: def.id, field: fieldDef(key, name, kind, l, options) },
          meta,
        ),
      );
      return leaf(key, l);
    },
  };
  const system = {
    actor: "system" as const,
    run: c.run,
    ...(c.device ? { device: c.device } : {}),
  };
  const memory: MemoryWriter = {
    save(text, extra) {
      const def = c.store.schema().types.memory;
      if (!def) throw new ToolError("no-memory");
      const l = join(deepLabel(text), extra);
      const v = plain(text);
      if (typeof v !== "string" || !v.trim()) throw new ToolError("bad-argument");
      const f = def.fields.find((x) => x.key === "text");
      if (!f) throw new ToolError("no-memory");
      const part = memoryPart(def);
      const s = wrap(() =>
        c.store.create(
          def.id,
          {
            [f.id]: { value: lowIntegrity(l) ? neutralize(v) : v, label: l },
            ...(part && c.memoryPart
              ? { [part]: { value: c.memoryPart, label: codeLabel("memory") } }
              : {}),
          },
          system,
        ),
      );
      return leaf(s.entity.id, codeLabel("memory"));
    },
  };
  const notifier: Notifier = {
    notify(text) {
      const v = plain(text);
      if (typeof v !== "string" || !v) throw new ToolError("bad-argument");
      c.notify?.(v.slice(0, 500), deepLabel(text));
    },
  };
  const noNet = {
    fetchText: () => Promise.reject(new ToolError("no-network")),
    send: () => Promise.reject(new ToolError("no-network")),
  };
  const net = c.net ?? noNet;
  return {
    read: {
      store: ro,
      now: c.now,
      ...(c.zone ? { zone: c.zone } : {}),
      ...(c.apart ? { apart: c.apart } : {}),
      ...(c.origin ? { origin: c.origin } : {}),
      ...(c.functions !== undefined ? { functions: c.functions } : {}),
      ...(c.service !== undefined ? { service: c.service } : {}),
    },
    write: {
      store: ro,
      writer,
      ...(c.functions !== undefined ? { functions: c.functions } : {}),
      ...(c.service !== undefined ? { service: c.service } : {}),
    },
    write_irreversible: {
      store: ro,
      writer,
      ...(c.service !== undefined ? { service: c.service } : {}),
    },
    egress: {
      store: ro,
      ...(c.search ? { search: c.search } : {}),
      ...(c.page ? { page: c.page } : {}),
      net: {
        fetchText: (u) => {
          // Every page fetched for a run is in the audit (where, never what came back).
          c.store.audit.record({
            at: c.now(),
            by: "agent",
            run: c.run,
            tool: "net.fetch",
            target: { url: String(u).slice(0, 300) },
            decision: "allow",
          });
          return net.fetchText(u);
        },
      },
    },
    draft: { store: ro, ...(c.leave ? { leave: c.leave } : {}) },
    send: {
      store: ro,
      net: {
        send: (m) => {
          c.store.audit.record({
            at: c.now(),
            by: "agent",
            run: c.run,
            tool: "net.send",
            decision: "allow",
          });
          return net.send(m);
        },
      },
    },
    schema: { store: ro, schema, ...(c.service !== undefined ? { service: c.service } : {}) },
    memory: { store: ro, memory },
    notify: { store: ro, notifier },
    flow: {
      store: ro,
      flows: c.flows ?? {
        start: () => Promise.reject(new ToolError("no-flows")),
      },
      ...(c.service !== undefined ? { service: c.service } : {}),
    },
    flow_save: { store: ro },
    piece: { pieces: c.pieces ?? null, proposals: c.proposals ?? (() => []), dry: !!c.dry },
    screen: { store: ro },
    touch: {
      store: ro,
      ...(c.service !== undefined ? { service: c.service } : {}),
      inbox: c.inbox ?? {
        accept: () => Promise.reject(new ToolError("not-available")),
        reject: () => {
          throw new ToolError("not-available");
        },
      },
    },
  };
}

/** Boni's own types written through code (memory, extensions, pages): made once, by the code. The agent's
 * entity tools never touch a system type. */
export function ensureSystemTypes(store: UserStore): void {
  const code = label("own", "personal", [{ kind: "code", id: "system-types" }]);
  const long = new Set([
    "prompt",
    "manifest",
    "spec",
    "proposal",
    "previous",
    "replies",
    "pending",
    "pointed",
  ]);
  const fieldOf = (k: string): FieldDef => ({
    id: `f_${k}`,
    key: k,
    name: k,
    type: long.has(k) ? "longtext" : "text",
    label: code,
  });
  const make = (
    id: "memory" | "extension" | "page" | "view" | "conversation" | "turn",
    name: string,
    keys: string[],
  ) => {
    const have = store.schema().types[id];
    if (have) {
      // A field a newer Boni gives the type (an extension's proposal and its previous version, E3).
      for (const k of keys)
        if (!have.fields.some((f) => f.id === `f_${k}`))
          store.applySchema({ op: "add_field", type: id, field: fieldOf(k) }, { actor: "system" });
      return;
    }
    const fields: FieldDef[] = keys.map(fieldOf);
    store.applySchema(
      {
        op: "create_type",
        type: {
          id,
          // A collection of his called «View» has that key: this one's is not its (the export's file goes by it).
          key: id === "view" ? "boni_view" : id,
          name,
          fields,
          titleField: fields[0]?.id as string,
          sensitivity: "personal",
          schemaVersion: 1,
          system: true,
          label: code,
        },
      },
      { actor: "system" },
    );
  };
  // «Trabajos» (`jobs.create`) is gone (docs/flujos.md F4b): scheduled flows do it, and nothing ran a job. An account
  // that has the type keeps it and its rows.
  // `part`: «Sobre ti» or «Hechos» (memories.ts).
  make("memory", "Memoria", ["text", "part"]);
  // docs/extensiones.md 3: one entity per installed extension; `preset` is the preset version it still is
  // (empty once it was changed), `state` "on" or "off"; §11 (E3): `proposal` a version proposed and not yet
  // activated (JSON: manifest, who, when, its tests and dry runs), `previous` the version before the active one.
  make("extension", "Extensiones", [
    "key",
    "name",
    "manifest",
    "state",
    "preset",
    "proposal",
    "previous",
  ]);
  // docs/extensiones.md 6: the user's pages (the Lienzo's blocks in `spec`, `parent` for the tree).
  make("page", "Páginas", ["title", "icon", "parent", "position", "spec"]);
  // docs/vistas.md: the views he builds by talking to Boni, each a drawing of a row, and the collection it was made for.
  make("view", "Vistas", ["name", "spec", "for"]);
  // docs/conversacion.md 3.1: the owner's conversations with Boni and their turns (conversations.ts).
  // `flow`: the page's chat it is written in (D-61), or empty.
  make("conversation", "Conversaciones", ["title", "key", "model", "last", "pinned", "flow"]);
  make("turn", "Turnos", [
    "request",
    "conversation",
    "run",
    "status",
    "replies",
    "pending",
    "error",
    "at",
    "pointed",
    "corrects",
    "corrected",
    // The id the device gave the message, so the same one sent again is not done twice (task 324).
    "sent",
  ]);
}
