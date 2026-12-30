import { existsSync, mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import {
  Agent,
  type AskAnswer,
  closedToModels,
  codeLabel,
  conversation,
  conversationByKey,
  conversationFor,
  createConversation,
  DEFAULT_MODELS,
  endCutTurns,
  ensureSystemTypes,
  findTalk,
  KIND_OF_ROLE,
  type LiveEvent,
  leaf,
  listConversations,
  type ModelProvider,
  markCorrected,
  NOT_LET,
  plain,
  ROLES,
  type Role,
  runnableNames,
  SEARCH_LIMITS,
  SEARCH_TOOL,
  ToolError,
  type ToolRegistry,
  type Trust,
  talkSince,
  turnByRun,
  turnOfRun,
  turnSent,
  turnViews,
  undecidedBy,
  updateConversation,
  type Val,
} from "@boni/agent";
import { type Box, type Cell, RUN_TEXT_MAX, type StepError } from "@boni/automations";
import { dayToIso, todayIn } from "@boni/calendar";
import { type Label, label } from "@boni/entities";
import { languageOf, openUserStore, type StoreOptions, type UserStore } from "@boni/store";
import { type Around, accessList, setAccess } from "./accessList.ts";
import type { AccountService } from "./accountActions.ts";
import { areasView, setAuto } from "./accuracy.ts";
import { serverRegistry } from "./actions.ts";
import { aloneRuns, measure } from "./autoAccept.ts";
import { runRowOf } from "./automations/acceptRunName.ts";
import { reviewAfterAnswer } from "./automations/agentReview.ts";
import {
  acceptAutomationProposal,
  automationProposalView,
  checkProposal,
  isAutomationProposal,
  saveTurnAsAutomation,
} from "./automations/assistant.ts";
import {
  askedRun,
  mayAnswerHere,
  ranBy,
  startedInTheWay,
  startedUndoable,
  turnAskAnswered,
  turnAutomations,
  undoStarted,
} from "./automations/assistantRuns.ts";
import { refusalCode } from "./automations/boni.ts";
import { sandboxBox } from "./automations/box.ts";
import {
  automatedChatView,
  chatAskAnswered,
  chatCardAnswered,
  chatIsAutomation,
  chatTurn,
} from "./automations/chatTurn.ts";
import { convertFlow, convertFlows, copyBeforeRuns } from "./automations/convert.ts";
import { repairConvertedLists } from "./automations/convertedLists.ts";
import { deleteChat, restoreChat } from "./automations/deletedChats.ts";
import { pruneAllRuns } from "./automations/keep.ts";
import {
  acceptedReader,
  learnAnswer,
  learnedCells,
  learningNotices,
  unlearnAnswer,
} from "./automations/learning.ts";
import { ACCEPT_RUN, type RunsService, triggerMail } from "./automations/proposal.ts";
import { instructionsNotices } from "./automations/review.ts";
import {
  type AskGiven,
  answerAsk,
  askGivenOf,
  interruptRuns,
  onRunEvent,
  type RunEvent,
  startRun,
  tellLearned,
} from "./automations/runs.ts";
import { turnEngineFor, turnEngineOn } from "./automations/turn.ts";
import {
  askPlace,
  mayAnswer,
  mayDismissNotice,
  type NoticeMore,
  noticePlace,
  noticeText,
  onPeople,
} from "./automations/waits.ts";
import { setWebsOn, websView } from "./automations/web.ts";
import { leaving } from "./automations/words.ts";
import { pressButton } from "./buttons.ts";
import { type ClashesService, isClash, offerClashes, onClash } from "./clashes.ts";
import type { MailService } from "./connectorActions.ts";
import { setProtection } from "./data.ts";
import { ensurePresets, installed, setEnabled } from "./extensions.ts";
import type { ExternalItem } from "./externalItems.ts";
import { FAILURES, type FailuresService } from "./failureActions.ts";
import { failureFacts } from "./failures.ts";
import { filesService, imageOf } from "./fileActions.ts";
import { type FlowsService, runFacts } from "./flowActions.ts";
import { flowMap, mapOwnerOf } from "./flowMap.ts";
import {
  checkFlow,
  createFlow,
  drawnRun,
  flowCatalog,
  flowProposalView,
  flowsView,
  flowView,
  keepDraft,
  MAIL_FLOW,
  originOf,
  REVIEW_FLOW,
  revertFlow,
  saveUserFlow,
  type TestView,
  testFacts,
  testView,
  triggerNames,
  WHOLE_FLOW_ONLY,
} from "./flows.ts";
import type { Runner } from "./functions.ts";
import { Health, watched } from "./health.ts";
import type { InboxService } from "./inboxActions.ts";
import {
  ASSISTANT_RUN,
  type CardState,
  type InboxCard,
  type InboxContext,
  inboxCard,
  inboxContext,
  judgeTime,
  recheckOnAccept,
  rejectedSince,
  stateNow,
  timeOnAccept,
} from "./inboxCard.ts";
import {
  FOLLOW,
  type InvitationsService,
  type MailsKnown,
  stillThere,
} from "./invitationEvents.ts";
import { learningOn, setLearning } from "./learning.ts";
import type { Mails } from "./mail.ts";
import { mailOfRun } from "./mailReview.ts";
import { type AccountModels, type PlannerChoice, serveModels } from "./models.ts";
import type { Dated } from "./observations/timeline.ts";
import { originFacts, pendingFacts, recordOrigin } from "./origin.ts";
import { type ChatEdit, chatTurnOf, chatView, createChat, updateChat } from "./pageChat.ts";
import { acceptEdits, intoOf, linkOf, mergeInto, partOf } from "./proposalEdits.ts";
import { activate, previousVersion, proposals, reject, revert } from "./proposals.ts";
import { acceptProblem } from "./proposalTimes.ts";
import { bodyOf, send } from "./reply.ts";
import {
  mailWhat,
  proposalsByRun,
  type RunInfo,
  type RunMark,
  runInfo,
  runMark,
  withTouched,
} from "./runInfo.ts";
import { keep as keepForRun, keptInTheWay, undoable, undoKept } from "./runUndo.ts";
import {
  blockFigures,
  fileOnScreen,
  MAX_POINTED,
  type PointedRef,
  pageRead,
  pageScreen,
  pointedRef,
  type SavedChart,
  screenOf,
  screenRefs,
} from "./screen.ts";
import { openStream } from "./streams.ts";
import type { LeftItem } from "./today.ts";
import { purged } from "./trash.ts";
import type { TurnsService } from "./turnActions.ts";
import { countSearch, searchesLeft, searchOn, searchView, setSearchOn } from "./webSearch.ts";

/**
 * The conversation API (docs/nucleo.md, 7; plan PR 11), on the tailnet entry only. Each account has
 * its own store (`users/<id>.db` next to system.db) and its own agent. The device's trust level
 * (identity) is the turn's origin: a confirmation only counts from a personal device. Without a
 * model provider configured the agent is off and every route answers 503 { error: "agent-off" }, but the Bandeja's
 * for what a run of an automation put there by code (`OFF_ROUTES`, F15 S2): its proposal and its «Preguntar».
 *
 *   POST /api/agent/turn     { text, conversation?, live?, screen? } -> TurnResult (replies, pending, proposals,
 *                            notices); `screen`: what is on the app's screen, by reference (screen.ts, F9)
 *                            `conversation`: one of the list's (else the device's own, as before the list);
 *                            `live`: an id the device made, to watch the turn as it runs (GET .../live/:id)
 *                            `corrects`: the run of an earlier turn of that conversation whose message the owner
 *                            edited (docs/conversacion.md §3.1): taken back first (409 cannot-undo: nothing done;
 *                            409 corrected: it was already, on another device)
 *   POST /api/agent/answer   { run, ask, choice | text | words | record, live? } (`words`: «Otra…», the
 *                            question ends and they are the next turn; `record`: a row made with «Nueva…»)
 *   POST /api/agent/confirm  { run, confirmation, live?, query? } (query: a search's phrase as he left it on its card)
 *   POST /api/agent/decline  { run, confirmation }
 *   GET  /api/agent/proposals                -> { proposals } pending, with the view painted by the code
 *   GET  /api/agent/requests                 -> { requests } questions from background work waiting for the owner
 *                                               (the panel of requests; expired ones end first)
 *   POST /api/agent/requests/:id/answer      { choice | text } -> TurnResult (the run goes on, as background work)
 *   POST /api/agent/requests/:id/dismiss     put away unanswered: its run ends having done nothing more
 *   POST /api/agent/proposals/:id/accept     { edits?: { title?, collection?, values?, done? } } the owner's corrections, kept
 *   POST /api/agent/proposals/:id/reject
 *   POST /api/agent/proposals/:id/restore    { run? } a decision taken back («Deshacer»): the proposal waits again;
 *                                               an accepted one once its run is undone (a personal device)
 *   GET  /api/agent/decisions                -> { areas, learning, cells, mayDecide } how right Boni's decisions are, per area and
 *                                               level of confidence, and whether each area acts alone («Solo») and has
 *                                               earned it; and the automations' cells with their counts (AU-209)
 *   PUT  /api/agent/decisions/:area          { auto } «Solo» on or off for an area (a personal device; on only when earned)
 *   GET  /api/agent/runs                     -> { runs } the latest, for the log, each with what it was and
 *                                               what came of it (runInfo.ts), and `autoAccept`: how often
 *                                               Boni would have accepted alone, and been right (autoAccept.ts)
 *   GET  /api/agent/runs/:id                 -> RunDetail: the request and each step (a personal device only)
 *   GET  /api/agent/origin/:id               -> Origin: who made a record and from what, the run that proposed it
 *                                               («¿De dónde viene?», origin.ts; a personal device only)
 *   POST /api/agent/runs/:id/undo            -> { undone } every operation of that run
 *   POST /api/agent/runs/:id/automation      { name } -> { automation } «Guardar como automatización»: the turn's
 *                                               plan as a draft, its «Sí» lowered (AU-143; a personal device)
 *   GET  /api/agent/conversations            -> { conversations } the owner's conversations, the latest first;
 *                            ?find= -> { found: [{ conversation, title, last, turn, run, mine, line }], more } those
 *                            where it was said, with the line (`findTalk`)
 *                            ?since=&open=&turns= -> { version, conversations?, turns?, part?, gone? } what changed (`talkNews`)
 *   POST /api/agent/conversations            { title?, first? } -> { conversation } a new one; `first`: the id of the
 *                                            message it is made for, asked twice with it, it is the same one
 *   GET  /api/agent/conversations/:id        -> { conversation, version, turns } its turns as the devices show them
 *   PUT  /api/agent/conversations/:id        { title?, model?, pinned? } -> { conversation } (model: one of
 *                                               /planners; pinned: on top of the list, on every device)
 *   DELETE /api/agent/conversations/:id      to the trash, with its turns
 *   POST /api/agent/conversations/:id/restore back from it, with them
 *   GET  /api/agent/planners                 -> { planners } the models a conversation may plan with
 *   GET  /api/agent/live/:id?after=n         -> { events, done } what a turn did since event n, while it runs
 *   POST /api/agent/live/:id/stop            -> { stopping } «Parar»: before its next step, or where it waits
 *   GET  /api/agent/events                   -> Server-Sent Events: "notify" ({ text, integrity }), "proposals",
 *                                               "requests"…; open with the models off too (the desktop app's notices)
 *   GET  /api/agent/visibility               -> { types: [{ id, name, level, count }] } what the models may see
 *   PUT  /api/agent/visibility/:type         { level: visible | opaque | hidden } (a personal device only)
 *   GET  /api/agent/access                   -> { types: [{ id, actors }] } who reaches each collection (accessList.ts)
 *   PUT  /api/agent/access/:type             { actor, level | null } -> { id, actors } (a personal device only)
 *   GET  /api/agent/webs                     -> { on, askers: [{ id, name, hosts }] } the automations that ask a web (IN-13)
 *   PUT  /api/agent/webs                     { on } -> the same (a personal device only)
 *   GET  /api/agent/search                   -> { on, key, today, max, eur } whether the conversation may search the
 *                                               internet, today's questions and their cost (D-121)
 *   PUT  /api/agent/search                   { on } -> the same (a personal device only)
 *   GET  /api/agent/extensions               -> { extensions: [{ id, name, description, version, preset, enabled, needs, … }] }
 *   PUT  /api/agent/extensions/:id           { enabled } (a personal device only; off, the extension does nothing)
 *   GET  /api/agent/extensions/proposals     -> { proposals: [card] } versions proposed through the MCP (personal only)
 *   POST /api/agent/extensions/:id/activate  the proposed version becomes the active one (the owner, a personal device)
 *   POST /api/agent/extensions/:id/reject    the proposal goes away
 *   POST /api/agent/extensions/:id/revert    back to the version before the active one (and forward again)
 */

export interface Providers {
  planner: ModelProvider;
  reader: ModelProvider;
  /** The `decider` role (Jev): the mail's choices; optional (the reader decides without it). */
  decider?: ModelProvider;
  /** The reviewer's own model (Modelos); without it, the reader's. */
  reviewer?: ModelProvider;
}

/**
 * The models of an agent built with the models off (F15 S2): every call refuses, so only what needs no model goes on
 * (the Bandeja's routes of `OFF_ROUTES`: accepting or rejecting a run's proposal, through the policy as ever).
 */
const OFF_MODEL: ModelProvider = {
  id: "off",
  privacy: "local",
  complete: () => Promise.reject(new Error("agent-off")),
};
const OFF_PROVIDERS: Providers = { planner: OFF_MODEL, reader: OFF_MODEL };

/** What a connected device gets as it happens; false when its session is over and it got nothing. */
type Listener = (event: string, data: unknown) => unknown;

export interface AgentHostOptions {
  /** Where the users' stores live (`users/` in it); null: no agent. */
  dataDir: string | null;
  providers: Providers | null;
  tz?: string;
  now?: () => number;
  /** How each account's store opens (checkpoints from a thread, slow commits said: task 43). */
  storeOptions?: Omit<StoreOptions, "now">;
}

export class AgentHost {
  private o: AgentHostOptions;
  private stores = new Map<number, UserStore>();
  /** The accounts whose «Aviso del presupuesto» was kept current since their store opened (`store`). */
  private flowsKept = new Set<number>();
  private agents = new Map<number, Agent>();
  /** The providers each account's agent was last given (they change when the owner chooses other models). */
  private used = new Map<number, Providers>();
  // The core's tools and Boni's pieces (docs/sistema.md §4.2): a piece runs only in a flow (P20).
  private registry: ToolRegistry = serverRegistry().freeze();
  /** The tools every agent of this server has (the flow editor's catalog, docs/flujos.md). */
  get tools(): ToolRegistry {
    return this.registry;
  }
  /** A tool's title («Crear»), for whoever draws a plan (docs/flujos.md); null for a name the registry lacks. */
  toolTitle(name: string): string | null {
    return this.registry.get(name)?.title ?? null;
  }
  private listeners = new Map<number, Set<Listener>>();
  /** The account's mailbox as the inbox names it (its address), when it has one (mail.ts). */
  mailAccountOf: ((account: number) => string | null) | null = null;
  /** What an account's calendars hold between two days, the repeated events on each of theirs (http.ts gives it). */
  datedOf: ((account: number, from: number, to: number) => Promise<Dated[]>) | null = null;
  /** The devices of the account that can still ask in its name, by name (accessList.ts); set by the server. */
  devicesOf: ((account: number) => ReadonlySet<string>) | null = null;
  /** The accounts' mailboxes (mail.ts), for the actions of «Conectores» (connectorActions.ts); set by the server. */
  mails: Mails | null = null;
  /** A saved chart of the account's first pages (the v1 API's), for one pointed at on the screen (F9; http.ts). */
  savedChart: ((account: number, id: string) => SavedChart | null) | null = null;
  /** The account's external calendars' events on some days (externalItems.ts), for the inbox's cards (task 51). */
  externalItems: ((account: number, days: readonly string[]) => ExternalItem[]) | null = null;
  /** Whether one of them has that event now (its id, `ext:…`), whatever its day. */
  hasExternal: ((account: number, id: string) => boolean) | null = null;
  /** The field a record of a collection keeps its link to an external event in, made if missing («Enlazar», task 51). */
  linkField:
    | ((account: number, typeId: string, device: string) => Promise<{ key: string } | null>)
    | null = null;
  /** The collection an account's mail is kept in (mail.ts), when it has one: read only in the apps (D-22). */
  mailTypeOf: ((account: number) => string | null) | null = null;
  /** The mail extension's modules for this account (what read_message gives, per module): the flow editor's. */
  mailModulesOf: ((account: number) => string[]) | null = null;
  /** A mail to try a mail flow with and what it binds to a plan («Probar», mail.ts `sample`). */
  mailSample:
    | ((
        account: number,
        mail: string | null,
        plan: unknown,
      ) => Promise<{ bind: Record<string, Val>; mail: string; subject: string } | null>)
    | null = null;
  /** The account's reading guide for mail as the readers get it (mail.ts `guideOf`), or null (task 23). */
  readingGuideOf: ((account: number) => Val | null) | null = null;
  /** The account's own models (models.ts, «Modelos»); null or a null answer: the server's. */
  providersFor: ((account: number) => Providers | null) | null = null;
  /** The account spent its month's budget (models.ts): background work calls no model. `dry`: a «Probar» asks. */
  overBudget: ((account: number, asking?: { dry: boolean }) => boolean) | null = null;
  /** What Boni's pieces work with for an account (mail.ts `piecesFor`, set by the mail when it starts). */
  pieces: ((account: number) => unknown) | null = null;
  /** The box an extension's function runs in (the real one when null; a stand-in in tests). */
  sandboxRun: Runner | null = null;
  /**
   * Whether a turn's plan runs on the new engine (AU-143, automations/turn.ts): yes unless `BONI_TURN_ENGINE=before`,
   * read at the start; off, every turn runs on the old engine, as before F16.
   */
  turnEngine = turnEngineOn();
  /** The box a turn's JavaScript runs in on the new engine (the real one when null; a stand-in in tests). */
  turnBox: Box | null = null;
  /** Brings Boni's «Leer correo» up to date for an account (mail.ts `keepFlowCurrent`), before «Flujos» shows it. */
  mailFlowCurrent: ((account: number) => void) | null = null;
  /** «Modelos» (models.ts): its routes are served here, under /api/agent/models. */
  models: AccountModels | null = null;
  /** The planners a conversation may use, and one of them by its id (models.ts); none: only the account's. */
  plannerChoices: ((account: number) => PlannerChoice[]) | null = null;
  plannerFor: ((account: number, id: string) => ModelProvider | null) | null = null;
  /** Turns going on, as their devices watch them, by the id the device gave (a quarter of an hour at most). */
  private lives = new Map<string, Live>();
  /** The messages being answered now, by the id their device gave them (`turnAsked`). */
  readonly sends = new Map<string, Promise<{ status: number; body: unknown }>>();

  constructor(o: AgentHostOptions) {
    this.o = o;
  }
  /** The folder of its data; without one, it throws. */
  get dataDir(): string {
    if (!this.o.dataDir) throw new Error("no data dir");
    return this.o.dataDir;
  }
  /** The accounts' stores can be opened (a data folder), with the agent on or not. */
  get hasData(): boolean {
    return !!this.o.dataDir;
  }
  get on(): boolean {
    return !!(this.o.dataDir && (this.o.providers || this.providersFor));
  }
  /** This account has models to call: the server's, or its own. */
  onFor(account: number): boolean {
    return !!this.o.dataDir && !!this.providersOf(account);
  }
  private providersOf(account: number): Providers | null {
    return this.providersFor?.(account) ?? this.serverProviders(account);
  }
  /** The server's own, each call of this account watched (health.ts); the same objects every time. */
  private readonly ownProviders = new Map<number, Providers>();
  private serverProviders(account: number): Providers | null {
    const p = this.o.providers;
    if (!p) return null;
    let mine = this.ownProviders.get(account);
    if (!mine) {
      const on = (role: Role, x: ModelProvider) => {
        const c = this.models?.serverChoice(role);
        const of = { connection: c?.connection ?? x.id, model: c?.model ?? x.id, server: true };
        // «Modelos» gives who stands in when the server's account is refused (A-54); without it, nobody.
        return this.models && c
          ? this.models.standing(account, KIND_OF_ROLE[role], x, { ...of, ...c })
          : watched(this.health, account, x, of);
      };
      mine = {
        planner: on("planner", p.planner),
        reader: on("reader", p.reader),
        ...(p.decider ? { decider: on("decider", p.decider) } : {}),
        ...(p.reviewer ? { reviewer: on("reviewer", p.reviewer) } : {}),
      };
      this.ownProviders.set(account, mine);
    }
    return mine;
  }

  /** Who asks the internet for an account, with its key of «Modelos»; null without one (D-121). */
  private searcher(account: number): ModelProvider | null {
    return this.models?.searcher(account) ?? null;
  }

  /** The switch «Boni puede buscar en internet», with today's questions and their cost. */
  searchState(account: number) {
    return searchView(this.store(account), {
      now: this.now(),
      zone: this.tz,
      key: !!this.searcher(account),
      usdToEur: (this.models?.config(account) ?? DEFAULT_MODELS).usdToEur,
    });
  }

  /** The account an open store is of (the AI steps of automations spend its «Modelos»); null for any other. */
  accountOf(store: UserStore): number | null {
    for (const [account, s] of this.stores) if (s === store) return account;
    return null;
  }

  store(account: number): UserStore {
    let s = this.stores.get(account);
    if (!s) {
      if (!this.o.dataDir) throw new Error("no data dir");
      const users = join(this.o.dataDir, "users");
      mkdirSync(users, { recursive: true, mode: 0o700 });
      s = openUserStore(join(users, `${account}.db`), {
        ...(this.o.storeOptions ?? {}),
        zone: this.tz,
        ...(this.o.now ? { now: this.o.now } : {}),
      });
      ensureSystemTypes(s);
      ensurePresets(s);
      // A run that started alone and failed tells once per streak, to the app and the phone; what one saved goes to
      // the app only, with its last event (AU-102, AU-167, decision 12; automations/notices.ts).
      // One on a schedule that failed is told to work again too, once it does (task 208, health.ts); and a failure
      // that something already told explains (the mailbox, a key refused) is not told twice.
      onRunEvent(s, (e) => {
        this.runTold(account, s as UserStore, e);
        if (e.waited) this.mails?.answered(account, e.run);
      });
      // A value that did not stay (DT-16) waits in the Bandeja: its devices ask for it again.
      onClash(s, () => this.emit(account, "proposals", {}));
      // A run's «Avisar» goes where its «Dónde» says, among his own devices (AU-201): the app's stream (the desktop
      // app and any app open), the phone, or both; a «Preguntar» refreshes the Bandeja (AU-203; automations/waits.ts).
      onPeople(s, (e) => {
        if (e.kind === "asked") return this.emit(account, "requests", {});
        const n = e.notice;
        const text = noticeText(n);
        const about = e.run ? { automation: e.automation, run: e.run } : undefined;
        if (n.where !== "phone")
          this.emit(account, "notify", {
            text,
            integrity: n.label.integrity,
            ...(about ? { about } : {}),
          });
        if (n.where !== "desktop")
          this.pushNotice?.(account, text, {
            ...(about ? { about } : {}),
            ...(about && e.ask ? { ask: e.ask } : {}),
          });
      });
      // A run of an automation still marked as running when its store is first opened was cut by a restart: it is
      // closed as interrupted and never run again (AU-190, decision 12). No run of this process can be in it yet.
      interruptRuns(s);
      // The same for the turns of the conversation it was doing: each says so and may be tried again (task 324).
      const { journal } = s;
      endCutTurns(
        s,
        (run) =>
          !!journal.automationRun(run) ||
          journal.runState(run) !== null ||
          journal.run(run)?.finished !== null,
      );
      // What is no longer kept whole of each automation's runs goes, in short writes (AU-103, automations/keep.ts).
      const pruning = s;
      setImmediate(() =>
        pruneAllRuns(pruning, Date.now(), () => this.stores.get(account) === pruning).catch((e) =>
          console.error(`runs of account ${account}:`, e),
        ),
      );
      this.stores.set(account, s);
      // The flows of before made automations (F16, AU-225 to AU-228; automations/convert.ts), each in its own
      // transaction, before a scheduler reads this store; their runs of before are copied after, in chunks, the
      // server free between them. A conversion that fails leaves the flows as they were, running as before.
      try {
        convertFlows(s, (this.o.now ?? Date.now)());
      } catch (e) {
        console.error(`conversion of account ${account}:`, e);
      }
      // Those converted before task 356, which read a list as nothing: put right once (convertedLists.ts).
      try {
        repairConvertedLists(s, (this.o.now ?? Date.now)());
      } catch (e) {
        console.error(`converted lists of account ${account}:`, e);
      }
      const copying = s;
      setImmediate(() =>
        copyBeforeRuns(
          copying,
          (this.o.now ?? Date.now)(),
          () => this.stores.get(account) === copying,
        ).catch((e) => console.error(`runs of before of account ${account}:`, e)),
      );
    }
    // Boni's «Aviso del presupuesto» is among the account's flows from the first time its store is asked for with
    // «Modelos» there (models.ts, D-53): once per account, also for a store opened before (the day's copy at start).
    if (this.models && !this.flowsKept.has(account)) {
      this.flowsKept.add(account);
      this.models.keepFlowCurrent(account);
    }
    return s;
  }

  /**
   * Boni's own flows brought up to date for an account before «Flujos» or the map show them: the mail's (mail.ts
   * `keepFlowCurrent`) and «Aviso del presupuesto» (models.ts).
   */
  boniFlowsCurrent(account: number): void {
    this.mailFlowCurrent?.(account);
    this.models?.keepFlowCurrent(account);
  }

  /** The files of the stores open now (the checkpoint worker asks every few seconds). */
  storePaths(): string[] {
    if (!this.o.dataDir) return [];
    const users = join(this.o.dataDir, "users");
    return [...this.stores.keys()].map((id) => join(users, `${id}.db`));
  }

  /** An account's store's file, for a thread that reads it with its own connection (measuring.ts). */
  storePath(account: number): string {
    if (!this.o.dataDir) throw new Error("no data dir");
    return join(this.o.dataDir, "users", `${account}.db`);
  }

  /**
   * The account's agent. With its models off it is refused (`agent-off`), but with `off` true: then one whose models
   * refuse every call, for the Bandeja's routes that need no model (`OFF_ROUTES`); given models later, the same agent
   * goes on with them.
   */
  agent(account: number, off = false): Agent {
    let a = this.agents.get(account);
    if (!a) {
      const p = this.providersOf(account) ?? (off ? OFF_PROVIDERS : null);
      if (!p) throw new Error("agent-off");
      a = new Agent({
        store: this.store(account),
        // What the engine does again on its own (a reader asked again, AU-59): codes only.
        log: (line) => console.log(`agent ${account}: ${line}`),
        registry: this.registry,
        leaves: leaving,
        planner: p.planner,
        reader: p.reader,
        ...(p.decider ? { decider: p.decider } : {}),
        ...(p.reviewer ? { reviewer: p.reviewer } : {}),
        search: {
          provider: () => (searchOn(this.store(account)) ? this.searcher(account) : null),
          left: () => searchesLeft(this.store(account), this.now(), this.tz),
          asked: () => countSearch(this.store(account), this.now(), this.tz),
        },
        overBudget: (asking) => this.overBudget?.(account, asking) ?? false,
        // A reader of mail in the conversation reads with the owner's guide, as the background reading does.
        readingGuide: () => this.readingGuideOf?.(account) ?? null,
        pieces: () => this.pieces?.(account) ?? null,
        // A converted flow started by `flows.run` (AU-225): its automation's published version, as «Ejecutar» starts it.
        runAutomation: async (id, fields, origin) => {
          const r = await startRun(
            this.store(account),
            id,
            { trigger: "trigger", fields: fields as Record<string, Cell> },
            {
              device: origin.device ?? "",
              now: Date.now(),
              trust: origin.trust,
              zone: this.tz,
            },
            { byTurn: true },
          );
          if ("error" in r) return { run: null, status: "refused", error: r.error };
          if ("refused" in r) return { run: null, status: "refused", error: r.refused };
          return { run: r.run.id, status: r.run.state, error: null };
        },
        // Those of his automations that let the assistant, when he asks for one (AU-142).
        automations: turnAutomations({
          store: () => this.store(account),
          zone: this.tz,
          box: () => this.turnBox,
        }),
        // The steps «Función» and «Aplicar cambios» (task 93): this account's store, and the box.
        functions: (store, callers) => ({
          store: () => store,
          callers,
          today: () => this.today(),
          ...(this.sandboxRun ? { run: this.sandboxRun } : {}),
        }),
        // «¿De dónde viene?» for the planner (`entities.origin`): what the app draws on the map, as facts.
        origin: {
          of: (id) =>
            originFacts(this.store(account), id, {
              mailAccount: this.mailAccountOf?.(account) ?? null,
            }),
          pending: () =>
            pendingFacts(this.store(account), {
              mailAccount: this.mailAccountOf?.(account) ?? null,
            }),
          // As the Bandeja's «Aceptar» checks its card (`acceptCorrected`), on the day and hour it is.
          wordsOf: (ids) => {
            const s = this.store(account);
            const ctx = this.cardContext(account);
            const words = new Map<string, CardState>();
            for (const id of ids) {
              const p = s.journal.proposal(id);
              const word = p?.status === "pending" ? stateNow(s, p, ctx) : null;
              if (word) words.set(id, word);
            }
            return words;
          },
        },
        ...(this.o.tz ? { tz: this.o.tz } : {}),
        ...(this.o.now ? { now: this.o.now } : {}),
        // To this account's devices only: the recipient is the code's (7.9).
        notify: (text, l) => this.notify(account, text, l.integrity),
        onRequest: () => this.emit(account, "requests", {}),
        accepted: (p, run) => this.mails?.accepted(account, p, run),
        clashed: (id, clashes, meta) => offerClashes(this.store(account), id, clashes, meta),
        // The services an action's area needs (F10): the pages' and the data's writer, with the run it belongs to
        // (its Undo); the flows' and the Bandeja's code, as their routes run it.
        services: (name, run) => this.service(account, name, run),
        // With nothing that failed these days there is nothing to ask about (task 355); nor is the internet offered with
        // its switch off or no key to ask it with (D-121).
        idle: () => [
          ...(this.health.past.any(account) ? [] : [FAILURES]),
          ...(searchOn(this.store(account)) && this.searcher(account) ? [] : [SEARCH_TOOL.name]),
        ],
        // A turn's automations.create or automations.edit (AU-140): the document the server makes, checks, tries
        // dry and keeps with every «Sí» lowered, or why not; never the model's words as they came (assistant.ts).
        proposalCheck: (tool, args) =>
          checkProposal(this.store(account), this.registry, tool, args, {
            now: this.now(),
            zone: this.tz,
            device: "turn",
          }),
        // No proposal is accepted with its end before its start, whoever wrote it or accepts it (problem 26).
        acceptCheck: (tool, args, into) =>
          acceptProblem(this.store(account), tool, args, into, this.tz),
        // A turn's plan on the new engine (AU-143), unless the way back is on.
        ...(this.turnEngine
          ? {
              turnEngine: turnEngineFor(this.store(account), {
                zone: this.tz,
                box: this.turnBox ?? sandboxBox(),
              }),
              onTurnEngine: (run: string, engine: "new" | "before", reason: string | null) =>
                console.log(
                  `agent ${account}: turn ${run} on ${engine}${reason ? ` (${reason})` : ""}`,
                ),
            }
          : {}),
        undoable: (run) => this.keptUndoable(account, run),
        undoKept: (run) => this.undoKept(account, run),
        chatNow: (flow) => {
          const store = this.store(account);
          if (chatIsAutomation(store, flow)) return { error: "chat-is-automation" };
          return store.journal.flowOff(flow)
            ? { error: "flow-unconvertible" }
            : chatTurnOf(store, flow);
        },
        // A file's images for a model that sees them, by the references `files.read` gave (A-24, P23).
        image: (ref) => imageOf(this.store(account), ref),
        // A file of his as the answer to a question with a file (§3.4): as the screen gives one he points at.
        fileOf: (row) => fileOnScreen(this.store(account), row),
      });
      this.agents.set(account, a);
      this.used.set(account, p);
    } else {
      // The account chose other models since (Modelos): the same agent goes on with them.
      const p = this.providersOf(account);
      if (p && p !== this.used.get(account)) {
        a.setProviders(p);
        this.used.set(account, p);
      }
    }
    return a;
  }

  /** What an action of an area runs on, for one run (`ToolDef.service`, docs/sistema.md §4.1). */
  private service(
    account: number,
    name: string,
    run: {
      run: string;
      action?: number;
      device?: string;
      inFlow?: boolean;
      conversation?: string;
      over?: UserStore;
      limited?: boolean;
    },
  ): unknown {
    // What reads the data goes over the store as those it is for have it; the rest works on the whole account, so it
    // is not for one the owner limited (DT-21).
    const reads = name === "pages" || name === "data" || name === "files";
    if (run.limited && !reads) throw new ToolError(NOT_LET);
    const store = (reads && run.over) || this.store(account);
    if (name === "pages" || name === "data")
      return {
        store,
        figures: (page: string, block: string) =>
          blockFigures(store, page, block, { zone: this.tz }),
        meta: {
          actor: "agent",
          run: run.run,
          ...(run.action !== undefined ? { action: run.action } : {}),
          ...(run.device ? { device: run.device } : {}),
        },
      };
    // What he asks of his whole account in the conversation (`wide`, P30: his own turn alone, never a flow's).
    if (name === "account")
      return {
        store,
        tz: this.tz,
        now: () => this.now(),
        mailAccount: this.mailAccountOf?.(account) ?? null,
        calendars: this.datedOf
          ? async (from, to) => (await this.datedOf?.(account, from, to)) ?? []
          : undefined,
        page: (page, from) =>
          pageRead(store, page, from, {
            today: this.today(),
            zone: this.tz,
            chart: (id) => this.savedChart?.(account, id) ?? null,
          }),
      } satisfies AccountService;
    const who = { account, device: run.device ?? "agent", trust: "personal" as const };
    if (name === "inbox")
      return {
        correct: async (proposal, edits) => {
          const r = await acceptCorrected(this, who, proposal, edits);
          if ("error" in r) throw new ToolError(r.error);
          // As accepting it as it is: what could not be made stops the turn, saying why (task 256).
          if (r.done.error) throw new ToolError(`proposal-${undecidedBy(r.done.error)}`);
          return { proposal, run: r.done.run || null, error: null };
        },
      } satisfies InboxService;
    if (name === "mail") {
      const mails = this.mails;
      return mails
        ? ({
            mails,
            account,
            store,
            run: run.run,
            inFlow: !!run.inFlow,
          } satisfies MailService)
        : null;
    }
    if (name === "files") return filesService(store);
    // What failed is asked in his turn: a flow has no use for it (task 355).
    if (name === "failures")
      return run.inFlow
        ? null
        : ({
            failures: (day, time) => this.failures(account, day, time),
          } satisfies FailuresService);
    // Accepting a run's proposal (AU-193): it saves with that run's id, in the account's zone.
    if (name === "automation-runs")
      return { store, zone: this.tz, device: run.device ?? null } satisfies RunsService;
    if (name === "clashes")
      return {
        store,
        meta: {
          actor: "agent",
          run: run.run,
          ...(run.device ? { device: run.device } : {}),
          ...(run.action !== undefined ? { action: run.action } : {}),
        },
      } satisfies ClashesService;
    const known = name === "invitations" ? this.mails?.knownOf(account, store) : null;
    if (known)
      return {
        store,
        known,
        meta: {
          actor: "agent",
          run: run.run,
          ...(run.device ? { device: run.device } : {}),
          ...(run.action !== undefined ? { action: run.action } : {}),
        },
      } satisfies InvitationsService;
    if (name === "turns") {
      // A turn of this run's own conversation only, in the owner's own turn (the policy asked him on a card, P21).
      const conversation = run.conversation;
      if (!conversation || run.inFlow) return null;
      return {
        said: (r) => {
          const t = turnOfRun(store, conversation, r);
          return t ? t.request : null;
        },
        // The taking back is this run's (its Undo, and its stop after, bring the turn back: task 120).
        undo: (r) => this.correctTurn(account, conversation, r, run.device, run.run),
      } satisfies TurnsService;
    }
    if (name !== "flows") return null;
    // What this run switched or deleted, so that its Undo takes it back (`undoKept`).
    const keep = (flow: string, was: { enabled?: boolean; deleted?: boolean }) =>
      keepForRun(store, run.run, { flow, ...was });
    const named = (flow: string) => store.journal.flow(flow)?.name ?? "";
    return {
      enable: (flow, on) => {
        const r = switchFlow(this, account, flow, on);
        if (r)
          throw new ToolError(
            r.error === "already" ? (on ? "already-on" : "already-off") : `flow-${r.error}`,
          );
        keep(flow, { enabled: !on });
        return { flow, name: named(flow), enabled: on };
      },
      remove: (flow) => {
        const r = trashFlow(store, flow);
        if (r) throw new ToolError(`flow-${r.error}`);
        keep(flow, { deleted: false });
        return { flow, name: named(flow) };
      },
      test: async (flow, inputs, said) => {
        // Trying a flow from a flow's run, or from its «Probar», would never end.
        if (run.inFlow) throw new ToolError("flow-in-flow");
        const r = await tryFlow(this, who, flow, { inputs }, said);
        if (r.status !== 200) throw new ToolError(`flow-${(r.body as { error: string }).error}`);
        // The model reads the decisions and counts, never the sample's or the steps' texts.
        return testFacts(r.body as TestView);
      },
      runs: (flow, limit) => {
        if (flow !== null && !store.journal.flow(flow)) throw new ToolError("unknown-flow");
        return store.journal.runsOfFlow(flow, limit).map((r) => runFacts(store, r, this.tz));
      },
    } satisfies FlowsService;
  }

  /**
   * Whether a run changed something beside the log (a flow, a setting), or an automation it ran did (AU-142), that its
   * Undo has not taken back yet.
   */
  keptUndoable(account: number, run: string): boolean {
    const store = this.store(account);
    return undoable(store, run) || startedUndoable(store, run);
  }

  /**
   * Takes back what a run changed beside the store's log (runUndo.ts): what it switched on or off or deleted in
   * «Flujos» (journal rows) and the settings it rewrote, newest first; how many. Undo of the run
   * (`POST /api/agent/runs/:id/undo`, the MCP's `undo`) calls it with the store's own. `into`: the run that takes it
   * back (a correction by `turns.undo`), which keeps how to put each back, so its own Undo does (task 120).
   */
  undoKept(account: number, run: string, into?: string): number {
    const store = this.store(account);
    return undoKept(
      store,
      run,
      (c) => {
        const f = store.journal.flow(c.flow);
        if (!f) return false;
        const live = store.journal.flows().some((x) => x.id === c.flow);
        // Brought back (or deleted again, by the undo of a correction) only if it is still as the run left it.
        if (c.deleted !== undefined) {
          if (live !== c.deleted) return false;
          store.journal.setFlowDeleted(c.flow, c.deleted);
          return true;
        }
        // The owner's own change since then wins: only a flow still as the run left it is switched back. Switching one
        // back on goes through the same checks as his switch.
        if (c.enabled === undefined || !live || f.enabled === c.enabled) return false;
        if (c.enabled) return !switchFlow(this, account, c.flow, true);
        store.journal.setFlowEnabled(c.flow, false);
        return true;
      },
      into,
    );
  }

  /**
   * A turn of a conversation taken back (§3.1, C1), whether the owner edited its message or the planner asked for it
   * (`turns.undo`, on his card): what it changed beside the log is asked first, as nothing of the log is undone
   * after; then its run is undone through the store's log, all or nothing, its question ends, its proposals leave the
   * Bandeja, and the turn is marked corrected. How many things, or why nothing was done. `by`: the run whose plan
   * asked for it (`turns.undo`): every part of it is that run's, so undoing that run brings the turn back as it was
   * (task 120: all or nothing, its stop after undoes it; the pencil's has none, its new words run after).
   */
  correctTurn(
    account: number,
    conversation: string,
    run: string,
    device?: string,
    by?: string,
  ): number | "not-found" | "corrected" | "busy" | "cannot-undo" {
    const store = this.store(account);
    const old = run ? turnOfRun(store, conversation, run) : null;
    if (!old) return "not-found";
    // Corrected already (on another device): its words ran once; a second correction would run them again.
    if (old.corrected) return "corrected";
    if (this.keptInTheWay(account, run)) return "cannot-undo";
    // What the automations it ran saved goes first and with it, all or nothing (AU-142); a plan never takes one back.
    if (by !== undefined && startedInTheWay(store, run)) return "cannot-undo";
    const agent = this.agent(account);
    if (agent.busy(run)) return "busy";
    const ran = by === undefined ? undoStarted(store, run, device) : 0;
    if (typeof ran === "string") return ran;
    const back = agent.correct(run, by);
    if (typeof back === "string") return back;
    const kept = this.undoKept(account, run, by);
    markCorrected(store, old.id, device, by);
    return ran + back + kept;
  }

  /**
   * Whether something the run changed beside the log can no longer be taken back (runUndo.ts `keptInTheWay`): a
   * setting rewritten since, a flow deleted since. A correction (§3.1) asks before it undoes anything.
   */
  keptInTheWay(account: number, run: string): boolean {
    const store = this.store(account);
    return keptInTheWay(store, run, (c) => {
      const live = store.journal.flows().some((x) => x.id === c.flow);
      return c.deleted === undefined && !live;
    });
  }

  /** What an automation's run that ended tells his devices: its failure, or that it works again. */
  private runTold(account: number, store: UserStore, e: RunEvent): void {
    const r =
      e.state === "failed" || e.state === "done" ? store.journal.automationRun(e.run) : null;
    // One on its hour, by the trigger it started in: a failure of one that a mail started is that mail's.
    const key = `automation:${e.automation}:${r?.trigger ?? ""}`;
    const onItsHour = !!r && !r.test && r.slot !== null && r.retryOf === null;
    const failed = () => {
      const name = store.journal.automationDraft(e.automation)?.name ?? "";
      this.health.failed(account, { key, kind: "automation", name }, "failed", true);
    };
    if (e.notice?.kind === "held" || e.notice?.lost) {
      // Mail waits for his answers: no failure, so nothing is said to work again after it (task 242). One left unread
      // for good is said whatever else explains it (task 345): nothing else will name it.
      this.notify(account, e.notice.text, "own", { automation: e.automation, run: e.run });
    } else if (e.notice?.kind === "failed") {
      // Cut or missed because Boni was off: over once it is on (and told as the store opens, before `health` may ask it).
      let why: string | null = null;
      try {
        why = refusalCode(r?.error ? (JSON.parse(r.error) as StepError) : undefined);
      } catch {
        why = null;
      }
      if (
        r &&
        (this.mails?.bringingFails(account, e.automation) || this.health.explains(account, why))
      ) {
        const { kind, text } = e.notice;
        store.journal.setAutomationRunNotice(
          e.run,
          JSON.stringify({ kind, text, explained: true }),
        );
        return;
      }
      this.notify(account, e.notice.text, "own", { automation: e.automation, run: e.run });
      if (onItsHour) failed();
    } else if (e.state === "failed" && onItsHour) {
      // Its streak was told already (by an hour Boni was off for, or by this one before): its return is to be told.
      failed();
    } else if (e.state === "done" && r && !r.test && this.health.failing(account)[key]) {
      // By his own hand he sees it on the screen.
      if (onItsHour) this.health.works(account, key);
      else this.health.drop(account, key, true);
    }
  }

  subscribe(account: number, l: Listener): () => void {
    const set = this.listeners.get(account) ?? new Set();
    this.listeners.set(account, set);
    set.add(l);
    return () => set.delete(l);
  }
  emit(account: number, event: string, data: unknown): void {
    for (const l of this.listeners.get(account) ?? []) l(event, data);
  }
  /** The same to one device alone, the last that connected; false when none is there to hear it. */
  private emitToOne(account: number, event: string, data: unknown): boolean {
    return [...(this.listeners.get(account) ?? [])].reverse().some((l) => l(event, data) !== false);
  }

  /**
   * A change an assistant may only propose (DT-20), left in the Bandeja as any other: his «Sí» there makes it. The
   * same one again, while it waits, is the one that waits.
   */
  proposeFor(account: number, device: string, action: string, args: Record<string, Val>): string {
    const { journal } = this.store(account);
    const said = (values: Record<string, Val>) =>
      JSON.stringify(Object.entries(values).map(([k, v]) => [k, plain(v)]));
    const same = journal.proposals("pending").find((p) => {
      if (p.tool !== action || journal.run(p.run)?.device !== device) return false;
      return said((p.args as { values: Record<string, Val> }).values) === said(args);
    });
    if (same) return same.id;
    const id = this.agent(account, true).propose({
      tool: action,
      args,
      origin: ASSISTANT_RUN,
      device,
    });
    this.emit(account, "proposals", { n: 1 });
    return id;
  }

  /** Whether an app of the account listens to what `emit` says now (the desktop's keeps it open, task 62). */
  listening(account: number): boolean {
    return (this.listeners.get(account)?.size ?? 0) > 0;
  }

  /**
   * How a notice reaches the account's devices that are not connected now (UnifiedPush, reminders.ts; task 62), with
   * the run it opens there and the question it can answer (`NoticeMore`). A promise of false when it has some and none
   * took it.
   */
  pushNotice: ((account: number, text: string, more?: NoticeMore) => unknown) | null = null;
  /**
   * What failed of a day or at a time, as a model reads it (failures.ts). An automation or a calendar goes by its id:
   * its name may be a package's words, or say what a closed one is about.
   */
  failures(account: number, day: string | null, time: string | null) {
    return failureFacts(this.health.past.view(account), {
      day,
      time,
      now: this.now(),
      tz: this.tz,
      language: languageOf(this.store(account)),
      nameOf: () => null,
    });
  }
  /** What of Boni's own stopped working, told once, and its return (health.ts, task 208). */
  readonly health = new Health(this);
  /**
   * A notice of Boni's for this account's devices (the agent's `notify`, a flow's «Avisar», the month's budget): to
   * those connected now («notify» on GET /api/agent/events, the desktop app's) and, by UnifiedPush, to the phone
   * with Boni closed. The recipient is the code's, never an argument (docs/nucleo.md 7.9).
   */
  notify(
    account: number,
    text: string,
    integrity: string,
    /** The run it is about, so the app and the phone open it (AU-102). */
    about?: { automation: string; run: string },
  ): void {
    this.emit(account, "notify", { text, integrity, ...(about ? { about } : {}) });
    this.pushNotice?.(account, text, about && { about });
  }
  /** What was left undone, as «Hoy» lists it now (today.ts), or null without a calendar; set by the server. */
  leftUndone: ((account: number) => Promise<{ items: LeftItem[]; total: number } | null>) | null =
    null;
  /**
   * A notice for one device of the account and no more (task 331): the phone, which goes with him, and the computer
   * only when no phone took it. False when nobody did. `one`: as `NoticeMore` says.
   */
  async notifyOne(
    account: number,
    text: string,
    opens: "today",
    one: { id: string; ttl: number },
  ): Promise<boolean> {
    if (this.phones?.(account)) {
      const taken = await this.pushNotice?.(account, text, { opens, one, again: true });
      if (taken) return true;
    }
    return this.emitToOne(account, "notify", { text, integrity: "own", opens });
  }
  /** Whether it has a phone that shows Boni's notices (`Push.shows`); set by the server. */
  phones: ((account: number) => boolean) | null = null;

  /**
   * A turn about to run, watched from the device that gave `id`: what it does goes here as it happens. `run`, when it
   * goes on after an answer or a «Sí»: it says no start, and «Parar» must find it (task 251).
   */
  liveStart(account: number, id: string, run: string | null = null): (e: LiveEvent) => void {
    this.liveSweep();
    const live: Live = { account, events: [], run, done: false, at: Date.now() };
    this.lives.set(id, live);
    return (e) => {
      if (e.type === "start") live.run = e.run;
      if (e.type === "end" || e.type === "waiting") live.done = true;
      if (live.events.length < LIVE_EVENTS) live.events.push(e);
    };
  }
  /** What the turn `id` of this account did since event `after`; null when there is none. */
  liveRead(
    account: number,
    id: string,
    after: number,
  ): { events: LiveEvent[]; done: boolean } | null {
    this.liveSweep();
    const live = this.lives.get(id);
    if (!live || live.account !== account) return null;
    return { events: live.events.slice(Math.max(0, after)), done: live.done };
  }
  /** The run of the turn `id` of this account, once it started. */
  liveRun(account: number, id: string): string | null {
    const live = this.lives.get(id);
    return live && live.account === account ? live.run : null;
  }
  private liveSweep(): void {
    const old = Date.now() - LIVE_MS;
    for (const [id, l] of this.lives) if (l.at < old) this.lives.delete(id);
  }

  /** The zone the account's days are in (the server's). */
  get tz(): string {
    return this.o.tz ?? "Europe/Madrid";
  }
  /** What a card of the Bandeja is checked against (inboxCard.ts): the account's calendars, by the clock and the zone. */
  cardContext(account: number): InboxContext {
    return inboxContext(this.store(account), {
      external: (day) => this.externalItems?.(account, [day]) ?? [],
      hasExternal: (id) => this.hasExternal?.(account, id) ?? false,
      known: () => this.mailsKnown(account),
      now: this.now(),
      tz: this.tz,
    });
  }
  /** What the mail connector knows of the account's mails (invitationEvents.ts), over `store`; null without one. */
  mailsKnown(account: number, store = this.store(account)): MailsKnown | null {
    return this.mails?.knownOf(account, store) ?? null;
  }
  /** The server's clock (epoch ms): tests set it. */
  now(): number {
    return this.o.now?.() ?? Date.now();
  }
  /** Today's civil day in the server's zone (YYYY-MM-DD): a scheduled flow's `$today` (docs/flujos.md F4). */
  today(): string {
    return dayToIso(todayIn(this.o.tz ?? "Europe/Madrid", this.o.now?.() ?? Date.now()));
  }

  /** Whether the account has a store already (the scheduler opens none for an account that never used Boni). */
  hasStore(account: number): boolean {
    return (
      this.stores.has(account) ||
      (!!this.o.dataDir && existsSync(join(this.o.dataDir, "users", `${account}.db`)))
    );
  }

  close(): void {
    this.health.close();
    for (const s of this.stores.values()) s.close();
    this.stores.clear();
    this.flowsKept.clear();
    this.agents.clear();
  }
}

const ids = (v: unknown, max: number, len: number): string[] | null =>
  Array.isArray(v) &&
  v.length <= max &&
  v.every((x) => typeof x === "string" && x.length > 0 && x.length <= len)
    ? (v as string[])
    : null;

/**
 * An answer to a question as a device sends it (docs/conversacion.md §3.4): its shape only; what it may be is the
 * agent's to check against the question (the option, the number, the day, the file).
 */
function askAnswer(b: Record<string, unknown>): AskAnswer | null {
  if (typeof b.choice === "number" && Number.isInteger(b.choice)) return { choice: b.choice };
  if (str(b.text, 500)) return { text: b.text as string };
  if (str(b.words, 500)) return { words: b.words as string };
  if (str(b.record, 80)) return { record: b.record as string };
  if (str(b.option, 200)) return { option: b.option as string };
  if (Array.isArray(b.choices)) {
    const choices =
      b.choices.every((x) => Number.isInteger(x)) && b.choices.length <= 50 ? b.choices : null;
    const records = b.records === undefined ? [] : ids(b.records, 50, 80);
    const options = b.options === undefined ? [] : ids(b.options, 50, 200);
    if (!choices || !records || !options) return null;
    return {
      choices: choices as number[],
      ...(records.length ? { records } : {}),
      ...(options.length ? { options } : {}),
    };
  }
  if (typeof b.number === "number") return { number: b.number };
  if (str(b.date, 10)) return { date: b.date as string };
  if (typeof b.yes === "boolean") return { yes: b.yes };
  if (str(b.file, 80)) return { file: b.file as string };
  if (typeof b.save === "boolean") return { save: b.save };
  return null;
}

const str = (v: unknown, max: number) =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;

interface Live {
  account: number;
  events: LiveEvent[];
  run: string | null;
  done: boolean;
  at: number;
}
const LIVE_MS = 15 * 60_000;
const LIVE_EVENTS = 500;
/** A live id a device made: letters, digits and dashes. */
/** The chips of a message as the app sent them, bounded: each a reference the screen takes and its words. */
function chipsOf(x: unknown): { ref: PointedRef; title: string }[] {
  const out: { ref: PointedRef; title: string }[] = [];
  for (const c of Array.isArray(x) ? x.slice(0, MAX_POINTED) : []) {
    const ref = c && typeof c === "object" ? pointedRef((c as { ref?: unknown }).ref) : null;
    const title = c && typeof c === "object" ? (c as { title?: unknown }).title : null;
    if (ref) out.push({ ref, title: typeof title === "string" ? title.slice(0, 80) : "" });
  }
  return out;
}
const liveId = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9-]{8,80}$/.test(v) ? v : null);

