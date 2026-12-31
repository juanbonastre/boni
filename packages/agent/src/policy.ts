import { atLeast, join, type Label, modelMaySee } from "@boni/entities";
import { type FilterItem, matchesFilters } from "@boni/views";
import { saysAddress } from "./addresses.ts";
import { CHAT_UNASKED, type ChatScope } from "./chat.ts";
import { DESTINATION_ROLES, type ToolDef } from "./tools.ts";
import { deepLabel, plain, type Val } from "./values.ts";

/**
 * The policy engine (docs/nucleo.md, 7.5): a pure function from a call, its labelled arguments and
 * its context to allow, deny, confirm or propose, with the id of the rule that decided. The rules are
 * not configurable (the owner only chooses how much he hears about them). Anything not foreseen is denied.
 */
export type Trust = "personal" | "shared" | "ambient";
export interface Origin {
  /** turn: the owner asked now; background: a job, no turn; miniapp: one of his mini-apps; accepted: he
   * accepted a proposal in the inbox (one tap); assistant: one of his assistants by Boni's MCP (P24); hand: the owner
   * himself, on a control of his app (a route of the API, P25); automation: a step of an automation's version as it
   * is kept, in a run for real or in its test (`dry`), whoever started it (P28, A-36: who started a run is not here,
   * and this origin reads no `trust` nor `device`). */
  kind: "turn" | "background" | "miniapp" | "accepted" | "assistant" | "hand" | "automation";
  trust: Trust;
  device?: string;
}
export interface Call {
  tool: ToolDef | null;
  /** The arguments, each already joined with the step's control label. */
  args: Readonly<Record<string, Val>>;
  /** The label of what decided that the step runs (its `when` / `each`), when there is one. */
  control: Label | null;
  /**
   * Something the owner keeps from the models decided that the turn got here, or is in what the call says (P31): what it
   * does shows in his data, which the next turn reads.
   */
  closed?: boolean;
  /** The call is a step of an automation (`boniCall`), not of a plan a model wrote for a turn. */
  flow?: boolean;
  /** «Probar»: nothing is written, proposed or confirmed; what a step would do is said. */
  dry?: boolean;
  /** How many rows the call writes, when more than one (an extension's change set, task 93): P11 counts each. */
  rows?: number;
  /**
   * A page's chat (D-61, chat.ts): the actions its «Agente» step gives, its page and the collections that page shows.
   * P26 allows nothing outside them, before any other rule.
   */
  scope?: ChatScope;
  /** Of each `type` argument, the collection it names (its id), as the agent resolved it; null: none. A `definition`
   * that names a collection (a block's), under `<arg>.collection`. */
  typeIds?: Readonly<Record<string, string | null>>;
  /**
   * An automation's write (origin `automation`, P28): whether the version the server keeps says «Sí» for this
   * collection and this action, as the server read it from that version (AU-186, AU-188), never from a model, the
   * box, a request or a browser. No other origin reads it.
   */
  yes?: boolean;
  /**
   * An automation's request to a web (origin `automation`, P34): the address and its permission are the ones the server
   * read of the document that counts, before any step started. Never from a model, the box, a request or a browser.
   */
  web?: boolean;
  /**
   * An automation's «Preparar respuesta» (origin `automation`, P36): the server read the words from the step of the
   * document that counts, where they are fixed, and the mail is the one that started the run. Never from a model, the
   * box, a request or a browser.
   */
  prepares?: boolean;
  /**
   * A search on the internet (P33) or a page read (P35): nothing of the owner's was read, asked or written before it in
   * this turn, so that it goes out, and when, says nothing of his. Read by the code from the plan, never said by it.
   */
  first?: boolean;
  /** Accepting the proposal of an automation's run (AU-193): its removals are the confirmation P5 asks for. */
  ofRun?: boolean;
  /**
   * An automation's write or read made by an «Agente» step (origin `automation`, AU-204): what the call does was
   * chosen by a model. The server reads it from the stored published version (the step's type), never from a model,
   * the box, a request or a browser. With it, a call that carries no `reach` is denied (P29): an «Agente» never acts
   * outside a connection the server checked.
   */
  byAgent?: boolean;
  /**
   * P29 (AU-205): the connection of an automation's AI step with the collection this call touches, and what that step
   * has written with this action so far in the run, as the server read them from the stored version and the run (as
   * P26's `scope`). Nothing outside it runs, before any origin's rule (after P0, P26, P14 and P2).
   */
  reach?: StepReach;
}

