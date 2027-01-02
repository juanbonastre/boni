import {
  ABILITY_HOW,
  type Ability,
  type StepsGraph,
  WRITE_ACTIONS,
  type WriteAction,
} from "@boni/automations";
import type { Repeats, Scope } from "@boni/calendar";
import type { WebKeyInfo } from "@boni/entities";
import {
  ACCESS_KINDS,
  ACCESS_LEVELS,
  type AccessKind,
  type AccessLevel,
  AI_LEVELS,
  type AiLevel,
  ASK_CONTROLS,
  ASKED_ACTIONS,
  type AskControl,
  type AskedAction,
  CARD_ACTIONS,
  CARD_KINDS,
  CARD_STATES,
  type CardAction,
  type CardKind,
  type CardState,
  CODE_COMPONENTS,
  MAP_EDGES,
  MAP_KINDS,
  MODEL_CONNECTIONS,
  MODEL_KINDS,
  MODEL_PRIVACIES,
  MODEL_ROLES,
  type ModelConnection,
  type ModelKind,
  type ModelPrivacy,
  type ModelRole,
  type OpenScreen,
  ORIGIN_BY,
  type OriginBy,
  oneOf,
  PART_LEVELS,
  type PartLevel,
  REPLY_COMPONENTS,
  type ReplyComponent,
  RUN_ACTIONS,
  type RunAction,
  TAG_STATES,
  type TagState,
  TRASH_KINDS,
  type TrashKind,
  WHO_KINDS,
  type WhoKind,
} from "@boni/entities/shared";
import {
  type ControlBlock,
  type DatabaseFilter,
  emptyPage,
  type FilterItem,
  filterErrors,
  isPageTemplate,
  OWN_LIMITS,
  type OwnViewSpec,
  ownViewErrors,
  type PageSpec,
  type PageTemplate,
  pageErrors,
  type RecordSays,
  type RelatedShow,
  type SavedView,
  savedViewsOf,
  showSaid,
  type UseCounts,
  withoutRetired,
} from "@boni/views";
import { translator } from "../i18n.ts";
import { ApiError, NotConfiguredError, offlineError, type Transport } from "./api.ts";
import {
  parseActions,
  parseActors,
  parseColumns,
  parseDetail,
  parseHistory,
  parseStorage,
  parseSummary,
  parseUndoneBy,
  type SystemColumns,
} from "./audit.ts";
import { type BlockResult, type DataBlock, parseBlockResults } from "./blocks.ts";
import { type BodyPart, bodySender } from "./bodyPart.ts";
import { formatLanguage } from "./format.ts";
import { type DropRow, type NewRow, sentBefore, versionNames } from "./made.ts";
import { type MailReply, parseMailReply } from "./mailReply.ts";
import type { MapEdgeLike, MapNodeLike } from "./mapLayout.ts";
import { type MemoryItem, type MemoryPart, parseMemories, parseMemory } from "./memories.ts";
import { parseRecorded, parseSeries } from "./observations.ts";
import { startOnce } from "./once.ts";
import {
  CHAT_ABILITIES,
  type ChatAbility,
  type ChatLevel,
  type PageChatEdit,
} from "./pageChatEdit.ts";
import {
  type FeedProblem,
  type PageLinks,
  type PageShown,
  pageFedOf,
  pageLinksOf,
  pageShownOf,
} from "./pageLinks.ts";
import { type ControlRef, type Pointed, type PointedRef, readRef } from "./pointing.ts";
import { type MadeOf, madeIn } from "./screenReads.ts";
import { repeatsFrom } from "./series.ts";
import {
  type OwnShares,
  parseOwnShares,
  parseSharedList,
  parseSharedRow,
  parseSharedRows,
  type SharedCollection,
  type SharedRow,
  type SharedRows,
  type ShareLevel,
} from "./shared.ts";
import { parsePlaces, parseSituations, type SituationSent } from "./situations.ts";
import { parseTalks, type TalksFound } from "./talkFound.ts";
import type { RowWrite } from "./unsent.ts";
import { tracked } from "./wait.ts";
import { type ConnectionView, parseConnections, type SentKey } from "./webKeys.ts";

/**
 * The agent's conversation API (apps/server/src/agent.ts, docs/nucleo.md 7 and 7.14). What comes back is
 * painted by this code from labelled values: every value says how far to trust it, and text from a model
 * or from outside is shown as plain text, never as HTML, Markdown or a link. Answers are checked here
 * (`parseTurn`) the way the server checks plans: anything unexpected is dropped, never rendered as is.
 */
export type Painted =
  | { t: "v"; value: unknown; integrity: string; sensitivity: string }
  | { t: "list"; items: Painted[]; integrity: string }
  | { t: "rec"; fields: Record<string, Painted>; integrity: string };

export {
  type AccessLevel,
  AI_LEVELS,
  type AiLevel,
  type AskControl,
  type CardState,
  MODEL_CONNECTIONS,
  MODEL_KINDS,
  type ModelConnection,
  type ModelKind,
  type PartLevel,
};

export interface Reply {
  component: ReplyComponent;
  data: Record<string, Painted>;
  /** Of a figure in it (by its data key): the rows it is, as the server's code said (D-08, §4.6 point 7). */
  rows?: Record<string, RowsOf>;
}
/** Which rows a block's figure is: its page, its block and the page's values when it was read. */
export interface RowsOf {
  page: string;
  block: string;
  values: Record<string, string | number>;
}
const ROWS_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** A reply's `rows`, only what is well formed (ids, and values that are a text or a number). */
function rowsOfReply(v: unknown): Record<string, RowsOf> | null {
  if (!isObj(v)) return null;
  const out: Record<string, RowsOf> = {};
  for (const [k, r] of Object.entries(v).slice(0, 8)) {
    if (!isObj(r) || typeof r.page !== "string" || typeof r.block !== "string") continue;
    if (!ROWS_ID.test(r.page) || !ROWS_ID.test(r.block)) continue;
    const values: Record<string, string | number> = {};
    if (isObj(r.values))
      for (const [c, x] of Object.entries(r.values).slice(0, 40))
        if (
          ROWS_ID.test(c) &&
          (typeof x === "number" || (typeof x === "string" && x.length <= 200))
        )
          values[c] = x;
    out[k] = { page: r.page, block: r.block, values };
  }
  return Object.keys(out).length ? out : null;
}
export interface ConfirmRow {
  arg: string;
  role: string;
  value: string;
  integrity: string;
  sources: string[];
  marks: string[];
  /** The field's name as the owner reads it, for a row of one field of a record. */
  name?: string;
  /** An entity's title: said in its id's place. */
  detail?: string;
  /** Of a record named by its title, its collection's name. */
  of?: string;
  /** The value is a box's, «true» or «false»: said as «Sí» or «No». */
  box?: true;
  /** Asked for and given no value (a field of an automation, AU-142). */
  empty?: true;
  /** A record's own day, or when a proposal of the Bandeja would be (its day and time): the card words the day in the owner's language. */
  when?: { day: string; start?: string };
  /** What the proposal of an automation's run would change: said as its card in the Bandeja says it. */
  asks?: RunAsks;
  /** A new collection's columns (D-128), each with its kind and, a list, its options. */
  columns?: { name: string; type: string; options?: string[] }[];
  /** What the card of a proposal says of it now, worded as its card in the Bandeja (`inbox.state.*`). */
  word?: CardState;
}
/** The changes a run's proposal asks for: the automation, how many of each kind, and the titles of the first rows. */
export interface RunAsks extends Pick<RunProposal, "name" | "counts"> {
  rows: string[];
}
export interface ConfirmView {
  tool: string;
  title: string;
  rows: ConfirmRow[];
}
/** What one call of the rest of a rehearsal would do: the confirmation's own rows, and whether it would ask. */
export interface RehearsalItem {
  decision: "allow" | "propose" | "confirm";
  view: ConfirmView;
}
export interface AskPending {
  kind: "ask";
  id: string;
  control: AskControl;
  prompt: Painted;
  options: Painted[];
  /**
   * A question over a property's options (§3.4, «Nueva…» among categories): the property, by ids, and all its
   * options' names, for «Otra…» to find one and «Nueva…» to add one.
   */
  field?: { type: string; field: string; names: string[] };
  /** A rehearsal's: what the rest would write. */
  would?: RehearsalItem[];
  /** What the server showed (rule 3a): sent back with the answer, which it checks again. */
  seen?: string;
  /** Only its own controls (an automation's «Preguntar» in its chat, AU-222): no «Otra…», «Nueva…» nor «Más…». */
  closed?: true;
}
export type Pending = AskPending | { kind: "confirm"; id: string; view: ConfirmView };
/** An answer to a question as the server takes it (§3.4); the server checks each against the question. */
export type AskAnswer =
  | { choice: number }
  | { text: string }
  /** «Otra…»: the question ends; they are the next turn. */
  | { words: string }
  /** A row made with «Nueva…». */
  | { record: string }
  /** One of the property's options by its name, or the one «Nueva…» just added. */
  | { option: string }
  | { choices: number[]; records?: string[]; options?: string[] }
  | { number: number }
  | { date: string }
  | { yes: boolean }
  /** A file of his (a row of his files), as a chip dropped on the conversation makes one. */
  | { file: string }
  /** A rehearsal: «Guardar» or «Descartar». */
  | { save: boolean };
export interface Notice {
  code: string;
  rule?: string;
  n?: number;
  /** Where the turn put what he said, by the names he gave (D-128); `n`, how many there are in all. */
  in?: string[];
}
/** A model that answered in place of the chosen one (`of`), whose provider refused the account: why, a fixed code. */
export interface OtherModel {
  model: string;
  of: string;
  why: string;
}
export interface TurnResult {
  run: string;
  status: "done" | "waiting" | "stopped";
  replies: Reply[];
  pending: Pending | null;
  proposals: string[];
  notices: Notice[];
  /** The models that answered in place of the chosen ones (task 133); absent when none did. */
  instead?: OtherModel[];
  error: string | null;
  /** Whether it changed something still not undone; absent from older servers (then «Deshacer» shows). */
  changed?: boolean;
  /** That what is left of it is of more than one record, so there is something to choose (D-195); absent from older servers. */
  several?: true;
  /**
   * What this answer of the run wrote that is still there, as it is found on the screen (task 104): lit by itself as it
   * comes. Absent when it wrote nothing, and from older servers.
   */
  touched?: string[];
  /** The earlier turn's run it took back (C1, «antes te he dicho X, pero es Y»): that turn shows «Corregido». */
  corrects?: string;
  /** The runs whose card this answer asks again (D-195): theirs wait no more. */
  asksAgain?: string[];
}
/** One record a turn made, changed or removed. */
export interface TurnChange {
  id: string;
  action: RunAction;
  title: string;
  collection: string;
}
/** What a turn did: the records it can take back, how many more, and how many changed since and it cannot. */
export interface TurnDid {
  changes: TurnChange[];
  more: number;
  later: number;
}
/** One of the owner's conversations with Boni, as the list shows it (docs/conversacion.md 3.1). */
export interface ConversationSummary {
  id: string;
  title: string;
  /** The planner model chosen for it (a planner's id), or "" for the account's. */
  model: string;
  last: number;
  /** On top of the list, on every device (task 63, point 7). */
  pinned: boolean;
  /** A page's chat it is answered in (D-61): its flow; "" for an ordinary conversation. */
  flow: string;
}
/** A page's chat (D-61, AU-137): the automation it is, its page, what it says and what it is for (task 361). */
export interface PageChat {
  flow: string;
  version: number;
  name: string;
  page: string;
  welcome: string;
  buttons: { label: string; text: string }[];
  enabled: boolean;
  /** What it is for, in the owner's words; "" while nobody has said it. */
  instructions: string;
  /** Its instructions carry data: they are changed in its editor. */
  fixed: boolean;
  /** Each collection it may see and what it does with it; null from a server that does not change a chat in its block. */
  sees: { collection: string; name: string; level: ChatLevel; shown: boolean }[] | null;
  does: ChatAbility[];
}
/** A turn of a conversation as the server keeps it. */
export interface TurnView extends TurnResult {
  id: string;
  request: string;
  at: number;
  /** What was pointed at for it, as its chips said (I-33): shown with the message, never given to the planner. */
  pointed: Pointed[];
  /** The owner edited its message (§3.1): its run was taken back and a later turn redid it. */
  corrected: boolean;
  /** The id its device sent it with; none from an older server. */
  sent?: string;
  /** Boni is on it now. */
  working?: boolean;
}
/** The turns of a conversation as the server sent them, whole however long it is. */
const parseTurns = (x: unknown): TurnView[] =>
  (Array.isArray(x) ? x : []).filter(isObj).flatMap((t) => {
    const id = str(t.id, 80);
    const sent = str(t.sent, 80);
    if (!id) return [];
    return [
      {
        ...parseTurn(t),
        id,
        request: typeof t.request === "string" ? t.request.slice(0, 8000) : "",
        at: typeof t.at === "number" ? t.at : 0,
        pointed: parsePointed(t.pointed),
        corrected: t.corrected === true,
        ...(sent ? { sent } : {}),
        ...(t.working === true ? { working: true } : {}),
      },
    ];
  });
const parseConversations = (x: unknown): ConversationSummary[] =>
  (Array.isArray(x) ? x : []).slice(0, 500).flatMap((c) => parseConversation(c) ?? []);
/** What changed in the conversations since this device last looked (the server's `talkNews`). */
export interface TalkNews {
  version: number;
  conversations?: ConversationSummary[];
  /** The open one's turns: all, or with `part` only those that changed. */
  turns?: TurnView[];
  part: boolean;
  /** The open one is in the trash. */
  gone: boolean;
}
/** A sent message's chips as the server kept them: only references, each with its words cut to a chip's. */
export function parsePointed(x: unknown): Pointed[] {
  return (Array.isArray(x) ? x.slice(0, 20) : []).filter(isObj).flatMap((c) => {
    const ref = readRef(JSON.stringify(c.ref ?? null));
    return ref ? [{ ref, title: typeof c.title === "string" ? c.title.slice(0, 80) : "" }] : [];
  });
}
/** What a turn does while it runs (docs/conversacion.md 3.5), as the server tells it. */
export type LiveEvent =
  | { type: "start"; run: string }
  | { type: "planning" }
  | { type: "planned"; steps: number }
  | {
      type: "step";
      id: string;
      op: string;
      what: string;
      state: "start" | "done";
      /** A call in the owner's words: the tool, and its arguments by the names the owner gave things. */
      words?: StepWords;
      /** At its end: how many it found, or the number it gave. */
      n?: number;
      value?: number;
    }
  | { type: "reply"; reply: Reply }
  | { type: "waiting" }
  | { type: "end"; status: TurnResult["status"]; error: string | null };

export interface Proposal {
  id: string;
  tool: string;
  view: ConfirmView | null;
  sources: string[];
  created: number;
  /** The run that made it («Recorrido», task 52); missing from an older server. */
  run: string | null;
  /** The flow whose run made it (null: a turn of the conversation, or an older server): «Ver en el mapa». */
  madeBy?: string | null;
  /** What the inbox shows of it, made by the server's code (apps/server/src/inboxCard.ts). */
  card: InboxCard | null;
  /** An automation a model proposed (AU-140): its name, its steps in words and «Lo que podrá hacer». */
  automation?: AutomationProposalView;
  /** What a run of an automation asked (AU-193): painted by the app's code from the server's `RunProposalView`. */
  runAsked?: RunProposal;
  /**
   * One row of what a run asked, as its own card (AU-251): painted as a proposal to create, accepted or discarded
   * alone; this says the run it belongs to.
   */
  runRow?: RunProposal;
  /**
   * A «¿Lo recuerdo?» of a server that keeps what Boni remembers in two parts: he may say which one. `closed`: it comes
   * from something he keeps from the models, so it is kept and none of them has it. Missing from an older server.
   */
  memory?: { closed: boolean };
  /** The answer to a mail that waits to be left in his drafts (D-146). */
  reply?: MailReply;
  /** A deletion made without network of something that changed afterwards: which device made it (docs/datos.md §11.6). */
  drop?: { who: string };
  /** A value that did not stay, a person and an automation or an assistant having written the same field at once (DT-16). */
  clash?: ClashProposal;
}

/** Who wrote what waits (as «Auditoría» names them, an automation with its name), and what each field holds. */
export interface ClashProposal {
  who: string;
  name?: string;
  kept: ConfirmRow[];
  /** It is what a device of his wrote without network and arrived later (docs/datos.md §11.6): what was there stayed. */
  late?: true;
}
function parseClash(view: unknown): ClashProposal | null {
  const c = isObj(view) ? view.clash : null;
  if (!isObj(c)) return null;
  const who = str(c.who, 200);
  const kept = parseConfirmView({ tool: "clash", title: "clash", rows: c.kept });
  if (!who || !kept) return null;
  const name = str(c.name, 200);
  const late = who.startsWith("user") && !!str(c.entry, 400);
  return { who, ...(name ? { name } : {}), kept: kept.rows, ...(late ? { late } : {}) };
}

const clashCard = (view: unknown): Pick<Proposal, "clash" | "drop"> => {
  const clash = parseClash(view);
  const who = isObj(view) && isObj(view.drop) ? str(view.drop.who, 200) : null;
  return { ...(clash ? { clash } : {}), ...(who ? { drop: { who } } : {}) };
};

/** The answer to a mail (D-146), as its card shows it. */
const replyCard = (p: Record<string, unknown>): Pick<Proposal, "reply"> => {
  const reply = p.tool === "mail.reply" ? parseMailReply(p.view, p.reply) : null;
  return reply ? { reply } : {};
};

/** The tool of a run's proposal (apps/server/src/automations/proposal.ts `ACCEPT_RUN`). */
export const ACCEPT_RUN = "automations.accept_run";
/** One change a run asked (AU-193), as the server's `AskedView`: the values it would save, by their field's key. */
export interface AskedRow {
  step: string;
  /** The step is an «Agente» in the version that ran (the server reads it there): an AI chose this change (AU-42, AU-200). */
  byAgent: boolean;
  action: AskedAction;
  /** The collection's key, and its name when the run asked. */
  collection: string;
  name: string | null;
  /** The row it changes or sends to the trash, with its title then. */
  row: { id: string; title: string } | null;
  /** Each value, with what the row held (`before`, a change's only) and whether it came from outside (AU-170). */
  values: { key: string; value: unknown; before?: unknown; outside: boolean }[];
  /**
   * A change of the page a run's chat lives in (AU-137), not of a row: the page with its title, and what changes (a
   * control's value, or a new block).
   */
  page?: { id: string; title: string; change: "value" | "block"; control?: string };
}
/** What the proposal of a run says (the server's `RunProposalView.run`): its counts and its first changes. */
export interface RunProposal {
  automation: string;
  name: string;
  version: number | null;
  run: string;
  startedBy: string;
  /** The row this card is, when the run's proposal is one card per row (AU-251); null for the summary card. */
  row: number | null;
  count: number;
  counts: { collection: string; name: string | null; action: AskedRow["action"]; n: number }[];
  first: AskedRow[];
  /** Of each step that asks, how many of his last answers were a «Sí» (AU-208); none from an older server. */
  accepted: AcceptedLine[];
}
/** His last answers to what one step asks of one collection (AU-208), with the names as they are now. */
export interface AcceptedLine extends CellName {
  stepName: string;
  collectionName: string;
  decided: number;
  right: number;
}
const acceptedLines = (v: unknown): AcceptedLine[] =>
  (Array.isArray(v) ? v : []).slice(0, 50).flatMap((x) => {
    const cell = cellNameOf(x);
    return cell && isObj(x)
      ? [
          {
            ...cell,
            stepName: plainName(x.stepName),
            collectionName: plainName(x.collectionName),
            decided: counted(x.decided),
            right: counted(x.right),
          },
        ]
      : [];
  });
/** One change of what a run asked, or null when it is not one. Its values stay values: the screen paints them as text. */
export function parseAskedRow(v: unknown): AskedRow | null {
  if (!isObj(v)) return null;
  const action = oneOf(ASKED_ACTIONS, v.action);
  if (!action) return null;
  const row =
    isObj(v.row) && typeof v.row.id === "string"
      ? { id: v.row.id.slice(0, 80), title: cut(v.row.title, 300) }
      : null;
  const values = isObj(v.values)
    ? Object.entries(v.values)
        .slice(0, 50)
        .flatMap(([key, x]) =>
          isObj(x)
            ? [
                {
                  key: key.slice(0, 80),
                  value: x.value,
                  ...("before" in x ? { before: x.before } : {}),
                  outside: x.outside === true,
                },
              ]
            : [],
        )
    : [];
  const pg = isObj(v.page) ? v.page : null;
  const pageId = pg ? str(pg.id, 80) : null;
  const control = pg ? str(pg.control, 120) : null;
  const page =
    pg && pageId && (pg.change === "value" || pg.change === "block")
      ? {
          id: pageId,
          title: cut(pg.title, 300),
          change: pg.change as "value" | "block",
          ...(control ? { control } : {}),
        }
      : null;
  return {
    step: str(v.step, 80) ?? "",
    byAgent: v.byAgent === true,
    action,
    collection: str(v.collection, 80) ?? "",
    name: str(v.name, 80),
    row,
    values,
    ...(page ? { page } : {}),
  };
}
/** How many changes of each kind a run asked for. */
const askedCounts = (v: unknown): RunProposal["counts"] =>
  (Array.isArray(v) ? v : []).slice(0, 50).flatMap((c) => {
    const action = isObj(c) ? oneOf(ASKED_ACTIONS, c.action) : null;
    return isObj(c) && action
      ? [{ collection: str(c.collection, 80) ?? "", name: str(c.name, 80), action, n: num(c.n) }]
      : [];
  });
/** The proposal of a run, or undefined when its view does not carry one. */
export function parseRunProposal(v: unknown, accepted?: unknown): RunProposal | undefined {
  const r = isObj(v) && isObj(v.run) ? v.run : null;
  if (!r) return undefined;
  const automation = str(r.automation, 80);
  const run = str(r.run, 80);
  if (!automation || !run) return undefined;
  return {
    automation,
    name: str(r.name, 120) ?? "",
    version: typeof r.version === "number" ? r.version : null,
    run,
    startedBy: str(r.startedBy, 40) ?? "user",
    row: typeof r.row === "number" && Number.isInteger(r.row) && r.row >= 0 ? r.row : null,
    count: num(r.count),
    counts: askedCounts(r.counts),
    first: (Array.isArray(r.first) ? r.first : [])
      .slice(0, 200)
      .map(parseAskedRow)
      .filter((x): x is AskedRow => x !== null),
    accepted: acceptedLines(accepted),
  };
}
/** A run's proposal is the summary card, or one card per row painted as a proposal to create (AU-251). */
function runCard(
  tool: unknown,
  view: unknown,
  accepted: unknown,
): Pick<Proposal, "runAsked" | "runRow"> {
  const r = tool === ACCEPT_RUN ? parseRunProposal(view, accepted) : undefined;
  return !r ? {} : r.row === null ? { runAsked: r } : { runRow: r };
}
/** Who reads or writes a collection (F6, apps/server/src/usage.ts): a flow or an automation, or who did in the period. */
export interface Who {
  id: string;
  name: string;
  kind: WhoKind;
  n: number;
  /** A flow (its `n` is its runs): whether it is on. */
  on?: boolean;
  /** An automation deleted since it wrote. */
  gone?: true;
}
export interface DataUsage {
  days: number;
  types: Record<string, { reads: Who[]; writes: Who[] }>;
}
/** A sample table to start from (D-181): its name and those of its columns. */
export interface SampleTable {
  id: string;
  name: string;
  columns: string[];
}
export const parseSamples = (b: unknown): SampleTable[] =>
  (isObj(b) && Array.isArray(b.samples) ? b.samples : []).flatMap((s) =>
    isObj(s) && typeof s.id === "string" && typeof s.name === "string"
      ? [
          {
            id: s.id,
            name: s.name,
            columns: Array.isArray(s.columns)
              ? s.columns.filter((c): c is string => typeof c === "string")
              : [],
          },
        ]
      : [],
  );

export function parseUsage(b: unknown): DataUsage {
  const out: DataUsage = { days: 30, types: {} };
  if (!isObj(b) || !isObj(b.types)) return out;
  if (typeof b.days === "number") out.days = b.days;
  const whos = (v: unknown): Who[] =>
    Array.isArray(v)
      ? v.flatMap((w) =>
          isObj(w) &&
          typeof w.id === "string" &&
          typeof w.name === "string" &&
          WHO_KINDS.some((k) => k === w.kind)
            ? [
                {
                  id: w.id.slice(0, 80),
                  name: w.name.slice(0, 80),
                  kind: w.kind as Who["kind"],
                  n: typeof w.n === "number" ? w.n : 0,
                  ...(typeof w.on === "boolean" ? { on: w.on } : {}),
                  ...(w.gone === true ? { gone: true as const } : {}),
                },
              ]
            : [],
        )
      : [];
  for (const [type, u] of Object.entries(b.types))
    if (isObj(u)) out.types[type] = { reads: whos(u.reads), writes: whos(u.writes) };
  return out;
}
/** The inbox card (decided 2026-10-22): what it does, where it came from, its day and the days around it. */
export interface InboxCard {
  action: CardAction;
  /** The connected assistant that proposes it, when it may only propose there (DT-20); its device's name. */
  by: string | null;
  collection: string | null;
  collectionId: string | null;
  kind: CardKind;
  title: string | null;
  day: string | null;
  start: string | null;
  end: string | null;
  source: {
    kind: "mail";
    account: string | null;
    from: string;
    subject: string;
    excerpt: string;
    /** The mail's own row in Boni, for "Ver correo". */
    open: { type: string; id: string } | null;
    /** Its Message-ID: the webmail that opens a mail by it (Gmail; task 55). */
    messageId: string | null;
    /** Whether the owner already opened it, from the mailbox (task 73; null: not known). */
    read: boolean | null;
  } | null;
  /**
   * The card checked again now (task 73): its day from today (-1, 0, 1: «Ayer», «Hoy», «Mañana»; null: further)
   * and its state word («Hecho», «Ya está en el calendario», «Pasado»), sent back as `seen` on «Aceptar».
   */
  now: { fromToday: -1 | 0 | 1 | null; state: CardState | null };
  /** Why it was made: the reader's quote of the mail (verbatim when the server found it in the mail). */
  why: { text: string; verbatim: boolean } | null;
  /**
   * The website of his where he does what the mail asks (D-142): the address he told Boni, from «Memoria», never the
   * mail's. Null when there is none, or the server is one of before.
   */
  site: string | null;
  familiar: number;
  complete: boolean;
  /** "Marcar como hecha" can make it already done (its collection has a task column). */
  canMarkDone: boolean;
  /** Boni would have accepted it alone (measured only, decided 2026-10-23). */
  wouldAccept: boolean;
  mode: "compact" | "detailed";
  context: { day: string; items: { title: string; start: string | null; end: string | null }[] }[];
  /**
   * A time for a task the mail gave none for (the first free hour of its day): asked on the card («Hora propuesta: 16:00»,
   * one tap takes it), or already set when Boni earned it (`do`: the card's start and end say it).
   */
  suggestedTime: {
    start: string;
    end: string;
    startKey: string;
    endKey: string | null;
    outcome: "ask" | "do";
  } | null;
  /** What an earlier proposal of the same thread of mail said, when this one changed its day or hours (task 46). */
  before: { day: string | null; start: string | null; end: string | null } | null;
  /** What the invitation it comes from says and its fields do not: until when it lasts, how it repeats (D-102). */
  invitation?: InvitationSaid | null;
  /** A change to an event he already has, as a later mail of its invitation says (D-101). */
  follow?: FollowSaid | null;
  /** The earlier mails of its thread it also comes from (task 68), newest first; empty when it comes from one. */
  earlier: {
    from: string;
    subject: string;
    at: string | null;
    open: { type: string; id: string };
  }[];
  /**
   * What the calendar already has of it (task 51): an entry that is the same thing (`external`: an external
   * calendar's event, so «Enlazar» accepts the record linked to it), and others it overlaps.
   */
  calendar: {
    already: {
      title: string;
      start: string | null;
      end: string | null;
      calendar: string | null;
      external: string | null;
    } | null;
    /**
     * An entry at the same moment that may be it («Posible duplicado: «X»», task 58): «Es el mismo» accepts the proposal into
     * that record (`id`), or linked to that external event (`external`).
     */
    same: {
      id: string | null;
      title: string;
      start: string | null;
      end: string | null;
      calendar: string | null;
      external: string | null;
    } | null;
    overlaps: { title: string; start: string | null; end: string | null }[];
  } | null;
}
/** When an event is: `endDay` only when it ends another day. */
export interface SpanSaid {
  day: string;
  start: string | null;
  end: string | null;
  endDay: string | null;
}
export interface InvitationSaid {
  /** When it ends another day, and whether the collection keeps that day. */
  until: { day: string; time: string | null } | null;
  endKept: boolean;
  /** Its place and its video-call link, saved with it; and its hour, when the collection keeps none. */
  where: string | null;
  hourLost: string | null;
  /** How it repeats (no `rule`: on days given one by one); `lost`: in a way Boni cannot follow. */
  repeats: { rule: RuleSaid | null; lost: boolean; kept: boolean } | null;
}
export interface RuleSaid {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  /** Sunday is 0. */
  byWeekday: number[];
  /** Monthly: which of the month's `byWeekday` it is (1 to 5), -1 the last. */
  nth: number | null;
  /** Monthly, on several days: each the `n`th of its weekday `wd`, or the day `n` itself; -1, the last. */
  on: { n: number; wd: number | null }[] | null;
  until: string | null;
}
export interface FollowSaid {
  /** Its title as he has it, when that changes too. */
  renamed: string | null;
  open: { type: string; id: string };
  off: boolean;
  /** For every event of the series from today on: how many are moved, taken away and added. */
  all: { move: number; take: number; add: number } | null;
  was: SpanSaid;
  now: SpanSaid;
  /** Its place and its link as he has them and as they would be, when they change. */
  where: { was: string; now: string } | null;
}
/** A card's state word (task 73): the same task already done, already in the calendar, or its day or hour passed. */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const optStr = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
const optMatch = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : null);
const timesOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0);
/** The longest place and link of an event that a card paints. */
const PLACE = 2600;
/** Several days of a month, whole or not at all: some of them would be another repetition. */
function monthDays(v: unknown): RuleSaid["on"] {
  if (!Array.isArray(v) || !v.length || v.length > 40) return null;
  const whole = (n: unknown, from: number, to: number): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= from && n <= to;
  const days = v.flatMap((x): NonNullable<RuleSaid["on"]> => {
    const { n, wd } = isObj(x) ? x : {};
    const last = n === -1;
    if (wd === null) return last || whole(n, 1, 31) ? [{ n: n as number, wd }] : [];
    return whole(wd, 0, 6) && (last || whole(n, 1, 5)) ? [{ n: n as number, wd }] : [];
  });
  return days.length === v.length ? days : null;
}
function parseInvitation(v: unknown): InvitationSaid | null {
  if (!isObj(v)) return null;
  const [day, time] = (optStr(v.until, 16) ?? "").split(" ");
  const r = isObj(v.repeats) ? v.repeats : null;
  const rule = isObj(r?.rule) ? r.rule : null;
  const freq = (["daily", "weekly", "monthly", "yearly"] as const).find((f) => f === rule?.freq);
  return {
    until: optMatch(day, DAY_RE) ? { day: day as string, time: optMatch(time, TIME_RE) } : null,
    endKept: v.endKept === true,
    where: optStr(v.where, PLACE),
    hourLost: optStr(v.hourLost, 20),
    repeats: r && {
      rule:
        rule && freq
          ? {
              freq,
              interval: timesOf(rule.interval) || 1,
              byWeekday: (Array.isArray(rule.byWeekday) ? rule.byWeekday : []).filter(
                (d): d is number => Number.isInteger(d) && d >= 0 && d < 7,
              ),
              nth: [1, 2, 3, 4, 5, -1].find((n) => n === rule.nth) ?? null,
              on: monthDays(rule.on),
              until: optMatch(rule.until, DAY_RE),
            }
          : null,
      lost: r.lost === true,
      kept: r.kept === true,
    },
  };
}
function parseFollow(v: unknown): FollowSaid | null {
  if (!isObj(v) || !isObj(v.open)) return null;
  const { type, id } = v.open;
  if (typeof type !== "string" || typeof id !== "string") return null;
  const span = (x: unknown): SpanSaid => {
    const s = isObj(x) ? x : {};
    return {
      day: optMatch(s.day, DAY_RE) ?? "",
      start: optMatch(s.start, TIME_RE),
      end: optMatch(s.end, TIME_RE),
      endDay: optMatch(s.endDay, DAY_RE),
    };
  };
  const all = isObj(v.all) ? v.all : null;
  return {
    renamed: optStr(v.renamed, 200),
    open: { type: type.slice(0, 100), id: id.slice(0, 100) },
    off: v.off === true,
    all: all && { move: timesOf(all.move), take: timesOf(all.take), add: timesOf(all.add) },
    was: span(v.was),
    now: span(v.now),
    where: isObj(v.where)
      ? { was: optStr(v.where.was, PLACE) ?? "", now: optStr(v.where.now, PLACE) ?? "" }
      : null,
  };
}
function parseCard(v: unknown): InboxCard | null {
  if (!isObj(v)) return null;
  const src = isObj(v.source) ? v.source : null;
  const source: InboxCard["source"] =
    src?.kind === "mail"
      ? {
          kind: "mail",
          account: optStr(src.account, 200),
          from: optStr(src.from, 200) ?? "",
          subject: optStr(src.subject, 200) ?? "",
          excerpt: optStr(src.excerpt, 1500) ?? "",
          messageId: optStr(src.messageId, 300),
          read: typeof src.read === "boolean" ? src.read : null,
          open:
            isObj(src.open) && typeof src.open.type === "string" && typeof src.open.id === "string"
              ? { type: src.open.type.slice(0, 100), id: src.open.id.slice(0, 100) }
              : null,
        }
      : null;
  return {
    action: oneOf(CARD_ACTIONS, v.action) ?? "other",
    by: optStr(v.by, 200),
    collection: optStr(v.collection, 200),
    collectionId: optStr(v.collectionId, 100),
    kind: oneOf(CARD_KINDS, v.kind) ?? "item",
    title: optStr(v.title, 300),
    day: optMatch(v.day, DAY_RE),
    start: optMatch(v.start, TIME_RE),
    end: optMatch(v.end, TIME_RE),
    source,
    now: {
      fromToday:
        isObj(v.now) && (v.now.fromToday === -1 || v.now.fromToday === 0 || v.now.fromToday === 1)
          ? v.now.fromToday
          : null,
      state: isObj(v.now) ? oneOf(CARD_STATES, v.now.state) : null,
    },
    why:
      isObj(v.why) && typeof v.why.text === "string" && v.why.text.trim()
        ? { text: v.why.text.slice(0, 300), verbatim: v.why.verbatim === true }
        : null,
    site: typeof v.site === "string" && v.site.length <= 2000 ? v.site : null,
    familiar: typeof v.familiar === "number" ? v.familiar : 0,
    complete: v.complete === true,
    canMarkDone: v.canMarkDone === true,
    wouldAccept: v.wouldAccept === true,
    mode: v.mode === "compact" ? "compact" : "detailed",
    suggestedTime:
      isObj(v.suggestedTime) &&
      typeof v.suggestedTime.start === "string" &&
      TIME_RE.test(v.suggestedTime.start) &&
      typeof v.suggestedTime.startKey === "string"
        ? {
            start: v.suggestedTime.start,
            end:
              typeof v.suggestedTime.end === "string" && TIME_RE.test(v.suggestedTime.end)
                ? v.suggestedTime.end
                : "",
            startKey: v.suggestedTime.startKey.slice(0, 80),
            endKey:
              typeof v.suggestedTime.endKey === "string"
                ? v.suggestedTime.endKey.slice(0, 80)
                : null,
            outcome: v.suggestedTime.outcome === "do" ? "do" : "ask",
          }
        : null,
    before: isObj(v.before)
      ? {
          day: optMatch(v.before.day, DAY_RE),
          start: optMatch(v.before.start, TIME_RE),
          end: optMatch(v.before.end, TIME_RE),
        }
      : null,
    earlier: Array.isArray(v.earlier)
      ? v.earlier.slice(0, 5).flatMap((e) =>
          isObj(e) &&
          isObj(e.open) &&
          typeof e.open.type === "string" &&
          typeof e.open.id === "string"
            ? [
                {
                  from: optStr(e.from, 200) ?? "",
                  subject: optStr(e.subject, 200) ?? "",
                  at: optStr(e.at, 40) ?? null,
                  open: { type: e.open.type, id: e.open.id },
                },
              ]
            : [],
        )
      : [],
    invitation: parseInvitation(v.invitation),
    follow: parseFollow(v.follow),
    calendar: isObj(v.calendar)
      ? {
          already: isObj(v.calendar.already)
            ? {
                title: optStr(v.calendar.already.title, 120) ?? "",
                start: optMatch(v.calendar.already.start, TIME_RE),
                end: optMatch(v.calendar.already.end, TIME_RE),
                calendar: optStr(v.calendar.already.calendar, 80),
                external: optStr(v.calendar.already.external, 300),
              }
            : null,
          same: isObj(v.calendar.same)
            ? {
                id: optStr(v.calendar.same.id, 80),
                title: optStr(v.calendar.same.title, 120) ?? "",
                start: optMatch(v.calendar.same.start, TIME_RE),
                end: optMatch(v.calendar.same.end, TIME_RE),
                calendar: optStr(v.calendar.same.calendar, 80),
                external: optStr(v.calendar.same.external, 300),
              }
            : null,
          overlaps: Array.isArray(v.calendar.overlaps)
            ? v.calendar.overlaps
                .filter(isObj)
                .slice(0, 3)
                .map((o) => ({
                  title: optStr(o.title, 120) ?? "",
                  start: optMatch(o.start, TIME_RE),
                  end: optMatch(o.end, TIME_RE),
                }))
            : [],
        }
      : null,
    context: Array.isArray(v.context)
      ? v.context.filter(isObj).flatMap((d) => {
          const day = optMatch(d.day, DAY_RE);
          if (!day) return [];
          const items = Array.isArray(d.items)
            ? d.items.filter(isObj).map((i) => ({
                title: optStr(i.title, 120) ?? "",
                start: optMatch(i.start, TIME_RE),
                end: optMatch(i.end, TIME_RE),
              }))
            : [];
          return [{ day, items: items.slice(0, 30) }];
        })
      : [],
  };
}
const levelOf = (v: unknown): AiLevel => AI_LEVELS.find((l) => l === v) ?? "visible";
/** A vault zone moved into Boni: no AI ever sees it, and no screen changes that. */
export type Zone = "restricted" | "private";
const zoneOf = (v: unknown): Zone | undefined =>
  v === "restricted" || v === "private" ? v : undefined;