const aroundOf = (host: AgentHost, account: number): Around => ({
  devices: host.devicesOf?.(account) ?? null,
  mailType: host.mailAccountOf?.(account) ? (host.mailTypeOf?.(account) ?? null) : null,
});

/** One agent request of an authenticated account (`route` from routes.ts, already allowed here). */
export async function serveAgent(
  host: AgentHost,
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
  params: Record<string, string>,
  who: {
    account: number;
    device: string;
    trust: "personal" | "shared" | "ambient";
    /** Whether its session still stands (streams.ts). */
    stands: () => boolean;
  },
): Promise<void> {
  // «Modelos» works with the agent off: a key can be given there.
  if (route.includes(" /api/agent/models")) {
    if (!host.models) return send(res, 503, { error: "no-store" });
    return serveModels(host.models, req, res, route, params, who);
  }
  if (
    route.includes(" /api/agent/conversations") ||
    route.includes(" /api/agent/chats") ||
    route.includes(" /api/agent/live/")
  ) {
    if (!host.hasData) return send(res, 503, { error: "no-store" });
    return serveConversations(host, req, res, route, params, who);
  }
  // The flows (docs/flujos.md) are data of the account: drawn with the agent off too.
  if (route.includes(" /api/agent/flows")) {
    if (!host.hasData) return send(res, 503, { error: "no-store" });
    return serveFlows(host, req, res, route, params, who);
  }
  switch (route) {
    // The map (docs/sistema.md §4.4, F8): the account's data and what moves it, drawn with the agent off too, on his
    // personal devices (it names his collections and counts their rows).
    case "GET /api/agent/map": {
      if (!host.hasData) return send(res, 503, { error: "no-store" });
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      host.boniFlowsCurrent(who.account);
      const q = new URL(req.url ?? "/", "http://boni").searchParams;
      const days = Math.min(90, Math.max(1, Math.round(Number(q.get("days")) || 7)));
      return send(
        res,
        200,
        flowMap(host.store(who.account), {
          now: Date.now(),
          days,
          tz: host.tz,
          mailType: host.mailTypeOf?.(who.account) ?? null,
          mailAccount: host.mailAccountOf?.(who.account) ?? null,
          titleOf: (tool) => host.toolTitle(tool),
          answerOf: (role) =>
            ROLES.includes(role as Role)
              ? (host.models?.answerOf(who.account, role as Role) ?? null)
              : null,
        }),
      );
    }
    // What the account's agent tells its devices, while it is open: with the models off too, since the desktop app
    // keeps it for Boni's notices (task 62).
    case "GET /api/agent/events": {
      const stream = openStream(res, who.stands);
      stream.closed(host.subscribe(who.account, (event, data) => stream.say(event, data)));
      // How an automation's run goes (AU-97): its start, each step that ends with its counts, its end; never a row.
      if (host.hasData)
        stream.closed(onRunEvent(host.store(who.account), (e) => stream.say("run", e)));
      return;
    }
  }
  // With the models off, only what a run of an automation put in the Bandeja by code (decided overnight, F15 S2).
  const off = !host.onFor(who.account);
  if (off && !(host.hasData && OFF_ROUTES.has(route)))
    return send(res, 503, { error: "agent-off" });
  await answerAgent(host, req, res, route, params, who, off);
}