/** The limits of one action of a connection (AU-43, AU-48, AU-196): an absent one does not limit. */
export interface ReachLimits {
  /** «Solo estas filas»: the views' filter. */
  where?: readonly FilterItem[];
  /** «Solo estos campos»: the field keys it reads, or that it creates or modifies. */
  fields?: readonly string[];
  /** Create and modify: the keys of the fields it gets fixed values for (AU-48, decision 18), which the AI does not choose. */
  fixed?: readonly string[];
  /** «Como mucho N filas»: rows a step may write with this action in one run (AU-196). For a read, not used here. */
  limit?: number;
}
export type ReachAction = "read" | "create" | "update" | "remove";

/**
 * What P29 reads of an AI step's call (AU-205). The server builds it from the stored published version (the step's
 * connection), the run (`written`), the store (`row`, `types`, `private`) and the run's day; nothing in it comes from
 * the model, the box, a request or a browser.
 */
export interface StepReach {
  /** The collection the call touches (its key), as the server resolved it. */
  collection: string;
  /**
   * What the call does to it, as the server knows the act (`actOf`). P29 refuses a read put on a write, and a trash
   * on a tool that is not one (or the other way round); create and modify it cannot tell apart, so the server puts it.
   */
  action: ReachAction;
  /** No model may read that collection (hidden or opaque, AU-166): any AI step is denied, whatever its connection. */
  private: boolean;
  /** The step's connection with that collection, as stored: each action `false` («No») or its limits. Null: none. */
  cells: null | Readonly<Record<ReachAction, false | ReachLimits>>;
  /**
   * The row a write touches: for modify and remove the row as saved, null when there is none (said as one the filter
   * leaves out: a model may not learn whether a row outside its filter exists); for create, the row as it would be.
   * Absent for a read, which the engine narrows instead (`narrow`: it never widens).
   */
  row?: Readonly<Record<string, unknown>> | null;
  /** For a read: the fields it filters, sorts or sums by. A write's fields are read from its `values`. */
  fields?: readonly string[];
  /** The collection's field types by key, for the filter. */
  types: Readonly<Record<string, string>>;
  /** The civil day of the run in the person's zone: «hoy» of a filter. */
  today: string;
  /** That zone (IANA): the day a date-time of the row falls on. */
  zone: string;
  /** Rows this step has asked to write with this action in this run so far, saved, tested or pending (AU-196). */
  written: number;
}
export interface RunCounters {
  writes: number;
  sensitiveReads: number;
}
export interface Limits {
  /** P11: writes in one run before it stops and asks. */
  maxWrites: number;
  /** P11: sensitive reads before an egress needs confirming. */
  maxSensitiveReadsBeforeEgress: number;
}
export const DEFAULT_LIMITS: Limits = { maxWrites: 20, maxSensitiveReadsBeforeEgress: 10 };

export type Decision =
  | { kind: "allow"; rule: string }
  | { kind: "deny"; rule: string; reason: string }
  | { kind: "confirm"; rule: string }
  | { kind: "propose"; rule: string };

const allow = (rule: string): Decision => ({ kind: "allow", rule });
const deny = (rule: string, reason: string): Decision => ({ kind: "deny", rule, reason });
const confirm = (rule: string): Decision => ({ kind: "confirm", rule });
const propose = (rule: string): Decision => ({ kind: "propose", rule });

const low = (l: Label) => !atLeast(l, "imported"); // external, model or ambient
const isExternal = (l: Label) => l.integrity === "external";
/**
 * What chooses a screen act's target (P22): the value's own label and its keys' (`at`, `id`), never its other
 * fields'. A row a mail made is still his row to light; which row comes from the code, not from the mail's words.
 */
const choosing = (v: Val): Label => {
  const one = (x: Val): Label[] =>
    x.t === "rec"
      ? [
          x.label,
          ...(["at", "id"] as const).flatMap((k) => (x.fields[k] ? [deepLabel(x.fields[k])] : [])),
        ]
      : [deepLabel(x)];
  const ls = v.t === "list" ? [v.label, ...v.items.flatMap(one)] : one(v);
  return join(ls[0] as Label, ...ls.slice(1));
};
const isPrivate = (l: Label) => l.sensitivity !== "public";

/**
 * The owner's own hand (P25, docs/sistema.md §4.1: a route of the API is one more way to an action, with the origin «The owner
 * desde este dispositivo»): what he does on a control of his app is his, his touch and his deletions included, and is
 * not confirmed again (his tap is what the card would ask for). Boni's pieces still run only in an automation (P20) and his
 * screen is his app's own (P22): no route reaches them.
 */