export interface Visibility {
  id: string;
  name: string;
  level: AiLevel;
  /** Its own level, null when it has none, and the one it has then: its mother's (`under`) or the one for all. */
  own: AiLevel | null;
  rest: AiLevel;
  under?: string;
  count: number;
  zone?: Zone;
}
/** With the level of all those with none of their own; null from a server that has no such one (D-134). */
export interface VisibilityList {
  all: AiLevel | null;
  types: Visibility[];
}
/** A level for all to be asked, with the server's word for the collections it opens. */
export interface LevelForAll {
  level: AiLevel;
  opens?: string;
}
const oneLevel = (v: unknown): AiLevel | undefined => AI_LEVELS.find((l) => l === v);
/** What a collection says of where its level comes from; from a server that does not, its level is its own. */
const levelFrom = (t: Record<string, unknown>, level: AiLevel) => {
  const under = str(t.under, 80);
  return {
    own: t.own === null ? null : (oneLevel(t.own) ?? level),
    rest: oneLevel(t.rest) ?? "visible",
    ...(under ? { under } : {}),
  };
};

/** One of those who reach a collection, as Privacidad lists them (`GET api/agent/access`). */
export interface Reached {
  actor: string;
  kind: AccessKind;
  /** Null for the mail, which the app names. */
  name: string | null;
  /** The most it does here by itself; `set` is what the owner chose instead, and `level` what it can do now. */
  most: AccessLevel;
  set: AccessLevel | null;
  level: AccessLevel;
  options: AccessLevel[];
  /** The parts of the collection where it does less (docs/datos.md §6.6), and how many come from the ones above. */
  parts: AccessPart[];
  above: number;
  /** What it can be let do in a part; none from a server before 0.8.144, which has no parts. */
  partOptions: PartLevel[];
  /** The fields that cannot be at «nada». */
  needs: string[];
}
/** A field, or the records a filter matches. */
export interface AccessPart {
  id: string;
  field: string | null;
  /** Null, with no field either, when this app cannot read it. */
  filter: DatabaseFilter[] | null;
  level: PartLevel;
  /** Its filter holds for every record: a column of it changed (`unread`), or is hidden from the same one (`unseen`). */
  all?: "unread" | "unseen";
}
/** One made, changed (`id`; alone with a level, the same part at another) or taken away (`level` null). */
export type AccessPartEdit = {
  id?: string;
  field?: string;
  filter?: DatabaseFilter[];
  level: PartLevel | null;
};
const partLevelsOf = (v: unknown) =>
  (Array.isArray(v) ? v : []).flatMap((o) => PART_LEVELS.find((l) => l === o) ?? []);
const parsePart = (v: unknown): AccessPart[] => {
  const [level] = partLevelsOf([isObj(v) ? v.level : null]);
  if (!isObj(v) || typeof v.id !== "string" || !level) return [];
  // Conditions joined with «o» are written by no screen of these: said as one it cannot read, never as another.
  const flat = Array.isArray(v.filter) && v.filter.every((r) => isObj(r) && !("rules" in r));
  return [
    {
      id: v.id,
      field: optStr(v.field, 200),
      filter: flat ? (v.filter as DatabaseFilter[]) : null,
      level,
      ...(v.all === "unread" || v.all === "unseen" ? { all: v.all } : {}),
    },
  ];
};
const accessLevelOf = (v: unknown) => ACCESS_LEVELS.find((l) => l === v) ?? null;
function parseReached(v: unknown): Reached[] {
  return (Array.isArray(v) ? v : []).filter(isObj).flatMap((a) => {
    const kind = ACCESS_KINDS.find((k) => k === a.kind);
    const most = accessLevelOf(a.most);
    const level = accessLevelOf(a.level);
    if (typeof a.actor !== "string" || !kind || !most || !level) return [];
    return [
      {
        actor: a.actor,
        kind,
        name: optStr(a.name, 200),
        most,
        set: accessLevelOf(a.set),
        level,
        options: (Array.isArray(a.options) ? a.options : []).flatMap((o) => accessLevelOf(o) ?? []),
        parts: (Array.isArray(a.parts) ? a.parts : []).flatMap(parsePart),
        above: typeof a.above === "number" ? a.above : 0,
        partOptions: partLevelsOf(a.partOptions),
        needs: (Array.isArray(a.needs) ? a.needs : []).filter((x) => typeof x === "string"),
      },
    ];
  });
}

/** One step of a run as the owner's Registro shows it (`GET api/agent/runs/:id`). */
export interface RunStep {
  id: string;
  /** call, read, ask or reply; and a tool's title («Crear»). */
  op: string;
  title: string | null;
  what: string;
  /** The arguments as the plan wrote them, as text. */
  args: string;
  decision: string | null;
  rule: string | null;
  error: string | null;
  /** The steps it took its data from: the diagram's edges («Recorrido», task 52). */
  deps: string[];
  /** The inputs it took (what the trigger or the code bound): an edge from the trigger. */
  uses: string[];
  /** What the models answered in it, as text (the owner's own content; never markup). */
  answers: string[];
  /** The words of the owner's request it took as they were (its quotes: «informe»), the one part of its arguments said. */
  said?: string[];
  /** Its model calls in this run and their cost (task 91: what is this run's, in orange). */
  calls?: number;
  cost?: number;
  /** What it gave the next step, as the model answered it: the owner's own content, painted as text. */
  output?: unknown;
}
/** A record as a box's panel shows it: its title, collection and fields by their names, as text. */
export interface RecordView {
  id: string;
  title: string;
  collection: string;
  fields: { name: string; value: string }[];
}
/** A run step by step («Recorrido», task 52): all from the journal and the audit, painted as text. */
export interface RunDetail {
  id: string;
  status: string;
  origin: string;
  started: number;
  finished: number | null;
  request: string | null;
  /** The flow of before and the version it ran (docs/flujos.md), when it is one of it; what the plan took from outside its steps. */
  flow: string | null;
  flowVersion: number | null;
  inputs: string[];
  steps: RunStep[];
  /** Each with its collection's name and id (`type`, empty when unknown): the map draws the way the run went. */
  read: { collection: string; type: string; titles: string[]; n: number }[];
  changes: { action: string; title: string; collection: string; type: string; undone: boolean }[];
  /** Each with its rows as the Bandeja showed them, the step that made it and the record it became (task 91). */
  proposals: {
    id?: string;
    title: string;
    status: string;
    type: string | null;
    created?: number;
    decided?: number | null;
    rows?: { name: string; value: string }[];
    step?: string | null;
    record?: RecordView | null;
  }[];
  /** The record that started it (a mail): its title is outside text, painted as text. */
  input: {
    id: string;
    title: string;
    collection: string;
    type: string;
    fields?: { name: string; value: string }[];
  } | null;
  /**
   * What it told the account's devices, by the step that did: the notices that left, as the server counts them (a
   * «Probar» told none, nor did an «Avisar» its tool refused). Never worked out here from the steps' decisions.
   */
  told: { step: string; n: number }[];
  /** The node of the map it belongs to (`auto:…`, `boni:chat`, `boni:review`, `boni:inbox`); null: none. */
  owner: string | null;
  decisions: { area: string; p: number; outcome: string; result: string | null }[];
  models: {
    role: string;
    provider: string;
    model: string;
    input: number;
    output: number;
    cost: number | null;
    at: number;
    /** It answered in place of this one, whose provider refused the account: why, a fixed code (task 133). */
    instead?: { of: string; why: string };
  }[];
}

/** Who made a record and from what («¿De dónde viene?», apps/server origin.ts). */
export interface Origin {
  by: OriginBy;
  at: number;
  /** The user's device, or the assistant's name. */
  device: string | null;
  /** The run that made or proposed it, and the node of the map it belongs to. */
  run: {
    id: string;
    flow: string | null;
    flowVersion: number | null;
    started: number;
    owner: string | null;
  } | null;
  /** The record that started that run (a mail): outside text, painted as text. */
  input: { id: string; title: string; collection: string } | null;
  /** It came through the Bandeja: what was proposed (its title, outside text), when, and accepted (by the user, or
   * by Boni alone). */
  proposal: { title: string; created: number; decided: number | null; alone: boolean } | null;
  /** It was made from a stretch of what Boni records (docs/datos.md DT-28): the series and from when to when. */
  series: { id: string; from: number; to: number } | null;
  /** The automation's run that made it or asked it (task 300), `drawn` when the map has that automation. */
  automation: { id: string; name: string; run: string; at: number; drawn: boolean } | null;
}
export function parseOrigin(b: unknown): Origin | null {
  if (!isObj(b)) return null;
  const by = oneOf(ORIGIN_BY, b.by);
  if (!by || typeof b.at !== "number") return null;
  const r = isObj(b.run) ? b.run : null;
  const i = isObj(b.input) ? b.input : null;
  const p = isObj(b.proposal) ? b.proposal : null;
  const o = isObj(b.series) ? b.series : null;
  const a = isObj(b.automation) ? b.automation : null;
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
  return {
    by,
    at: b.at,
    device: s(b.device, 60),
    run:
      r && typeof r.id === "string" && typeof r.started === "number"
        ? {
            id: r.id.slice(0, 80),
            flow: s(r.flow, 80),
            flowVersion: typeof r.flowVersion === "number" ? r.flowVersion : null,
            started: r.started,
            owner: typeof r.owner === "string" && MAP_ID.test(r.owner) ? r.owner : null,
          }
        : null,
    input:
      i && typeof i.id === "string"
        ? {
            id: i.id.slice(0, 80),
            title: s(i.title, 120) ?? "",
            collection: s(i.collection, 80) ?? "",
          }
        : null,
    proposal:
      p && typeof p.created === "number"
        ? {
            title: s(p.title, 120) ?? "",
            created: p.created,
            decided: typeof p.decided === "number" ? p.decided : null,
            alone: p.alone === true,
          }
        : null,
    series:
      o && typeof o.id === "string" && typeof o.from === "number" && typeof o.to === "number"
        ? { id: o.id.slice(0, 80), from: o.from, to: o.to }
        : null,
    automation:
      a && typeof a.id === "string" && typeof a.run === "string" && typeof a.at === "number"
        ? {
            id: a.id.slice(0, 80),
            name: s(a.name, 120) ?? "",
            run: a.run.slice(0, 80),
            at: a.at,
            drawn: a.drawn === true,
          }
        : null,
  };
}

/** A plan expression as text: a literal as it is, a quote of the request in quotes, a reference by name. */
export function exprText(e: unknown): string {
  if (!isObj(e)) return "?";
  if ("lit" in e) return JSON.stringify(e.lit);
  if ("quote" in e) return `«${String(e.quote)}»`;
  if ("ref" in e) return String(e.ref);
  if ("fn" in e && Array.isArray(e.args))
    return `${String(e.fn)}(${e.args.map(exprText).join(", ")})`;
  return "?";
}

export interface RunSummary {
  id: string;
  origin: string;
  device: string | null;
  status: string;
  started: number;
  finished: number | null;
  /** What it was (the server's `runInfo`; missing from an older server). Outside text, shown only as text. */
  what?: RunWhat;
  proposals?: { pending: number; accepted: number; rejected: number; stale: number };
  /** The first few things it changed, and how many in all. */
  changes?: RunChange[];
  changed?: number;
  /** Boni accepted the proposal alone («Solo», docs/fiabilidad.md §3.4). */
  alone?: boolean;
}
export type RunWhat =
  | { kind: "request"; text: string }
  | { kind: "mail"; subject: string; from: string; account: string | null }
  | { kind: "measure"; subject: string }
  | { kind: "review" }
  | { kind: "accepted" }
  | { kind: "test"; flow: string }
  /** A run of a flow (on its schedule, or by hand), by the flow's name. */
  | { kind: "flow"; flow: string }
  | { kind: "other" };
/** A proposal he refused: no run says it, so the Registro shows it among them. Its title is outside text. */
export interface Rejection {
  id: string;
  at: number;
  title: string;
  collection: string;
}
/** How often Boni would have accepted alone over the owner's last decisions, and been right (the server's rule). */
export interface AutoAccept {
  decided: number;
  would: number;
  right: number;
}
/**
 * How right Boni's decisions are in one area (docs/fiabilidad.md §3.3, §3.4): what the Registro's «Acierto» and
 * Settings «Decisiones» show, with the area's «Solo» switch where it has one.
 */
export interface AreaAccuracy {
  area: string;
  cost: "A" | "B" | "C";
  total: number;
  done: number;
  asked: number;
  nothing: number;
  judged: number;
  right: number;
  levels: { from: number; to: number; judged: number; right: number }[];
}
export interface RunChange {
  action: RunAction;
  title: string;
  collection: string;
  undone: boolean;
}
/** A change of a run in words; of what was deleted for good since (D-73) there is no name left. */
export const changeWords = (
  t: (key: string, params?: Record<string, string | number>) => string,
  c: { action: string; title: string; collection: string },
): string =>
  c.title || c.collection
    ? t(`log.change.${c.action}`, { title: c.title, collection: c.collection })
    : t("log.change.gone");
const count = (v: unknown): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, 1_000_000) : 0;
function runWhat(v: unknown): RunWhat | undefined {
  if (!isObj(v)) return undefined;
  const s = (x: unknown, max = 300) => (typeof x === "string" ? x.slice(0, max) : "");
  switch (v.kind) {
    case "request":
      return { kind: "request", text: s(v.text) };
    case "mail":
      return {
        kind: "mail",
        subject: s(v.subject),
        from: s(v.from),
        account: typeof v.account === "string" ? v.account.slice(0, 200) : null,
      };
    case "measure":
      return { kind: "measure", subject: s(v.subject) };
    case "review":
    case "accepted":
      return { kind: v.kind };
    case "test":
      return { kind: "test", flow: s(v.flow, 80) };
    case "flow":
      return { kind: "flow", flow: s(v.flow, 80) };
    default:
      return { kind: "other" };
  }
}
/** A question (the agent's `ask`): its prompt and options as painted values; null when it is not one. */
export function parseAsk(p: unknown): AskPending | null {
  if (!isObj(p) || typeof p.id !== "string" || p.kind !== "ask") return null;
  const control = ASK_CONTROLS.find((c) => c === p.control);
  if (!control) return null;
  const prompt = parsePainted(p.prompt);
  if (!prompt) return null;
  const f = p.field;
  const field =
    isObj(f) && str(f.type, 80) && str(f.field, 80)
      ? {
          type: f.type as string,
          field: f.field as string,
          names: strs(f.names)
            .slice(0, 500)
            .map((n) => n.slice(0, 200)),
        }
      : null;
  const would = Array.isArray(p.would)
    ? p.would.slice(0, 200).flatMap((w): RehearsalItem[] => {
        if (!isObj(w)) return [];
        const view = parseConfirmView(w.view);
        const decision =
          w.decision === "allow" || w.decision === "propose" || w.decision === "confirm"
            ? w.decision
            : null;
        return view && decision ? [{ decision, view }] : [];
      })
    : null;
  const seen = str(p.seen, 80);
  return {
    kind: "ask",
    id: p.id.slice(0, 80),
    control,
    prompt,
    options: (Array.isArray(p.options) ? p.options : [])
      .slice(0, 20)
      .map((o) => parsePainted(o))
      .filter((x): x is Painted => x !== null),
    ...(field ? { field } : {}),
    ...(would ? { would } : {}),
    ...(seen ? { seen } : {}),
    ...(p.closed === true ? { closed: true as const } : {}),
  };
}

/**
 * What a question's card in the Bandeja answers: a choice, words, and, for an automation's «Preguntar» (AU-125), «Sí o
 * no» and «Varias opciones».
 */
export type RequestAnswer =
  | { choice: number }
  | { text: string }
  | { yes: boolean }
  | { choices: number[] }
  | { number: number }
  | { date: string }
  /** «Un archivo» (AU-222): its row of his files. */
  | { file: string };
/** A cell his hand names (AU-209, AU-210): the server works out its print from the published version. */
export interface CellName {
  step: string;
  collection: string;
  action: WriteAction;
}

const CELL_ACTIONS: ReadonlySet<string> = new Set(WRITE_ACTIONS);
/** The step, collection and action of a cell from the wire, or null. */
export function cellNameOf(x: unknown): CellName | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.step !== "string" || typeof o.collection !== "string") return null;
  if (typeof o.action !== "string" || !CELL_ACTIONS.has(o.action)) return null;
  return {
    step: o.step.slice(0, 80),
    collection: o.collection.slice(0, 80),
    action: o.action as CellName["action"],
  };
}
/**
 * A pause or a suggestion of an automation's cell waiting in the Bandeja (AU-209, AU-210): the app words it from
 * these fields; the names are his, painted as plain text. `mayDecide` is the server's word for this device.
 */
export interface LearningCard extends CellName {
  kind: "paused" | "suggested";
  automation: string;
  name: string;
  stepName: string;
  collectionName: string;
  why: "inARow" | "share" | null;
  decided: number;
  right: number;
  at: number;
  mayDecide: boolean;
}
const plainName = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
const counted = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, 1_000) : 0;
export function learningCardOf(x: unknown): LearningCard[] {
  const cell = cellNameOf(x);
  if (!cell || !isObj(x)) return [];
  if (x.kind !== "paused" && x.kind !== "suggested") return [];
  const automation = str(x.automation, 80);
  if (!automation) return [];
  return [
    {
      ...cell,
      kind: x.kind,
      automation,
      name: plainName(x.name),
      stepName: plainName(x.stepName),
      collectionName: plainName(x.collectionName),
      why: x.why === "inARow" || x.why === "share" ? x.why : null,
      decided: counted(x.decided),
      right: counted(x.right),
      at: typeof x.at === "number" ? x.at : 0,
      mayDecide: x.mayDecide === true,
    },
  ];
}

/**
 * What Boni proposes by how he takes its calls while a situation of his goes on (D-180): that they wait for its end, that
 * they come as a notice, or that he looks at what tells of it. The app words it; `name` is his, painted as plain text.
 */
export const HABITS = ["later", "notice", "signs"] as const;
export interface HabitCard {
  situation: string;
  name: string;
  habit: (typeof HABITS)[number];
}
export function habitCardOf(x: unknown): HabitCard[] {
  if (!isObj(x)) return [];
  const situation = str(x.situation, 80);
  const habit = HABITS.find((h) => h === x.habit);
  return situation && habit ? [{ situation, name: plainName(x.name), habit }] : [];
}

/** What takes back an answer to a cell: his «No», or his «Quitar pausa». */
export type CellUndo = "undecline" | "repause";
export const cellUndoOf = (v: unknown): CellUndo | null =>
  v === "undecline" || v === "repause" ? v : null;
/** A published cell as Settings › Decisiones lists it (AU-209): its count, his last answer and what undoes it. */
export interface LearnedCell extends CellName {
  automation: string;
  name: string;
  stepName: string;
  collectionName: string;
  mode: "yes" | "ask";
  decided: number;
  right: number;
  /** When Boni paused it, when he said «No» and when he lifted its last pause. */
  paused: number | null;
  declined: number | null;
  lifted: number | null;
  undo: CellUndo | null;
}
function learnedCellOf(x: unknown): LearnedCell[] {
  const cell = cellNameOf(x);
  if (!cell || !isObj(x) || (x.mode !== "yes" && x.mode !== "ask")) return [];
  const automation = str(x.automation, 80);
  if (!automation) return [];
  const when = (v: unknown) => (typeof v === "number" ? v : null);
  return [
    {
      ...cell,
      automation,
      name: plainName(x.name),
      stepName: plainName(x.stepName),
      collectionName: plainName(x.collectionName),
      mode: x.mode,
      decided: counted(x.decided),
      right: counted(x.right),
      paused: isObj(x.paused) ? when(x.paused.at) : null,
      declined: when(x.declined),
      lifted: when(x.lifted),
      undo: cellUndoOf(x.undo),
    },
  ];
}

/** A sender rule as «Ver el cambio» lists it (AU-211): his text and the collection's name now. */
export interface InstructionsRule {
  sender: string;
  do: "skip" | "collection";
  collection: string | null;
}
/** An example as «Ver el cambio» lists it: the mail's subject (someone else's text) and the titles kept. */
export interface InstructionsExample {
  subject: string;
  want: string[];
}
/** An «Agente»'s example as «Ver el cambio» lists it (D-118): its day, what came in, and what to save of it (empty: nothing). */
export interface InstructionsCase {
  day?: string;
  read: string;
  want: string;
}
/**
 * What «Revisar instrucciones» suggests, waiting in the Bandeja (AU-211): a change of an automation's draft, with its
 * rules and examples before and what it adds, measured on his decisions. Every text is his or someone else's, painted
 * as plain text; `mayDecide` is the server's word for this device.
 */
export interface InstructionsCard {
  kind: "instructions";
  id: string;
  automation: string;
  name: string;
  /** Of «Leer correo», with its rules and examples; an «Agente»'s suggestion (part 2b) shows only its text. */
  mail: boolean;
  rules: { before: InstructionsRule[]; added: InstructionsRule[] };
  examples: { before: InstructionsExample[]; added: InstructionsExample[] };
  /**
   * A model step's text rewritten (AU-211, part 2b): the step's name, its text now and the proposed one, written by
   * a model from outside text. Both painted as plain text.
   */
  text: { step: string; before: string; after: string } | null;
  /** An «Agente»'s examples before and those it adds (D-118), as they go in its panel. */
  cases: { step: string; before: InstructionsCase[]; added: InstructionsCase[] } | null;
  before: number;
  after: number;
  total: number;
  at: number;
  mayDecide: boolean;
}
const textOfWire = (x: unknown): InstructionsCard["text"] =>
  isObj(x) && typeof x.before === "string" && typeof x.after === "string"
    ? {
        step: plainName(x.step),
        before: x.before.slice(0, 4000),
        after: x.after.slice(0, 4000),
      }
    : null;
const caseOfWire = (x: unknown): InstructionsCase[] =>
  isObj(x) && typeof x.read === "string"
    ? [
        {
          ...(typeof x.day === "string" && /^\d{4}-\d\d-\d\d$/.test(x.day) ? { day: x.day } : {}),
          read: x.read.slice(0, 1500),
          want: typeof x.want === "string" ? x.want.slice(0, 1500) : "",
        },
      ]
    : [];
const casesOfWire = (x: unknown): InstructionsCard["cases"] => {
  if (!isObj(x)) return null;
  const added = listOf(x.added, caseOfWire, 5);
  return added.length
    ? { step: plainName(x.step), before: listOf(x.before, caseOfWire, 5), added }
    : null;
};
const ruleOfWire = (x: unknown): InstructionsRule[] =>
  isObj(x) && typeof x.sender === "string"
    ? [
        {
          sender: x.sender.slice(0, 320),
          do: x.do === "collection" ? "collection" : "skip",
          collection: x.do === "collection" ? plainName(x.collection) : null,
        },
      ]
    : [];
const exampleOfWire = (x: unknown): InstructionsExample[] =>
  isObj(x)
    ? [
        {
          subject: plainName(x.subject),
          want: Array.isArray(x.want)
            ? x.want
                .filter((t): t is string => typeof t === "string")
                .slice(0, 20)
                .map(plainName)
            : [],
        },
      ]
    : [];
const listOf = <T>(v: unknown, of: (x: unknown) => T[], n: number): T[] =>
  Array.isArray(v) ? v.slice(0, n).flatMap(of) : [];
export function instructionsCardOf(x: unknown): InstructionsCard[] {
  if (!isObj(x) || x.kind !== "instructions") return [];
  const id = str(x.id, 120);
  const automation = str(x.automation, 80);
  if (!id || !automation) return [];
  const rules = isObj(x.rules) ? x.rules : {};
  const examples = isObj(x.examples) ? x.examples : {};
  return [
    {
      kind: "instructions",
      id,
      automation,
      name: plainName(x.name),
      // A server before part 2b's second PR sent only the mail's.
      mail: x.mail !== false,
      rules: {
        before: listOf(rules.before, ruleOfWire, 500),
        added: listOf(rules.added, ruleOfWire, 500),
      },
      examples: {
        before: listOf(examples.before, exampleOfWire, 20),
        added: listOf(examples.added, exampleOfWire, 20),
      },
      text: textOfWire(x.text),
      cases: casesOfWire(x.cases),
      before: counted(x.before),
      after: counted(x.after),
      total: counted(x.total),
      at: typeof x.at === "number" ? x.at : 0,
      mayDecide: x.mayDecide === true,
    },
  ];
}

/**
 * A question from background work waiting in the panel (decided 2026-10-24): what it asks, until when, and where it
 * came from (the mail being read; outside text, shown only as text).
 */
export interface InboxRequest {
  id: string;
  run: string;
  ask: AskPending;
  created: number;
  expires: number;
  about: RunWhat | null;
  /** The mail's own row, for "Ver correo". */
  open: { type: string; id: string } | null;
  /** An automation's «Preguntar» (AU-125): the automation that asks, as the version that ran names it. */
  automation?: { id: string; name: string };
  /**
   * An «Avisar»'s card (AU-246, «Por dónde» with «Bandeja»): nothing to answer, only «Descartar». Its text is
   * `ask.prompt`, an `ask` of no options that is never answered.
   */
  notice?: true;
  /**
   * Whether this device answers or puts away the card, as the server says it (`mayAnswer`, decision 26 of
   * docs/automatizaciones.md §10: any device of the account, unless the step asks for a personal one). Absent from a
   * server that does not say: the card answers, and the server decides when it is sent.
   */
  mayAnswer?: boolean;
}

