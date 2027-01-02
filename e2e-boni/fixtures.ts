import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Locator, type Page } from "@playwright/test";
import type { CallSettings, Intention } from "../apps/boni-web/src/core/agent.ts";
import type {
  NamedPlace,
  SignSent,
  SituationSign,
  SituationView,
} from "../apps/boni-web/src/core/situations.ts";
import type { TypeDef } from "../packages/entities/src/schema.ts";
import type { WebKeyInfo } from "../packages/entities/src/webKey.ts";
import { resolveTemplateLinks, templatePage } from "../packages/views/src/templates.ts";
import { boniEngine, boniTypes } from "./boni-records.ts";
import { chartEngine } from "./chart-engine.ts";
import { type MoneyEdits, moneyEngine, moneyTypes } from "./money-records.ts";
import type { FakeOwnView } from "./own-views.ts";
import type { Held } from "./server-rules.ts";
import type { SharedSeed, SharesSeed } from "./shared-rules.ts";

/** The server's documented answers (`api/examples`): the fake server below answers with them. */
const DIR = join(import.meta.dirname, "..", "apps", "boni-web", "api", "examples");
export const EXAMPLES: Record<string, string> = Object.fromEntries(
  readdirSync(DIR).map((f) => [f, readFileSync(join(DIR, f), "utf8")]),
);

export interface Shell {
  /** What the page asked the server: "POST api/v1/actions {...}". */
  requests: string[];
  /** What was answered, as it was: "GET api/pages". */
  answered: string[];
  /** Calls to the shell: "moveBy 10 0", "openMain charts"... */
  calls: string[];
}

/** One step's test as the fake server answers it (`automations[].test.steps`). */
export interface AutoTestSpec {
  state?: "done" | "failed" | "skipped" | "stopped" | "waiting";
  in?: Record<string, number>;
  out?: Record<string, number>;
  ms?: number;
  wouldWrite?: number;
  error?: Record<string, unknown>;
  rows?: Record<string, Record<string, unknown>[] | { count: number; fields: number }>;
  /** «Consola» of a «Código» (AU-33), as the server keeps it with the step's test. */
  console?: { lines: Record<string, unknown>[]; dropped: number };
  /** What a «Código» read through its connections (AU-101), as the server gives it with the step's test. */
  reads?: { collection: string; rows: number }[];
  /** «Haría esto» of a «Código» (AU-181): what its requests would save, as the server keeps it (`CodeWould`). */
  would?: Record<string, unknown>;
  /** «Lo que hizo» of an «Agente» (AU-54), as the server keeps it with the step's test (`AgentRecord`). */
  agent?: Record<string, unknown>;
  /** What its calls to a model cost (AU-54, `AiRecord`). */
  ai?: Record<string, unknown>;
  /** A «Preguntar»'s questions (AU-125, AU-203, `AskRecord`); a test that waits has one without `ended`. */
  ask?: Record<string, unknown>;
  /** What an «Avisar» would send (AU-201, `NoticeRecord`). */
  notices?: Record<string, unknown>;
  /** What a «Mostrar en un bloque» would show (AU-134), in his page's words. */
  shown?: Record<string, unknown>;
  /** What a «Poner valor» would put in its test (AU-134), as the server keeps it with the step. */
  pageSet?: Record<string, unknown>;
  /** What a «Consultar una web» asked and what came back (IN-12, `WebRecord`). */
  web?: Record<string, unknown>;
  /** What a «Preparar respuesta» would leave in the Bandeja, or why nothing (IN-25, `PreparedReply`). */
  prepared?: Record<string, unknown>;
  /** What it would call (AU-112), until when it would wait and its groups (AU-119). */
  called?: Record<string, unknown>;
  wait?: { until: number };
  batch?: { size: number; groups: number };
}

/**
 * A run the fake server keeps (F14d P2, «Ejecuciones»): S2's `RunSummary` with what its view gives. `steps`, each
 * step's record by id (S2's `RunStep`), absent or null when only its summary is left (AU-103); `rows`, a step's rows
 * by «in:<input>» or «out:<output>», as a test's are given. `changed`: undoing it is refused, that row's title having
 * changed since. `advancing`: each time its view is asked one more of its steps has run, then it ends as `state`.
 */
export interface FakeRun {
  id: string;
  at: number;
  state?: string;
  test?: boolean;
  version?: number | null;
  startedBy?: string;
  ms?: number | null;
  step?: string | null;
  error?: Record<string, unknown> | null;
  line?: {
    writes: { collection: string; name: string | null; action: string; n: number }[];
    asked: { collection: string; name: string | null; action: string; n: number }[];
    outside: boolean;
    /** What it waits for, when it is no answer of his: an hour (AU-119) or the one it called (AU-112). */
    waits?: "time" | "automation";
    /** Its «Responder»'s first 200 characters (AU-202). */
    reply?: string;
    /** What of a model's answer was left out, by why (task 345). */
    left?: Record<string, number>;
  } | null;
  /** That reply whole, as its view gives it. Left out: a server of before. */
  reply?: { step: string; text: string };
  retryOf?: string | null;
  undone?: number | null;
  trigger?: string;
  fields?: Record<string, unknown>;
  steps?: Record<string, Record<string, unknown>> | null;
  rows?: Record<string, Record<string, Record<string, unknown>[]>>;
  /** The titles of the records its rows point to, by id (`withTitles`, apps/server/src/automations/service.ts). */
  titles?: Record<string, string>;
  wrote?: boolean;
  /** What it told when it ended (S4): a failure of a streak, or what a run that started alone saved. */
  notice?: { kind: "failed" | "held" | "wrote"; text: string } | null;
  /** A mail's that found 20 runs waiting (AU-253): its mail waits, or was read again. Left out: a server of before. */
  held?: "waiting" | "past";
  changed?: string;
  advancing?: boolean;
  /** What its «Mostrar en un bloque» steps show in the page of its button, once it is done (AU-134), by block. */
  shows?: { block: string; content: Record<string, unknown> }[];
  /** What its «Poner valor» puts in the controls of that page as it ends (AU-134), by control; `kept`, his stayed. */
  sets?: { block: string; value: string | number; kept?: true }[];
  /** The page's button that started it (AU-111), or with `event` its control or its opening (AU-116). */
  page?: { page: string; title: string; block: string; button: string; event?: string };
  /** The automation that called it (AU-112), or whose failure started it (AU-118), and that one's run. */
  from?: { automation: string; name: string; run: string };
  /** The change of a row that started it (AU-113, AU-117). */
  change?: { what: string; collection: string; name: string; row: string };
  /** What the page's controls held when it was pressed, by control. */
  values?: Record<string, unknown>;
  /** A run that waits for an answer (AU-203): until when. */
  until?: number | null;
  /** F14d P3b (AU-193): the proposal it left in the inbox and where it is; accepting or rejecting it moves it. */
  proposal?: { id: string; status: "pending" | "accepted" | "rejected" | "stale" } | null;
  /** Every change it asked, as the server's `AskedView`: what «Ver todo» reads, 50 at a time. */
  asked?: Record<string, unknown>[];
  /** A waiting run's questions (AU-247), as the server's run view gives them; answering one marks it answered. */
  asks?: Record<string, unknown>[];
  /**
   * What it is once its last question is answered and it goes on: a moment later, as the server's (AU-203). One with no
   * question goes on at its hour (`until`, AU-119), or once the one it called was answered (AU-112).
   */
  goesOn?: Partial<FakeRun>;
  /** The page that one it called opened, once done, and that while it waits (AU-134), as the server's view says it. */
  opens?: string;
}

/** One of those that can hear him on his device (D-187), as the app says it. */
export interface InventedEars {
  id: string;
  used: boolean;
  ready: boolean;
  bytes: number;
  have: number;
  coming?: boolean;
}
/** As who had Boni before he could choose has them: Parakeet v3 here, and in use. */
export const inventedEars = (): InventedEars[] => {
  const of = (name: string, bytes: number, here = false) => ({
    id: `sherpa-onnx-${name}`,
    used: here,
    ready: here,
    bytes,
    have: here ? bytes : 0,
  });
  return [
    of("nemo-parakeet-tdt-0.6b-ultra-int8", 487_805_035),
    of("nemo-parakeet-tdt-0.6b-v3-int8", 488_140_948, true),
    of("tiny-asr-zipformer-es-int8", 55_129_623),
  ];
};

export interface Options {
  /** Boni's own records with no call to a model and no activity yet (boni-records.ts). */
  boniNone?: boolean;
  /** Answer of POST actions: "ok", "invalid" or "offline". */
  action?: "ok" | "invalid" | "offline";
  /** «Formulario rápido» (D-177) of each collection, by its id, as chosen; with none, it is off. */
  quick?: Record<string, { on: boolean; label?: string; skip?: string[] }>;
  /** Nothing is noted down in with a form, as an account that begins: not even an expense. */
  noForms?: boolean;
  /** The account's own charts in place of the usual three, kept as they are made and changed (D-178); `[]`, a new one. */
  charts?: Record<string, unknown>[];
  /** A server from before D-178: its charts are the money's alone. */
  noAnyCharts?: boolean;
  /** A server from before the sample tables (D-181). */
  noSamples?: boolean;
  /** Captures the server said it kept and refused since (GET actions/refused), with why. */
  refusedCaptures?: {
    request: { client_id: string } & Record<string, unknown>;
    error: string;
    field_errors: Record<string, string>;
  }[];
  /** The documented answers (`api/examples`) a test changes, or adds, by the name of their file. */
  examples?: Record<string, string>;
  /** Every request fails as if there were no network. */
  offline?: boolean;
  configured?: boolean;
  /** Configured with a device token of the first clients (no user): the page asks to log in. */
  legacy?: boolean;
  language?: "es" | "en";
  /** What points to each row from other collections, as the server groups it («Relacionado»). */
  relatedGroups?: Record<string, unknown>[];
  /** The same, made of the books' own relation as they are now, and said what it was made of (with `changes`, task 334). */
  relatedMade?: boolean;
  /** The books and records «Rayuela» (r1) names in its relation, in place of «Ficciones»: one moved elsewhere since. */
  rayuelaNames?: string[];
  /** The text of the book «Rayuela» (r1) in place of its own: a long note's, for the editor's timing (A-15). */
  rayuelaBody?: string;
  /**
   * So many made-up books more, after the three (a collection of his volume, A-15): `b4`, `b5`… Over 2,000 rows they
   * come in parts, as the server's; `window.__parts`: «held», the parts after the first wait; «cut», they fail.
   */
  books?: number;
  /** Those books name this one («Relacionado»), so that many point to it (task 344); with `relatedMade`. */
  booksName?: string;
  /**
   * More columns of «Libros», there before the app opens, each with its value in «Rayuela»: also of the kinds the
   * server does not make from a table (a duration, money, an hour, a file). «Hora fin» is `f_hora_fin`.
   */
  bookColumns?: [name: string, type: string, value?: unknown][];
  /** Records of other collections a mention `[[Título]]` may name besides the books (GET api/data/titled, task 110). */
  titled?: {
    id: string;
    type: string;
    collection: string;
    title: string;
    updated: number;
    /** What «Buscar» says of it besides (apps/server/src/related.ts `foundRows`). */
    says?: Record<string, unknown>;
    /** How its text starts, as a mention of several of its title says it (`titledRows`). */
    start?: string;
  }[];
  /** More collections, read and their rows' values changed: each as `GET api/data/types` gives it, with its rows (their relations' titles). */
  collections?: {
    type: { id: string; name: string } & Record<string, unknown>;
    rows: { id: string; values: Record<string, unknown> }[];
    titles?: Record<string, string>;
    /** In «Páginas» too, to be opened from there. */
    inTree?: boolean;
  }[];
  /** The views he built with Boni (docs/vistas.md), as `GET api/views` gives them. */
  ownViews?: FakeOwnView[];
  /** Files on the device (store), by name. */
  files?: Record<string, string>;
  /**
   * Automations of the new format the account has (F14b, docs/automatizaciones.md §5.7): served by the routes of
   * apps/server/src/automations/routes.ts as the server keeps them (made, read, kept, duplicated, deleted and
   * restored here) and listed in «Automatizaciones». `trigger`: its first step's type.
   * `steps` and `arrows`, a whole draft instead (C2); `places`, the boxes the server keeps of it (AU-05).
   */
  automations?: {
    id: string;
    name: string;
    trigger?: string | null;
    updated?: number;
    steps?: Record<string, unknown>[];
    arrows?: Record<string, unknown>[];
    places?: { step: string; x: number; y: number }[];
    /**
     * What the server answers a test of it (E, AU-64, AU-90 to AU-94). `steps`: each step's test by id, its rows by
     * «in:<input>» or «out:<output>» (as given, or `{ count, fields }`: made up as «valor <fila>-<campo>» in fields
     * «campo_1»…), its counts from them unless given; `state`, `problems` and `failedAt`, the answer's. `kept`: the
     * tests are already there when the editor opens, made at that time (only those of `keptOnly`, when given);
     * `tested`, the fields they were made with.
     */
    test?: {
      steps: Record<string, AutoTestSpec>;
      state?: "done" | "failed" | "invalid" | "waiting";
      problems?: Record<string, unknown>[];
      failedAt?: string;
      /** The test's answer (AU-202): the last «Responder» that ran (`RunReply`). */
      reply?: Record<string, unknown>;
      /** Longer than a request waits (task 347): its app is answered `running` this many times before its answer. */
      running?: number;
      /**
       * A test that waits (AU-203) goes on when its panel answers: these steps' tests, its state and its answer.
       * `expired`: the server no longer has it (404), as after a restart.
       */
      answered?: {
        steps: Record<string, AutoTestSpec>;
        state?: "done" | "failed";
        reply?: Record<string, unknown>;
        expired?: boolean;
      };
      kept?: number;
      keptOnly?: string[];
      tested?: Record<string, Record<string, unknown>>;
    };
    /**
     * F14d P1: published `versions` times (each version the draft as given, the last one running) and its switch.
     * Never published, without it: «Sin publicar». P3b (AU-98, AU-192): `docs`, what a version's document has
     * instead of the draft's (its steps, arrows or name), by its number; `by`, whose it is («preset»: Boni's); `names`,
     * the names the code of the one that runs cited, by step (`versionOf`'s `names`).
     */
    published?: {
      versions: number;
      enabled?: boolean;
      docs?: Record<number, Record<string, unknown>>;
      by?: Record<number, "user" | "preset">;
      names?: Record<string, Record<string, string>>;
    };
    /** P3b (AU-191): deleted, so it is only in «Eliminadas». */
    deleted?: boolean;
    /**
     * What `GET …/publish` says besides `rev`, `running`, `first` and `same` (which the fake computes): the diff, what
     * stops it, what is worth a look and «Lo que podrá hacer», as the server computes them with `@boni/automations`.
     * With `blocks`, publishing is refused as `blocked`.
     */
    publish?: Record<string, unknown>;
    /**
     * What `POST …/run` answers (S2's shape): started by default, the run going as `gives` says (it advances a step
     * each time its view is asked); `refused`, refused with it.
     */
    run?: { refused?: string; problems?: Record<string, unknown>[]; gives?: Partial<FakeRun> };
    /** What a block that takes its data from it draws (AU-135), by its first value or by "" for any other. */
    feeds?: Record<string, Record<string, unknown>>;
    /**
     * F14d P2: its runs, any order (the list gives them newest first, fifty a page). `manyRuns`: that many more,
     * hourly before the oldest given, each ended well with one row created (a year of hourly runs, A-15). A run
     * «Ejecutar» starts goes first, advancing.
     */
    runs?: FakeRun[];
    manyRuns?: number;
    /** The published cells with their counts (AU-208), as `GET automations/:id/learning` answers them. */
    learning?: Record<string, unknown>[];
    /**
     * What Boni answers in the editor (`POST automations/:id/ask`, AU-141, AU-39), in order, the last one from then on: a
     * draft with these `steps` and `arrows`, a code, or why not. Every asking: `window.__autoAsk`.
     */
    asks?: (
      | { steps: Record<string, unknown>[]; arrows: Record<string, unknown>[]; outside?: string[] }
      | { source: string }
      | { refused: string; why?: string; names?: string[] }
    )[];
    /** F16 P1 (AU-221): one of Boni's own: «De: Boni» in the list and its view, never deleted. */
    boni?: boolean;
    /**
     * F16 P1 (AU-225): the flow of before it was converted from, as `AutomationView.conversion` says it; `flows`, the
     * flow's version each of its versions came from («Convertida» in «Versiones»), by its number. It is in the band's
     * list (`GET automations/conversion`), with its runs since `at` and those of them that failed.
     */
    conversion?: {
      state: "converted" | "kept";
      at: number;
      changes?: string[];
      skipped?: number;
      flows?: Record<number, number>;
    };
  }[];
  /**
   * His saved functions (AU-147), as `GET automations/functions` lists them; null: a server from before them. What
   * «Probar» answers of each is `window.__functionResults`, since no code runs here.
   */
  functions?: { id: string; rev?: number; fn: unknown; usedBy?: unknown[] }[] | null;
  /**
   * «Paquetes» (AU-145): those installed, what looking at a file says (`plan`, without its `seen`), what making one gives
   * (`made`) and what «Quitar» leaves; null: a server from before them. `window.__packageSeen` changed while he looks is
   * his data changed since.
   */
  packages?: {
    installed?: Record<string, unknown>[];
    plan?: {
      name: string;
      collections: Record<string, unknown>[];
      automations: { name: string; template: boolean }[];
    } & Record<string, unknown>;
    made?: Record<string, unknown>;
    /** His own views that can go in one. */
    views?: { id: string; name: string }[];
    stays?: unknown[];
  } | null;
  /** F16 P1 (AU-225): when the band was closed (the account's setting), or absent while it shows. */
  conversionClosed?: number;
  /** A server from before phase F17 (up to 0.8.136): it knows nothing of pages that start automations. */
  beforePages?: boolean;
  /** A server that has the pages' buttons and not what a page starts by itself (AU-116). */
  beforeEvents?: boolean;
  /** A server that has all of the pages and not the automations that call, wait or hear a failure (F18). */
  beforeCalls?: boolean;
  /** A server from before task 263: a run's view says neither that its wait can be stopped nor the page a called one opened. */
  beforeStop?: boolean;
  /** A server that has all of that and starts nothing by a change of his data (AU-113, AU-117; up to 0.8.140). */
  beforeChanges?: boolean;
  /**
   * «Ajustes → Conexiones» (docs/internet.md §12, D-183) on a device of his own: the keys there are, and what an invented
   * site answers any step that asks it and has no `test` of its own. `accepts`: the key it asks for, without which it
   * says 401. `rows`, as the step gives them with no list chosen, and the `lists` in them. Every connection is an
   * automation that asks a web. Without it, a server from before them.
   */
  webs?: {
    keys?: WebKeyInfo[];
    accepts?: string;
    rows?: Record<string, unknown>[];
    lists?: { path: string; n: number; fields: string[] }[];
  };
  /** A server from before «Consultar una web» (docs/internet.md, F20a). */
  beforeWebs?: boolean;
  /** A server whose «Consultar una web» only brings data (before task 413). */
  beforeWebPages?: boolean;
  /** A server from before F17's third part: rows, fed blocks, «Abrir página» and a table's name. */
  beforeFeeds?: boolean;
  /** A server of before the assistant could run an automation (AU-142): «La pueden iniciar» has no «El asistente». */
  beforeAssistant?: boolean;
  /** A shared device (decision 13): every touch but a test is refused with 403 «personal-device-only». */
  sharedDevice?: boolean;
  /** A server of before task 129's «Deshacer» (up to 0.8.133): it says no `undo` of «No» nor of «Quitar pausa». */
  learnsNoUndo?: boolean;
  /** Answers of the agent's API (and the mailbox's, "GET api/mail"), in order, by "METHOD path" ("POST
   * api/agent/turn"); the last one repeats. */
  agent?: Record<string, unknown[]>;
  /** What Boni records by itself (docs/datos.md §6.5), kept as the server would; none: a server from before it. */
  recorded?: { series: Record<string, unknown>[]; known: string[] };
  /** The account's pages (`/api/pages`, kept in memory as the server would); null: a server without
   * them. By default one page as the first Boni's home becomes (`PAGE_FROM_HOME`). */
  pages?: FakePage[] | null;
  /**
   * The pages kept in the browser's localStorage instead of in memory (task 209): two tabs of one context write to
   * one server, and a reload finds what was saved; Libros' columns and rows with them. Each tab is a device: its own
   * files stay across its reloads.
   */
  sharedPages?: boolean;
  /** The card that «Preparar respuesta» on a mail leaves (D-146), as `GET proposals` has it. */
  reply?: object;
  /** Another device is leaving it as it is pressed here (`no-such-proposal`): how long until that one could not. */
  leftElsewhere?: number;
  /** Pending proposals of Libros drawn as ghost rows (`{ id, proposal, values }`); deciding one takes it out. */
  ghosts?: { id: string; proposal: string; values: Record<string, unknown>; updated: number }[];
  /** The desktop apps installed here (A-52), and how an update goes as the page opens; none: a shell without it. */
  apps?: {
    here: { boni: string | null; calendar: string | null };
    state?: { phase: string | null; percent: number; error: string | null };
  };
  /**
   * The shell turns speech into words (D-124): whether its recogniser is here (if not, `window.__voiceGot(how)` ends
   * its download), and what it says of each piece in turn: null, that one fails; then nothing. None: an older shell.
   */
  voice?: { here: boolean; says?: (string | null)[] };
  /**
   * He can choose what hears him and what speaks (D-187): `window.__ears`, those of this device, and `__speaker`, the voice
   * in use. `__voiceGot(how)` ends the download that goes on.
   */
  voices?: InventedEars[];
  /** Its voice too: whether it is here, how long each sentence lasts, and whether it fails (`mute`). */
  speech?: { here?: boolean; ms: number; mute?: boolean };
  /** How long accepting a proposal takes (ms; default as any request, 20). */
  acceptMs?: number;
  /**
   * The books' rows say the version they were read at, so an open table asks every few seconds what changed (task
   * 211, `GET api/data/changes`). What another tab does is asked of the same server from the test: `elsewhere`.
   */
  changes?: boolean;
  /** The books' parts with a level of their own for the models, as `POST …/rules` takes them. */
  bookRules?: { filter: { field: string; op: string; value?: string | number }[]; level: string }[];
  /** With `changes`, a server from before task 279: a figure does not say what it was made of, nor a change of what. */
  beforeMade?: boolean;
  /** One path answered after `ms` (the line at the top while the app waits, I-15); with `cut`, not answered but cut
   * then, as the desktop's main process does at its limit (task 175, I-44); with `method`, only its requests. */
  slow?: { path: string; ms: number; cut?: boolean; method?: string };
  /** How long a turn takes to answer (ms; default 20): its live steps are asked for meanwhile. */
  turnMs?: number;
  /** How long «Buscar» (Ctrl+K) takes to answer its records (GET api/data/search, task 169; ms, default 20). */
  searchMs?: number;
  /**
   * A turn's live events as the server keeps them: each look gets those after the `after` it asks from, and takes
   * `ms` to answer (instead of `agent["GET api/agent/live/:id"]`, which answers in order whatever it asks).
   */
  live?: { events: unknown[]; ms: number };
  /** Inicio's «Hoy» (`/api/data/today`): today's items of the calendars; null: a server without it. */
  today?: unknown[] | null;
  /** How many things there are today, the ones «Hoy» leaves out too (task 245); without it, the answer does not say. */
  todayTotal?: number;
  /**
   * His external calendars (task 386), as the server gives them: their events among `today`'s items (`external`), only to
   * an app that says it knows them, those with no copy yet (`missing`), and what «Buscar» finds in them (`found`), by the
   * words in the name. A test changes them while the page is open through `window.__outside`.
   */
  outside?: { missing?: string[]; found?: { title: string; [k: string]: unknown }[] };
  /**
   * What was left undone before today (`left` of the same answer, task 323), kept here as the server keeps it: ticked or
   * put on today it goes from it, and its «Deshacer» brings it back. Without it, a server of before.
   */
  left?: (Record<string, unknown> & { id: string; day: string; time: string | null })[];
  /** What the app counts of its own use (`/api/data/uses`, D-199); null: a server before it. */
  uses?: null;
  /** Its notice of each day (`/api/data/left-notice`, task 331), kept as it is changed; null: a server before it. */
  leftNotice?: { on: boolean; at: string; next: number; zone: string } | null;
  /** Boni's calls (`/api/data/calls`, D-127), kept as they are changed; null: a server before them. Default: off, as seen from a device that takes notices. */
  calls?: Partial<CallSettings> | null;
  /** His situations (`/api/data/situations`, D-127), kept as they are changed. Default: a server that has none of it (its switch is off, or it is from before). */
  situations?: SituationView[];
  /** Whether Boni may interrupt him and what did not sound (`/api/data/intention`, D-171), with `situations`; null: a device that is not his alone. */
  intention?: Partial<Intention> | null;
  /** The places he gave a name to (`/api/data/places`, D-179), there with the situations. Default: none. */
  named?: NamedPlace[];
  /**
   * Who else has a session on the account (`/api/data/devices`, D-137), after this device, kept here as the server keeps
   * them (id «d-this»: another session with this one's name); null: a server before it. Default: nobody else.
   */
  devices?:
    | {
        id: string;
        name: string;
        lastSeen: number;
        sessions?: number;
        assistant?: boolean;
        /** None said: a session that has not come back since its server keeps it. */
        apps?: ("boni" | "calendar")[];
      }[]
    | null;
  /** «Cuándo estás libre» (`/api/data/free`, task 372): what only he is told, and his calendars; null: a server before it. */
  free?: { aside?: string[]; calendars?: { id: string; name: string }[] } | null;
  /** Collections others share with this account (`/api/shared`, D-139), kept as they are changed; null: a server before it. */
  shared?: SharedSeed[] | null;
  /** What it shares with others and with whom it can (`/api/shares`). */
  shares?: Partial<SharesSeed>;
  /** How many were left undone, the ones the server leaves out too. */
  leftTotal?: number;
  /**
   * «Memoria» (`/api/data/memories`): what Boni remembers, as the server's `MemoryView`s, kept here as it keeps them
   * (its versions, its 409 «changed», its «Deshacer»); null: a server without it (0.8.133). Default: nothing.
   */
  memories?: Record<string, unknown>[] | null;
  /** What «Hoy» has once the browser's clock is past midnight (default: the same). */
  nextDay?: unknown[];
  /** The mail's collection as the server keeps it (`t_01m6correo`, read only, opened as a mail), with one mail (`m1`). */
  mail?: boolean;
  /**
   * Images kept in the account's files (`i1`… named `foto-01.png`…, task 2h), each a real PNG of this size (default
   * 640×480) to paint in place; `png` is made here from the size. `bytes`: what each one is instead, by its order (the
   * base64 of another size's `pngOf`, or of what is no image; task 220).
   */
  images?: { count: number; width?: number; height?: number; png?: string; bytes?: string[] };
  /** With `images`: «Archivos», the collection that keeps them, is in the sidebar's tree too, to open and delete. */
  filesInTree?: boolean;
  /** A server of before task 238: its trash deletes nothing for good, and does not say that it could. */
  noPurge?: boolean;
  /**
   * A server of before task 244 (0.8.134): what was deleted for good is «not-found» like what never was, but to a
   * «Restaurar», and a relation that names it takes no change.
   */
  purgeUnsaid?: boolean;
  /** By conversation, the questions (as `GET agent/requests` lists them) an automation waits on in it (task 267). */
  chatAsks?: Record<string, { id: string }[]>;
  /** How long a dropped file takes to go up (ms; default 600), in six steps. */
  uploadMs?: number;
  /** The account's collection of files in the sidebar («Archivos», task 213); "notes": it keeps a note beside them. */
  archive?: boolean | "notes";
  /** More notes in the sidebar's tree, of collections that show theirs (task 225). */
  treeNotes?: { id: string; type: string; title: string }[];
  /** The title of a file of «Archivos» in place of its own, by its id (`a1`…; task 225). */
  fileTitles?: Record<string, string>;
  /**
   * What the shell answers when a file of this name goes up, instead of keeping it (task 213); `lost`: it is kept the
   * first time and its answer is lost (task 315).
   */
  uploadAnswers?: Record<
    string,
    { status: number; body: string } | { error: string } | { lost: true }
  >;
  /** The desktop shell opens a note in its peek window, a window of its own (Boni desktop 0.4.65; task 30). */
  peek?: boolean;
  /** The desktop shell opens a page or a collection in a window of its own (Boni desktop 0.4.104; task 170). */
  windows?: boolean;
  /** What the shell opened this window on (`takeLaunch`), as one of those: the address says `?window=1`. */
  launch?: string;
  /**
   * Two agenda collections with their roles (tasks with a box, events with a day and hours), for the correction's
   * kinds (task 47); `"mother"`: both inside a mother «Agenda» (F6).
   */
  agenda?: boolean | "mother";
  /** A collection with an amount, a day and a category, and those roles: «Dinero» on its page (task 4). */
  travel?: boolean | { hiddenKeys: string[] };
  /** A collection with numbers and a mail address and no role yet: «Lugar» and «Personas» on its page (DT-27). */
  places?: boolean;
  /** Who reads and writes each collection (`/api/data/usage`, F6). */
  usage?: unknown;
  /**
   * «Movimientos» and «Categorías» shaped like the owner's, a year of them, counted with the real engine and the page's
   * controls (money-records.ts; D-59).
   */
  money?: boolean;
  /** The books get an «Aviso» (a date and time) with these values, by the book's id. */
  alerts?: Record<string, string>;
  /** Movements that differ from that year's as the page opens (one without a date, one later than today). */
  moneyEdits?: MoneyEdits;
}

export interface FakePage {
  id: string;
  title: string;
  icon?: string;
  parent?: string | null;
  position?: number;
  template?: "uso-ia" | "actividad" | "registro";
  spec: {
    version: 1;
    full?: boolean;
    onOpen?: Record<string, unknown>;
    blocks: Record<string, unknown>[];
  };
}

/** A template page as the server seeds it (apps/server/src/pages.ts `seedTemplates`). */
export const TEMPLATE = (name: "uso-ia" | "actividad" | "registro"): FakePage => {
  const t = templatePage(name);
  const spec = resolveTemplateLinks(t.spec, [{ id: "registro", template: "registro" }]);
  return {
    id: name,
    title: t.title,
    icon: t.icon,
    template: name,
    spec: spec as FakePage["spec"],
  };
};

/** What an account that used the first Boni gets once (apps/server/src/pages.ts, seedFromV1). */
export const PAGE_FROM_HOME: FakePage = {
  id: "gastos",
  title: "Gastos",
  spec: {
    version: 1,
    full: true,
    blocks: [
      { id: "b1", type: "action", screen: "capture-expense", label: "Apuntar gasto" },
      { id: "b2", type: "action", screen: "capture-expense", label: "Café", shortcut: "cafe" },
      { id: "b3", type: "chart", chart: "spending-by-category" },
      { id: "b4", type: "chart", chart: "monthly-spending" },
      { id: "b5", type: "chart", chart: "eating-out" },
    ],
  },
};

/**
 * Opens the page with a stand-in for the desktop shell (`window.boniDesktop`, as preload.cjs gives it): its
 * requests are answered from api/examples, its files live in memory, and what the page asks is recorded.
 */
const engined = new WeakSet<Page>();

/** A PNG of one colour, this size, as base64: an image that decodes as a real one does (its pixels, its size). */
export function pngOf(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 2;
  const line = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) line.set([90 + (x % 120), 140, 200], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => line));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

/** What the server refuses (`server-rules.ts`), as one script for the page: made once for each worker, in a moment. */
let rules: Promise<string> | undefined;
const serverRules = () => {
  rules ??= (async () => {
    // Vite is the app's own, asked for from its folder.
    const app = join(import.meta.dirname, "..", "apps", "boni-web");
    const vite = createRequire(join(app, "package.json")).resolve("vite");
    const { build } = (await import(pathToFileURL(vite).href)) as {
      build(o: unknown): Promise<{ output: { code: string }[] }[]>;
    };
    const [made] = await build({
      configFile: false,
      logLevel: "error",
      root: app,
      build: {
        write: false,
        lib: {
          entry: join(import.meta.dirname, "server-rules.ts"),
          formats: ["iife"],
          name: "__serverRules",
        },
      },
    });
    return `${made?.output[0]?.code}\nwindow.__serverRules = __serverRules;`;
  })();
  return rules;
};