function byHand(tool: ToolDef): Decision {
  if (tool.effect === "piece") return deny("P20", "piece-outside-flow");
  if (tool.effect === "screen") return deny("P22", "screen-outside-turn");
  return allow("P25");
}

/**
 * One of the owner's assistants by Boni's MCP (P24, docs/sistema.md §4.1), on a personal device: it reads, and it writes on
 * what is wholly open to the models, each call one run its `undo` takes back whole; a note it removes goes to the
 * trash, as it always has (`trash`). An automation it writes is only proposed (P19). What only the owner decides is not its own:
 * his touch (P21), running his automations (P8), deleting anything else (P5: his card), his screen (P22), a file he dropped
 * (P23), Boni's pieces (P20), his memory, telling his devices and anything that goes out. What came from outside
 * waits for him (P4).
 */
function byAssistant(tool: ToolDef, personal: boolean, external: boolean): Decision {
  if (!personal) return deny("P24", "assistant-device");
  switch (tool.effect) {
    case "read":
      return tool.sees ? deny("P23", "file-outside-turn") : allow("P24");
    case "write":
    case "write_irreversible":
    case "schema":
      if (external) return propose("P4");
      // Deleting is the owner's card, but for a note to the trash (its one argument the note), which `undo` brings back.
      if (
        (tool.alwaysConfirm || tool.effect === "write_irreversible") &&
        !(
          tool.effect === "write" &&
          Object.values(tool.args).every((a) => a.role === "entity") &&
          Array.isArray(tool.undo) &&
          tool.undo.includes("trash")
        )
      )
        return deny("P5", "assistant-delete");
      return allow("P24");
    case "flow_save":
      return external ? deny("P16", "external-in-flow") : propose("P19");
    case "touch":
      return deny("P21", "touch-outside-turn");
    case "flow":
      return deny("P8", "flow-outside-turn");
    case "screen":
      return deny("P22", "screen-outside-turn");
    case "piece":
      return deny("P20", "piece-outside-flow");
    default:
      return deny("P24", "not-an-assistant's");
  }
}

/** Every label inside a value, each field's and each item's own: what a join would hide (`external` under `model`). */
const leaves = (v: Val): Label[] =>
  v.t === "v"
    ? [v.label]
    : [v.label, ...(v.t === "list" ? v.items : Object.values(v.fields)).flatMap(leaves)];
/** A value that is the owner's own words, as he said them: his in every part, and not made from pieces of them. */
const told = (v: Val): boolean => !v.derived && leaves(v).every((l) => l.integrity === "user");
const addressed = (v: Val): boolean => {
  const text = plain(v);
  return saysAddress(typeof text === "string" ? text : JSON.stringify(text));
};
/** Those words said in this very turn, not read from his data nor from his screen, which are his too. */
const saidNow = (v: Val): boolean =>
  told(v) &&
  leaves(v).every(
    (l) =>
      l.sensitivity === "public" &&
      l.sources.length > 0 &&
      l.sources.every((s) => s.kind === "turn"),
  );
/**
 * Asking the internet from the chat (P33, docs/internet.md IN-32, D-121), after P14: only from the owner's own turn on a
 * personal device. His own words of that turn, as he wrote them, go out at once when nothing of his came before; any
 * other phrase (a model's, or one with something of his) he sees whole on a card first. Nothing from outside is ever
 * looked for: a mail or a page would be choosing what goes out.
 */
function bySearch(call: Call, tool: ToolDef, origin: Origin): Decision {
  if (origin.kind !== "turn" || call.flow || call.scope) return deny("P33", "search-outside-turn");
  if (origin.trust !== "personal") return deny("P33", "search-device");
  const values = Object.values(call.args);
  const labels = [...values.flatMap(leaves), ...(call.control ? [call.control] : [])];
  if (labels.some((l) => isExternal(l) || ambientTurn(l))) return deny("P33", "external-search");
  // Who searches is a model too: what he keeps from the models never reaches it, not even with his yes (R3).
  if (labels.some((l) => !modelMaySee(l))) return deny("P33", "kept-from-models");
  if (tool.effect !== "egress") return deny("P0", "unforeseen");
  return call.first === true && !call.control && values.every(saidNow)
    ? allow("P33")
    : confirm("P33");
}
/**
 * Reading a web page from the chat (P35, docs/internet.md IN-33, D-154): only from the owner's own turn on a personal device,
 * and only an address of his, whole and as he wrote it. A model's is refused with no card to ask for it, since one that has
 * seen his data could hide them in it where nobody would look; so is one from outside, or whose step something from
 * outside decided. The one he has just written goes at once when nothing of his came before; any other he sees first.
 */