/** «Modelos» (decided 2026-10-24): which model does each role, what it spends, how it treats the data. */
export interface ModelChoice {
  connection: ModelConnection;
  model: string;
  zdr: boolean;
}
export interface ModelRoleView extends ModelChoice {
  role: ModelRole;
  privacy: ModelPrivacy;
  chosen: boolean;
  missingKey: boolean;
}
export interface ModelEvaluation extends ModelChoice {
  role: ModelRole;
  at: number;
  right: number;
  total: number;
  wrong: number;
  cost: number;
  /**
   * `note`: the evaluation's own words for the logs (a code or English), never painted. `failed`: who failed and what,
   * as fixed codes (task 132), painted in words by `evalFailText`; absent from an evaluation made before it.
   */
  cases: { name: string; ok: boolean; note: string; failed?: { who: string; what: string } }[];
  /** The decider's calibration by level of confidence, when the evaluation measured it (docs/fiabilidad.md §3.3). */
  calibration?: { from: number; to: number; judged: number; right: number }[];
}
export interface ModelSpendRow {
  role: string;
  provider: string;
  model: string;
  calls: number;
  eur: number;
  unpriced: number;
}
export interface ModelsView {
  roles: ModelRoleView[];
  /** `refused`: the code its provider refused that key or its account with, in its last call. */
  connections: {
    connection: ModelConnection;
    mine: boolean;
    server: boolean;
    refused?: string;
  }[];
  /** The Claude models his own Anthropic key reaches, in dollars per million tokens (D-122); none from an older server. */
  direct: DirectModel[];
  /** This account has its own Claude plan on the server, and this device may use it (D-126). */
  plan: boolean;
  /** It may sign in with its ChatGPT plan, from this device (D-185). */
  chatgpt: boolean;
  /** The chat looks at his data before it answers (D-176); null from a server that cannot. */
  looks: boolean | null;
  budget: { monthlyEur: number; warnAt: number };
  /** Passing the warning tells: Boni's «Aviso del presupuesto» is on (a server from before it always told). */
  notice: boolean;
  usdToEur: number;
  spending: {
    month: string;
    eur: number;
    rows: ModelSpendRow[];
    byDay: { day: string; eur: number; byModel: Record<string, number> }[];
  };
  over: boolean;
  evaluations: ModelEvaluation[];
  evaluating: (ModelChoice & { role: ModelRole }) | null;
}
/** A Claude his own key reaches; `long`: what a call costs once its input passes `over` tokens. */
export interface DirectModel {
  model: string;
  input: number;
  output: number;
  long?: { over: number; input: number; output: number };
}
/** The owner's Claude plan as the server finds it now (D-126): `state`, «ready» or why it cannot answer. */
export interface ClaudePlan {
  on: boolean;
  /** It looks at his data before it answers (D-191); null: an older server, which has no such switch. */
  looks: boolean | null;
  state: string;
  version: string;
}
/** The owner's ChatGPT plan as the server finds it now (D-185): «ready», or why it cannot answer, and whose it is. */
export interface ChatGptPlan {
  on: boolean;
  state: (typeof GPT_STATES)[number];
  who: string;
  /** Just signed out: OpenAI was told too. */
  closed: boolean;
}
const GPT_STATES = [
  "ready",
  "signed-out",
  "expired",
  "network",
  "refused",
  "empty",
  "failed",
] as const;
export interface CatalogueModel {
  id: string;
  name: string;
  input: number;
  output: number;
  context: number;
  providers: string[];
  structured: boolean;
}
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const s200 = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
function choiceOf(v: Record<string, unknown>): ModelChoice | null {
  const connection = oneOf(MODEL_CONNECTIONS, v.connection);
  return connection ? { connection, model: s200(v.model, 120), zdr: v.zdr === true } : null;
}
const numOf = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

/**
 * «Modelos» without uses (docs/automatizaciones.md §5.16, FM): the kinds of call a step makes (the step's type says
 * which, never its model), the list of loaded models in the person's order with their tags, and «De la cuenta», a row
 * per kind. What answers is the server's (`resolveModel`); these are what the screen paints.
 */
/** Where a model, a tag or a row is used: its rows «De la cuenta», how many automations and conversations. */
export interface ModelUses {
  rows: ModelKind[];
  automations: number;
  conversations: number;
}
/** A model's evaluation as the list says it (AU-234): its parts summed, «Parcial», «Caducada». */
export interface ModelMark {
  right: number;
  total: number;
  at: number;
  partial: boolean;
  expired: boolean;
}
export interface ListedModel extends ModelChoice {
  /** `connection:model`, with `:zdr`: what a step or a conversation keeps. */
  id: string;
  privacy: ModelPrivacy;
  /** The server brings it: it is not removed. */
  server: boolean;
  kinds: ModelKind[];
  tags: { id: string; name: string }[];
  /** Its connection has a key. */
  key: boolean;
  evaluation: ModelMark | null;
  /** The last try never reached the model: the provider's code (`network`…); its result, if any, is an earlier one. */
  failed: string | null;
  /** What its last evaluation cost, in euros; null without one. */
  cost: number | null;
  /** This month's spending, in euros. */
  eur: number;
  uses: ModelUses;
}
export interface ModelTag {
  /** `tag:` and the tag's id. */
  id: string;
  name: string;
  uses: ModelUses;
}
export interface ModelAccountRow {
  kind: ModelKind;
  /** A model's id, a tag (`tag:…`) or null (the server's). */
  value: string | null;
  /** The model that answers it now; null: «Sin modelo». */
  answers: string | null;
  /** How many automations have a step of this kind that chose nothing. */
  automations: number;
  /**
   * The provider of the one that answers refused the account in its last call: which model answers meanwhile (its id),
   * whose provider it is and why, a fixed code (task 133). Absent when it answers, or on an older server.
   */
  instead?: { id: string; connection: ModelConnection; why: string };
}
export interface ModelsList {
  models: ListedModel[];
  tags: ModelTag[];
  account: ModelAccountRow[];
  /** The model being evaluated, by its id. */
  evaluating: string | null;
  /** This device may change «Modelos» (AU-243): a shared device only reads. A server that does not say: it may. */
  personal: boolean;
}
/** What a step's «Modelo», a row «De la cuenta» or the chat may choose for a kind (AU-238, AU-242). */
export interface ModelChoices {
  kind: ModelKind;
  account: { value: string | null; answers: string | null };
  /** The model «El de la cuenta» is for the «Revisora», who may have her own (AU-245); absent: the server does not say. */
  reviewer?: string | null;
  tags: {
    id: string;
    name: string;
    answers: string | null;
    state: TagState;
  }[];
  models: (ModelChoice & { id: string; privacy: ModelPrivacy; server: boolean })[];
  /** What only the chat may be answered with: the models of the owner's own plans (D-126, D-185). */
  chat: { id: string; model: string; name?: string }[];
  personal: boolean;
}
/** What a change would leave without: the server's `409` before it is done (AU-233, AU-241). */
export interface ModelWhere extends ModelUses {
  tagsLeft: string[];
}
export type EvalCase = ModelEvaluation["cases"][number];
export interface ModelPart {
  right: number;
  total: number;
  wrong: number;
  cost: number;
  at: number;
  cases: EvalCase[];
}
/** A model's evaluation whole, its cases by part (AU-234, «Ver los casos»). */
export interface ModelParts {
  parts: Partial<Record<ModelKind, ModelPart>>;
}

/** Boni's map (docs/sistema.md §4.4, F8; the server's `boniMap`): what brings, starts, reads and writes the data. */
export interface MapNode extends MapNodeLike {
  /** A collection's, an automation's, a page's or an assistant's own name; null for Boni's own (named by `code`). */
  name: string | null;
  code: string | null;
  icon: string;
  runs: number;
  last: number | null;
  calls: number;
  /** US dollars. */
  cost: number;
  models: string[];
  roles: string[];
  /** The models that would answer it now, by their ids: what is read of a node with no roles (AU-245). */
  answers?: string[];
  proposals: number;
  accepted: number;
  /** The Bandeja: rejected in the period, and waiting now. */
  rejected: number;
  pending: number;
  /** A collection's key (what a trigger names). */
  key: string | null;
  rows: number | null;
  parent: string | null;
  on: boolean;
  /** An automation: one of Boni's own, whose name the app says in its language. */
  boni?: boolean;
  pack: string | null;
  /** The devices: how many notices they were told in the period. */
  notices: number;
  /** An automation (AU-47): the version on the map, and the types of the steps that start it. */
  version?: number | null;
  starts?: string[];
  /** Its steps and their arrows, to unfold it (task 300); none from a server before it. */
  graph?: StepsGraph;
}
export interface MapEdge extends MapEdgeLike {
  steps: string[];
}
export interface MapView {
  days: number;
  nodes: MapNode[];
  edges: MapEdge[];
  /** The name of each installed package something came in, by its id (AU-145); none from a server before them. */
  packs: Record<string, string>;
}
const MAP_ID = /^(conn|col|flow|auto|boni|actor|page|block|dev):[A-Za-z0-9_.:@-]{1,120}$/;
/** The account's devices on the map (the server's `DEVICES`): where what Boni tells arrives. */
export const MAP_DEVICES = "dev:all";
/** The devices' node as a map has it, for one whose period has no notice (a run that told before it goes to them). */
export const mapDevices = (): MapNode | null =>
  parseMap({ nodes: [{ id: MAP_DEVICES, kind: "device", code: "devices" }], edges: [] })
    ?.nodes[0] ?? null;
/** Name and value pairs, as text (a record's fields, a proposal's rows). */
function namedValues(v: unknown): { name: string; value: string }[] {
  return Array.isArray(v)
    ? v
        .filter(isObj)
        .slice(0, 20)
        .map((x) => ({
          name: typeof x.name === "string" ? x.name.slice(0, 60) : "",
          value: typeof x.value === "string" ? x.value.slice(0, 200) : "",
        }))
        .filter((x) => x.name && x.value)
    : [];
}
function recordViewOf(v: unknown): RecordView | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id.slice(0, 80),
    title: typeof v.title === "string" ? v.title.slice(0, 120) : "",
    collection: typeof v.collection === "string" ? v.collection.slice(0, 80) : "",
    fields: namedValues(v.fields),
  };
}

/** At most this many steps of an automation on the map, and four times as many arrows. */
const MAX_DRAWN = 400;
/** An automation's steps as the map unfolds them: its texts cut, no arrow to a step that is not there. */
export function graphIn(g: unknown): StepsGraph | undefined {
  if (!isObj(g) || !Array.isArray(g.steps) || !Array.isArray(g.arrows)) return undefined;
  const steps = g.steps.slice(0, MAX_DRAWN).flatMap((s): StepsGraph["steps"] => {
    if (!isObj(s) || typeof s.id !== "string" || typeof s.type !== "string") return [];
    const name = strOf(s.name, 120);
    const collection = strOf(s.collection, 80);
    return [
      {
        id: s.id.slice(0, 80),
        type: s.type.slice(0, 40),
        ...(name ? { name } : {}),
        ...(s.off === true ? { off: true } : {}),
        ...(s.ai === true ? { ai: true } : {}),
        ...(collection ? { collection } : {}),
      },
    ];
  });
  const ids = new Set(steps.map((s) => s.id));
  const arrows = g.arrows.slice(0, 4 * MAX_DRAWN).flatMap((a): StepsGraph["arrows"] => {
    if (!isObj(a) || typeof a.from !== "string" || typeof a.to !== "string") return [];
    if (typeof a.output !== "string" || !ids.has(a.from) || !ids.has(a.to)) return [];
    const name = strOf(a.name, 120);
    return [{ from: a.from, output: a.output.slice(0, 80), ...(name ? { name } : {}), to: a.to }];
  });
  return steps.length ? { steps, arrows } : undefined;
}
export function parseMap(b: unknown): MapView | null {
  if (!isObj(b) || !Array.isArray(b.nodes) || !Array.isArray(b.edges)) return null;
  const nodes: MapNode[] = [];
  for (const n of b.nodes) {
    if (!isObj(n) || typeof n.id !== "string" || !MAP_ID.test(n.id)) continue;
    const kind = MAP_KINDS.find((k) => k === n.kind);
    if (!kind) continue;
    const strs = (v: unknown, max: number) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : [];
    const graph = kind === "automation" ? graphIn(n.graph) : undefined;
    nodes.push({
      id: n.id,
      kind,
      name: strOf(n.name, 120),
      code: strOf(n.code, 40),
      icon: strOf(n.icon, 8) ?? "",
      runs: numOf(n.runs),
      last: typeof n.last === "number" ? n.last : null,
      calls: numOf(n.calls),
      cost: numOf(n.cost),
      models: strs(n.models, 8).map((m) => m.slice(0, 80)),
      roles: strs(n.roles, 8).filter((r) => /^[a-z]{1,20}$/.test(r)),
      answers: strs(n.answers, 8).map((m) => m.slice(0, 200)),
      proposals: numOf(n.proposals),
      accepted: numOf(n.accepted),
      rejected: numOf(n.rejected),
      pending: numOf(n.pending),
      through: n.through === true,
      key: strOf(n.key, 80),
      rows: typeof n.rows === "number" ? n.rows : null,
      parent: typeof n.parent === "string" && MAP_ID.test(n.parent) ? n.parent : null,
      page: typeof n.page === "string" && MAP_ID.test(n.page) ? n.page : null,
      on: n.on !== false,
      pack: strOf(n.pack, 40),
      notices: numOf(n.notices),
      ...(kind === "automation"
        ? {
            boni: n.boni === true,
            version: typeof n.version === "number" ? n.version : null,
            // What starts it, as its published version says: each trigger step's type (AU-47).
            starts: (Array.isArray(n.trigger) ? n.trigger : [])
              .slice(0, 8)
              .flatMap((x) =>
                isObj(x) && typeof x.type === "string" ? [x.type.slice(0, 40)] : [],
              ),
            ...(graph ? { graph, ai: graph.steps.some((x) => x.ai) } : {}),
          }
        : {}),
    });
  }
  const ids = new Set(nodes.map((n) => n.id));
  const edges: MapEdge[] = [];
  for (const e of b.edges) {
    if (!isObj(e) || typeof e.from !== "string" || typeof e.to !== "string") continue;
    const kind = MAP_EDGES.find((k) => k === e.kind);
    if (!kind || !ids.has(e.from) || !ids.has(e.to)) continue;
    edges.push({
      from: e.from,
      to: e.to,
      kind,
      n: typeof e.n === "number" ? e.n : null,
      steps: Array.isArray(e.steps)
        ? e.steps.filter((x): x is string => typeof x === "string" && ID_RE.test(x))
        : [],
      outside: e.outside === true,
      ...(Array.isArray(e.into)
        ? { into: e.into.filter((x): x is string => typeof x === "string" && ids.has(x)) }
        : {}),
      ...(isObj(e.per)
        ? {
            per: Object.fromEntries(
              Object.entries(e.per).filter(
                (x): x is [string, number] => ids.has(x[0]) && typeof x[1] === "number",
              ),
            ),
          }
        : {}),
      ...(Array.isArray(e.via)
        ? { via: e.via.filter((x): x is string => typeof x === "string" && ids.has(x)) }
        : {}),
    });
  }
  const packs = Object.fromEntries(
    Object.entries(isObj(b.packs) ? b.packs : {}).flatMap(([id, name]) =>
      typeof name === "string" ? [[id, name.slice(0, 80)]] : [],
    ),
  );
  return { days: numOf(b.days, 7), nodes, edges, packs };
}

/** Why a flow could not be converted: what of its plan (`tool:entities.update`) and the reason's key (AU-225). */
export interface OffReason {
  what: string;
  reason: string;
}
/** The reasons of a flow that is off as the server sent them, or null; 20 at most. */
export function offOf(v: unknown): OffReason[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .filter(
      (x): x is OffReason => isObj(x) && typeof x.what === "string" && typeof x.reason === "string",
    )
    .slice(0, 20)
    .map((x) => ({ what: x.what.slice(0, 120), reason: x.reason.slice(0, 40) }));
}
const strOf = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
/**
 * An automation a model proposed (apps/server/src/automations/assistant.ts `AutomationProposalView`, AU-140): every
 * word in it a model wrote, painted as plain text.
 */
export interface AutomationProposalView {
  name: string;
  /** The automation it changes, with its name now; null: a new one. */
  changes: { id: string; name: string } | null;
  steps: { id: string; type: string; name: string }[];
  abilities: Ability[];
  /** A change over a draft that changed since: «Caducada». */
  stale: boolean;
}
const ABILITY_ACTIONS: ReadonlySet<string> = new Set(["read", ...WRITE_ACTIONS]);
const ABILITY_WAYS: ReadonlySet<string> = new Set(ABILITY_HOW);
export function parseAutomationProposal(v: unknown): AutomationProposalView | undefined {
  if (!isObj(v) || typeof v.name !== "string") return undefined;
  const c = isObj(v.changes) && typeof v.changes.id === "string" ? v.changes : null;
  return {
    name: v.name.slice(0, 120),
    changes: c ? { id: String(c.id).slice(0, 80), name: str(c.name, 120) ?? String(c.id) } : null,
    steps: (Array.isArray(v.steps) ? v.steps : [])
      .filter(isObj)
      .slice(0, 100)
      .map((x) => ({
        id: str(x.id, 80) ?? "",
        type: str(x.type, 40) ?? "",
        name: str(x.name, 120) ?? "",
      })),
    abilities: (Array.isArray(v.abilities) ? v.abilities : [])
      .filter(
        (a): a is Record<string, unknown> =>
          isObj(a) && typeof a.collection === "string" && ABILITY_ACTIONS.has(String(a.action)),
      )
      .slice(0, 50)
      .map((a) => ({
        collection: String(a.collection).slice(0, 80),
        action: a.action as Ability["action"],
        ...(ABILITY_WAYS.has(String(a.how)) ? { how: a.how as Ability["how"] } : {}),
        ...(a.outside === true ? { outside: true as const } : {}),
        ...(a.byAgent === true ? { byAgent: true as const } : {}),
        steps: strs(a.steps),
      })),
    stale: v.stale === true,
  };
}
export function parseModels(b: unknown): ModelsView | null {
  if (!isObj(b)) return null;
  const roles = (Array.isArray(b.roles) ? b.roles : []).filter(isObj).flatMap((r) => {
    const role = oneOf(MODEL_ROLES, r.role);
    const c = choiceOf(r);
    if (!role || !c) return [];
    const privacy = oneOf(MODEL_PRIVACIES, r.privacy) ?? "unknown";
    return [{ ...c, role, privacy, chosen: r.chosen === true, missingKey: r.missingKey === true }];
  });
  const sp = isObj(b.spending) ? b.spending : {};
  const budget = isObj(b.budget) ? b.budget : {};
  const evaluating = isObj(b.evaluating) ? b.evaluating : null;
  const evalRole = evaluating ? oneOf(MODEL_ROLES, evaluating.role) : null;
  const evalChoice = evaluating ? choiceOf(evaluating) : null;
  return {
    roles,
    connections: (Array.isArray(b.connections) ? b.connections : []).filter(isObj).flatMap((c) => {
      const connection = oneOf(MODEL_CONNECTIONS, c.connection);
      if (!connection) return [];
      const refused =
        typeof c.refused === "string" && /^[a-z0-9-]{1,30}$/.test(c.refused) ? c.refused : null;
      return [
        {
          connection,
          mine: c.mine === true,
          server: c.server === true,
          ...(refused ? { refused } : {}),
        },
      ];
    }),
    direct: (Array.isArray(b.direct) ? b.direct : [])
      .filter(isObj)
      .slice(0, 20)
      .map((m) => ({
        model: s200(m.model, 120),
        input: num(m.input),
        output: num(m.output),
        ...(isObj(m.long)
          ? {
              long: {
                over: num(m.long.over),
                input: num(m.long.input),
                output: num(m.long.output),
              },
            }
          : {}),
      }))
      .filter((m) => m.model),
    plan: b.plan === true,
    chatgpt: b.chatgpt === true,
    looks: typeof b.looks === "boolean" ? b.looks : null,
    budget: { monthlyEur: num(budget.monthlyEur, 10), warnAt: num(budget.warnAt, 0.8) },
    notice: b.notice !== false,
    usdToEur: num(b.usdToEur, 0.9),
    spending: {
      month: s200(sp.month, 7),
      eur: num(sp.eur),
      rows: (Array.isArray(sp.rows) ? sp.rows : [])
        .filter(isObj)
        .slice(0, 100)
        .map((r) => ({
          role: s200(r.role, 40),
          provider: s200(r.provider, 40),
          model: s200(r.model, 120),
          calls: num(r.calls),
          eur: num(r.eur),
          unpriced: num(r.unpriced),
        })),
      byDay: (Array.isArray(sp.byDay) ? sp.byDay : [])
        .filter(isObj)
        .slice(0, 31)
        .map((d) => ({
          day: s200(d.day, 10),
          eur: num(d.eur),
          byModel: Object.fromEntries(
            Object.entries(isObj(d.byModel) ? d.byModel : {})
              .slice(0, 30)
              .map(([k, v]) => [k.slice(0, 120), num(v)]),
          ),
        })),
    },
    over: b.over === true,
    evaluations: (Array.isArray(b.evaluations) ? b.evaluations : [])
      .filter(isObj)
      .slice(0, 20)
      .flatMap((e) => {
        const role = oneOf(MODEL_ROLES, e.role);
        const c = choiceOf(e);
        if (!role || !c) return [];
        return [
          {
            ...c,
            role,
            at: num(e.at),
            right: num(e.right),
            total: num(e.total),
            wrong: num(e.wrong),
            cost: num(e.cost),
            cases: (Array.isArray(e.cases) ? e.cases : [])
              .filter(isObj)
              .slice(0, 50)
              .map((x) => ({
                name: s200(x.name, 300),
                ok: x.ok === true,
                note: s200(x.note, 200),
                // Who failed and what, as fixed codes (task 132): only short codes are kept; `evalFailText` maps them.
                ...(isObj(x.failed) &&
                typeof x.failed.who === "string" &&
                typeof x.failed.what === "string" &&
                /^[a-z0-9-]{1,30}$/.test(x.failed.who) &&
                /^[a-z0-9-]{1,30}$/.test(x.failed.what)
                  ? { failed: { who: x.failed.who, what: x.failed.what } }
                  : {}),
              })),
            ...(Array.isArray(e.calibration)
              ? {
                  calibration: e.calibration
                    .filter(isObj)
                    .slice(0, 10)
                    .map((l) => ({
                      from: Number(l.from) || 0,
                      to: Number(l.to) || 0,
                      judged: count(l.judged),
                      right: count(l.right),
                    })),
                }
              : {}),
          },
        ];
      }),
    evaluating: evalRole && evalChoice ? { ...evalChoice, role: evalRole } : null,
  };
}
const kindsIn = (v: unknown): ModelKind[] =>
  Array.isArray(v) ? MODEL_KINDS.filter((k) => v.includes(k)) : [];
const usesOf = (v: unknown): ModelUses => {
  const u = isObj(v) ? v : {};
  return {
    rows: kindsIn(u.rows),
    automations: num(u.automations),
    conversations: num(u.conversations),
  };
};
const nullStr = (v: unknown, max = 200): string | null =>
  typeof v === "string" && v ? v.slice(0, max) : null;
const markIn = (v: unknown): ModelMark | null =>
  isObj(v)
    ? {
        right: num(v.right),
        total: num(v.total),
        at: num(v.at),
        partial: v.partial === true,
        expired: v.expired === true,
      }
    : null;
const tagsIn = (v: unknown) => (Array.isArray(v) ? v : []).filter(isObj).slice(0, 20);
/** `GET …/models/list` and every write of the list (apps/server/src/models.ts `listView`). */
export function parseModelsList(b: unknown): ModelsList | null {
  if (!isObj(b) || !Array.isArray(b.models)) return null;
  return {
    models: b.models
      .filter(isObj)
      .slice(0, 60)
      .flatMap((m) => {
        const c = choiceOf(m);
        const id = nullStr(m.id);
        if (!c || !id) return [];
        return [
          {
            ...c,
            id,
            privacy: oneOf(MODEL_PRIVACIES, m.privacy) ?? "unknown",
            server: m.server === true,
            kinds: kindsIn(m.kinds),
            tags: tagsIn(m.tags).flatMap((t) => {
              const tid = nullStr(t.id, 40);
              return tid ? [{ id: tid, name: s200(t.name, 24) }] : [];
            }),
            key: m.key === true,
            evaluation: markIn(m.evaluation),
            failed: nullStr(m.failed, 30),
            cost: typeof m.cost === "number" && Number.isFinite(m.cost) ? m.cost : null,
            eur: num(m.eur),
            uses: usesOf(m.uses),
          },
        ];
      }),
    tags: tagsIn(b.tags).flatMap((t) => {
      const id = nullStr(t.id, 40);
      return id ? [{ id, name: s200(t.name, 24), uses: usesOf(t.uses) }] : [];
    }),
    account: (Array.isArray(b.account) ? b.account : []).filter(isObj).flatMap((r) => {
      const kind = oneOf(MODEL_KINDS, r.kind);
      const other = isObj(r.instead) ? r.instead : {};
      const id = nullStr(other.id);
      const connection = oneOf(MODEL_CONNECTIONS, other.connection);
      const why = str(other.why, 30);
      return kind
        ? [
            {
              kind,
              value: nullStr(r.value),
              answers: nullStr(r.answers),
              automations: num(r.automations),
              ...(id && connection && why ? { instead: { id, connection, why } } : {}),
            },
          ]
        : [];
    }),
    evaluating: nullStr(b.evaluating),
    personal: b.personal !== false,
  };
}
/** `GET …/models/choices?kind=` (apps/server/src/models.ts `choices`). */
export function parseModelChoices(b: unknown): ModelChoices | null {
  if (!isObj(b)) return null;
  const kind = oneOf(MODEL_KINDS, b.kind);
  if (!kind) return null;
  const a = isObj(b.account) ? b.account : {};
  return {
    kind,
    account: { value: nullStr(a.value), answers: nullStr(a.answers) },
    ...("reviewer" in b ? { reviewer: nullStr(b.reviewer) } : {}),
    tags: tagsIn(b.tags).flatMap((t) => {
      const id = nullStr(t.id, 40);
      return id
        ? [
            {
              id,
              name: s200(t.name, 24),
              answers: nullStr(t.answers),
              state: oneOf(TAG_STATES, t.state) ?? "no-model",
            },
          ]
        : [];
    }),
    models: (Array.isArray(b.models) ? b.models : [])
      .filter(isObj)
      .slice(0, 60)
      .flatMap((m) => {
        const c = choiceOf(m);
        const id = nullStr(m.id);
        return c && id
          ? [
              {
                ...c,
                id,
                privacy: oneOf(MODEL_PRIVACIES, m.privacy) ?? "unknown",
                server: m.server === true,
              },
            ]
          : [];
      }),
    chat: (Array.isArray(b.chat) ? b.chat : [])
      .filter(isObj)
      .slice(0, 30)
      .map((m) => ({
        id: s200(m.id, 120),
        model: s200(m.model, 120),
        ...(typeof m.name === "string" && m.name ? { name: s200(m.name, 80) } : {}),
      }))
      .filter((m) => m.id && m.model),
    personal: b.personal !== false,
  };
}
export const parseClaudePlan = (b: unknown): ClaudePlan | null =>
  isObj(b) && typeof b.state === "string"
    ? {
        on: b.on === true,
        looks: typeof b.looks === "boolean" ? b.looks : null,
        state: s200(b.state, 30),
        version: s200(b.version, 20),
      }
    : null;
export const parseChatGptPlan = (b: unknown): ChatGptPlan | null =>
  isObj(b) && typeof b.state === "string"
    ? {
        on: b.on === true,
        state: GPT_STATES.find((s) => s === b.state) ?? "failed",
        who: s200(b.who),
        closed: b.closed === true,
      }
    : null;
export const parseModelWhere = (v: unknown): ModelWhere => ({
  ...usesOf(v),
  tagsLeft: (isObj(v) && Array.isArray(v.tagsLeft) ? v.tagsLeft : [])
    .filter((x): x is string => typeof x === "string")
    .slice(0, 20)
    .map((x) => x.slice(0, 24)),
});
const CODE = /^[a-z0-9-]{1,30}$/;
/** A case of an evaluation, kept to what the page paints (task 132: who failed and what, as short codes). */
function caseOf(x: Record<string, unknown>): EvalCase {
  const f = x.failed;
  return {
    name: s200(x.name, 300),
    ok: x.ok === true,
    note: s200(x.note, 200),
    ...(isObj(f) &&
    typeof f.who === "string" &&
    typeof f.what === "string" &&
    CODE.test(f.who) &&
    CODE.test(f.what)
      ? { failed: { who: f.who, what: f.what } }
      : {}),
  };
}
/** `GET …/models/evaluation?id=`: the parts with their cases. */
export function parseModelParts(b: unknown): ModelParts | null {
  if (!isObj(b) || !isObj(b.parts)) return null;
  const parts: ModelParts["parts"] = {};
  for (const k of MODEL_KINDS) {
    const p = b.parts[k];
    if (!isObj(p)) continue;
    parts[k] = {
      right: num(p.right),
      total: num(p.total),
      wrong: num(p.wrong),
      cost: num(p.cost),
      at: num(p.at),
      cases: (Array.isArray(p.cases) ? p.cases : []).filter(isObj).slice(0, 60).map(caseOf),
    };
  }
  return { parts };
}
/** What Settings «Decisiones» shows: the areas and whether Boni learns at all (an older server: it does). */
export interface DecisionsView {
  areas: AreaAccuracy[];
  learning: boolean;
  /** The automations' cells with an answer of his (AU-209); none from an older server. */
  cells: LearnedCell[];
  /** Whether this device may answer them: the server's word. */
  mayDecide: boolean;
}
export const parseDecisions = (b: unknown): DecisionsView => ({
  areas: parseAreas(b),
  learning: !(isObj(b) && b.learning === false),
  cells: (isObj(b) && Array.isArray(b.cells) ? b.cells : []).flatMap(learnedCellOf),
  mayDecide: isObj(b) && b.mayDecide === true,
});
/** What is open, as the server reads it (apps/server/src/screenRefs.ts, where each is said). */
export interface OpenRef {
  kind: string;
  id: string | null;
  /** Of a collection, the view (its tab) it shows, the filter over it that is not saved in it, and what he looks for. */
  view?: string;
  filter?: FilterItem[];
  search?: string;
  /** Of «Automatizaciones», the automation open, and the run of one he is looking at. */
  automation?: string;
  run?: string;
  /** The screen a server from before does not know by its kind. */
  screen?: OpenScreen;
  /** He is in the conversation, and this is what he had open before it. */
  before?: true;
}
/**
 * What is on the screen as the owner writes (docs/sistema.md §4.7, F9; task 85), by reference only: what is open, the
 * Bandeja's cards in the order it shows them, the rows he chose, what he pointed at. The server makes them values
 * from what the store holds, through the models' view.
 */
export interface ScreenRefs {
  open: OpenRef | null;
  inbox: { kind: "proposal" | "question"; id: string }[];
  chosen: string[];
  /** What the owner pointed at for this message (`Ctrl+Shift+E`): blocks, rows, cards, paragraphs, nodes, steps. */
  pointed?: PointedRef[];
  /** What is in view without pointing: blocks, rows and paragraphs from the top, at most `MAX_VISIBLE`. */
  visible?: PointedRef[];
  /** What had the focus before he wrote. */
  focus?: PointedRef;
  /** What the right panel shows: its kind, and what of his it is about. */
  panel?: { kind: string; ref?: PointedRef };
  /** The controls in view that do an action of the list (task 167), and how many more there were. */
  controls?: ControlRef[];
  controlsLeft?: number;
}

/** The areas of `GET /api/agent/decisions` (and of the PUT that turns a switch). */
function parseAreas(b: unknown): AreaAccuracy[] {
  const areas = isObj(b) && Array.isArray(b.areas) ? b.areas : [];
  return areas.filter(isObj).flatMap((a) => {
    const area = str(a.area, 40);
    if (!area) return [];
    const levels = (Array.isArray(a.levels) ? a.levels : []).filter(isObj).map((l) => ({
      from: Number(l.from) || 0,
      to: Number(l.to) || 0,
      judged: count(l.judged),
      right: count(l.right),
    }));
    return [
      {
        area,
        cost: a.cost === "A" || a.cost === "B" ? a.cost : "C",
        total: count(a.total),
        done: count(a.done),
        asked: count(a.asked),
        nothing: count(a.nothing),
        judged: count(a.judged),
        right: count(a.right),
        levels,
      },
    ];
  });
}
function parseCatalogue(b: unknown): CatalogueModel[] {
  const list = isObj(b) && Array.isArray(b.models) ? b.models : [];
  return list
    .filter(isObj)
    .slice(0, 1000)
    .flatMap((m) =>
      typeof m.id === "string" && m.id.length <= 120
        ? [
            {
              id: m.id,
              name: s200(m.name, 120) || m.id,
              input: num(m.input),
              output: num(m.output),
              context: num(m.context),
              providers: (Array.isArray(m.providers) ? m.providers : [])
                .filter((x): x is string => typeof x === "string")
                .slice(0, 60)
                .map((x) => x.slice(0, 60)),
              structured: m.structured === true,
            },
          ]
        : [],
    );
}

function runChanges(v: unknown): RunChange[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v
    .filter(isObj)
    .slice(0, 20)
    .flatMap((c) => {
      const action = oneOf(RUN_ACTIONS, c.action);
      if (!action) return [];
      return [
        {
          action,
          title: typeof c.title === "string" ? c.title.slice(0, 200) : "",
          collection: typeof c.collection === "string" ? c.collection.slice(0, 200) : "",
          undone: c.undone === true,
        },
      ];
    });
}

/** A control as the server reads it: what it is and holds, not its place on the page. */
const bare = (c: ControlBlock): ControlBlock => {
  const { at: _a, ...rest } = c as ControlBlock & { at?: unknown };
  return rest;
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200): string | null =>
  typeof v === "string" && v.length <= max ? v : null;
/** A title only to be read: a longer one is cut, never left out as if it had none (task 245). */
const cut = (v: unknown, max: number): string =>
  typeof v !== "string" ? "" : v.length > max ? `${v.slice(0, max - 1)}…` : v;
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 50) : [];