/**
 * The routes of the Bandeja served with the models off (F15 S2, decided overnight for the owner to confirm): a run of an
 * automation puts its proposal (`automations.accept_run`) and its «Preguntar» there by code, so they are listed,
 * accepted, rejected and answered with no model. So is a value that did not stay, or a deletion that waits (clashes.ts),
 * which its «Deshacer» also takes back. Only those kinds: a proposal a model wrote, or a question of the agent's, still answers
 * `agent-off`; accepting still passes through the policy and needs a personal device, and so does answering. Beside
 * them, only what starts an automation from a page (task 252) and Privacidad (task 266). Nothing else of /api/agent opens.
 */
const OFF_ROUTES = new Set([
  "GET /api/agent/proposals",
  "POST /api/agent/proposals/:id/accept",
  "POST /api/agent/proposals/:id/reject",
  "POST /api/agent/proposals/:id/restore",
  "GET /api/agent/requests",
  "POST /api/agent/requests/:id/answer",
  "POST /api/agent/requests/:id/dismiss",
  // A page's button, and what a page starts by itself (AU-131, AU-116): an automation runs with no model as «Ejecutar»
  // does. A button that is a turn still answers `agent-off` (buttons.ts).
  "POST /api/agent/press",
  // What the models see of each collection and who else reaches it (DT-20): the connected assistants, the automations
  // and the mail go on with Boni's models off, and so do the owner's limits on them.
  "GET /api/agent/visibility",
  "PUT /api/agent/visibility/:type",
  "GET /api/agent/access",
  "PUT /api/agent/access/:type",
  "GET /api/agent/webs",
  "PUT /api/agent/webs",
  "GET /api/agent/search",
  "PUT /api/agent/search",
]);