function byPage(call: Call, tool: ToolDef, origin: Origin): Decision {
  if (origin.kind !== "turn" || call.flow || call.scope) return deny("P35", "page-outside-turn");
  if (origin.trust !== "personal") return deny("P35", "page-device");
  if (tool.effect !== "egress") return deny("P0", "unforeseen");
  const values = Object.values(call.args);
  const control = call.control ? [call.control] : [];
  if (control.some((l) => isExternal(l) || ambientTurn(l))) return deny("P35", "external-page");
  if (!values.length || values.some((v) => v.t !== "v" || v.derived || leaves(v).some(low)))
    return deny("P35", "not-his-address");
  if ([...values.flatMap(leaves), ...control].some((l) => !modelMaySee(l)))
    return deny("P35", "kept-from-models");
  return call.first === true && !call.control && values.every(saidNow)
    ? allow("P35")
    : confirm("P35");
}
/**
 * The answer to a mail (P32, docs/internet.md IN-21, D-146): it goes to that mail's sender, whom the code takes and no
 * argument says, so what is judged is who asks and with whose words. The owner's turn or his hand on a personal device
 * only prepare it, on a card; leaving it in his drafts is his yes to that card, there too. Nothing else does either: an
 * automation, an assistant, a page's chat, another device.
 */
function byDraft(call: Call, origin: Origin): Decision {
  if (origin.trust !== "personal") return deny("P32", "draft-device");
  if (origin.kind === "accepted") return allow("P32");
  if ((origin.kind !== "turn" && origin.kind !== "hand") || call.flow || call.scope)
    return deny("P32", "draft-outside-turn");
  // The text he says yes to is the card's: no plan brings one written.
  if (Object.keys(call.args).some((k) => call.tool?.args[k]?.acceptedOnly))
    return deny("P32", "draft-written");
  const say = call.args.say;
  if (!say || !(origin.kind === "turn" ? saidNow(say) : told(say)))
    return deny("P32", "not-his-words");
  return propose("P32");
}
const ambientTurn = (l: Label) => l.integrity === "ambient";

/** Why P29 denies (AU-205): every reason but `private-collection` is told to the model that asked (AU-198). */
export const P29_REASONS = [
  "no-reach",
  "not-the-action",
  "private-collection",
  "not-connected",
  "action-off",
  "outside-rows",
  "outside-fields",
  "over-limit",
] as const;

/**
 * Whether a decision is P29's no to a call outside the step's connection, which the engine tells the model that asked
 * so it can ask for less (AU-196, AU-198, AU-205). A no of any other rule (P2, P14, P9, P0…), and P29's no to a
 * collection no model may read, fail the unit instead: the first without saying what, the second saying which.
 */
export function outsideReach(d: Decision): boolean {
  return d.kind === "deny" && d.rule === "P29" && d.reason !== "private-collection";
}

/** The keys of the fields a write's `values` carries: what it creates or modifies. */
const writtenFields = (call: Call): string[] => {
  const v = call.args.values;
  return v && v.t === "rec" ? Object.keys(v.fields) : [];
};

/**
 * Whether a tool sends a record to the trash: Undo brings it back from the trash, or it is the one the owner confirms (P5).
 * An automation's trash carries P5's confirmation only without the version's «Sí» (AU-186), so its undo is what says it.
 */
const trashes = (tool: ToolDef) =>
  Boolean(tool.alwaysConfirm) ||
  (tool.effect === "write" && Array.isArray(tool.undo) && tool.undo.includes("trash"));

/**
 * P29 (AU-205, docs/nucleo.md §7.5): an automation's AI step does only what its connection gives, as the server read
 * it. The collection must be connected and no model's private; the action not in «No»; a row it modifies or removes,
 * or creates, inside «Solo estas filas» of reading and of the action (a row that is not there is said the same way);
 * the fields it names inside «Solo estos campos» (with the fixed fields of create and modify, which the engine writes); and the rows
 * it has asked to write with that action, this call's with them, within «Como mucho». Null: it may go on to the other
 * rules, which still decide (a connection only narrows, AU-45).
 */