/** A painted value, or null when it is not one (depth and size are bounded). */
export function parsePainted(v: unknown, depth = 0): Painted | null {
  if (!isObj(v) || depth > 6) return null;
  const integrity = str(v.integrity, 20) ?? "external";
  if (v.t === "v") {
    const sensitivity = str(v.sensitivity, 20) ?? "personal";
    return { t: "v", value: v.value, integrity, sensitivity };
  }
  if (v.t === "list" && Array.isArray(v.items))
    return {
      t: "list",
      integrity,
      items: v.items
        .slice(0, 200)
        .map((i) => parsePainted(i, depth + 1))
        .filter((x): x is Painted => x !== null),
    };
  if (v.t === "rec" && isObj(v.fields)) {
    const fields: Record<string, Painted> = {};
    for (const [k, f] of Object.entries(v.fields).slice(0, 50)) {
      const p = parsePainted(f, depth + 1);
      if (p) fields[k] = p;
    }
    return { t: "rec", integrity, fields };
  }
  return null;
}

export function parseConfirmView(v: unknown): ConfirmView | null {
  if (!isObj(v) || !Array.isArray(v.rows)) return null;
  const tool = str(v.tool, 80);
  const title = str(v.title, 80);
  if (!tool || !title) return null;
  const rows: ConfirmRow[] = [];
  // A confirmation shows every value or none: an entity's fields are one row each.
  if (v.rows.length > 120) return null;
  for (const r of v.rows) {
    if (!isObj(r)) continue;
    const arg = str(r.arg, 100);
    const value = typeof r.value === "string" ? r.value : null;
    if (!arg || value === null) continue;
    rows.push({
      arg,
      role: str(r.role, 20) ?? "",
      value,
      integrity: str(r.integrity, 20) ?? "external",
      sources: strs(r.sources),
      marks: strs(r.marks),
      ...(str(r.name, 80) ? { name: str(r.name, 80) as string } : {}),
      ...(str(r.detail, 300) ? { detail: str(r.detail, 300) as string } : {}),
      ...(str(r.of, 300) ? { of: str(r.of, 300) as string } : {}),
      ...(r.empty === true ? { empty: true as const } : {}),
      ...(r.box === true && (value === "true" || value === "false") ? { box: true as const } : {}),
      ...(whenOf(r.when) ? { when: whenOf(r.when) as { day: string; start?: string } } : {}),
      ...(isObj(r.asks)
        ? {
            asks: {
              name: str(r.asks.name, 120) ?? "",
              counts: askedCounts(r.asks.counts),
              rows: strs(r.asks.rows),
            },
          }
        : {}),
      ...columnsOf(r.columns),
      ...cardWord(r.word),
    });
  }
  return { tool, title, rows };
}

/** A new collection's columns, all of them or none: a card never shows only some of what it asks. */
const columnsOf = (v: unknown): Pick<ConfirmRow, "columns"> => {
  if (!Array.isArray(v) || !v.length) return {};
  const columns = v.flatMap((x) => {
    const name = isObj(x) ? str(x.name, 80) : null;
    const type = isObj(x) ? str(x.type, 20) : null;
    if (!isObj(x) || !name || !type) return [];
    if (!Array.isArray(x.options)) return [{ name, type }];
    const options = x.options.filter((o): o is string => typeof o === "string");
    return options.length === x.options.length ? [{ name, type, options }] : [];
  });
  return columns.length === v.length ? { columns } : {};
};
/** A proposal's word, only one this app knows. */
const cardWord = (v: unknown): Pick<ConfirmRow, "word"> => {
  const word = oneOf(CARD_STATES, v);
  return word ? { word } : {};
};
/** A proposal's day (YYYY-MM-DD) and time (HH:MM), only in that shape. */
const whenOf = (v: unknown): { day: string; start?: string } | null => {
  if (!isObj(v) || typeof v.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)) return null;
  const start =
    typeof v.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.start) ? v.start : null;
  return { day: v.day, ...(start ? { start } : {}) };
};

const COMPONENTS: ReadonlySet<string> = new Set([...REPLY_COMPONENTS, ...CODE_COMPONENTS]);

/** In place of which model another answered, and why (task 133); undefined when it does not say both. */
function parseInstead(v: unknown): { of: string; why: string } | undefined {
  const of = isObj(v) ? str(v.of, 80) : null;
  const why = isObj(v) ? str(v.why, 30) : null;
  return of && why ? { of, why } : undefined;
}

export function parseTurn(v: unknown): TurnResult {
  if (!isObj(v)) throw new ApiError(0, "bad-answer", "bad-answer");
  const replies: Reply[] = [];
  for (const r of Array.isArray(v.replies) ? v.replies.slice(0, 20) : []) {
    if (!isObj(r) || !COMPONENTS.has(r.component as string) || !isObj(r.data)) continue;
    const data: Record<string, Painted> = {};
    for (const [k, d] of Object.entries(r.data)) {
      const p = parsePainted(d);
      if (p) data[k] = p;
    }
    const rows = rowsOfReply(r.rows);
    replies.push({ component: r.component as Reply["component"], data, ...(rows ? { rows } : {}) });
  }
  let pending: Pending | null = null;
  const p = v.pending;
  if (isObj(p) && typeof p.id === "string") {
    if (p.kind === "confirm") {
      const view = parseConfirmView(p.view);
      if (view) pending = { kind: "confirm", id: p.id, view };
    } else pending = parseAsk(p);
  }
  const status = v.status === "done" || v.status === "waiting" ? v.status : "stopped";
  const others = (Array.isArray(v.instead) ? v.instead : []).flatMap((x) => {
    const model = isObj(x) ? str(x.model, 80) : null;
    const instead = isObj(x) ? parseInstead(x) : undefined;
    return model && instead ? [{ model, ...instead }] : [];
  });
  const touched = (Array.isArray(v.touched) ? v.touched : []).flatMap((x) => str(x) ?? []);
  return {
    run: str(v.run, 80) ?? "",
    status,
    replies,
    pending: status === "waiting" ? pending : null,
    proposals: strs(v.proposals),
    notices: (Array.isArray(v.notices) ? v.notices : []).filter(isObj).map((n) => ({
      code: str(n.code, 40) ?? "",
      ...(typeof n.rule === "string" ? { rule: n.rule.slice(0, 10) } : {}),
      ...(typeof n.n === "number" ? { n: n.n } : {}),
      ...(Array.isArray(n.in) ? { in: strs(n.in) } : {}),
    })),
    ...(others.length ? { instead: others } : {}),
    error: typeof v.error === "string" ? v.error.slice(0, 80) : null,
    ...(typeof v.changed === "boolean" ? { changed: v.changed } : {}),
    ...(v.several === true ? { several: true as const } : {}),
    ...(touched.length ? { touched: touched.slice(-20) } : {}),
    ...(str(v.corrects, 80) ? { corrects: v.corrects as string } : {}),
    ...(strs(v.asksAgain).length ? { asksAgain: strs(v.asksAgain) } : {}),
  };
}

function parseConversation(v: unknown): ConversationSummary | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 80);
  if (!id) return null;
  return {
    id,
    title: typeof v.title === "string" ? v.title.slice(0, 200) : "",
    model: typeof v.model === "string" ? v.model.slice(0, 200) : "",
    last: typeof v.last === "number" ? v.last : 0,
    pinned: v.pinned === true,
    flow: typeof v.flow === "string" ? v.flow.slice(0, 80) : "",
  };
}
/** A view he built, as the server keeps it (docs/vistas.md); `spec` null: a newer Boni's, that this one cannot draw. */
export interface OwnView {
  id: string;
  name: string;
  spec: OwnViewSpec | null;
  version: number;
  /** In how many places it draws the rows; none, when the answer does not say. */
  uses?: number;
}
/** The collection a view is drawn over, and the column of each slot there. */
export interface OwnPlace {
  type: string;
  slots: Record<string, string>;
}
/** A place that draws its rows with a view: a tab of the collection `type`, or a table of a page over it. */
export interface OwnViewUse {
  type: string;
  slots: Record<string, string>;
  tab?: { id: string; name: string };
  page?: { id: string; title: string; block: string };
}
/** One of his views for «Tus vistas»: its places and the drawings it had, the one of now first. */
export interface OwnViewDetail {
  view: OwnView;
  /** The collection it was made for. */
  madeFor: string | null;
  /** The package it came in, by its name, while it is installed. */
  from: string | null;
  uses: OwnViewUse[];
  versions: { seq: number; at: number; name: string; spec: OwnViewSpec | null }[];
  /** How many versions there are before those. */
  older: number;
}
function parseOwnDetail(b: unknown): OwnViewDetail | null {
  const view = isObj(b) ? parseOwnView(b.view) : null;
  if (!isObj(b) || !view) return null;
  const all = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
  return {
    view,
    madeFor: str(b.madeFor, 80) ?? null,
    from: str(b.from, 80) ?? null,
    uses: all(b.uses).flatMap((u): OwnViewUse[] => {
      const type = str(u.type, 80);
      const slots = Object.fromEntries(
        Object.entries(isObj(u.slots) ? u.slots : {}).filter(
          (e): e is [string, string] => typeof e[1] === "string",
        ),
      );
      if (!type) return [];
      if (isObj(u.tab))
        return [
          { type, slots, tab: { id: str(u.tab.id, 80) ?? "", name: str(u.tab.name, 80) ?? "" } },
        ];
      if (!isObj(u.page)) return [];
      const { id, title, block } = u.page;
      return [
        {
          type,
          slots,
          page: {
            id: str(id, 80) ?? "",
            title: str(title, 200) ?? "",
            block: str(block, 80) ?? "",
          },
        },
      ];
    }),
    versions: all(b.versions).flatMap((v) =>
      typeof v.seq === "number" && typeof v.at === "number"
        ? [
            {
              seq: v.seq,
              at: v.at,
              name: str(v.name, OWN_LIMITS.name) ?? "",
              spec: ownViewErrors(v.spec).length ? null : (v.spec as OwnViewSpec),
            },
          ]
        : [],
    ),
    older: typeof b.older === "number" ? b.older : 0,
  };
}
function parseOwnView(v: unknown): OwnView | null {
  if (!isObj(v) || typeof v.version !== "number") return null;
  const id = str(v.id, 80);
  const name = str(v.name, OWN_LIMITS.name);
  if (!id || !name) return null;
  const spec = ownViewErrors(v.spec).length ? null : (v.spec as OwnViewSpec);
  const uses = typeof v.uses === "number" ? { uses: v.uses } : {};
  return { id, name, spec, version: v.version, ...uses };
}

/** A page's chat as the server sends it, or null. */
function parsePageChat(v: unknown): PageChat | null {
  if (!isObj(v)) return null;
  const flow = str(v.flow, 80);
  const page = str(v.page, 80);
  if (!flow || !page || typeof v.version !== "number") return null;
  return {
    flow,
    version: v.version,
    name: typeof v.name === "string" ? v.name.slice(0, 80) : "",
    page,
    welcome: typeof v.welcome === "string" ? v.welcome.slice(0, 400) : "",
    buttons: (Array.isArray(v.buttons) ? v.buttons : [])
      .slice(0, 6)
      .flatMap((b) =>
        isObj(b) && typeof b.label === "string" && typeof b.text === "string"
          ? [{ label: b.label.slice(0, 40), text: b.text.slice(0, 300) }]
          : [],
      ),
    enabled: v.enabled !== false,
    instructions: typeof v.instructions === "string" ? v.instructions : "",
    fixed: v.fixed === true,
    sees: Array.isArray(v.sees)
      ? v.sees.flatMap((x) =>
          isObj(x) && typeof x.collection === "string"
            ? [
                {
                  collection: x.collection,
                  name: typeof x.name === "string" ? x.name : x.collection,
                  level:
                    x.level === "no" ||
                    x.level === "read" ||
                    x.level === "ask" ||
                    x.level === "closed"
                      ? x.level
                      : "own",
                  shown: x.shown === true,
                },
              ]
            : [],
        )
      : null,
    does: CHAT_ABILITIES.filter((x) => Array.isArray(v.does) && v.does.includes(x)),
  };
}

/** Something of today in the owner's calendars (Inicio's «Hoy» on the phone). */
/** How a done one looks when it is not struck through (D-173): faded alone, or as any other, with only its box. */
export type DoneLook = "dim" | "plain";
/** The class of a line, said whole (« done look-dim»), when it is done. */
export const doneClass = (done: boolean, look?: DoneLook) =>
  done ? (look ? ` done look-${look}` : " done") : "";

export interface TodayItem {
  id: string;
  type: string;
  collection: string;
  title: string;
  /** "HH:MM" when it starts today at a time; null for all day. */
  start: string | null;
  task: boolean;
  done: boolean;
  doneField: string | null;
  /** Of a series kept in one record, which of its times and that time's day (task 325): it is ticked alone. */
  time: string | null;
  day: string | null;
  /**
   * An event of an external calendar (task 386): `id` is its own in Boni Calendar, `collection` its calendar's name and
   * `type` empty. It has no box and opens there.
   */
  external?: true;
  /** How it looks once done (D-173); none, struck through. */
  look?: DoneLook;
}
/** An event's id in Boni Calendar may carry the whole of what its calendar calls it. */
const MAX_EVENT_ID = 1000;

/** A task whose day passed with its box unticked, under «Hoy» (task 323). */
export interface LeftTask {
  id: string;
  type: string;
  collection: string;
  title: string;
  /** Its day on this device's clock, the last one if it had several. */
  day: string;
  start: string | null;
  /** Of a series kept in one record, which of its times. */
  time: string | null;
  /** Whether it can be put on today: one at the time of an outside event cannot. */
  moves: boolean;
  /** The checkbox a tick writes, to be made with no connection (task 325); null from a server before it. */
  doneField: string | null;
  /** How it looks as it is ticked (D-173); none, struck through. */
  look?: DoneLook;
}
/** «Salir a internet desde el chat» (D-121, D-154): the switch, whether there is a key to search with, and today's. */
export interface SearchState {
  on: boolean;
  key: boolean;
  today: number;
  max: number;
  eur: number;
  /** Web pages read today; a server before D-154 says none. */
  pages?: { today: number; max: number };
}
/** «Las automatizaciones pueden consultar webs» (IN-13): the switch, and the sites each automation may ask. */
export interface WebsState {
  on: boolean;
  askers: { id: string; name: string; hosts: string[] }[];
  /** «Ajustes → Conexiones» (D-183); none from a server of before, or on a device that is not his own. */
  kept: { connections: ConnectionView[]; keys: WebKeyInfo[] } | null;
}
/** What «Cuándo estás libre» goes by, kept in the account: hours of the day, days of the week (Sunday 0), minutes. */
export interface FreePrefs {
  start: string;
  end: string;
  days: number[];
  min: number;
  /** The calendars that say nothing of his time, by their id. */
  without: string[];
}
export interface FreeTimeView {
  /** What he sends, and what only he is told. */
  text: string;
  aside: string[];
  prefs: FreePrefs;
  calendars: { id: string; name: string }[];
}
/** «Avisarme de lo que quedó sin hacer»: its switch, its hour ("HH:MM", in `zone`) and when the next one is. */
export interface LeftNotice {
  on: boolean;
  at: string;
  next: number;
  zone: string;
}
export type LeftNoticeChange = { on: boolean } | { at: string };
/** «Llamadas» (D-127): whether Boni rings a phone to ask, between which hours ("HH:MM", in `zone`), how many times a day at most and the minutes between two. */
export interface CallSettings {
  on: boolean;
  from: string;
  to: string;
  perDay: number;
  gapMin: number;
  zone: string;
  /** The phone that rings; whether it is this one, and whether it still can be told to. */
  device: string | null;
  here: boolean;
  reached: boolean;
  /** This device takes the notices that a call needs. */
  could: boolean;
}
export type CallsChange = Partial<Pick<CallSettings, "on" | "from" | "to" | "perDay" | "gapMin">>;
/** What a situation lets sound while it lasts (docs/situaciones.md §5, D-171); none, as always. */
export const WHILE_CALLS = ["later", "notice", "no"] as const;
export const WHILE_NOTICES = ["silent", "later", "no"] as const;
export interface WhileRule {
  calls?: (typeof WHILE_CALLS)[number];
  notices?: (typeof WHILE_NOTICES)[number];
}
/** A call or a notice that did not sound: why, by its code, and how it was left. */
export interface MissedNotice {
  id: string;
  at: number;
  what: "call" | "notice";
  /** A notice's text, painted as plain text; of a call, the name he gave it, or nothing. */
  text: string;
  how: string;
  why: { by: string; name: string } | null;
  about: { automation: string; run: string } | null;
  /** It still waits, until then at most. */
  until: number | null;
}
/** Whether Boni may interrupt him: his word for now, what each situation says, by its id, and what did not sound. */
export interface Intention {
  now: { mode: "quiet" | "open"; until: number } | null;
  rules: Record<string, WhileRule>;
  missed: MissedNotice[];
  /** The model of the chat is told what he is doing (D-180): his to open, in Ajustes › Privacidad. */
  chat: boolean;
}
export type IntentionChange =
  | { chat: boolean }
  | { now: Intention["now"] }
  | {
      situation: string;
      rule: { calls: WhileRule["calls"] | null } | { notices: WhileRule["notices"] | null };
    };
function parseIntention(b: unknown): Intention {
  if (!isObj(b) || !isObj(b.rules) || !Array.isArray(b.missed))
    throw new ApiError(502, "bad-answer", "bad-answer");
  const n = isObj(b.now) ? b.now : null;
  const mode = (["quiet", "open"] as const).find((m) => m === n?.mode);
  return {
    chat: b.chat === true,
    now: mode && typeof n?.until === "number" ? { mode, until: n.until } : null,
    rules: Object.fromEntries(
      Object.entries(b.rules).map(([id, r]) => {
        const calls = isObj(r) && WHILE_CALLS.find((x) => x === r.calls);
        const notices = isObj(r) && WHILE_NOTICES.find((x) => x === r.notices);
        return [id, { ...(calls ? { calls } : {}), ...(notices ? { notices } : {}) }];
      }),
    ),
    missed: b.missed.filter(isObj).flatMap((m): MissedNotice[] => {
      const id = str(m.id, 200);
      if (!id || typeof m.at !== "number") return [];
      const { why, about } = m;
      const by = isObj(why) && str(why.by, 40);
      const [automation, run] = isObj(about) ? [str(about.automation, 80), str(about.run, 80)] : [];
      return [
        {
          id,
          at: m.at,
          what: m.what === "call" ? "call" : "notice",
          text: cut(m.text, 500),
          how: str(m.how, 20) ?? "",
          why: by ? { by, name: (isObj(why) && str(why.name, 80)) || "" } : null,
          about: automation && run ? { automation, run } : null,
          until: typeof m.until === "number" ? m.until : null,
        },
      ];
    }),
  };
}
const calendarsOf = (b: unknown): { id: string; name: string }[] =>
  (isObj(b) && Array.isArray(b.calendars) ? b.calendars : []).flatMap((c) =>
    isObj(c) && typeof c.id === "string" ? [{ id: c.id, name: str(c.name, 200) ?? "" }] : [],
  );
/** A device with a session on the account (D-137): `here`, this very session; `assistant`, an assistant's key. */
export interface SignedInDevice {
  id: string;
  name: string;
  lastSeen: number;
  sessions: number;
  here: boolean;
  assistant: boolean;
  /** The apps that signed in there; none from a server of before, or while it does not know (task 395). */
  apps: ("boni" | "calendar")[];
}
function parseDevices(b: unknown): SignedInDevice[] {
  if (!isObj(b) || !Array.isArray(b.devices)) throw new ApiError(502, "bad-answer", "bad-answer");
  return b.devices.flatMap((d) => {
    const id = isObj(d) ? str(d.id, 80) : null;
    if (!isObj(d) || !id) return [];
    return {
      id,
      name: str(d.name, 80) ?? "",
      lastSeen: typeof d.lastSeen === "number" ? d.lastSeen : 0,
      sessions: typeof d.sessions === "number" ? d.sessions : 1,
      here: d.here === true,
      assistant: d.assistant === true,
      apps: (["boni", "calendar"] as const).filter(
        (a) => Array.isArray(d.apps) && d.apps.includes(a),
      ),
    };
  });
}
/** What the calendars hold today, and what was left undone before it. */
export interface Today {
  items: TodayItem[];
  total: number;
  left: LeftTask[];
  leftTotal: number;
  /** The external calendars whose events are not there yet, by name; null when he has none, or the server says nothing. */
  missing: string[] | null;
}
const DAY = /^\d{4}-\d\d-\d\d$/;
const hourIn = (v: unknown): string | null =>
  typeof v === "string" && /^\d\d:\d\d$/.test(v) ? v : null;
const dayIn = (v: unknown): string | null => (typeof v === "string" && DAY.test(v) ? v : null);
/** What was left undone, as «Hoy»'s answer says it; a server from before task 323 says none. */
function parseLeft(v: unknown): Pick<Today, "left" | "leftTotal"> {
  if (!isObj(v) || !Array.isArray(v.items)) return { left: [], leftTotal: 0 };
  const left = v.items.slice(0, 50).flatMap((x): LeftTask[] => {
    if (!isObj(x)) return [];
    const [id, type, day] = [str(x.id, 80), str(x.type, 80), dayIn(x.day)];
    if (!id || !type || !day) return [];
    return [
      {
        ...{ id, type, day },
        collection: str(x.collection, 80) ?? "",
        title: cut(x.title, 300),
        start: hourIn(x.start),
        time: dayIn(x.time),
        moves: x.moves === true,
        doneField: str(x.doneField, 80),
        ...lookIn("look", x.look),
      },
    ];
  });
  return { left, leftTotal: typeof v.total === "number" ? v.total : left.length };
}
/** «Hoy»'s answer, from the server or as a widget kept it: checked, and with nothing in it what it does not say. */
export function parseToday(b: unknown): Today {
  if (!isObj(b) || !Array.isArray(b.items))
    return { items: [], total: 0, left: [], leftTotal: 0, missing: null };
  const items = b.items.slice(0, 50).flatMap((x): TodayItem[] => {
    if (!isObj(x)) return [];
    const external = x.external === true;
    const id = str(x.id, external ? MAX_EVENT_ID : 80);
    const type = external ? "" : str(x.type, 80);
    if (!id || (!type && !external)) return [];
    const said = { title: cut(x.title, 300), start: hourIn(x.start) };
    if (external) {
      const none = { task: false, done: false, doneField: null, time: null, day: null };
      return [{ id, type: "", collection: cut(x.collection, 200), ...said, ...none, external }];
    }
    const time = dayIn(x.time);
    const day = dayIn(x.day);
    return [
      {
        id,
        type: type ?? "",
        collection: str(x.collection, 80) ?? "",
        ...said,
        task: x.task === true,
        done: x.done === true,
        doneField: str(x.doneField, 80),
        time: day && time,
        day: time && day,
        ...lookIn("look", x.look),
      },
    ];
  });
  const total = typeof b.total === "number" ? b.total : items.length;
  const missing = Array.isArray(b.missing) ? strs(b.missing) : null;
  return { items, total, ...parseLeft(b.left), missing };
}
/** The same, as `parseToday` reads it: what a widget keeps on the device. */
export const saidToday = (x: Today) => ({
  items: x.items,
  total: x.total,
  left: { items: x.left, total: x.leftTotal },
  ...(x.missing ? { missing: x.missing } : {}),
});

/** A line of a widget with a view he saved (task 336): a row's name and what tells it from another. */
export interface ViewLine {
  id: string;
  title: string;
  says?: RecordSays;
  done: boolean;
  /** The group it is in, by its key and, of an option or a record, its name. */
  group?: { key: string; name?: string };
  /** In a view of his own, what its drawing shows of the row, by column. */
  values?: DataRow["values"];
}
/** What draws the rows of one of his own (docs/vistas.md §6): the drawing, and the collection as far as it shows it. */
export interface ViewDrawn {
  spec: OwnViewSpec;
  slots: Record<string, string>;
  type: DataType;
  titles: Record<string, string>;
}
const textsOf = (v: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(isObj(v) ? v : {}).filter(
      (e): e is [string, string] => typeof e[1] === "string",
    ),
  );
/** Null when there is none, or it is one that this app does not know how to read: its lines are shown then. */
function parseDrawn(v: unknown): ViewDrawn | null {
  if (!isObj(v)) return null;
  const spec = ownViewErrors(v.spec).length ? null : (v.spec as OwnViewSpec);
  const type = parseDataType(v.type);
  return spec && type ? { spec, type, slots: textsOf(v.slots), titles: textsOf(v.titles) } : null;
}
/** The first rows of a view, as the server's viewFirst.ts says them. */
export interface ViewFirst {
  /** Sent back with the next question: the server then says when nothing of it changed. */
  mark: string;
  name: string;
  collection: string;
  /** Its titles are names of files. */
  files: boolean;
  /** How a done one looks (D-173); none, struck through. */
  look?: DoneLook;
  by?: { name: string; type: string };
  own?: ViewDrawn;
  rows: ViewLine[];
  total: number;
}
export function parseViewFirst(b: unknown): ViewFirst | null {
  if (!isObj(b) || !Array.isArray(b.rows) || typeof b.mark !== "string") return null;
  const rows = b.rows.slice(0, 50).flatMap((x): ViewLine[] => {
    const id = isObj(x) && str(x.id, 80);
    if (!isObj(x) || !id) return [];
    const says = parseSays(x.says);
    const g = isObj(x.group) && typeof x.group.key === "string" ? x.group : null;
    return [
      {
        id,
        title: cut(x.title, 300),
        ...(says ? { says } : {}),
        done: x.done === true,
        ...(isObj(x.values) ? { values: x.values as DataRow["values"] } : {}),
        ...(g
          ? {
              group: {
                key: (g.key as string).slice(0, 300),
                // A record's name may be empty, which is not the same as not knowing it.
                ...(typeof g.name === "string" ? { name: g.name.slice(0, 200) } : {}),
              },
            }
          : {}),
      },
    ];
  });
  const own = parseDrawn(b.own);
  const by = isObj(b.by) ? { name: str(b.by.name, 200), type: str(b.by.type, 40) } : null;
  return {
    mark: b.mark.slice(0, 80),
    name: cut(b.name, 60),
    collection: cut(b.collection, 80),
    files: b.files === true,
    ...lookIn("look", b.look),
    ...(by?.name && by.type ? { by: { name: by.name, type: by.type } } : {}),
    ...(own ? { own } : {}),
    rows,
    total: typeof b.total === "number" ? b.total : rows.length,
  };
}

/** A step's words: the tool's name and up to 8 arguments, each a short text; its action's icon. */
export interface StepWords {
  tool: string;
  args: Record<string, string>;
  icon?: string;
}
/** An action's icon as the server names it (a lucide-react icon's name, «FilePlus»): only such a name, never markup. */
export const iconOf = (v: unknown): string | null =>
  typeof v === "string" && /^[A-Z][A-Za-z0-9]{0,39}$/.test(v) ? v : null;
function parseWords(v: Record<string, unknown>): StepWords | null {
  const tool = str(v.tool, 80);
  if (!tool || !isObj(v.args)) return null;
  const args: Record<string, string> = {};
  for (const [k, x] of Object.entries(v.args).slice(0, 8)) {
    const s = str(x, 80);
    if (s && /^[a-z_]{1,20}$/.test(k)) args[k] = s;
  }
  const icon = iconOf(v.icon);
  return { tool, args, ...(icon ? { icon } : {}) };
}

/** A live event as the server sends it: fixed codes and the code's words; a reply parsed as any reply. */
function parseLive(v: unknown): LiveEvent | null {
  if (!isObj(v)) return null;
  switch (v.type) {
    case "start":
      return str(v.run, 80) ? { type: "start", run: v.run as string } : null;
    case "planning":
      return { type: "planning" };
    case "planned":
      return { type: "planned", steps: typeof v.steps === "number" ? v.steps : 0 };
    case "step": {
      const id = str(v.id, 80);
      if (!id || (v.state !== "start" && v.state !== "done")) return null;
      const words = isObj(v.words) ? parseWords(v.words) : null;
      return {
        type: "step",
        id,
        op: str(v.op, 20) ?? "",
        what: str(v.what, 120) ?? "",
        state: v.state,
        ...(words ? { words } : {}),
        ...(Number.isInteger(v.n) && (v.n as number) >= 0 ? { n: v.n as number } : {}),
        ...(typeof v.value === "number" && Number.isFinite(v.value) ? { value: v.value } : {}),
      };
    }
    case "reply": {
      const r = parseTurn({ replies: [v.reply], status: "done" }).replies[0];
      return r ? { type: "reply", reply: r } : null;
    }
    case "waiting":
      return { type: "waiting" };
    case "end":
      return {
        type: "end",
        status: v.status === "done" || v.status === "waiting" ? v.status : "stopped",
        error: typeof v.error === "string" ? v.error.slice(0, 80) : null,
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------- painting as text

const asKept = (x: unknown): string =>
  typeof x === "string"
    ? x
    : typeof x === "number" || typeof x === "boolean"
      ? String(x)
      : JSON.stringify(x);
/** The plain text of a value, always as text; `say`: how each part of it is written (`valueText`, where a person reads it). */
export function textOf(p: Painted, say = asKept): string {
  if (p.t === "list") return p.items.map((x) => textOf(x, say)).join(", ");
  if (p.t === "rec") {
    const f = p.fields;
    const main = f.titulo ?? f.title ?? f.nombre ?? f.name ?? f.text ?? f.asunto;
    const parts = main ? [main] : Object.values(f);
    return parts.map((x) => textOf(x, say)).join(" · ");
  }
  const x = p.value;
  if (x === null || x === undefined || (isObj(x) && typeof x.proposal === "string")) return "";
  return say(x);
}

/** Whether a value is the marker the server leaves for a step that went to the inbox. */
export const isProposal = (p: Painted): boolean =>
  p.t === "v" && isObj(p.value) && typeof (p.value as { proposal?: unknown }).proposal === "string";

/** The deepest-trusted label first: what a value made of several is worth. */
const ORDER = ["external", "model", "ambient", "imported", "own", "user"];
export function lowest(p: Painted): string {
  const all: string[] = [];
  const walk = (x: Painted) => {
    all.push(x.integrity);
    if (x.t === "list") x.items.forEach(walk);
    if (x.t === "rec") Object.values(x.fields).forEach(walk);
  };
  walk(p);
  return all.reduce((a, b) => (ORDER.indexOf(b) < ORDER.indexOf(a) ? b : a), "user");
}

/** A template's pieces: literal text and the slots {a}..{d} filled with their values. */
export function fillTemplate(
  template: string,
  slots: Record<string, Painted | undefined>,
): ({ text: string } | { slot: Painted })[] {
  const out: ({ text: string } | { slot: Painted })[] = [];
  let last = 0;
  for (const m of template.matchAll(/\{([abcd])\}/g)) {
    const slot = slots[m[1] as string];
    if (!slot) continue;
    if (m.index > last) out.push({ text: template.slice(last, m.index) });
    out.push({ slot });
    last = m.index + m[0].length;
  }
  if (last < template.length) out.push({ text: template.slice(last) });
  return out;
}

/** Code points that do not show or turn text around, made visible: "‮" -> "⟦U+202E⟧". */
export function reveal(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    const hidden =
      c === 0xad ||
      c === 0x34f ||
      c === 0x61c ||
      (c >= 0x115f && c <= 0x1160) ||
      (c >= 0x17b4 && c <= 0x17b5) ||
      (c >= 0x180b && c <= 0x180e) ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2060 && c <= 0x206f) ||
      c === 0x3164 ||
      (c >= 0xfe00 && c <= 0xfe0f) ||
      c === 0xfeff ||
      (c >= 0xe0000 && c <= 0xe0fff);
    out += hidden ? `⟦U+${c.toString(16).toUpperCase().padStart(4, "0")}⟧` : ch;
  }
  return out;
}

// ---------------------------------------------------------------- the API

/** The account's mailbox as the server shows it (never its password). */
/**
 * «Autenticación» in Ajustes › Correo (AU-250): the servers seen in the topmost Authentication-Results of his last
 * mails, each with how many it checked, and the one he trusts. Its ids come from his mail: painted as plain text.
 */
export interface MailAuthserv {
  servers: { id: string; count: number }[];
  trusted: string | null;
  /** Whether the trusted server is among those seen; when not, «Solo conocidos» asks as it did before. */
  seen: boolean;
}

const AUTHSERV_ID = /^[a-z0-9._-]{1,253}$/;

function parseAuthserv(b: unknown): MailAuthserv | null {
  if (!isObj(b) || !Array.isArray(b.servers)) return null;
  const servers = b.servers
    .filter(
      (x): x is { id: string; count: number } =>
        isObj(x) &&
        typeof x.id === "string" &&
        AUTHSERV_ID.test(x.id) &&
        typeof x.count === "number",
    )
    .slice(0, 10)
    .map((x) => ({ id: x.id, count: x.count }));
  const trusted = typeof b.trusted === "string" && AUTHSERV_ID.test(b.trusted) ? b.trusted : null;
  return { servers, trusted, seen: !!trusted && b.seen === true };
}

/** The server's version and its update, as `GET /api/data/server` says it (apps/server/src/update.ts). */
export interface ServerUpdateView {
  on: boolean;
  current: string | null;
  release: {
    version: string;
    commit: string;
    date: string;
    needs: string;
    ci: "green" | "red" | "running";
  } | null;
  lookedAt: number | null;
  lookError: string | null;
  run: {
    id: string | null;
    version: string;
    previous: string;
    phase: string;
    outcome: string | null;
    reason: string | null;
    startedAt: number;
    endedAt: number | null;
  } | null;
  /** The desktop apps' versions that go with this server (A-52); null from an older one. */
  desktop: AppVersions | null;
  /** Whether it can say its own measures (A-56): not one from before 2026-12-24. */
  measures: boolean;
}

/** How often something of the server's went over its time, the worst in ms and the last instant. */
export interface SlowLine {
  name: string;
  count: number;
  max: number;
  last: number;
}
/** The server's own measures, as `GET /api/data/server/measures` says them (apps/server/src/measures.ts). */
export interface ServerMeasuresView {
  size: {
    total: number;
    collections: { name: string; bytes: number; history: number }[];
    files: { bytes: number };
    calls: { bytes: number };
    audit: { bytes: number };
    runs: { bytes: number };
    rest: number;
  };
  turns: {
    days: number;
    turns: number;
    onNew: number;
    before: Record<string, number>;
    buttons: number;
  };
  /** Null where the server does not keep what was slow. */
  slow: { since: number; days: { day: string; work: SlowLine[]; held: SlowLine[] }[] } | null;
  /**
   * The copies the server keeps and how each came out when it was opened as a recovery would (A-58), the newest first;
   * `state` null: not opened yet. Null where it makes none; not there on a server from before.
   */
  copies?:
    | {
        day: string;
        before: boolean;
        state: "whole" | "incomplete" | "damaged" | null;
        lost: number;
      }[]
    | null;
  /** What failed of what Boni does alone (A-53), the newest first; not there on a server from before. */
  failures?: { since: number; list: FailureLine[] };
}
export interface FailureLine {
  /** What and why, in the server's words, which are Boni's own (as a notice's). */
  what: string;
  why: string;
  since: number;
  until: number | null;
  /** `unknown`: nobody knows when it ended. */
  state: "failing" | "works" | "unknown";
  told: boolean;
}
export interface AppVersions {
  boni: string;
  calendar: string;
}

/** The apps installed on a computer that are older than the versions their server goes with, by the newer one. */
export function newerApps(
  here: { boni: string | null; calendar: string | null },
  wanted: AppVersions | null,
): Partial<AppVersions> {
  const out: Partial<AppVersions> = {};
  for (const app of ["boni", "calendar"] as const) {
    const [a, b] = [wanted?.[app] ?? "", here[app] ?? ""].map((v) => v.split(".").map(Number));
    const i = a?.findIndex((n, at) => n !== b?.[at]) ?? -1;
    if (wanted && here[app] && i >= 0 && (a?.[i] ?? 0) > (b?.[i] ?? 0)) out[app] = wanted[app];
  }
  return out;
}

function parseServerUpdate(b: unknown): ServerUpdateView {
  const d = isObj(b) && isObj(b.desktop) ? b.desktop : null;
  const v = isObj(b) && b.on === true ? (b as unknown as ServerUpdateView) : null;
  return {
    on: v !== null,
    current: v?.current ?? null,
    release: v?.release ?? null,
    lookedAt: v?.lookedAt ?? null,
    lookError: v?.lookError ?? null,
    run: v?.run ?? null,
    desktop:
      typeof d?.boni === "string" && typeof d.calendar === "string"
        ? { boni: d.boni, calendar: d.calendar }
        : null,
    measures: isObj(b) && b.measures === true,
  };
}

export interface MailView {
  host: string;
  port: number;
  user: string;
  folder: string;
  collections: string[];
  on: boolean;
  /**
   * «Leer correo» as an automation (AU-249): its id, and then what it reads, where it creates and its guide are
   * changed in its steps, not here. Null (or absent, from an older server) while there is none yet.
   */
  automation?: string | null;
  /** `type`: the "Correos" collection's id (null before the first check). */
  state: {
    lastCheck: number;
    lastError: string | null;
    count: number;
    type: string | null;
    /** The reviewer's suggestion for the reading guide, waiting for the owner. */
    suggestion: MailSuggestion | null;
  };
}
export interface MailSuggestion {
  id: string;
  rules: MailRule[];
  examples: { id: string; subject: string; want: { title: string }[] }[];
  before: number;
  after: number;
  total: number;
}

function parseSuggestion(v: unknown): MailSuggestion | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 80);
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  const g = parseGuide({ rules: v.rules, examples: v.examples, instructions: "" });
  if (!id || !g) return null;
  return {
    id,
    rules: g.rules,
    examples: g.examples,
    before: n(v.before),
    after: n(v.after),
    total: n(v.total),
  };
}