/**
 * Whether deciding a proposal needs none of Boni's models (`OFF_ROUTES`): code made it, of an automation's run or of a
 * clash (clashes.ts), of an invitation that changed (invitationEvents.ts), or an assistant that is not Boni's did, through the MCP (`proposeFor`).
 */
const isRunProposal = (store: UserStore, p: { tool: string; run: string } | null): boolean =>
  p?.tool === ACCEPT_RUN || isClash(p?.tool) || p?.tool === FOLLOW || fromAssistant(store, p);
const fromAssistant = (store: UserStore, p: { run: string } | null): boolean =>
  !!p && store.journal.run(p.run)?.origin === ASSISTANT_RUN;

/** The flow routes that write a flow of the old engine: refused on a converted one (F16 S1, AU-228). */
const FLOW_WRITES = new Set([
  "PUT /api/agent/flows/:id",
  "PUT /api/agent/flows/:id/draft",
  "DELETE /api/agent/flows/:id/draft",
  "PUT /api/agent/flows/:id/enabled",
  "POST /api/agent/flows/:id/revert",
  "DELETE /api/agent/flows/:id",
]);

/** The flows of the account (docs/flujos.md, F1): the list with their runs, and one as nodes and arrows. */
async function serveFlows(
  host: AgentHost,
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
  params: Record<string, string>,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
): Promise<void> {
  const store = host.store(who.account);
  const id = params.id ?? "";
  // Changing a flow is the user's, from a personal device (D-41); reading one, any of his devices.
  const mine = who.trust === "personal";
  const forEditor = () => ({
    modules: host.mailModulesOf?.(who.account) ?? ["tasks", "events"],
    mailType: host.mailTypeOf?.(who.account) ?? null,
  });
  const detail = (fid: string, days = 7) => {
    const types = Object.values(store.schema().types);
    const v = flowView(
      store,
      fid,
      Date.now(),
      days,
      (tool) => host.toolTitle(tool),
      (key) => types.find((t) => t.key === key)?.name ?? null,
    );
    if (!v) return v;
    // The key of the collection the mail's connector brings records to: a trigger on it says «viene del conector
    // Correo» (docs/sistema.md §4.2), the editor's draft as much as the saved version.
    const mailType = host.mailTypeOf?.(who.account) ?? null;
    return { ...v, mailKey: types.find((t) => t.id === mailType)?.key ?? null };
  };
  if (route !== "GET /api/agent/flows" && route !== "GET /api/agent/flows/:id" && !mine)
    return send(res, 403, { error: "personal-device-only" });
  // A converted flow is an automation now (F16 S1, AU-228): what the old editor would write to it would never run.
  if (FLOW_WRITES.has(route) && store.journal.flowConversion(id)?.state === "converted")
    return send(res, 409, { error: "flow-converted" });
  switch (route) {
    case "GET /api/agent/flows":
      host.boniFlowsCurrent(who.account);
      return send(res, 200, { flows: flowsView(store) });
    case "GET /api/agent/flows/catalog":
      return send(res, 200, flowCatalog(host.tools, store, forEditor().modules, { ids: true }));
    case "POST /api/agent/flows/check": {
      const b = (await bodyOf(req)) as { trigger?: unknown; plan?: unknown };
      return send(
        res,
        200,
        checkFlow(store, host.tools, { trigger: b.trigger, plan: b.plan }, forEditor()),
      );
    }
    case "POST /api/agent/flows": {
      const b = (await bodyOf(req)) as { name?: unknown; from?: unknown };
      const name = str(b.name, 80);
      const from = b.from === undefined ? undefined : str(b.from, 80);
      if (!name || from === null) return send(res, 400, { error: "bad-request" });
      const made = createFlow(store, { name, ...(from ? { from } : {}) }, Date.now());
      return made ? send(res, 200, detail(made.id)) : send(res, 404, { error: "not-found" });
    }
    case "PUT /api/agent/flows/:id": {
      const b = (await bodyOf(req)) as {
        base?: unknown;
        name?: unknown;
        trigger?: unknown;
        plan?: unknown;
      };
      if (typeof b.base !== "number" || !b.plan) return send(res, 400, { error: "bad-request" });
      const name = b.name === undefined ? undefined : str(b.name, 80);
      if (name === null) return send(res, 400, { error: "bad-request" });
      const latest = store.journal.flow(id);
      const trigger = b.trigger ?? latest?.trigger;
      const check = checkFlow(store, host.tools, { trigger, plan: b.plan }, forEditor());
      const r = saveUserFlow(
        store,
        id,
        {
          base: b.base,
          plan: b.plan,
          ...(name ? { name } : {}),
          ...(b.trigger !== undefined ? { trigger: b.trigger } : {}),
        },
        check.problems,
        Date.now(),
      );
      if ("error" in r) {
        const status = r.error === "not-found" ? 404 : r.error === "conflict" ? 409 : 400;
        return send(res, status, { error: r.error, problems: check.problems });
      }
      // «Guardar» made the draft a version: there is nothing left to keep (task 80).
      store.journal.deleteFlowDraft(id);
      return send(res, 200, detail(id));
    }
    // The editor keeps what the owner changes as the flow's draft, as he changes it (docs/flujos.md §6, decision 6): no
    // version, nothing runs it; the answer is only the draft, so a keystroke costs no drawing of the flow.
    case "PUT /api/agent/flows/:id/draft": {
      const b = (await bodyOf(req)) as { base?: unknown; trigger?: unknown; plan?: unknown };
      const r = keepDraft(
        store,
        id,
        { base: b.base, trigger: b.trigger, plan: b.plan },
        who.device,
        Date.now(),
      );
      if ("error" in r) return send(res, r.error === "not-found" ? 404 : 400, { error: r.error });
      return send(res, 200, r);
    }
    // «Descartar»: the draft dropped, the flow as its last version.
    case "DELETE /api/agent/flows/:id/draft": {
      if (!store.journal.flow(id)) return send(res, 404, { error: "not-found" });
      store.journal.deleteFlowDraft(id);
      return send(res, 200, detail(id));
    }
    case "PUT /api/agent/flows/:id/enabled": {
      const b = (await bodyOf(req)) as { enabled?: unknown };
      if (typeof b.enabled !== "boolean") return send(res, 400, { error: "bad-request" });
      const r = switchFlow(host, who.account, id, b.enabled);
      if (r?.error === "not-found") return send(res, 404, { error: "not-found" });
      // Already so: nothing to do.
      if (r && r.error !== "already") return send(res, 400, r);
      return send(res, 200, detail(id));
    }
    case "POST /api/agent/flows/:id/revert": {
      const b = (await bodyOf(req)) as { version?: unknown; preset?: unknown };
      const to =
        b.preset === true
          ? ({ preset: true } as const)
          : typeof b.version === "number"
            ? { version: b.version }
            : null;
      if (!to) return send(res, 400, { error: "bad-request" });
      const v = revertFlow(store, id, to, Date.now());
      return v ? send(res, 200, detail(id)) : send(res, 404, { error: "not-found" });
    }
    case "DELETE /api/agent/flows/:id": {
      const r = trashFlow(store, id);
      if (r) return send(res, r.error === "not-found" ? 404 : 409, r);
      return send(res, 200, {});
    }
    case "POST /api/agent/flows/:id/test": {
      const r = await tryFlow(host, who, id, await bodyOf(req));
      return send(res, r.status, r.body);
    }
    case "POST /api/agent/flows/:id/run": {
      if (!host.onFor(who.account)) return send(res, 503, { error: "agent-off" });
      const f = store.journal.flow(id);
      if (!f) return send(res, 404, { error: "not-found" });
      // By hand: a flow with a form, or a scheduled one now (its `$today` today); not one a record starts.
      const names = runnableNames(f.trigger);
      if (!names) return send(res, 409, { error: "not-manual" });
      const b = (await bodyOf(req)) as { inputs?: unknown; conversation?: unknown; live?: unknown };
      // A converted flow (AU-225, AU-228): only its automation runs, its published version as «Ejecutar» starts it,
      // what he typed as the trigger's fields. The answer says the run; the flow of before is not run.
      if (store.journal.flowConversion(id)?.state === "converted") {
        const typed = (b.inputs && typeof b.inputs === "object" ? b.inputs : {}) as Record<
          string,
          unknown
        >;
        const fields: Record<string, Cell> = {};
        for (const n of names) {
          const v = typed[n];
          if (v !== undefined && (typeof v !== "string" || v.length > RUN_TEXT_MAX))
            return send(res, 400, { error: "bad-request" });
          if (typeof v === "string") fields[n] = v;
        }
        const r = await startRun(
          store,
          id,
          { trigger: "trigger", fields },
          {
            device: who.device,
            now: Date.now(),
            trust: who.trust,
            zone: host.tz,
          },
        );
        if ("error" in r || "refused" in r) return send(res, 409, r);
        return send(res, 200, { automation: { id, run: r.run.id, state: r.run.state } });
      }
      // Off while it cannot be converted (AU-150): the engine of before does not run it, by hand either.
      if (store.journal.flowOff(id)) return send(res, 409, { error: "flow-unconvertible" });
      const given = (b.inputs && typeof b.inputs === "object" ? b.inputs : {}) as Record<
        string,
        unknown
      >;
      // What the user types in the run's form is his (integrity user), as a turn's words are.
      const typed = label("user", "personal", [{ kind: "user-edit", id: `flow:${f.id}` }]);
      const bind: Record<string, Val> = {};
      for (const n of names) {
        const v = given[n];
        if (v !== undefined && (typeof v !== "string" || v.length > RUN_TEXT_MAX))
          return send(res, 400, { error: "bad-request" });
        bind[n] =
          n === "today" && v === undefined
            ? leaf(host.today(), codeLabel("today"))
            : leaf(typeof v === "string" ? v : "", typed);
      }
      const asked = typeof b.conversation === "string" ? str(b.conversation, 80) : null;
      const c = asked ? conversation(store, asked) : null;
      const live = liveId(b.live);
      const r = await host.agent(who.account).turn({
        text: `«${f.name}»`,
        origin: { kind: "turn", trust: who.trust, device: who.device },
        ...(c ? { conversation: c.id } : {}),
        ...(live ? { live: host.liveStart(who.account, live) } : {}),
        flow: { id: f.id, version: f.version, by: f.by, plan: f.plan, bind },
      });
      if (r.proposals.length) host.emit(who.account, "proposals", { n: r.proposals.length });
      return send(res, 200, r);
    }
    case "GET /api/agent/flows/:id": {
      if (id === MAIL_FLOW) host.mailFlowCurrent?.(who.account);
      const q = new URL(req.url ?? "/", "http://boni").searchParams;
      const days = Math.min(90, Math.max(1, Math.round(Number(q.get("days")) || 7)));
      const v = detail(id, days);
      return v ? send(res, 200, v) : send(res, 404, { error: "not-found" });
    }
    default:
      return send(res, 404, { error: "not-found" });
  }
}