function byReach(call: Call, tool: ToolDef): Decision | null {
  const r = call.reach;
  // An «Agente»'s act on a collection with no connection the server read is refused; a send, a fetch or a memory
  // has no connection and is left to its own rule (P2, P9, P28), which denies it.
  const onCollection = tool.effect === "read" || tool.effect === "write";
  if (!r) return call.byAgent && onCollection ? deny("P29", "no-reach") : null;
  // The act the server put must be the tool's: a read for a read, a trash for a trash. Create and modify are the same
  // kind of tool here, so which of the two it is stays the server's to put right (`actOf`).
  if ((r.action === "read") !== (tool.effect === "read")) return deny("P29", "not-the-action");
  if (r.action !== "read" && (r.action === "remove") !== trashes(tool))
    return deny("P29", "not-the-action");
  if (r.private) return deny("P29", "private-collection");
  if (!r.cells) return deny("P29", "not-connected");
  const cell = r.cells[r.action];
  if (!cell) return deny("P29", "action-off");
  const read = r.cells.read || null;
  if (r.action !== "read") {
    const where = [
      ...(read ? (read.where ?? []) : []),
      ...(r.action !== "create" ? (cell.where ?? []) : []),
    ];
    const typeOf = (f: string) => r.types[f];
    const row = r.row;
    if (
      row === null ||
      row === undefined ||
      (where.length > 0 && !matchesFilters({ ...row }, typeOf, where, r, "fail"))
    )
      return deny("P29", "outside-rows");
  }
  const named = r.action === "read" ? (r.fields ?? []) : writtenFields(call);
  // A field it may not see it may not name; a fixed field of create or modify is the owner's, written by the engine.
  const seen = (field: string) => !read?.fields || read.fields.includes(field);
  const allowed = (field: string) => {
    if (field === "id") return true;
    if (r.action === "read") return seen(field);
    if (cell.fixed?.includes(field)) return true;
    return (!cell.fields || cell.fields.includes(field)) && seen(field);
  };
  if (r.action !== "remove" && !named.every(allowed)) return deny("P29", "outside-fields");
  if (r.action !== "read" && cell.limit !== undefined) {
    const rows = Math.max(1, call.rows ?? 1);
    if (r.written + rows > cell.limit) return deny("P29", "over-limit");
  }
  return null;
}

/**
 * A step of an automation (P28, docs/automatizaciones.md AU-167, AU-186, AU-195): the same answer whoever started the
 * run, since nothing of who did reaches here. After the destinations (P14, P2), and with memory from outside denied
 * (P9): it reads as the background does; it creates, modifies and sends to the trash when the version kept says «Sí»
 * for that collection and action (`yes`), with something from outside in its values (P4) or its path (P15) too,
 * which is P28's one exception to both; without the «Sí» it proposes a create or an update and confirms a removal
 * (P5), all of it in the run's proposal. A value a model wrote (a reader's output, an «Agente»'s answer) and what an
 * «Agente» chose follow the same «Sí» (AU-204, decisions 11 and 16); a value of an ambient turn is proposed. Nothing
 * else is an automation's, but what P34 and P36 allow: sending, going outside and what cannot be undone are denied, and P11 does not count (the
 * cap is the run's own limit, AU-17). An AI step's call has passed P29 before (`byReach`).
 */
function byAutomation(call: Call, tool: ToolDef, external: boolean): Decision {
  switch (tool.effect) {
    case "read":
      if (tool.wide) return deny("P30", "wide-outside-turn");
      return tool.sees ? deny("P23", "file-outside-turn") : allow("P1");
    case "memory":
      return external ? deny("P9", "external-to-memory") : deny("P28", "not-an-automation's");
    case "write": {
      const labels = [
        ...Object.values(call.args).flatMap(leaves),
        ...(call.control ? [call.control] : []),
      ];
      // AU-204: what a model wrote, and what an «Agente» chose, saves with the version's «Sí» like any value, with
      // something from outside too (decision 11, confirmed for the «Agente» by decision 16); an ambient turn's value
      // is still proposed.
      if (labels.some(ambientTurn)) return propose("P28");
      if (call.yes === true) return allow("P28");
      return tool.alwaysConfirm ? confirm("P5") : propose("P28");
    }
    // «Avisar» (AU-201, F15 S2): a notice to his own devices has no recipient, so it is P1 as from a turn or the background, also
    // with a text from outside or a model's; what has a recipient stays denied below.
    case "notify":
      return allow("P1");
    // «Consultar una web» (P34): the owner allowed that address, and nothing but the day goes in it.
    case "egress":
      if (call.web === true && !external && !call.control && !call.byAgent) return allow("P34");
      return deny("P28", "automation-egress");
    case "send":
      return deny("P28", "automation-egress");
    // «Preparar respuesta» (P36): the card he answers, and nothing in his mailbox.
    case "draft":
      return byPrepared(call);
    case "write_irreversible":
      return deny("P28", "automation-irreversible");
    default:
      return deny("P28", "not-an-automation's");
  }
}