export function parseMail(v: unknown): MailView | null {
  if (!isObj(v) || !isObj(v.state)) return null;
  const host = str(v.host, 253);
  const user = str(v.user, 320);
  if (!host || !user) return null;
  return {
    host,
    port: typeof v.port === "number" ? v.port : 993,
    user,
    folder: str(v.folder, 200) ?? "INBOX",
    collections: strs(v.collections),
    on: v.on !== false,
    state: {
      lastCheck: typeof v.state.lastCheck === "number" ? v.state.lastCheck : 0,
      lastError: str(v.state.lastError, 40),
      count: typeof v.state.count === "number" ? v.state.count : 0,
      type: str(v.state.type, 80),
      suggestion: parseSuggestion(v.state.suggestion),
    },
    automation: str(v.automation, 80),
  };
}
/** A page of the user's (docs/extensiones.md 6): its place in the tree, and its blocks when opened. */
export interface PageInfo {
  id: string;
  title: string;
  icon: string;
  parent: string | null;
  position: number;
  template?: PageTemplate;
}
export interface Page extends PageInfo {
  spec: PageSpec;
  /**
   * Its version on the server: what a save names as its base. None from a server before task 209, and for a page this
   * version of the app cannot read, shown empty: nothing is saved over what it holds.
   */
  version?: number;
  /** This version of the app, or the server's, cannot read what it holds: it is said, and nothing is written in it. */
  unreadable?: true;
}

function parsePageInfo(v: unknown): PageInfo | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 80);
  if (!id) return null;
  return {
    id,
    title: str(v.title, 200) ?? "",
    icon: str(v.icon, 16) ?? "",
    parent: str(v.parent, 80),
    position: typeof v.position === "number" ? v.position : 0,
    ...(isPageTemplate(v.template) ? { template: v.template } : {}),
  };
}

/** What «Papelera» lists: a row of a collection (a note, a file), a page, a conversation, an automation, a collection. */
export interface TrashItem {
  kind: TrashKind;
  id: string;
  title: string;
  icon: string;
  /** A row's collection: its id and its name. */
  type: string;
  collection: string;
  /** When it was deleted (epoch ms); 0 when that is not known. */
  deleted: number;
  /** A file whose contents are no longer kept. */
  lost: boolean;
}
function parseTrashItem(v: unknown): TrashItem | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 80);
  const kind = oneOf(TRASH_KINDS, v.kind);
  if (!id || !kind) return null;
  return {
    kind,
    id,
    title: typeof v.title === "string" ? v.title.slice(0, 300) : "",
    icon: str(v.icon, 16) ?? "",
    type: str(v.type, 80) ?? "",
    collection: str(v.collection, 200) ?? "",
    deleted: typeof v.deleted === "number" ? v.deleted : 0,
    lost: v.lost === true,
  };
}

/** A page with its blocks, checked again here: a block off the catalogue is never painted. */
function parsePage(b: unknown): Page | null {
  const v = isObj(b) ? b.page : null;
  const i = parsePageInfo(v);
  if (!i || !isObj(v)) return null;
  // Blocks of a kind that is no more are left out (packages/views `withoutRetired`), never the whole page.
  const raw = withoutRetired(v.spec);
  if (v.unreadable === true || pageErrors(raw).length)
    return { ...i, spec: emptyPage(), unreadable: true };
  return {
    ...i,
    spec: raw as PageSpec,
    ...(typeof v.version === "number" && Number.isInteger(v.version) ? { version: v.version } : {}),
  };
}

/**
 * The page as it is now, when a save was refused for being made on an older version («stale», task 209). Null when it
 * holds what this version of the app cannot read: the save is held, as any refused, never merged with an empty page.
 */
export function stalePage(e: unknown): Page | null {
  if (!(e instanceof ApiError) || e.status !== 409 || e.code !== "stale") return null;
  const page = parsePage(e.body);
  return page?.version === undefined ? null : page;
}

/** Rows as a collection's table lists them: each checked, the titles relations point to, the system columns. */
/** A collection's proposals, as ghost rows (its `ghosts`). */
function ghostList(b: unknown): DataRow[] {
  if (!isObj(b) || !Array.isArray(b.ghosts)) return [];
  return b.ghosts.flatMap((g): DataRow[] => {
    const r = parseRow(g);
    return r && isObj(g) && typeof g.proposal === "string" ? [{ ...r, ghost: g.proposal }] : [];
  });
}

/**
 * The titles of what some rows point to, as an answer has them: what was deleted for good says so (`purged`; a server
 * before 0.8.136 does not tell it from a row with no title).
 */
function titlesIn(b: unknown): Record<string, string> {
  const titles: Record<string, string> = {};
  if (!isObj(b)) return titles;
  if (isObj(b.titles))
    for (const [k, x] of Object.entries(b.titles))
      if (typeof x === "string") titles[k] = x.slice(0, 300);
  if (Array.isArray(b.purged))
    for (const id of b.purged)
      if (typeof id === "string") titles[id] = translator(formatLanguage())("db.rel.purged");
  return titles;
}

function rowList(b: unknown) {
  const rows =
    isObj(b) && Array.isArray(b.rows) ? b.rows.map(parseRow).filter((x): x is DataRow => !!x) : [];
  const titles = titlesIn(b);
  // Each row's system columns (decided 2026-10-24), when the server keeps them.
  const columns: Record<string, SystemColumns> = {};
  if (isObj(b) && isObj(b.columns))
    for (const [id, c] of Object.entries(b.columns)) {
      const p = parseColumns(c);
      if (p) columns[id] = p;
    }
  return { rows, titles, columns };
}

/** The store's version an answer with rows was read at (task 211); none from a server before it. */
const versionIn = (b: unknown) =>
  isObj(b) && typeof b.version === "number" && Number.isInteger(b.version) ? b.version : undefined;

/** Which names of automations an answer's columns say (task 335): a higher one after any was published. */
const namesIn = (b: unknown) => (isObj(b) && typeof b.names === "number" ? b.names : undefined);

/** What each of an answer's blocks was made of (task 279), by block. */
const madeParts = (b: unknown, blocks: readonly { id: string }[]) =>
  new Map(
    blocks.flatMap(({ id }) => {
      const m = madeIn(b, id);
      return m ? [[id, m] as const] : [];
    }),
  );

/** What changed in some collections since a version: each one's rows made or changed, and the ids that left it. */
export interface RowChanges {
  version: number;
  /** Too much, or a collection itself changed: read them again. */
  full: boolean;
  types: Record<string, ReturnType<typeof rowList> & { gone: string[] }>;
  /** A higher one when an automation's name may have changed (task 335); none from a server before it. */
  names?: number;
  /** Another one when what the automations show in the pages changed (AU-134); none with nothing shown. */
  shown?: string;
  /** Another one when how his collections look changed: views, widths, what is hidden (D-150); none from a server before it. */
  looks?: string;
  /** Another one when what others share with this account changed (D-139); none with nothing shared. */
  shared?: string;
  /** Every collection with a record changed, and its last change (task 279); none from a server before it. */
  touched?: Record<string, number>;
}

/** The server refused a row's write because these fields changed since they were read, and the row as it is now. */
export function changedIn(e: unknown): { fields: string[]; row: DataRow } | null {
  if (!(e instanceof ApiError) || e.status !== 409 || e.code !== "changed" || !isObj(e.body))
    return null;
  const row = parseRow(e.body.row);
  const fields = Array.isArray(e.body.fields)
    ? e.body.fields.filter((x): x is string => typeof x === "string")
    : [];
  return row && fields.length ? { fields, row } : null;
}

/** The server refused a note's text because it changed since it was read, and the text it has now (task 245). */
export const textChangedIn = (e: unknown): string | null =>
  e instanceof ApiError &&
  e.status === 409 &&
  e.code === "text-changed" &&
  isObj(e.body) &&
  typeof e.body.text === "string"
    ? e.body.text
    : null;

/** What the server did with something written without network (docs/datos.md §11.6). */
export interface Offered {
  /** The row as it is now; null when it is in the trash with nothing in it to keep. */
  row: DataRow | null;
  /** How many of its fields waits in the Bandeja: somebody else had written them. */
  clashed: number;
  /** The fields that did not go in, and the collection the row is in now, which has no place for them. */
  not: string[];
  name: string;
  /**
   * How each of those columns is called, in which collection; `gone`: it was deleted there; `said`: the names of the
   * options written, which its list has no more.
   */
  columns: Record<string, { type: string; name: string; gone: boolean; said?: string }>;
  /** Its text did not go in: the one there is, to be joined with. `base`: what the row was made with. */
  text: { now: string; base?: string } | null;
}
function offeredIn(b: unknown): Offered {
  const o = isObj(b) ? b : {};
  const not = isObj(o.not) && Array.isArray(o.not.fields) ? o.not : { fields: [], columns: {} };
  const text = isObj(o.text) && typeof o.text.now === "string" ? o.text : null;
  return {
    row: parseRow(o.row),
    clashed: Array.isArray(o.clashed) ? o.clashed.length : 0,
    not: (not.fields as unknown[]).filter((x): x is string => typeof x === "string"),
    name: str(not.name, 200) ?? "",
    columns: Object.fromEntries(
      Object.entries(isObj(not.columns) ? not.columns : {}).flatMap(([f, c]) => {
        const type = isObj(c) && str(c.type, 80);
        const name = isObj(c) && str(c.name, 200);
        if (!isObj(c) || !type || !name) return [];
        const said = typeof c.said === "string" ? { said: c.said } : {};
        return [[f, { type, name, gone: c.gone === true, ...said }]];
      }),
    ),
    text: text && {
      now: text.now as string,
      ...(typeof text.base === "string" ? { base: text.base } : {}),
    },
  };
}

/** The server answered that what was written to is in the trash, or is not there (a server before task 211). */
export const isGone = (e: unknown) =>
  e instanceof ApiError && (e.status === 410 || (e.status === 404 && e.code === "not-found"));

/**
 * It was deleted for good, not to the trash (task 244): said by a «Restaurar» («purged») and, with `purged` beside the
 * usual «not-found», by a read or a write. A server of before 0.8.135 says it only to the first.
 */
export const isPurged = (e: unknown) =>
  e instanceof ApiError &&
  e.status === 404 &&
  (e.code === "purged" || (isObj(e.body) && e.body.purged === true));

/** A collection of the user's as a database (plan PR 19): its fields, and its rows. */
export interface DataField {
  id: string;
  /** Its key: what a proposal's values are named by (an older server does not say). */
  key?: string;
  name: string;
  type: string;
  options?: { id: string; name: string; color?: string }[];
  relation?: { target: string; many: boolean };
  /** A mother's field her daughter has: changed at the mother, never in the daughter's table. */
  inherited?: boolean;
  /** The longest text it takes, when it is less than its kind's (a name in «Mis datos»): put by the app itself. */
  max?: number;
}
/** A collection in the tree: its mother, its name and whether its records with a note show under it. */
export interface TreeCollection {
  id: string;
  parent?: string;
  name: string;
  icon: string;
  /** None, when it is not known (as in `DataType`). */
  count?: number;
  notes: boolean;
}
export interface TreeNote {
  id: string;
  type: string;
  title: string;
  /** The models and assistants that read it, and when last («Todas las páginas» only). */
  ai?: string[];
  aiAt?: number | null;
}
export interface Tree {
  collections: TreeCollection[];
  notes: TreeNote[];
}

/** A collection's quick form (D-177): whether it is switched on, its screen, its name there and the columns it asks for. */
export interface QuickForm {
  on: boolean;
  screen: string;
  name: string;
  /** The name he gave it; none, the collection's own. */
  label?: string;
  /** The columns it asks for, and those it may; none of an expense's, which asks for what the money needs. */
  asks?: string[];
  may?: string[];
}

export interface DataType {
  id: string;
  /** Its key, how the planner names it in plans and replies ("correo"); servers before 0.8.73 send none. */
  key?: string;
  /** Its mother collection (docs/clases.md): its table is part of hers. */
  parent?: string;
  name: string;
  icon: string;
  titleField: string;
  fields: DataField[];
  /** The keys of the fields it has and no screen shows (an older server sends none). */
  hiddenKeys?: string[];
  /** How many rows it has; none, when it is not known: read from this device's copy, which does not have it. */
  count?: number;
  /** Which change of the server's log its columns are of, for what is written with them in sight (`seenAs`). */
  seq?: number;
  /** How much the models may see of it. */
  level: AiLevel;
  /** Where it comes from, as `Visibility` says it; none of Boni's own, nor from a server from before (D-134). */
  own?: AiLevel | null;
  rest?: AiLevel;
  under?: string;
  /** The vault zone it came from, if any. */
  zone?: Zone;
  /** Parts of it with their own level: the rows that match every condition of a rule. */
  rules: ProtectionRule[];
  /** The fields that play a role for the apps (docs/clases.md §6): day, amount, category… by role. */
  roles?: Record<string, string>;
  /** Of those, the ones its mother gives: changed at hers, shown here. */
  givenRoles?: string[];
  /** Boni Calendar shows it as a calendar (what taking its day away stops). */
  calendar?: boolean;
  /** The field where one of its events says its own time zone, the one of its hours (D-141). */
  zoneField?: string;
  /** The field ticked in one of its events that lasts the whole day, whatever hours it keeps. */
  allDayField?: string;
  /** A collection a connector fills (the mail's): shown, never edited (D-22). */
  readOnly?: boolean;
  /** Its rows open as a mail (who, to whom, when, the text) instead of as a page. */
  view?: "mail";
  /** How its rows open as pages (the account's, every device): properties unfolded, and those hidden. */
  rowUi: {
    open: boolean;
    hidden: string[];
    related: boolean;
    folded: string[];
    /** The table's columns' widths in px, by field (as the user left them). */
    widths: Record<string, number>;
    /** Its views as tabs (task 69): the account's, the same on every device. */
    views: SavedView[];
  };
  /** Boni's own records (calls to models, its activity): read only, never seen by a model. */
  system?: true;
  /**
   * In one of Boni's collections that a person changes («Mis datos»: a row's name, mother, level and eye are its
   * collection's or its page's), the fields he changes; the rest is computed.
   */
  editable?: string[];
  /**
   * The box that marks a record done (its calendar's task column, Boni Calendar's «Hecha»), by its field's id: what
   * the phone's lists tick and filter by. None when the collection keeps no tasks.
   */
  done?: string;
  /**
   * The server's screen whose form makes its records (D-144): where an amount's sign says whether it is spent or
   * earned, the form asks which. None: a new one is an empty row (a server from before says none either).
   */
  form?: string;
  /** Its form in the «+» (D-177); none in a collection Boni fills, nor from a server from before. */
  quick?: QuickForm;
  /** It keeps events too (D-140): a record is one of its tasks only once that box holds a value. */
  events?: true;
  /** How a done one looks, when it is not struck through (D-173), its mother's choice too. */
  doneLook?: DoneLook;
  /** What was chosen of that box here, none of it when Boni decides (D-173). */
  ticks?: { all?: boolean; look?: "strike" | DoneLook };
  /** How its events repeat, where its calendar keeps it (core/series.ts). */
  repeats?: Repeats;
}
/** What is asked of the server about a day of a repeated event (apps/server/src/seriesEdit.ts). */
export interface SeriesAsked {
  rows: { id: string; day?: string }[];
  scope: Scope;
  values?: Record<string, DataValue>;
  was?: Record<string, DataValue[]>;
  /** Its name: sent twice, it is done once. */
  entry: string;
  /** The id of the record it may make. */
  make: string;
}
export interface SeriesChange {
  undo: number[];
  gone: string[];
  made: string[];
  /** How many records it left another way. */
  n: number;
}
export interface ProtectionRule {
  id: string;
  filter: DatabaseFilter[];
  level: AiLevel;
  /** A column of its filter changed: it holds for every record, or for none, until he edits it. */
  holds?: "all" | "none";
}
export type DataValue =
  | string
  | number
  | boolean
  | string[]
  | { amount: number; currency: string }
  | null;
/** What a calculation of a view of his gives for a row; null, nothing to show. */
export type CalcValue = string | number | boolean | null;
/** A calculation that failed in some rows, by its place and theirs; `limit`: it was stopped for taking too much. */
export interface CalcFailed {
  calc: number;
  rows: number[];
  message: string;
  limit?: boolean;
}
export interface DataRow {
  id: string;
  values: Record<string, DataValue>;
  updated: number;
  /** From this device's copy: when what the server gave of it is from, without what was written here since. */
  given?: number;
  /** The row's text (a note's body), when it was opened as a page. */
  body?: string;
  type?: string;
  /** A pending proposal drawn as a row (its id): never an entity, nothing counts it until accepted. */
  ghost?: string;
  /** What of it a person does not change here, though its collection lets him («Mis datos»: a page's level). */
  fixed?: string[];
  /** An automation only Boni's code starts: it has no «Ejecutar» (AU-220). */
  byBoni?: boolean;
  /** An automation whose draft is not the version that runs (AU-95): it says «Con cambios». */
  changes?: boolean;
}

/**
 * Whether a person changes a field of a collection from the app: any of his own (not one a connector fills); in Boni's,
 * only what it says he changes («Mis datos»).
 */
export const fieldEditable = (t: DataType, field: string, row?: DataRow) =>
  (t.editable ? t.editable.includes(field) : !t.system && !t.readOnly) &&
  !row?.fixed?.includes(field);

/** The collection a column is changed at: the one it is of, or the mother it comes from; undefined when unknown. */
export function columnHome(
  types: readonly DataType[],
  type: string,
  field: string,
): DataType | undefined {
  let at = types.find((x) => x.id === type);
  for (let n = 0; at?.parent && n < 64; n++) {
    if (!at.fields.some((f) => f.id === field && f.inherited)) break;
    const mother: string = at.parent;
    at = types.find((x) => x.id === mother);
  }
  return at;
}

/**
 * What a collection's page changes of what it can do (docs/clases.md §6): {role: field id | null}, its box also one made
 * now by its name; and what is chosen of that box (D-173), null for what Boni decides by itself.
 */
export interface RolesEdit {
  roles?: Record<string, string | null | { new: string }>;
  ticks?: { all?: boolean | null; look?: "strike" | DoneLook | null };
}

/** A deleted column, in the trash of the collection it is of. */
export interface TrashedColumn {
  type: string;
  collection: string;
  id: string;
  name: string;
  /** When it was deleted; 0 when the server does not know. */
  deleted: number;
}

/** A look as the server says it, under the name of its field; nothing when it is struck through, or not known here. */
const lookIn = <K extends string>(name: K, v: unknown): { [P in K]?: DoneLook } =>
  (v === "dim" || v === "plain" ? { [name]: v } : {}) as { [P in K]?: DoneLook };

function parseDataType(v: unknown): DataType | null {
  if (!isObj(v) || typeof v.id !== "string" || !Array.isArray(v.fields)) return null;
  const repeats = repeatsFrom(v.repeats);
  return {
    id: v.id,
    ...(typeof v.parent === "string" ? { parent: v.parent } : {}),
    name: str(v.name, 200) ?? v.id,
    icon: str(v.icon, 16) ?? "",
    titleField: str(v.titleField, 80) ?? "",
    ...(typeof v.key === "string" && v.key ? { key: v.key.slice(0, 60) } : {}),
    ...(typeof v.count === "number" ? { count: v.count } : {}),
    level: levelOf(v.level),
    ...(v.rest !== undefined ? levelFrom(v, levelOf(v.level)) : {}),
    ...(v.system === true ? { system: true as const } : {}),
    ...(Array.isArray(v.editable)
      ? { editable: v.editable.filter((x): x is string => typeof x === "string").slice(0, 20) }
      : {}),
    ...(typeof v.done === "string" ? { done: v.done } : {}),
    ...(typeof v.form === "string" ? { form: v.form } : {}),
    ...(isObj(v.quick) && typeof v.quick.screen === "string"
      ? {
          quick: {
            on: v.quick.on === true,
            screen: v.quick.screen,
            name: typeof v.quick.name === "string" ? v.quick.name : "",
            ...(typeof v.quick.label === "string" ? { label: v.quick.label } : {}),
            ...(Array.isArray(v.quick.asks) ? { asks: v.quick.asks.map(String) } : {}),
            ...(Array.isArray(v.quick.may) ? { may: v.quick.may.map(String) } : {}),
          },
        }
      : {}),
    ...(v.events === true ? { events: true as const } : {}),
    ...lookIn("doneLook", v.doneLook),
    ...(isObj(v.ticks)
      ? {
          ticks: {
            ...(typeof v.ticks.all === "boolean" ? { all: v.ticks.all } : {}),
            ...(v.ticks.look === "strike" ? { look: v.ticks.look } : lookIn("look", v.ticks.look)),
          },
        }
      : {}),
    ...(Array.isArray(v.hiddenKeys)
      ? { hiddenKeys: v.hiddenKeys.filter((x): x is string => typeof x === "string") }
      : {}),
    ...(v.readOnly === true ? { readOnly: true } : {}),
    ...(v.view === "mail" ? { view: "mail" as const } : {}),
    ...(isObj(v.roles)
      ? {
          roles: Object.fromEntries(
            Object.entries(v.roles)
              .filter((e): e is [string, string] => typeof e[1] === "string")
              .slice(0, 12),
          ),
        }
      : {}),
    ...(Array.isArray(v.givenRoles)
      ? {
          givenRoles: v.givenRoles.filter((x): x is string => typeof x === "string").slice(0, 12),
        }
      : {}),
    ...(v.calendar === true ? { calendar: true } : {}),
    ...(typeof v.zoneField === "string" ? { zoneField: v.zoneField } : {}),
    ...(typeof v.allDayField === "string" ? { allDayField: v.allDayField } : {}),
    ...(repeats ? { repeats } : {}),
    rules: Array.isArray(v.rules)
      ? v.rules.flatMap((r): ProtectionRule[] =>
          isObj(r) && typeof r.id === "string" && filterErrors(r.filter).length === 0
            ? [
                {
                  id: r.id,
                  filter: r.filter as DatabaseFilter[],
                  level: levelOf(r.level),
                  ...(r.holds === "all" || r.holds === "none" ? { holds: r.holds } : {}),
                },
              ]
            : [],
        )
      : [],
    ...(zoneOf(v.zone) ? { zone: zoneOf(v.zone) } : {}),
    rowUi: {
      open: isObj(v.rowUi) && v.rowUi.open === true,
      hidden:
        isObj(v.rowUi) && Array.isArray(v.rowUi.hidden)
          ? v.rowUi.hidden.filter((x): x is string => typeof x === "string")
          : [],
      related: isObj(v.rowUi) && v.rowUi.related === true,
      folded:
        isObj(v.rowUi) && Array.isArray(v.rowUi.folded)
          ? v.rowUi.folded.filter((x): x is string => typeof x === "string")
          : [],
      widths: Object.fromEntries(
        Object.entries(isObj(v.rowUi) && isObj(v.rowUi.widths) ? v.rowUi.widths : {}).filter(
          (e): e is [string, number] => typeof e[1] === "number" && e[1] >= 40 && e[1] <= 1600,
        ),
      ),
      views: savedViewsOf(isObj(v.rowUi) ? v.rowUi.views : undefined),
    },
    fields: v.fields.flatMap((f): DataField[] =>
      isObj(f) && typeof f.id === "string" && typeof f.type === "string"
        ? [
            {
              id: f.id,
              ...(typeof f.key === "string" ? { key: f.key.slice(0, 80) } : {}),
              name: str(f.name, 200) ?? f.id,
              type: f.type,
              ...(f.inherited === true ? { inherited: true } : {}),
              ...(Array.isArray(f.options)
                ? {
                    options: f.options.flatMap((o) =>
                      isObj(o) && typeof o.id === "string"
                        ? [
                            {
                              id: o.id,
                              name: str(o.name, 200) ?? o.id,
                              ...(typeof o.color === "string" ? { color: o.color } : {}),
                            },
                          ]
                        : [],
                    ),
                  }
                : {}),
              ...(isObj(f.relation) && typeof f.relation.target === "string"
                ? { relation: { target: f.relation.target, many: Boolean(f.relation.many) } }
                : {}),
            },
          ]
        : [],
    ),
  };
}
/** What points to a row (its «Relacionado»): by collection and field, each with its rows (title, first date). */
export interface RelatedGroup {
  type: string;
  collection: string;
  icon?: string;
  field: string;
  fieldName: string;
  count: number;
  rows: { id: string; title: string; date?: string }[];
}
export interface Related {
  groups: RelatedGroup[];
  /** The titles of what the row itself points to (its relations' values). */
  titles: Record<string, string>;
  /** Read from this device's copy, the collections that may point to it and are not in it, by their names (DT-46). */
  missing?: string[];
  /** What it was made of (core/screenReads.ts), to be asked again when it changes; none from this device's copy. */
  made?: MadeOf;
}
/** A record a mention `[[Título]]` names (task 110): its collection (`page`: one of the user's pages). */
export interface Titled {
  id: string;
  type: string;
  collection: string;
  icon?: string;
  title: string;
  updated: number;
  /** What tells it from another (its amount, a word of it, its day; task 221); an older server does not say. */
  says?: RecordSays;
  /** How its text starts, as it is written: only of several of one title (problem 383). */
  start?: string;
  /** It had that title and has another now, `title` (task 341). */
  was?: true;
}
/** What a title a note mentions is of (`GET api/data/titled`). */
export interface TitledFound {
  rows: Titled[];
  count: number;
  /** Read from this device's copy, the collections not in it, where there may be another of that title. */
  missing?: string[];
  /** One in the trash had that title too: the only one here may not be the one it named. */
  unsure?: true;
  /** One not known of here may have had it: the server still reads its history, or there is no network. */
  perhaps?: true;
  /** Read from this device's copy, which does not know what each record was called before. */
  here?: true;
}
/** The record a title of before is of now, and what it is called (task 341). */
export interface Named {
  id: string;
  type: string;
  title: string;
}

/**
 * A text as a query's value: every character but letters, digits and `-_` escaped (the apps' paths allow no other,
 * and refuse a path with `..` in it: «…» typed as three dots, or `[...rows]` in an expression, AU-23).
 */
export const queryValue = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*~.]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function parseTitled(v: unknown, max = 20): TitledFound {
  const b = isObj(v) ? v : {};
  const s = (x: unknown, max = 300) => (typeof x === "string" ? x.slice(0, max) : "");
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, max).flatMap((r): Titled[] => {
    if (!isObj(r) || typeof r.id !== "string" || typeof r.type !== "string") return [];
    const says = parseSays(r.says);
    return [
      {
        id: r.id,
        type: r.type,
        collection: s(r.collection, 80),
        ...(typeof r.icon === "string" ? { icon: s(r.icon, 8) } : {}),
        title: s(r.title),
        updated: Number(r.updated) || 0,
        ...(says ? { says } : {}),
        ...(typeof r.start === "string" && r.start ? { start: s(r.start, 200) } : {}),
        ...(r.was === true ? { was: true as const } : {}),
      },
    ];
  });
  const missing = namesMissing(b);
  return {
    rows,
    count: Math.max(Number(b.count) || 0, rows.length),
    ...(missing.length ? { missing } : {}),
    ...(b.unsure === true ? { unsure: true as const } : {}),
    ...(b.perhaps === true ? { perhaps: true as const } : {}),
    ...(b.here === true ? { here: true as const } : {}),
  };
}
/** What titles of before are of now: by each, the record that had it; `either`, those that may be of two. */
export interface NamedFound {
  now: Map<string, Named>;
  either: string[];
  made: MadeOf | null;
}
export function parseNamed(v: unknown): NamedFound {
  const now = new Map<string, Named>();
  const all = isObj(v) && isObj(v.now) ? Object.entries(v.now) : [];
  for (const [title, x] of all)
    if (isObj(x) && typeof x.id === "string" && typeof x.type === "string")
      if (typeof x.title === "string" && x.title.trim())
        now.set(title, { id: x.id, type: x.type, title: x.title.slice(0, 300) });
  const either = isObj(v) && Array.isArray(v.either) ? v.either : [];
  return { now, either: either.filter((x) => typeof x === "string"), made: madeIn(v) };
}

/** What «Buscar» (Ctrl+K) finds among the records and pages (task 169): `inTitle`, every word in its title. */
export interface Found extends Titled {
  inTitle: boolean;
}