/** A conversation's turns for the device that asks; `working`, one Boni is on right now, here or for another device. */
function turnsShown(
  host: AgentHost,
  who: { account: number; trust: "personal" | "shared" | "ambient" },
  id: string,
  only?: ReadonlySet<string>,
) {
  const store = host.store(who.account);
  const agent = host.agent(who.account, true);
  return mayAnswerHere(
    store,
    turnViews(store, id, (run) => host.keptUndoable(who.account, run), only),
    who.trust,
  ).map((t) =>
    t.status === "waiting" && !t.pending && agent.busy(t.run) ? { ...t, working: true } : t,
  );
}

/**
 * What changed in his conversations since a device last looked, which it asks every few seconds with one in sight (task
 * 324): `since`, the store's version it read the list at; `open`, the conversation it shows, and `turns`, the version
 * it read that one at. The list and the turns come only when they changed, and only the turns that did (`part`), so
 * what is nearly always answered is one number (A-15); `gone`, the open one is in the trash.
 */
function talkNews(
  host: AgentHost,
  who: { account: number; trust: "personal" | "shared" | "ambient" },
  q: URLSearchParams,
) {
  const store = host.store(who.account);
  const version = store.version();
  const at = (k: string) => {
    const n = Number(q.get(k) || Number.NaN);
    return Number.isInteger(n) && n >= 0 ? n : -1;
  };
  const news = (since: number) => (since < 0 ? null : talkSince(store, since));
  const lists = news(at("since"));
  const id = q.get("open") ?? "";
  const open = id ? conversation(store, id) : null;
  const changed = open ? news(at("turns")) : null;
  return {
    version,
    ...(!lists || lists.list ? { conversations: listConversations(store) } : {}),
    ...(id && !open ? { gone: true } : {}),
    ...(open && !changed ? { turns: turnsShown(host, who, id) } : {}),
    ...(open && changed?.turns.size
      ? { turns: turnsShown(host, who, id, changed.turns), part: true }
      : {}),
  };
}

/** The longest text sought in the conversations, as in «Buscar» (related.ts). */
const MAX_FIND = 200;

/** The owner's conversations (docs/conversacion.md 3.1) and the turns he watches live (3.5). */
async function serveConversations(
  host: AgentHost,
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
  params: Record<string, string>,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
): Promise<void> {
  const store = host.store(who.account);
  const id = params.id ?? "";
  switch (route) {
    case "GET /api/agent/conversations": {
      const q = new URL(req.url ?? "", "http://x").searchParams;
      const asked = q.get("find");
      if (asked !== null) {
        if (asked.length > MAX_FIND) return send(res, 400, { error: "bad-request" });
        return send(res, 200, findTalk(store, asked));
      }
      if (!q.has("since")) return send(res, 200, { conversations: listConversations(store) });
      return send(res, 200, talkNews(host, who, q));
    }
    case "POST /api/agent/conversations": {
      const b = ((await bodyOf(req)) ?? {}) as { title?: unknown; flow?: unknown; first?: unknown };
      const title = b.title === undefined ? "" : str(b.title, 120);
      // In a page's chat (D-61): what is written in it is answered in that chat's mode.
      const flow = b.flow === undefined ? undefined : str(b.flow, 80);
      if (title === null || flow === null || (flow && !chatView(store, flow)))
        return send(res, 400, { error: "bad-request" });
      const o = { title, device: who.device, now: Date.now(), ...(flow ? { flow } : {}) };
      // Asked again for the same first message, its answer lost on the way: the one it made (task 346).
      const first = liveId(b.first);
      const made = first ? conversationFor(store, first, o) : createConversation(store, o);
      return send(res, 200, { conversation: conversation(store, made) });
    }
    // A page's chat (D-61): its flow made for a page («/Chat»), read, and changed in its block's panel. Changing what
    // Boni does is done on his own devices, as in «Flujos».
    case "POST /api/agent/chats": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const b = ((await bodyOf(req)) ?? {}) as { page?: unknown };
      const page = str(b.page, 80);
      if (!page) return send(res, 400, { error: "bad-request" });
      const made = createChat(store, page, Date.now());
      return made ? send(res, 200, { chat: made }) : send(res, 404, { error: "not-found" });
    }
    case "GET /api/agent/chats/:id": {
      const c = chatView(store, id);
      return c
        ? send(res, 200, { chat: automatedChatView(store, c) })
        : send(res, 404, { error: "not-found" });
    }
    case "PUT /api/agent/chats/:id": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      // An automation now (AU-137): changed in «Automatizaciones», where its versions are.
      if (chatIsAutomation(store, id)) return send(res, 409, { error: "flow-converted" });
      const b = ((await bodyOf(req)) ?? {}) as ChatEdit;
      if (typeof b.base !== "number") return send(res, 400, { error: "bad-request" });
      const r = updateChat(store, id, b, Date.now());
      if (typeof r === "string")
        return send(res, r === "not-found" ? 404 : r === "conflict" ? 409 : 400, { error: r });
      return send(res, 200, { chat: r });
    }
    case "GET /api/agent/conversations/:id": {
      const c = conversation(store, id);
      if (!c) return send(res, 404, { error: "not-found" });
      const agent = host.agent(who.account, true);
      agent.expireTurns();
      return send(res, 200, {
        conversation: c,
        version: store.version(),
        turns: turnsShown(host, who, id),
      });
    }
    case "PUT /api/agent/conversations/:id": {
      const b = ((await bodyOf(req)) ?? {}) as {
        title?: unknown;
        model?: unknown;
        pinned?: unknown;
        flow?: unknown;
      };
      const title = b.title === undefined ? undefined : str(b.title, 120);
      if (b.pinned !== undefined && typeof b.pinned !== "boolean")
        return send(res, 400, { error: "bad-request" });
      // Out of a page's chat's mode («×» on its label): only taken off, never put on here.
      if (b.flow !== undefined && b.flow !== "") return send(res, 400, { error: "bad-request" });
      const model =
        b.model === undefined || b.model === ""
          ? (b.model as string | undefined)
          : (host.plannerChoices?.(who.account) ?? []).some((p) => p.id === b.model)
            ? (b.model as string)
            : null;
      if (title === null || model === null) return send(res, 400, { error: "bad-request" });
      if (
        !updateConversation(store, id, {
          ...(title !== undefined ? { title } : {}),
          ...(model !== undefined ? { model } : {}),
          ...(typeof b.pinned === "boolean" ? { pinned: b.pinned } : {}),
          ...(b.flow === "" ? { flow: "" } : {}),
          device: who.device,
        })
      )
        return send(res, 404, { error: "not-found" });
      return send(res, 200, { conversation: conversation(store, id) });
    }
    case "DELETE /api/agent/conversations/:id": {
      // What an automation asked in it goes to the Bandeja, and the app says so (`asks`).
      const gone = deleteChat(store, id, who.device, Date.now());
      return gone ? send(res, 200, gone) : send(res, 404, { error: "not-found" });
    }
    case "POST /api/agent/conversations/:id/restore":
      if (!restoreChat(store, id, who.device, Date.now()))
        return send(res, 404, { error: purged(store, id) ? "purged" : "not-found" });
      return send(res, 200, { conversation: conversation(store, id) });
    case "GET /api/agent/live/:id": {
      const after = Number(new URL(req.url ?? "", "http://x").searchParams.get("after") ?? 0) || 0;
      const r = liveId(id) ? host.liveRead(who.account, id, after) : null;
      if (!r) return send(res, 404, { error: "not-found" });
      return send(res, 200, r);
    }
    case "POST /api/agent/live/:id/stop": {
      const run = liveId(id) ? host.liveRun(who.account, id) : null;
      if (!run || !host.onFor(who.account)) return send(res, 404, { error: "not-found" });
      const r = host.agent(who.account).stop(run);
      return send(res, 200, { stopping: r !== null });
    }
    default:
      return send(res, 404, { error: "not-found" });
  }
}