/**
 * The answer to a mail that an automation prepares (P36, docs/internet.md IN-25, D-157): only the owner's words, fixed in
 * the step of the document that counts, and the mail that started the run. It is always a proposal, the card of P32: what
 * leaves it in his drafts is his touch, never an automation.
 */
function byPrepared(call: Call): Decision {
  if (call.prepares !== true || call.byAgent) return deny("P28", "automation-draft");
  // The text he says yes to is the card's: no step brings one written.
  if (Object.keys(call.args).some((k) => call.tool?.args[k]?.acceptedOnly))
    return deny("P36", "draft-written");
  const say = call.args.say;
  if (!say || !told(say)) return deny("P36", "not-his-words");
  // Who writes it is a model: that it is asked at all says what decided it (R3).
  if (call.control && !modelMaySee(call.control)) return deny("P36", "kept-from-models");
  return propose("P36");
}

export function decide(
  call: Call,
  origin: Origin,
  counters: RunCounters,
  limits: Limits = DEFAULT_LIMITS,
): Decision {
  const d = ruled(call, origin, counters, limits);
  return call.closed && origin.kind === "turn" ? byClosed(call, d) : d;
}

/** What only tells or reads: nothing of it is there for the next turn to find. */
const LEAVES_NOTHING: ReadonlySet<ToolDef["effect"]> = new Set(["read", "piece", "notify"]);
/**
 * P31 (task 379, docs/nucleo.md §7.3): an act of a turn that something closed to the models decided is seen by the next
 * turn in his data (a task that is there or not), so it is done only once he says «Sí» to its card, whatever would let it
 * go alone. What waits in the Bandeja waits there as always, and no model is told that it does (`pendingVal`).
 */
function byClosed(call: Call, d: Decision): Decision {
  if (!call.tool || LEAVES_NOTHING.has(call.tool.effect)) return d;
  return d.kind === "allow" ? confirm("P31") : d;
}