function parseSays(v: unknown): RecordSays | undefined {
  if (!isObj(v)) return undefined;
  const a = isObj(v.amount) ? v.amount : {};
  return {
    ...(typeof a.amount === "number" && typeof a.currency === "string"
      ? { amount: { amount: a.amount, currency: a.currency } }
      : {}),
    ...(typeof v.words === "string" ? { words: v.words.slice(0, 80) } : {}),
    ...(typeof v.date === "string" ? { date: v.date.slice(0, 40) } : {}),
  };
}

export function parseFound(v: unknown): Found[] {
  const b = isObj(v) ? v : {};
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 30) : [];
  const titled = parseTitled({ rows }, 30).rows;
  return titled.map((r) => {
    const got = rows.find((x) => isObj(x) && x.id === r.id);
    return { ...r, inTitle: isObj(got) && got.inTitle === true };
  });
}

/** An event «Buscar» found in one of his external calendars (task 386): it opens in Boni Calendar. */
export interface FoundOutside {
  id: string;
  title: string;
  /** Its calendar's name. */
  calendar: string;
  day: string;
  start: string | null;
  inTitle: boolean;
}
/** Those, and the calendars that are not looked in, by their names; none from a server before it. */
export function parseOutside(v: unknown): { external: FoundOutside[]; missing: string[] } {
  const b = isObj(v) ? v : {};
  const external = (Array.isArray(b.external) ? b.external.slice(0, 30) : []).flatMap((x) => {
    if (!isObj(x)) return [];
    const [id, day] = [str(x.id, MAX_EVENT_ID), dayIn(x.day)];
    if (!id || !day) return [];
    const title = cut(x.title, 300);
    const calendar = cut(x.calendar, 200);
    return [{ id, title, calendar, day, start: hourIn(x.start), inTitle: x.inTitle === true }];
  });
  return { external, missing: strs(b.missing) };
}

/** The collections an answer of this device's copy says are not in it, by their names (DT-46). */
const namesMissing = (b: Record<string, unknown>): string[] =>
  (Array.isArray(b.missing) ? b.missing : []).filter((x) => typeof x === "string");

function parseRelated(v: unknown): Related {
  const b = isObj(v) ? v : {};
  const s = (x: unknown, max = 300) => (typeof x === "string" ? x.slice(0, max) : "");
  const groups = (Array.isArray(b.groups) ? b.groups : []).flatMap((g): RelatedGroup[] => {
    if (!isObj(g) || typeof g.type !== "string" || typeof g.field !== "string") return [];
    const rows = (Array.isArray(g.rows) ? g.rows : []).flatMap((r) =>
      isObj(r) && typeof r.id === "string"
        ? [
            {
              id: r.id,
              title: s(r.title),
              ...(typeof r.date === "string" ? { date: s(r.date, 10) } : {}),
            },
          ]
        : [],
    );
    return [
      {
        type: g.type,
        collection: s(g.collection, 80),
        ...(typeof g.icon === "string" ? { icon: s(g.icon, 8) } : {}),
        field: g.field,
        fieldName: s(g.fieldName, 80),
        count: Number(g.count) || rows.length,
        rows,
      },
    ];
  });
  const missing = namesMissing(b);
  const made = madeIn(b);
  return {
    groups,
    titles: titlesIn(b),
    ...(missing.length ? { missing } : {}),
    ...(made ? { made } : {}),
  };
}

function parseRow(v: unknown): DataRow | null {
  if (!isObj(v) || typeof v.id !== "string" || !isObj(v.values)) return null;
  return {
    id: v.id,
    values: v.values as DataRow["values"],
    updated: Number(v.updated) || 0,
    ...(typeof v.body === "string" ? { body: v.body } : {}),
    ...(typeof v.type === "string" ? { type: v.type } : {}),
    ...(Array.isArray(v.fixed)
      ? { fixed: v.fixed.filter((x): x is string => typeof x === "string").slice(0, 20) }
      : {}),
    ...(v.byBoni === true ? { byBoni: true } : {}),
    ...(v.changes === true ? { changes: true } : {}),
  };
}

/** An installed extension as the server shows it (docs/extensiones.md 3). */
export interface ExtensionView {
  id: string;
  name: string;
  description: string;
  version: number;
  /** The preset version it still is, or null once it was changed. */
  preset: number | null;
  enabled: boolean;
  reads: string[];
  proposes: boolean;
  readersPerDay: number | null;
  sources: string[];
  modules: string[];
  /** The version before the active one, to go back to with one click (E3), or null. */
  previous: number | null;
}

/**
 * A version of an extension proposed through Boni's MCP and waiting for the owner (docs/extensiones.md §11, E3): what it
 * asks for beyond the active version, in the account's names; what it reads that is private; its tests, its dry
 * runs on the owner's data, and its code. Everything in it is shown as plain text.
 */
export interface ProposalView {
  id: string;
  name: string;
  description: string;
  version: number;
  active: number | null;
  by: string;
  at: number;
  more: {
    code: string[];
    reads: { collection: string; fields: string[] }[];
    writes: { collection: string; fields: string[] }[];
    creates: string[];
    updates: string[];
    asks: boolean;
    other: string[];
  };
  privateReads: string[];
  tests: { function: string; name: string; ok: boolean; message: string }[];
  dryRuns: {
    function: string;
    ok: boolean;
    message: string;
    creates: Record<string, number>;
    updates: number;
    asks: string[];
  }[];
  functions: { name: string; hash: string; code: string }[];
}

const groups = (v: unknown) =>
  (Array.isArray(v) ? v : []).flatMap((g) =>
    isObj(g) && typeof g.collection === "string"
      ? [{ collection: g.collection.slice(0, 80), fields: strs(g.fields) }]
      : [],
  );

function parseProposal(v: unknown): ProposalView | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 40);
  const name = str(v.name, 60);
  if (!id || !name) return null;
  const m = isObj(v.more) ? v.more : {};
  const report = isObj(v.report) ? v.report : {};
  const counts = (x: unknown): Record<string, number> =>
    isObj(x)
      ? Object.fromEntries(
          Object.entries(x).filter((e): e is [string, number] => typeof e[1] === "number"),
        )
      : {};
  return {
    id,
    name,
    description: str(v.description, 300) ?? "",
    version: typeof v.version === "number" ? v.version : 1,
    active: typeof v.active === "number" ? v.active : null,
    by: str(v.by, 80) ?? "",
    at: typeof v.at === "number" ? v.at : 0,
    more: {
      code: strs(m.code),
      reads: groups(m.reads),
      writes: groups(m.writes),
      creates: strs(m.creates),
      updates: strs(m.updates),
      asks: m.asks === true,
      other: strs(m.other),
    },
    privateReads: strs(v.privateReads),
    tests: (Array.isArray(report.tests) ? report.tests : []).flatMap((t) =>
      isObj(t)
        ? [
            {
              function: str(t.function, 64) ?? "",
              name: str(t.name, 80) ?? "",
              ok: t.ok === true,
              message: str(t.message, 300) ?? "",
            },
          ]
        : [],
    ),
    dryRuns: (Array.isArray(report.dryRuns) ? report.dryRuns : []).flatMap((d) =>
      isObj(d)
        ? [
            {
              function: str(d.function, 64) ?? "",
              ok: d.ok === true,
              message: str(d.message, 300) ?? "",
              creates: counts(d.creates),
              updates: typeof d.updates === "number" ? d.updates : 0,
              asks: strs(d.asks),
            },
          ]
        : [],
    ),
    functions: (Array.isArray(v.functions) ? v.functions : []).flatMap((f) =>
      isObj(f) && typeof f.name === "string" && typeof f.code === "string"
        ? [
            {
              name: f.name.slice(0, 64),
              hash: str(f.hash, 64) ?? "",
              code: f.code.slice(0, 200_000),
            },
          ]
        : [],
    ),
  };
}

function parseExtension(v: unknown): ExtensionView | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 40);
  const name = str(v.name, 60);
  if (!id || !name) return null;
  const needs = isObj(v.needs) ? v.needs : {};
  const budget = isObj(needs.budget) ? needs.budget.readersPerDay : null;
  return {
    id,
    name,
    description: str(v.description, 300) ?? "",
    version: typeof v.version === "number" ? v.version : 1,
    preset: typeof v.preset === "number" ? v.preset : null,
    enabled: v.enabled !== false,
    reads: strs(needs.reads),
    proposes: needs.proposes === true,
    readersPerDay: typeof budget === "number" ? budget : null,
    sources: strs(v.sources),
    modules: strs(v.modules),
    previous: typeof v.previous === "number" ? v.previous : null,
  };
}

/** The owner's reading guide (docs/nucleo.md 7.4b): his words, the code's rules, the examples he keeps. */
export interface MailRule {
  id: string;
  from: string;
  action: "skip" | "collection";
  collection?: string;
}
export interface MailGuide {
  instructions: string;
  rules: MailRule[];
  examples: { id: string; subject: string; from: string; want: { title: string }[] }[];
}

export function parseGuide(v: unknown): MailGuide | null {
  if (!isObj(v)) return null;
  const rules: MailRule[] = [];
  for (const r of Array.isArray(v.rules) ? v.rules : []) {
    if (!isObj(r)) continue;
    const id = str(r.id, 80);
    const from = str(r.from, 320);
    if (!id || !from || (r.action !== "skip" && r.action !== "collection")) continue;
    const collection = str(r.collection, 80);
    rules.push({ id, from, action: r.action, ...(collection ? { collection } : {}) });
  }
  const examples: MailGuide["examples"] = [];
  for (const e of Array.isArray(v.examples) ? v.examples : []) {
    if (!isObj(e)) continue;
    const id = str(e.id, 80);
    if (!id) continue;
    examples.push({
      id,
      subject: str(e.subject, 300) ?? "",
      from: str(e.from, 320) ?? "",
      want: (Array.isArray(e.want) ? e.want : [])
        .map((w) => (isObj(w) ? str(w.title, 200) : null))
        .filter((t): t is string => !!t)
        .map((title) => ({ title })),
    });
  }
  return { instructions: str(v.instructions, 2000) ?? "", rules, examples };
}

export interface MailInput {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  folder?: string;
  collections?: string[];
  on?: boolean;
}

/** The run a page's button or event started, as `POST press` answers it. */
const startedOf = (b: unknown): { id: string; name: string; run: string } | null => {
  const a = isObj(b) && isObj(b.automation) ? b.automation : null;
  const [id, run] = [str(a?.id, 80), str(a?.run, 80)];
  return id && run ? { id, run, name: str(a?.name, 200) ?? "" } : null;
};

/** A collection someone shared with this account, by who shares it. */
export type SharedAt = Pick<SharedCollection, "owner" | "id">;
const rowsAt = (at: SharedAt, row?: string) =>
  `/${at.owner.id}/${encodeURIComponent(at.id)}/rows${row === undefined ? "" : `/${encodeURIComponent(row)}`}`;
const parseSharedAnswer = (v: unknown): SharedRow | null =>
  isObj(v) ? parseSharedRow(v.row) : null;

/**
 * The whole text of a write that carries only what changed in it (`bodyPart`), by its request: what this device shows
 * without network over its copy until the copy has it (docs/datos.md DT-45).
 */
export const wholeTexts = new WeakMap<object, string>();

export class AgentApi {
  private readonly transport: Transport;
  constructor(transport: Transport) {
    this.transport = transport;
  }

  private async call(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    prefix = "api/agent/",
    /** Asked by the app itself every few seconds: no line at the top for it (I-15). */
    quiet = false,
  ): Promise<unknown> {
    const asked = this.transport.request(method, `${prefix}${path}`, body);
    const r = await (quiet ? asked : tracked(asked));
    if (!r.ok) {
      if (r.offline) throw offlineError(r);
      throw new NotConfiguredError("not configured");
    }
    let parsed: unknown = r.json ?? null;
    try {
      if (r.json === undefined) parsed = r.body ? JSON.parse(r.body) : null;
    } catch {
      parsed = null;
    }
    if (r.status < 200 || r.status >= 300) {
      const code =
        isObj(parsed) && typeof parsed.error === "string" ? parsed.error : `http_${r.status}`;
      throw new ApiError(r.status, code, code, parsed);
    }
    return parsed;
  }