/**
 * The owner answers, or puts away (`given` null), a card of an automation's «Preguntar» (AU-125, AU-203): from any device
 * signed in to the account unless its step asks for a personal one (`mayAnswer`, decision 26 of
 * docs/automatizaciones.md §10); refused, `personal-device-only`. A card that no longer counts answers as the agent's
 * would (`run-expired`), `nothing-pending` when it has its answer already, or `run-cancelled` when the owner cancelled its run (decision 27); one answered goes on in its
 * run's turn, in the background.
 */
function askAnswered(
  host: AgentHost,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
  id: string,
  given: AskGiven | null,
  res: ServerResponse,
) {
  const store = host.store(who.account);
  const r = answerAsk(store, id, given, {
    device: who.device,
    now: Date.now(),
    trust: who.trust,
    zone: host.tz,
  });
  if ("error" in r) return send(res, r.error === "not-found" ? 404 : 400, { error: r.error });
  if ("refused" in r) return send(res, 403, { error: "personal-device-only" });
  host.emit(who.account, "requests", {});
  const turn = { status: "done", replies: [], proposals: [], notices: [] };
  // Answered or put away from another device, or a moment ago from this one: it did not expire.
  const decided = ["answered", "dismissed"].includes(store.journal.request(id)?.status ?? "");
  const why = decided ? "nothing-pending" : "run-expired";
  return "gone" in r
    ? send(res, 200, { run: null, ...turn, error: r.cancelled ? "run-cancelled" : why })
    : send(res, 200, { run: r.run, ...turn, ...(given === null ? { dismissed: true } : {}) });
}

const NOT_ASKED = { status: 400, body: { error: "bad-request" } };
/**
 * A message of the owner's, run as a turn of its conversation. `sent`: the id its device gave it, kept with the turn
 * so the same message sent again finds it (task 324). `told`: what else the answer says of what it did.
 */
async function turnAsked(
  host: AgentHost,
  agent: Agent,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
  b: Record<string, unknown>,
  sent: string,
  told: (r: { run: string; proposals: string[]; changed?: boolean }) => object,
): Promise<{ status: number; body: unknown }> {
  const text = str(b.text, 8000);
  if (!text) return NOT_ASKED;
  const asked = b.conversation === undefined ? "" : str(b.conversation, 80);
  if (asked === null) return NOT_ASKED;
  const store = host.store(who.account);
  // Deleted on another device meanwhile (task 324): it goes to no other conversation behind his back.
  if (asked && !conversation(store, asked) && (store.get(asked) || purged(store, asked)))
    return { status: 409, body: { error: "conversation-gone" } };
  // One of the list's; a device that predates the list keeps one of its own, as before.
  const c =
    (asked && conversation(store, asked)) ||
    conversation(
      store,
      conversationByKey(store, `${who.device}:${asked}`, {
        device: who.device,
        now: Date.now(),
      }),
    );
  if (!c) return NOT_ASKED;
  // A page's chat that is an automation now (AU-137): its message is a run of its published version, read from
  // what is stored; the engine of before does not see it. A correction takes back an engine of before's turn.
  // A chat made since the store opened is converted at its first message, as the others were when it opened
  // (`convertFlow` does nothing to one reached before: converted, kept or sent back).
  if (c.flow && !chatIsAutomation(store, c.flow) && b.corrects === undefined)
    convertFlow(store, c.flow, Date.now());
  if (chatIsAutomation(store, c.flow)) {
    if (b.corrects !== undefined) return { status: 409, body: { error: "chat-is-automation" } };
    const r = await chatTurn(store, c, text, {
      device: who.device,
      now: Date.now(),
      trust: who.trust,
      zone: host.tz,
      ...(sent ? { sent } : {}),
    });
    return "result" in r ? { status: 200, body: told(r.result) } : r;
  }
  // Off while it cannot be converted (AU-150): the engine of before answers no message of its chat.
  if (c.flow && store.journal.flowOff(c.flow))
    return { status: 409, body: { error: "flow-unconvertible" } };
  // A page's chat (D-61): its mode read from what is saved now; its screen is its page, whatever window it is
  // written from.
  const chat = c.flow ? chatTurnOf(store, c.flow) : null;
  if (chat && "error" in chat) return { status: 409, body: { error: chat.error } };
  // What is on the owner's screen as he writes (F9): the app's references, made into values by the server.
  const asSent = b.screen === undefined || b.screen === null ? null : screenRefs(b.screen);
  if (b.screen !== undefined && b.screen !== null && !asSent) return NOT_ASKED;
  const refs = chat ? pageScreen(store, chat.page) : asSent;
  const screen = refs
    ? screenOf(store, refs, {
        mailAccount: host.mailAccountOf?.(who.account) ?? null,
        mailType: host.mailTypeOf?.(who.account) ?? null,
        today: host.today(),
        zone: host.tz,
        chart: (id) => host.savedChart?.(who.account, id) ?? null,
        toolTitle: (tool) => host.toolTitle(tool),
      })
    : null;
  // What the owner pointed at, as its chips said it, kept with his message for him to see (I-33): never the planner's.
  const chips = chipsOf(b.chips);
  // A correction (§3.1): the turn whose message the owner edited, of this conversation, is taken back before the new
  // words run, as its «Deshacer» would (the store's log, then what it changed beside it); a later change of his
  // in the way of either stops it with nothing done.
  let corrects: string | undefined;
  if (b.corrects !== undefined) {
    const run = str(b.corrects, 80);
    // What an automation did is undone from a personal device alone (AU-18), with its turn too.
    if (run && who.trust !== "personal" && startedInTheWay(store, run))
      return { status: 409, body: { error: "cannot-undo" } };
    const back = run ? host.correctTurn(who.account, c.id, run, who.device) : "not-found";
    if (back === "not-found") return { status: 404, body: { error: "not-found" } };
    if (typeof back === "string") return { status: 409, body: { error: back } };
    corrects = run as string;
  }
  const planner = c.model ? (host.plannerFor?.(who.account, c.model) ?? undefined) : undefined;
  const live = liveId(b.live);
  const r = await agent.turn({
    text,
    origin: { kind: "turn", trust: who.trust, device: who.device },
    conversation: c.id,
    ...(live ? { live: host.liveStart(who.account, live) } : {}),
    ...(planner ? { planner } : {}),
    ...(screen ? { screen } : {}),
    ...(chips.length ? { chips } : {}),
    ...(corrects ? { corrects } : {}),
    ...(sent ? { sent } : {}),
    ...(chat ? { chat } : {}),
  });
  return { status: 200, body: told(r) };
}