export async function openApp(page: Page, url = "/", opts: Options = {}): Promise<void> {
  const pages = opts.pages === undefined ? [PAGE_FROM_HOME] : opts.pages;
  if (opts.images && !opts.images.png)
    opts = {
      ...opts,
      images: {
        ...opts.images,
        png: pngOf(opts.images.width ?? 640, opts.images.height ?? 480),
      },
    };
  await page.addInitScript({ content: await serverRules() });
  await page.addInitScript(
    ({ examples, opts, pages, boni, money }) => {
      const w = window as unknown as Record<string, unknown>;
      const {
        refusal,
        sameName,
        nameWith,
        nameKey,
        kept,
        textMark,
        placeOf,
        sharedServer,
        ownViewsServer,
        samplesOffered,
      } = w.__serverRules as typeof import("./server-rules.ts");
      const record = (key: string, v: string) => {
        const list = (w[key] as string[] | undefined) ?? [];
        list.push(v);
        w[key] = list;
      };
      const DEVICE = "boni-e2e-device";
      const files = new Map<string, string>(
        Object.entries(
          JSON.parse((opts.sharedPages && sessionStorage.getItem(DEVICE)) || "null") ??
            opts.files ??
            {},
        ),
      );
      const keepFiles = () => {
        if (opts.sharedPages)
          sessionStorage.setItem(DEVICE, JSON.stringify(Object.fromEntries(files)));
      };
      const listeners = new Set<(e: unknown) => void>();
      let uploads = 0;
      /** The files kept by the id they came with: sent again, the same one (`fileMade`, apps/server/src/data.ts). */
      const filesMade = new Map<string, string>();
      let settings = {
        serverUrl: opts.configured === false ? "" : "https://boni.example.ts.net",
        hasToken: opts.configured !== false,
        user: opts.configured === false || opts.legacy ? "" : "ejemplo",
        device: opts.configured === false ? "" : "portatil",
        legacyToken: Boolean(opts.legacy),
        sessionEnded: false,
        live: true,
        theme: "dark",
        language: opts.language ?? "es",
        showWidgets: true,
        hiddenWidgets: [] as string[],
        autostart: true,
        layerAvailable: true,
      };
      const agentCalls: Record<string, number> = {};
      /** «Modelos» as last answered, and the labels made since: what the server's rules look at. */
      const models: Held["models"] = { own: [], tags: [] };
      let ghosts = opts.ghosts ?? [];
      // The inbox as the server keeps it: accepting or rejecting a proposal takes it out.
      let inbox = (
        opts.agent?.["GET api/agent/proposals"]?.[0] as { proposals: { id: string }[] } | undefined
      )?.proposals;
      // The questions as the server keeps them: answering or putting one away takes it out.
      let asked = (
        opts.agent?.["GET api/agent/requests"]?.[0] as { requests: { id: string }[] } | undefined
      )?.requests;
      // The pauses and suggestions that wait (AU-209, AU-210): «Quitar pausa» or «No» takes one out.
      let learned = (
        opts.agent?.["GET api/agent/requests"]?.[0] as
          | {
              learning?: { automation: string; step: string; collection: string; action: string }[];
            }
          | undefined
      )?.learning;
      /** Those his hand took out, which «Deshacer» puts back (task 129), by the word that does. */
      const answeredCells = new Map<string, NonNullable<typeof learned>[number]>();
      // What «Revisar instrucciones» suggests (AU-211): «Aceptar» or «No» takes it out.
      let suggested = (
        opts.agent?.["GET api/agent/requests"]?.[0] as
          | { instructions?: { id: string }[] }
          | undefined
      )?.instructions;
      // What it proposes of his situations (situationHabits.ts): his «Sí» or his «No» takes it out.
      let habits = (
        opts.agent?.["GET api/agent/requests"]?.[0] as
          | { habits?: { situation: string; habit: string }[] }
          | undefined
      )?.habits;
      // The pages as the server keeps them (apps/server/src/pages.ts), with its trash for Undo.
      const pageList = (pages ?? []).map((x, i) => ({
        icon: "",
        parent: null,
        position: i + 1,
        ...x,
      })) as Record<string, unknown>[];
      const trash: Record<string, unknown>[] = [];
      let made = 0;
      // Each page's version, as the server counts its writes: a save made on an older one is refused with the page as
      // it is now (task 209).
      for (const x of pageList) x.version ??= 1;
      const SHARED = "boni-e2e-pages";
      // The page made for each id the app gave: a create sent again (its answer lost, the window loaded again) is the
      // same page, as the server has it (`createPage`, D-70).
      const MADE = "boni-e2e-pages-made";
      const madeFor: Record<string, string> = JSON.parse(
        (opts.sharedPages && localStorage.getItem(MADE)) || "{}",
      );
      const pageAnswer = (method: string, p: string, body?: unknown): [number, string] => {
        if (opts.sharedPages) {
          const kept = localStorage.getItem(SHARED);
          if (kept) pageList.splice(0, pageList.length, ...JSON.parse(kept));
        }
        const answer = pageAnswerHere(method, p, body);
        if (opts.sharedPages && method !== "GET")
          localStorage.setItem(SHARED, JSON.stringify(pageList));
        return answer;
      };
      const pageAnswerHere = (method: string, p: string, body?: unknown): [number, string] => {
        if (pages === null) return [503, '{"error":"agent-off"}'];
        const info = ({ spec: _s, ...rest }: Record<string, unknown>) => rest;
        const m = /^api\/pages\/([^/]+)(\/restore|\/copy)?$/.exec(p);
        const b = (body ?? {}) as Record<string, unknown>;
        if (!m) {
          if (method === "GET") {
            const at = (x: Record<string, unknown>) => Number(x.position ?? 0);
            const sorted = [...pageList].sort((a, b) => at(a) - at(b));
            return [200, JSON.stringify({ pages: sorted.map(info) })];
          }
          const prior = pageList.find((x) => x.id === madeFor[String(b.id)]);
          if (prior) return [200, JSON.stringify({ page: prior })];
          while (pageList.some((x) => x.id === `p${made + 1}`)) made++;
          const page = {
            id: `p${++made}`,
            title: b.title,
            icon: "",
            parent: b.parent ?? null,
            position: pageList.length + 1,
            spec: b.spec ?? { version: 1, blocks: [] },
            version: 1,
          };
          pageList.push(page);
          if (typeof b.id === "string") madeFor[b.id] = page.id;
          if (opts.sharedPages) localStorage.setItem(MADE, JSON.stringify(madeFor));
          return [200, JSON.stringify({ page })];
        }
        const id = m[1]!;
        if (m[2] === "/copy") {
          const src = pageList.find((x) => x.id === id);
          if (!src) return [404, '{"error":"not-found"}'];
          // As pages.ts `copyPage`: the page and what is under it, below it, with the first number free.
          const from = [src];
          for (const at of from) from.push(...pageList.filter((x) => x.parent === at.id));
          const ids = new Map(from.map((x) => [x.id, `p${++made}`]));
          const beside = pageList.filter((x) => (x.parent ?? null) === (src.parent ?? null));
          const at = (x: Record<string, unknown>) => Number(x.position ?? 0);
          const after = beside.map(at).filter((x) => x > at(src));
          const stem = String(src.title).replace(/ \(\d+\)$/, "");
          let n = 1;
          while (beside.some((x) => x.title === `${stem} (${n})`)) n++;
          for (const x of from)
            pageList.push({
              ...x,
              id: ids.get(x.id),
              version: 1,
              ...(x === src
                ? {
                    title: `${stem} (${n})`,
                    position: after.length ? (at(src) + Math.min(...after)) / 2 : at(src) + 1,
                  }
                : { parent: ids.get(x.parent) }),
            });
          return [200, JSON.stringify({ ids: [...ids.values()] })];
        }
        if (m[2]) {
          const i = trash.findIndex((x) => x.id === id);
          if (i < 0) return [404, '{"error":"not-found"}'];
          const [back] = trash.splice(i, 1);
          pageList.push(back!);
          return [200, JSON.stringify({ page: back })];
        }
        const i = pageList.findIndex((x) => x.id === id);
        // In the trash, a write is told apart from one to nothing (http.ts, task 211).
        if (i < 0 && method === "PUT" && trash.some((x) => x.id === id))
          return [410, '{"error":"deleted"}'];
        if (i < 0) return [404, '{"error":"not-found"}'];
        if (method === "GET") return [200, JSON.stringify({ page: pageList[i] })];
        if (method === "DELETE") {
          const [gone] = pageList.splice(i, 1);
          trash.push(gone!);
          for (const x of pageList) if (x.parent === id) x.parent = gone!.parent ?? null;
          return [200, "{}"];
        }
        const { base, ...patch } = b;
        const now = pageList[i]!;
        if (base !== undefined && base !== now.version)
          return [409, JSON.stringify({ error: "stale", page: now })];
        if (w.__refusePages) return [400, '{"error":"bad-spec"}'];
        pageList[i] = { ...now, ...patch, version: ((now.version as number) ?? 1) + 1 };
        return [200, JSON.stringify({ page: pageList[i] })];
      };
      /** The boxes written in the rows below, by `<row> <field>`: «Hoy» and what was left undone say them. */
      const boxes = new Map<string, boolean>();
      // The user's collections as databases (apps/server/src/data.ts), kept in memory.
      const libros = {
        id: "t_libro",
        key: "libros",
        name: "Libros",
        icon: "📚",
        titleField: "f_titulo",
        count: 3,
        level: "visible",
        fields: [
          { id: "f_titulo", key: "titulo", name: "Título", type: "text" },
          {
            id: "f_estado",
            key: "estado",
            name: "Estado",
            type: "select",
            options: [
              { id: "o_pendiente", name: "Pendiente" },
              { id: "o_leyendo", name: "Leyendo" },
              { id: "o_leido", name: "Leído" },
            ],
          },
          { id: "f_paginas", key: "paginas", name: "Páginas", type: "number" },
          { id: "f_fin", key: "fin", name: "Terminado", type: "date" },
          { id: "f_fav", key: "fav", name: "Favorito", type: "checkbox" },
          // A relation to the same collection (books that go together), edited with the picker.
          {
            id: "f_relacionado",
            key: "relacionado",
            name: "Relacionado",
            type: "relation",
            relation: { target: "t_libro", many: true },
          },
        ],
        rowUi: { open: true, hidden: [] as string[] },
      };
      // A collection from the vault's private/ (Colecciones lists it, locked).
      const documentos = {
        id: "t_private_documentos",
        name: "Documentos",
        icon: "",
        titleField: "f_title",
        count: 2,
        level: "private",
        zone: "private",
        fields: [{ id: "f_title", key: "title", name: "Título", type: "text" }],
        rowUi: { open: false, hidden: [] as string[] },
      };
      // Two agenda collections with their roles (task 47): tasks keep a box, events a day and hours; their keys
      // differ, so a correction between them has to move the day and the hours by their roles.
      const tareas = {
        id: "t_tareas",
        key: "tareas",
        name: "Tareas",
        icon: "",
        titleField: "f_tt",
        count: 0,
        level: "visible",
        fields: [
          { id: "f_tt", key: "titulo", name: "Título", type: "text" },
          { id: "f_tdia", key: "dia", name: "Día", type: "date" },
          { id: "f_tini", key: "inicio", name: "Inicio", type: "time" },
          { id: "f_tfin", key: "fin", name: "Fin", type: "time" },
          { id: "f_thecha", key: "hecha", name: "Hecha", type: "checkbox" },
        ],
        roles: { date: "f_tdia", time: "f_tini", endTime: "f_tfin", done: "f_thecha" } as Record<
          string,
          string
        >,
        // Boni Calendar shows it (D-64: while it has a day).
        calendar: true,
        rowUi: { open: false, hidden: [] as string[] },
      };
      const eventos = {
        id: "t_eventos",
        key: "eventos",
        name: "Eventos",
        icon: "",
        titleField: "f_et",
        count: 0,
        level: "visible",
        fields: [
          { id: "f_et", key: "titulo", name: "Título", type: "text" },
          { id: "f_efecha", key: "fecha", name: "Fecha", type: "date" },
          { id: "f_ehora", key: "hora", name: "Hora de inicio", type: "time" },
          { id: "f_ehfin", key: "hora_fin", name: "Hora de fin", type: "time" },
        ],
        roles: { date: "f_efecha", time: "f_ehora", endTime: "f_ehfin" } as Record<string, string>,
        calendar: true,
        rowUi: { open: false, hidden: [] as string[] },
      };
      // In a mother «Agenda» (F6): her daughters carry her id as their parent.
      const mother = {
        id: "t_agenda",
        key: "agenda",
        name: "Agenda",
        icon: "",
        titleField: "f_at",
        count: 0,
        level: "visible",
        fields: [{ id: "f_at", key: "titulo", name: "Título", type: "text" }],
        rowUi: { open: false, hidden: [] as string[] },
      };
      const viaje = {
        id: "t_gastos_viaje",
        key: "gastos_viaje",
        name: "Gastos de viaje",
        icon: "",
        titleField: "f_gc",
        count: 0,
        level: "visible",
        fields: [
          { id: "f_gc", key: "concepto", name: "Concepto", type: "text" },
          { id: "f_gd", key: "dia", name: "Día", type: "date" },
          { id: "f_gi", key: "importe", name: "Importe", type: "money" },
          { id: "f_gk", key: "categoria", name: "Categoría", type: "select" },
        ],
        roles: { date: "f_gd", amount: "f_gi", category: "f_gk" } as Record<string, string>,
        rowUi: { open: false, hidden: [] as string[] },
        ...(typeof opts.travel === "object" ? opts.travel : {}),
      };
      const visitas = {
        id: "t_visitas",
        key: "visitas",
        name: "Visitas",
        icon: "",
        titleField: "f_vt",
        count: 0,
        level: "visible",
        fields: [
          { id: "f_vt", key: "titulo", name: "Título", type: "text" },
          { id: "f_vlat", key: "lat", name: "Lat", type: "number" },
          { id: "f_vlon", key: "lon", name: "Lon", type: "number" },
          { id: "f_vm", key: "metros", name: "Metros", type: "number" },
          { id: "f_vc", key: "correo", name: "Correo", type: "email" },
        ],
        rowUi: { open: false, hidden: [] as string[] },
      };
      const agenda =
        opts.agenda === "mother"
          ? [mother, { ...tareas, parent: "t_agenda" }, { ...eventos, parent: "t_agenda" }]
          : opts.agenda
            ? [tareas, eventos]
            : [];
      // The mail's collection (apps/server/src/mail.ts), read only and opened as a mail (D-22), with one mail.
      const correos = {
        // As the server makes it: a generated id, and the key the planner names it by.
        id: "t_01m6correo",
        key: "correo",
        name: "Correos",
        icon: "",
        titleField: "f_asunto",
        count: 1,
        level: "visible",
        fields: [
          { id: "f_asunto", key: "asunto", name: "Asunto", type: "text" },
          { id: "f_de", key: "de", name: "De", type: "email" },
          { id: "f_de_nombre", key: "de_nombre", name: "Nombre", type: "text" },
          { id: "f_para", key: "para", name: "Para", type: "text" },
          { id: "f_cc", key: "cc", name: "Cc", type: "text" },
          { id: "f_fecha", key: "fecha", name: "Fecha", type: "datetime" },
          { id: "f_adjuntos", key: "adjuntos", name: "Adjuntos", type: "text" },
          { id: "f_id_mensaje", key: "id_mensaje", name: "Id del mensaje", type: "text" },
          {
            id: "f_archivos",
            key: "archivos",
            name: "Archivos",
            type: "relation",
            relation: { target: "t_archivo", many: true },
          },
        ],
        rowUi: { open: true, hidden: [] as string[] },
        readOnly: true,
        view: "mail",
      };
      // The account's files, where a mail's attachments are kept (apps/server/src/mail.ts).
      const archivos = {
        id: "t_archivo",
        name: "Archivos",
        icon: "",
        titleField: "f_title",
        count: 2,
        level: "visible",
        fields: [
          { id: "f_title", key: "title", name: "Título", type: "text" },
          { id: "f_boni_file", key: "boni_file", name: "Archivo", type: "file" },
          { id: "f_folder", key: "folder", name: "Carpeta", type: "text" },
        ],
        rowUi: { open: true, hidden: [] as string[] },
      };
      const fileRows = [
        {
          id: "a1",
          values: { f_title: "actas.pdf", f_boni_file: "sha-actas", f_folder: "correo/2026-10" },
          updated: 7,
        },
        {
          id: "a2",
          values: {
            f_title: "orden-del-dia.docx",
            f_boni_file: "sha-orden",
            f_folder: "correo/2026-10",
          },
          updated: 7,
        },
        // An image the mail showed in place (task 48): kept as a file, painted after the text.
        {
          id: "a3",
          values: { f_title: "foto.png", f_boni_file: "sha-foto", f_folder: "correo/2026-10" },
          updated: 7,
        },
        // Images of a note's text (task 2h).
        ...Array.from({ length: opts.images?.count ?? 0 }, (_, i) => ({
          id: `i${i + 1}`,
          values: {
            f_title: `foto-${String(i + 1).padStart(2, "0")}.png`,
            f_boni_file: `sha-img-${i + 1}`,
            f_folder: "notas",
          },
          updated: 7,
        })),
      ].map((r) => ({
        ...r,
        values: { ...r.values, f_title: opts.fileTitles?.[r.id] ?? r.values.f_title },
      }));
      const mailRow = {
        id: "m1",
        values: {
          f_asunto: "Actas pendientes",
          f_de: "coordinacion@example.edu",
          f_de_nombre: "Coordinación de ejemplo",
          f_para: "ejemplo@example.edu",
          f_fecha: "2026-10-27T09:15:00Z",
          f_adjuntos: "actas.pdf, orden-del-dia.docx, foto.png",
          f_id_mensaje: "m1@example.com",
          f_archivos: ["a1", "a2", "a3"],
        },
        updated: 7,
        // As Gmail's text part writes it: a placeholder where the image was, and the earlier message quoted.
        body: "Hola, antes del jueves revisad las actas, por favor.\n\n[image: foto.png]\n\nGracias.\n\n<b>no es html</b>\n\nEl lun, 26 oct 2026, 18:02, Lucía Ejemplo <lucia.ejemplo@example.com> escribió:\n> Os paso las actas del tribunal.\n> Un saludo",
      };
      const today = new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date());
      const dayAtStart = new Date().getDate();
      let rows: { id: string; values: Record<string, unknown>; updated: number; body?: string }[] =
        [
          {
            id: "r1",
            values: {
              f_titulo: "Rayuela",
              f_estado: "o_leyendo",
              f_paginas: 600,
              f_relacionado: opts.rayuelaNames ?? ["r2"],
            },
            updated: 3,
            // The lines its History (ROW_HISTORY) says who wrote.
            body:
              opts.rayuelaBody ??
              "Boni es el núcleo: un servidor, una cuenta.\n\nPropuesta del correo: revisar el presupuesto.\n\n- 24 oct: «Modelos» desplegado.\n",
          },
          {
            id: "r2",
            values: { f_titulo: "Ficciones", f_estado: "o_leido", f_fin: today },
            updated: 2,
          },
          { id: "r3", values: { f_titulo: "Pedro Páramo", f_estado: "o_pendiente" }, updated: 1 },
          ...Array.from({ length: opts.books ?? 0 }, (_, i) => ({
            id: `b${i + 4}`,
            values: {
              f_titulo: `Libro de ejemplo ${i + 4}`,
              f_estado: ["o_pendiente", "o_leyendo", "o_leido"][i % 3],
              f_paginas: 100 + ((i * 37) % 900),
              f_fin: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
              f_fav: i % 5 === 0,
              ...(opts.booksName ? { f_relacionado: [opts.booksName] } : {}),
            },
            updated: -i,
          })),
        ];
      for (const [name, type, value] of opts.bookColumns ?? []) {
        const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        (libros.fields as object[]).push({ id: `f_${key}`, key, name, type });
        if (value !== undefined && rows[0]) rows[0].values[`f_${key}`] = value;
      }
      if (opts.alerts) {
        (libros.fields as { id: string; key: string; name: string; type: string }[]).push({
          id: "f_aviso",
          key: "aviso",
          name: "Aviso",
          type: "datetime",
        });
        for (const r of rows) if (opts.alerts[r.id]) r.values.f_aviso = opts.alerts[r.id];
      }
      const gone: typeof rows = [];
      /** The rows after each deleted one. */
      const after: Record<string, string[]> = {};
      // Each change of the books' rows, in order: how many there are is the version (`changesSince`). «$page» and
      // «$types» are a page's and a collection's, which are no row.
      const rowLog: string[] = [];
      // What an answer about the books was made of (apps/server/src/data.ts, `madeOf`): with `blocks`, by block.
      const madeOfBooks = (blocks?: string[]) =>
        opts.changes && !opts.beforeMade
          ? {
              version: rowLog.length,
              reads: blocks ? Object.fromEntries(blocks.map((b) => [b, ["t_libro"]])) : ["t_libro"],
            }
          : {};
      /** The titles the books had before, by a change of theirs here (packages/store/src/formerTitles.ts, task 341). */
      const calledBefore: [title: string, id: string][] = [];
      const renamedFrom = (title: string) =>
        rows
          .filter((r) => calledBefore.some(([was, id]) => was === title && id === r.id))
          .filter((r) => String(r.values.f_titulo ?? "").toLowerCase() !== title)
          .map((r) => ({
            id: r.id,
            type: "t_libro",
            collection: "Libros",
            title: String(r.values.f_titulo ?? ""),
            updated: Date.UTC(2026, 9, 20, 9),
            was: true,
          }));
      const plain = (x: unknown) =>
        String(x ?? "")
          .trim()
          .toLowerCase();
      /** One in the trash was called that too. */
      const binnedFrom = (title: string) =>
        calledBefore.some(([was, id]) => was === title && !rows.some((r) => r.id === id));
      // «Memoria» as apps/server/src/memories.ts answers it; each change's «Deshacer» is what there was before it.
      type Memory = Record<string, unknown> & { id: string; version: number };
      let memories = (opts.memories === null ? null : structuredClone(opts.memories ?? [])) as
        | Memory[]
        | null;
      const memoryUndos = new Map<number, Memory[]>();
      // «Hoy» as apps/server/src/leftUndone.ts changes it; each change's «Deshacer» is what there was before it.
      let left = structuredClone(opts.left ?? null);
      let devices: NonNullable<typeof opts.devices> | null = null;
      let freePrefs = {
        start: "09:00",
        end: "21:00",
        days: [0, 1, 2, 3, 4, 5, 6],
        min: 60,
        without: [] as string[],
      };
      let calls: CallSettings | null = null;
      /** The calls he tried whose logs his phone gave (D-186). */
      let trialIds: string[] = [];
      let situations: SituationView[] | null = null;
      let intention: Intention | null = null;
      let places: NamedPlace[] = structuredClone(opts.named ?? []);
      /** Those that wait in the trash with each stretch. */
      const cutPlaces = new Map<number, NamedPlace[]>();
      let leftNotice: { on: boolean; at: string; next: number; zone: string } | null = null;
      let movedToday: unknown[] = [];
      const leftUndos = new Map<number, () => void>();
      const leftAnswer = (method: string, p: string, body: unknown): [number, string] | null => {
        if (method !== "POST") return null;
        if (p === "api/data/audit/undo") {
          const seq = (body as { seqs: number[] }).seqs[0] as number;
          const back = leftUndos.get(seq);
          if (!back) return null;
          back();
          leftUndos.delete(seq);
          rowLog.push("$today");
          return [200, '{"undone":1}'];
        }
        if (p !== "api/data/today") return null;
        const b = body as { id: string; day: string; time: string | null; to: string };
        const was = left ?? [];
        const x = was.find((y) => y.id === b.id && y.day === b.day && y.time === (b.time ?? null));
        if (!x || (b.to === "today" && x.moves === false)) return [409, '{"error":"changed"}'];
        const undo = 700 + leftUndos.size;
        const before = movedToday;
        leftUndos.set(undo, () => {
          left = was;
          movedToday = before;
        });
        left = was.filter((y) => y !== x);
        if (b.to === "today")
          movedToday = [...before, { ...x, task: true, done: false, doneField: "f_fav" }];
        rowLog.push("$today");
        return [200, JSON.stringify({ undo: [undo] })];
      };
      const memoryAnswer = (
        method: string,
        p: string,
        path: string,
        body: unknown,
      ): [number, string] | null => {
        if (p === "api/data/audit/undo" && memoryUndos.size) {
          const was = memoryUndos.get((body as { seqs: number[] }).seqs[0] as number);
          if (!was) return null;
          // Taken back, it is one more version of it.
          memories = was.map((m) => ({ ...m, version: m.version + 2 }));
          rowLog.push("$memory");
          return [200, '{"undone":1}'];
        }
        const at = /^api\/data\/memories(?:\/([^/]+))?$/.exec(p);
        if (!at) return null;
        if (!memories) return [404, '{"error":"not-found"}'];
        if (!at[1]) return [200, JSON.stringify({ memories })];
        const now = memories.find((m) => m.id === at[1]);
        if (!now) return [404, '{"error":"not-found"}'];
        const b = (body ?? {}) as { version?: number; text?: string; part?: string };
        const version =
          b.version ?? Number(new URLSearchParams(path.split("?")[1] ?? "").get("version"));
        if (version !== now.version) return [409, '{"error":"changed"}'];
        const undo = 900 + memoryUndos.size;
        memoryUndos.set(undo, memories);
        rowLog.push("$memory");
        if (method === "DELETE") {
          memories = memories.filter((m) => m !== now);
          return [200, JSON.stringify({ undo })];
        }
        const memory = {
          ...now,
          version: now.version + 1,
          ...(b.part ? { part: b.part } : {}),
          ...(b.text !== undefined
            ? {
                text: b.text,
                ...(b.text !== now.text ? { changed: Date.now() } : {}),
                ...(now.state === "asks" ? { state: "used" } : {}),
              }
            : {}),
        };
        memories = memories.map((m) => (m === now ? memory : m));
        return [200, JSON.stringify({ memory, undo })];
      };
      /** The books' titles by id, for what points to them. */
      const titlesOf = () =>
        // One in the trash has its title still, as `asShown` (apps/server/src/data.ts) gives it; one of another
        // collection, its own.
        Object.fromEntries([
          ...(opts.collections ?? []).flatMap((c) =>
            c.rows.map((r) => [r.id, String(r.values[String(c.type.titleField)] ?? "")]),
          ),
          ...[...rows, ...gone].map((r) => [r.id, String(r.values.f_titulo ?? "")]),
        ]);
      /** The books whose relation names a row (packages/views/src/records.ts, `relatedGroups`). */
      /** `show`: how many are asked for (packages/views/src/records.ts `readShow`). */
      const booksNaming = (id: string, show = 0) => {
        const by = rows.filter((r) => ((r.values.f_relacionado ?? []) as string[]).includes(id));
        const it = { type: "t_libro", collection: libros.name, field: "f_relacionado" };
        const its = by.map((r) => ({ id: r.id, title: r.values.f_titulo }));
        return by.length
          ? [
              {
                ...it,
                fieldName: "Relacionado",
                count: by.length,
                rows: its.slice(0, Math.max(50, show)),
              },
            ]
          : [];
      };
      /** What was deleted for good, for what points to it (`asShown`). */
      const purgedIds = () => (purged.size && !opts.purgeUnsaid ? { purged: [...purged] } : {});
      let rowSeq = 0;
      // The tree (apps/server/src/data.ts `treeOf`): each collection's mother and whether its notes show in the
      // sidebar (a folder of notes by default), and the records with a note. Collections made here are empty.
      const madeCols: {
        id: string;
        /** What a step names it by, as each of its columns'. */
        key?: string;
        name: string;
        icon: string;
        titleField: string;
        count: number;
        level: string;
        fields: { id: string; key?: string; name: string; type: string }[];
        rowUi: { open: boolean; hidden: string[] };
      }[] = [];
      // «Formulario rápido» as the server gives and answers it (apps/server/src/quickForm.ts): each collection's choice,
      // what the app is told of it, and its form, of the columns it asks for.
      const quicks = { ...opts.quick };
      type Quickable = {
        id: string;
        name: string;
        titleField?: string;
        form?: string;
        roles?: { date?: string };
        system?: unknown;
        rowUi?: { hidden: string[] };
        fields: {
          id: string;
          name: string;
          type: string;
          options?: { id: string; name: string }[];
          relation?: { target: string; many?: boolean };
        }[];
      };
      const withQuick = <T extends object>(col: T) => {
        const c = col as unknown as Quickable;
        if (c.system || c.id === "t_01m6correo") return col;
        const own = quicks[c.id] ?? { on: false };
        const { on, label } = own;
        const name = label ?? (c.form ? "Apuntar gasto" : c.name);
        const said = { on, screen: c.form ?? `capture-${c.id}`, name, ...(label ? { label } : {}) };
        if (c.form) return { ...col, quick: said };
        const fits = c.fields.filter((f) => !["file", "dates"].includes(f.type));
        const may = [
          ...fits.filter((f) => f.id === c.titleField),
          ...fits.filter((f) => f.id !== c.titleField),
        ].map((f) => f.id);
        const skip = own.skip ?? c.rowUi?.hidden ?? [];
        return { ...col, quick: { ...said, asks: may.filter((id) => !skip.includes(id)), may } };
      };
      let ownCharts = opts.charts as ({ id: string } & Record<string, unknown>)[] | undefined;
      const quickable = () =>
        [...userCols(), ...(opts.collections ?? []).map((c) => c.type)].map(
          (c) =>
            withQuick(c) as unknown as Quickable & {
              quick: { on: boolean; screen: string; name: string; asks?: string[] };
            },
        );
      const quickScreen = (id: string) => {
        const c = quickable().find((x) => x.quick.screen === id && x.quick.asks);
        if (!c) return null;
        const fields = (c.quick.asks ?? []).flatMap((fid) => {
          const f = c.fields.find((x) => x.id === fid);
          if (!f) return [];
          const base = { id: f.id, label: f.name, required: false, help: null, visible_when: null };
          const list = (f.options ?? []).map((o) => ({ value: o.id, label: o.name, icon: null }));
          if (f.id === c.titleField) return [{ ...base, type: "text", required: true }];
          if (f.type === "number" || f.type === "money")
            return [
              { ...base, type: "amount", currency: f.type === "money" ? "EUR" : "", min: null },
            ];
          if (f.type === "checkbox") return [{ ...base, type: "toggle", default: false }];
          if (f.type === "date")
            return c.roles?.date === f.id
              ? [{ ...base, type: "date", default: "today" }]
              : [{ ...base, type: "text", column: "date", default: null }];
          if (f.type === "select")
            return [{ ...base, type: "choice", style: "chips", options: list }];
          if (f.type === "relation")
            return [
              {
                ...base,
                type: f.relation?.many ? "multi_choice" : "choice",
                source: `rows-${c.id}.${f.id}`,
                searchable: true,
                ...(f.relation?.many ? {} : { style: "dropdown" }),
              },
            ];
          const typed = ["time", "datetime", "duration", "url", "email", "phone"].includes(f.type);
          return [
            {
              ...base,
              type: "text",
              multiline: f.type === "longtext",
              ...(typed ? { column: f.type, default: null } : {}),
            },
          ];
        });
        const form = { type: "form", id: "record", flat: true, fields };
        const submit = { action: id, label: "Guardar" };
        return { api_version: "1", id, title: c.quick.name, components: [{ ...form, submit }] };
      };
      const parents: Record<string, string> = {};
      const eye: Record<string, boolean> = { t_libro: false, t_private_documentos: true };
      const treeNotes = [
        {
          id: "r1",
          type: "t_libro",
          title: "Rayuela",
          ai: ["mcp:claude-ejemplo", "model:planner:anthropic/claude-opus-5-5"],
          aiAt: Date.UTC(2026, 9, 24, 10),
        },
        {
          id: "d1",
          type: "t_private_documentos",
          title: "Contrato de ejemplo",
          ai: [],
          aiAt: null,
        },
        { id: "d2", type: "t_private_documentos", title: "Póliza de ejemplo", ai: [], aiAt: null },
        ...(opts.treeNotes ?? []).map((n) => ({ ...n, ai: [], aiAt: null })),
      ];
      const madeRows: {
        id: string;
        type: string;
        values: Record<string, unknown>;
        body: string;
      }[] = [];
      const userCols = () => [
        libros,
        documentos,
        ...agenda,
        ...(opts.travel ? [viaje] : []),
        ...(opts.places ? [visitas] : []),
        ...(opts.filesInTree || opts.archive ? [archivos] : []),
        ...madeCols,
      ];
      const ownViews = ownViewsServer(
        structuredClone(opts.ownViews ?? []),
        () => [...userCols(), ...(opts.collections ?? []).map((c) => c.type)] as never,
        () => pageList as never,
      );
      /** The kind each column of a part's conditions had when it was set (`filterReads`). */
      const askedOf = new Map<string, (string | undefined)[]>();
      type Rule = { id: string; filter: { field: string }[]; level: string; holds?: string };
      type Ruled = { level?: string; fields: { id: string; type: string }[]; rules?: Rule[] };
      const kindsIn = (c: Ruled, r: Rule) =>
        r.filter.map((x) => c.fields.find((f) => f.id === x.field)?.type);
      if (opts.bookRules) {
        const all = opts.bookRules.map((r, i) => ({ ...r, id: `r_b${i}` }));
        Object.assign(libros, { rules: all });
        for (const r of all) askedOf.set(r.id, kindsIn(libros, r));
      }
      /** The parts of a collection, one whose column changed saying that it holds for every record or for none. */
      const partsOf = (c: Ruled) => {
        const rank = (l = "visible") => ["visible", "opaque", "restricted", "private"].indexOf(l);
        return (c.rules ?? []).map((r) =>
          !askedOf.has(r.id) || String(askedOf.get(r.id)) === String(kindsIn(c, r))
            ? r
            : { ...r, holds: rank(r.level) > rank(c.level) ? "all" : "none" },
        );
      };
      const own = (id: string) =>
        (id === "t_libro"
          ? rows.length
          : id === documentos.id
            ? 2
            : id === archivos.id
              ? fileRows.length
              : 0) + madeRows.filter((r) => r.type === id).length;
      const deep = (id: string): number =>
        own(id) +
        userCols()
          .filter((c) => parents[c.id] === id)
          .reduce((n, c) => n + deep(c.id), 0);
      /** The refusal of deleting a collection that is not empty: one with others inside says them by name (`data.ts`). */
      const notEmpty = (id: string): [number, string] => {
        const inside = userCols().filter((c) => parents[c.id] === id);
        return [
          409,
          JSON.stringify({
            error: "not-empty",
            ...(inside.length ? { inside: inside.slice(0, 3).map((c) => c.name) } : {}),
          }),
        ];
      };
      const treeAnswer = (type: string | null): [number, string] => {
        const notes = treeNotes.concat(
          madeRows
            .filter((r) => r.body)
            .map((r) => ({
              id: r.id,
              type: r.type,
              title: String(r.values.f_titulo ?? ""),
              ai: [],
              aiAt: null,
            })),
        );
        if (type) return [200, JSON.stringify({ notes: notes.filter((n) => n.type === type) })];
        return [
          200,
          JSON.stringify({
            collections: [
              ...userCols().map((c) => ({
                id: c.id,
                ...(parents[c.id] ? { parent: parents[c.id] } : {}),
                name: c.name,
                icon: c.icon,
                count: deep(c.id),
                level: c.level,
                notes: eye[c.id] ?? true,
              })),
              ...(opts.collections ?? [])
                .filter((c) => c.inTree)
                .map((c) => ({
                  id: c.type.id,
                  name: c.type.name,
                  icon: "",
                  count: c.rows.length,
                  level: "visible",
                  notes: false,
                })),
            ],
            notes: notes.filter((n) => eye[n.type] ?? true),
          }),
        ];
      };
      // What `sharedPages` keeps of Libros between requests: read before each one, written after a change.
      const SHARED_LIBROS = "boni-e2e-libros";
      const readLibros = () => {
        const kept = opts.sharedPages ? localStorage.getItem(SHARED_LIBROS) : null;
        if (kept) [libros.fields, rows] = JSON.parse(kept);
      };
      const keepLibros = () => {
        if (opts.sharedPages)
          localStorage.setItem(SHARED_LIBROS, JSON.stringify([libros.fields, rows]));
      };
      const goneCols: { id: string; name: string; type: string }[] = [];
      // A column's changes of kind, by the operation the server answers: its kind before and the values it emptied.
      const kindUndos = new Map<
        number,
        {
          field: string;
          type: string;
          /** A list's values as they were, when the change was one of them out (task 219). */
          options?: { id: string; name: string }[];
          /** What it linked to, when it was a relation (task 298). */
          relation?: unknown;
          values: [number, unknown][];
          /** The column's values as the change left them: one written since refuses the undo. */
          left: string;
          done?: boolean;
        }
      >();
      // «Mis datos» (apps/server/src/myData.ts): a row per page and collection kept here, then Boni's; a change to a
      // row is done to what it is, with the server's rules (a name used once, a private one not lowered from here,
      // only an empty collection deleted).
      const MY = "t_sys_datos";
      const R = "sys_data_";
      const LEVELS = ["visible", "opaque", "restricted", "private"];
      const LEVEL_NAMES = ["Visible", "Opaca", "Restringida", "Privada"];
      const levelId = (l: string) => `o_nivel_${l}`;
      // Boni's own rows change nowhere here.
      const BONI_FIXED = ["f_titulo", "f_madre", "f_nivel", "f_barra"];
      const whoId = (id: string) => `o_w_${id.replace(/[^a-z0-9]/gi, "_")}`;
      const usageOf = () =>
        ((opts.usage as { types?: object } | undefined)?.types ?? {}) as Record<
          string,
          { reads: { id: string; name: string }[]; writes: { id: string; name: string }[] }
        >;
      const goneMine: (typeof madeCols)[number][] = [];
      const parentOf = (c: { id: string; parent?: string }) => parents[c.id] ?? c.parent;
      const myRows = () => {
        const out: {
          id: string;
          values: Record<string, unknown>;
          updated: number;
          fixed?: string[];
        }[] = [];
        const own = pageList.filter((x) => !x.template);
        const walkPages = (parent: unknown, depth: number) => {
          for (const x of own.filter((y) =>
            parent === null
              ? !y.parent || !own.some((z) => z.id === y.parent)
              : y.parent === parent,
          )) {
            out.push({
              id: `${R}${x.id}`,
              values: {
                f_titulo: x.title,
                f_tipo: "o_tipo_pagina",
                ...(x.parent && own.some((z) => z.id === x.parent)
                  ? { f_madre: `${R}${x.parent}` }
                  : {}),
              },
              updated: 0,
              // A page has no level and no eye (as the server's `dataRowFixed` says).
              fixed: ["f_nivel", "f_barra"],
            });
            if (depth < 6) walkPages(x.id, depth + 1);
          }
        };
        walkPages(null, 0);
        const cols = userCols() as { id: string; name: string; level: string; parent?: string }[];
        const isRoot = (c: (typeof cols)[number]) => {
          const m = parentOf(c);
          return !m || !cols.some((y) => y.id === m);
        };
        const walk = (parent: string | null) => {
          for (const c of cols
            .filter((x) => (parent === null ? isRoot(x) : parentOf(x) === parent))
            .sort((a, z) => a.name.localeCompare(z.name, "es"))) {
            const u = usageOf()[c.id];
            out.push({
              id: `${R}${c.id}`,
              values: {
                f_titulo: c.name,
                f_tipo: "o_tipo_coleccion",
                ...(isRoot(c) ? {} : { f_madre: `${R}${parentOf(c)}` }),
                f_nivel: levelId(c.level),
                f_notas: deep(c.id),
                f_barra: eye[c.id] ?? true,
                ...(u?.reads.length ? { f_lee: u.reads.map((w) => whoId(w.id)) } : {}),
                ...(u?.writes.length ? { f_escribe: u.writes.map((w) => whoId(w.id)) } : {}),
              },
              updated: 0,
            });
            walk(c.id);
          }
        };
        walk(null);
        for (const x of pageList.filter((y) => y.template))
          out.push({
            id: `${R}${x.id}`,
            values: { f_titulo: x.title, f_tipo: "o_tipo_boni" },
            updated: 0,
            fixed: BONI_FIXED,
          });
        for (const x of boni as { id: string; name: string; count?: number }[])
          out.push({
            id: `${R}${x.id}`,
            values: {
              f_titulo: x.name,
              f_tipo: "o_tipo_boni",
              f_nivel: levelId("private"),
              f_notas: x.count ?? 0,
            },
            updated: 0,
            fixed: BONI_FIXED,
          });
        return out;
      };
      // Its views and what this device's head keeps (task 69), kept as the server keeps any collection's.
      let myUi: { open: boolean; hidden: string[]; views?: unknown[] } = {
        open: false,
        hidden: [],
      };
      const myType = () => {
        const who = new Map<string, string>();
        for (const u of Object.values(usageOf()))
          for (const w of [...u.reads, ...u.writes]) who.set(whoId(w.id), w.name);
        const whoOptions = [...who].map(([id, name]) => ({ id, name }));
        return {
          id: MY,
          key: "datos",
          name: "Mis datos",
          icon: "🗂️",
          titleField: "f_titulo",
          count: myRows().length,
          level: "private",
          rules: [],
          rowUi: myUi,
          system: true,
          editable: ["f_titulo", "f_madre", "f_nivel", "f_barra"],
          fields: [
            { id: "f_titulo", key: "titulo", name: "Nombre", type: "text" },
            {
              id: "f_tipo",
              key: "tipo",
              name: "Tipo",
              type: "select",
              options: [
                { id: "o_tipo_pagina", name: "Página" },
                { id: "o_tipo_coleccion", name: "Colección" },
                { id: "o_tipo_boni", name: "De Boni" },
              ],
            },
            {
              id: "f_madre",
              key: "madre",
              name: "Padre",
              type: "relation",
              relation: { target: MY, many: false },
            },
            {
              id: "f_nivel",
              key: "nivel",
              name: "Nivel",
              type: "select",
              options: LEVELS.map((l, i) => ({ id: levelId(l), name: LEVEL_NAMES[i] })),
            },
            { id: "f_notas", key: "notas", name: "Elementos", type: "number" },
            { id: "f_barra", key: "barra", name: "En la barra", type: "checkbox" },
            {
              id: "f_lee",
              key: "lee",
              name: "Leída por",
              type: "multiselect",
              options: whoOptions,
            },
            {
              id: "f_escribe",
              key: "escribe",
              name: "Escrita por",
              type: "multiselect",
              options: whoOptions,
            },
            { id: "f_origen", key: "origen", name: "Origen", type: "select", options: [] },
          ],
        };
      };
      const myAnswer = (method: string, p: string, body?: unknown): [number, string] | null => {
        const values = ((body ?? {}) as { values?: Record<string, unknown> }).values ?? {};
        const rowOf = (id: string) =>
          JSON.stringify({ row: myRows().find((r) => r.id === id) ?? null });
        if (p === `api/data/types/${MY}/rows` && method === "GET") {
          const list = myRows();
          return [
            200,
            JSON.stringify({
              rows: list,
              titles: Object.fromEntries(list.map((r) => [r.id, String(r.values.f_titulo)])),
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        }
        if (p === `api/data/types/${MY}/rows` && method === "POST") {
          const taken = (n: string) => userCols().some((c) => sameName(c.name, n));
          let name = "Nueva colección";
          for (let n = 2; taken(name); n++) name = `Nueva colección ${n}`;
          const id = `t_hecha_${madeCols.length + goneMine.length + 1}`;
          madeCols.push({
            id,
            name,
            icon: "",
            titleField: "f_titulo",
            count: 0,
            level: "visible",
            fields: [{ id: "f_titulo", name: "Título", type: "text" }],
            rowUi: { open: false, hidden: [] },
          });
          return [200, rowOf(`${R}${id}`)];
        }
        const m = /^api\/data\/rows\/(sys_data_[^/]+?)(\/restore)?$/.exec(p);
        if (!m) return null;
        const id = m[1]!;
        const target = id.slice(R.length);
        const col = userCols().find((c) => c.id === target) as
          | { id: string; name: string; level: string }
          | undefined;
        const page = pageList.find((x) => x.id === target);
        if (m[2] && method === "POST") {
          const i = goneMine.findIndex((c) => c.id === target);
          if (i >= 0) madeCols.push(...goneMine.splice(i, 1));
          const j = trash.findIndex((x) => x.id === target);
          if (j >= 0) pageList.push(...trash.splice(j, 1));
          return [200, "{}"];
        }
        if (!col && !page) return [400, '{"error":"read-only"}'];
        if (method === "DELETE") {
          if (page) {
            pageList.splice(pageList.indexOf(page), 1);
            trash.push(page);
            return [200, "{}"];
          }
          const i = madeCols.findIndex((c) => c.id === target);
          if (
            i < 0 ||
            deep(target) > 0 ||
            treeNotes.some((n) => n.type === target) ||
            userCols().some((c) => parents[c.id] === target)
          )
            return notEmpty(target);
          goneMine.push(...madeCols.splice(i, 1));
          return [200, "{}"];
        }
        for (const [f, v] of Object.entries(values)) {
          if (f === "f_titulo") {
            const name = String(v).trim();
            if (page) page.title = name;
            else if (col) col.name = name;
          } else if (f === "f_madre") {
            const to = typeof v === "string" ? v.slice(R.length) : null;
            if (page) page.parent = to;
            else if (col) {
              if (to) parents[col.id] = to;
              else delete parents[col.id];
            }
          } else if (f === "f_nivel" && col) {
            const level = String(v).replace("o_nivel_", "");
            if (col.level === "private" && level !== "private") return [409, '{"error":"locked"}'];
            col.level = level;
          } else if (f === "f_barra" && col) eye[col.id] = Boolean(v);
          else return [400, '{"error":"read-only"}'];
        }
        return [200, rowOf(id)];
      };
      // «Automatizaciones» (apps/server/src/automationsCollection.ts): a row per automation (AU-61), the newest first;
      // never a draft parsed.
      const FL = "t_sys_flujos";
      const AR = "sys_auto_";
      type AutoHere = {
        id: string;
        rev: number;
        doc: { name: string; steps: { id: string; type: string }[] } & Record<string, unknown>;
        places: { step: string; x: number; y: number }[];
        updated: number;
        deleted: boolean;
        /** E: what a test answers, the tests kept, the fields of the last, and each tested step as it was. */
        spec?: NonNullable<Options["automations"]>[number]["test"];
        tests: Record<string, Record<string, unknown>>;
        tested: Record<string, Record<string, unknown>>;
        prints: Record<string, string>;
        /** F14d: the versions, each the document it published, and the switch. */
        versions: {
          n: number;
          at: number;
          doc: AutoHere["doc"];
          by?: string;
          names?: Record<string, Record<string, string>>;
          flow?: number;
        }[];
        enabled: boolean;
        publish?: Record<string, unknown>;
        run?: { refused?: string; problems?: Record<string, unknown>[]; gives?: Partial<FakeRun> };
        asks?: NonNullable<Options["automations"]>[number]["asks"];
        feeds?: Record<string, Record<string, unknown>>;
        /** A test answered `running` (task 347): how many answers are left until its own, and what was asked. */
        late?: { test: string; left: number; body: Record<string, unknown> };
        /** F14d P2: its runs (each view asked counted, for `advancing`) and the draft's pins (AU-93). */
        runs: (FakeRun & { seenAt?: number })[];
        pins: Record<string, { at: number; out: Record<string, number>; stale: boolean }>;
        /** F16 P1: one of Boni's, and the conversion it came from. */
        boni?: boolean;
        conversion?: NonNullable<Options["automations"]>[number]["conversion"];
      };
      const autoDoc = (id: string, name: string, trigger?: string | null) => ({
        format: 1,
        id,
        version: 0,
        name,
        steps: trigger
          ? [{ id: "s_inicio", name: "Disparado por el usuario", type: trigger, params: {} }]
          : [],
        arrows: [],
        settings: {},
      });
      const autos: AutoHere[] = (opts.automations ?? []).map((a) => ({
        id: a.id,
        rev: 1,
        doc: a.steps
          ? ({
              ...autoDoc(a.id, a.name),
              steps: a.steps,
              arrows: a.arrows ?? [],
            } as AutoHere["doc"])
          : autoDoc(a.id, a.name, a.trigger),
        places: a.places ?? [],
        updated: a.updated ?? 0,
        deleted: a.deleted ?? false,
        spec: a.test,
        tests: {},
        tested: a.test?.tested ?? {},
        prints: {},
        versions: [],
        enabled: false,
        publish: a.publish,
        run: a.run,
        feeds: a.feeds,
        asks: [...(a.asks ?? [])],
        runs: (a.runs ?? []).map((r) => ({ ...r })),
        pins: {},
        boni: a.boni,
        conversion: a.conversion ? { ...a.conversion } : undefined,
      }));
      const functions = (opts.functions ?? []).map((f) => ({
        id: f.id,
        rev: f.rev ?? 1,
        fn: f.fn as { name: string },
        usedBy: f.usedBy ?? [],
        deleted: false,
      }));
      /** «Funciones» (apps/server/src/automations/functions.ts); what is no function was refused before (T-28). */
      const functionAnswer = (
        method: string,
        id: string,
        back: boolean,
        body: unknown,
      ): [number, string] => {
        record("__automations", `${method} functions${id && `/${id}`}${back ? "/restore" : ""}`);
        if (w.__automationsDown) return [503, '{"error":"unavailable"}'];
        const no: [number, string] = [404, '{"error":"not-found"}'];
        if (opts.functions === null) return no;
        const alive = functions.filter((f) => !f.deleted);
        const taken = (name: string) => alive.some((f) => f.fn.name === name && f.id !== id);
        if (method === "GET") return [200, JSON.stringify({ functions: alive })];
        if (opts.sharedDevice) return [200, '{"refused":"not-personal"}'];
        const b = (body ?? {}) as { fn: { name: string }; rev?: number };
        if (id === "test") return [200, JSON.stringify({ results: w.__functionResults ?? [] })];
        const f = functions.find((x) => x.id === id);
        if (id && !f) return no;
        if (!f) {
          if (taken(b.fn.name)) return [200, '{"refused":"taken"}'];
          if (alive.length >= 200) return [200, '{"refused":"full","max":200}'];
          const made = `n_01jejemplo${String(functions.length + 1).padStart(4, "0")}`;
          functions.push({ id: made, rev: 1, fn: b.fn, usedBy: [], deleted: false });
          return [200, JSON.stringify({ id: made, rev: 1 })];
        }
        if (method === "PUT") {
          if (taken(b.fn.name)) return [200, '{"refused":"taken"}'];
          if (f.deleted || b.rev !== f.rev) return [200, '{"refused":"stale"}'];
          f.fn = b.fn;
          f.rev++;
          return [200, JSON.stringify({ id, rev: f.rev })];
        }
        if (back && taken(f.fn.name)) return [200, '{"refused":"taken"}'];
        f.deleted = !back;
        return [200, '{"ok":true}'];
      };
      /** The functions a document calls, by name, each with its print (`publish.ts`): what runs of it, as text. */
      const printsOf = (doc: unknown): Record<string, string> => {
        const text = JSON.stringify(doc);
        return Object.fromEntries(
          functions
            .filter((f) => !f.deleted && text.includes(`$fn('${f.fn.name}'`))
            .map((f) => {
              const { about: _a, tests: _t, ...runs } = f.fn as Record<string, unknown>;
              return [f.fn.name, JSON.stringify(runs)];
            }),
        );
      };
      const packages = (opts.packages?.installed ?? []).map((p) => ({ deleted: false, ...p }));
      /** «Paquetes» (apps/server/src/automations/packages.ts); a file that is none was refused before (T-28). */
      const packageAnswer = (
        method: string,
        at: string,
        back: boolean,
        body: unknown,
      ): [number, string] => {
        record("__automations", `${method} packages${at && `/${at}`}${back ? "/restore" : ""}`);
        if (w.__automationsDown) return [503, '{"error":"unavailable"}'];
        const no: [number, string] = [404, '{"error":"not-found"}'];
        if (opts.packages === null) return no;
        const ok = (x: unknown): [number, string] => [200, JSON.stringify(x)];
        if (method === "GET")
          return ok({
            packages: packages.filter((p) => !p.deleted),
            offer: {
              automations: autos
                .filter((a) => !a.deleted && !a.boni)
                .map((a) => ({ id: a.id, name: a.doc.name })),
              pages: pages.map((p) => ({ id: p.id, title: p.title, icon: p.icon ?? "" })),
              views: opts.packages?.views,
            },
          });
        if (opts.sharedDevice) return ok({ refused: "not-personal" });
        const b = (body ?? {}) as { choose?: string[]; seen?: string };
        const nothing = {
          automations: [],
          templates: [],
          collections: [],
          functions: [],
          pages: [],
        };
        if (at === "file")
          return ok(opts.packages?.made ?? { text: "{}", holds: nothing, left: [] });
        const seen = `${(w as { __packageSeen?: string }).__packageSeen ?? "visto"}:${(b.choose ?? []).join()}`;
        const plan = opts.packages?.plan;
        if (at === "preview")
          return ok({
            about: "",
            functions: [],
            pages: [],
            before: null,
            automations: [],
            ...plan,
            collections: (plan?.collections ?? []).map((c) =>
              b.choose?.includes(c.id as string)
                ? { ...c, use: "new", as: `${c.name as string} (2)` }
                : c,
            ),
            seen,
          });
        if (!at) {
          if (b.seen !== seen) return ok({ refused: "stale" });
          const made = {
            deleted: false,
            id: `k_01jejemplo${packages.length + 1}`,
            name: plan?.name ?? "Ejemplo",
            about: "",
            installed: Date.now(),
            automations: (plan?.automations ?? [])
              .filter((a) => !a.template)
              .map((a, i) => ({ id: `a_01jpaquete${i}`, name: a.name, state: "unpublished" })),
            pages: [],
            functions: [],
            collections: [],
            templates: [],
          };
          packages.unshift(made);
          return ok(made);
        }
        const p = packages.find((x) => (x as { id?: string }).id === at && x.deleted === back);
        if (!p) return no;
        p.deleted = !back;
        return ok(back ? p : { stays: opts.packages?.stays ?? [] });
      };
      let conversionClosed = opts.conversionClosed ?? null;
      for (const [i, a] of autos.entries()) {
        const p = opts.automations?.[i]?.published;
        if (!p) continue;
        for (let n = 1; n <= p.versions; n++)
          a.versions.push({
            n,
            at: 1_700_000_000_000 + n * 86_400_000,
            doc: { ...a.doc, ...p.docs?.[n], version: n },
            by: p.by?.[n],
            names: n === p.versions ? p.names : undefined,
            flow: opts.automations?.[i]?.conversion?.flows?.[n],
          });
        a.enabled = p.enabled ?? true;
      }
      // A year of hourly runs (A-15): made up before the oldest given, each one row created.
      for (const [i, a] of autos.entries()) {
        const n = opts.automations?.[i]?.manyRuns ?? 0;
        const oldest = Math.min(Date.now(), ...a.runs.map((r) => r.at));
        for (let k = 1; k <= n; k++)
          a.runs.push({
            id: `r_01jhora${String(k).padStart(6, "0")}`,
            at: oldest - k * 3_600_000,
            state: "done",
            version: a.versions.at(-1)?.n ?? 1,
            startedBy: "schedule",
            ms: 900,
            line: {
              writes: [{ collection: "c_tareas", name: "Tareas", action: "create", n: 1 }],
              asked: [],
              outside: false,
            },
          });
      }
      /** The draft against a version: what a print sees (no `version`), as the server's `isSame` does. */
      const sameDoc = (x: AutoHere["doc"], y: AutoHere["doc"]) =>
        JSON.stringify({ ...x, version: 0, id: "" }) ===
        JSON.stringify({ ...y, version: 0, id: "" });
      const runningOf = (a: AutoHere) => a.versions.at(-1) ?? null;
      /** What makes a step's test stale (AU-91): anything but its name and its place. */
      const printOf = (step: Record<string, unknown>) =>
        JSON.stringify({ ...step, name: undefined });
      const testRows = (spec: AutoTestSpec | undefined, key: string) => {
        const r = spec?.rows?.[key];
        return r === undefined ? null : r;
      };
      const countOf = (r: ReturnType<typeof testRows>) =>
        r === null ? 0 : Array.isArray(r) ? r.length : r.count;
      const sideCounts = (spec: AutoTestSpec | undefined, side: "in" | "out") => {
        const out: Record<string, number> = {};
        for (const k of Object.keys(spec?.rows ?? {}))
          if (k.startsWith(`${side}:`)) out[k.slice(side.length + 1)] = countOf(testRows(spec, k));
        return out;
      };
      const stepTest = (spec: AutoTestSpec, at: number) => ({
        state: spec.state ?? "done",
        at,
        ms: spec.ms ?? 120,
        in: spec.in ?? sideCounts(spec, "in"),
        out: spec.out ?? sideCounts(spec, "out"),
        retries: 0,
        failed: 0,
        wouldWrite: spec.wouldWrite ?? 0,
        ...(spec.error ? { error: spec.error } : {}),
        ...(spec.console ? { console: spec.console } : {}),
        ...(spec.reads ? { reads: spec.reads } : {}),
        ...(spec.would ? { would: spec.would } : {}),
        ...(spec.agent ? { agent: spec.agent } : {}),
        ...(spec.ai ? { ai: spec.ai } : {}),
        ...(spec.ask ? { ask: spec.ask } : {}),
        ...(spec.notices ? { notices: spec.notices } : {}),
        ...(spec.shown ? { shown: spec.shown } : {}),
        ...(spec.pageSet ? { pageSet: spec.pageSet } : {}),
        ...(spec.web ? { web: spec.web } : {}),
        ...(spec.prepared ? { prepared: spec.prepared } : {}),
        ...(spec.called ? { called: spec.called } : {}),
        ...(spec.wait ? { wait: spec.wait } : {}),
        ...(spec.batch ? { batch: spec.batch } : {}),
        stale: false,
      });
      const stepsBefore = (a: AutoHere, step: string) => {
        const arrows = (a.doc.arrows ?? []) as { from: { step: string }; to: { step: string } }[];
        const seen = new Set<string>();
        const walk = (id: string) => {
          for (const x of arrows)
            if (x.to.step === id && !seen.has(x.from.step)) {
              seen.add(x.from.step);
              walk(x.from.step);
            }
        };
        walk(step);
        return seen;
      };
      const stepsAfter = (a: AutoHere, step: string) => {
        const arrows = (a.doc.arrows ?? []) as { from: { step: string }; to: { step: string } }[];
        const seen = new Set<string>();
        const walk = (id: string) => {
          for (const x of arrows)
            if (x.from.step === id && !seen.has(x.to.step)) {
              seen.add(x.to.step);
              walk(x.to.step);
            }
        };
        walk(step);
        return seen;
      };
      for (const a of autos)
        if (a.spec?.kept !== undefined)
          for (const s of a.doc.steps) {
            const spec = a.spec.steps[s.id];
            if (!spec || (a.spec.keptOnly && !a.spec.keptOnly.includes(s.id))) continue;
            a.tests[s.id] = stepTest(spec, a.spec.kept);
            a.prints[s.id] = printOf(s);
          }
      const autoTrigger = (a: AutoHere) => {
        const first = a.doc.steps[0]?.type ?? "—";
        // As the server says them (`TRIGGER_NAMES`).
        const said: Record<string, string> = {
          manual: "Disparado por el usuario",
          "boni.mail": "Llega un correo",
          "boni.mailbox": "Llega correo al buzón",
          "boni.decisions": "Cuando tus decisiones lo piden",
          "boni.spending": "El gasto llega al aviso",
        };
        return said[first] ?? first;
      };
      const liveAutos = () => autos.filter((a) => !a.deleted).sort((a, z) => z.updated - a.updated);
      const autoView = (a: AutoHere) =>
        JSON.stringify({
          id: a.id,
          rev: a.rev,
          automation: a.doc,
          places: a.places,
          tests: a.tests,
          tested: a.tested,
          pins: a.pins ?? {},
          device: "d_portatil",
          updated: a.updated,
          conversion: a.conversion
            ? {
                state: a.conversion.state,
                at: a.conversion.at,
                changes: a.conversion.changes ?? [],
                skipped: a.conversion.skipped ?? 0,
              }
            : null,
          boni: a.boni === true,
        });
      /** The steps in the order a run reaches them: from the first trigger along the arrows, then the rest. */
      const orderOf = (a: AutoHere) => {
        const arrows = (a.doc.arrows ?? []) as { from: { step: string }; to: { step: string } }[];
        const out: string[] = [];
        const first = a.doc.steps[0]?.id;
        const queue = first ? [first] : [];
        while (queue.length) {
          const s = queue.shift() as string;
          if (out.includes(s)) continue;
          out.push(s);
          for (const x of arrows) if (x.from.step === s) queue.push(x.to.step);
        }
        return out;
      };
      const isEnded = (state: string) => !["queued", "running"].includes(state);
      /**
       * A fake run as it is now: an advancing one runs a step a second from the first time its view is asked (the
       * browser asks again every 2.5 s while it is under way), then ends as `state`.
       */
      const runState = (a: AutoHere, r: AutoHere["runs"][number]) => {
        const final = r.state ?? "done";
        const given = r.steps === null ? null : (r.steps ?? null);
        const made = (id: string) =>
          given?.[id] ?? {
            state: "done",
            in: { main: 1 },
            out: { main: 1 },
            ms: 100,
            retries: 0,
            failed: 0,
            asked: 0,
          };
        const order = orderOf(a);
        if (!r.advancing) {
          const steps: Record<string, Record<string, unknown>> = {};
          if (given) for (const id of Object.keys(given)) steps[id] = made(id);
          return { state: final, step: r.step ?? null, steps, done: isEnded(final) };
        }
        const k = r.seenAt === undefined ? -1 : Math.floor((Date.now() - r.seenAt) / 1_000);
        if (k >= order.length) {
          const steps: Record<string, Record<string, unknown>> = {};
          for (const id of order) steps[id] = made(id);
          return { state: final, step: r.step ?? null, steps, done: isEnded(final) };
        }
        const steps: Record<string, Record<string, unknown>> = {};
        for (const id of order.slice(0, Math.max(0, k))) steps[id] = made(id);
        const at = order[Math.max(0, k)] as string;
        if (k >= 0) steps[at] = { ...made(at), state: "running", out: {} };
        return { state: k < 0 ? "queued" : "running", step: k < 0 ? null : at, steps, done: false };
      };
      const runWrote = (r: AutoHere["runs"][number]) => r.wrote ?? !!r.line?.writes.length;
      const runSummary = (a: AutoHere, r: AutoHere["runs"][number]) => {
        const now = runState(a, r);
        const ms = r.ms ?? 900;
        return {
          id: r.id,
          automation: a.id,
          version: r.test ? null : (r.version ?? a.versions.at(-1)?.n ?? null),
          test: !!r.test,
          state: now.state,
          startedBy: r.startedBy ?? (r.test ? "test" : "user"),
          device: "d_portatil",
          at: r.at,
          started: now.state === "queued" || now.state === "missed" ? null : r.at + 40,
          ended: now.done ? r.at + 40 + ms : null,
          ms: now.done ? ms : null,
          step: now.step,
          error: now.done ? (r.error ?? null) : null,
          line:
            (now.done || r.line?.waits) && !r.test
              ? (r.line ?? { writes: [], asked: [], outside: false })
              : null,
          undone: r.undone ?? null,
          retryOf: r.retryOf ?? null,
          until: r.until ?? null,
          slot: null,
          notice: now.done ? (r.notice ?? null) : null,
          ...(r.held ? { held: r.held } : {}),
          ...(r.page ? { page: r.page } : {}),
          ...(r.from ? { from: r.from } : {}),
          ...(r.change ? { change: r.change } : {}),
        };
      };
      /**
       * His pages and the automations (F17, apps/server/src/automations/pages.ts): the published ones open to pages
       * («La pueden iniciar») with what a button fills and the blocks they show something in, and each one's buttons.
       */
      const openToPages = (a: AutoHere) => {
        const doc = a.deleted ? undefined : a.versions.at(-1)?.doc;
        const from = doc?.steps.find((s) => {
          const params = (s as { params?: { startFrom?: unknown } }).params;
          return (
            s.type === "manual" &&
            Array.isArray(params?.startFrom) &&
            params.startFrom.includes("page")
          );
        }) as { id: string; params: { fields?: Record<string, unknown>[] } } | undefined;
        return doc && from ? { doc, from } : null;
      };
      /** Every automation that runs, as another may call it (apps/server/src/automations/calls.ts, `callables`). */
      const callable = () =>
        [...autos]
          .sort((a, b) => a.doc.name.localeCompare(b.doc.name, "es"))
          .flatMap((a) => {
            const doc = a.deleted || a.boni ? undefined : a.versions.at(-1)?.doc;
            if (!doc) return [];
            const params = (s: { type: string }) =>
              ((s as { params?: Record<string, unknown> }).params ?? {}) as Record<string, unknown>;
            const from = doc.steps.find((s) => s.type === "manual");
            const asks = from ? params(from) : {};
            return [
              {
                id: a.id,
                name: doc.name,
                enabled: a.enabled,
                open: Array.isArray(asks.startFrom) && asks.startFrom.includes("automation"),
                fields: ((asks.fields ?? []) as Record<string, unknown>[]).map((x) => ({
                  key: x.key,
                  name: x.name,
                  type: x.type ?? "text",
                  ...(x.collection ? { collection: x.collection } : {}),
                })),
                calls: doc.steps.flatMap((s) =>
                  s.type === "call" && params(s).automation ? [params(s).automation] : [],
                ),
              },
            ];
          });
      const buttonsOf = (id: string) =>
        pageList.flatMap((p) => {
          const spec = p.spec as
            | { onOpen?: { flow: string }; blocks?: Record<string, unknown>[] }
            | undefined;
          const at = { page: p.id, title: p.title };
          return [
            ...(spec?.onOpen?.flow === id ? [{ ...at, block: "", button: "", event: "open" }] : []),
            ...(spec?.blocks ?? []).flatMap((b) =>
              b.type === "action" && b.does === "flow" && b.flow === id
                ? [{ ...at, block: b.id, button: b.label }]
                : (b.onChange as { flow?: string } | undefined)?.flow === id
                  ? [{ ...at, block: b.id, button: b.name, event: "change" }]
                  : [],
            ),
          ];
        });
      /** What an automation does that wants his word (`doesAlone`): told here from the types of its steps. */
      const doesAlone = (steps: { type: string }[]) => {
        const is = (...types: string[]) => steps.some((s) => types.includes(s.type));
        return [
          ...(steps.some(
            (s) =>
              s.type === "collection" &&
              ["create", "update", "delete"].includes(
                String((s as { params?: { action?: string } }).params?.action),
              ),
          ) || is("situationSet")
            ? ["writes"]
            : []),
          ...(is("agent", "extract", "classify", "summarize", "write") ? ["ai"] : []),
          ...(is("notify", "ask") ? ["tells"] : []),
        ];
      };
      /** Whether a block may take its data from it (`onlyReads`). */
      const onlyReads = (steps: { type: string }[]) =>
        !doesAlone(steps).length &&
        !steps.some((s) => ["pageShow", "pageSet", "pageOpen"].includes(s.type));
      const pagesAndAutomations = () => ({
        startable: autos.flatMap((a) => {
          const open = openToPages(a);
          if (!open) return [];
          return [
            {
              id: a.id,
              name: open.doc.name,
              enabled: a.enabled,
              inputs: (open.from.params.fields ?? []).map((f) => ({
                key: f.key,
                name: f.name,
                type: f.type ?? "text",
                ...(f.type === "row" && !opts.beforeFeeds ? { collection: f.collection } : {}),
              })),
              shows: open.doc.steps.flatMap((s) => {
                const { page, block } = (s as { params?: Record<string, unknown> }).params ?? {};
                return s.type === "pageShow" && page && block ? [{ page, block }] : [];
              }),
              ...(opts.beforeEvents
                ? {}
                : {
                    sets: open.doc.steps.flatMap((s) => {
                      const { page, control } =
                        (s as { params?: Record<string, unknown> }).params ?? {};
                      return s.type === "pageSet" && control ? [{ page, block: control }] : [];
                    }),
                    does: doesAlone(open.doc.steps),
                  }),
              ...(opts.beforeEvents || opts.beforeFeeds
                ? {}
                : { feeds: onlyReads(open.doc.steps), trigger: open.from.id }),
            },
          ];
        }),
        buttons: Object.fromEntries(autos.map((a) => [a.id, buttonsOf(a.id)])),
        ...(opts.beforeEvents ? {} : { events: true }),
        ...(opts.beforeEvents || opts.beforeCalls ? {} : { callable: callable() }),
        ...(!opts.situations
          ? { situations: null }
          : {
              situations: (situations ?? opts.situations).map(({ id, name }) => ({
                id,
                name,
              })),
            }),
        ...(opts.beforeEvents || opts.beforeFeeds
          ? {}
          : {
              knows: [
                "rows",
                "feeds",
                "open",
                "names",
                ...(opts.beforeAssistant ? [] : ["assistant"]),
                ...(opts.beforeCalls || opts.beforeChanges ? [] : ["changes"]),
                ...(opts.calls === null || opts.beforeCalls ? [] : ["calls"]),
                ...(opts.situations ? ["situations"] : []),
                ...(opts.beforeWebs
                  ? []
                  : [
                      "web",
                      ...(opts.beforeWebPages ? [] : ["web-page"]),
                      ...(opts.sharedDevice ? [] : ["web-allow"]),
                      ...(opts.webs && !opts.sharedDevice ? ["web-keys"] : []),
                    ]),
                // Only of who has a mailbox (IN-25).
                ...(opts.mail ? ["mail"] : []),
              ],
            }),
      });
      /**
       * A button of a page that names an automation, pressed (buttons.ts), or with `event` what the page starts by itself
       * (apps/server/src/automations/pageEvents.ts); null when it runs something of before.
       */
      const pressedAutomation = (body: unknown): [number, string] | null => {
        const b = (body ?? {}) as {
          page?: string;
          block?: string;
          event?: "change" | "open";
          once?: string;
        };
        const at = pageList.find((x) => x.id === b.page);
        const spec = at?.spec as
          | { onOpen?: Record<string, unknown>; blocks?: Record<string, unknown>[] }
          | undefined;
        const blocks = spec?.blocks;
        const own = blocks?.find((x) => x.id === b.block);
        const set = b.event === "open" ? spec?.onOpen : own?.onChange;
        if (b.event && at && !set) return [200, '{"automation":null}'];
        const button: Record<string, unknown> | undefined = b.event
          ? { id: "", label: own?.name, ...own, ...(set as Record<string, unknown>), does: "flow" }
          : own;
        const a = button?.does === "flow" ? autos.find((x) => x.id === button.flow) : undefined;
        if (!at || !blocks || !button || !a || opts.beforePages) return null;
        const no = (error: string, more = {}): [number, string] => [
          409,
          JSON.stringify({ error, ...more }),
        ];
        const open = openToPages(a);
        if (!open)
          return no(a.deleted ? "no-flow" : a.versions.length ? "not-for-pages" : "unpublished");
        if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
        if (!a.enabled) return no("off");
        const again = startedOnce(a, b.once);
        if (again) {
          const was = {
            id: a.id,
            name: open.doc.name,
            run: again.id,
            state: runState(a, again).state,
          };
          return [200, JSON.stringify({ automation: was })];
        }
        const does = b.event ? doesAlone(open.doc.steps) : [];
        if (does.length && button.acts !== true)
          return no("needs-word", { automation: a.id, does });
        const passed = Object.values((button.inputs ?? {}) as Record<string, unknown>);
        const values = Object.fromEntries(
          blocks
            .filter((x) => x.type === "control" && passed.includes(`$${x.id}`))
            .map((x) => [x.id, x.value ?? ""]),
        );
        const fields = Object.fromEntries(
          Object.entries((button.inputs ?? {}) as Record<string, unknown>).map(([k, v]) => [
            k,
            typeof v === "string" && v.startsWith("$") ? values[v.slice(1)] || null : v,
          ]),
        );
        const gone = open.doc.steps.find((s) => {
          const at = (s as { params?: Record<string, unknown> }).params ?? {};
          const there = pageList.find((x) => x.id === at.page)?.spec as
            | { blocks?: { id: string }[] }
            | undefined;
          return s.type === "pageShow" && !there?.blocks?.some((x) => x.id === at.block);
        });
        if (gone)
          return no("invalid", {
            automation: a.id,
            problems: [{ code: "block.unknown", step: gone.id, param: "block" }],
          });
        const run = startRun(a, {
          id: `r_01jpagina${String(a.runs.length + 1).padStart(4, "0")}`,
          at: Date.now(),
          version: a.versions.at(-1)?.n,
          trigger: open.from.id,
          fields,
          page: {
            page: at.id as string,
            title: String(at.title ?? ""),
            block: button.id as string,
            button: String((b.event ? own?.name : button.label) ?? ""),
            ...(b.event ? { event: b.event } : {}),
          },
          values,
          ...a.run?.gives,
        });
        if ("refused" in run) return no("running", { automation: a.id, run: run.run });
        starts.set(`${a.id} ${b.once}`, run.id);
        record(
          "__pressed",
          JSON.stringify({ ...(b.event ? { event: b.event } : {}), button: b.block, fields }),
        );
        const started = { id: a.id, name: open.doc.name, run: run.id, state: "queued" };
        return [200, JSON.stringify({ automation: started })];
      };
      /** The last each block was fed, by page and block. */
      const fed = new Map<string, Record<string, unknown>>();
      /** `POST /api/pages/:id/feed` (AU-135): what each block takes from its automation, and why another got none. */
      const feedAnswer = (id: string): [number, string] => {
        if (opts.beforePages || opts.beforeFeeds) return [404, '{"error":"not-found"}'];
        if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
        const spec = pageList.find((x) => x.id === id)?.spec as
          | { blocks?: Record<string, unknown>[] }
          | undefined;
        if (!spec) return [404, '{"error":"not-found"}'];
        const problems: Record<string, unknown>[] = [];
        for (const b of spec.blocks ?? []) {
          const feed = b.feed as { flow: string; inputs?: Record<string, unknown> } | undefined;
          if (!feed) continue;
          const a = autos.find((x) => x.id === feed.flow);
          const open = a && openToPages(a);
          const error =
            !a || a.deleted
              ? "no-flow"
              : !a.versions.length
                ? "unpublished"
                : !open
                  ? "not-for-pages"
                  : !a.enabled
                    ? "off"
                    : !onlyReads(open.doc.steps)
                      ? "not-reads"
                      : null;
          const values = Object.values(feed.inputs ?? {}).map((v) =>
            typeof v === "string" && v.startsWith("$")
              ? ((spec.blocks ?? []).find((x) => x.id === v.slice(1))?.value ?? "")
              : v,
          );
          record("__fed", JSON.stringify({ block: b.id, values, ...(error ? { error } : {}) }));
          const content = a?.feeds?.[String(values[0] ?? "")] ?? a?.feeds?.[""];
          if (error || !a || !content) problems.push({ block: b.id, error: error ?? "failed" });
          else
            fed.set(`${id}/${b.id}`, {
              block: b.id,
              content,
              at: Date.now(),
              automation: a.id,
              run: "",
              values: {},
            });
        }
        const [, shown] = shownAnswer("GET", id);
        const ids = (spec.blocks ?? []).flatMap((b) => (b.feed ? [String(b.id)] : []));
        return [200, JSON.stringify({ ...JSON.parse(shown), problems, ...madeOfBooks(ids) })];
      };
      /** The results put away with «Quitar», by run and block. */
      const putAway = new Set<string>();
      /** `GET /api/pages/:id/shown` and its DELETE: the last result of each block, of the runs that ended. */
      const shownAnswer = (method: string, id: string, block?: string): [number, string] => {
        if (opts.beforePages) return [404, '{"error":"not-found"}'];
        if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
        const last = new Map<string, Record<string, unknown>>();
        const names: Record<string, string> = {};
        for (const a of autos)
          for (const r of [...a.runs].sort((x, y) => x.at - y.at)) {
            if (r.page?.page !== id || !runState(a, r).done || r.state === "failed") continue;
            for (const s of r.shows ?? [])
              last.set(s.block, {
                block: s.block,
                content: s.content,
                at: r.at,
                automation: a.id,
                run: r.id,
                values: r.values,
              });
            names[a.id] = a.doc.name;
          }
        if (method === "DELETE") {
          const was = last.get(block ?? "");
          if (was) putAway.add(`${was.run}/${block}`);
          record("__shownDropped", `${id}/${block}`);
          return [200, '{"ok":true}'];
        }
        const blocks = (
          pageList.find((x) => x.id === id)?.spec as { blocks?: unknown[] } | undefined
        )?.blocks as { id: string; feed?: { flow: string } }[] | undefined;
        const feedOf = (block: unknown) => blocks?.find((b) => b.id === block)?.feed?.flow;
        const shown = [...last.values()].filter(
          (s) => !putAway.has(`${s.run}/${s.block}`) && !feedOf(s.block),
        );
        for (const [at, f] of fed)
          if (at.startsWith(`${id}/`) && feedOf(f.block) === f.automation) {
            shown.push(f);
            names[f.automation as string] =
              autos.find((a) => a.id === f.automation)?.doc.name ?? "";
          }
        return [200, JSON.stringify({ shown, names })];
      };
      /** `shown` of `GET api/data/changes`: another one when a page's results change; nothing with none. */
      const shownMark = (): { shown?: string } => {
        if (opts.beforePages) return {};
        const all = autos.flatMap((a) =>
          a.runs.flatMap((r) =>
            r.page && runState(a, r).done && r.state !== "failed"
              ? (r.shows ?? []).map((s) => `${r.id}/${s.block}`)
              : [],
          ),
        );
        const left = all.filter((x) => !putAway.has(x));
        return left.length ? { shown: left.join(" ") } : {};
      };
      /** `shared` of the same: another one when what others share with this account changes; nothing with none. */
      const theirsMark = (): { shared?: string } => {
        const said = opts.shared ? sharedAnswer("GET", "api/shared", null)?.[1] : undefined;
        return said && said !== '{"collections":[]}' ? { shared: textMark(said) } : {};
      };
      /** `names` of the rows and of what changed: a higher one after any automation is published (task 335). */
      const namesMark = () => autos.reduce((n, a) => n + (a.versions.at(-1)?.n ?? 0), 0);
      /** The automation that made the books' third row, by the name it runs with; the test's own, or invented here. */
      const bookMaker = () => {
        const a = autos.find((x) => x.id === "au_libros");
        return (a?.versions.at(-1)?.doc ?? a?.doc)?.name ?? "Leer libros";
      };
      /** The runs whose `sets` are in the page already. */
      const putIn = new Set<string>();
      const runViewOf = (a: AutoHere, r: AutoHere["runs"][number]) => {
        if (r.state === "waiting" && !r.asks && r.goesOn && (r.until ?? 0) <= Date.now())
          Object.assign(r, r.goesOn);
        const now = runState(a, r);
        // Ended, its «Poner valor» has put what it puts: the page is another version (AU-134).
        const page = now.done && r.sets ? pageList.find((p) => p.id === r.page?.page) : undefined;
        for (const s of (page && r.sets) || []) {
          const spec = page?.spec as { blocks: Record<string, unknown>[] };
          const step = a.doc.steps.find((x) => x.type === "pageSet")?.id ?? "";
          const pageSet = {
            page: page?.id,
            control: s.block,
            held: s.value,
            said: s.value,
            ...(s.kept ? { set: false, kept: true } : { set: true }),
          };
          now.steps[step] = { ...now.steps[step], pageSet };
          if (putIn.has(r.id) || s.kept) continue;
          (page as { spec: unknown }).spec = {
            ...spec,
            blocks: spec.blocks.map((x) => (x.id === s.block ? { ...x, value: s.value } : x)),
          };
          (page as { version?: number }).version =
            ((page as { version?: number }).version ?? 1) + 1;
        }
        if (page) putIn.add(r.id);
        const doc = r.test
          ? a.doc
          : (a.versions.find((v) => v.n === (r.version ?? a.versions.at(-1)?.n))?.doc ?? a.doc);
        return {
          run: runSummary(a, r),
          automation: doc,
          trigger: r.trigger ?? a.doc.steps[0]?.id ?? "",
          fields: r.fields ?? {},
          steps: now.steps,
          undoable: !r.test && now.done && runWrote(r) && !r.undone,
          wrote: runWrote(r),
          published: a.versions.at(-1)?.n ?? null,
          proposal: r.proposal ?? null,
          ...(r.reply ? { reply: r.reply } : {}),
          asks: r.asks ?? [],
          ...(opts.beforeStop
            ? {}
            : r.state === "waiting"
              ? { canStop: true, ...(r.opens ? { mayOpen: true } : {}) }
              : r.opens && now.done
                ? { opens: r.opens }
                : {}),
        };
      };
      /**
       * A run's proposal decided in the inbox (AU-193): accepted, what it asked is what it wrote, undone with it;
       * rejected, it says so. When the inbox's answer was an error: «stale» (a row changed since) leaves it no longer
       * valid, any other (a shared device's refusal) leaves it waiting.
       */
      const runProposalDecided = (
        proposal: string,
        how: "accept" | "reject",
        failed: string | null,
      ) => {
        for (const a of autos)
          for (const r of a.runs) {
            if (r.proposal?.id !== proposal) continue;
            if (failed) {
              if (failed === "stale") r.proposal = { id: proposal, status: "stale" };
              continue;
            }
            r.proposal = { id: proposal, status: how === "accept" ? "accepted" : "rejected" };
            // Accepted, what it saved is undone with the run; its line keeps what it said when it ended, as the
            // server's does (runs.ts `lineOf` is written once).
            if (how === "accept") r.wrote = true;
          }
      };
      /** A run «Ejecutar» or «Reintentar» starts: refused while another is under way (one at a time, S2). */
      /** The automations by the app's word for their first draft, as the runs below. */
      const madeWith: Record<string, string> = {};
      /** The runs by the app's word for their start (apps/server/src/automations/once.ts): sent again, the same run. */
      const starts = new Map<string, string>();
      const startedOnce = (a: AutoHere, once: unknown) =>
        once ? a.runs.find((r) => r.id === starts.get(`${a.id} ${once}`)) : undefined;
      const startRun = (a: AutoHere, r: FakeRun) => {
        const live = a.runs.find((x) => !runState(a, x).done);
        if (live) return { refused: "running", run: live.id };
        const made: AutoHere["runs"][number] = { ...r, advancing: true, seenAt: undefined };
        a.runs.push(made);
        return made;
      };
      // «Conexiones» (D-183): the keys as the server gives them, and each one's own text, which only a step's test reads.
      let webKeys: WebKeyInfo[] = (opts.webs?.keys ?? []).map((k) => ({ ...k }));
      const secrets: Record<string, string> = {};
      let websOn = true;
      const asksWeb = (doc: AutoHere["doc"] | undefined) =>
        (doc?.steps ?? []).filter((s) => s.type === "web") as unknown as {
          id: string;
          params: { address?: unknown; key?: string };
        }[];
      const hostsOf = (doc: AutoHere["doc"] | undefined) =>
        asksWeb(doc).flatMap(({ params: { address } }) => {
          const first = Array.isArray(address) ? address[0] : address;
          const host = typeof first === "string" && /^https:\/\/([^/?#]+)/.exec(first)?.[1];
          return host || [];
        });
      const websAnswer = (method: string, p: string, body: unknown): [number, string] => {
        const key = /^api\/agent\/webs\/keys\/([^/]+)$/.exec(p)?.[1];
        if (method !== "GET" && opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
        if (key) {
          const { key: secret, ...b } = (body ?? {}) as Omit<WebKeyInfo, "id"> & { key?: string };
          webKeys = webKeys.filter((k) => k.id !== key);
          if (method === "DELETE") delete secrets[key];
          else {
            webKeys.push({ ...b, header: b.header ?? "Authorization", id: key });
            if (secret) secrets[key] = secret;
          }
        } else if (method === "PUT") websOn = (body as { on: boolean }).on;
        const asking = autos.filter((a) => !a.deleted && !a.boni);
        return [
          200,
          JSON.stringify({
            on: websOn,
            askers: asking
              .filter((a) => a.enabled && hostsOf(runningOf(a)?.doc).length)
              .map((a) => ({ id: a.id, name: a.doc.name, hosts: hostsOf(runningOf(a)?.doc) })),
            ...(opts.sharedDevice
              ? {}
              : {
                  keys: [...webKeys].sort((x, y) => x.name.localeCompare(y.name)),
                  connections: asking
                    .flatMap((a) => {
                      const now = runningOf(a)?.doc;
                      const shown = now ?? a.doc;
                      if (!asksWeb(shown).length) return [];
                      const run = [...a.runs].sort((x, y) => y.at - x.at)[0];
                      // Here nobody has asked for its view: the list is what follows it.
                      if (run?.advancing) run.seenAt ??= Date.now();
                      const is = run && runState(a, run);
                      const e = (run?.error ?? {}) as { web?: unknown; failure?: unknown };
                      const why = e.web ?? e.failure;
                      const steps = [...asksWeb(now), ...asksWeb(a.doc)];
                      return {
                        id: a.id,
                        name: a.doc.name,
                        hosts: hostsOf(shown),
                        published: !!now,
                        enabled: a.enabled,
                        keys: [...new Set(steps.flatMap((s) => s.params.key ?? []))],
                        last:
                          run && is
                            ? {
                                at: run.at,
                                state: is.state,
                                ...(is.done && why ? { why } : {}),
                              }
                            : null,
                      };
                    })
                    .sort((x, y) => x.name.localeCompare(y.name)),
                }),
          }),
        ];
      };
      /** What the invented site answers an automation whose test nobody wrote. */
      const askedSite = (a: AutoHere): AutoHere["spec"] => {
        const site = opts.webs;
        if (!site?.rows) return undefined;
        const steps: Record<string, AutoTestSpec> = {};
        let failed = false;
        for (const s of asksWeb(a.doc)) {
          const { key } = s.params;
          const gone = !!key && !webKeys.some((k) => k.id === key);
          const ok = !gone && (!site.accepts || secrets[key ?? ""] === site.accepts);
          failed ||= !ok;
          steps[s.id] = ok
            ? {
                rows: { "out:main": site.rows.map((json) => ({ json })) },
                web: { tries: 1, status: 200, rows: site.rows.length, lists: site.lists ?? [] },
              }
            : {
                state: "failed",
                error: {
                  code: "step",
                  web: gone ? { code: "web.noKey" } : { code: "web.key", detail: { status: 401 } },
                },
              };
        }
        return { steps, state: failed ? "failed" : "done" };
      };
      const automationAnswer = (
        method: string,
        id: string | undefined,
        rest: string | undefined,
        body: unknown,
        query = "",
      ): [number, string] => {
        // What the app asked of these routes, every method (`window.__automations`: "METHOD id/rest"); with
        // `window.__automationsDown` set, the server is down and each is answered 503; with
        // `window.__automationsRefuse` naming a route's end («/layout»), that route is refused with a 409.
        record("__automations", `${method} ${[id, rest].filter(Boolean).join("")}`.trim());
        if (w.__automationsDown) return [503, '{"error":"unavailable"}'];
        if (rest && w.__automationsRefuse === rest) return [409, '{"error":"conflict"}'];
        const b = (body ?? {}) as {
          automation?: AutoHere["doc"];
          rev?: number;
          name?: string;
          places?: AutoHere["places"];
        };
        const bad: [number, string] = [400, '{"error":"bad-request"}'];
        const gone: [number, string] = [404, '{"error":"not-found"}'];
        // F16 P1 (AU-225): the band's list, by name, each with its runs since and how many failed; «Cerrar» for
        // the account (`window.__autoConversion` has every touch). A shared device is refused (http.ts).
        if (id === "conversion" && !rest) {
          if (method === "GET") {
            const items = autos
              .filter((x) => x.conversion && !x.deleted)
              .map((x) => {
                const c = x.conversion as NonNullable<AutoHere["conversion"]>;
                const since = x.runs.filter((r) => r.at >= c.at);
                return {
                  id: x.id,
                  name: x.doc.name,
                  boni: x.boni === true,
                  state: c.state,
                  at: c.at,
                  changes: c.changes ?? [],
                  skipped: c.skipped ?? 0,
                  runs: since.length,
                  failed: since.filter((r) => r.state === "failed" && !r.held).length,
                };
              })
              .sort((x, y) => x.name.localeCompare(y.name, "es"));
            return [200, JSON.stringify({ closed: conversionClosed, items })];
          }
          if (method !== "POST") return bad;
          if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
          record("__autoConversion", "close");
          conversionClosed ??= Date.now();
          return [200, JSON.stringify({ closed: conversionClosed })];
        }
        if (id === "pages" && !rest) {
          if (method !== "GET") return bad;
          if (opts.beforePages) return gone;
          return [200, JSON.stringify(pagesAndAutomations())];
        }
        if (!id) {
          if (method !== "POST" || !Array.isArray(b.automation?.steps)) return bad;
          // Sent again with its word (`automationOf` of the server), it is the one it made.
          const before = autos.find((x) => x.id === madeWith[b.once ?? ""]);
          if (before) return before.deleted ? gone : [200, autoView(before)];
          const made = `a_01jejemplo${String(autos.length + 1).padStart(4, "0")}`;
          if (b.once) madeWith[b.once] = made;
          const a = {
            id: made,
            rev: 1,
            doc: { ...b.automation, id: made },
            places: [],
            updated: Date.now(),
            deleted: false,
            tests: {},
            tested: {},
            prints: {},
            versions: [],
            enabled: false,
            runs: [],
            pins: {},
          };
          autos.push(a as AutoHere);
          return [200, autoView(a)];
        }
        const a = autos.find((x) => x.id === id);
        if (!a) return gone;
        if (rest === "/restore" && method === "POST") {
          if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
          // Recovered, it comes back off (AU-191), with its draft, versions and runs.
          a.deleted = false;
          a.enabled = false;
          return [200, '{"ok":true}'];
        }
        if (a.deleted) return gone;
        if (!rest && method === "GET") return [200, autoView(a)];
        // A shared device sees and tests; every other touch is refused (decision 13, http.ts).
        if (opts.sharedDevice && method !== "GET" && rest !== "/test")
          return [403, '{"error":"personal-device-only"}'];
        // «Pedir a Boni» and «Escribir con IA» (asking.ts): over the draft it has, and nothing is kept.
        if (rest === "/ask") {
          if (method !== "POST") return bad;
          record("__autoAsk", JSON.stringify(b));
          if (a.boni) return [200, '{"refused":"boni-own"}'];
          if (b.rev !== a.rev) return [200, '{"refused":"stale"}'];
          const said = (a.asks?.length ?? 0) > 1 ? a.asks?.shift() : a.asks?.[0];
          if (!said) return [200, '{"refused":"model","why":"no-model"}'];
          if (!("steps" in said)) return [200, JSON.stringify(said)];
          const { steps, arrows, outside = [] } = said;
          return [200, JSON.stringify({ automation: { ...a.doc, steps, arrows }, outside })];
        }
        // «Publicar» (AU-96): what the screen shows of the draft; publishing it by its `rev`, the first turning it on
        // (AU-194). Every publish asked: `window.__autoPublish`.
        const running = runningOf(a);
        // «Volver a esta» (AU-98): with `?version=`, the screen is about that version's document.
        const asked = new URLSearchParams(query).get("version");
        const old = asked === null ? null : a.versions.find((v) => v.n === Number(asked));
        if (rest === "/publish" && method === "GET") {
          // What each screen asked about (`window.__autoPublishView`): "" for the draft, "version=N" for an old one.
          record("__autoPublishView", query);
          if (asked !== null && !old) return gone;
          const subject = old?.doc ?? a.doc;
          return [
            200,
            JSON.stringify({
              rev: a.rev,
              running: running?.n ?? null,
              first: running === null,
              same: !!running && sameDoc(running.doc, subject),
              diff: null,
              blocks: [],
              looks: [],
              abilities: [],
              outside: [],
              ...(old ? {} : { functions: printsOf(a.doc) }),
              ...(running
                ? {
                    diff: {
                      added: [],
                      removed: [],
                      changed: [],
                      arrows: { added: [], removed: [] },
                      triggers: [],
                      limits: [],
                    },
                  }
                : {}),
              ...a.publish,
              ...(w.__autoBlocks ? { blocks: w.__autoBlocks } : {}),
            }),
          ];
        }
        // `window.__autoStale` naming it: another device saves its draft as it is published. `window.__autoBlocks`:
        // what the server finds that stops it from then on (S1 validates again when it publishes).
        if (rest === "/publish" && method === "POST") {
          const req = (body ?? {}) as {
            rev?: unknown;
            version?: unknown;
            functions?: Record<string, string>;
          };
          record("__autoPublish", JSON.stringify(req));
          // «Volver a esta» (AU-98): that version's document again, as a new one; the draft untouched.
          if (typeof req.version === "number") {
            const v = a.versions.find((x) => x.n === req.version);
            if (!v) return gone;
            if (running && sameDoc(running.doc, v.doc)) return [200, '{"refused":"unchanged"}'];
            const n = (running?.n ?? 0) + 1;
            a.versions.push({ n, at: Date.now(), doc: { ...v.doc, version: n } });
            return [200, JSON.stringify({ version: n, enabled: a.enabled })];
          }
          if (typeof req.rev !== "number") return bad;
          if (w.__autoStale === a.id) {
            w.__autoStale = null;
            a.rev++;
          }
          if (req.rev !== a.rev) return [200, JSON.stringify({ refused: "stale", rev: a.rev })];
          const now = printsOf(a.doc);
          const seen = req.functions ?? now;
          const names = [...new Set([...Object.keys(now), ...Object.keys(seen)])].filter(
            (n) => now[n] !== seen[n],
          );
          if (names.length)
            return [200, JSON.stringify({ refused: "function-changed", names: names.sort() })];
          const blocks = (w.__autoBlocks ?? a.publish?.blocks) as unknown[] | undefined;
          if (blocks?.length)
            return [200, JSON.stringify({ refused: "blocked", problems: blocks })];
          if (running && sameDoc(running.doc, a.doc)) return [200, '{"refused":"unchanged"}'];
          const n = (running?.n ?? 0) + 1;
          a.versions.push({ n, at: Date.now(), doc: { ...a.doc, version: n } });
          if (!running) a.enabled = true;
          return [200, JSON.stringify({ version: n, enabled: a.enabled })];
        }
        if (rest === "/versions" && method === "GET")
          return [
            200,
            JSON.stringify({
              versions: a.versions.map((v) => ({
                n: v.n,
                at: v.at,
                device: "d_portatil",
                by: v.by ?? "user",
                ...(v.flow !== undefined ? { flow: v.flow } : {}),
              })),
              running: running?.n ?? null,
              enabled: a.enabled,
            }),
          ];
        const vm = rest ? /^\/versions\/(\d+)$/.exec(rest) : null;
        if (vm && method === "GET") {
          const v = a.versions.find((x) => x.n === Number(vm[1]));
          if (!v) return gone;
          return [
            200,
            JSON.stringify({
              n: v.n,
              at: v.at,
              device: "d_portatil",
              by: v.by ?? "user",
              automation: v.doc,
              ...(v.names ? { names: v.names } : {}),
            }),
          ];
        }
        // The cells' counts (AU-208), and «Quitar pausa» or «No» (AU-209, AU-210): every body asked,
        // `window.__autoLearn`.
        if (rest === "/learning" && method === "GET")
          return [
            200,
            JSON.stringify({ cells: opts.automations?.find((x) => x.id === id)?.learning ?? [] }),
          ];
        if (rest === "/learning" && method === "POST") {
          const req = (body ?? {}) as {
            do?: unknown;
            suggestion?: unknown;
            step?: unknown;
            collection?: unknown;
            action?: unknown;
          };
          record("__autoLearn", JSON.stringify(body));
          if (req.do === "take" || req.do === "drop") {
            suggested = suggested?.filter((x) => x.id !== req.suggestion);
            return [200, '{"done":true}'];
          }
          const at = (undo: unknown) => [undo, id, req.step, req.collection, req.action].join(" ");
          const taken = learned?.find(
            (x) =>
              x.automation === id &&
              x.step === req.step &&
              x.collection === req.collection &&
              x.action === req.action,
          );
          if (req.do === "undecline" || req.do === "repause") {
            if (opts.learnsNoUndo) return bad;
            const back = answeredCells.get(at(req.do));
            if (!back) return [200, '{"refused":"nothing"}'];
            answeredCells.delete(at(req.do));
            learned = [back, ...(learned ?? [])];
            return [200, '{"done":true,"undo":null}'];
          }
          const undo = req.do === "decline" ? "undecline" : "repause";
          if (taken) answeredCells.set(at(undo), taken);
          learned = learned?.filter((x) => x !== taken);
          return [200, JSON.stringify({ done: true, ...(opts.learnsNoUndo ? {} : { undo }) })];
        }
        if (rest === "/enabled" && method === "PUT") {
          const req = (body ?? {}) as { enabled?: unknown };
          if (typeof req.enabled !== "boolean") return bad;
          if (!running) return [200, '{"refused":"unpublished"}'];
          a.enabled = req.enabled;
          return [200, JSON.stringify({ enabled: a.enabled })];
        }
        // «Ejecutar» (AU-97), S2's shape: the published version, refused off or never published. Every body asked:
        // `window.__autoRuns`.
        if (rest === "/run" && method === "POST") {
          const { once, ...req } = (body ?? {}) as Record<"trigger" | "fields" | "once", unknown>;
          if (typeof req.trigger !== "string" || !req.fields || typeof req.fields !== "object")
            return bad;
          record("__autoRuns", JSON.stringify(req));
          if (!running) return [200, '{"refused":"unpublished"}'];
          if (!a.enabled) return [200, '{"refused":"off"}'];
          const again = startedOnce(a, once);
          if (again) return [200, JSON.stringify({ run: runSummary(a, again) })];
          if (a.run?.refused)
            return [
              200,
              JSON.stringify({
                refused: a.run.refused,
                problems: a.run.problems,
                run: "r_01jejemplo0000",
              }),
            ];
          const made = startRun(a, {
            id: `r_01jejemplo${String(a.runs.length + 1).padStart(4, "0")}`,
            at: Date.now(),
            version: running.n,
            trigger: req.trigger,
            fields: req.fields as Record<string, unknown>,
            ...a.run?.gives,
          });
          if ("refused" in made) return [200, JSON.stringify(made)];
          starts.set(`${a.id} ${once}`, made.id);
          return [200, JSON.stringify({ run: runSummary(a, made) })];
        }
        // «Ejecuciones» (AU-99): fifty a page, the newest first, «Fallos» and «Pruebas» as the store filters them.
        // Every page asked: `window.__autoRunPages` («filter before»).
        if (rest === "/runs" && method === "GET") {
          const q = new URLSearchParams(query);
          const filter = q.get("filter") ?? "all";
          const before = q.get("before");
          if (!["all", "failed", "tests"].includes(filter)) return bad;
          record("__autoRunPages", `${filter} ${before ?? ""}`.trim());
          const all = [...a.runs]
            .sort((x, y) => y.at - x.at)
            .filter((r) =>
              filter === "tests"
                ? !!r.test
                : filter === "failed"
                  ? !r.test && !r.held && ["failed", "interrupted"].includes(runState(a, r).state)
                  : true,
            );
          const from = before ? all.findIndex((r) => r.id === before) + 1 : 0;
          if (before && from === 0) return bad;
          const page = all.slice(from, from + 50);
          return [
            200,
            JSON.stringify({
              runs: page.map((r) => runSummary(a, r)),
              next: all.length > from + 50 ? (page.at(-1)?.id ?? null) : null,
            }),
          ];
        }
        const rm = rest
          ? /^\/runs\/([^/]+)(\/rows|\/retry|\/undo|\/pin|\/asked|\/answer)?$/.exec(rest)
          : null;
        const fr = rm ? a.runs.find((r) => r.id === rm[1]) : undefined;
        if (rm && !fr) return gone;
        if (rm && fr) {
          const what = rm[2];
          // A run as its view says it: each view asked moves an advancing run one step on (AU-97).
          if (!what && method === "GET") {
            if (fr.advancing && fr.seenAt === undefined) {
              fr.seenAt = Date.now();
              // The desktop follows it by the server's `run` events (state and step, never rows): one a second.
              const tick = setInterval(() => {
                const now = runState(a, fr);
                const emit = (window as unknown as { __emit?: (e: unknown) => void }).__emit;
                emit?.({
                  type: "run",
                  automation: a.id,
                  run: fr.id,
                  state: now.state,
                  step: now.step ?? undefined,
                });
                if (now.done) clearInterval(tick);
              }, 1_000);
            }
            return [200, JSON.stringify(runViewOf(a, fr))];
          }
          if (what === "/rows" && method === "GET") {
            const q = new URLSearchParams(query);
            const at = `${q.get("side")}:${q.get("name") ?? ""}`;
            const offset = Number(q.get("offset") ?? "0");
            record("__autoRunRows", `${fr.id} ${q.get("step")} ${at} ${offset}`);
            const all = fr.rows?.[q.get("step") ?? ""]?.[at] ?? [];
            return [
              200,
              JSON.stringify({
                rows: all.slice(offset, offset + 50).map((r) => ({ label: {}, ...r })),
                total: all.length,
                titles: fr.titles ?? {},
              }),
            ];
          }
          // «Ver todo» of what a run asked (AU-193): 50 from ?offset. Every page: `window.__autoAsked`.
          if (what === "/asked" && method === "GET") {
            const offset = Number(new URLSearchParams(query).get("offset") ?? "0");
            record("__autoAsked", `${fr.id} ${offset}`);
            const all = fr.asked ?? [];
            return [
              200,
              JSON.stringify({ asked: all.slice(offset, offset + 50), total: all.length }),
            ];
          }
          // A waiting run's question answered from «Ejecuciones» (AU-247): one a call, marked answered in the view.
          // Every body: `window.__autoAnswer`.
          if (what === "/answer" && method === "POST") {
            const req = (body ?? {}) as { step?: string; i?: number };
            record("__autoAnswer", JSON.stringify({ run: fr.id, ...req }));
            const ask = (fr.asks ?? []).find((x) => x.step === req.step) as
              | { questions?: { answered?: boolean }[] }
              | undefined;
            const q = ask?.questions?.[req.i ?? -1];
            if (!q) return [200, JSON.stringify({ gone: true })];
            q.answered = true;
            const left = (fr.asks ?? []).some((x) =>
              (x as { questions: { answered?: boolean }[] }).questions.some((y) => !y.answered),
            );
            if (!left)
              setTimeout(() => {
                Object.assign(fr, fr.goesOn);
                // The one that called it, whose run's name begins its own, a moment after.
                for (const other of autos)
                  for (const r of other.runs)
                    if (fr.id.startsWith(`${r.id}.`)) r.until = Date.now() + 300;
              }, 600);
            return [200, JSON.stringify({ run: fr.id })];
          }
          // «Reintentar» (AU-100): another run with its trigger and fields, by the version that runs now; with `undo`,
          // that one undone first. Every body: `window.__autoRetry`.
          if (what === "/retry" && method === "POST") {
            const { once, ...req } = (body ?? {}) as { undo?: unknown; once?: unknown };
            record("__autoRetry", JSON.stringify({ run: fr.id, ...req }));
            const again = startedOnce(a, once);
            if (again)
              return [
                200,
                JSON.stringify({
                  run: runSummary(a, again),
                  version: again.version,
                  was: fr.version,
                }),
              ];
            if (fr.test) return [200, '{"refused":"test"}'];
            if (!running) return [200, '{"refused":"unpublished"}'];
            if (req.undo === true && runViewOf(a, fr).undoable) fr.undone = Date.now();
            const made = startRun(a, {
              ...fr,
              id: `r_01jreintento${String(a.runs.length + 1).padStart(4, "0")}`,
              at: Date.now(),
              version: running.n,
              retryOf: fr.id,
              startedBy: "user",
              undone: null,
              changed: undefined,
              advancing: false,
            });
            if ("refused" in made) return [200, JSON.stringify(made)];
            if (once) starts.set(`${a.id} ${once}`, made.id);
            return [
              200,
              JSON.stringify({ run: runSummary(a, made), version: running.n, was: fr.version }),
            ];
          }
          // «Deshacer lo que hizo» (AU-18): all or nothing; `changed`, a row that changed since stops it.
          if (what === "/undo" && method === "POST") {
            const { wait } = (body ?? {}) as { wait?: boolean };
            record("__autoUndo", wait ? `${fr.id} wait` : fr.id);
            // «Cancelar la espera»: what it saved stays.
            if (wait && fr.state !== "waiting") return [200, '{"refused":"not-waiting"}'];
            if (fr.changed)
              return [
                200,
                JSON.stringify({ refused: "changed", row: "r_01jfila", title: fr.changed }),
              ];
            // One that waits is stopped, whether or not it saved anything (AU-203).
            if (fr.state === "waiting") {
              fr.state = "cancelled";
              delete fr.until;
              if (!wait && runWrote(fr)) fr.undone = Date.now();
              return [200, JSON.stringify({ run: runSummary(a, fr) })];
            }
            if (!runViewOf(a, fr).undoable) return [200, '{"refused":"nothing"}'];
            fr.undone = Date.now();
            return [200, JSON.stringify({ run: runSummary(a, fr) })];
          }
          // «Abrir en el editor con estos datos» (AU-100): the trigger's output of that run, pinned on the draft.
          if (what === "/pin" && method === "POST") {
            const v = runViewOf(a, fr);
            const rec = v.steps[v.trigger] as { out?: Record<string, number> } | undefined;
            if (!rec) return [200, '{"refused":"untested"}'];
            a.pins[v.trigger] = { at: fr.at, out: rec.out ?? {}, stale: false };
            record("__autoPins", `RUN ${v.trigger}`);
            return [200, JSON.stringify({ pins: a.pins, trigger: v.trigger })];
          }
          return bad;
        }
        // «Fijar» and «Soltar» (AU-93): the last test that ended well; none, refused as `untested`. Every one asked:
        // `window.__autoPins` («PUT step»).
        const pm = rest ? /^\/pins\/([^/]+)$/.exec(rest) : null;
        if (pm) {
          const step = pm[1] as string;
          record("__autoPins", `${method} ${step}`);
          if (method === "DELETE") {
            delete a.pins[step];
            return [200, JSON.stringify({ pins: a.pins })];
          }
          if (method !== "PUT") return bad;
          const tst = a.tests[step] as
            | {
                state?: string;
                at?: number;
                out?: Record<string, number>;
              }
            | undefined;
          if (tst?.state !== "done") return [200, '{"refused":"untested"}'];
          a.pins[step] = { at: tst.at ?? Date.now(), out: tst.out ?? {}, stale: false };
          return [200, JSON.stringify({ pins: a.pins })];
        }
        if (!rest && method === "DELETE") {
          a.deleted = true;
          return [200, '{"ok":true}'];
        }
        if (rest === "/draft" && method === "PUT") {
          if (!Array.isArray(b.automation?.steps) || typeof b.automation?.name !== "string")
            return bad;
          // Over a draft the app has not seen (another tab's): refused, as the server's `keepDraft`.
          if (b.rev !== undefined && b.rev !== a.rev) return [409, '{"error":"stale"}'];
          a.doc = { ...b.automation, id: a.id };
          a.rev++;
          a.updated = Date.now();
          // A step that changed since its test, and what hangs from it, is stale (AU-92); moved or renamed, not.
          const changed = a.doc.steps
            .filter((x) => a.prints[x.id] !== undefined && a.prints[x.id] !== printOf(x))
            .map((x) => x.id);
          const stale = new Set(changed);
          for (const c of changed) for (const d of stepsAfter(a, c)) stale.add(d);
          const said = [...stale].filter((x) => a.tests[x] && !a.tests[x].stale);
          for (const x of said) a.tests[x] = { ...a.tests[x], stale: true };
          return [200, JSON.stringify({ rev: a.rev, stale: said })];
        }
        // The boxes (AU-05): kept apart from the draft, so its `rev` stays; a box of a step it has not, refused.
        if (rest === "/layout" && method === "PUT") {
          const ids = new Set(a.doc.steps.map((s) => s.id));
          if (!Array.isArray(b.places) || b.places.some((p) => !ids.has(p.step))) return bad;
          const by = new Map(a.places.map((p) => [p.step, p]));
          for (const p of b.places) by.set(p.step, { step: p.step, x: p.x, y: p.y });
          a.places = [...by.values()].filter((p) => ids.has(p.step));
          return [200, '{"ok":true}'];
        }
        // «Probar» and «Probar paso» (AU-90, AU-91): what `test` says; «Probar paso» runs the step and what before it
        // has no test or a stale one, and leaves the rest as it was. Every body asked: `window.__autoTests`.
        if (rest === "/test" && method === "GET") {
          const late = a.late;
          if (!late || new URLSearchParams(query).get("test") !== late.test)
            return [404, '{"error":"not-found"}'];
          if (--late.left > 0) return [200, JSON.stringify({ state: "running", test: late.test })];
          return automationAnswer("POST", id, "/test", late.body, "");
        }
        if (rest === "/test" && method === "POST") {
          const { later, ...given } = (body ?? {}) as Record<string, unknown>;
          if (later === true && a.spec?.running) {
            a.late = { test: "prueba-larga", left: a.spec.running, body: given };
            return [200, JSON.stringify({ state: "running", test: a.late.test })];
          }
          const req = given as { trigger?: unknown; fields?: unknown; step?: unknown };
          if (typeof req.trigger !== "string" || !req.fields || typeof req.fields !== "object")
            return bad;
          record("__autoTests", JSON.stringify(req));
          const spec = a.spec ?? askedSite(a);
          // The answers to a test that waits (AU-203): it goes on with them, as the server's `answerTest`.
          const answers = (body as { answers?: unknown } | undefined)?.answers;
          if (answers && typeof answers === "object") {
            const then = spec?.answered;
            if (!then || then.expired) return [404, '{"error":"not-found"}'];
            const at = Date.now();
            for (const [x, st] of Object.entries(then.steps)) a.tests[x] = stepTest(st, at);
            return [
              200,
              JSON.stringify({
                state: then.state ?? "done",
                problems: [],
                ms: 200,
                ran: Object.keys(then.steps),
                reused: [],
                tests: a.tests,
                ...(then.reply ? { reply: then.reply } : {}),
              }),
            ];
          }
          if (spec?.state === "invalid")
            return [
              200,
              JSON.stringify({
                state: "invalid",
                problems: spec.problems ?? [],
                ms: 0,
                ran: [],
                reused: [],
                tests: a.tests,
              }),
            ];
          const ids = a.doc.steps.map((x) => x.id);
          const step = typeof req.step === "string" ? req.step : null;
          let ran = ids;
          let reused: string[] = [];
          if (step) {
            const before = stepsBefore(a, step);
            reused = ids.filter((x) => before.has(x) && a.tests[x] && !a.tests[x].stale);
            ran = ids.filter((x) => x === step || (before.has(x) && !reused.includes(x)));
          }
          // A pinned step gives its pinned output and does not run (AU-93).
          const pinned = ran.filter((x) => a.pins[x]);
          ran = ran.filter((x) => !a.pins[x]);
          reused = [...reused, ...pinned];
          const at = Date.now();
          let ms = 0;
          for (const x of ran) {
            const st = spec?.steps[x];
            if (!st) {
              delete a.tests[x];
              continue;
            }
            a.tests[x] = stepTest(st, at);
            a.prints[x] = printOf(a.doc.steps.find((y) => y.id === x) as Record<string, unknown>);
            ms += st.ms ?? 120;
          }
          a.tested = { ...a.tested, [req.trigger]: req.fields as Record<string, unknown> };
          return [
            200,
            JSON.stringify({
              state: spec?.state ?? "done",
              problems: [],
              ms,
              ran: ran.filter((x) => a.tests[x]),
              reused,
              pinned,
              tests: a.tests,
              ...(spec?.failedAt ? { failedAt: spec.failedAt } : {}),
              ...(spec?.reply ? { reply: spec.reply } : {}),
            }),
          ];
        }
        // The rows of a test, 50 at a time (AU-71, AU-72): `window.__autoRows` has every page asked.
        if (rest === "/test/rows" && method === "GET") {
          const q = new URLSearchParams(query);
          const step = q.get("step") ?? "";
          const side = q.get("side");
          const name = q.get("name") ?? "";
          const offset = Number(q.get("offset") ?? "0");
          if ((side !== "in" && side !== "out") || !Number.isInteger(offset) || offset < 0)
            return bad;
          if (!a.tests[step]) return gone;
          record("__autoRows", `${step} ${side}:${name} ${offset}`);
          const r = testRows((a.spec ?? askedSite(a))?.steps[step], `${side}:${name}`);
          const total = countOf(r);
          const rows: Record<string, unknown>[] = [];
          for (let i = offset; i < Math.min(total, offset + 50); i++) {
            if (Array.isArray(r)) rows.push({ label: {}, ...(r[i] as Record<string, unknown>) });
            else if (r) {
              const json: Record<string, unknown> = {};
              for (let f = 1; f <= r.fields; f++) json[`campo_${f}`] = `valor ${i + 1}-${f}`;
              rows.push({ json, label: {} });
            }
          }
          return [200, JSON.stringify({ rows, total })];
        }
        // The first rows of the last test as `step` sees them (AU-20), as the server's `testSample` gives them:
        // `window.__autoSample` has every step asked.
        if (rest === "/test/sample" && method === "GET") {
          const step = new URLSearchParams(query).get("step") ?? "";
          record("__autoSample", step);
          const arrows = (a.doc.arrows ?? []) as {
            from: { step: string; output: string };
            to: { step: string };
          }[];
          // A row's label as the server gives it (the spec's rows say `{}`): what a preview joins with the text
          // around a citation.
          const label = {
            integrity: "user",
            sensitivity: "personal",
            thirdParty: false,
            sources: [],
          };
          const rowAt = (id: string, output: string, i: number | "last") => {
            if (!a.tests[id]) return null;
            const r = testRows(a.spec?.steps[id], `out:${output}`);
            const n = countOf(r);
            const at = i === "last" ? n - 1 : i;
            if (!r || at < 0 || at >= n) return null;
            if (Array.isArray(r)) return { ...(r[at] as Record<string, unknown>), label };
            const json: Record<string, unknown> = {};
            for (let f = 1; f <= r.fields; f++) json[`campo_${f}`] = `valor ${at + 1}-${f}`;
            return { json, label };
          };
          const into = arrows.filter((x) => x.to.step === step);
          const total = into.reduce(
            (n, x) =>
              n +
              (a.tests[x.from.step]
                ? countOf(testRows(a.spec?.steps[x.from.step], `out:${x.from.output}`))
                : 0),
            0,
          );
          const first = into[0] ? rowAt(into[0].from.step, into[0].from.output, 0) : null;
          const steps: Record<string, unknown> = {};
          for (const id of stepsBefore(a, step)) {
            const s = (a.doc.steps as { id: string; name: string }[]).find((x) => x.id === id);
            const out = arrows.find((x) => x.from.step === id)?.from.output ?? "main";
            if (s && a.tests[id])
              steps[s.name] = {
                item: rowAt(id, out, 0),
                first: rowAt(id, out, 0),
                last: rowAt(id, out, "last"),
              };
          }
          return [200, JSON.stringify({ current: first, total, steps })];
        }
        // The line under an expression at a row (AU-23), as the server's `previewExpression` gives it:
        // `window.__autoPreview` has every ask (JSON of step, param, row, expr). A citation of a field gives that
        // field of the row, upper-cased when the expression says `toUpperCase`; `$json.nada.` throws, as reading
        // a field of nothing does, with a message that carries markup (painted as text, A-01).
        if (rest === "/test/preview" && method === "GET") {
          const q = new URLSearchParams(query);
          const step = q.get("step") ?? "";
          const row = Number(q.get("row") ?? 0);
          const expr = q.get("expr") ?? "";
          record("__autoPreview", JSON.stringify({ step, param: q.get("param"), row, expr }));
          const untested = [...stepsBefore(a, step)].filter((s) => !a.tests[s]);
          if (untested.length) return [200, JSON.stringify({ state: "untested", steps: untested })];
          const into = (
            (a.doc.arrows ?? []) as {
              from: { step: string; output: string };
              to: { step: string };
            }[]
          ).find((x) => x.to.step === step);
          const r = into
            ? testRows(a.spec?.steps[into.from.step], `out:${into.from.output}`)
            : null;
          const of = countOf(r);
          if (!r || of === 0) return [200, '{"state":"noRows"}'];
          const at = Math.min(Math.max(0, row), of - 1);
          const json: Record<string, unknown> = Array.isArray(r)
            ? (((r[at] as { json?: Record<string, unknown> }).json ?? {}) as Record<
                string,
                unknown
              >)
            : Object.fromEntries(
                Array.from({ length: r.fields }, (_, f) => [
                  `campo_${f + 1}`,
                  `valor ${at + 1}-${f + 1}`,
                ]),
              );
          if (expr.includes("$json.nada."))
            return [
              200,
              JSON.stringify({
                state: "failed",
                failure: {
                  code: "code.threw",
                  detail: {
                    message: "Cannot read properties of undefined (reading '<b>x</b>')",
                    line: 1,
                  },
                },
                row: at,
                of,
              }),
            ];
          const codeValue = (code: string) => {
            const field = /\$json\.(\w+)/.exec(code)?.[1];
            const v = field ? json[field] : null;
            return typeof v === "string" && code.includes("toUpperCase")
              ? v.toUpperCase()
              : (v ?? null);
          };
          // Text around the code is joined with it, as a text; one code part alone gives its value as it is.
          const parts = expr.split(/(\{\{[\s\S]*?\}\})/).filter(Boolean);
          const value =
            parts.length === 1 && parts[0].startsWith("{{")
              ? codeValue(parts[0])
              : parts.map((x) => (x.startsWith("{{") ? String(codeValue(x) ?? "") : x)).join("");
          return [200, JSON.stringify({ state: "value", value, row: at, of })];
        }
        if (rest === "/duplicate" && method === "POST") {
          if (typeof b.name !== "string" || !b.name.trim()) return bad;
          const made = `a_01jejemplo${String(autos.length + 1).padStart(4, "0")}`;
          const doc = JSON.parse(JSON.stringify(a.doc)) as typeof a.doc;
          // A trigger that exists only in one of Boni's is «Disparado por el usuario» in the copy, with its id (AU-220).
          const own = ["boni.mailbox", "boni.decisions", "boni.spending"];
          const steps = doc.steps.map((s) =>
            own.includes(s.type)
              ? {
                  id: s.id,
                  name: "Disparado por el usuario",
                  type: "manual",
                  params: { fields: [] },
                }
              : s,
          );
          const copy = {
            id: made,
            rev: 1,
            doc: { ...doc, steps, id: made, name: b.name },
            places: JSON.parse(JSON.stringify(a.places)),
            updated: Date.now(),
            deleted: false,
            // A copy is a new draft: never published, off (AU-194).
            versions: [],
            enabled: false,
          };
          autos.push(copy as AutoHere);
          return [200, autoView(copy)];
        }
        return bad;
      };
      let flowsUi: { open: boolean; hidden: string[]; views?: unknown[] } = {
        open: false,
        hidden: [],
      };
      const wordId = (w: string) => `o_disp_${w.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
      const autoRows = () =>
        liveAutos().map((a) => ({
          id: `${AR}${a.id}`,
          values: {
            f_titulo: a.doc.name,
            f_disparador: wordId(autoTrigger(a)),
            f_estado: !a.versions.length
              ? "o_estado_sin_publicar"
              : a.enabled
                ? "o_estado_encendido"
                : "o_estado_apagado",
            f_ejecuciones: 0,
            f_de: a.boni ? "o_de_boni" : "o_de_tu",
          },
          updated: a.updated,
          fixed: ["f_titulo", "f_estado"],
          // One only Boni's code starts (apps/server/src/automationTriggers.ts `startsByBoni`).
          ...(["boni.mailbox", "boni.decisions", "boni.spending"].includes(
            a.doc.steps[0]?.type ?? "",
          )
            ? { byBoni: true }
            : {}),
          // Its draft is not the version that runs (AU-95), as `unpublishedChanges` says it.
          ...(a.versions.length && !sameDoc(a.versions.at(-1)!.doc, a.doc)
            ? { changes: true }
            : {}),
        }));
      const deletedAutoRows = () =>
        autos
          .filter((a) => a.deleted)
          .sort((a, z) => z.updated - a.updated)
          .map((a) => ({
            id: `${AR}${a.id}`,
            values: {
              f_titulo: a.doc.name,
              f_estado: a.versions.length ? "o_estado_apagado" : "o_estado_sin_publicar",
            },
            updated: a.updated,
          }));
      // As apps/server/src/automationsCollection.ts makes it (AU-60, AU-61): six columns.
      const flowsType = () => ({
        id: FL,
        key: "flujos",
        name: "Automatizaciones",
        icon: "⚡",
        titleField: "f_titulo",
        count: liveAutos().length,
        level: "private",
        rules: [],
        rowUi: flowsUi,
        system: true,
        editable: [],
        fields: [
          { id: "f_titulo", key: "titulo", name: "Nombre", type: "text" },
          {
            id: "f_disparador",
            key: "disparador",
            name: "Se inicia",
            type: "select",
            options: [...new Set(liveAutos().map(autoTrigger))].map((w) => ({
              id: wordId(w),
              name: w,
            })),
          },
          {
            id: "f_estado",
            key: "estado",
            name: "Estado",
            type: "select",
            options: [
              { id: "o_estado_encendido", name: "Encendida" },
              { id: "o_estado_apagado", name: "Apagada" },
              { id: "o_estado_sin_publicar", name: "Sin publicar" },
            ],
          },
          { id: "f_ultima", key: "ultima", name: "Última ejecución", type: "datetime" },
          { id: "f_ejecuciones", key: "ejecuciones", name: "Ejecuciones", type: "number" },
          {
            id: "f_de",
            key: "de",
            name: "De",
            type: "select",
            options: [
              { id: "o_de_tu", name: "Tú" },
              { id: "o_de_boni", name: "Boni" },
            ],
          },
        ],
      });
      const flowsAnswer = (method: string, p: string, body?: unknown): [number, string] | null => {
        if (p === `api/data/types/${FL}/rows` && method === "GET")
          return [
            200,
            JSON.stringify({
              rows: autoRows(),
              titles: {},
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        if (p === `api/data/types/${FL}/row-ui`) {
          flowsUi = { ...flowsUi, ...((body ?? {}) as Partial<typeof flowsUi>) };
          return [200, JSON.stringify(flowsUi)];
        }
        // «Eliminar» of an automation's row and its Undo (AU-62); the rest of the row is read only.
        const am = /^api\/data\/rows\/(sys_auto_[^/]+?)(\/restore)?$/.exec(p);
        if (am) {
          const a = autos.find((x) => `${AR}${x.id}` === am[1]);
          if (!a) return [404, '{"error":"not-found"}'];
          if (am[2] && method === "POST") a.deleted = false;
          else if (method === "DELETE" && a.boni) return [400, '{"error":"flow-boni-delete"}'];
          else if (method === "DELETE") a.deleted = true;
          else return [400, '{"error":"read-only"}'];
          return [200, "{}"];
        }
        return null;
      };
      /** The fields of a write that are none of what the app knows they had, never written over (data.ts). */
      const changedSince = (row: (typeof rows)[number], body: unknown): string[] => {
        const { values = {}, was = {} } = (body ?? {}) as {
          values?: Record<string, unknown>;
          was?: Record<string, unknown[]>;
        };
        const same = (x: unknown, y: unknown) =>
          JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
        const type = userCols().find((c) => c.id === libros.id) as Parameters<typeof kept>[0];
        return Object.entries(values ?? {}).flatMap(([f, v]) =>
          !was[f] || [...was[f], v].some((x) => same(kept(type, f, x), row.values[f])) ? [] : [f],
        );
      };
      // «Lo que Boni recoge solo» (apps/server/src/observations/service.ts): each series, its settings and its cuts.
      const observationsAnswer = (
        method: string,
        p: string,
        path: string,
        body: Record<string, unknown> | null,
      ): [number, string] => {
        const kept = opts.recorded;
        const gone: [number, string] = [404, '{"error":"not-found"}'];
        if (!kept) return gone;
        type Cut = { id: number; from: number; to: number; at: number; left: number };
        const all = kept.series as { id: string; on: boolean; rows: number; trash: Cut[] }[];
        const [, , first = "", second = "", third = ""] = p.split("/");
        if (method === "GET" && !first) return [200, JSON.stringify(kept)];
        if (method === "POST" && !first) {
          const id = String(body?.series);
          if (!kept.known.includes(id)) return gone;
          let s = all.find((x) => x.id === id);
          if (!s) {
            s = {
              id,
              name: "Dónde has estado",
              kind: id,
              on: true,
              ai: "restricted",
              device: "pixel",
              keepMonths: null,
              rows: 0,
              bytes: 0,
              first: null,
              last: null,
              places: [],
              trash: [],
            } as (typeof all)[number];
            all.push(s);
          }
          s.on = true;
          return [200, JSON.stringify(s)];
        }
        if (first === "cuts") {
          const s = all.find((x) => x.trash.some((c) => String(c.id) === second));
          const cut = s?.trash.find((c) => String(c.id) === second);
          if (!s || !cut) return gone;
          s.trash = s.trash.filter((c) => c !== cut);
          if (third === "restore") {
            s.rows += 10;
            places = [...(cutPlaces.get(cut.id) ?? []), ...places];
          }
          return [200, JSON.stringify(s)];
        }
        const s = all.find((x) => x.id === first);
        if (!s) return gone;
        if (method === "PUT" && !second) return [200, JSON.stringify(Object.assign(s, body))];
        const q = new URLSearchParams(path.split("?")[1] ?? "");
        // Ten rows in any stretch that ends after what there is began.
        const inIt = (to: number) => (to > (s as unknown as { first: number }).first ? 10 : 0);
        if (second === "count") {
          const rows = inIt(Number(q.get("to")));
          // Those that a server with the situations asks him of (D-99).
          const at = opts.situations
            ? { places: rows ? places.map(({ id, name }) => ({ id, name })) : [] }
            : {};
          return [200, JSON.stringify({ rows, ...at })];
        }
        if (second === "cuts") {
          const {
            from,
            to,
            places: gone,
          } = body as { from: number; to: number; places?: string[] };
          const id = 1 + Math.max(0, ...all.flatMap((x) => x.trash.map((c) => c.id)));
          cutPlaces.set(
            id,
            places.filter((x) => gone?.includes(x.id)),
          );
          places = places.filter((x) => !gone?.includes(x.id));
          s.trash = [{ id, from, to, at: Date.now(), left: 30 * 86_400_000 }, ...s.trash];
          s.rows -= inIt(to);
          return [200, JSON.stringify(s)];
        }
        return gone;
      };
      const dataAnswer = (
        method: string,
        p: string,
        body?: unknown,
        path = p,
      ): [number, string] => {
        const mine = myAnswer(method, p, body);
        if (mine) return mine;
        const ours = flowsAnswer(method, p, body);
        if (ours) return ours;
        const b = (body ?? {}) as { values?: Record<string, unknown> };
        // The sample tables, as the server gives them (apps/server/src/samples.ts).
        const samples = samplesOffered();
        if (p === "api/data/samples")
          return opts.noSamples
            ? [404, JSON.stringify({ error: "not-found" })]
            : [200, JSON.stringify({ samples })];
        if (p === "api/data/types" && method === "POST") {
          const want = (body ?? {}) as {
            name?: string;
            parent?: string;
            sample?: string;
            title?: string;
            columns?: { name: string; type: string }[];
          };
          const sample = samples.find((s) => s.id === want.sample);
          const name = sample?.name ?? String(want.name).trim();
          const id = `t_hecha_${madeCols.length + 1}`;
          madeCols.push({
            id,
            key: id.slice(2),
            name,
            icon: "",
            titleField: "f_titulo",
            count: 0,
            level: "visible",
            fields: [
              { id: "f_titulo", key: "titulo", name: want.title?.trim() || "Título", type: "text" },
              ...(want.columns ?? []).map((c) => ({
                id: `f_${nameKey(c.name)}`,
                key: nameKey(c.name),
                name: c.name.trim(),
                type: c.type,
              })),
            ],
            rowUi: { open: false, hidden: [] },
          });
          if (want.parent) parents[id] = want.parent;
          return [200, JSON.stringify({ id })];
        }
        if (p === "api/data/usage")
          return [200, JSON.stringify(opts.usage ?? { days: 30, types: {} })];
        const quickFor = /^api\/data\/types\/([^/]+)\/quick$/.exec(p);
        if (quickFor && method === "PUT") {
          const { on, label, skip } = (body ?? {}) as {
            on?: boolean;
            label?: string;
            skip?: string[] | null;
          };
          const id = String(quickFor[1]);
          const was = quicks[id] ?? { on: false };
          const next = { ...was, ...(on === undefined ? {} : { on }) };
          if (label !== undefined) next.label = label.trim() || undefined;
          if (skip !== undefined) next.skip = skip ?? undefined;
          quicks[id] = next;
          return [200, "{}"];
        }
        // A new column (task 40), or a relation drawn in a diagram (F6): on the collection, its id back. The books'
        // other columns are made below, as the server makes them (beside another, a copy: task 76).
        const fieldsOf = /^api\/data\/types\/([^/]+)\/fields$/.exec(p);
        const drawn = (body as { type?: string } | undefined)?.type === "relation";
        if (fieldsOf && method === "POST" && (fieldsOf[1] !== "t_libro" || drawn)) {
          const col = userCols().find((c) => c.id === fieldsOf[1]) as
            | { fields: Record<string, unknown>[] }
            | undefined;
          if (!col) return [404, '{"error":"not-found"}'];
          const want = (body ?? {}) as { name?: string; type?: string; target?: string };
          // From its name, as the server's: two collections' columns of one name have one id.
          const own = `f_${nameKey(want.name ?? "")}`;
          const id = col.fields.some((f) => f.id === own) ? `${own}_${col.fields.length + 1}` : own;
          col.fields.push({
            id,
            name: want.name,
            type: want.type,
            ...(want.type === "relation" ? { relation: { target: want.target, many: false } } : {}),
          });
          return [200, JSON.stringify({ id })];
        }
        // A collection's roles given or taken away (null), as the server's `schema.set_roles`; a calendar of Boni
        // Calendar shows while it has a day (D-64).
        const rolesFor = /^api\/data\/types\/([^/]+)\/roles$/.exec(p);
        if (rolesFor && method === "PUT") {
          const col = userCols().find((c) => c.id === rolesFor[1]) as
            | {
                roles?: Record<string, string>;
                calendar?: boolean;
                done?: string;
                fields: Record<string, unknown>[];
                events?: boolean;
                doneLook?: string;
                ticks?: { all?: boolean; look?: string };
              }
            | undefined;
          if (!col) return [404, '{"error":"not-found"}'];
          const { roles: want = {}, ticks } = (body ?? {}) as {
            roles?: Record<string, string | null | { new: string }>;
            ticks?: Record<string, string | boolean | null>;
          };
          const next = { ...(col.roles ?? {}) };
          for (const [r, f] of Object.entries(want))
            if (f === null) delete next[r];
            else if (typeof f === "string") next[r] = f;
            else {
              // The box made with the role: a column of the collection.
              next[r] = `f_${nameKey(f.new)}`;
              col.fields.push({ id: next[r], name: f.new, type: "checkbox" });
            }
          col.roles = next;
          if (ticks) {
            const kept = Object.entries({ ...col.ticks, ...ticks }).filter(([, v]) => v !== null);
            col.ticks = kept.length ? Object.fromEntries(kept) : undefined;
            col.doneLook = col.ticks?.look === "strike" ? undefined : col.ticks?.look;
          }
          // Which are tasks, as he says; while he does not, those of «Eventos» are events until their box is touched.
          col.events =
            next.done && !(col.ticks?.all ?? rolesFor[1] !== "t_eventos") ? true : undefined;
          // Its done box, which the phone's list ticks and filters by.
          col.done = next.done;
          if (["t_tareas", "t_eventos"].includes(rolesFor[1] ?? ""))
            col.calendar = !!(next.date || next.start);
          return [200, JSON.stringify({ roles: next })];
        }
        const out = /^api\/data\/types\/([^/]+)\/fields\/([^/]+)$/.exec(p);
        if (out && out[1] !== "t_libro" && method === "DELETE") {
          const col = userCols().find((c) => c.id === out[1]) as
            | { fields: { id: string }[] }
            | undefined;
          if (!col?.fields.some((f) => f.id === out[2])) return [404, '{"error":"not-found"}'];
          col.fields = col.fields.filter((f) => f.id !== out[2]);
          return [200, "{}"];
        }
        const device = /^api\/data\/devices(?:\/([^/]+))?$/.exec(p);
        if (device && method === (device[1] ? "DELETE" : "GET")) {
          if (opts.devices === null) return [404, '{"error":"not-found"}'];
          if (opts.sharedDevice) return [403, '{"error":"personal-device-only"}'];
          devices ??= opts.devices ?? [];
          const id = device[1] && decodeURIComponent(device[1]);
          // Closed already is as good as closed; of this device's own, only the others with its name go.
          if (id && id !== "d-this" && !(opts.devices ?? []).some((d) => d.id === id))
            return [404, '{"error":"not-found"}'];
          const closed = devices.filter((d) => d.id === id).length;
          devices = devices.filter((d) => d.id !== id);
          const mine = { id: "d-this", name: settings.device, lastSeen: Date.now() };
          const list = [
            { ...mine, sessions: 1, here: true, assistant: false, apps: ["boni"] },
            ...devices
              .toSorted((a, b) => b.lastSeen - a.lastSeen)
              .map((d) => ({ sessions: 1, assistant: false, apps: [], ...d, here: false })),
          ];
          return [200, JSON.stringify({ ...(id ? { closed } : {}), devices: list })];
        }
        if (p === "api/data/uses")
          return opts.uses === null ? [404, '{"error":"not-found"}'] : [200, "{}"];
        if (p === "api/data/left-notice") {
          if (opts.leftNotice === null) return [404, '{"error":"not-found"}'];
          const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
          leftNotice ??= opts.leftNotice ?? { on: false, at: "09:00", next: 0, zone };
          if (method === "PUT") {
            leftNotice = { ...leftNotice, ...(body as object) };
            // The next time the clock says that hour.
            const [h, m] = leftNotice.at.split(":").map(Number) as [number, number];
            const next = new Date();
            next.setHours(h, m, 0, 0);
            if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
            leftNotice.next = next.getTime();
          }
          return [200, JSON.stringify(leftNotice)];
        }
        // His situations (the server's situations.ts): a new one is told of by this device, or by his hand alone.
        const situation = /^api\/data\/situations(?:\/([^/]+))?$/.exec(p);
        if (situation) {
          if (!opts.situations) return [404, '{"error":"not-found"}'];
          situations ??= opts.situations;
          const id = situation[1] && decodeURIComponent(situation[1]);
          if (id && !situations.some((s) => s.id === id)) return [404, '{"error":"not-found"}'];
          const b = (body ?? {}) as {
            name?: string;
            signs?: SignSent[];
            every?: boolean;
            now?: { on: boolean; until?: number };
          };
          const name = b.name?.trim();
          const { now } = b;
          if (name && situations.some((s) => s.id !== id && s.name === name))
            return [409, '{"error":"taken"}'];
          if (method === "POST" && situations.length >= 30) return [409, '{"error":"full"}'];
          const n = situations.length + 1;
          const its = { device: settings.device, here: true, reached: true };
          const signsOf = (was: SituationSign[]): SituationSign[] | null =>
            b.signs?.map((x, i): SituationSign => {
              if ("id" in x) return was.find((y) => y.id === x.id) as SituationSign;
              const is = { id: `g_${n}_${i}_${Date.now()}`, on: null };
              if (x.kind === "bluetooth") return { ...is, ...its, kind: x.kind };
              if (x.kind === "place")
                return {
                  ...is,
                  ...its,
                  kind: x.kind,
                  place: places.find((p) => p.id === x.place) ?? null,
                };
              if (x.kind === "event") return { ...is, ...x, title: x.title ?? "" };
              return { ...is, ...x };
            }) ?? null;
          if (method === "POST") {
            const signs = signsOf([]) ?? [];
            situations = [
              ...situations,
              {
                id: `s_${n}`,
                name: name ?? "",
                on: signs.length ? null : false,
                since: null,
                by: null,
                until: null,
                waits: false,
                restless: false,
                every: !!b.every,
                starts: [],
                calls: null,
                signs,
              },
            ];
          } else if (method === "PUT")
            situations = situations.map((s) =>
              s.id === id
                ? {
                    ...s,
                    ...(name ? { name } : {}),
                    ...(b.every === undefined ? {} : { every: b.every }),
                    signs: signsOf(s.signs) ?? s.signs,
                    ...(now
                      ? {
                          on: now.on,
                          since: now.on && s.on ? s.since : Date.now(),
                          by: "hand",
                          until: now.until ?? null,
                          waits: !now.on && s.signs.length > 0 && s.by !== "hand",
                        }
                      : {}),
                  }
                : s,
            );
          else if (method === "DELETE") situations = situations.filter((s) => s.id !== id);
          return [
            200,
            JSON.stringify({ ...(method === "POST" ? { made: `s_${n}` } : {}), situations }),
          ];
        }
        // Whether Boni may interrupt him (the server's intention.ts): his word for now, and what a situation does.
        if (p === "api/data/intention") {
          if (!opts.situations) return [404, '{"error":"not-found"}'];
          if (opts.intention === null) return [403, '{"error":"personal-device-only"}'];
          intention ??= { now: null, rules: {}, missed: [], chat: false, ...opts.intention };
          if (method === "PUT") {
            const b = body as {
              now?: Intention["now"];
              chat?: boolean;
              situation: string;
              rule: object;
              habit?: string;
              yes?: boolean;
            };
            const { situation: id } = b;
            if (b.now !== undefined) intention = { ...intention, now: b.now };
            else if (b.chat !== undefined) intention = { ...intention, chat: b.chat };
            else if (!(situations ?? opts.situations).some((s) => s.id === id))
              return [404, '{"error":"not-found"}'];
            else {
              // His «Sí» to what Boni proposes (situationHabits.ts) is a rule like the ones he sets.
              if (b.habit) {
                const left = habits?.filter((h) => h.situation !== id || h.habit !== b.habit);
                // Answered already, on another device.
                if (left?.length === habits?.length) return [404, '{"error":"not-found"}'];
                habits = left;
              }
              const rule = !b.habit
                ? b.rule
                : b.yes && b.habit !== "signs"
                  ? { calls: b.habit }
                  : {};
              const is = Object.entries({ ...intention.rules[id], ...rule }).filter(([, v]) => v);
              const rules = { ...intention.rules, [id]: Object.fromEntries(is) };
              intention = { ...intention, rules };
            }
          }
          if (intention.now && intention.now.until <= Date.now()) intention.now = null;
          return [200, JSON.stringify(intention)];
        }
        // The places he gave a name to (the server's places.ts).
        const placed = /^api\/data\/places(?:\/([^/]+))?$/.exec(p);
        if (placed) {
          if (!opts.situations) return [404, '{"error":"not-found"}'];
          const id = placed[1] && decodeURIComponent(placed[1]);
          if (id && !places.some((x) => x.id === id)) return [404, '{"error":"not-found"}'];
          const b = (body ?? {}) as { name: string; lat: number; lon: number };
          const name = b.name?.trim();
          if (name && places.some((x) => x.id !== id && x.name === name))
            return [409, '{"error":"taken"}'];
          const made = `p_${places.length + 1}`;
          if (method === "POST") {
            if (places.some((x) => x.lat === b.lat && x.lon === b.lon))
              return [409, '{"error":"near"}'];
            places = [...places, { id: made, name, lat: b.lat, lon: b.lon, used: false }];
          } else if (method === "PUT")
            places = places.map((x) => (x.id === id ? { ...x, name } : x));
          else if (method === "DELETE") {
            places = places.filter((x) => x.id !== id);
            situations = (situations ?? opts.situations).map((s) => ({
              ...s,
              signs: s.signs.map((x) =>
                x.kind === "place" && x.place?.id === id ? { ...x, place: null } : x,
              ),
            }));
          }
          return [200, JSON.stringify({ ...(method === "POST" ? { made } : {}), places })];
        }
        // The calls he tried (the server's callTrials.ts, D-186): what his phone gives of them, and the sound of one it sent.
        if (method === "PUT" && p.startsWith("api/data/calls/trials")) {
          const bad = [400, '{"error":"bad-request"}'] as [number, string];
          if (p.endsWith("/sound")) {
            const sound = (body as { sound?: unknown }).sound;
            if (typeof sound !== "string" || !sound.startsWith("UklGR")) return bad;
            return trialIds.includes(p.split("/").at(-2) ?? "")
              ? [200, '{"ok":true}']
              : [404, '{"error":"not-found"}'];
          }
          const all = (body as { trials?: { id?: unknown; began?: unknown }[] }).trials;
          const fine = (x: { id?: unknown; began?: unknown }) =>
            typeof x.id === "string" &&
            Number.isSafeInteger(x.began) &&
            JSON.stringify(x).length <= 40_000;
          if (!Array.isArray(all) || all.length > 20 || !all.every(fine)) return bad;
          trialIds = all.map((x) => String(x.id));
          return [200, '{"ok":true}'];
        }
        // Boni's calls (the server's calls.ts): turned on, it is this device that rings.
        if (p === "api/data/calls") {
          if (opts.calls === null) return [404, '{"error":"not-found"}'];
          calls ??= {
            on: false,
            from: "09:00",
            to: "21:00",
            perDay: 3,
            gapMin: 60,
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            device: null,
            here: false,
            reached: false,
            could: true,
            ...opts.calls,
          };
          if (method === "PUT") {
            const b = body as Partial<CallSettings>;
            if (b.on && !calls.could) return [409, '{"error":"no-phone"}'];
            if ((b.to ?? calls.to) <= (b.from ?? calls.from))
              return [400, '{"error":"bad-request"}'];
            const mine = { device: settings.device, here: true, reached: true };
            calls = { ...calls, ...b, ...(b.on ? mine : {}) };
          }
          return [200, JSON.stringify(calls)];
        }
        // «Cuándo estás libre» (the server's free.ts): the days and hours asked for, said as the server says them; what
        // it works them out from is the server's own test.
        if (p === "api/data/free") {
          if (opts.free === null) return [404, '{"error":"not-found"}'];
          const b = (body ?? {}) as Record<string, unknown>;
          if (method === "PUT") {
            const next = { ...freePrefs, ...b };
            const hour = (h: unknown) =>
              typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
            const bad =
              !Object.keys(b).length ||
              Object.keys(b).some((k) => !(k in freePrefs)) ||
              !hour(next.start) ||
              !hour(next.end) ||
              (next.end !== "00:00" && next.end <= next.start) ||
              !next.days.length;
            if (bad) return [400, '{"error":"bad-request"}'];
            freePrefs = next;
            return [200, "{}"];
          }
          const asked = new URLSearchParams(path.split("?")[1] ?? "");
          const calendars = opts.free?.calendars ?? [];
          if (!asked.has("from"))
            return [200, JSON.stringify({ text: null, aside: [], prefs: freePrefs, calendars })];
          const [from, to] = [asked.get("from") ?? "", asked.get("to") ?? ""];
          if (to < from || to < today || Date.parse(to) - Date.parse(from) > 30 * 86_400_000)
            return [400, '{"error":"bad-request"}'];
          return [
            200,
            JSON.stringify({
              text: `Puedo quedar:\n- ${from}: de ${freePrefs.start} a 12:00\n- ${to}: de 16:00 a ${freePrefs.end}`,
              aside: opts.free?.aside ?? [],
              prefs: freePrefs,
              calendars,
            }),
          ];
        }
        const outside = (w.__outside as Options["outside"]) ?? opts.outside;
        const outsideToo = new URLSearchParams(path.split("?")[1] ?? "").get("can") === "external";
        if (p === "api/data/today")
          return opts.today === null
            ? [404, '{"error":"not-found"}']
            : [
                200,
                JSON.stringify({
                  day: today,
                  items: [
                    ...((w.__today as unknown[] | undefined) ??
                      (new Date().getDate() === dayAtStart ? null : opts.nextDay) ??
                      opts.today ??
                      []),
                    ...movedToday,
                  ]
                    .filter((x) => outsideToo || !(x as { external?: true }).external)
                    .map((x) => {
                      // As the row's box was left since.
                      const it = x as { id: string; doneField?: string | null };
                      const on = boxes.get(`${it.id} ${it.doneField}`);
                      return on === undefined ? it : { ...it, done: on };
                    }),
                  ...(opts.todayTotal !== undefined ? { total: opts.todayTotal } : {}),
                  ...(outside && outsideToo ? { missing: outside.missing ?? [] } : {}),
                  ...(left
                    ? {
                        left: {
                          items: left.filter((x) => !boxes.get(`${x.id} ${x.doneField}`)),
                          total: opts.leftTotal ?? left.length,
                        },
                      }
                    : {}),
                }),
              ];
        if (p === "api/data/types")
          return [
            200,
            JSON.stringify({
              types: [
                { ...libros, rules: partsOf(libros) },
                documentos,
                ...agenda,
                ...(opts.travel ? [viaje] : []),
                ...(opts.places ? [visitas] : []),
                ...(opts.mail ? [correos] : []),
                ...(opts.mail || opts.images || opts.archive ? [archivos] : []),
                ...madeCols.map((c) => ({ ...c, count: own(c.id), parent: parents[c.id] })),
                ...(opts.collections ?? []).map((c) => ({
                  icon: "",
                  level: "visible",
                  rowUi: { open: false, hidden: [] },
                  ...c.type,
                  count: c.rows.length,
                })),
                ...boni,
                ...money,
                myType(),
                flowsType(),
              ].map(withQuick),
            }),
          ];
        // The deleted columns, the latest first (data.ts `trashedColumns`).
        if (p === "api/data/fields-trash")
          return [
            200,
            JSON.stringify({
              fields: goneCols
                .map((c, i) => ({
                  type: "t_libro",
                  collection: "Libros",
                  id: c.id,
                  name: c.name,
                  deleted: i + 1,
                }))
                .reverse(),
            }),
          ];
        // The books' columns (task 40), as the server's data.ts changes them: added, renamed, of another kind,
        // a list's values, out and back.
        const colOp = /^api\/data\/types\/t_libro\/fields(?:\/([^/]+))?(\/restore)?$/.exec(p);
        if (colOp) {
          type Col = {
            id: string;
            key?: string;
            name: string;
            type: string;
            options?: { id: string; name: string }[];
            relation?: unknown;
          };
          const cols = libros.fields as Col[];
          const want = (body ?? {}) as {
            name?: string;
            type?: string;
            options?: { id?: string; name: string }[];
            beside?: { field: string; side: "left" | "right" };
            copy?: string;
          };
          const taken = (name: string) => cols.some((c) => sameName(c.name, name));
          if (!colOp[1] && method === "POST") {
            // Beside another (task 76), or a copy of one with its values, right of it.
            const near = want.copy ?? want.beside?.field;
            const j = near ? cols.findIndex((c) => c.id === near) : cols.length;
            const from = want.copy ? (cols[j] as Col) : undefined;
            // A copy whose name is taken gets a number, as `addColumn` gives it.
            const given = String(want.name).trim();
            let name = given;
            for (let n = 2; from && taken(name); n++) name = nameWith(given, ` ${n}`);
            const kind = from?.type ?? String(want.type);
            const base = `f_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
            let id = base;
            for (let n = 2; cols.some((c) => c.id === id); n++) id = `${base}_${n}`;
            const at = want.beside?.side === "left" ? j : near ? j + 1 : j;
            cols.splice(at, 0, {
              id,
              key: id.slice(2),
              name,
              type: kind,
              ...(from?.options
                ? { options: from.options.map((o) => ({ ...o })) }
                : kind.endsWith("select")
                  ? { options: [] }
                  : {}),
            });
            if (from)
              for (const r of rows) if (r.values[from.id] != null) r.values[id] = r.values[from.id];
            return [200, JSON.stringify({ id })];
          }
          const i = cols.findIndex((c) => c.id === colOp[1]);
          if (colOp[2] && typeof (body as { undo?: unknown } | null)?.undo === "number") {
            // A change of kind taken back (task 209): its kind and every value it emptied.
            const u = kindUndos.get((body as { undo: number }).undo);
            const c = cols[i];
            if (!u || !c || u.field !== c.id) return [404, '{"error":"not-found"}'];
            const now = JSON.stringify(rows.map((r) => r.values[c.id] ?? null));
            if (u.done || now !== u.left) return [409, '{"error":"changed"}'];
            u.done = true;
            c.type = u.type;
            if (u.options) c.options = u.options;
            if (u.relation) c.relation = u.relation;
            for (const [r, v] of u.values) {
              const row = rows[r];
              if (row) row.values[c.id] = v;
            }
            return [200, "{}"];
          }
          if (colOp[2]) {
            const back = goneCols.find((c) => c.id === colOp[1]);
            if (!back) return [404, '{"error":"not-found"}'];
            if (taken(back.name)) return [409, '{"error":"taken"}'];
            goneCols.splice(goneCols.indexOf(back), 1);
            cols.push(back);
            return [200, "{}"];
          }
          if (i < 0) return [404, '{"error":"not-found"}'];
          const col = cols[i] as Col;
          if (method === "DELETE") {
            goneCols.push(col);
            cols.splice(i, 1);
            return [200, "{}"];
          }
          if (want.name !== undefined) col.name = want.name.trim();
          let undo: number | undefined;
          let kindEmptied = 0;
          if (want.type !== undefined && want.type !== col.type) {
            // Its values become the new kind's, as the server's `convertValue` (the kinds these tests change
            // between); with some it cannot take, it asks first with how many, and with `empty` leaves those empty
            // (tasks 209 and 219).
            const has = (v: unknown) => v !== undefined && v !== null;
            const turnedTo = (v: unknown): unknown => {
              const text = (Array.isArray(v) ? v : [v])
                .map((x) => col.options?.find((o) => o.id === x)?.name ?? String(x))
                .join(", ");
              if (want.type === "text" || want.type === "longtext") return text;
              if (want.type === "number") return /^-?\d+$/.test(text) ? Number(text) : null;
              const form = {
                url: /^https?:\/\/\S+$/,
                email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                phone: /^\+?[\d\s().-]{3,30}$/,
              }[want.type as string];
              return form?.test(text.trim()) ? v : null;
            };
            const turned = rows.flatMap((r, n) => {
              const was = r.values[col.id];
              if (!has(was)) return [];
              const now = turnedTo(was);
              return [{ n, was, now, lost: now === null }];
            });
            const emptied = turned.filter((x) => x.lost);
            // The number the app showed: another number is asked again.
            const said = (body as { empty?: unknown } | null)?.empty;
            if (emptied.length && said !== emptied.length)
              return [409, JSON.stringify({ error: "would-empty", count: emptied.length })];
            undo = 1000 + kindUndos.size;
            for (const { n, now } of turned) {
              const row = rows[n];
              if (row) row.values[col.id] = now;
            }
            kindUndos.set(undo, {
              field: col.id,
              type: col.type,
              values: turned.map((x): [number, unknown] => [x.n, x.was]),
              left: JSON.stringify(rows.map((r) => r.values[col.id] ?? null)),
            });
            if (emptied.length) kindEmptied = emptied.length;
            col.type = want.type;
            // One that linked has no target in another kind.
            const undone = kindUndos.get(undo);
            if (undone && col.relation) undone.relation = col.relation;
            delete col.relation;
          }
          if (want.options) {
            const next = want.options.map((o) => ({
              ...o,
              id: o.id ?? `o_${o.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
            }));
            // One taken out with rows that have it: said how many, and out of them once told that number (task 219).
            const was = col.options ?? [];
            const gone = was.filter((o) => !next.some((x) => x.id === o.id)).map((o) => o.id);
            const left = (v: unknown) =>
              Array.isArray(v)
                ? v.filter((x) => !gone.includes(x))
                : gone.includes(v as string)
                  ? null
                  : v;
            const using = rows.flatMap((r, n): [number, unknown][] => {
              const v = r.values[col.id] ?? null;
              return JSON.stringify(left(v)) === JSON.stringify(v) ? [] : [[n, v]];
            });
            if (using.length && (body as { empty?: unknown }).empty !== using.length)
              return [409, JSON.stringify({ error: "would-empty", count: using.length })];
            col.options = next;
            if (gone.length) {
              for (const [n, v] of using) {
                const row = rows[n];
                if (row) row.values[col.id] = left(v);
              }
              undo = 1000 + kindUndos.size;
              kindUndos.set(undo, {
                field: col.id,
                type: col.type,
                options: was,
                values: using,
                left: JSON.stringify(rows.map((r) => r.values[col.id] ?? null)),
              });
              kindEmptied = using.length;
            }
          }
          return [
            200,
            JSON.stringify(
              undo === undefined ? {} : { undo, ...(kindEmptied ? { emptied: kindEmptied } : {}) },
            ),
          ];
        }
        const typeOp = /^api\/data\/types\/([^/]+)(?:\/(tree|parent|name))?$/.exec(p);
        if (typeOp && (method === "PUT" || method === "DELETE")) {
          const id = typeOp[1]!;
          if (!userCols().some((c) => c.id === id)) return [404, '{"error":"not-found"}'];
          // Renamed from the sidebar (task 42): a name is used once.
          if (typeOp[2] === "name") {
            const name = String((body as { name?: string }).name).trim();
            const col = userCols().find((c) => c.id === id);
            if (col) col.name = name;
            return [200, "{}"];
          }
          if (typeOp[2] === "tree") {
            eye[id] = Boolean((body as { notes?: boolean }).notes);
            return [200, "{}"];
          }
          if (typeOp[2] === "parent") {
            const to = (body as { parent?: string | null }).parent;
            if (to) parents[id] = to;
            else delete parents[id];
            return [200, "{}"];
          }
          if (method === "DELETE" && !typeOp[2]) {
            if (
              deep(id) > 0 ||
              treeNotes.some((n) => n.type === id) ||
              userCols().some((c) => parents[c.id] === id)
            )
              return notEmpty(id);
            goneMine.push(
              ...madeCols.splice(
                madeCols.findIndex((c) => c.id === id),
                1,
              ),
            );
            return [200, "{}"];
          }
        }
        const moved = /^api\/data\/rows\/([^/]+)\/type$/.exec(p);
        if (moved && method === "PUT") {
          const to = String((body as { type?: string }).type ?? "");
          // A book to another collection (its row's «Mover a…»): out of «Libros», saying the columns with a value that
          // have no place there, as `moveRow` (apps/server/src/data.ts).
          const [into, book] = [
            userCols().find((c) => c.id === to),
            rows.find((r) => r.id === moved[1]),
          ];
          if (into && book && to !== "t_libro") {
            rows = rows.filter((r) => r !== book);
            const [from, there] = [libros, into] as unknown as [TypeDef, TypeDef];
            const left = from.fields.filter(
              (f) => (book.values[f.id] ?? null) !== null && !placeOf(from, there, f),
            );
            return [200, JSON.stringify(left.length ? { left: left.map((f) => f.name) } : {})];
          }
          const n = treeNotes.find((x) => x.id === moved[1]);
          if (!n || !userCols().some((c) => c.id === to)) return [404, '{"error":"not-found"}'];
          n.type = to;
          return [200, "{}"];
        }
        const extra = opts.collections?.find((c) => p === `api/data/types/${c.type.id}/rows`);
        if (extra && method === "GET")
          return [
            200,
            JSON.stringify({
              rows: extra.rows.map((r) => ({ updated: 0, ...r })),
              titles: extra.titles ?? {},
              ghosts: [],
              columns: {},
            }),
          ];
        if (extra && method === "POST") {
          const row = { id: `x${extra.rows.length + 1}`, values: { ...(b.values ?? {}) } };
          extra.rows.push(row);
          return [200, JSON.stringify({ row: { updated: 1, type: extra.type.id, ...row } })];
        }
        const extraOf = opts.collections?.find((c) =>
          c.rows.some((r) => p === `api/data/rows/${r.id}/related`),
        );
        if (extraOf) return [200, JSON.stringify({ groups: [], titles: extraOf.titles ?? {} })];
        const extraRow = opts.collections
          ?.flatMap((c) => c.rows)
          .find((r) => p === `api/data/rows/${r.id}`);
        if (extraRow && method === "GET")
          return [
            200,
            JSON.stringify({
              row: {
                updated: 0,
                body: "",
                type: opts.collections?.find((c) => c.rows.includes(extraRow))?.type.id,
                ...extraRow,
              },
            }),
          ];
        if (extraRow && method === "PUT") {
          extraRow.values = { ...extraRow.values, ...(b.values ?? {}) };
          return [200, JSON.stringify({ row: { updated: 1, body: "", ...extraRow } })];
        }
        const madeList =
          /^api\/data\/types\/(t_hecha_\d+|t_private_documentos|t_agenda|t_tareas|t_eventos)\/rows$/.exec(
            p,
          );
        if (madeList && method === "GET" && madeList[1] !== documentos.id)
          return [
            200,
            JSON.stringify({
              rows: madeRows.filter((r) => r.type === madeList[1]),
              titles: {},
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        if (madeList && method === "POST") {
          const row = {
            id: `m${madeRows.length + 1}`,
            type: madeList[1]!,
            values: { ...(b.values ?? {}) },
            body: "",
          };
          madeRows.push(row);
          return [200, JSON.stringify({ row })];
        }
        // A note of the tree renamed from the sidebar (task 42): its title.
        const noteRow = /^api\/data\/rows\/(d\d+)$/.exec(p);
        const tn = noteRow && method === "PUT" && treeNotes.find((n) => n.id === noteRow[1]);
        if (tn) {
          const title = (b.values ?? {})[documentos.titleField];
          if (typeof title === "string") tn.title = title;
          return [
            200,
            JSON.stringify({
              row: { id: tn.id, type: tn.type, values: { f_title: tn.title }, updated: 1 },
            }),
          ];
        }
        const madeRow = /^api\/data\/rows\/(m\d+)$/.exec(p);
        const mr = madeRow && madeRows.find((r) => r.id === madeRow[1]);
        if (mr) {
          if (method === "PUT") {
            Object.assign(mr.values, b.values ?? {});
            const text = (body as { body?: string }).body;
            if (text !== undefined) mr.body = text;
          }
          return [200, JSON.stringify({ row: { ...mr, updated: 1 } })];
        }
        // A page's numbers and charts (apps/server/src/blocks.ts), counted over the books here.
        if (p === "api/data/blocks") {
          const list = ((body ?? {}) as { blocks?: Record<string, unknown>[] }).blocks ?? [];
          const results = Object.fromEntries(
            list.map((x) => {
              if (x.collection !== "t_libro")
                return [
                  x.id,
                  {
                    problems: [
                      { block: x.id, key: "collection", code: "not-in-data", value: x.collection },
                    ],
                  },
                ];
              const field = libros.fields.find((f) => f.id === x.groupBy) as
                | { options?: { id: string; name: string }[] }
                | undefined;
              const by = new Map<string, number>();
              // How many, or what a number's field adds up to.
              const worth = (r: (typeof rows)[number]) =>
                x.measure === "sum" ? Number(r.values[String(x.field)] ?? 0) : 1;
              for (const r of rows) {
                const k = String(r.values[String(x.groupBy)] ?? "");
                by.set(k, (by.get(k) ?? 0) + worth(r));
              }
              const points =
                x.type === "number"
                  ? []
                  : [...by].map(([k, v]) => ({
                      key: k || "_",
                      label: field?.options?.find((o) => o.id === k)?.name ?? (k || "(vacío)"),
                      value: v,
                      partial: false,
                      no_data: false,
                    }));
              const kind = x.type === "graph" ? x.shape : x.type === "bars" ? "hbar" : "number";
              const data = {
                chart_id: "",
                title: x.title,
                subtitle: "octubre 2026",
                kind,
                measure: x.measure === "sum" ? "sum" : "count",
                unit: "",
                series: [{ key: "main", name: "", points, role: "main" }],
                total: rows.reduce((n, r) => n + worth(r), 0),
                computed_at: new Date().toISOString(),
              };
              return [x.id, { data }];
            }),
          );
          const books = list.flatMap((x) => (x.collection === "t_libro" ? String(x.id) : []));
          return [200, JSON.stringify({ results, ...madeOfBooks(books) })];
        }
        const rowUi = /^api\/data\/types\/([^/]+)\/row-ui$/.exec(p);
        if (rowUi) {
          if (rowUi[1] === MY) {
            myUi = { ...myUi, ...((body ?? {}) as Partial<typeof myUi>) };
            return [200, JSON.stringify(myUi)];
          }
          const t =
            userCols().find((x) => x.id === rowUi[1]) ??
            (opts.collections?.find((c) => c.type.id === rowUi[1])?.type as
              | { rowUi: Record<string, unknown> }
              | undefined);
          if (!t) return [404, '{"error":"not-found"}'];
          // Views come with the ones they were made from (`was`): those another tab added since stay (`mergeViews`).
          const { was, ...ui } = (body ?? {}) as Partial<typeof t.rowUi> & {
            was?: { id: string }[];
          };
          const had = (t.rowUi as { views?: { id: string }[] } | undefined)?.views ?? [];
          const mine = (ui as { views?: { id: string }[] }).views;
          if (was && mine) {
            const theirs = had.filter((v) => ![...was, ...mine].some((x) => x.id === v.id));
            Object.assign(ui, { views: [...mine, ...theirs] });
          }
          t.rowUi = { ...t.rowUi, ...ui };
          return [200, JSON.stringify(t.rowUi)];
        }
        const protect = /^api\/data\/types\/([^/]+)\/protection$/.exec(p);
        if (protect) {
          const t = userCols().find((x) => x.id === protect[1]);
          const want = (body ?? {}) as { level?: string; unlock?: boolean };
          if (!t) return [404, '{"error":"not-found"}'];
          if (t.level === "private" && want.level !== "private" && !want.unlock)
            return [409, '{"error":"locked"}'];
          // None of its own is as the rest: all of them visible here.
          t.level = want.level ?? "visible";
          return [200, JSON.stringify({ id: t.id, level: t.level })];
        }
        const ruled = /^api\/data\/(?:types\/([^/]+)\/rules|rules\/([^/]+))$/.exec(p);
        if (ruled) {
          const cols = userCols() as (Ruled & { id: string })[];
          const t = cols.find((x) =>
            ruled[1] ? x.id === ruled[1] : x.rules?.some((r) => r.id === ruled[2]),
          );
          if (!t) return [404, '{"error":"not-found"}'];
          const was = t.rules?.find((r) => r.id === ruled[2]);
          const want = (body ?? {}) as Partial<Rule> & { unlock?: boolean };
          const same = JSON.stringify(was?.filter) === JSON.stringify(want.filter);
          const lowers =
            (was?.level === "private" && (want.level !== "private" || !same)) ||
            (t.level === "private" && method !== "DELETE" && want.level !== "private");
          if (lowers && !want.unlock) return [409, '{"error":"locked"}'];
          const left = (t.rules ?? []).filter((r) => r !== was);
          const id = was?.id ?? `r_${askedOf.size}`;
          if (method === "DELETE") t.rules = left;
          else {
            const now = { id, filter: want.filter ?? [], level: String(want.level) };
            t.rules = was ? (t.rules ?? []).map((r) => (r === was ? now : r)) : [...left, now];
            if (!same) askedOf.set(id, kindsIn(t, now));
          }
          return [200, JSON.stringify({ id })];
        }
        if (opts.mail && p === "api/data/types/t_01m6correo/rows" && method === "GET")
          return [
            200,
            JSON.stringify({
              rows: [mailRow],
              titles: {},
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        if (opts.mail && p === "api/data/rows/m1" && method === "GET")
          return [200, JSON.stringify({ row: { ...mailRow, type: "t_01m6correo" } })];
        // An earlier mail of its thread (task 68: a card's «+1 correo»).
        if (opts.mail && p === "api/data/rows/m0" && method === "GET")
          return [
            200,
            JSON.stringify({
              row: {
                id: "m0",
                type: "t_01m6correo",
                values: {
                  f_asunto: "Actas: primera convocatoria",
                  f_de: "coordinacion@example.edu",
                  f_de_nombre: "Coordinación de ejemplo",
                  f_para: "ejemplo@example.edu",
                  f_fecha: "2026-10-15T08:00:00Z",
                  f_id_mensaje: "m0@example.com",
                },
                updated: 5,
                body: "Os convocamos para revisar las actas.",
              },
            }),
          ];
        // An image of the mail, as the server gives it to paint in place (a data: address).
        if (
          opts.images?.png &&
          /^api\/data\/files\/sha-img-\d+\/inline$/.test(p) &&
          method === "GET"
        ) {
          const own = opts.images.bytes?.[Number(/\d+/.exec(p)?.[0]) - 1];
          return [200, JSON.stringify({ mime: "image/png", data: own || opts.images.png })];
        }
        if (opts.mail && /^api\/data\/files\/[^/]+\/inline$/.test(p) && method === "GET")
          return [200, JSON.stringify({ mime: "image/png", data: "iVBORw0KGgo=" })];
        if (opts.archive && p === "api/data/types/t_archivo/rows" && method === "GET")
          return [
            200,
            JSON.stringify({
              rows:
                opts.archive === "notes"
                  ? [...fileRows, { id: "a9", values: { f_title: "Qué falta" }, updated: 1 }]
                  : fileRows,
              titles: {},
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        const fileRow =
          (opts.mail || opts.images || opts.fileTitles) && /^api\/data\/rows\/(a\d|i\d+)$/.exec(p);
        if (fileRow && method === "GET") {
          const row = fileRows.find((r) => r.id === fileRow[1]);
          return row ? [200, JSON.stringify({ row: { ...row, type: "t_archivo" } })] : [404, "{}"];
        }
        // What a row points to, and its titles (apps/server/src/related.ts): here only the titles.
        const relatedOf = /^api\/data\/rows\/([^/]+)\/related$/.exec(p)?.[1];
        if (relatedOf && method === "GET")
          return [
            200,
            JSON.stringify({
              groups: opts.relatedMade
                ? booksNaming(
                    relatedOf,
                    Number(/%3A(\d+)$/.exec(path.split("?show=")[1] ?? "")?.[1] ?? 0),
                  )
                : (opts.relatedGroups ?? []),
              ...(opts.relatedMade ? madeOfBooks() : {}),
              titles: {
                ...titlesOf(),
                ...(opts.mail
                  ? Object.fromEntries(fileRows.map((r) => [r.id, r.values.f_title]))
                  : {}),
              },
              ...purgedIds(),
            }),
          ];
        if (p === "api/data/types/t_libro/rows" && method === "GET") {
          // The latest changed first, at most 2,000 an answer (apps/server/src/data.ts `listRows`).
          const all = opts.books ? [...rows].sort((a, z) => z.updated - a.updated) : rows;
          const [at, id] = (new URLSearchParams(path.split("?")[1]).get("after") ?? "").split(",");
          const from = id ? all.findIndex((r) => r.updated <= Number(at) && r.id !== id) : 0;
          const part = all.slice(from, from + 2000);
          const last = part.at(-1);
          return [
            200,
            JSON.stringify({
              rows: part,
              titles: titlesOf(),
              ...purgedIds(),
              total: all.length,
              next: last && from + 2000 < all.length ? `${last.updated},${last.id}` : null,
              ghosts: id ? [] : ghosts,
              ...(opts.changes ? { version: rowLog.length, names: namesMark() } : {}),
              // Each row's system columns (apps/server/src/audit.ts `systemColumns`).
              columns: Object.fromEntries(
                part.map((r, i) => [
                  r.id,
                  {
                    created: Date.UTC(2026, 9, 1 + i, 9),
                    updated: r.updated > 1000 ? r.updated : Date.UTC(2026, 9, 20, 9),
                    version: 2,
                    // The third, made by an automation (task 313).
                    createdBy: ["import", "", "automation:au_libros"][i] || "user:portatil",
                    ...(i === 2 ? { automations: { "automation:au_libros": bookMaker() } } : {}),
                    updatedBy: i === 1 ? "mcp:claude-ejemplo" : "user:portatil",
                    editors: ["user:portatil"],
                    viewers: i === 1 ? ["mcp:claude-ejemplo"] : [],
                    seenAt: i === 1 ? Date.UTC(2026, 9, 24, 10) : null,
                    origin: i === 1 ? "model" : "user",
                    size: 420 + i,
                  },
                ]),
              ),
            }),
          ];
        }
        if (p === "api/data/types/t_libro/rows") {
          // «Duplicar» (data.ts `copyRow`): that row's values and text, named as asked.
          const { copy, title } = (body ?? {}) as { copy?: string; title?: string };
          const was = copy === undefined ? undefined : rows.find((x) => x.id === copy);
          if (copy !== undefined && !was) return [404, '{"error":"not-found"}'];
          const row = {
            ...was,
            id: `n${++rowSeq}`,
            values: was
              ? { ...was.values, ...(title && { f_titulo: title }) }
              : { ...(b.values ?? {}) },
            updated: Date.now(),
          };
          rows = [row, ...rows];
          rowLog.push(row.id);
          return [200, JSON.stringify({ row })];
        }
        const m = /^api\/data\/rows\/([^/]+)(\/restore)?$/.exec(p);
        if (!m) return [404, '{"error":"not-found"}'];
        if (m[2]) {
          const at = gone.findIndex((x) => x.id === m[1]);
          const [back] = at >= 0 ? gone.splice(at, 1) : [];
          // Where it was among the rest: a delete is no change of the row (packages/store/src/store.ts `doDelete`).
          const next = back ? rows.findIndex((x) => after[back.id]!.includes(x.id)) : -1;
          if (back) rows = next < 0 ? [...rows, back] : rows.toSpliced(next, 0, back);
          // Already back (another tab's «Restaurar»), as the server says it.
          if (!back) return [404, '{"error":"not-found"}'];
          rowLog.push(back.id);
          return [200, "{}"];
        }
        const i = rows.findIndex((x) => x.id === m[1]);
        if (i < 0 && method === "PUT" && gone.some((x) => x.id === m[1]))
          return [410, '{"error":"deleted"}'];
        if (i < 0) return [404, '{"error":"not-found"}'];
        if (method === "GET")
          return [200, JSON.stringify({ row: { body: "", ...rows[i], type: "t_libro" } })];
        if (method === "DELETE") {
          gone.push(rows[i]!);
          after[m[1]!] = rows.slice(i + 1).map((x) => x.id);
          rows = rows.filter((x) => x.id !== m[1]);
          rowLog.push(m[1]!);
          return [200, "{}"];
        }
        const changed = changedSince(rows[i]!, body);
        if (changed.length)
          return [409, JSON.stringify({ error: "changed", fields: changed, row: rows[i] })];
        const bb = (body ?? {}) as { body?: string; bodyWas?: string[] };
        const text = (rows[i] as { body?: string }).body ?? "";
        if (
          bb.body !== undefined &&
          bb.body !== text &&
          bb.bodyWas?.includes(textMark(text)) === false
        )
          return [409, JSON.stringify({ error: "text-changed", text })];
        rowLog.push(m[1]!);
        const values = { ...rows[i]!.values, ...(b.values ?? {}) };
        const title = String(rows[i]!.values.f_titulo ?? "");
        if (title && title !== values.f_titulo) calledBefore.push([title.toLowerCase(), m[1]!]);
        for (const [k, v] of Object.entries(values)) if (v === null) delete values[k];
        rows[i] = {
          ...rows[i]!,
          values,
          updated: Date.now(),
          ...(bb.body !== undefined ? { body: bb.body } : {}),
        } as (typeof rows)[number];
        for (const [f, v] of Object.entries(b.values ?? {})) boxes.set(`${m[1]} ${f}`, v === true);
        return [200, JSON.stringify({ row: rows[i] })];
      };
      // «Papelera» (apps/server/src/trash.ts): when each thing went, and the notes, files and conversations of the
      // fake that are in it (its pages and books have their own lists).
      const deletedAt: Record<string, number> = {};
      const goneNotes: typeof treeNotes = [];
      const goneFiles: typeof fileRows = [];
      const goneChats = new Set<string>();
      const chats = () =>
        (
          (opts.agent?.["GET api/agent/conversations"]?.[0] ?? { conversations: [] }) as {
            conversations: { id: string; title: string }[];
          }
        ).conversations;
      const move = <T extends { id: string }>(id: string, from: T[], to: T[]) => {
        const i = from.findIndex((x) => x.id === id);
        if (i >= 0) to.push(...from.splice(i, 1));
        return i >= 0;
      };
      /** Deleted for good. */
      const purged = new Set<string>();
      const trashAnswer = (
        method: string,
        p: string,
        body: unknown,
        path: string,
      ): [number, string] | null => {
        // An automation or a collection is deleted by its own route or as a row of Boni's: only when is kept here.
        const shape =
          /^api\/(?:agent\/automations\/|data\/types\/|data\/rows\/(?:sys_auto_|sys_data_))([^/]+)$/.exec(
            p,
          );
        if (shape && method === "DELETE")
          deletedAt[shape[1]!] = Date.now() + Object.keys(deletedAt).length;
        const target = /^api\/(data\/rows|pages|agent\/conversations)\/([^/]+)(\/restore)?$/.exec(
          p,
        );
        if (target && (method === "DELETE" || target[3])) {
          const id = target[2]!;
          if (target[3] && purged.has(id)) return [404, '{"error":"purged"}'];
          if (!target[3] && purged.has(id)) return [404, '{"error":"not-found"}'];
          const back = !!target[3];
          if (!back) deletedAt[id] = Date.now() + Object.keys(deletedAt).length;
          if (target[1] === "agent/conversations") {
            if (back) goneChats.delete(id);
            else goneChats.add(id);
            // What an automation asked in it goes to the Bandeja (`deletedChats.ts`).
            const asks = opts.chatAsks?.[id] ?? [];
            if (!back && asks.length) asked = [...(asked ?? []), ...asks];
            return [200, back ? "{}" : JSON.stringify({ asks: asks.length })];
          }
          if (
            target[1] === "data/rows" &&
            (back
              ? move(id, goneNotes, treeNotes) || move(id, goneFiles, fileRows)
              : move(id, treeNotes, goneNotes) || move(id, fileRows, goneFiles))
          ) {
            // A book with a note is in both: its row goes as any other.
            if (!/^r\d/.test(id)) return [200, "{}"];
          }
          return null;
        }
        if (target && target[1] !== "agent/conversations" && purged.has(target[2]!))
          return [
            404,
            JSON.stringify({ error: "not-found", ...(opts.purgeUnsaid ? {} : { purged: true }) }),
          ];
        // Where something was said (task 333): each answer by what is typed, scripted as
        // "GET api/agent/conversations?find": [{ "dentista": { found, more } }]; unscripted, a server from before, which
        // answers the list.
        const sought =
          p === "api/agent/conversations"
            ? new URLSearchParams(path.split("?")[1]).get("find")
            : null;
        const said = opts.agent?.["GET api/agent/conversations?find"]?.[0] as
          | Record<string, unknown>
          | undefined;
        if (sought !== null)
          return [
            200,
            JSON.stringify(
              said ? (said[sought] ?? { found: [], more: false }) : { conversations: chats() },
            ),
          ];
        // What other devices said, asked every few seconds (task 324): a server from before, which knows no `since`, unless
        // the test scripts it as "GET api/agent/conversations?since". It takes no turn of the list's own answers.
        if (
          p === "api/agent/conversations" &&
          new URLSearchParams(path.split("?")[1]).has("since")
        ) {
          const said = opts.agent?.["GET api/agent/conversations?since"];
          const n = agentCalls.since ?? 0;
          agentCalls.since = n + 1;
          return [
            200,
            JSON.stringify(said?.[Math.min(n, said.length - 1)] ?? { conversations: chats() }),
          ];
        }
        if (p === "api/agent/conversations" && method === "GET" && goneChats.size + purged.size)
          return [
            200,
            JSON.stringify({
              conversations: chats().filter((c) => !goneChats.has(c.id) && !purged.has(c.id)),
            }),
          ];
        // A file pasted or dropped into a page (`addFile`, apps/server/src/data.ts): the account has one place for them.
        if (method === "POST" && p === "api/data/files") {
          const f = body as { name: string; id?: string };
          const kept =
            filesMade.get(f.id ?? "") ??
            JSON.stringify({ id: `i_nuevo_${++rowSeq}`, name: f.name });
          if (f.id) filesMade.set(f.id, kept);
          return [200, kept];
        }
        if (p === "api/data/files/uses") {
          const ids = ((body ?? {}) as { ids?: string[] }).ids ?? [];
          const uses = (text: string) =>
            ids.some((id) => text.includes(`"file":"${id}"`) || text.includes(`](boni:${id})`));
          const pages = [
            ...pageList.map((x) => JSON.stringify(x.spec)),
            ...rows.map((r) => r.body),
          ];
          return [200, JSON.stringify({ pages: pages.filter((x) => uses(x ?? "")).length })];
        }
        if (opts.filesInTree && p === "api/data/types/t_archivo/rows" && method === "GET")
          return [
            200,
            JSON.stringify({
              rows: fileRows.filter((r) => r.id.startsWith("i")),
              titles: {},
              truncated: false,
              ghosts: [],
              columns: {},
            }),
          ];
        const one = /^api\/pages-trash\/([^/]+)$/.exec(p)?.[1];
        const purging = method === "DELETE" && (one || p === "api/pages-trash");
        if (p !== "api/pages-trash/all" && !purging) return null;
        if (purging && opts.noPurge) return [404, '{"error":"not-found"}'];
        const row = (id: string, title: unknown, type: string, collection: string, icon = "") => ({
          kind: "row",
          id,
          title,
          type,
          collection,
          icon,
        });
        // The deleted automations and collections (D-145): they are not deleted for good.
        const shapes = () => [
          ...autos
            .filter((a) => a.deleted)
            .map((a) => ({ kind: "automation", id: a.id, title: a.doc.name })),
          ...goneMine.map((c) => ({ kind: "collection", id: c.id, title: c.name })),
        ];
        const items = [
          ...trash.map((x) => ({ kind: "page", id: String(x.id), title: x.title, icon: x.icon })),
          ...gone.map((r) => row(r.id, r.values.f_titulo, "t_libro", "Libros", "📚")),
          ...goneNotes
            .filter((n) => n.type !== "t_libro")
            .map((n) => row(n.id, n.title, n.type, "Documentos")),
          ...goneFiles.map((f) => row(f.id, f.values.f_title, "t_archivo", "Archivos")),
          ...chats()
            .filter((c) => goneChats.has(c.id))
            .map((c) => ({ kind: "conversation", id: c.id, title: c.title })),
          ...ownViews.gone.map((v) => ({ kind: "view", id: v.id, title: v.name })),
          ...shapes(),
        ]
          .map((x) => ({ ...x, deleted: deletedAt[x.id] ?? 1 }))
          .sort((a, b) => b.deleted - a.deleted);
        if (purging) {
          const until = Number(new URLSearchParams(path.split("?")[1] ?? "").get("until"));
          const going = items.filter(
            (x) =>
              x.kind !== "automation" &&
              x.kind !== "collection" &&
              (one ? x.id === one : x.deleted <= until),
          );
          if (one && !going.length)
            return purged.has(one) ? [404, '{"error":"not-found"}'] : [409, '{"error":"conflict"}'];
          for (const { id } of going) {
            purged.add(id);
            goneChats.delete(id);
            const lists = [trash, gone, goneNotes, goneFiles, ownViews.gone];
            for (const list of lists as { id?: unknown }[][]) {
              const i = list.findIndex((x) => String(x.id) === id);
              if (i >= 0) list.splice(i, 1);
            }
          }
          return [200, JSON.stringify({ purged: going.length })];
        }
        // Fifty at a time (`TRASH_PAGE`); here the cursor is only how many were given.
        const from = Number(new URLSearchParams(path.split("?")[1] ?? "").get("before") ?? 0);
        const next = items.length > from + 50 ? String(from + 50) : null;
        return [
          200,
          JSON.stringify({
            items: items.slice(from, from + 50),
            next,
            ...(opts.noPurge ? {} : { purge: true }),
          }),
        ];
      };
      /** What the server's rules ask of what is kept here (`server-rules.ts`). */
      const held = (): Held => {
        const others = (opts.collections ?? []).map((c) => c.type);
        const files =
          opts.filesInTree || opts.archive || opts.mail || opts.images || fileRows.length;
        const all = [
          ...userCols(),
          ...(files ? [archivos] : []),
          ...(opts.mail ? [correos] : []),
          ...others,
          ...money,
        ];
        const shown = new Map(all.map((c) => [c.id, { ...c, parent: parentOf(c) }]));
        const kinds = new Map<string, string>();
        for (const x of opts.titled ?? []) kinds.set(x.id, x.type);
        for (const x of fileRows) kinds.set(x.id, archivos.id);
        if (opts.mail) kinds.set(mailRow.id, correos.id);
        for (const x of [...treeNotes, ...madeRows]) kinds.set(x.id, x.type);
        for (const c of opts.collections ?? []) for (const r of c.rows) kinds.set(r.id, c.type.id);
        for (const x of rows) kinds.set(x.id, libros.id);
        for (const x of gone) kinds.delete(x.id);
        // The movements and their categories are kept in Node (money-records.ts): told by their ids.
        const moneyKind = (id: string) =>
          !money.length || !id.startsWith("e_01m6")
            ? undefined
            : id.startsWith("e_01m6mv")
              ? "t_01m6mov4k2v9q"
              : "t_01m6cat7h3x2p";
        const valued = (type: string) => [
          ...(type === libros.id ? rows : []),
          ...madeRows.filter((r) => r.type === type),
          ...(opts.collections?.find((c) => c.type.id === type)?.rows ?? []),
        ];
        return {
          collections: [...shown.values()] as unknown as Held["collections"],
          pages: pageList as unknown as Held["pages"],
          kindOf: (id) => kinds.get(id) ?? moneyKind(id),
          ...(opts.purgeUnsaid
            ? {}
            : {
                valueOf: (id: string, field: string) =>
                  rows.find((r) => r.id === id)?.values[
                    field as keyof (typeof rows)[number]["values"]
                  ],
              }),
          used: (type, field) =>
            valued(type).some((r) => {
              const v = r.values[field] ?? "";
              return v !== "" && !(Array.isArray(v) && !v.length);
            }),
          changed: (id, body) => {
            const row = rows.find((r) => r.id === id);
            return !!row && changedSince(row, body).length > 0;
          },
          asks: (id) => {
            const q = asked?.find((x) => x.id === id) as { automation?: unknown } | undefined;
            return q && (q.automation ? "automation" : "assistant");
          },
          automation: (id) =>
            !w.__automationsDown &&
            !w.__automationsRefuse &&
            !opts.sharedDevice &&
            (id === null || autos.some((x) => x.id === id && !x.deleted)),
          memory: (id, version) =>
            memories?.some((m) => m.id === id && m.version === version) ?? false,
          models,
          webKeys,
        };
      };
      /** The server's refusal of a request, before anything here is done with it. */
      const refused = (method: string, path: string, body?: unknown) => {
        const no = method === "GET" ? null : refusal(method, path, body, held());
        if (no) record("__bodies", `${method} ${path.split("?")[0]} ${JSON.stringify(body)}`);
        return no;
      };
      const sharedAnswer = sharedServer(
        opts.shared ?? [],
        { people: [], shares: [], keeps: true, ...opts.shares },
        () => held().collections,
      );
      let refusedLater = opts.refusedCaptures ?? [];
      const answer = (method: string, path: string, body?: unknown): [number, string] | null => {
        const p = path.split("?")[0]!;
        // What a request carried, for tests that check it (`window.__bodies`: "METHOD path {json}").
        if (body !== undefined) record("__bodies", `${method} ${p} ${JSON.stringify(body)}`);
        const binned = trashAnswer(method, p, body, path);
        if (binned) return binned;
        const tree = /^api\/data\/tree(?:\?type=([^&]+))?$/.exec(path);
        if (tree && method === "GET")
          return treeAnswer(tree[1] ? decodeURIComponent(tree[1]) : null);
        // The records a mention names (apps/server/src/related.ts `titledRows`): the books and `titled`, by title.
        if (p === "api/data/titled" && method === "GET") {
          const want = (new URLSearchParams(path.split("?")[1] ?? "").get("title") ?? "")
            .trim()
            .toLowerCase();
          const hits = [
            ...rows.map((r) => ({
              id: r.id,
              type: "t_libro",
              collection: "Libros",
              title: String(r.values.f_titulo ?? ""),
              updated: Date.UTC(2026, 9, 20, 9),
            })),
            ...(opts.titled ?? []),
          ].filter((h) => h.title.trim().toLowerCase() === want);
          const all = [...hits, ...renamedFrom(want)];
          const unsure =
            !hits.length && all.length === 1 && binnedFrom(want) ? { unsure: true } : {};
          return [200, JSON.stringify({ rows: all.slice(0, 20), count: all.length, ...unsure })];
        }
        // What the books its mentions named are called now (apps/server/src/related.ts `namedNow`, task 341).
        if (p === "api/data/named" && method === "POST") {
          const either: string[] = [];
          const now = ((body as { titles?: string[] })?.titles ?? []).flatMap((title) => {
            const want = title.trim().toLowerCase();
            const has = [
              ...rows.map((r) => r.values.f_titulo),
              ...(opts.titled ?? []).map((x) => x.title),
            ];
            const [one, ...others] = renamedFrom(want);
            if (!one) return [];
            const taken = has.some((x) => plain(x) === want);
            if (!taken && !others.length && !binnedFrom(want)) return [[title, one] as const];
            either.push(title);
            return [];
          });
          return [200, JSON.stringify({ now: Object.fromEntries(now), either, ...madeOfBooks() })];
        }
        // What «Buscar» finds among the records (apps/server/src/related.ts `foundRows`): the books and `titled`
        // with every word in the title first, then the books with them in their text.
        if (p === "api/data/search" && method === "GET") {
          const fold = (x: string) =>
            x
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "");
          const q = new URLSearchParams(path.split("?")[1] ?? "").get("q") ?? "";
          const words = fold(q)
            .split(/[^\p{L}\p{N}]+/u)
            .filter(Boolean);
          const has = (x: string) => {
            const f = fold(x);
            // Signs alone find the title that is them.
            if (!words.length) return !!q.trim() && f.trim() === fold(q).trim();
            return words.every((w) => f.includes(w));
          };
          const all = [
            ...rows.map((r) => ({
              id: r.id,
              type: "t_libro",
              collection: "Libros",
              title: String(r.values.f_titulo ?? ""),
              updated: Date.UTC(2026, 9, 20, 9),
              text: String((r as { body?: unknown }).body ?? ""),
            })),
            ...(opts.titled ?? []).map((t) => ({ ...t, text: "" })),
          ];
          const found = [
            ...all.filter((h) => has(h.title)).map((h) => ({ ...h, inTitle: true })),
            ...all
              .filter((h) => !has(h.title) && has(h.text))
              .map((h) => ({ ...h, inTitle: false })),
          ].map(({ text: _, ...h }) => h);
          const outside = (w.__outside as Options["outside"]) ?? opts.outside;
          const external = new URLSearchParams(path.split("?")[1] ?? "").has("tz")
            ? (outside?.found ?? [])
                .filter((e) => words.length && has(e.title))
                .map((e) => ({ ...e, inTitle: true }))
            : null;
          return [
            200,
            JSON.stringify({
              rows: found.slice(0, 30),
              ...(external ? { external, missing: outside?.missing ?? [] } : {}),
            }),
          ];
        }
        // «Eliminadas» (AU-191): the list's own read with `deleted=1`, the deleted automations' rows.
        if (
          p === `api/data/types/${FL}/rows` &&
          method === "GET" &&
          new URLSearchParams(path.split("?")[1] ?? "").get("deleted") === "1"
        ) {
          const gone = deletedAutoRows();
          return [200, JSON.stringify({ rows: gone, count: gone.length })];
        }
        if (p === "api/data/changes") {
          const since = rowLog.slice(
            Number(new URLSearchParams(path.split("?")[1] ?? "").get("since")),
          );
          if (since.includes("$types"))
            return [
              200,
              JSON.stringify({
                version: rowLog.length,
                full: true,
                types: {},
                ...shownMark(),
                ...theirsMark(),
              }),
            ];
          const ids = since.filter((id) => !id.startsWith("$"));
          const t_libro = {
            rows: rows.filter((r) => ids.includes(r.id)),
            gone: ids.filter((id) => !rows.some((r) => r.id === id)),
            titles: titlesOf(),
            ...purgedIds(),
            columns: {},
          };
          return [
            200,
            JSON.stringify({
              version: rowLog.length,
              names: namesMark(),
              types: ids.length ? { t_libro } : {},
              ...(opts.beforeMade
                ? {}
                : {
                    touched: ids.length
                      ? { t_libro: rowLog.findLastIndex((id) => !id.startsWith("$")) + 1 }
                      : {},
                  }),
              ...shownMark(),
              ...theirsMark(),
            }),
          ];
        }
        if (method !== "GET" && /^api\/data\/types(\/[^/]+(\/fields.*)?)?$/.test(p))
          rowLog.push("$types");
        if (method !== "GET" && p.startsWith("api/pages") && !/\/(shown|feed)/.test(p))
          rowLog.push("$page");
        const sharedNow = opts.shared === null ? null : sharedAnswer(method, path, body);
        if (sharedNow) return sharedNow;
        const leftNow = leftAnswer(method, p, body);
        if (leftNow) return leftNow;
        const remembered = memoryAnswer(method, p, path, body);
        if (remembered) return remembered;
        // The audit's and the server's own update (A-51) answer as the test says, like the agent's.
        const audited = p.startsWith("api/data/audit/") || /^api\/data\/server(\/|$)/.test(p);
        if (p.startsWith("api/data/") && !audited) return dataAnswer(method, p, body, path);
        if (p === "api/observations" || p.startsWith("api/observations/"))
          return observationsAnswer(method, p, path, body as Record<string, unknown> | null);
        if (p === "api/pages-trash")
          return [
            200,
            JSON.stringify({ pages: trash.map((x) => ({ ...x, spec: undefined, deleted: 1 })) }),
          ];
        const shown = /^api\/pages\/([^/]+)\/shown(?:\/([^/]+))?$/.exec(p);
        if (shown) return shownAnswer(method, shown[1] as string, shown[2]);
        const feeding = /^api\/pages\/([^/]+)\/feed$/.exec(p);
        if (feeding && method === "POST") return feedAnswer(feeding[1] as string);
        if (p === "api/pages" || p.startsWith("api/pages/")) return pageAnswer(method, p, body);
        if (p === "api/views" || p.startsWith("api/views/"))
          return ownViews.answer(method, path, body);
        const started =
          p === "api/agent/press" && method === "POST" ? pressedAutomation(body) : null;
        if (started) return started;
        const saved = /^api\/agent\/automations\/functions(?:\/([^/]+))?(\/restore)?$/.exec(p);
        if (saved) return functionAnswer(method, saved[1] ?? "", !!saved[2], body);
        const packed = /^api\/agent\/automations\/packages(?:\/([^/]+))?(\/restore)?$/.exec(p);
        if (packed) return packageAnswer(method, packed[1] ?? "", !!packed[2], body);
        const automation =
          /^api\/agent\/automations(?:\/([^/]+))?(\/draft|\/layout|\/duplicate|\/restore|\/test(?:\/rows|\/sample|\/preview)?|\/publish|\/versions(?:\/\d+)?|\/enabled|\/ask|\/run|\/runs(?:\/[^/]+(?:\/rows|\/retry|\/undo|\/pin|\/asked|\/answer)?)?|\/pins\/[^/]+|\/learning)?$/.exec(
            p,
          );
        if (automation)
          return automationAnswer(
            method,
            automation[1],
            automation[2],
            body,
            path.split("?")[1] ?? "",
          );
        if (opts.webs && (p === "api/agent/webs" || p.startsWith("api/agent/webs/keys/")))
          return websAnswer(method, p, body);
        if (p === "api/agent/proposals" && inbox)
          return [200, JSON.stringify({ proposals: inbox })];
        if (p === "api/agent/requests" && asked)
          return [
            200,
            JSON.stringify({
              requests: asked,
              ...(learned ? { learning: learned } : {}),
              ...(suggested ? { instructions: suggested } : {}),
              ...(habits ? { habits } : {}),
            }),
          ];
        if (opts.live && p.startsWith("api/agent/live/") && method === "GET") {
          const from = Number(new URLSearchParams(path.split("?")[1] ?? "").get("after")) || 0;
          return [200, JSON.stringify({ events: opts.live.events.slice(from), done: false })];
        }
        const answered = /^api\/agent\/requests\/([^/]+)\//.exec(p);
        if (answered && asked) asked = asked.filter((x) => x.id !== answered[1]);
        const decided = /^api\/agent\/proposals\/([^/]+)\/(accept|reject)$/.exec(p);
        // «Preparar respuesta» on a mail (D-146): its card waits with the others.
        if (p === "api/agent/replies" && method === "POST" && opts.reply) {
          const made = opts.reply as { id: string; run?: string };
          inbox = [...(inbox ?? []).filter((x) => x.id !== made.id), made];
          return [
            200,
            JSON.stringify({
              run: made.run ?? "run_reply",
              status: "done",
              proposals: [made.id],
              error: null,
            }),
          ];
        }
        if (decided) {
          // The run whose proposal it is moves with it (AU-193), unless the answer given is an error.
          const key = `POST api/agent/proposals/:id/${decided[2]}`;
          const list = opts.agent?.[key];
          const item = list?.[Math.min(agentCalls[key] ?? 0, list.length - 1)] as
            | { __status?: unknown; error?: unknown }
            | undefined;
          // An answer that could not be left in his drafts still waits; cut half way, it says that it may be there.
          const left = String(item?.error ?? "").startsWith("tool-reply-") || !!opts.leftElsewhere;
          if (inbox && opts.leftElsewhere) {
            const is = (reply: object) =>
              (inbox ?? []).map((x) => (x.id === decided[1] ? { ...x, reply } : x));
            inbox = is({ leaving: true, text: "Lo del otro" });
            setTimeout(() => {
              inbox = is({ text: "Lo del otro" });
            }, opts.leftElsewhere);
          }
          if (inbox && !left) inbox = inbox.filter((x) => x.id !== decided[1]);
          if (inbox && left && !opts.leftElsewhere && decided[2] === "accept") {
            const said = (body as { edits?: { values?: { text?: string } } } | undefined)?.edits
              ?.values?.text;
            const next = (x: { id: string }) =>
              x.id !== decided[1]
                ? x
                : {
                    ...x,
                    reply: {
                      ...(item?.error === "tool-reply-unsure" ? { unsure: true } : {}),
                      ...(said ? { text: said } : {}),
                    },
                  };
            // While it is being left it does not wait: it comes back when it could not be.
            const all = inbox.map(next);
            if (opts.acceptMs) {
              inbox = all.filter((x) => x.id !== decided[1]);
              setTimeout(() => {
                inbox = all;
              }, opts.acceptMs - 100);
            } else inbox = all;
          }
          runProposalDecided(
            decided[1] as string,
            decided[2] as "accept" | "reject",
            typeof item?.__status === "number" ? String(item.error ?? "error") : null,
          );
        }
        // A decision taken back («Deshacer»): the proposal waits again, where it was.
        const restored = /^api\/agent\/proposals\/([^/]+)\/restore$/.exec(p);
        if (restored && inbox) {
          const all = (
            opts.agent?.["GET api/agent/proposals"]?.[0] as
              | { proposals: { id: string }[] }
              | undefined
          )?.proposals;
          const back = all?.find((x) => x.id === restored[1]);
          if (back && !inbox.some((x) => x.id === back.id))
            inbox = (all ?? []).filter(
              (x) => x.id === back.id || inbox?.some((y) => y.id === x.id),
            );
        }
        if (decided) ghosts = ghosts.filter((g) => g.proposal !== decided[1]);
        if (
          audited ||
          p.startsWith("api/agent/") ||
          p === "api/mail" ||
          p.startsWith("api/mail/")
        ) {
          let key = `${method} ${p
            .replace(/\/proposals\/[^/]+\//, "/proposals/:id/")
            .replace(/\/requests\/[^/]+\//, "/requests/:id/")
            .replace(/\/runs\/[^/]+\//, "/runs/:id/")
            .replace(/\/runs\/[^/]+$/, "/runs/:id")
            .replace(/\/visibility\/[^/]+$/, "/visibility/:type")
            .replace(/\/access\/[^/]+$/, "/access/:type")
            .replace(/\/extensions\/[^/]+\/(activate|reject|revert)$/, "/extensions/:id/$1")
            .replace(/\/extensions\/(?!proposals$)[^/]+$/, "/extensions/:id")
            .replace(/\/models\/roles\/[^/]+$/, "/models/roles/:role")
            .replace(/\/audit\/actions\/[^/]+$/, "/audit/actions/:seq")
            .replace(/\/audit\/rows\/[^/]+$/, "/audit/rows/:id")
            .replace(/\/models\/keys\/[^/]+$/, "/models/keys/:connection")
            .replace(/\/models\/tags\/[^/]+$/, "/models/tags/:tag")
            .replace(/\/models\/account\/[^/]+$/, "/models/account/:kind")
            .replace(/\/live\/[^/]+$/, "/live/:id")
            .replace(/\/origin\/[^/]+$/, "/origin/:id")
            .replace(/\/chats\/[^/]+$/, "/chats/:id")
            .replace(/\/banks\/(accounts|lines)\/[^/]+$/, "/banks/$1/:id")
            .replace(/\/banks\/c\d+$/, "/banks/:id")
            .replace(/\/mail\/webmail\/[^/]+$/, "/mail/webmail/:id")}`;
          // «Modelo»'s choices by kind of call (§5.16): `GET api/agent/models/choices?kind=reading` when a test gives
          // that kind its own answers, else the same for every kind.
          const byKind =
            p === "api/agent/models/choices" ? `${key}?${path.split("?")[1] ?? ""}` : null;
          if (byKind && opts.agent?.[byKind]?.length) key = byKind;
          const list = opts.agent?.[key];
          // Unscripted, a server without the list: what is said goes in the device's own conversation.
          if (!list?.length && key === "POST api/agent/conversations")
            return [404, '{"error":"not-found"}'];
          if (!list?.length) return [503, '{"error":"agent-off"}'];
          const n = agentCalls[key] ?? 0;
          agentCalls[key] = n + 1;
          // An answer with `__status` is an error the server would send (`{ __status: 400, error: "auth" }`).
          const item = list[Math.min(n, list.length - 1)] as Record<string, unknown> | undefined;
          if (item && typeof item === "object" && typeof item.__status === "number") {
            const { __status, ...rest } = item;
            return [__status as number, JSON.stringify(rest)];
          }
          const listed = p.startsWith("api/agent/models/") && !p.endsWith("/choices");
          if (listed && Array.isArray(item?.models) && Array.isArray(item.tags)) {
            const its = item.models as { id: string; server?: boolean }[];
            models.own = its.filter((m) => !m.server).map((m) => m.id);
            models.tags = [...(item.tags as typeof models.tags)];
          } else if (key === "POST api/agent/models/tags" && typeof item?.id === "string")
            models.tags.push({ id: item.id, name: String((body as { name?: unknown }).name) });
          // What the work an answer set going proposes, some time after it answered, as a run does (task 253):
          // `__proposes: { after: ms, proposal }`, left out of the answer.
          if (item && typeof item === "object" && item.__proposes) {
            const { __proposes, ...rest } = item as {
              __proposes: { after: number; proposal: { id: string } };
            };
            setTimeout(() => {
              inbox = [...(inbox ?? []), __proposes.proposal];
            }, __proposes.after);
            return [200, JSON.stringify(rest)];
          }
          // What a turn set on a page's controls, as the server's pages.set_value would (a page's chat, D-61):
          // `__values: { page, values: { blockId: value } }`, applied to the pages kept here, then left out.
          if (item && typeof item === "object" && item.__values) {
            const { __values, ...rest } = item as {
              __values: { page: string; values: Record<string, unknown> };
            };
            const pg = pageList.find((x) => x.id === __values.page) as
              | { spec: { blocks: Record<string, unknown>[] } }
              | undefined;
            if (pg)
              pg.spec = {
                ...pg.spec,
                blocks: pg.spec.blocks.map((b) =>
                  typeof b.id === "string" && b.id in __values.values
                    ? { ...b, value: __values.values[b.id] }
                    : b,
                ),
              };
            return [200, JSON.stringify(rest)];
          }
          return [200, JSON.stringify(item)];
        }
        const ok = (name: string): [number, string] => [200, examples[name]!];
        // A chart deleted comes back whole, with where it was, for «Deshacer» to put it there again (task 219).
        const goneChart = method === "DELETE" && /\/charts\/([^/]+)$/.exec(p);
        if (goneChart) {
          const all = JSON.parse(examples["charts.json"]!).charts as { id: string }[];
          const position = all.findIndex((c) => c.id === goneChart[1]);
          return [200, JSON.stringify({ chart: all[position], position, widgets: [] })];
        }
        if (p.endsWith("/charts/restore"))
          return [200, JSON.stringify((body as { chart: unknown }).chart)];
        if (method === "DELETE") return [204, ""];
        if (p.endsWith("/home")) {
          const home = JSON.parse(examples["home.json"] as string) as {
            components: { type: string }[];
          };
          const on = quickable().filter((c) => c.quick.on);
          home.components = [
            ...home.components.filter((c) => c.type === "button" && !opts.noForms),
            ...on.map(({ quick }) => ({
              type: "button",
              label: quick.name,
              screen: quick.screen,
              icon: "add",
              style: "primary",
            })),
            ...home.components.filter((c) => c.type !== "button"),
          ];
          return [200, JSON.stringify(home)];
        }
        if (p.endsWith("/screens/capture-expense")) return ok("screen-capture-expense.json");
        const form = /\/screens\/(capture-[^/]+)$/.exec(p)?.[1];
        if (form) {
          const screen = quickScreen(form);
          return screen ? [200, JSON.stringify(screen)] : [404, examples["error.json"]!];
        }
        // As the server gives a source's options: those that match `q`, `limit` at most (service.ts `options`).
        const source = /\/options\/([^/]+)$/.exec(p)?.[1];
        // What a source answers from now on (`window.__options`, by its name): something made meanwhile elsewhere.
        const made = (w.__options as Record<string, unknown[]> | undefined)?.[source ?? ""];
        if (made) return [200, JSON.stringify({ options: made })];
        if (source) {
          const given = JSON.parse(
            examples[`options-${decodeURIComponent(source)}.json`] ??
              examples["options-people.json"]!,
          ) as { options: { value: string; label: string }[] };
          const asked = new URLSearchParams(path.split("?")[1] ?? "");
          const plain = (s: string) =>
            s
              .normalize("NFD")
              .replace(/\p{Mn}/gu, "")
              .toLowerCase();
          const words = plain(asked.get("q") ?? "")
            .split(/\s+/)
            .filter(Boolean);
          const options = given.options
            .filter((o) => words.every((w) => plain(`${o.label} ${o.value}`).includes(w)))
            .slice(0, Number(asked.get("limit") ?? 50));
          return [200, JSON.stringify({ ...given, options })];
        }
        // A chart of any collection too (D-178), unless the server is one from before (`noAnyCharts`).
        if (p.endsWith("/charts/catalog"))
          return [
            200,
            JSON.stringify({
              ...JSON.parse(examples["chart-catalog.json"]!),
              ...(opts.noAnyCharts
                ? {}
                : { any: true, money: opts.money ? "t_01m6mov4k2v9q" : null }),
            }),
          ];
        if (p.endsWith("/charts/preview")) return ok("chart-preview-split.json");
        if (p.endsWith("/charts") && method === "GET")
          return ownCharts ? [200, JSON.stringify({ charts: ownCharts })] : ok("charts.json");
        if (p.endsWith("/charts/order")) return ok("charts.json");
        // What one point of a chart's detail counts: none, unless a test gives them.
        if (/\/charts\/[^/]+\/rows$/.test(p))
          return [
            200,
            examples["chart-rows.json"] ?? '{"type":"","rows":[],"total":0,"titles":{}}',
          ];
        if (p.includes("/data")) {
          const ok = (file: string): [number, string] => [
            200,
            JSON.stringify({ ...JSON.parse(examples[file] as string), ...madeOfBooks() }),
          ];
          if (p.includes("spending-by-category")) {
            return ok(
              path.includes("drill=")
                ? "chart-spending-by-category-drill.json"
                : "chart-spending-by-category.json",
            );
          }
          if (p.includes("monthly-spending")) return ok("chart-monthly-spending.json");
          return ok("chart-eating-out.json");
        }
        if (p.endsWith("/shortcuts") && method === "GET") return ok("shortcuts.json");
        if (p.endsWith("/shortcuts/order")) return ok("shortcuts.json");
        // a saved shortcut comes back as it was sent (a new one gets an id)
        if (p.includes("/shortcuts") && body !== undefined)
          return [
            200,
            JSON.stringify({ ...(body as object), id: (body as { id?: string }).id || "nuevo" }),
          ];
        if (p.endsWith("/widgets") && method === "GET") return ok("widgets.json");
        if (p.includes("/widgets"))
          return [200, '{"id":"w-new","chart_id":"eating-out","size":"medium"}'];
        // Captures told as kept and refused since (`refused`, the same file): each until it is let go of.
        if (p.endsWith("/actions/refused")) return [200, JSON.stringify({ refused: refusedLater })];
        refusedLater = refusedLater.filter(
          (x) => method !== "DELETE" || !p.endsWith(`/actions/${x.request.client_id}`),
        );
        // Undo of a capture just saved (apps/server/src/v1/service.ts undoAction).
        if (/\/actions\/[^/]+$/.test(p) && method === "DELETE")
          return [
            200,
            JSON.stringify({ status: "ok", message: "Deshecho", field_errors: {}, navigate: null }),
          ];
        if (p.endsWith("/actions")) {
          if (opts.action === "offline") return null;
          // What the server says of a value that is not in its list (apps/server/src/v1/capture.ts).
          if (w.__refuseCapture)
            return [
              200,
              JSON.stringify({
                status: "invalid",
                message: "Revisa los campos marcados",
                field_errors: w.__refuseCapture,
              }),
            ];
          return ok(
            opts.action === "invalid" ? "action-result-invalid.json" : "action-result-ok.json",
          );
        }
        // a saved chart comes back as it was sent (a new one gets an id)
        if (p.includes("/charts") && body !== undefined) {
          const chart = { ...(body as object), id: (body as { id?: string }).id || "nueva" };
          if (ownCharts)
            ownCharts = ownCharts.some((c) => c.id === chart.id)
              ? ownCharts.map((c) => (c.id === chart.id ? chart : c))
              : [...ownCharts, chart];
          return [200, JSON.stringify(chart)];
        }
        return [404, examples["error.json"]!];
      };
      // Boni's own collections (boni-records.ts): counted in Node with the real engine, as the server would; a block
      // of Libros' rows, picked here by its filter and the bar clicked.
      const day = () => new Date().toISOString().slice(0, 10);
      const call = (kind: string, b: unknown) =>
        (w.__boniEngine as (k: string, b: unknown, t: string, none?: boolean) => Promise<unknown>)(
          kind,
          b,
          day(),
          opts.boniNone,
        );
      const isSys = (x: unknown) =>
        String((x as { collection?: unknown })?.collection ?? "").startsWith("t_sys_");
      // The movements and their categories (money-records.ts), counted in Node with the page's controls.
      const moneyIds = new Set((money as { id: string }[]).map((t) => t.id));
      const isMoney = (x: unknown) =>
        moneyIds.has(String((x as { collection?: unknown })?.collection ?? ""));
      // A movement edited, put in the trash or brought back, kept here as the server would.
      const edits: MoneyEdits = { ...opts.moneyEdits };
      const trashed: MoneyEdits = {};
      const spend = (kind: string, b: unknown) =>
        (w.__moneyEngine as (k: string, b: unknown, t: string, e: unknown) => Promise<unknown>)(
          kind,
          b,
          day(),
          edits,
        );
      const engine = async (
        method: string,
        path: string,
        body?: unknown,
      ): Promise<[number, string] | null> => {
        const p = path.split("?")[0]!;
        const own = /^api\/data\/types\/(t_sys_[a-z]+)\/rows$/.exec(p);
        // «Mis datos» and «Automatizaciones» are made apart (myRows, autoRows), as on the server.
        if (own && method === "GET" && own[1] !== "t_sys_datos" && own[1] !== "t_sys_flujos")
          return [200, JSON.stringify(await call("list", own[1]))];
        const spent = /^api\/data\/types\/([a-z0-9_]+)\/rows$/.exec(p);
        if (spent && method === "GET" && moneyIds.has(spent[1] as string))
          return [200, JSON.stringify(await spend("list", spent[1]))];
        const mov = /^api\/data\/rows\/(e_01m6mv\d+)(\/restore)?$/.exec(p);
        if (moneyIds.size && mov && method !== "GET") {
          const id = mov[1] as string;
          if (mov[2]) edits[id] = trashed[id] ?? {};
          else if (method === "DELETE") {
            trashed[id] = edits[id] ?? {};
            edits[id] = null;
          } else edits[id] = { ...edits[id], ...(body as { values: object }).values };
          const list = (await spend("list", "t_01m6mov4k2v9q")) as { rows: { id: string }[] };
          return [200, JSON.stringify({ row: list.rows.find((r) => r.id === id) })];
        }
        // A chart of a collection, its preview and the rows of a point: counted in Node with the server's own engine over
        // the rows this server gives of that collection (D-178).
        const of = /^api\/v1\/charts\/(?:preview|([^/]+)\/(data|rows))$/.exec(p);
        // One saved is looked at the same way first: what it names has to be there.
        const saved =
          (method === "POST" && p === "api/v1/charts") ||
          (method === "PUT" && /^api\/v1\/charts\/(?!order$)[^/]+$/.test(p));
        const spec = (
          saved
            ? body
            : of?.[1]
              ? ownCharts?.find((c) => c.id === of[1])
              : (body as { spec?: unknown })?.spec
        ) as { collection?: string } | undefined;
        if ((of || saved) && spec?.collection) {
          const types = JSON.parse(answer("GET", "api/data/types")?.[1] ?? "{}").types;
          const get = `api/data/types/${spec.collection}/rows`;
          const all = (await engine("GET", get)) ?? answer("GET", get);
          const got = JSON.parse(all?.[0] === 200 ? all[1] : "{}");
          const point = new URLSearchParams(path.split("?")[1] ?? "").get("point");
          const made = await (
            w.__chartEngine as (b: unknown, t: string) => Promise<{ status: number; body: unknown }>
          )(
            {
              spec,
              types,
              rows: got.rows ?? [],
              titles: got.titles ?? {},
              ...(of?.[2] === "rows" ? { point } : {}),
            },
            day(),
          );
          if (saved && made.status === 200) return null;
          return [made.status, JSON.stringify(made.body)];
        }
        if (p === "api/data/blocks/rows") {
          const b = (body ?? {}) as { block?: Record<string, unknown>; drill?: string };
          // A page's table (task 102): the movements counted in Node with its rules and the page's values; any other
          // collection's rows whole (the app reads the same rules over them).
          if (b.block?.type === "database") {
            const src = String(b.block.source ?? "");
            if (moneyIds.has(src)) return [200, JSON.stringify(await spend("rows", b))];
            const get = `api/data/types/${src}/rows`;
            const all = (await engine("GET", get)) ?? answer("GET", get);
            if (!all || all[0] !== 200) return all;
            const got = JSON.parse(all[1]) as { rows?: unknown[]; total?: number };
            const total = got.total ?? got.rows?.length ?? 0;
            return [200, JSON.stringify({ ...got, type: src, total })];
          }
          if (isSys(b.block)) return [200, JSON.stringify(await call("rows", b))];
          if (isMoney(b.block)) return [200, JSON.stringify(await spend("rows", b))];
          const x = b.block ?? {};
          const picked = rows.filter(
            (r) =>
              (!x.filterField || r.values[String(x.filterField)] === x.filterValue) &&
              (!b.drill || String(r.values[String(x.groupBy)] ?? "") === b.drill),
          );
          return [
            200,
            JSON.stringify({
              type: "t_libro",
              rows: picked,
              total: picked.length,
              titles: {},
              columns: {},
              ...madeOfBooks(),
            }),
          ];
        }
        if (p === "api/data/blocks") {
          const list = ((body ?? {}) as { blocks?: unknown[] }).blocks ?? [];
          if (list.some(isMoney)) return [200, JSON.stringify(await spend("blocks", body))];
          if (!list.some(isSys)) return null;
          const mine = (await call("blocks", {
            ...(body as object),
            blocks: list.filter(isSys),
          })) as {
            results: object;
          };
          const rest = list.filter((x) => !isSys(x));
          const theirs = rest.length
            ? (JSON.parse(answer(method, path, { blocks: rest })?.[1] ?? "{}") as {
                results?: object;
              })
            : {};
          return [200, JSON.stringify({ results: { ...theirs.results, ...mine.results } })];
        }
        return null;
      };
      // `window.__previewSlow` ({ expr, ms }): a preview whose expression has `expr` in it is answered after `ms`, so
      // a later ask can be answered first (AU-23: the latest wins).
      const slowPreview = (path: string) => {
        const slow = w.__previewSlow as { expr: string; ms: number } | undefined;
        if (!slow || !path.includes("/test/preview?")) return 20;
        const expr = new URLSearchParams(path.split("?")[1]).get("expr") ?? "";
        return expr.includes(slow.expr) ? slow.ms : 20;
      };
      const keepEars = (change: (m: InventedEars, i: number) => InventedEars) => {
        w.__ears = (w.__ears as InventedEars[]).map(change);
        sessionStorage.setItem("__ears", JSON.stringify(w.__ears));
      };
      w.boniDesktop = {
        // The desktop apps of this computer (A-52): their versions, and how their update answers.
        ...(opts.apps
          ? {
              appsInstalled: async () => opts.apps?.here,
              // Each step comes when the test emits it: `{ type: "apps", state }`.
              appsUpdate: async (wanted: unknown) => {
                record("__calls", `appsUpdate ${JSON.stringify(wanted)}`);
              },
              appsState: async () => opts.apps?.state ?? { phase: null, percent: 0, error: null },
              appsRestart: async () => record("__calls", "appsRestart"),
            }
          : {}),
        ...(opts.voice
          ? {
              voiceState: async () => ({
                ready: w.__voiceHere ?? opts.voice?.here,
                bytes: 488_140_948,
                have: 0,
              }),
              voiceGet: (id?: string) =>
                new Promise((ok) => {
                  record("__calls", `voiceGet ${id ?? ""}`);
                  // It goes on with the page closed: one loaded again finds it coming.
                  if (w.__ears) keepEars((m, i) => ({ ...m, coming: id ? m.id === id : i === 0 }));
                  w.__voiceGot = (how: string) => {
                    w.__voiceHere = how === "ready";
                    if (w.__ears) keepEars((m) => ({ ...m, coming: false }));
                    if (id && how === "ready")
                      keepEars((m) => ({
                        ...m,
                        used: m.id === id,
                        ...(m.id === id ? { ready: true, have: m.bytes } : {}),
                      }));
                    ok(how);
                  };
                }),
              voiceCancel: (id?: string) => {
                record("__calls", `voiceCancel ${id ?? ""}`);
                if (w.__ears) keepEars((m) => ({ ...m, coming: false }));
                (w.__voiceGot as ((how: string) => void) | undefined)?.("cancelled");
              },
              voiceWarm: () => undefined,
              voiceRecognise: async (pcm: ArrayBuffer) => {
                record("__calls", `voiceRecognise ${pcm.byteLength}`);
                const said = opts.voice?.says?.shift();
                if (said === null) throw new Error("ended");
                return said ?? "";
              },
            }
          : {}),
        ...(opts.speech
          ? {
              speechState: async () => ({
                ready: w.__speechHere ?? opts.speech?.here ?? true,
                bytes: 128_774_318,
                have: 0,
              }),
              speechGet: async () => {
                w.__speechHere = true;
                return "ready";
              },
              speechCancel: () => undefined,
              speechWarm: () => undefined,
              speechSpeak: async (text: string, lang: string, speaker?: number) => {
                record(
                  "__calls",
                  `speechSpeak ${lang} ${text}${speaker === undefined ? "" : ` ${speaker}`}`,
                );
                if (opts.speech?.mute) throw new Error("ended");
                return { pcm: new ArrayBuffer((opts.speech?.ms ?? 0) * 16), rate: 8000 };
              },
            }
          : {}),
        ...(opts.voices
          ? {
              voiceModels: async () => {
                if (w.__earsLost) throw new Error("lost");
                w.__ears ??= JSON.parse(sessionStorage.getItem("__ears") ?? "null") ?? opts.voices;
                return w.__ears;
              },
              useVoice: async (id: string) => {
                record("__calls", `useVoice ${id}`);
                const all = w.__ears as InventedEars[];
                if (w.__earsRefuse || !all.some((m) => m.id === id && m.ready)) return false;
                w.__ears = all.map((m) => ({ ...m, used: m.id === id }));
                return true;
              },
              removeVoice: async (id: string) => {
                record("__calls", `removeVoice ${id}`);
                if (w.__earsRefuse) return false;
                w.__ears = (w.__ears as InventedEars[]).map((m) =>
                  m.id === id ? { ...m, ready: false, have: 0 } : m,
                );
                return true;
              },
              speaker: async () => ({ used: w.__speaker ?? 0, of: 10 }),
              useSpeaker: async (n: number) => {
                record("__calls", `useSpeaker ${n}`);
                if (w.__earsRefuse) throw new Error("lost");
                w.__speaker = n;
              },
            }
          : {}),
        async request(method: string, path: string, body?: unknown) {
          record(
            "__requests",
            `${method} ${path}${body === undefined ? "" : ` ${JSON.stringify(body)}`}`,
          );
          if (!settings.serverUrl || !settings.hasToken)
            return { ok: false, offline: false, notConfigured: true };
          readLibros();
          // `fault`: a request that never reaches the server above.
          const f = w.__fault as Fault | null | undefined;
          if (f && `${method} ${path}`.startsWith(f.on)) {
            if ("status" in f)
              return {
                ok: true,
                status: f.status,
                body: JSON.stringify({ error: f.error ?? "", max: f.max, ...f.with }),
              };
            if ("lost" in f) {
              answer(method, path, body);
              return { ok: false, offline: true, message: "timeout" };
            }
            if (f.cutAfter) await new Promise((r) => setTimeout(r, f.cutAfter));
            return { ok: false, offline: true, message: f.cutAfter ? "timeout" : "refused" };
          }
          const part = path.includes("/rows?after=");
          while (part && w.__parts === "held") await new Promise((r) => setTimeout(r, 20));
          // `window.__offline`: no connection while it is true.
          const a =
            (opts.offline ?? w.__offline) || (part && w.__parts === "cut")
              ? null
              : (refused(method, path, body) ??
                (await engine(method, path, body)) ??
                answer(method, path, body));
          if (method !== "GET" && path.startsWith("api/data/")) keepLibros();
          await new Promise((r) =>
            setTimeout(
              r,
              opts.acceptMs && /^api\/agent\/proposals\/[^/]+\/accept/.test(path)
                ? opts.acceptMs
                : opts.searchMs && path.startsWith("api/data/search?")
                  ? opts.searchMs
                  : opts.turnMs && path === "api/agent/turn"
                    ? opts.turnMs
                    : opts.live && path.startsWith("api/agent/live/")
                      ? opts.live.ms
                      : opts.slow &&
                          path === opts.slow.path &&
                          (opts.slow.method ?? method) === method
                        ? opts.slow.ms
                        : slowPreview(path),
            ),
          );
          record("__answered", `${method} ${path}`);
          if (opts.slow?.cut && path === opts.slow.path)
            return {
              ok: false,
              offline: true,
              message: "The operation was aborted due to timeout",
            };
          if (!a) return { ok: false, offline: true, message: "refused" };
          return { ok: true, status: a[0], body: a[1] };
        },
        storeRead: async (name: string) => files.get(name) ?? null,
        storeWrite: async (name: string, text: string) => {
          files.set(name, text);
          keepFiles();
        },
        storeRemove: async (name: string) => {
          files.delete(name);
          keepFiles();
        },
        getSettings: async () => settings,
        async setSettings(patch: Record<string, unknown>) {
          const {
            resetWidgets: _r,
            widgetHidden,
            ...rest
          } = patch as {
            resetWidgets?: boolean;
            widgetHidden?: { id: string; hidden: boolean };
          };
          record("__calls", `setSettings ${JSON.stringify(patch)}`);
          let hidden = settings.hiddenWidgets.filter((id) => id !== widgetHidden?.id);
          if (widgetHidden?.hidden) hidden = [...hidden, widgetHidden.id];
          settings = { ...settings, ...rest, hiddenWidgets: hidden };
          for (const l of listeners) l({ type: "settings", settings });
          return settings;
        },
        async login(form: { serverUrl: string; user: string; password: string; device: string }) {
          record("__calls", `login ${form.serverUrl} ${form.user} ${form.device}`);
          await new Promise((r) => setTimeout(r, 50));
          if (form.password !== "una-contrasena-larga") return { ok: false, code: "bad-login" };
          settings = {
            ...settings,
            serverUrl: form.serverUrl,
            hasToken: true,
            user: form.user,
            device: form.device,
            legacyToken: false,
            sessionEnded: false,
          };
          for (const l of listeners) l({ type: "settings", settings });
          return { ok: true, settings };
        },
        async logout() {
          record("__calls", "logout");
          settings = { ...settings, hasToken: false, user: "" };
          return settings;
        },
        suggestedDevice: async () => "portatil",
        onEvent(cb: (e: unknown) => void) {
          listeners.add(cb);
          (w as Record<string, unknown>).__emit = (e: unknown) => {
            for (const l of listeners) l(e);
          };
          // A proposal arrives in the server's inbox (the next look at it finds it).
          (w as Record<string, unknown>).__pushProposal = (p: { id: string }) => {
            inbox = [...(inbox ?? []), p];
          };
          return () => listeners.delete(cb);
        },
        setWidgets: (list: unknown[]) => record("__calls", `setWidgets ${list.length}`),
        broadcastRefresh: () => record("__calls", "broadcastRefresh"),
        openMain: (screen?: string) => record("__calls", `openMain ${screen ?? ""}`.trim()),
        // `__calendarSays`: what became of it («none»: Boni Calendar is not on this computer).
        openCalendar: async (event: string) => {
          record("__calls", `openCalendar ${event}`);
          return (w as Record<string, unknown>).__calendarSays ?? "opened";
        },
        setLabels: () => undefined,
        widgetDragStart: (kind: string) => record("__calls", `dragStart ${kind}`),
        widgetDragMove: () => record("__calls", "dragMove"),
        widgetDragEnd: () => record("__calls", "dragEnd"),
        widgetHide: () => record("__calls", "hide"),
        ...(opts.peek
          ? { openPeek: (screen: string) => record("__calls", `openPeek ${screen}`) }
          : {}),
        ...(opts.windows
          ? {
              openWindow: (screen: string) => record("__calls", `openWindow ${screen}`),
              closeWindow: () => record("__calls", "closeWindow"),
              takeLaunch: async () => opts.launch ?? null,
            }
          : {}),
        // A file dropped on Boni's window (0.4.86, A-24): it goes up in steps and the server keeps it as a row of
        // his files, answering as `POST api/data/files/upload` does (apps/server/src/drops.ts).
        // `at`: the collection it is added to and its row's first values, and the id its row will have, as the page
        // writes them; what is recorded leaves out the id, another each time.
        async uploadFile(
          file: File,
          progress: (sent: number, size: number) => void,
          at?: string,
          name = file.name,
        ) {
          const [place, own] = (at ?? "").split("&id=") as [string, string?];
          record("__calls", `upload ${name} ${file.size}${place ? ` ${place}` : ""}`);
          const steps = 6;
          for (let i = 1; i < steps; i++) {
            await new Promise((r) => setTimeout(r, (opts.uploadMs ?? 600) / steps));
            progress(Math.floor((file.size * i) / steps), file.size);
          }
          const ext = name.split(".").pop()?.toLowerCase() ?? "";
          const state = ["pdf", "csv", "txt", "xlsx"].includes(ext)
            ? "text"
            : ["jpg", "jpeg", "png"].includes(ext)
              ? "image"
              : "unreadable";
          const told = opts.uploadAnswers?.[name];
          if (told && !("lost" in told)) return told;
          const before = filesMade.get(own ?? "");
          if (before) return { status: 200, body: before };
          const keep = (body: string) => {
            if (own) filesMade.set(own, body);
            if (!told) return { status: 200, body };
            delete opts.uploadAnswers?.[name];
            return { error: "offline" };
          };
          uploads += 1;
          if (place) {
            const given = JSON.parse(new URLSearchParams(place).get("values") ?? "{}");
            const row = {
              id: `e_01drop${uploads}`,
              values: { ...given, f_title: name, f_boni_file: `sha-${uploads}` },
              updated: Date.now(),
            };
            fileRows.unshift(row);
            return keep(JSON.stringify({ ...row, name, type: "t_archivo", state }));
          }
          return keep(
            JSON.stringify({
              id: `e_01drop${uploads}`,
              name,
              type: "t_01archivos",
              mime: file.type,
              size: file.size,
              folder: "conversación/2026-11",
              state,
            }),
          );
        },
      };
    },
    {
      examples: { ...EXAMPLES, ...opts.examples },
      opts,
      pages,
      boni: boniTypes(new Date().toISOString().slice(0, 10)),
      money: opts.money ? moneyTypes() : [],
    },
  );
  if (!engined.has(page)) {
    engined.add(page);
    await page.exposeFunction("__boniEngine", boniEngine);
    await page.exposeFunction("__moneyEngine", moneyEngine);
    await page.exposeFunction("__chartEngine", chartEngine);
  }
  await page.goto(url);
}

/** The Bandeja's cards over the main area: its panel, made wide («Ampliar»). */
export async function openInboxPage(page: Page): Promise<void> {
  const panel = page.locator(".inbox-panel");
  if (!(await panel.isVisible()))
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^(Bandeja|Inbox)/ })
      .click();
  await panel
    .locator(".panel-head")
    .getByRole("button", { name: /^(Ampliar|Widen)$/ })
    .click();
}

/**
 * Something of the sidebar's «Páginas» opened by its name: one of Boni's template pages or own collections unfolds
 * the «Boni» branch first (it starts folded).
 */
export async function openInTree(page: Page, name: string): Promise<void> {
  const list = page.locator(".sidebar").getByRole("list", { name: /^(Páginas|Pages)$/ });
  const item = list.getByRole("button", { name, exact: true });
  const unfold = list.getByRole("button", { name: /^(Mostrar subpáginas|Show subpages): Boni$/ });
  // Boni's branch unfolds by itself when one of its pages is the one open, which may come just after the tree is drawn:
  // then what unfolds it is no longer there to press, and it is looked at again. Else it is unfolded here.
  await expect(async () => {
    if (!(await item.isVisible())) await unfold.click({ timeout: 1000 });
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await item.click();
}

/** Waits for the page on the screen to have come in: it rises some px as it does, and its boxes are read one by one. */
export const entered = (page: Page) => grown(page.locator(".main > .content"));

/**
 * Waits for an element's own animations to end: a menu grows in (scaled from 95 %), so where it opened is measured
 * once it has grown.
 */
export async function grown(l: Locator) {
  await l.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))).then(() => true),
  );
}

/** The map once it has fitted what it shows: a click aims where a box was, and it may be elsewhere by then. */
export async function mapSettled(page: Page) {
  let was: string | null = null;
  await expect
    .poll(
      async () => {
        const now = await page.locator(".mp-stage .react-flow__viewport").getAttribute("style");
        const same = now === was;
        was = now;
        return same;
      },
      { intervals: [300] },
    )
    .toBe(true);
}

/**
 * A mail card's source line keeps its icons whole however long its sender (task 68, I-21): the sender ends before
 * them, cut with «…»; each icon `size` px (28; 48 on the phone, for the finger), inside the line.
 */
export async function iconsWhole(card: Locator, size = 28) {
  const see = card.getByRole("button", { name: "Ver correo" });
  const gmail = card.getByRole("button", { name: "Abrir en Gmail" });
  await expect(see).toBeVisible();
  await expect(gmail).toBeVisible();
  const text = await card.locator(".inbox-source-text").boundingBox();
  const tools = await card.locator(".inbox-source-tools").boundingBox();
  const line = await card.locator(".inbox-source").boundingBox();
  if (!text || !tools || !line) throw new Error("the card's source line is not on screen");
  expect(text.x + text.width).toBeLessThanOrEqual(tools.x + 0.5);
  expect(tools.x + tools.width).toBeLessThanOrEqual(line.x + line.width + 0.5);
  expect(Math.round((await see.boundingBox())?.width ?? 0)).toBe(size);
  expect(Math.round((await gmail.boundingBox())?.width ?? 0)).toBe(size);
  expect(
    await card
      .locator(".inbox-source-text")
      .evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow),
  ).toBe("ellipsis");
}

/**
 * Changes the open view's layout (task 69), as a person does: a page's block by its one tab, a collection's view
 * by its settings' «Diseño». `db` is the block (`.db`).
 */
export async function setLayout(page: Page, db: Locator, name: string): Promise<void> {
  const head = db.locator(".db-head").first();
  const tab = head.getByRole("button", { name: "Diseño", exact: true });
  if (await tab.count()) {
    await tab.click();
    await page.getByRole("dialog", { name: "Diseño" }).getByRole("radio", { name }).click();
    return;
  }
  await head.getByRole("button", { name: "Ajustes de la vista" }).click();
  const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
  await box.getByRole("menuitem", { name: /^Diseño/ }).click();
  await box.getByRole("radio", { name }).click();
  await page.keyboard.press("Escape");
}

/** Filters the open view by a property's value from the bar (task 69): the head's «Filtro», the property, its value. */
export async function addFilter(page: Page, db: Locator, field: string, value: string) {
  await db.locator(".db-head").first().getByRole("button", { name: "Filtro", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Añadir filtro" })
    .getByRole("menuitem", { name: field, exact: true })
    .click();
  await page.getByRole("combobox", { name: "Valor" }).selectOption({ label: value });
  await page.keyboard.press("Escape");
}

/** Takes a filter away by its chip in the bar (task 69). */
export async function removeFilter(page: Page, db: Locator, text: string) {
  await db.locator(".db-bar").getByRole("button", { name: text }).click();
  await page.getByRole("button", { name: "Quitar filtro" }).click();
}

export async function recorded(page: Page): Promise<Shell> {
  return page.evaluate(() => {
    const w = window as unknown as Record<string, string[] | undefined>;
    return {
      requests: w.__requests ?? [],
      answered: w.__answered ?? [],
      calls: w.__calls ?? [],
    };
  });
}

/** What happens to the requests whose «METHOD path» starts with `on`: answered with an error, or no connection. */
export type Fault =
  | { on: string; status: number; error?: string; max?: number; with?: Record<string, unknown> }
  /** With `cutAfter`: the server never answers, and the shell cuts the request then (ms), as it does at its limit. */
  | { on: string; cutAfter?: number }
  /** The server does it, and its answer is lost on the way. */
  | { on: string; lost: true };
/** Breaks those requests from now on, and only the app's (`elsewhere` goes through); null mends them. */
export const fault = (page: Page, f: Fault | null) =>
  page.evaluate((x) => {
    (window as unknown as { __fault: unknown }).__fault = x;
  }, f);

/**
 * To call before `openApp`: Boni in a plain browser, whose store (`localStorage`) outlives a reload. `openApp`'s
 * stand-in answers `fetch`, not a desktop shell; its server starts again as the page does.
 */
export async function inBrowser(page: Page, language: "es" | "en" = "es"): Promise<void> {
  await page.addInitScript((language) => {
    if (location.protocol === "about:") return;
    type Shell = {
      request(
        method: string,
        path: string,
        body?: unknown,
      ): Promise<{ ok: boolean; status: number; body: string }>;
    };
    let shell: Shell | undefined;
    Object.defineProperty(window, "boniDesktop", {
      get: () => undefined,
      set: (v: Shell) => {
        shell = v;
        (window as unknown as { __shell: Shell }).__shell = v;
      },
    });
    localStorage.setItem("boni:token", "invented");
    localStorage.setItem(
      "boni:settings",
      JSON.stringify({
        serverUrl: location.origin,
        user: "ejemplo",
        device: "navegador",
        language,
      }),
    );
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = String(input);
      if (!shell || !path.startsWith("/api/")) return real(input, init);
      const a = await shell.request(
        init?.method ?? "GET",
        path.slice(1),
        init?.body ? JSON.parse(String(init.body)) : undefined,
      );
      if (!a.ok) throw new TypeError("offline");
      return new Response(a.status === 204 ? null : a.body, { status: a.status });
    };
  }, language);
}

/**
 * The app's own clock `times` faster, the stand-in server's with it: for a spec that waits for the app to ask again by
 * itself (every few seconds, later after a failure) and bounds no time. What it shows, asks and in which order is the
 * same; only the wait is shorter (task 438). Before `openApp`; never where a time is measured.
 */
export const hurry = (page: Page, times = 6) =>
  page.addInitScript((n) => {
    const { setTimeout: wait, setInterval: every } = window;
    const sooner = (f: typeof wait | typeof every) =>
      ((run: TimerHandler, ms = 0, ...rest: unknown[]) =>
        f.call(window, run, ms / n, ...rest)) as never;
    window.setTimeout = sooner(wait);
    window.setInterval = sooner(every);
    const day = Date.now();
    const now = Date.now.bind(Date);
    Date.now = () => Math.round(day + (now() - day) * n);
    const since = performance.now.bind(performance);
    performance.now = () => since() * n;
  }, times);

/** What another tab, or Boni Calendar, asks of the same server behind the app's back: its status and its answer. */
export async function elsewhere(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ({ method, path, body }) => {
      type Shell = {
        request(m: string, p: string, b?: unknown): Promise<{ status: number; body: string }>;
      };
      const w = window as unknown as { boniDesktop?: Shell; __shell?: Shell; __fault?: unknown };
      // The fault is the app's connection's, not the server's: read as the request leaves.
      const broken = w.__fault;
      w.__fault = null;
      const asking = (w.boniDesktop ?? (w.__shell as Shell)).request(method, path, body);
      w.__fault = broken;
      const r = await asking;
      return { status: r.status, body: JSON.parse(r.body) };
    },
    { method, path, body },
  );
}

/** The row open beside its table (task 231), in full. */
export async function inFull(page: Page) {
  await page
    .locator(".row-side")
    .getByRole("button", { name: /^(Agrandar|Enlarge)$/ })
    .click();
  await expect(page.locator(".main .row-doc")).toBeVisible();
}

/** Sends a shell event (tick, refresh, navigate) to the page. */
export async function emit(page: Page, event: unknown) {
  await page.evaluate(
    (e) => (window as unknown as { __emit: (e: unknown) => void }).__emit(e),
    event,
  );
}

/** Boni's log of runs («Registro»): from the conversation's tools (it is no longer in the sidebar). */
export async function openLog(page: Page, names = { chat: "Conversación", log: "Registro" }) {
  await page.locator(".sidebar").getByRole("button", { name: names.chat }).click();
  await page.locator(".chat-tools").getByRole("button", { name: names.log }).click();
}

/** A finger on the screen (the DevTools protocol's touches): it slides `dx` px, or stays `holdMs` and lifts. */
export async function touch(page: Page, el: Locator, o: { dx?: number; holdMs?: number }) {
  const b = (await el.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = b.x + b.width - 40;
  const y = b.y + b.height / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  if (o.holdMs) await page.waitForTimeout(o.holdMs);
  for (let i = 1; o.dx && i <= 10; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + ((o.dx ?? 0) * i) / 10, y }],
    });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