  /** `live`: an id the device makes to watch the turn while it runs (`live()`); `screen`: what is on the screen, by
   * reference (F9; servers before 0.8.114 ignore it). */
  turn = async (
    text: string,
    conversation?: string,
    live?: string,
    screen?: ScreenRefs,
    chips?: readonly Pointed[],
    /** The run of an earlier turn whose message the owner edited (§3.1): taken back first, or 409 «cannot-undo». */
    corrects?: string,
    /** The id of this message: the same one sent again is answered with what came of the first. */
    sent?: string,
  ) =>
    parseTurn(
      await this.call("POST", "turn", {
        text,
        ...(conversation ? { conversation } : {}),
        ...(live ? { live } : {}),
        ...(screen ? { screen } : {}),
        ...(chips?.length ? { chips } : {}),
        ...(corrects ? { corrects } : {}),
        ...(sent ? { sent } : {}),
      }),
    );
  /** `seen`: what the card showed (rule 3a): the server checks the question again before it takes the answer. */
  answer = async (run: string, ask: string, a: AskAnswer, live?: string, seen?: string) =>
    parseTurn(
      await this.call("POST", "answer", {
        run,
        ask,
        ...a,
        ...(live ? { live } : {}),
        ...(seen ? { seen } : {}),
      }),
    );
  /** `query`: the phrase of a search as he left it on its card (D-121). */
  confirm = async (run: string, confirmation: string, live?: string, query?: string) =>
    parseTurn(
      await this.call("POST", "confirm", {
        run,
        confirmation,
        ...(live ? { live } : {}),
        ...(query !== undefined ? { query } : {}),
      }),
    );
  async conversations(): Promise<ConversationSummary[]> {
    const b = await this.call("GET", "conversations");
    return parseConversations(isObj(b) ? b.conversations : null);
  }
  /** The conversations where it was said (D-93); null, a server from before. */
  findTalks = async (q: string): Promise<TalksFound | null> =>
    parseTalks(
      await this.call("GET", `conversations?find=${queryValue(q)}`, undefined, undefined, true),
    );
  /** What other devices did in the list and in the open conversation; null, a server from before. */
  async talk(since: number, open: string | null, turns: number): Promise<TalkNews | null> {
    const q = new URLSearchParams({ since: String(since) });
    if (open) {
      q.set("open", open);
      q.set("turns", String(turns));
    }
    const b = await this.call("GET", `conversations?${q}`, undefined, undefined, true);
    if (!isObj(b) || typeof b.version !== "number") return null;
    return {
      version: b.version,
      ...(Array.isArray(b.conversations)
        ? { conversations: parseConversations(b.conversations) }
        : {}),
      ...(Array.isArray(b.turns) ? { turns: parseTurns(b.turns) } : {}),
      part: b.part === true,
      gone: b.gone === true,
    };
  }
  /** `first`: the id its first message goes with, so asked again (its answer was lost) it is the same one (task 346). */
  async newConversation(o: { flow?: string; first?: string } = {}): Promise<ConversationSummary> {
    const b = await this.call("POST", "conversations", o);
    const c = isObj(b) ? parseConversation(b.conversation) : null;
    if (!c) throw new ApiError(0, "bad-answer", "bad-answer");
    return c;
  }
  async conversation(
    id: string,
  ): Promise<{ conversation: ConversationSummary; turns: TurnView[]; version?: number }> {
    const b = await this.call("GET", `conversations/${encodeURIComponent(id)}`);
    const c = isObj(b) ? parseConversation(b.conversation) : null;
    if (!c || !isObj(b)) throw new ApiError(0, "bad-answer", "bad-answer");
    return {
      conversation: c,
      turns: parseTurns(b.turns),
      ...(typeof b.version === "number" ? { version: b.version } : {}),
    };
  }
  async updateConversation(
    id: string,
    o: { title?: string; model?: string; pinned?: boolean; flow?: "" },
  ) {
    const b = await this.call("PUT", `conversations/${encodeURIComponent(id)}`, o);
    return isObj(b) ? parseConversation(b.conversation) : null;
  }
  /** A page's chat (D-61): made for a page, read, and changed in its block's panel. */
  async newPageChat(page: string): Promise<PageChat> {
    const b = await this.call("POST", "chats", { page });
    const c = isObj(b) ? parsePageChat(b.chat) : null;
    if (!c) throw new ApiError(0, "bad-answer", "bad-answer");
    return c;
  }
  async pageChat(flow: string): Promise<PageChat | null> {
    const b = await this.call("GET", `chats/${encodeURIComponent(flow)}`);
    return isObj(b) ? parsePageChat(b.chat) : null;
  }
  /** What changed of it, over the version its block was showing: the chat as it is then. */
  async savePageChat(flow: string, version: number, change: PageChatEdit): Promise<PageChat> {
    const b = await this.call("PUT", `chats/${encodeURIComponent(flow)}`, { version, ...change });
    const c = isObj(b) ? parsePageChat(b.chat) : null;
    if (!c) throw new ApiError(0, "bad-answer", "bad-answer");
    return c;
  }
  /** To the trash. How many questions of an automation that waits in it went to the Bandeja (AU-222). */
  deleteConversation = async (id: string): Promise<number> => {
    const b = await this.call("DELETE", `conversations/${encodeURIComponent(id)}`);
    return isObj(b) && typeof b.asks === "number" ? b.asks : 0;
  };
  /** Back from the trash, with its turns. */
  restoreConversation = async (id: string) =>
    void (await this.call("POST", `conversations/${encodeURIComponent(id)}/restore`, {}));
  /** Each action's icon by its name, from its definition (docs/sistema.md §4.1). */
  async actionIcons(): Promise<Record<string, string>> {
    const b = await this.call("GET", "actions");
    const out: Record<string, string> = {};
    for (const a of (isObj(b) && Array.isArray(b.actions) ? b.actions : []).filter(isObj)) {
      const icon = iconOf(a.icon);
      if (typeof a.name === "string" && a.name.length <= 80 && icon) out[a.name] = icon;
    }
    return out;
  }
  /**
   * What the turn `id` did since event `after`, and its answer as far as it is written (D-176); null while the server does
   * not know it yet.
   */
  async live(
    id: string,
    after: number,
  ): Promise<{ events: LiveEvent[]; done: boolean; text: string } | null> {
    try {
      const b = await this.call("GET", `live/${encodeURIComponent(id)}?after=${after}`);
      if (!isObj(b)) return null;
      return {
        events: (Array.isArray(b.events) ? b.events : []).slice(0, 500).flatMap((e) => {
          const x = parseLive(e);
          return x ? [x] : [];
        }),
        done: b.done === true,
        text: typeof b.text === "string" ? b.text.slice(0, 20_000) : "",
      };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }
  stop = async (live: string) =>
    void (await this.call("POST", `live/${encodeURIComponent(live)}/stop`));
  decline = async (run: string, confirmation: string) =>
    parseTurn(await this.call("POST", "decline", { run, confirmation }));
  async proposals(): Promise<Proposal[]> {
    const b = await this.call("GET", "proposals");
    const list = isObj(b) && Array.isArray(b.proposals) ? b.proposals : [];
    return list.filter(isObj).flatMap((p) => {
      const id = str(p.id, 80);
      const tool = str(p.tool, 80);
      if (!id || !tool) return [];
      return [
        {
          id,
          tool,
          view: parseConfirmView(p.view),
          sources: strs(p.sources),
          created: typeof p.created === "number" ? p.created : 0,
          run: str(p.run, 80),
          madeBy: str(p.madeBy, 80),
          card: parseCard(p.card),
          ...(parseAutomationProposal(p.automation)
            ? { automation: parseAutomationProposal(p.automation) }
            : {}),
          ...runCard(p.tool, p.view, p.accepted),
          ...clashCard(p.view),
          ...replyCard(p),
          ...(p.tool === "memory.save" && isObj(p.memory)
            ? { memory: { closed: p.memory.closed === true } }
            : {}),
        },
      ];
    });
  }
  /** «Abrir borrador» of an automation a model proposed (AU-140): the draft it made, which the app opens. */
  async acceptAutomation(id: string): Promise<string> {
    const b = await this.call("POST", `proposals/${encodeURIComponent(id)}/accept`);
    const made = isObj(b) ? str(b.automation, 80) : null;
    if (!made) throw new Error("no automation");
    return made;
  }
  /** «Guardar como automatización» (AU-143): a turn's plan as a draft, named `name`; the draft's id. */
  async saveAsAutomation(run: string, name: string): Promise<string> {
    const b = await this.call("POST", `runs/${encodeURIComponent(run)}/automation`, { name });
    const made = isObj(b) ? str(b.automation, 80) : null;
    if (!made) throw new Error("no automation");
    return made;
  }
  /** `edits`: the owner's corrections (a new title, another collection by id), kept for the reviewer. */
  accept = async (
    id: string,
    edits?: {
      title?: string;
      collection?: string;
      values?: Record<string, DataValue>;
      done?: true;
      /** The external event the record is made linked to («Enlazar», task 51). */
      link?: string;
      /** The record the proposal is the same thing as («Es el mismo», task 58): it takes what the proposal adds. */
      into?: string;
      /** The part of what Boni remembers it goes to (only to a server that says `memory` of the proposal). */
      part?: MemoryPart;
    },
    /**
     * The state word the card showed (task 73): the server checks the card again and answers 409 «changed» when
     * it says another, so a card that turned «Pasado» is not accepted without the owner's seeing it.
     */
    seen: CardState | null = null,
  ) =>
    parseTurn(
      await this.call(
        "POST",
        `proposals/${encodeURIComponent(id)}/accept`,
        edits || seen ? { ...(edits ? { edits } : {}), ...(seen ? { seen } : {}) } : undefined,
      ),
    );
  reject = async (id: string) =>
    void (await this.call("POST", `proposals/${encodeURIComponent(id)}/reject`));
  /** A decision taken back («Deshacer»): the proposal waits again; `run`, the acceptance's, is undone. */
  restore = async (id: string, run?: string) =>
    void (await this.call(
      "POST",
      `proposals/${encodeURIComponent(id)}/restore`,
      run ? { run } : {},
    ));
  async requests(): Promise<InboxRequest[]> {
    return (await this.asks()).requests;
  }
  /**
   * `GET requests`: the questions that wait, the pauses and suggestions of the automations (AU-209, AU-210), and what
   * «Revisar instrucciones» suggests (AU-211), and what it proposes of his situations (D-180).
   */
  async asks(): Promise<{
    requests: InboxRequest[];
    learning: LearningCard[];
    instructions: InstructionsCard[];
    habits: HabitCard[];
  }> {
    const b = await this.call("GET", "requests");
    const list = isObj(b) && Array.isArray(b.requests) ? b.requests : [];
    const learning = isObj(b) && Array.isArray(b.learning) ? b.learning : [];
    const instructions = isObj(b) && Array.isArray(b.instructions) ? b.instructions : [];
    const habits = isObj(b) && Array.isArray(b.habits) ? b.habits : [];
    return {
      requests: this.requestsOf(list),
      learning: learning.slice(0, 200).flatMap(learningCardOf),
      instructions: instructions.slice(0, 5).flatMap(instructionsCardOf),
      habits: habits.slice(0, 200).flatMap(habitCardOf),
    };
  }
  private requestsOf(list: unknown[]): InboxRequest[] {
    return list
      .filter(isObj)
      .slice(0, 200)
      .flatMap((r) => {
        const id = str(r.id, 80);
        const run = str(r.run, 80);
        // An «Avisar»'s card (AU-246): its text alone, as plain text with its label.
        const notice =
          isObj(r.view) && r.view.kind === "notice" ? parsePainted(r.view.prompt) : null;
        const ask: AskPending | null = notice
          ? { kind: "ask", id: id ?? "", control: "text", prompt: notice, options: [] }
          : parseAsk(r.view);
        if (!id || !run || !ask) return [];
        const open =
          isObj(r.open) && str(r.open.type, 80) && str(r.open.id, 80)
            ? { type: r.open.type as string, id: r.open.id as string }
            : null;
        return [
          {
            id,
            run,
            ask,
            created: typeof r.created === "number" ? r.created : 0,
            expires: typeof r.expires === "number" ? r.expires : 0,
            about: runWhat(r.about) ?? null,
            open,
            ...(isObj(r.automation) && str(r.automation.id, 80)
              ? {
                  automation: {
                    id: r.automation.id as string,
                    name:
                      typeof r.automation.name === "string" ? r.automation.name.slice(0, 200) : "",
                  },
                }
              : {}),
            ...(typeof r.mayAnswer === "boolean" ? { mayAnswer: r.mayAnswer } : {}),
            ...(notice ? { notice: true as const } : {}),
          },
        ];
      });
  }
  answerRequest = async (id: string, a: RequestAnswer) =>
    parseTurn(await this.call("POST", `requests/${encodeURIComponent(id)}/answer`, a));
  models = async () => parseModels(await this.call("GET", "models"));
  /** Boni's map with its numbers of the last `days` (docs/sistema.md §4.4, F8). */
  map = async (days: number) =>
    parseMap(await this.call("GET", `map?days=${Math.max(1, Math.round(days))}`));
  /**
   * A call to «Automatizaciones» (docs/automatizaciones.md §7): `path` under `automations/`, empty for the
   * collection itself. automations/client.ts reads the answers.
   */
  automations = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown) =>
    this.call(method, path ? `automations/${path}` : "automations", body);
  /** A page's button (D-60): the server runs what the saved page's button names, with what it passes. */
  press = async (page: string, block: string, as?: string, conversation?: string, live?: string) =>
    parseTurn(
      await this.call("POST", "press", {
        page,
        block,
        ...(as ? { as } : {}),
        ...(conversation ? { conversation } : {}),
        ...(live ? { live } : {}),
      }),
    );
  /**
   * A page's button that starts an automation (AU-131): the run, as soon as it started; the app follows it. `as`: the
   * button and the controls he sees (`pressedAs`), so it never runs with others.
   */
  startAutomation = async (
    page: string,
    block: string,
    as?: string,
  ): Promise<{ id: string; name: string; run: string } | null> => {
    const what = { page, block, ...(as ? { as } : {}) };
    return startOnce(`press ${JSON.stringify(what)}`, async (once) =>
      startedOf(await this.call("POST", "press", { ...what, once })),
    );
  };
  /**
   * What the page starts by itself (AU-116): the automation of the control `block` he has just changed, or of the
   * page he has just opened. Null when the server finds nothing to start.
   */
  startByPage = async (
    page: string,
    block: string | null,
  ): Promise<{ id: string; name: string; run: string } | null> => {
    const b = await this.call(
      "POST",
      "press",
      block === null ? { page, event: "open" } : { page, block, event: "change" },
    );
    return startedOf(b);
  };
  /** What connects his pages and the automations (AU-116, AU-131); null: a server from before it. */
  pageLinks = async (): Promise<PageLinks | null> => {
    try {
      return pageLinksOf(await this.call("GET", "automations/pages"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  };
  /** What the automations showed in a page's blocks (AU-134); nothing from a server before it. */
  pageShown = async (page: string): Promise<PageShown> => {
    try {
      return pageShownOf(
        await this.call("GET", `/${encodeURIComponent(page)}/shown`, undefined, "api/pages"),
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { shown: [], names: {} };
      throw e;
    }
  };
  /**
   * The page's blocks that take their data from an automation, run now with what the saved page holds (AU-135); with
   * `blocks`, only those.
   */
  feedPage = async (
    page: string,
    blocks?: readonly string[],
  ): Promise<PageShown & { problems: FeedProblem[]; made: Map<string, MadeOf> }> => {
    const b = await this.call(
      "POST",
      `/${encodeURIComponent(page)}/feed`,
      blocks ? { blocks } : {},
      "api/pages",
    );
    const parts = isObj(b) && isObj(b.reads) ? Object.keys(b.reads) : [];
    return {
      ...pageFedOf(b),
      made: madeParts(
        b,
        parts.map((id) => ({ id })),
      ),
    };
  };
  /** «Quitar» of a result: its block goes back to its own data. */
  dropPageShown = async (page: string, block: string) =>
    void (await this.call(
      "DELETE",
      `/${encodeURIComponent(page)}/shown/${encodeURIComponent(block)}`,
      undefined,
      "api/pages",
    ));
  catalogue = async () => parseCatalogue(await this.call("GET", "models/catalogue"));
  /** «Modelos» without uses (§5.16): the list, asked once when the page opens, and each of its changes. */
  modelsList = async () => parseModelsList(await this.call("GET", "models/list"));
  modelChoices = async (kind: ModelKind) =>
    parseModelChoices(await this.call("GET", `models/choices?kind=${kind}`));
  modelEvaluation = async (id: string) =>
    parseModelParts(await this.call("GET", `models/evaluation?id=${encodeURIComponent(id)}`));
  addModel = async (c: ModelChoice) => parseModelsList(await this.call("POST", "models/list", c));
  /** A change that asks first (AU-233, AU-241): `where` until it is sent again with `confirm`. */
  private async asking(
    method: "POST" | "PUT",
    path: string,
    body: Record<string, unknown>,
  ): Promise<ModelsList | { where: ModelWhere } | null> {
    try {
      return parseModelsList(await this.call(method, path, body));
    } catch (e) {
      if (e instanceof ApiError && e.code === "in-use" && isObj(e.body))
        return { where: parseModelWhere(e.body.where) };
      throw e;
    }
  }
  removeModel = (id: string, confirm: boolean) =>
    this.asking("POST", "models/list/remove", { id, confirm });
  tagModel = (id: string, tags: string[], confirm: boolean) =>
    this.asking("PUT", "models/tagged", { id, tags, confirm });
  orderModels = async (ids: string[]) =>
    parseModelsList(await this.call("PUT", "models/order", { ids }));
  /** A new tag: its `tag:` id. */
  addTag = async (name: string) => {
    const b = await this.call("POST", "models/tags", { name });
    return isObj(b) && typeof b.id === "string" ? b.id : null;
  };
  renameTag = async (tag: string, name: string) =>
    parseModelsList(
      await this.call("PUT", `models/tags/${encodeURIComponent(tag.replace(/^tag:/, ""))}`, {
        name,
      }),
    );
  setAccountRow = async (kind: ModelKind, value: string | null) =>
    parseModelsList(await this.call("PUT", `models/account/${kind}`, { value }));
  evaluateListed = async (id: string) =>
    parseModelsList(await this.call("POST", "models/list/evaluate", { id }));
  /** Where the models of a connection are used, before its key goes (AU-233): changes nothing. */
  keyUses = async (connection: ModelConnection) => {
    const b = await this.call("PUT", `models/keys/${connection}`, { key: null, dry: true });
    return (isObj(b) && Array.isArray(b.where) ? b.where : [])
      .filter(isObj)
      .slice(0, 30)
      .map((w) => ({ id: s200(w.id, 200), ...parseModelWhere(w) }));
  };
  setModelKey = async (connection: ModelConnection, key: string | null) =>
    parseModels(await this.call("PUT", `models/keys/${connection}`, { key }));
  setModelBudget = async (b: { monthlyEur?: number; warnAt?: number; usdToEur?: number }) =>
    parseModels(await this.call("PUT", "models/budget", b));
  /** Whether the chat looks at his data before it answers (D-176). */
  setChatLooks = async (looks: boolean) =>
    parseModels(await this.call("PUT", "models/chat", { looks }));
  /** The owner's Claude plan (D-126): asked of the server, which asks Claude Code beside it. */
  claudePlan = async () => parseClaudePlan(await this.call("GET", "models/plan"));
  setClaudePlan = async (on: boolean) =>
    parseClaudePlan(await this.call("PUT", "models/plan", { on }));
  setClaudePlanLooks = async (looks: boolean) =>
    parseClaudePlan(await this.call("PUT", "models/plan", { looks }));
  /** His ChatGPT plan (D-185): asked of the server, which asks OpenAI. */
  chatGpt = async () => parseChatGptPlan(await this.call("GET", "models/chatgpt"));
  setChatGpt = async (on: boolean) =>
    parseChatGptPlan(await this.call("PUT", "models/chatgpt", { on }));
  /** Begins signing in: the page of OpenAI to open, and no other's. */
  beginChatGpt = async (): Promise<string> => {
    const b = await this.call("POST", "models/chatgpt/begin", {});
    const url = isObj(b) && typeof b.url === "string" ? b.url : "";
    if (!url.startsWith("https://auth.openai.com/"))
      throw new ApiError(502, "bad-answer", "bad-answer");
    return url;
  };
  finishChatGpt = async (address: string) =>
    parseChatGptPlan(await this.call("POST", "models/chatgpt/finish", { address }));
  leaveChatGpt = async () => parseChatGptPlan(await this.call("POST", "models/chatgpt/leave", {}));
  dismissRequest = async (id: string) =>
    void (await this.call("POST", `requests/${encodeURIComponent(id)}/dismiss`));
  /** Boni's decisions counted per area (an older server: none). */
  async decisions(): Promise<DecisionsView> {
    return parseDecisions(await this.call("GET", "decisions"));
  }
  /** The owner turns «Aprender» (docs/preferencias.md §5): off, no learner suggests anything on its own. */
  async setLearning(on: boolean): Promise<DecisionsView> {
    return parseDecisions(await this.call("PUT", "learning", { on }));
  }
  async runs(): Promise<{
    runs: RunSummary[];
    rejected: Rejection[];
    autoAccept: AutoAccept | null;
  }> {
    const b = await this.call("GET", "runs");
    const list = isObj(b) && Array.isArray(b.runs) ? b.runs : [];
    const a = isObj(b) && isObj(b.autoAccept) ? b.autoAccept : null;
    const autoAccept = a
      ? { decided: count(a.decided), would: count(a.would), right: count(a.right) }
      : null;
    const rejected = (isObj(b) && Array.isArray(b.rejected) ? b.rejected : [])
      .filter(isObj)
      .slice(0, 50)
      .map((r) => ({
        id: str(r.id, 80) ?? "",
        at: typeof r.at === "number" ? r.at : 0,
        title: cut(r.title, 200),
        collection: str(r.collection, 200) ?? "",
      }));
    return { runs: this.runList(list), rejected, autoAccept };
  }
  private runList(list: unknown[]): RunSummary[] {
    return list.filter(isObj).flatMap((r) => {
      const id = str(r.id, 80);
      if (!id) return [];
      return [
        {
          id,
          origin: str(r.origin, 20) ?? "",
          device: str(r.device, 80),
          status: str(r.status, 80) ?? "",
          started: typeof r.started === "number" ? r.started : 0,
          finished: typeof r.finished === "number" ? r.finished : null,
          ...(isObj(r.what) ? { what: runWhat(r.what) } : {}),
          ...(isObj(r.proposals)
            ? {
                proposals: {
                  pending: count(r.proposals.pending),
                  accepted: count(r.proposals.accepted),
                  rejected: count(r.proposals.rejected),
                  stale: count(r.proposals.stale),
                },
              }
            : {}),
          ...(Array.isArray(r.changes) ? { changes: runChanges(r.changes) } : {}),
          ...(r.changed !== undefined ? { changed: count(r.changed) } : {}),
          ...(r.alone === true ? { alone: true } : {}),
        },
      ];
    });
  }
  async visibility(): Promise<VisibilityList> {
    const b = await this.call("GET", "visibility");
    const list = isObj(b) && Array.isArray(b.types) ? b.types : [];
    const types = list.filter(isObj).flatMap((t) => {
      const id = str(t.id, 80);
      const name = str(t.name, 120);
      const level = AI_LEVELS.find((l) => l === t.level);
      if (!id || !name || !level) return [];
      const zone = zoneOf(t.zone);
      return [
        {
          id,
          name,
          level,
          ...levelFrom(t, level),
          count: typeof t.count === "number" ? t.count : 0,
          ...(zone ? { zone } : {}),
        },
      ];
    });
    return { all: (isObj(b) && oneLevel(b.all)) || null, types };
  }
  // The user's pages (docs/extensiones.md 6).
  pages = async (): Promise<PageInfo[]> => {
    const b = await this.call("GET", "", undefined, "api/pages");
    return isObj(b) && Array.isArray(b.pages)
      ? b.pages.map(parsePageInfo).filter((x): x is PageInfo => !!x)
      : [];
  };
  page = async (id: string) =>
    parsePage(
      (await this.call("GET", `/${encodeURIComponent(id)}`, undefined, "api/pages")) as never,
    );
  /** `id`: the one this device gave the page (task 109); a server before it makes its own, which it answers. */
  createPage = async (input: {
    id?: string;
    title: string;
    parent?: string | null;
    spec?: PageSpec;
  }) => parsePage((await this.call("POST", "", input, "api/pages")) as never);
  updatePage = async (
    id: string,
    input: {
      title?: string;
      icon?: string;
      parent?: string | null;
      position?: number;
      spec?: PageSpec;
      /** The version the change was made on: refused as «stale» when the page changed since (task 209). */
      base?: number;
    },
  ) =>
    parsePage((await this.call("PUT", `/${encodeURIComponent(id)}`, input, "api/pages")) as never);
  /** A copy of a page below it, with its subpages: the copy's id, and all the pages made, each after the one above it. */
  copyPage = async (id: string): Promise<{ page: string; ids: string[] }> => {
    const b = await this.call("POST", `/${encodeURIComponent(id)}/copy`, {}, "api/pages");
    const ids = isObj(b) && Array.isArray(b.ids) ? b.ids.filter((x) => typeof x === "string") : [];
    if (!ids[0]) throw new ApiError(0, "bad-answer", "bad-answer");
    return { page: ids[0], ids };
  };
  /** «Papelera» (apps/server/src/trash.ts): what was deleted, the latest first, a page at a time from `before`. */
  trash = async (
    before?: string,
  ): Promise<{ items: TrashItem[]; next: string | null; purge: boolean }> => {
    const b = await this.call(
      "GET",
      before ? `?before=${queryValue(before)}` : "",
      undefined,
      "api/pages-trash/all",
    );
    if (!isObj(b)) return { items: [], next: null, purge: false };
    return {
      items: (Array.isArray(b.items) ? b.items : []).flatMap((x) => {
        const i = parseTrashItem(x);
        return i ? [i] : [];
      }),
      next: str(b.next, 120),
      // A server of before deletes nothing for good, and does not say so; nor may a shared device.
      purge: b.purge === true,
    };
  };
  /** «Borrar para siempre»: one thing of the trash, with its history and no Undo (D-73). */
  purge = async (id: string): Promise<void> => {
    await this.call("DELETE", `/${encodeURIComponent(id)}`, undefined, "api/pages-trash");
  };
  /** «Vaciar»: all of it up to the latest one seen, by when it was deleted. */
  emptyTrash = async (until: number): Promise<void> => {
    await this.call("DELETE", `?until=${until}`, undefined, "api/pages-trash");
  };
  /** The pages in the trash alone: what a page's link to one of them says (problem 342). */
  trashedPages = async (): Promise<PageInfo[]> => {
    const b = await this.call("GET", "", undefined, "api/pages-trash");
    return isObj(b) && Array.isArray(b.pages)
      ? b.pages.map(parsePageInfo).filter((x): x is PageInfo => !!x)
      : [];
  };
  /** In how many pages any of these files (their rows) is shown: asked before they are deleted. */
  fileUses = async (ids: string[]): Promise<number> => {
    const b = await this.call("POST", "/uses", { ids }, "api/data/files");
    return isObj(b) && typeof b.pages === "number" ? b.pages : 0;
  };
  restorePage = async (id: string) =>
    void (await this.call("POST", `/${encodeURIComponent(id)}/restore`, {}, "api/pages"));
  deletePage = async (id: string) =>
    void (await this.call("DELETE", `/${encodeURIComponent(id)}`, undefined, "api/pages"));
  // The audit (core/audit.ts): who did and saw what, a row's history, storage, the notes by path.
  auditSummary = async (from: number, to: number) =>
    parseSummary(
      await this.call("GET", `summary?from=${from}&to=${to}`, undefined, "api/data/audit/"),
    );
  auditActions = async (q: {
    before?: number;
    beforeOp?: number;
    who?: string;
    type?: string;
    run?: string;
    limit?: number;
  }) => {
    const qs = Object.entries({ ...q, changes: 1 })
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join("&");
    return parseActions(await this.call("GET", `actions?${qs}`, undefined, "api/data/audit/"));
  };
  // Collections shared between two accounts of one server (core/shared.ts, D-139). What this one shares:
  shares = async (): Promise<OwnShares> =>
    parseOwnShares(await this.call("GET", "", undefined, "api/shares", true));
  setShare = async (
    type: string,
    account: number,
    /** `was`: the `key` of what it was chosen over, null when it was not shared; with another there, a 409. */
    to: { level: ShareLevel; fields: string[]; was: string | null } | null,
  ): Promise<OwnShares> => {
    const path = `/${encodeURIComponent(type)}/${account}`;
    return parseOwnShares(
      await (to
        ? this.call("PUT", path, to, "api/shares")
        : this.call("DELETE", path, undefined, "api/shares")),
    );
  };
  /** What is shared with it. */
  sharedWithMe = async (): Promise<SharedCollection[]> =>
    parseSharedList(await this.call("GET", "", undefined, "api/shared", true));
  /** A page of its rows; null: nothing changed since `mark`, asked every few seconds. */
  sharedRows = async (
    at: SharedAt,
    { after, mark }: { after?: string | null; mark?: string | null } = {},
  ): Promise<SharedRows | null> => {
    const q = new URLSearchParams({ ...(after ? { after } : {}), ...(mark ? { mark } : {}) });
    const asked = q.size ? `?${q}` : "";
    return parseSharedRows(
      await this.call("GET", `${rowsAt(at)}${asked}`, undefined, "api/shared", !!mark),
    );
  };
  sharedRow = async (at: SharedAt, id: string): Promise<SharedRow | null> =>
    parseSharedAnswer(await this.call("GET", rowsAt(at, id), undefined, "api/shared"));
  /** The row as it is then; null: it was proposed to its owner, who decides. */
  addSharedRow = async (
    at: SharedAt,
    row: { id: string; values: Record<string, DataValue>; body?: string },
  ): Promise<SharedRow | null> =>
    parseSharedAnswer(await this.call("POST", rowsAt(at), row, "api/shared"));
  /** `was`: what each field may hold, and the marks its text may have; any other is a 409. */
  saveSharedRow = async (
    at: SharedAt,
    id: string,
    to: {
      values: Record<string, DataValue>;
      was: Record<string, DataValue[]>;
      body?: string;
      bodyWas?: string[];
    },
  ): Promise<SharedRow | null> =>
    parseSharedAnswer(await this.call("PUT", rowsAt(at, id), to, "api/shared"));
  /** Whether it was deleted; false: proposed to its owner. `was`: only as it was then, or a 409 (`saveSharedRow`). */
  deleteSharedRow = async (
    at: SharedAt,
    id: string,
    was?: { was: Record<string, DataValue[]>; bodyWas?: string[] },
  ): Promise<boolean> => {
    const b = await this.call("DELETE", rowsAt(at, id), was, "api/shared");
    return !(isObj(b) && b.proposed === true);
  };
  restoreSharedRow = async (at: SharedAt, id: string): Promise<SharedRow | null> =>
    parseSharedAnswer(
      await this.call("POST", `${rowsAt(at, id)}/restore`, undefined, "api/shared"),
    );
  // What Boni remembers (core/memories.ts), from his personal devices.
  memories = async (): Promise<MemoryItem[]> =>
    parseMemories(await this.call("GET", "memories", undefined, "api/data/"));
  /** Its words, its part, or both; 409 «changed» when it is not at `version` any more. `undo`: what takes it back. */
  changeMemory = async (
    { id, version }: Pick<MemoryItem, "id" | "version">,
    to: { text?: string; part?: MemoryPart },
  ): Promise<{ memory: MemoryItem | null; undo: number | null }> => {
    const b = await this.call(
      "PUT",
      `memories/${encodeURIComponent(id)}`,
      { version, ...to },
      "api/data/",
    );
    return isObj(b)
      ? { memory: parseMemory(b.memory), undo: typeof b.undo === "number" ? b.undo : null }
      : { memory: null, undo: null };
  };
  forgetMemory = async ({
    id,
    version,
  }: Pick<MemoryItem, "id" | "version">): Promise<number | null> => {
    const b = await this.call(
      "DELETE",
      `memories/${encodeURIComponent(id)}?version=${version}`,
      undefined,
      "api/data/",
    );
    return isObj(b) && typeof b.undo === "number" ? b.undo : null;
  };
  /**
   * A change of his made by hand, taken back: its operations (409 when it changed since). `rows`: it says what
   * each record is left as, for the device's copy (offline/sent.ts).
   */
  undoHand = async (seqs: number[], rows = false) =>
    void (await this.call("POST", "undo", { seqs, ...(rows ? { rows } : {}) }, "api/data/audit/"));
  /** Who changed something since a moment, and all one of them did since, taken back (DT-17); `dry`: only what it would do. */
  undoByActors = async (since: number) =>
    parseActors(await this.call("GET", `undo-by?since=${since}`, undefined, "api/data/audit/"));
  undoBy = async (by: string, since: number, dry: boolean) =>
    parseUndoneBy(await this.call("POST", "undo-by", { by, since, dry }, "api/data/audit/"));
  undoByBack = async (run: string) =>
    void (await this.call("POST", "undo-by", { back: run }, "api/data/audit/"));
  auditAction = async (seq: number) =>
    parseDetail(await this.call("GET", `actions/${seq}`, undefined, "api/data/audit/"));
  rowHistory = async (id: string) =>
    parseHistory(
      await this.call("GET", `rows/${encodeURIComponent(id)}`, undefined, "api/data/audit/"),
    );
  /** What a row held before one change of its history, whole: its fields, and its text if that changed it. */
  rowWas = async (
    id: string,
    seq: number,
  ): Promise<{ values: Record<string, DataValue>; body?: string } | null> => {
    const path = `rows/${encodeURIComponent(id)}?was=${seq}`;
    const b = await this.call("GET", path, undefined, "api/data/audit/");
    if (!isObj(b)) return null;
    return {
      values: isObj(b.values) ? (b.values as Record<string, DataValue>) : {},
      ...(typeof b.body === "string" ? { body: b.body } : {}),
    };
  };
  auditVerify = async () => {
    const b = await this.call("GET", "verify", undefined, "api/data/audit/");
    return isObj(b) && b.ok === true;
  };
  storage = async () =>
    parseStorage(await this.call("GET", "storage", undefined, "api/data/audit/"));
  /** A page's data blocks computed from the user's collections: each one's numbers or its problems. */
  blocks = async (
    blocks: Omit<DataBlock, "at">[],
    controls: readonly ControlBlock[] = [],
    /** The language of the months and of what the server words; Spanish when not said. */
    lang?: string,
  ): Promise<{ results: Record<string, BlockResult>; made: Map<string, MadeOf> }> => {
    // The page's values go with its blocks: the server reads them into the filters (D-59).
    const b = await this.call(
      "POST",
      "",
      {
        blocks,
        ...(controls.length ? { controls: controls.map(bare) } : {}),
        ...(lang === "en" ? { lang } : {}),
      },
      "api/data/blocks",
    );
    return { results: parseBlockResults(b), made: madeParts(b, blocks) };
  };
  /** The rows a data block counts (or one of its bars or points: `drill`), as its collection's table lists them. */
  blockRows = async (
    block: Omit<DataBlock, "at">,
    drill?: string,
    controls: readonly ControlBlock[] = [],
  ): Promise<
    | {
        rows: DataRow[];
        total: number;
        titles: Record<string, string>;
        columns: Record<string, SystemColumns>;
        made: MadeOf | null;
      }
    | { problems: unknown[]; made: MadeOf | null }
  > => {
    const b = await this.call(
      "POST",
      "",
      {
        block,
        ...(drill ? { drill } : {}),
        ...(controls.length ? { controls: controls.map(bare) } : {}),
      },
      "api/data/blocks/rows",
    );
    if (isObj(b) && Array.isArray(b.problems)) return { problems: b.problems, made: madeIn(b) };
    return {
      ...rowList(b),
      total: isObj(b) && typeof b.total === "number" ? b.total : 0,
      made: madeIn(b),
    };
  };
  /**
   * A page's table's rows, picked by the server with its rules and the page's values (docs/sistema.md §4.6, point 3;
   * task 102): the latest first, `total` how many match, its collection's proposals as ghost rows.
   */
  tableRows = async (
    block: { id: string; source: string; filter: readonly FilterItem[] },
    controls: readonly ControlBlock[] = [],
  ) => {
    const b = await this.call(
      "POST",
      "",
      {
        block: {
          id: block.id,
          type: "database",
          source: block.source,
          view: { filter: block.filter },
        },
        ...(controls.length ? { controls: controls.map(bare) } : {}),
      },
      "api/data/blocks/rows",
    );
    const { rows, titles, columns } = rowList(b);
    const ghosts = ghostList(b);
    const total = isObj(b) && typeof b.total === "number" ? b.total : rows.length;
    return { rows, titles, ghosts, columns, total, version: versionIn(b), names: namesIn(b) };
  };
  /** The tree (docs/clases.md §2.7): every collection with its mother, and the records with a note it shows. */
  tree = async (): Promise<Tree> => {
    const b = await this.call("GET", "", undefined, "api/data/tree");
    const cols = isObj(b) && Array.isArray(b.collections) ? b.collections : [];
    const notes = isObj(b) && Array.isArray(b.notes) ? b.notes : [];
    return {
      collections: cols.flatMap((c): TreeCollection[] =>
        isObj(c) && typeof c.id === "string"
          ? [
              {
                id: c.id,
                ...(typeof c.parent === "string" ? { parent: c.parent } : {}),
                name: str(c.name, 200) ?? c.id,
                icon: str(c.icon, 16) ?? "",
                ...(typeof c.count === "number" ? { count: c.count } : {}),
                notes: c.notes === true,
              },
            ]
          : [],
      ),
      // Whole, however long: the tree renames from it.
      notes: notes.flatMap((n): TreeNote[] =>
        isObj(n) && typeof n.id === "string" && typeof n.type === "string"
          ? [{ id: n.id, type: n.type, title: typeof n.title === "string" ? n.title : "" }]
          : [],
      ),
    };
  };
  /** Gives a collection's fields roles, or takes them away; and what is chosen of its box. Answers the roles it plays. */
  setRoles = async (type: string, edit: RolesEdit): Promise<Record<string, string>> => {
    const b = await this.call("PUT", `/${encodeURIComponent(type)}/roles`, edit, "api/data/types");
    return isObj(b) && isObj(b.roles) ? (b.roles as Record<string, string>) : {};
  };
  /** Whether a collection's records with a note show in the tree. */
  setNotesInTree = async (type: string, notes: boolean) =>
    void (await this.call("PUT", `/${encodeURIComponent(type)}/tree`, { notes }, "api/data/types"));
  /** What changes of a collection's quick form: `skip`, the columns it does not ask for. */
  setQuick = async (type: string, change: { on?: boolean; label?: string; skip?: string[] }) =>
    void (await this.call("PUT", `/${encodeURIComponent(type)}/quick`, change, "api/data/types"));
  /** Every record with a note of one collection (for «Todas las páginas», whatever its eye says). */
  treeNotes = async (type: string): Promise<TreeNote[]> => {
    const b = await this.call(
      "GET",
      `?type=${encodeURIComponent(type)}`,
      undefined,
      "api/data/tree",
    );
    return isObj(b) && Array.isArray(b.notes)
      ? b.notes.flatMap((x): TreeNote[] =>
          isObj(x) && typeof x.id === "string" && typeof x.type === "string"
            ? [
                {
                  id: x.id,
                  type: x.type,
                  title: typeof x.title === "string" ? x.title : "",
                  ai: Array.isArray(x.ai)
                    ? x.ai.filter((a): a is string => typeof a === "string").slice(0, 20)
                    : [],
                  aiAt: typeof x.aiAt === "number" ? x.aiAt : null,
                },
              ]
            : [],
        )
      : [];
  };
  /** A new collection, at the root or inside another; its id. */
  createCollection = async (name: string, parent?: string): Promise<string> => {
    const b = await this.call(
      "POST",
      "",
      { name, ...(parent ? { parent } : {}) },
      "api/data/types",
    );
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  /** A new collection whole, with its columns, at once (IN-38); its id. Without `title` its own is «Título». */
  createTable = async (table: {
    name: string;
    title?: string;
    columns: readonly { name: string; type: string }[];
  }): Promise<string> => {
    const b = await this.call("POST", "", table, "api/data/types");
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  /** The sample tables there are to start from (D-181), in the person's language. */
  samples = async (): Promise<SampleTable[]> =>
    parseSamples(await this.call("GET", "", undefined, "api/data/samples"));
  /** One of them made a collection; its id. */
  addSample = async (sample: string): Promise<string> => {
    const b = await this.call("POST", "", { sample }, "api/data/types");
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  /** Who reads and writes each collection (F6): the flows that name it, and who did in the last days. */
  dataUsage = async (): Promise<DataUsage> =>
    parseUsage(await this.call("GET", "", undefined, "api/data/usage"));
  /** A relation drawn from the diagram (F6): a column of `type` pointing to `target`; its id. */
  addRelation = async (type: string, rel: { name: string; target: string }): Promise<string> => {
    const b = await this.call(
      "POST",
      `/${encodeURIComponent(type)}/fields`,
      { name: rel.name, type: "relation", target: rel.target },
      "api/data/types",
    );
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  /**
   * A new column of a collection (Notion's «+»): its name and kind, or beside another (task 76); with `copy`, a
   * duplicate of that column with its values. Its id.
   */
  addColumn = async (
    type: string,
    col: {
      name: string;
      type?: string;
      beside?: { field: string; side: "left" | "right" };
      copy?: string;
    },
  ): Promise<string> => {
    const b = await this.call("POST", `/${encodeURIComponent(type)}/fields`, col, "api/data/types");
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  /**
   * A column changed: its name, its kind or a list's options (each by its id when kept; `was`, those they were made
   * from, so what another window changed in them since stays, D-150). A change of kind answers its
   * operation, for `restoreColumn` to take back, and how many values it emptied; `empty`: how many values not valid in
   * the new kind may be left empty, the number shown (without it, or another number by now, the server refuses with
   * how many, «would-empty»).
   */
  changeColumn = async (
    type: string,
    field: string,
    change: {
      name?: string;
      type?: string;
      empty?: number;
      options?: { id?: string; name: string; color?: string }[];
      was?: { id?: string; name: string; color?: string }[];
    },
  ): Promise<{ undo?: number; emptied?: number }> => {
    const b = await this.call(
      "PUT",
      `/${encodeURIComponent(type)}/fields/${encodeURIComponent(field)}`,
      change,
      "api/data/types",
    );
    if (!isObj(b)) return {};
    return {
      ...(typeof b.undo === "number" ? { undo: b.undo } : {}),
      ...(typeof b.emptied === "number" ? { emptied: b.emptied } : {}),
    };
  };
  /** A column out (its values kept), and back. */
  removeColumn = async (type: string, field: string) =>
    void (await this.call(
      "DELETE",
      `/${encodeURIComponent(type)}/fields/${encodeURIComponent(field)}`,
      undefined,
      "api/data/types",
    ));
  /** `undo`: a change of its kind taken back instead (the operation `changeColumn` answered), with its values. */
  restoreColumn = async (type: string, field: string, undo?: number) =>
    void (await this.call(
      "POST",
      `/${encodeURIComponent(type)}/fields/${encodeURIComponent(field)}/restore`,
      undo === undefined ? {} : { undo },
      "api/data/types",
    ));
  /** The deleted columns of every collection, the latest first («Papelera»). */
  trashedColumns = async (): Promise<TrashedColumn[]> => {
    const b = await this.call("GET", "", undefined, "api/data/fields-trash");
    return isObj(b) && Array.isArray(b.fields)
      ? b.fields.flatMap((x) =>
          isObj(x) && typeof x.type === "string" && typeof x.id === "string"
            ? [
                {
                  type: x.type,
                  collection: str(x.collection, 200) ?? "",
                  id: x.id,
                  name: str(x.name, 200) ?? x.id,
                  deleted: typeof x.deleted === "number" ? x.deleted : 0,
                },
              ]
            : [],
        )
      : [];
  };
  /** A collection out of the tree (only when nothing is left in it). */
  deleteCollection = async (type: string) =>
    void (await this.call("DELETE", `/${encodeURIComponent(type)}`, undefined, "api/data/types"));
  /** A collection's new name (its key stays); a name taken by another is refused ("taken"). */
  renameCollection = async (type: string, name: string) =>
    void (await this.call("PUT", `/${encodeURIComponent(type)}/name`, { name }, "api/data/types"));
  /** A collection moved under another (`null`: the root). */
  moveCollection = async (type: string, parent: string | null) =>
    void (await this.call(
      "PUT",
      `/${encodeURIComponent(type)}/parent`,
      { parent },
      "api/data/types",
    ));
  /**
   * A record moved to another collection (it keeps its id): the names of its columns with a value that has no place
   * there, kept in its history and back with it. A server of before does not say them.
   */
  moveRow = async (id: string, type: string): Promise<string[]> => {
    const r = await this.call("PUT", `/${encodeURIComponent(id)}/type`, { type }, "api/data/rows");
    const left = isObj(r) ? r.left : undefined;
    return Array.isArray(left) ? left.filter((x) => typeof x === "string") : [];
  };
  /** The app's language, for what the server writes on its own (a notice, the name of something new). */
  setLanguage = async (language: string) =>
    void (await this.call("PUT", "", { language }, "api/data/language", true));
  /** How many times each part of the app was used on this device, by day (D-199). */
  uses = async (days: UseCounts) =>
    void (await this.call("POST", "", { days }, "api/data/uses", true));
  /** The notice of each day of what was left undone (task 331), and a change of its switch or its hour alone. */
  leftNotice = async (change?: LeftNoticeChange): Promise<LeftNotice> => {
    const b = await this.call(change ? "PUT" : "GET", "", change, "api/data/left-notice");
    if (!isObj(b) || typeof b.at !== "string" || typeof b.next !== "number")
      throw new ApiError(502, "bad-answer", "bad-answer");
    return { on: b.on === true, at: b.at, next: b.next, zone: str(b.zone, 80) ?? "" };
  };
  /** Boni's calls (D-127), and a change of some of it. */
  calls = async (change?: CallsChange): Promise<CallSettings> => {
    const b = await this.call(change ? "PUT" : "GET", "", change, "api/data/calls");
    if (!isObj(b) || typeof b.from !== "string" || typeof b.to !== "string")
      throw new ApiError(502, "bad-answer", "bad-answer");
    return {
      on: b.on === true,
      from: b.from,
      to: b.to,
      perDay: typeof b.perDay === "number" ? b.perDay : 1,
      gapMin: typeof b.gapMin === "number" ? b.gapMin : 60,
      zone: str(b.zone, 80) ?? "",
      device: str(b.device, 200) ?? null,
      here: b.here === true,
      reached: b.reached === true,
      could: b.could === true,
    };
  };
  /** Whether Boni may interrupt him and what did not sound (D-171), and a change of one thing of it. */
  intention = async (change?: IntentionChange): Promise<Intention> =>
    parseIntention(await this.call(change ? "PUT" : "GET", "", change, "api/data/intention"));
  /** His answer to what it proposes of one of his situations (D-180). */
  answerHabit = async ({ situation, habit }: HabitCard, yes: boolean): Promise<void> => {
    await this.call("PUT", "", { situation, habit, yes }, "api/data/intention");
  };
  /** His situations (D-127); each change gives them as they are after it. */
  situations = async () => (await this.situationsAt("GET", "")).situations;
  addSituation = (what: SituationSent) => this.situationsAt("POST", "", what);
  /** `now`: he says that it goes on, until an instant or until he ends it, or that it does not. */
  changeSituation = (
    id: string,
    what: Partial<SituationSent> | { now: { on: boolean; until?: number } },
  ) => this.situationsAt("PUT", `/${encodeURIComponent(id)}`, what);
  removeSituation = (id: string) => this.situationsAt("DELETE", `/${encodeURIComponent(id)}`);
  private situationsAt = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: object,
  ) => parseSituations(await this.call(method, path, body, "api/data/situations"));
  /** The places he gave a name to (D-179), as they are after each change. */
  places = async () => (await this.placesAt("GET", "")).places;
  addPlace = (what: { name: string; lat: number; lon: number }) => this.placesAt("POST", "", what);
  renamePlace = (id: string, name: string) =>
    this.placesAt("PUT", `/${encodeURIComponent(id)}`, { name });
  forgetPlace = (id: string) => this.placesAt("DELETE", `/${encodeURIComponent(id)}`);
  private placesAt = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: object,
  ) => parsePlaces(await this.call(method, path, body, "api/data/places"));
  /** Who has a session on the account (D-137), and who still has once that device's is ended. */
  devices = async () => parseDevices(await this.call("GET", "", undefined, "api/data/devices"));
  closeDevice = async (id: string) =>
    parseDevices(
      await this.call("DELETE", `/${encodeURIComponent(id)}`, undefined, "api/data/devices"),
    );
  /** «Cuándo estás libre» (the server's free.ts) for some days of this device's zone, and what it goes by. */
  free = async (q: { from: string; to: string; tz: string }): Promise<FreeTimeView> => {
    const b = await this.call("GET", `?${new URLSearchParams(q)}`, undefined, "api/data/free");
    const p = isObj(b) ? b.prefs : null;
    if (!isObj(b) || typeof b.text !== "string" || !isObj(p) || typeof p.start !== "string")
      throw new ApiError(502, "bad-answer", "bad-answer");
    const texts = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    return {
      text: b.text,
      aside: texts(b.aside),
      prefs: {
        start: p.start,
        end: str(p.end, 5) ?? "",
        days: Array.isArray(p.days) ? p.days.filter((d) => typeof d === "number") : [],
        min: typeof p.min === "number" ? p.min : 0,
        without: texts(p.without),
      },
      calendars: calendarsOf(b),
    };
  };
  /** The calendars there are, his and the outside ones, by the names he sees. */
  calendars = async (tz: string) =>
    calendarsOf(
      await this.call("GET", `?${new URLSearchParams({ tz })}`, undefined, "api/data/free"),
    );
  /** A change of what it goes by, each thing alone. */
  setFree = async (change: Partial<FreePrefs>) =>
    void (await this.call("PUT", "", change, "api/data/free", true));
  // The user's collections as databases (plan PR 19).
  dataTypes = async (): Promise<DataType[]> => {
    const b = await this.call("GET", "", undefined, "api/data/types");
    if (!isObj(b) || !Array.isArray(b.types)) return [];
    const at = Number.isInteger(b.seq) ? { seq: b.seq as number } : {};
    return b.types.map(parseDataType).flatMap((x) => (x ? [{ ...x, ...at }] : []));
  };
  /**
   * Inicio's «Hoy» on the phone: what the calendars hold today in this device's timezone (the server's today.ts);
   * empty with no calendar; `total`, how many there are, the ones it leaves out too (a server before 0.8.136 does not
   * say it). Null from a server older than it.
   */
  today = async (tz: string): Promise<Today | null> => {
    let b: unknown;
    try {
      // `can`: this app knows an event of an external calendar when it comes.
      const q = `?tz=${encodeURIComponent(tz)}&can=external`;
      b = await this.call("GET", q, undefined, "api/data/today");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
    return parseToday(b);
  };
  /**
   * The first rows of a view he saved, for a widget (task 336), in this device's timezone; "same" when nothing of them
   * changed since the answer whose `mark` is `had`.
   */
  viewFirst = async (type: string, view: string, tz: string, had?: string) => {
    const b = await this.call(
      "GET",
      `/${type}/views/${view}?tz=${encodeURIComponent(tz)}${had ? `&had=${queryValue(had)}` : ""}`,
      undefined,
      "api/data/types",
    );
    if (isObj(b) && b.same === true) return "same" as const;
    const got = parseViewFirst(b);
    if (!got) throw new ApiError(502, "bad-answer", "bad-answer");
    return got;
  };
  /** One left undone ticked, or put on today where this device is; the changes it made, for its «Deshacer». */
  changeLeft = async (
    x: Pick<LeftTask, "id" | "day" | "time">,
    to: "done" | "today",
    tz: string,
  ): Promise<number[]> => {
    const what = { id: x.id, day: x.day, time: x.time, to };
    const path = `?tz=${encodeURIComponent(tz)}`;
    const b = await this.call("POST", path, what, "api/data/today");
    const undo = isObj(b) && Array.isArray(b.undo) ? b.undo : [];
    return undo.filter((n): n is number => Number.isInteger(n));
  };
  /**
   * A day of a repeated event changed (`values`, over `was`) or deleted, and those of its series that he says; what it
   * did, for its «Deshacer».
   */
  changeSeries = async (ask: SeriesAsked, tz: string): Promise<SeriesChange> => {
    const path = `?tz=${encodeURIComponent(tz)}`;
    const b = await this.call("POST", path, ask, "api/data/series");
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    const ids = (v: unknown) => list(v).filter((x): x is string => typeof x === "string");
    if (!isObj(b)) throw new ApiError(502, "bad-answer", "bad-answer");
    const undo = list(b.undo).filter((n): n is number => Number.isInteger(n));
    const n = Array.isArray(b.rows) ? b.rows.length : undo.length;
    return { undo, gone: ids(b.gone), made: ids(b.made), n };
  };
  /** A collection's rows, the latest changed first: a part of them, `next` the `after` of the one that follows. */
  dataRows = async (type: string, after?: string) => {
    const b = await this.call(
      "GET",
      `/${encodeURIComponent(type)}/rows${after ? `?after=${encodeURIComponent(after)}` : ""}`,
      undefined,
      "api/data/types",
    );
    const { rows, titles, columns } = rowList(b);
    const ghosts = ghostList(b);
    const total = isObj(b) && typeof b.total === "number" ? b.total : rows.length;
    const next = isObj(b) && typeof b.next === "string" ? b.next : null;
    return {
      rows,
      titles,
      ghosts,
      columns,
      total,
      next,
      version: versionIn(b),
      names: namesIn(b),
    };
  };
  /** What changed in some collections after `since`, a version an answer with their rows said (task 211). */
  dataChanges = async (types: readonly string[], since: number): Promise<RowChanges | null> => {
    const b = await this.call(
      "GET",
      `?since=${since}&types=${types.map(encodeURIComponent).join("%2C")}`,
      undefined,
      "api/data/changes",
      true,
    );
    const version = versionIn(b);
    if (!isObj(b) || version === undefined) return null;
    const by = isObj(b.types) ? Object.entries(b.types) : [];
    const names = namesIn(b);
    return {
      version,
      ...(names === undefined ? {} : { names }),
      ...(typeof b.shown === "string" ? { shown: b.shown } : {}),
      ...(typeof b.looks === "string" ? { looks: b.looks } : {}),
      ...(typeof b.shared === "string" ? { shared: b.shared } : {}),
      ...(isObj(b.touched)
        ? {
            touched: Object.fromEntries(
              Object.entries(b.touched).filter(
                (x): x is [string, number] => typeof x[1] === "number",
              ),
            ),
          }
        : {}),
      full: b.full === true,
      types: Object.fromEntries(
        by.map(([type, c]) => [
          type,
          {
            ...rowList(c),
            gone:
              isObj(c) && Array.isArray(c.gone)
                ? c.gone.filter((x): x is string => typeof x === "string")
                : [],
          },
        ]),
      ),
    };
  };
  /**
   * «Eliminadas» (AU-191): the deleted rows of a collection that keeps them, the automations' (`?deleted=1` on the
   * same read, apps/server/src/http.ts): each with its name and state, never a draft.
   */
  deletedRows = async (type: string) =>
    rowList(
      await this.call(
        "GET",
        `/${encodeURIComponent(type)}/rows?deleted=1`,
        undefined,
        "api/data/types",
      ),
    ).rows;
  private newRow = async (type: string, what: object) =>
    parseRow(
      (
        (await this.call("POST", `/${encodeURIComponent(type)}/rows`, what, "api/data/types")) as {
          row?: unknown;
        }
      )?.row,
    );
  /** The long notes' texts, sent as what changed in them (problem 411). */
  private bodies = bodySender();
  createRow = (type: string, values: Record<string, DataValue>) => this.newRow(type, { values });
  /** What the server does with what was written without network (docs/datos.md §11.6); none of before D7. */
  offlineCan = async (): Promise<string[]> => {
    try {
      const b = await this.call("GET", "?can=1", undefined, "api/data/copy", true);
      return isObj(b) && Array.isArray(b.can) ? b.can.filter((x) => typeof x === "string") : [];
    } catch (e) {
      // A server without that route; with no calendar in the account it says it in another way.
      const none = e instanceof ApiError && (e.status === 404 || e.code === "no-calendar");
      if (none) return [];
      throw e;
    }
  };
  /** A row made on this device, with the id it has here: made once, however many times it is sent (DT-47). */
  makeRow = async (e: Pick<NewRow, "id" | "type" | "values" | "body" | "at" | "sent">) => {
    const { id, type, values, body } = e;
    const sent = sentBefore(e);
    return offeredIn(
      await this.call(
        "POST",
        `/${encodeURIComponent(type)}/rows`,
        // `copy`: a server gone back to one that knows no ids is asked for the duplicate of a row it has not, and refuses
        // it; it would make a row of its own, and another when this one is sent again.
        {
          id,
          copy: id,
          values,
          ...(body ? { body } : {}),
          ...(sent.length ? { sent } : {}),
          ids: versionNames(e),
        },
        "api/data/types",
      ),
    );
  };
  /** A change made without network: joined with what the row is now, and what clashes is not written over (DT-48). */
  offerRow = async (
    id: string,
    w: Pick<RowWrite, "values"> & Partial<Pick<RowWrite, "body" | "was" | "seen" | "ids">>,
    entry: string,
    bodyWas?: readonly string[],
  ) => {
    const { values, body, was, seen, ids } = w;
    const what = {
      offer: true,
      entry,
      values,
      ...(ids ? { ids } : {}),
      ...(was ? { was } : {}),
      ...(seen ? { seen } : {}),
      ...(body !== undefined ? { body, ...(bodyWas ? { bodyWas } : {}) } : {}),
    };
    const b = await this.call("PUT", `/${encodeURIComponent(id)}`, what, "api/data/rows");
    const now = isObj(b) && isObj(b.row) ? b.row : {};
    this.bodies.know(id, typeof now.body === "string" ? now.body : undefined, now.bodyMark);
    return offeredIn(b);
  };
  /** A deletion made without network: not done, and asked in the Bandeja, when somebody changed the row since. */
  dropRow = async (id: string, d: Pick<DropRow, "seen" | "mark" | "own" | "entry">) => {
    const q = new URLSearchParams({ seen: String(d.seen), mark: d.mark, entry: d.entry });
    if (d.own.length) q.set("own", d.own.join(","));
    const b = await this.call(
      "DELETE",
      `/${encodeURIComponent(id)}?${q}`,
      undefined,
      "api/data/rows",
    );
    return { asked: isObj(b) && b.asked === true, back: isObj(b) && b.back === true };
  };
  /** Another row like `copy`, with its values and its text, named `title`. */
  copyRow = (type: string, copy: string, title: string) => this.newRow(type, { copy, title });
  /**
   * `was`: each field's values this device knows it had; the server refuses the write over any other (`changedIn`).
   * `bodyWas`: the same of the text, by their marks (`textChangedIn`); a server before task 245 does not read them.
   */
  updateRow = async (
    id: string,
    values: Record<string, DataValue>,
    body?: string,
    was?: Record<string, DataValue[]>,
    bodyWas?: readonly string[],
    seen?: Record<string, string>,
    ids?: Record<string, string[]>,
  ) => {
    const put = async (text: { body?: string; bodyPart?: BodyPart }) => {
      const what = {
        values,
        ...text,
        ...(ids ? { ids } : {}),
        ...(was ? { was } : {}),
        ...(seen ? { seen } : {}),
        ...(body !== undefined && bodyWas ? { bodyWas } : {}),
      };
      if (text.bodyPart && body !== undefined) wholeTexts.set(what, body);
      const row = (
        (await this.call("PUT", `/${encodeURIComponent(id)}`, what, "api/data/rows")) as {
          row?: unknown;
        }
      )?.row;
      return { row: parseRow(row), mark: isObj(row) ? row.bodyMark : undefined };
    };
    const stale = (e: unknown) => e instanceof ApiError && e.code === "body-changed";
    if (body === undefined) return (await put({})).row;
    try {
      return (await this.bodies.send(id, body, put, stale)).row;
    } catch (e) {
      const text = textChangedIn(e);
      if (text !== null && e instanceof ApiError && isObj(e.body))
        this.bodies.know(id, text, e.body.bodyMark);
      throw e;
    }
  };
  dataRow = async (id: string) => {
    const said = (await this.call(
      "GET",
      `/${encodeURIComponent(id)}`,
      undefined,
      "api/data/rows",
    )) as { row?: unknown; given?: unknown };
    const got = said?.row;
    const row = parseRow(got);
    this.bodies.know(id, row?.body, isObj(got) ? got.bodyMark : undefined);
    if (row && typeof said.given === "number") row.given = said.given;
    return row;
  };
  /** An image of the user's as a data: address a page can paint (its policy takes data:, never blob:); null if not. */
  fileInline = async (sha: string): Promise<string | null> => {
    const b = await this.call(
      "GET",
      `/${encodeURIComponent(sha)}/inline`,
      undefined,
      "api/data/files",
    );
    return isObj(b) &&
      typeof b.mime === "string" &&
      /^image\/[a-z0-9.+-]+$/.test(b.mime) &&
      typeof b.data === "string" &&
      /^[A-Za-z0-9+/]*={0,2}$/.test(b.data)
      ? `data:${b.mime};base64,${b.data}`
      : null;
  };
  /**
   * A file pasted or dropped into a page, kept in Boni: its row; or, with several collections of files and no choice
   * kept yet, the collections to choose from (`into` then names one, and the account keeps it). `rowId`: the one its
   * row will have (`fileSends.ts`); `taken` when it is not this file's.
   */
  addFile = async (
    name: string,
    data: string,
    rowId: string,
    into?: string,
  ): Promise<
    { id: string; name: string } | { choose: { type: string; name: string }[] } | { taken: true }
  > => {
    const r = await this.transport.request("POST", "api/data/files", {
      id: rowId,
      name,
      data,
      ...(into ? { into, remember: true } : {}),
    });
    if (!r.ok) {
      if (r.offline) throw offlineError(r);
      throw new NotConfiguredError("not configured");
    }
    let b: unknown = null;
    try {
      b = r.body ? JSON.parse(r.body) : null;
    } catch {
      b = null;
    }
    if (r.status === 409 && isObj(b) && Array.isArray(b.options))
      return {
        choose: b.options.flatMap((o) =>
          isObj(o) && typeof o.type === "string" && typeof o.name === "string"
            ? [{ type: o.type, name: o.name.slice(0, 80) }]
            : [],
        ),
      };
    if (r.status === 409 && isObj(b) && b.error === "taken") return { taken: true };
    if (r.status < 200 || r.status >= 300) {
      const code = isObj(b) && typeof b.error === "string" ? b.error : `http_${r.status}`;
      throw new ApiError(r.status, code, code);
    }
    if (!isObj(b) || typeof b.id !== "string")
      throw new ApiError(r.status, "bad-answer", "bad-answer");
    return { id: b.id, name: typeof b.name === "string" ? b.name.slice(0, 200) : name };
  };
  /** What points to a row, and the titles of what it points to; `show`: how many of a group, over the first fifty. */
  dataRelated = async (id: string, show: RelatedShow = {}) =>
    parseRelated(
      await this.call(
        "GET",
        `/${encodeURIComponent(id)}/related${Object.keys(show).length ? `?show=${queryValue(showSaid(show))}` : ""}`,
        undefined,
        "api/data/rows",
      ),
    );
  /** The records a mention `[[Título]]` names: by their whole title, at most twenty, with how many there are. */
  dataTitled = async (title: string) =>
    parseTitled(
      await this.call("GET", `?title=${queryValue(title)}`, undefined, "api/data/titled"),
    );
  /** Of the titles a note mentions, what the records that had them are called now (task 341). */
  dataNamed = async (titles: readonly string[]) =>
    parseNamed(await this.call("POST", "", { titles }, "api/data/named"));
  /**
   * What «Buscar» (Ctrl+K) finds by the words typed among the records and pages (task 169), and in his external
   * calendars, whose days are those of this device's timezone.
   */
  dataSearch = async (q: string, tz: string) => {
    const path = `?q=${queryValue(q)}&tz=${encodeURIComponent(tz)}`;
    const b = await this.call("GET", path, undefined, "api/data/search");
    return { rows: parseFound(b), ...parseOutside(b) };
  };
  /** `entry`: the name of this deletion, for the server to know it if it comes late (D-119). */
  deleteRow = async (id: string, entry?: string) => {
    const q = entry ? `?entry=${encodeURIComponent(entry)}` : "";
    await this.call("DELETE", `/${encodeURIComponent(id)}${q}`, undefined, "api/data/rows");
  };
  /** `collection`: the name of its collection, when that was deleted too and came back with it (task 244). */
  /** `over`: the name of the deletion it takes back, which may still be on its way. */
  restoreRow = async (id: string, over?: string): Promise<{ collection?: string } | undefined> => {
    const what = over ? { over } : {};
    const r = await this.call("POST", `/${encodeURIComponent(id)}/restore`, what, "api/data/rows");
    return isObj(r) && typeof r.collection === "string" ? { collection: r.collection } : {};
  };
  /** A part of a collection with its own level: added (no id), changed or removed. */
  saveRule = async (
    type: string,
    rule: { id?: string; filter: DatabaseFilter[]; level: AiLevel },
    unlock = false,
  ) => {
    const body = { filter: rule.filter, level: rule.level, ...(unlock ? { unlock: true } : {}) };
    if (rule.id) await this.call("PUT", `/${encodeURIComponent(rule.id)}`, body, "api/data/rules");
    else await this.call("POST", `/${encodeURIComponent(type)}/rules`, body, "api/data/types");
  };
  removeRule = async (id: string, unlock = false) =>
    void (await this.call(
      "DELETE",
      `/${encodeURIComponent(id)}`,
      unlock ? { unlock: true } : undefined,
      "api/data/rules",
    ));
  /**
   * How a collection's rows open: properties unfolded or not, and those hidden one by one. Its views, all of them, go
   * with the ones they were made from (`was`); the answer is the views there are now, another tab's too.
   */
  setRowUi = async (
    type: string,
    patch: {
      open?: boolean;
      hidden?: string[];
      related?: boolean;
      folded?: string[];
      widths?: Record<string, number>;
      views?: SavedView[];
      was?: SavedView[];
    },
  ): Promise<SavedView[]> => {
    const r = await this.call(
      "PUT",
      `/${encodeURIComponent(type)}/row-ui`,
      patch,
      "api/data/types",
    );
    return savedViewsOf(isObj(r) ? r.views : undefined);
  };
  /** The views he built (docs/vistas.md); a server from before has none. */
  ownViews = async (): Promise<OwnView[]> => {
    const b = await this.call("GET", "", undefined, "api/views");
    return isObj(b) && Array.isArray(b.views) ? b.views.flatMap((x) => parseOwnView(x) ?? []) : [];
  };
  /** One saved, changed or put in a collection: it as it is now, and the tab it has there. */
  private ownView = async (method: "POST" | "PUT", path: string, input: unknown) => {
    const b = await this.call(method, path, input, "api/views");
    const view = isObj(b) ? parseOwnView(b.view) : null;
    if (!isObj(b) || !view) throw new ApiError(0, "bad-answer", "bad-answer");
    const [tab] = savedViewsOf([b.tab]);
    return { view, ...(tab ? { tab } : {}) };
  };
  /** `instead`: the view its place had («Solo aquí»); `from`, the one it is made from. With no place, only the view is made. */
  saveOwnView = (
    input: { id: string; name: string; spec: OwnViewSpec } & (
      | (OwnPlace & { instead?: string; from?: string })
      | { madeFor: string; from: string }
    ),
  ) => this.ownView("POST", "", input);
  /** What a view's calculations give for the values of some rows, worked out in the server's code box. */
  ownCalcs = async (calcs: string[], rows: Record<string, unknown>[], tz: string, lang: string) =>
    (await this.call("POST", "/calc", { calcs, rows, tz, lang }, "api/views")) as {
      values: CalcValue[][];
      failed: CalcFailed[];
    };
  ownViewDetail = async (id: string): Promise<OwnViewDetail> => {
    const got = parseOwnDetail(
      await this.call("GET", `/${encodeURIComponent(id)}`, undefined, "api/views"),
    );
    if (!got) throw new ApiError(0, "bad-answer", "bad-answer");
    return got;
  };
  /** To the Papelera; `base`, the version he saw. */
  removeOwnView = async (id: string, base: number) =>
    void (await this.call(
      "DELETE",
      `/${encodeURIComponent(id)}?base=${base}`,
      undefined,
      "api/views",
    ));
  restoreOwnView = async (id: string): Promise<OwnView> =>
    (await this.ownView("POST", `/${encodeURIComponent(id)}/restore`, {})).view;
  /** `base`: the version it was changed from; refused as «stale» when it is another by now. */
  changeOwnView = (
    id: string,
    input: { name?: string; spec?: OwnViewSpec; base: number } & Partial<OwnPlace>,
  ) => this.ownView("PUT", `/${encodeURIComponent(id)}`, input);
  placeOwnView = (id: string, input: OwnPlace) =>
    this.ownView("POST", `/${encodeURIComponent(id)}/tab`, input);
  /** How much the models may see of a collection; `unlock` lowers a private one (its own page only). */
  setProtection = async (type: string, level: AiLevel | null, unlock = false) =>
    void (await this.call(
      "PUT",
      `/${encodeURIComponent(type)}/protection`,
      { level, ...(unlock ? { unlock: true } : {}) },
      "api/data/types",
    ));
  extensions = async (): Promise<ExtensionView[]> => {
    const b = await this.call("GET", "extensions");
    return isObj(b) && Array.isArray(b.extensions)
      ? b.extensions.map(parseExtension).filter((x): x is ExtensionView => !!x)
      : [];
  };
  setExtension = async (id: string, enabled: boolean) =>
    void (await this.call("PUT", `extensions/${encodeURIComponent(id)}`, { enabled }));
  extensionProposals = async (): Promise<ProposalView[]> => {
    const b = await this.call("GET", "extensions/proposals");
    return isObj(b) && Array.isArray(b.proposals)
      ? b.proposals.map(parseProposal).filter((x): x is ProposalView => !!x)
      : [];
  };
  /** The owner's decision on a proposed version, or going back to the one before (a personal device). */
  decideExtension = async (id: string, action: "activate" | "reject" | "revert") =>
    void (await this.call("POST", `extensions/${encodeURIComponent(id)}/${action}`, {}));
  setVisibility = async (id: string, level: AiLevel | null) =>
    void (await this.call("PUT", `visibility/${encodeURIComponent(id)}`, { level }));
  /**
   * The level of all those with none of their own; `opens`, the server's word for the ones it opens, once he has read how
   * many. What it gives takes it back.
   */
  async setVisibilityForAll(level: AiLevel, opens?: string): Promise<LevelForAll | null> {
    const r = await this.call("PUT", "visibility", { level, ...(opens ? { opens } : {}) });
    const was = isObj(r) ? oneLevel(r.was) : undefined;
    const back = isObj(r) ? str(r.back, 80) : undefined;
    return was ? { level: was, ...(back ? { opens: back } : {}) } : null;
  }
  /** Who reaches each collection, by its id. */
  async access(): Promise<ReadonlyMap<string, Reached[]>> {
    const b = await this.call("GET", "access");
    const list = isObj(b) && Array.isArray(b.types) ? b.types : [];
    return new Map(list.filter(isObj).map((t) => [String(t.id), parseReached(t.actors)]));
  }
  /** Whether his automations may ask a web, and the sites each may (IN-13); `on` changes it. */
  async webs(on?: boolean): Promise<WebsState> {
    const b = await this.call(
      on === undefined ? "GET" : "PUT",
      "webs",
      on === undefined ? undefined : { on },
    );
    return this.websOf(b);
  }
  /** A key kept, or changed, by the id it was made with here; what there is after (IN-30). */
  keepWebKey = async (id: string, key: SentKey): Promise<WebsState> =>
    this.websOf(await this.call("PUT", `webs/keys/${encodeURIComponent(id)}`, key));
  forgetWebKey = async (id: string): Promise<WebsState> =>
    this.websOf(await this.call("DELETE", `webs/keys/${encodeURIComponent(id)}`));
  private websOf(b: unknown): WebsState {
    if (!isObj(b) || typeof b.on !== "boolean") throw new ApiError(502, "bad-answer", "bad-answer");
    const askers = (Array.isArray(b.askers) ? b.askers : []).filter(isObj).flatMap((a) => {
      const [id, name] = [str(a.id, 80), str(a.name, 200)];
      const hosts = (Array.isArray(a.hosts) ? a.hosts : []).flatMap((h) => str(h, 253) ?? []);
      return id && hosts.length ? [{ id, name: name ?? "", hosts }] : [];
    });
    return { on: b.on, askers, kept: parseConnections(b) };
  }
  /** Whether the conversation may search the internet, today's searches and their cost (D-121); `on` changes it. */
  async search(on?: boolean): Promise<SearchState> {
    const b = await this.call(
      on === undefined ? "GET" : "PUT",
      "search",
      on === undefined ? undefined : { on },
    );
    if (!isObj(b) || typeof b.on !== "boolean") throw new ApiError(502, "bad-answer", "bad-answer");
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
    return {
      on: b.on,
      key: b.key === true,
      today: n(b.today),
      max: n(b.max),
      eur: n(b.eur),
      ...(isObj(b.pages) && { pages: { today: n(b.pages.today), max: n(b.pages.max) } }),
    };
  }
  setAccess = async (id: string, actor: string, level: AccessLevel | null) =>
    void (await this.call("PUT", `access/${encodeURIComponent(id)}`, { actor, level }));
  /** A part of what one of them reaches there; the answer is who reaches the collection now. */
  async setAccessPart(id: string, actor: string, part: AccessPartEdit): Promise<Reached[]> {
    const b = await this.call("PUT", `access/${encodeURIComponent(id)}`, { actor, part });
    return parseReached(isObj(b) ? b.actors : null);
  }

  /** What Boni records by itself (docs/datos.md §6.5): his series, and each change, which answers the series after it. */
  recorded = async () => parseRecorded(await this.call("GET", "", undefined, "api/observations"));
  private oneSeries = async (method: "POST" | "PUT" | "DELETE", path: string, body?: unknown) => {
    const s = parseSeries(await this.call(method, path, body, "api/observations"));
    if (!s) throw new ApiError(500, "bad-answer", "bad-answer");
    return s;
  };
  recordHere = (series: string) => this.oneSeries("POST", "", { series });
  setSeries = (
    id: string,
    patch: { on?: false; ai?: "visible" | "restricted"; keepMonths?: number | null },
  ) => this.oneSeries("PUT", `/${encodeURIComponent(id)}`, patch);
  /** How much of a series a stretch has, and the named places with a stay in it: null from a server that asks of none. */
  async recordedIn(
    id: string,
    from: number,
    to: number,
  ): Promise<{ rows: number; places: { id: string; name: string }[] | null }> {
    const path = `/${encodeURIComponent(id)}/count?from=${from}&to=${to}`;
    const b = await this.call("GET", path, undefined, "api/observations", true);
    const rows = isObj(b) && typeof b.rows === "number" ? b.rows : 0;
    const places = isObj(b) && Array.isArray(b.places) ? b.places.filter(isObj) : null;
    return {
      rows,
      places:
        places?.flatMap((p) =>
          typeof p.id === "string" ? { id: p.id, name: str(p.name, 200) ?? "" } : [],
        ) ?? null,
    };
  }
  /** `places`: those he says are forgotten with it, where he was asked. */
  cutSeries = (id: string, from: number, to: number, places?: string[]) =>
    this.oneSeries("POST", `/${encodeURIComponent(id)}/cuts`, {
      from,
      to,
      ...(places ? { places } : {}),
    });
  restoreCut = (cut: number) => this.oneSeries("POST", `/cuts/${cut}/restore`);
  purgeCut = (cut: number) => this.oneSeries("DELETE", `/cuts/${cut}`);
  async runDetail(id: string): Promise<RunDetail | null> {
    const b = await this.call("GET", `runs/${encodeURIComponent(id)}`);
    if (!isObj(b) || !Array.isArray(b.steps)) return null;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const list = <T>(v: unknown, of: (x: Record<string, unknown>) => T): T[] =>
      Array.isArray(v) ? v.filter(isObj).slice(0, 200).map(of) : [];
    return {
      id: str(b.id, 80) ?? id,
      status: str(b.status, 80) ?? "",
      origin: str(b.origin, 40) ?? "",
      started: num(b.started),
      finished: typeof b.finished === "number" ? b.finished : null,
      request: typeof b.request === "string" ? b.request.slice(0, 4000) : null,
      flow: str(b.flow, 80),
      flowVersion: typeof b.flowVersion === "number" ? b.flowVersion : null,
      inputs: strs(b.inputs).slice(0, 40),
      steps: b.steps.filter(isObj).map((x) => ({
        id: str(x.id, 40) ?? "",
        op: str(x.op, 20) ?? "",
        title: str(x.title, 80),
        what: str(x.what, 60) ?? "",
        args: isObj(x.args)
          ? Object.entries(x.args)
              .map(([k, v]) => `${k}: ${exprText(v)}`)
              .join(", ")
              .slice(0, 600)
          : "",
        decision: str(x.decision, 20),
        rule: str(x.rule, 10),
        error: str(x.error, 80),
        deps: strs(x.deps).slice(0, 40),
        uses: strs(x.uses).slice(0, 40),
        answers: strs(x.answers).map((a) => a.slice(0, 4000)),
        calls: typeof x.calls === "number" ? x.calls : 0,
        cost: typeof x.cost === "number" && Number.isFinite(x.cost) ? x.cost : 0,
        output: x.output ?? null,
        said: isObj(x.args)
          ? Object.values(x.args).flatMap((v) =>
              isObj(v) && typeof v.quote === "string" ? [`«${v.quote.slice(0, 120)}»`] : [],
            )
          : [],
      })),
      read: list(b.read, (x) => ({
        collection: str(x.collection, 80) ?? "",
        type: str(x.type, 80) ?? "",
        titles: strs(x.titles).map((y) => y.slice(0, 80)),
        n: num(x.n),
      })),
      changes: list(b.changes, (x) => ({
        action: str(x.action, 20) ?? "",
        title: str(x.title, 80) ?? "",
        collection: str(x.collection, 80) ?? "",
        type: str(x.type, 80) ?? "",
        undone: x.undone === true,
      })),
      proposals: list(b.proposals, (x) => ({
        id: str(x.id, 80) ?? undefined,
        title: str(x.title, 120) ?? "",
        status: str(x.status, 20) ?? "",
        type: str(x.type, 80),
        created: typeof x.created === "number" ? x.created : undefined,
        decided: typeof x.decided === "number" ? x.decided : null,
        rows: namedValues(x.rows),
        step: str(x.step, 40),
        record: recordViewOf(x.record),
      })),
      input: isObj(b.input)
        ? {
            id: str(b.input.id, 80) ?? "",
            title: str(b.input.title, 120) ?? "",
            collection: str(b.input.collection, 80) ?? "",
            type: str(b.input.type, 80) ?? "",
            fields: namedValues(b.input.fields),
          }
        : null,
      told: list(b.told, (x) => ({ step: str(x.step, 40) ?? "", n: num(x.n) })).filter(
        (x) => x.step && x.n > 0,
      ),
      owner: typeof b.owner === "string" && MAP_ID.test(b.owner) ? b.owner : null,
      decisions: list(b.decisions, (x) => ({
        area: str(x.area, 40) ?? "",
        p: num(x.p),
        outcome: str(x.outcome, 20) ?? "",
        result: str(x.result, 20),
      })),
      models: list(b.models, (x) => {
        const instead = parseInstead(x.instead);
        return {
          role: str(x.role, 40) ?? "",
          provider: str(x.provider, 40) ?? "",
          model: str(x.model, 80) ?? "",
          input: num(x.input),
          output: num(x.output),
          cost: typeof x.cost === "number" && Number.isFinite(x.cost) ? x.cost : null,
          at: num(x.at),
          ...(instead ? { instead } : {}),
        };
      }),
    };
  }
  /** «¿De dónde viene?» of a record (docs/sistema.md §4.4): who made it, and the run that proposed it. */
  async origin(id: string): Promise<Origin | null> {
    const b = await this.call("GET", `origin/${encodeURIComponent(id)}`);
    return parseOrigin(b);
  }
  private mailOf = (b: unknown) => (isObj(b) ? parseMail(b.mail) : null);
  mail = async () => this.mailOf(await this.call("GET", "", undefined, "api/mail"));
  saveMail = async (input: MailInput) => this.mailOf(await this.call("PUT", "", input, "api/mail"));
  checkMail = async () => this.mailOf(await this.call("POST", "/check", {}, "api/mail"));
  /**
   * A mail's tasks proposed now (task 30), or again (task 54): how many were made, waited already, were taken, or
   * are a question first (task 253; an older server says none).
   */
  proposeFromMail = async (id: string, again = false) => {
    const b = (await this.call(
      "POST",
      "/propose",
      { id, ...(again ? { again } : {}) },
      "api/mail",
    )) as {
      proposals?: unknown;
      already?: unknown;
      decided?: unknown;
      asks?: unknown;
    };
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return {
      n: num(b.proposals),
      already: num(b.already),
      decided: num(b.decided),
      asks: num(b.asks),
    };
  };
  /** Reads the mail of the last `days` days again; how many mails and withdrawn proposals. */
  rereadMail = async (days: number) => {
    const b = await this.call("POST", "/reread", { days }, "api/mail");
    return {
      mails: isObj(b) && typeof b.mails === "number" ? b.mails : 0,
      withdrawn: isObj(b) && typeof b.withdrawn === "number" ? b.withdrawn : 0,
    };
  };
  /** «Ajustes → Bancos» (core/banks.ts reads what it answers). `quiet`: asked by the screen itself while it waits. */
  banks = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    quiet = false,
  ) => this.call(method, path, body, "api/agent/banks", quiet);
  forgetMail = async () => void (await this.call("POST", "/forget", {}, "api/mail"));
  /** Where a mail of the collection opens in its webmail (task 68): Gmail's own address of it, or null. */
  /** «Preparar respuesta» on a mail (D-146): from what he says there, a card that waits; nothing is left nor sent. */
  prepareReply = async (mail: string, say: string) =>
    parseTurn(await this.call("POST", "replies", { mail, say }));
  mailWebmail = async (id: string): Promise<string | null> => {
    const b = await this.call("GET", `/webmail/${encodeURIComponent(id)}`, undefined, "api/mail");
    const url = isObj(b) && typeof b.url === "string" ? b.url : null;
    return url && /^https:\/\/mail\.google\.com\//.test(url) ? url : null;
  };
  private guideOf = (b: unknown) => (isObj(b) ? parseGuide(b.guide) : null);
  reviewMail = async () => this.mailOf(await this.call("POST", "/review", {}, "api/mail"));
  /** The owner's answer to the reviewer's suggestion: yes, no, or `changed` (he writes it in his own words). */
  answerSuggestion = async (id: string, accept: boolean, changed = false) => {
    const b = await this.call(
      "POST",
      "/suggestion",
      { id, accept, ...(changed ? { changed: true } : {}) },
      "api/mail",
    );
    return {
      guide: isObj(b) ? parseGuide(b.guide) : null,
      mail: isObj(b) ? parseMail(b.mail) : null,
    };
  };
  mailGuide = async () => this.guideOf(await this.call("GET", "/guide", undefined, "api/mail"));
  /** «Autenticación» (AU-250): the servers his last mails were checked by, and the one he trusts. */
  mailAuthserv = async () =>
    parseAuthserv(await this.call("GET", "/authserv", undefined, "api/mail"));
  setMailAuthserv = async (id: string | null) =>
    parseAuthserv(await this.call("PUT", "/authserv", { id }, "api/mail"));
  /** The server's own update (A-51): what is running, what is published, how the last one went. Asked every few
   * seconds while one goes on, so with no line at the top. */
  serverUpdate = async () =>
    parseServerUpdate(await this.call("GET", "", undefined, "api/data/server", true));
  /** The server's own measures (A-56): it reads its store for some seconds before it answers. */
  serverMeasures = async (): Promise<ServerMeasuresView> => {
    const b = await this.call("GET", "/measures", undefined, "api/data/server");
    if (!isObj(b) || !isObj(b.size) || !isObj(b.turns))
      throw new ApiError(0, "bad-answer", "bad-answer");
    return b as unknown as ServerMeasuresView;
  };
  lookServerUpdate = async () => void (await this.call("POST", "/look", {}, "api/data/server"));
  installServer = async (version: string, commit: string, code: string): Promise<string> => {
    const b = await this.call("POST", "/install", { version, commit, code }, "api/data/server");
    return isObj(b) && typeof b.id === "string" ? b.id : "";
  };
  saveMailGuide = async (input: {
    instructions?: string;
    rules?: Omit<MailRule, "id">[] | MailRule[];
    keepExamples?: string[];
  }) => this.guideOf(await this.call("PUT", "/guide", input, "api/mail"));
  async undo(id: string): Promise<number> {
    const b = await this.call("POST", `runs/${encodeURIComponent(id)}/undo`);
    return isObj(b) && typeof b.undone === "number" ? b.undone : 0;
  }
  /** What a turn did that can be taken back, a record each («Elegir», D-195). */
  async turnDid(id: string): Promise<TurnDid> {
    const b = await this.call("GET", `runs/${encodeURIComponent(id)}/did`);
    const all = isObj(b) && Array.isArray(b.changes) ? b.changes.filter(isObj) : [];
    return {
      changes: all.flatMap((x) => {
        const action = oneOf(RUN_ACTIONS, x.action);
        const row = str(x.id, 80);
        return row && action
          ? [{ id: row, action, title: str(x.title) ?? "", collection: str(x.collection) ?? "" }]
          : [];
      }),
      more: isObj(b) && typeof b.more === "number" ? b.more : 0,
      later: isObj(b) && typeof b.later === "number" ? b.later : 0,
    };
  }
  /** What it did to these records alone taken back: how many changes, and what is left of the turn to undo. */
  async undoSome(
    id: string,
    ids: string[],
  ): Promise<{ undone: number; several: boolean; changed: boolean }> {
    const b = await this.call("POST", `runs/${encodeURIComponent(id)}/undo-some`, { ids });
    return {
      undone: isObj(b) && typeof b.undone === "number" ? b.undone : 0,
      several: isObj(b) && b.several === true,
      changed: !isObj(b) || b.changed !== false,
    };
  }
}