async function answerAgent(
  host: AgentHost,
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
  params: Record<string, string>,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
  /** The models are off: only `OFF_ROUTES`, and in them only a run's proposal and an automation's «Preguntar». */
  off = false,
): Promise<void> {
  const agent = host.agent(who.account, off);
  const bad = () => send(res, 400, { error: "bad-request" });
  const agentOff = () => send(res, 503, { error: "agent-off" });
  const after = <T extends { proposals: string[] }>(r: T): T => {
    if (r.proposals.length) host.emit(who.account, "proposals", { n: r.proposals.length });
    return r;
  };
  /** The same for a turn on his screen, with what it wrote since `from` (a run that goes on), for the app to light. */
  const told = (
    r: { run: string; proposals: string[]; changed?: boolean },
    from?: RunMark,
  ): object => {
    const store = host.store(who.account);
    return withTouched(store, after(r), from, ranBy(store, r.run));
  };
  /** What Boni learns of his answer to a run's proposal (automations/learning.ts): his hand, by his device's trust. */
  const learned = (proposal: string) => {
    if (!host.hasData) return;
    const store = host.store(who.account);
    tellLearned(store, learnAnswer(store, proposal, who.trust, Date.now()));
    // «Revisar instrucciones» over the «Agente» it came from (AU-211, part 2b), once that step gathered enough of
    // his answers: never waited for, and what it measured better waits in the Bandeja.
    void reviewAfterAnswer(store, proposal, { trust: who.trust, now: Date.now(), zone: host.tz })
      .then((r) => {
        if ("suggestion" in r && r.suggestion) host.emit(who.account, "requests", {});
      })
      .catch((e: unknown) =>
        console.warn(`«Revisar instrucciones» over an «Agente» failed (${(e as Error).message})`),
      );
  };
  switch (route) {
    case "POST /api/agent/press": {
      // A page's button (D-60): what it runs and passes is read from the saved page.
      const r = await pressButton(host, who, await bodyOf(req));
      return send(res, r.status, r.body);
    }
    case "POST /api/agent/turn": {
      const b = await bodyOf(req);
      const sent = liveId(b.sent) ?? "";
      const store = host.store(who.account);
      // The same message again: its answer was lost on the way, or it was only slow. What came of the first, or is
      // coming, is its answer; nothing runs twice.
      const key = `${who.account} ${sent}`;
      const going = sent ? host.sends.get(key) : undefined;
      const had =
        going || !sent ? null : turnSent(store, sent, (run) => host.keptUndoable(who.account, run));
      if (had) return send(res, 200, mayAnswerHere(store, [had], who.trust)[0]);
      const asked = going ?? turnAsked(host, agent, who, b, sent, told);
      if (sent && !going) host.sends.set(key, asked);
      try {
        const r = await asked;
        return send(res, r.status, r.body);
      } finally {
        if (!going) host.sends.delete(key);
      }
    }
    case "POST /api/agent/answer": {
      const b = await bodyOf(req);
      const run = str(b.run, 80);
      const ask = str(b.ask, 200);
      if (!run || !ask) return bad();
      // A question of a page chat's run (AU-222): answered through the run, as the Bandeja answers it; the chat's turn
      // then says how the run stands.
      const store = host.store(who.account);
      const from = runMark(store, run);
      if (store.journal.automationRun(run)) {
        const turn = turnByRun(store, run);
        if (!turn) return send(res, 404, { error: "not-found" });
        const r = await chatAskAnswered(store, turn.conversation, run, ask, b, {
          device: who.device,
          now: Date.now(),
          trust: who.trust,
          zone: host.tz,
        });
        return "result" in r ? send(res, 200, told(r.result, from)) : send(res, r.status, r.body);
      }
      // A question of an automation this turn ran (AU-142): the same, and the turn is the assistant's.
      const on = askedRun(ask);
      if (on) {
        const r = await turnAskAnswered(store, run, on, b, {
          device: who.device,
          now: Date.now(),
          trust: who.trust,
          zone: host.tz,
        });
        return "result" in r ? send(res, 200, told(r.result, from)) : send(res, r.status, r.body);
      }
      const answer = askAnswer(b);
      if (!answer) return bad();
      const live = liveId(b.live);
      const seen = str(b.seen, 80) ?? undefined;
      return send(
        res,
        200,
        told(
          await agent.answer(
            run,
            ask,
            answer,
            { trust: who.trust },
            live ? host.liveStart(who.account, live, run) : undefined,
            seen,
          ),
          from,
        ),
      );
    }
    case "POST /api/agent/confirm":
    case "POST /api/agent/decline": {
      const b = await bodyOf(req);
      const run = str(b.run, 80);
      const c = str(b.confirmation, 80);
      if (!run || !c) return bad();
      // The phrase of a search as he left it on its card (D-121): his own words, said with his «Sí».
      const query = b.query === undefined ? undefined : str(b.query, SEARCH_LIMITS.query)?.trim();
      if (b.query !== undefined && !query) return bad();
      // The card of a page chat's run (AU-137): its run's one proposal, accepted as the inbox accepts it (a personal
      // device only, A-45) or rejected; the chat's turn then says how it stands.
      const store = host.store(who.account);
      const from = runMark(store, run);
      const automationRun = store.journal.automationRun(run);
      if (automationRun) {
        const turn = turnByRun(store, run);
        if (!turn || automationRun.proposal !== c) return send(res, 404, { error: "not-found" });
        let error: string | null = null;
        if (route.endsWith("confirm")) {
          const r = await acceptCorrected(host, who, c, undefined, null);
          if ("error" in r) return send(res, 400, { error: r.error });
          error = r.done.error;
          if (!error) learned(c);
        } else if (store.journal.proposal(c)?.status === "pending") {
          agent.rejectProposal(c);
          learned(c);
        }
        const t = chatCardAnswered(store, turn.conversation, run, {
          error,
          device: who.device,
          now: Date.now(),
        });
        return t ? send(res, 200, told(t, from)) : send(res, 404, { error: "not-found" });
      }
      // A «No» after a yes whose answer was lost: how that one went, which a «No» no longer stops.
      const given = agent.givenTo(run, c, who.trust);
      const live = liveId(b.live);
      return send(
        res,
        200,
        route.endsWith("confirm")
          ? told(
              await agent.confirm(
                run,
                c,
                who.trust,
                live ? host.liveStart(who.account, live, run) : undefined,
                query,
              ),
              from,
            )
          : given
            ? told(await given, from)
            : agent.decline(run, c),
      );
    }
    // Each action's icon, from its definition (docs/sistema.md §4.1): what «Buscar» shows beside its name.
    case "GET /api/agent/actions":
      return send(res, 200, {
        actions: host.tools.all().flatMap((t) => (t.icon ? [{ name: t.name, icon: t.icon }] : [])),
      });
    case "GET /api/agent/planners":
      return send(res, 200, {
        planners: (host.plannerChoices?.(who.account) ?? []).map((p) => ({
          id: p.id,
          model: p.model,
          connection: p.connection,
          privacy: p.privacy,
          current: p.current,
        })),
      });
    case "GET /api/agent/proposals": {
      const store = host.store(who.account);
      // The cards checked again now, by the request's clock (task 73).
      const ctx = host.cardContext(who.account);
      const mailAccount = host.mailAccountOf?.(who.account) ?? null;
      const acceptedOf = acceptedReader(store);
      return send(res, 200, {
        proposals: store.journal
          .proposals("pending")
          .filter((p) => (!off || isRunProposal(store, p)) && stillThere(store, p))
          .map((p) => {
            let card: InboxCard | null = null;
            try {
              card = inboxCard(store, p, { mailAccount }, ctx);
            } catch {
              // a proposal the card cannot read still shows with its rows
            }
            // A flow a model proposed (docs/flujos.md F5): drawn, with what it changes.
            const flow =
              p.tool === "flows.save"
                ? flowProposalView(
                    store,
                    p,
                    (tool) => host.toolTitle(tool),
                    (key) =>
                      Object.values(store.schema().types).find((t) => t.key === key)?.name ?? null,
                  )
                : null;
            const accepted = acceptedOf(p);
            return {
              id: p.id,
              tool: p.tool,
              view: p.view,
              sources: p.sources,
              created: p.created,
              run: p.run,
              // The flow whose run made it, for «Ver en el mapa» (null: a turn of the conversation).
              madeBy: store.journal.run(p.run)?.flow ?? null,
              card,
              ...(flow ? { flow } : {}),
              // Of a run's proposal: how many of his last answers to each step that asks were a «Sí» (AU-208).
              ...(accepted.length ? { accepted } : {}),
              // «¿Lo recuerdo?»: the part it goes to unless he picks the other, and whether no model will have it.
              ...(p.tool === "memory.save"
                ? { memory: { part: "fact", closed: closedToModels(p, store) } }
                : {}),
              // An automation a model proposed (AU-140): its name, its steps in words and «Lo que podrá hacer».
              ...(isAutomationProposal(p) ? { automation: automationProposalView(store, p) } : {}),
            };
          }),
      });
    }
    case "GET /api/agent/requests": {
      const store = host.store(who.account);
      const mailAccount = host.mailAccountOf?.(who.account) ?? null;
      // An automation's question (AU-125) names the automation that asks, as the version that ran calls it: read
      // once per run, however many of its questions wait.
      const askers = new Map<string, string>();
      const askerOf = (run: string, id: string): string => {
        const known = askers.get(run);
        if (known !== undefined) return known;
        const v = store.journal.automationRun(run)?.version;
        const kept = v != null ? store.journal.automationVersion(id, v) : null;
        let name = "";
        try {
          name = kept ? String((JSON.parse(kept.doc) as { name?: unknown }).name ?? "") : "";
        } catch {
          // the card shows without who asks
        }
        askers.set(run, name);
        return name;
      };
      return send(res, 200, {
        requests: agent
          .requests()
          .filter((r) => !off || askPlace(r.view) || noticePlace(r.view))
          .map((r) => {
            // Where it comes from (the mail that was being read), as the Registro says it.
            let about: RunInfo["what"] | null = null;
            let open: { type: string; id: string } | null = null;
            const run = store.journal.run(r.run);
            // Whether this device answers it (decision 26 of §10): the screen reads it, it keeps no rule of its own.
            // The agent's own questions take any device's answer, as they did.
            const place = askPlace(r.view);
            try {
              if (run) about = runInfo(store, run, { mailAccount }).what;
              // An automation's question of a run that began with a mail (the «Duda» of «Leer correo», AU-252):
              // the mail of its trigger's row, so the card says where it came from as a proposal of it does.
              const mail = place ? triggerMail(store, place.run) : mailOfRun(store, r.run);
              const m = mail ? store.get(mail) : null;
              if (m) open = { type: m.entity.type, id: m.entity.id };
              if (m && place) about = mailWhat(store, m.entity.id, mailAccount);
            } catch {
              // the question shows without where it came from
            }
            // A notice's card (AU-246): put away from any device of the account, a speaker never.
            const notice = place ? null : noticePlace(r.view);
            const from = place ?? notice;
            return {
              id: r.id,
              run: r.run,
              view: r.view,
              created: r.created,
              expires: r.expires,
              about,
              open,
              ...(from
                ? { automation: { id: from.automation, name: askerOf(r.run, from.automation) } }
                : {}),
              mayAnswer: place
                ? mayAnswer(place, who.trust)
                : notice
                  ? mayDismissNotice(who.trust)
                  : true,
            };
          }),
        // The pauses and the suggestions that wait (AU-209, AU-210), with no model: the app words them, and only a
        // personal device lifts a pause or says «No» (decision 13), which the server holds again on the touch.
        learning: learningNotices(store).map((n) => ({
          ...n,
          mayDecide: who.trust === "personal",
        })),
        // What «Revisar instrucciones» suggests (AU-211): a change of a draft, which only a personal device takes.
        instructions: instructionsNotices(store, REVIEW_FLOW).map((n) => ({
          ...n,
          mayDecide: who.trust === "personal",
        })),
      });
    }
    case "POST /api/agent/requests/:id/answer": {
      const r = host.store(who.account).journal.request(params.id ?? "");
      if (!r) return send(res, 404, { error: "not-found" });
      const b = await bodyOf(req);
      // An automation's «Preguntar» (AU-125, AU-203): its answer goes to its run, not to the agent.
      if (askPlace(r.view)) {
        // An answer of no known shape is refused: putting the question away is «dismiss», never what is left of it.
        const given = askGivenOf(b);
        return given ? askAnswered(host, who, r.id, given, res) : bad();
      }
      // A notice's card has nothing to answer (AU-246).
      if (noticePlace(r.view)) return bad();
      if (off) return agentOff();
      const answer =
        typeof b.choice === "number" && Number.isInteger(b.choice)
          ? { choice: b.choice }
          : str(b.text, 500)
            ? { text: b.text as string }
            : null;
      if (!answer) return bad();
      return send(res, 200, after(await agent.answer(r.run, r.id, answer, { trust: who.trust })));
    }
    case "POST /api/agent/requests/:id/dismiss": {
      const r = host.store(who.account).journal.request(params.id ?? "");
      if (r && askPlace(r.view)) return askAnswered(host, who, r.id, null, res);
      // A notice's card (AU-246): put away by any device of the account, never a speaker; it ends nothing else.
      if (r && noticePlace(r.view)) {
        if (!mayDismissNotice(who.trust)) return send(res, 403, { error: "personal-device-only" });
        const dismissed = r.status === "pending";
        if (dismissed) host.store(who.account).journal.setRequest(r.id, "dismissed", Date.now());
        host.emit(who.account, "requests", {});
        return send(res, 200, { dismissed });
      }
      if (off) return agentOff();
      return send(res, 200, { dismissed: agent.dismissRequest(params.id ?? "") });
    }
    case "POST /api/agent/proposals/:id/accept": {
      if (
        off &&
        !isRunProposal(
          host.store(who.account),
          host.store(who.account).journal.proposal(params.id ?? ""),
        )
      )
        return agentOff();
      // An automation a model proposed (AU-140): his hand on a personal device opens it as a draft, read from what
      // is stored, never from this request; never published, never on. No tool reaches this (acceptCorrected).
      if (isAutomationProposal(host.store(who.account).journal.proposal(params.id ?? ""))) {
        const r = acceptAutomationProposal(
          host.store(who.account),
          params.id ?? "",
          who,
          host.now(),
        );
        if ("error" in r)
          return send(
            res,
            r.error === "personal-device-only"
              ? 403
              : r.error === "stale" || r.error === "decided"
                ? 409
                : r.error === "not-found"
                  ? 404
                  : 400,
            { error: r.error },
          );
        host.emit(who.account, "proposals", {});
        return send(res, 200, r);
      }
      // `seen`: the state word the card showed (task 73), checked again before acting.
      const b = ((await bodyOf(req)) ?? {}) as { edits?: unknown; seen?: unknown };
      const r = await acceptCorrected(host, who, params.id ?? "", b.edits, b.seen ?? null, off);
      if ("error" in r)
        return r.error === "changed"
          ? send(res, 409, { error: r.error, state: r.state ?? null })
          : send(res, 400, { error: r.error });
      // His «Aceptar» of a run's proposal, on a personal device, is one decision of each cell it asked (AU-207).
      learned(params.id ?? "");
      return send(res, 200, after(r.done));
    }
    case "POST /api/agent/proposals/:id/reject":
      if (
        off &&
        !isRunProposal(
          host.store(who.account),
          host.store(who.account).journal.proposal(params.id ?? ""),
        )
      )
        return agentOff();
      // Accepted meanwhile on another device: what it made stays, so a «No» here is never said to have worked (task 157).
      if (host.store(who.account).journal.proposal(params.id ?? "")?.status === "accepted")
        return send(res, 409, { error: "no-such-proposal" });
      agent.rejectProposal(params.id ?? "");
      learned(params.id ?? "");
      return send(res, 200, {});
    case "POST /api/agent/proposals/:id/restore": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = host.store(who.account);
      const was = store.journal.proposal(params.id ?? "");
      if (off && !isClash(was?.tool) && was?.tool !== FOLLOW && !fromAssistant(store, was))
        return send(res, 503, { error: "agent-off" });
      const b = ((await bodyOf(req)) ?? {}) as { run?: unknown };
      const r = agent.restoreProposal(
        params.id ?? "",
        typeof b.run === "string" ? b.run : undefined,
      );
      if (r === "ok") {
        unlearnAnswer(host.store(who.account), params.id ?? "");
        return send(res, 200, {});
      }
      return send(res, r === "no-such-proposal" ? 404 : 409, { error: r });
    }
    case "GET /api/agent/decisions":
      return send(res, 200, decisionsView(host.store(who.account), who.trust));
    case "PUT /api/agent/decisions/:area": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = host.store(who.account);
      const b = await bodyOf(req);
      const area = params.area ?? "";
      if (typeof b.auto !== "boolean" || !areasView(store, Date.now()).some((a) => a.area === area))
        return send(res, 400, { error: "bad-request" });
      const r = setAuto(store, area, b.auto, Date.now());
      if (r === "ok") return send(res, 200, decisionsView(store, who.trust));
      return send(res, r === "not-earned" ? 409 : 400, { error: r });
    }
    // «Aprender» (docs/preferencias.md §5): off, no learner suggests anything on its own. A personal device only.
    case "PUT /api/agent/learning": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = host.store(who.account);
      const b = await bodyOf(req);
      if (typeof b.on !== "boolean") return send(res, 400, { error: "bad-request" });
      setLearning(store, b.on);
      return send(res, 200, decisionsView(store, who.trust));
    }
    case "GET /api/agent/runs": {
      const store = host.store(who.account);
      const runs = store.journal.runs(50);
      const proposals = proposalsByRun(store);
      const mailAccount = host.mailAccountOf?.(who.account) ?? null;
      let autoAccept: ReturnType<typeof measure> | null = null;
      let alone: Set<string> | undefined;
      try {
        autoAccept = measure(store);
        alone = aloneRuns(store);
      } catch {
        // the Registro shows without it
      }
      return send(res, 200, {
        ...(autoAccept ? { autoAccept } : {}),
        rejected: rejectedSince(store, runs.length < 50 ? 0 : (runs.at(-1)?.started ?? 0)),
        runs: runs.map((r) => {
          let info: RunInfo | null = null;
          try {
            info = runInfo(store, r, { proposals, mailAccount, alone });
          } catch {
            // a run the code cannot describe still shows with its origin and status
          }
          return {
            id: r.id,
            origin: r.origin,
            device: r.device,
            status: r.status,
            started: r.started,
            finished: r.finished,
            ...(info ?? {}),
          };
        }),
      });
    }
    case "GET /api/agent/runs/:id": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const d = agent.runDetail(params.id ?? "");
      if (!d) return send(res, 404, { error: "not-found" });
      // Where the map draws it: its flow, the conversation, the reviewer, the Bandeja (docs/sistema.md §4.4).
      const store = host.store(who.account);
      const r = store.journal.run(d.id);
      const owner = r ? mapOwnerOf(store, r, host.mailAccountOf?.(who.account) ?? null) : null;
      // Drawn over its own version when that is not the flow's latest (its steps by their names then).
      const types = Object.values(store.schema().types);
      const drawn = r
        ? drawnRun(
            store,
            r,
            owner,
            (tool) => host.toolTitle(tool),
            (key) => types.find((t) => t.key === key)?.name ?? null,
          )
        : null;
      return send(res, 200, { ...d, owner, drawn });
    }
    case "GET /api/agent/origin/:id": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = host.store(who.account);
      const o = recordOrigin(store, params.id ?? "", {
        mailAccount: host.mailAccountOf?.(who.account) ?? null,
      });
      return o ? send(res, 200, o) : send(res, 404, { error: "not-found" });
    }
    case "POST /api/agent/runs/:id/automation": {
      // «Guardar como automatización» (AU-143): what a turn of his did, as a draft with every «Sí» lowered, which
      // the app opens in the canvas; never published, never on. His hand, on a personal device.
      const b = ((await bodyOf(req)) ?? {}) as { name?: unknown };
      const r = saveTurnAsAutomation(
        host.store(who.account),
        host.tools,
        params.id ?? "",
        b.name,
        who,
        host.now(),
      );
      if ("error" in r)
        return send(
          res,
          r.error === "personal-device-only" ? 403 : r.error === "not-found" ? 404 : 400,
          { error: r.error },
        );
      return send(res, 200, r);
    }
    case "POST /api/agent/runs/:id/undo": {
      // The store's operations of the run, then what it changed beside the log (F10: «Flujos», settings); a later change of
      // the owner's in the way stops both.
      const run = params.id ?? "";
      const store = host.store(who.account);
      if (who.trust !== "personal" && startedInTheWay(store, run))
        return send(res, 403, { error: "personal-device-only" });
      try {
        const started = startedInTheWay(store, run);
        // With what the automations it ran saved, first and together (AU-142).
        const ran = undoStarted(store, run, who.device);
        if (typeof ran === "string") return send(res, 409, { error: "cannot-undo" });
        const undone = ran + (store.runUndoable(run) ? agent.undoRun(run).length : 0);
        const flows = host.undoKept(who.account, run);
        // A question or a proposal of its automation taken back counts as done, with nothing saved.
        return undone + flows || started
          ? send(res, 200, { undone: undone + flows })
          : send(res, 409, { error: "cannot-undo" });
      } catch {
        return send(res, 409, { error: "cannot-undo" });
      }
    }
    case "GET /api/agent/visibility": {
      const store = host.store(who.account);
      const levels = store.aiAccess();
      const zones = store.zones();
      return send(res, 200, {
        types: Object.values(store.schema().types)
          .filter((t) => !t.system && !t.archived)
          .sort((a, b) => a.name.localeCompare(b.name, "es"))
          .map((t) => ({
            id: t.id,
            name: t.name,
            level: levels[t.id] ?? "visible",
            ...(zones[t.id] ? { zone: zones[t.id] } : {}),
            // Counted by the collection's index, never read (task 173, A-49: 6.0 s on the owner's server).
            count: store.count(t.id),
          })),
      });
    }
    case "GET /api/agent/access":
      return send(res, 200, {
        types: accessList(
          host.store(who.account),
          aroundOf(host, who.account),
          who.trust === "personal",
        ),
      });
    case "PUT /api/agent/access/:type": {
      // As what the models see: the owner's choice, from a personal device (DT-20).
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const r = setAccess(
        host.store(who.account),
        params.type ?? "",
        await bodyOf(req),
        who.device,
        aroundOf(host, who.account),
      );
      return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
    }
    case "PUT /api/agent/visibility/:type": {
      // The owner's choice, from a personal device: never something the agent or a shared device decides.
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const b = await bodyOf(req);
      const store = host.store(who.account);
      const r = setProtection(store, params.type ?? "", b, who.device);
      return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
    }
    case "GET /api/agent/webs":
      return send(res, 200, websView(host.store(who.account)));
    case "PUT /api/agent/webs": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const on = ((await bodyOf(req)) as { on?: unknown } | null)?.on;
      if (typeof on !== "boolean") return send(res, 400, { error: "bad-request" });
      const store = host.store(who.account);
      setWebsOn(store, on);
      return send(res, 200, websView(store));
    }
    case "GET /api/agent/search":
      return send(res, 200, host.searchState(who.account));
    case "PUT /api/agent/search": {
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const on = ((await bodyOf(req)) as { on?: unknown } | null)?.on;
      if (typeof on !== "boolean") return send(res, 400, { error: "bad-request" });
      setSearchOn(host.store(who.account), on);
      return send(res, 200, host.searchState(who.account));
    }
    case "GET /api/agent/extensions": {
      // The installed extensions (docs/extensiones.md 3): what each is, what it asks for, on or off; the
      // collections it reads by their names.
      const store = host.store(who.account);
      const types = Object.values(store.schema().types);
      const nameOf = (key: string) => types.find((t) => t.key === key)?.name ?? key;
      return send(res, 200, {
        extensions: installed(store).map((i) => ({
          id: i.manifest.id,
          name: i.manifest.name,
          description: i.manifest.description ?? "",
          version: i.manifest.version,
          preset: i.preset,
          enabled: i.enabled,
          needs: { ...i.manifest.needs, reads: i.manifest.needs.reads.map(nameOf) },
          sources: (i.manifest.sources ?? []).map((s) => s.connector),
          modules: (i.manifest.readers ?? []).map((r) => r.module),
          previous: previousVersion(store, i.manifest.id),
        })),
      });
    }
    case "GET /api/agent/extensions/proposals": {
      // What an assistant proposed through the MCP, as the card the owner activates it from (E3): it shows code.
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      return send(res, 200, { proposals: proposals(host.store(who.account)) });
    }
    case "POST /api/agent/extensions/:id/activate":
    case "POST /api/agent/extensions/:id/reject":
    case "POST /api/agent/extensions/:id/revert": {
      // Only the owner, from a device of his: nothing activates an extension by itself, nor through the MCP (P16).
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = host.store(who.account);
      const id = params.id ?? "";
      const done = route.endsWith("/activate")
        ? activate(store, id, who.device)
        : route.endsWith("/reject")
          ? reject(store, id, who.device)
          : revert(store, id, who.device);
      return done ? send(res, 200, { ok: true }) : send(res, 404, { error: "not-found" });
    }
    case "PUT /api/agent/extensions/:id": {
      // The owner's choice, from a personal device.
      if (who.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const b = await bodyOf(req);
      if (typeof b.enabled !== "boolean") return bad();
      const i = setEnabled(host.store(who.account), params.id ?? "", b.enabled, who.device);
      return i
        ? send(res, 200, { id: i.manifest.id, enabled: i.enabled })
        : send(res, 404, { error: "not-found" });
    }
    default:
      return send(res, 404, { error: "not-found" });
  }
}