function ruled(call: Call, origin: Origin, counters: RunCounters, limits: Limits): Decision {
  const tool = call.tool;
  if (!tool) return deny("P0", "unregistered-tool");
  const entries = Object.entries(call.args);
  for (const [name] of entries) if (!tool.args[name]) return deny("P0", "unclassified-argument");
  // What saves a run's proposal is the owner's acceptance of it and nothing else (AU-193): no turn, flow or run calls it.
  if ((tool.acceptsRun || tool.acceptedOnly) && origin.kind !== "accepted")
    return deny("P28", "only-accepted");
  // A page's chat (P26): only the actions its step gives, only its own page, only the collections the page shows.
  // Whatever the rest says, nothing outside them runs.
  if (call.scope) {
    const scope = call.scope;
    if (!scope.actions.includes(tool.name)) return deny("P26", "not-the-chats-action");
    for (const [name, v] of entries) {
      const role = tool.args[name]?.role;
      if (role === "page" && !(v.t === "v" && v.value === scope.page))
        return deny("P26", "not-the-chats-page");
      if (role === "type") {
        const id = call.typeIds?.[name] ?? null;
        if (!id || !scope.types.includes(id)) return deny("P26", "not-the-pages-collection");
      }
      // A block the chat adds reads only a collection the page shows (its `collection`, resolved by the agent).
      if (role === "definition" && `${name}.collection` in (call.typeIds ?? {})) {
        const id = call.typeIds?.[`${name}.collection`] ?? null;
        if (!id || !scope.types.includes(id)) return deny("P26", "not-the-pages-collection");
      }
    }
  }
  // Before the destinations' own rules, which it holds to and says in its own words (P2, P14).
  if (tool.page) return byPage(call, tool, origin);
  const labels = entries.map(([, v]) => deepLabel(v));
  const all = labels.length ? join(labels[0] as Label, ...labels.slice(1)) : null;
  const externalArgs = !!all && isExternal(all);
  const controlExternal = !!call.control && isExternal(call.control);

  // Destinations: a value taken as it is, from the owner or his data (P14, then P2).
  for (const [name, v] of entries) {
    if (
      !DESTINATION_ROLES.includes(
        (tool.args[name] as { role: (typeof DESTINATION_ROLES)[number] }).role,
      )
    )
      continue;
    if (v.t !== "v" || v.derived) return deny("P14", "derived-destination");
    if (low(v.label)) return deny("P2", "untrusted-destination");
  }
  // An automation's AI step (P29): only what its connection gives, before any origin's rule. Its no is told to the
  // model; P14's and P2's, before it, fail the unit without saying what (AU-174).
  const reached = byReach(call, tool);
  if (reached) return reached;

  const personal = origin.trust === "personal";
  if (tool.search) return bySearch(call, tool, origin);
  if (tool.effect === "draft" && origin.kind !== "assistant" && origin.kind !== "automation")
    return byDraft(call, origin);
  if (origin.kind === "hand") return byHand(tool);
  if (origin.kind === "assistant")
    return byAssistant(tool, personal, externalArgs || controlExternal);
  if (origin.kind === "automation")
    return byAutomation(call, tool, externalArgs || controlExternal);
  const inTurn = origin.kind === "turn" || origin.kind === "accepted";
  // A confirmation is only asked on a personal device; elsewhere it becomes a proposal (P6).
  const confirmOr = (rule: string) => (personal ? confirm(rule) : propose("P6"));

  switch (tool.effect) {
    case "egress":
    case "send": {
      if (origin.kind === "background") return deny("P7", "background-egress");
      if (origin.kind === "miniapp") return deny("P7", "miniapp-egress");
      // A search or a download is a way out too: what it carries must be the owner's (P2).
      for (const [name, v] of entries)
        if ((tool.args[name] as { role: string }).role === "query" && low(deepLabel(v)))
          return deny("P2", "untrusted-query");
      const privateArgs = entries.filter(
        ([name, v]) =>
          !DESTINATION_ROLES.includes(
            (tool.args[name] as { role: (typeof DESTINATION_ROLES)[number] }).role,
          ) && isPrivate(deepLabel(v)),
      );
      if (privateArgs.length && !privateArgs.every(([, v]) => deepLabel(v).integrity === "user"))
        return deny("P3", "private-data-out");
      if (!personal) return propose("P6");
      if (privateArgs.length) return confirm("P3");
      if (counters.sensitiveReads >= limits.maxSensitiveReadsBeforeEgress) return confirm("P11");
      if (controlExternal || externalArgs) return confirm("P15");
      // Nothing leaves without the owner seeing it, for now (12.1): an e-mail is sent, a page fetched,
      // only after he confirms those values.
      return confirm("P5");
    }
    case "memory":
      if (externalArgs || controlExternal) return deny("P9", "external-to-memory");
      if (origin.kind === "background") return propose("P7");
      if (!personal) return propose("P6");
      // What the owner told Boni, in his words, is kept; anything else (a model's words, words put together, what a
      // record says) asks him first, «¿Lo recuerdo?», and his yes is what keeps it (A-11).
      if (origin.kind === "accepted") return allow("P9");
      // A web address opens something later (D-142), and what he pastes or half quotes is his too by its label: he sees it
      // whole first.
      return Object.values(call.args).every((v) => told(v) && !addressed(v))
        ? allow("P1")
        : propose("P9");
    case "schema":
      if (origin.kind === "accepted" && personal) return allow("P10");
      if (externalArgs || controlExternal) return propose("P10");
      if (origin.kind === "background") return propose("P10");
      if (!personal) return propose("P6");
      if (origin.kind !== "turn") return propose("P10");
      // A new collection is his to see whole before it is there (D-128).
      return tool.cardInTurn ? confirm("P10") : allow("P10");
    case "notify":
      return allow("P1");
    // One of the user's automations runs from his own turn, once he confirms it; nothing from outside starts one (P16),
    // and no background work starts another.
    case "flow":
      if (externalArgs || controlExternal) return deny("P16", "external-starts-flow");
      if (origin.kind !== "turn" || !personal) return deny("P8", "flow-outside-turn");
      return confirm("P8");
    // An automation a model writes is only proposed; it is saved when the user accepts it (P19, D-41). Nothing from outside
    // makes or changes one (P16), and no work of its own does.
    case "flow_save":
      if (externalArgs || controlExternal) return deny("P16", "external-in-flow");
      if (origin.kind === "accepted") return allow("P19");
      if (origin.kind === "turn") return propose("P19");
      return deny("P8", "flow-outside-turn");
    case "write":
    case "write_irreversible": {
      // What an e-mail decides, or what is made of it, waits in the inbox (P4, P15) unless the owner
      // accepted it there; accepting does not lift any other rule.
      if (origin.kind !== "accepted") {
        if (externalArgs) return propose("P4");
        if (controlExternal) return propose("P15");
        if (origin.kind === "background") return propose("P7");
        if (!personal) return propose("P6");
      }
      // A removal the owner accepted in the proposal of an automation's run, on a personal device, was that confirmation
      // (AU-193, P5): the card was painted by code from the real change. Only the trash: nothing irreversible.
      if (
        origin.kind === "accepted" &&
        call.ofRun === true &&
        personal &&
        tool.effect === "write" &&
        tool.alwaysConfirm
      )
        return allow("P5");
      if (tool.alwaysConfirm || tool.effect === "write_irreversible") return confirmOr("P5");
      // A page's chat changes the page's values without asking; anything else it writes (a block it adds) the owner sees
      // on a card first (P27, D-62).
      if (call.scope && !(CHAT_UNASKED as readonly string[]).includes(tool.name))
        return confirmOr("P27");
      // Every row a call writes counts (a function's change set, as `decideApply` counts it); what the owner accepted in
      // the Bandeja he has seen whole, so accepting it is not asked again.
      const rows = origin.kind === "accepted" ? 0 : Math.max(0, (call.rows ?? 1) - 1);
      if (counters.writes + rows >= limits.maxWrites) return confirmOr("P11");
      if (inTurn || origin.kind === "miniapp") return allow("P1");
      return deny("P0", "unforeseen");
    }
    // The owner's touch (docs/sistema.md §4.1, F10): what only he decides, as accepting or rejecting what waits in the
    // Bandeja. A model prepares it in his own turn, on a personal device, and he confirms it on the card the code
    // paints; nothing from outside chooses it, and no flow, background work, mini-app or proposal does it (P21).
    case "touch":
      if (externalArgs || controlExternal) return deny("P21", "external-touch");
      if (origin.kind !== "turn" || !personal) return deny("P21", "touch-outside-turn");
      return confirm("P21");
    // Boni over the screen (docs/sistema.md §4.7, F9): opening, scrolling to, lighting or filtering on the owner's own
    // screen writes nothing, so it is not confirmed; but only his own turn moves his screen, and nothing from outside
    // chooses what it shows (a mail that says «abre esto»), nor any work of its own (P22). A flow he runs by hand is his
    // turn, and may open (§4.7), though the editor does not offer it.
    case "screen": {
      // A target is judged by what chose it (its keys), every other argument whole.
      const chosen = entries.map(([k, v]) =>
        tool.args[k]?.role === "target" ? choosing(v) : deepLabel(v),
      );
      if (chosen.some(isExternal) || controlExternal) return deny("P22", "external-screen");
      if (origin.kind !== "turn") return deny("P22", "screen-outside-turn");
      return allow("P22");
    }
    // A file the owner dropped, read whole for a reader, its images too (docs/sistema.md §4.7, A-24): the file is one the
    // screen gave (its keys his), in his own turn, never in a flow, background work, a mini-app or from outside (P23).
    // What reads across the whole account (`wide`): his own turn, on a personal device, nothing else (P30).
    case "read": {
      if (tool.wide && (origin.kind !== "turn" || !personal || call.flow))
        return deny("P30", "wide-outside-turn");
      if (!tool.sees) return allow("P1");
      const chosen = entries.map(([k, v]) =>
        tool.args[k]?.role === "target" ? choosing(v) : deepLabel(v),
      );
      if (chosen.some(isExternal) || controlExternal) return deny("P23", "external-file");
      if (origin.kind !== "turn" || call.flow) return deny("P23", "file-outside-turn");
      return allow("P23");
    }
    // A piece of Boni (docs/sistema.md §4.2) is Boni's own code as a step: only in a flow, never in a plan a model
    // wrote; one that changes the inbox (folds a thread, accepts alone), only in the flow's own background run, or
    // said as «haría» when the flow is tried (P20).
    case "piece":
      if (!call.flow) return deny("P20", "piece-outside-flow");
      if (tool.changes && origin.kind !== "background" && !call.dry)
        return deny("P20", "piece-outside-background");
      return allow("P20");
    default:
      return deny("P0", "unforeseen");
  }
}