/**
 * What Settings «Decisiones» shows: every area with its accuracy and «Solo», the automations' cells with their counts,
 * and whether Boni learns at all. It
 * judges and replays the owner's decisions each time (accuracy.ts); slow on his data, it says so in the log (2 ms with
 * 400 decisions here; the owner saw the pane wait, 2026-11-03).
 */
function decisionsView(store: UserStore, trust: Trust) {
  const t0 = performance.now();
  const view = {
    areas: areasView(store, Date.now()),
    learning: learningOn(store),
    // The automations' cells (AU-209), and whether this device may answer them (decision 13).
    cells: learnedCells(store),
    mayDecide: trust === "personal",
  };
  const ms = Math.round(performance.now() - t0);
  if (ms > 500) console.warn(`decisions view took ${ms} ms`);
  return view;
}

/**
 * The owner's acceptance of a proposal with his corrections (a new title, another collection, «Enlazar», «Es el mismo»),
 * kept as his edits: the route's «Aceptar», and the action `inbox.correct` (docs/sistema.md §4.1, F10), the same code.
 */
export async function acceptCorrected(
  host: AgentHost,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
  id: string,
  raw: unknown,
  /**
   * The state word the card showed when the owner pressed it (task 73: «done», «calendar», «past», or null). Undefined
   * (an action of the conversation, which shows no card word) counts as none.
   */
  seen?: unknown,
  /** The models are off: only a run's proposal reaches here (`OFF_ROUTES`), accepted by an agent with no models. */
  off = false,
): Promise<
  | { error: string; state?: CardState | null }
  | { done: Awaited<ReturnType<Agent["acceptProposal"]>> }
> {
  const asked = (raw && typeof raw === "object" ? raw : undefined) as
    | { title?: unknown; collection?: unknown; done?: unknown; values?: unknown }
    | undefined;
  const agent = host.agent(who.account, off);
  // The owner's corrections first (a new title, another collection), as the agent's edits.
  const store = host.store(who.account);
  const p = store.journal.proposal(id);
  // An automation's proposal is opened by his hand alone, by its route (AU-140): never by a tool (inbox.accept).
  if (isAutomationProposal(p)) return { error: "automation-by-hand" };
  // A card is checked again before acting (docs/conversacion.md): one whose word changed since the owner saw it («Ya
  // pasó», «Ya está en el calendario», «Ya hecho») is not accepted without his seeing it.
  if (p?.status === "pending") {
    const changed = recheckOnAccept(store, p, seen, host.cardContext(who.account));
    if (changed) return changed;
  }
  const edits = asked && p ? acceptEdits(store, p, asked, host.tz) : {};
  if ("error" in edits) return { error: edits.error };
  const kept = partOf(p, asked);
  if ("error" in kept) return { error: kept.error };
  // A task's time the procedure set alone goes with it; what the owner made of a suggested time judges it.
  const timed = p ? timeOnAccept(store, p, edits) : edits;
  // «Enlazar» (task 51): the record is made linked to the external event the calendar already had.
  const link = linkOf(asked);
  if ("error" in link) return { error: link.error };
  let final = timed;
  if (link.id && p) {
    const rows = (p.view as { rows?: { arg: string; value?: unknown }[] }).rows ?? [];
    const typeKey = timed.type ?? rows.find((r) => r.arg === "type")?.value;
    const t = Object.values(store.schema().types).find((x) => x.key === typeKey);
    const field = t ? await host.linkField?.(who.account, t.id, who.device) : null;
    if (!field) return { error: "no-link-field" };
    final = { ...timed, values: { ...(timed.values ?? {}), [field.key]: link.id } };
  }
  // «Es el mismo» (task 58): the record the calendar already had takes what the proposal adds; no new record.
  const into = intoOf(asked);
  if ("error" in into) return { error: into.error };
  if (into.id && p) {
    const merged = mergeInto(store, p, into.id, final.values ?? {});
    if ("error" in merged) return { error: merged.error };
    // Of a run's row, what goes in is worked out where it is saved (`acceptRun`): here, only what he corrected.
    if (runRowOf(p) === null) final = { ...final, values: merged.values };
  }
  const r = await agent.acceptProposal(id, who.trust, final, {
    ...(into.id ? { into: into.id } : {}),
    ...(kept.part ? { part: kept.part } : {}),
  });
  if (p && !r.error) judgeTime(store, p, final.values ?? {}, Date.now());
  return { done: r };
}

/** What «Flujos» checks a flow against: the mail's reading modules and its collection. */
const editorOf = (host: AgentHost, account: number) => ({
  modules: host.mailModulesOf?.(account) ?? ["tasks", "events"],
  mailType: host.mailTypeOf?.(account) ?? null,
});

/**
 * A flow switched on or off (its switch in «Flujos», and the action `flows.enable`, F10): on, only when it has no
 * problems. Null when done; `already` when it was so.
 */
export function switchFlow(
  host: AgentHost,
  account: number,
  id: string,
  on: boolean,
): { error: string; problems?: unknown } | null {
  const store = host.store(account);
  const latest = store.journal.flow(id);
  if (!latest) return { error: "not-found" };
  // Converted (AU-228): the automation's switch is the one that counts.
  if (store.journal.flowConversion(id)?.state === "converted") return { error: "converted" };
  // Off while it cannot be converted (AU-150): it is not turned on; off, it stays as it is.
  if (on && store.journal.flowOff(id)) return { error: "unconvertible" };
  if (latest.enabled === on) return { error: "already" };
  if (on) {
    const check = checkFlow(store, host.tools, latest, editorOf(host, account));
    if (check.problems.length) return { error: "invalid", problems: check.problems };
  }
  store.journal.setFlowEnabled(id, on);
  return null;
}

/** A flow to the trash («Borrar» in «Flujos», and `flows.delete`): Boni's own are turned off, never deleted. */
export function trashFlow(store: UserStore, id: string): { error: string } | null {
  if (!store.journal.flow(id)) return { error: "not-found" };
  // Converted (AU-228): the automation is what runs; its own «Borrar» is the automation's.
  if (store.journal.flowConversion(id)?.state === "converted") return { error: "converted" };
  if (store.journal.flowVersions(id).some((v) => v.by === "preset")) return { error: "preset" };
  store.journal.setFlowDeleted(id, true);
  return null;
}

/**
 * «Probar» (docs/flujos.md F3): the draft as the editor has it (or the saved flow), dry, with a sample. The route's,
 * and the action `flows.test` (the MCP's `flows_test`, task 63 point 13), the same code.
 */
export async function tryFlow(
  host: AgentHost,
  who: { account: number; device: string; trust: "personal" | "shared" | "ambient" },
  id: string,
  raw: unknown,
  /** Whose the form's values are: the owner's, typed in the editor; a model's, from the action. */
  said?: Label,
  /** False from an assistant over the MCP: a flow started by mail is tried in Boni, where its sample is read. */
  sampleMail = true,
): Promise<{ status: number; body: unknown }> {
  // «Probar» (docs/flujos.md F3): the draft as the editor has it (or the saved flow), dry, with a sample.
  if (!host.onFor(who.account)) return { status: 503, body: { error: "agent-off" } };
  const store = host.store(who.account);
  const f = store.journal.flow(id);
  if (!f) return { status: 404, body: { error: "not-found" } };
  const b = (raw && typeof raw === "object" ? raw : {}) as {
    plan?: unknown;
    trigger?: unknown;
    mail?: unknown;
    inputs?: unknown;
  };
  const plan = b.plan ?? f.plan;
  const trigger = b.trigger ?? f.trigger;
  const check = checkFlow(store, host.tools, { trigger, plan }, editorOf(host, who.account));
  // A part of a flow may be tried («Probar hasta aquí»): what only the whole flow must have is not asked here.
  const problems = check.problems.filter((p) => !WHOLE_FLOW_ONLY.has(p.code));
  if (problems.length) return { status: 400, body: { error: "invalid", problems } };
  let bind: Record<string, Val> = {};
  let sample: { mail: string; subject: string } | null = null;
  if (typeof (trigger as { created?: unknown }).created === "string") {
    if (!sampleMail) return { status: 409, body: { error: "mail-sample-in-boni" } };
    const mail = b.mail === undefined ? null : str(b.mail, 80);
    const s = await host.mailSample?.(who.account, mail, plan);
    if (!s) return { status: 409, body: { error: "no-sample" } };
    bind = s.bind;
    sample = { mail: s.mail, subject: s.subject };
  } else {
    const given = (b.inputs && typeof b.inputs === "object" ? b.inputs : {}) as Record<
      string,
      unknown
    >;
    const typed = said ?? label("user", "personal", [{ kind: "user-edit", id: `flow:${f.id}` }]);
    // «Aviso del presupuesto» (D-53): the month's spending and the budget as they are now, the code's own, never
    // what the request brings.
    const figures =
      (trigger as { spending?: unknown }).spending === "warn"
        ? (host.models?.noticeBind(who.account) ?? {})
        : null;
    for (const n of triggerNames(trigger)) {
      const v = given[n];
      bind[n] = figures
        ? (figures[n] ?? leaf("", codeLabel("spending")))
        : typeof v === "string"
          ? leaf(v.slice(0, RUN_TEXT_MAX), typed)
          : leaf(n === "today" ? host.today() : "", codeLabel("today"));
    }
  }
  const unchanged = JSON.stringify(plan) === JSON.stringify(f.plan);
  const r = await host.agent(who.account).dryRun(plan, bind, {
    origin: originOf(trigger, who.device),
    flow: {
      id: f.id,
      version: f.version,
      by: unchanged ? f.by : "user",
      ...(sample ? { input: sample.mail } : {}),
    },
  });
  return { status: 200, body: testView(store, r, sample, (tool) => host.toolTitle(tool), plan) };
}
