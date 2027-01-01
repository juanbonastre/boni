import { dirname, join } from "node:path";
import { AnthropicProvider, anthropicOptions, JevProvider, OpenAIProvider } from "@boni/agent";
import { toLocal } from "@boni/calendar";
import { devicesOf, keepsServer, wrappedKeysIn } from "@boni/identity";
import { startCheckpoints, wrappedKeyProvider } from "@boni/store";
import { readAccount } from "./account.ts";
import { AgentHost } from "./agent.ts";
import { listUsers } from "./auth.ts";
import { wireBoni } from "./automations/boni.ts";
import { wireAutomationModels } from "./automations/modelsOf.ts";
import { AutomationScheduler } from "./automations/scheduler.ts";
import { backupsKept, CopiesSeen, startBackups } from "./backups.ts";
import { Banks } from "./banks.ts";
import { ChatGptPlan } from "./chatgpt.ts";
import { CopiesOut } from "./copiesOut.ts";
import { Feeds, makeFetcher } from "./feeds.ts";
import { compactStores, startFileMoves } from "./fileMoves.ts";
import { forgetGone, recheckCalendars } from "./health.ts";
import { makeApp, observationsOf, serve } from "./http.ts";
import { LeftNotices } from "./leftNotice.ts";
import { Mails } from "./mail.ts";
import { ServerMeasures } from "./measuring.ts";
import { memory, memoryLine } from "./memory.ts";
import { AccountModels } from "./models.ts";
import { note, noteBeside, noteDisk, watchSlowness } from "./perf.ts";
import { ReadThreads } from "./readThreads.ts";
import { ownPush, Push, renewCalendars } from "./reminders.ts";
import { loadKey } from "./secret.ts";
import { SlowDays } from "./slowDays.ts";
import { databasePaths, openServerDb } from "./startup.ts";
import { OwnerPlan, planBox } from "./subscription.ts";
import { ServerUpdate } from "./update.ts";

/**
 * Boni Calendar server. Environment:
 *   BONI_DB     the old calendar database: its accounts and sessions move to system.db once   default ./data/boni-calendar.db
 *   BONI_SYSTEM_DB  the single Boni account's system.db (accounts, devices, sessions)   default: next to BONI_DB
 *   BONI_PORT   port to listen on (behind Tailscale serve)    default 8787
 *   BONI_HOST   address to listen on                          default 127.0.0.1
 *   BONI_PUBLIC_PORT  a second entry serving only the public allow-list (routes.ts), for Funnel   optional
 *   BONI_PUBLIC_HOST  address of that entry                    default 0.0.0.0
 *   BONI_WEB    the built web app to serve (apps/calendar-web/dist)     optional
 *   BONI_BONI_WEB  Boni's built web app (apps/boni-web/dist), at /boni/ on the tailnet entry   optional
 *   BONI_WRITE  "1": devices may change the calendar, and captures are written   default read-only
 *   BONI_SECRET_KEY  32 bytes in base64 to encrypt accounts' secrets   default: secret.key next to the DB
 *   BONI_FEEDS_ALLOW_PRIVATE  "1": external calendars may be on private addresses (tests only)
 *   BONI_PUSH_HOSTS  hosts devices may register as UnifiedPush addresses, comma separated (e.g. the ntfy
 *                    server); push is off without it
 *   BONI_PUSH_TOKEN  sent as a bearer token when posting to them (an ntfy account that may write up* topics)
 *   BONI_PUSH_READ_TOKEN  given to Boni's Android app, so that it receives its notices with no other app: an ntfy
 *                    account that only reads up* topics (and those of BONI_PUSH_ALERTS), on the first of the hosts
 *   BONI_PUSH_ALERTS  ntfy topics where the server's machine says that something is down, comma separated: the
 *                    app shows them too, also with this server stopped   optional
 *   BONI_BACKUPS     daily copies to keep in backups/ next to the databases (system.db, and each account's
 *                    store, encrypted with the account's key)   default 14 (0: none)
 *   BONI_TRUSTED_PROXIES  addresses whose X-Forwarded-For is trusted besides loopback, comma separated (the
 *                    sidecar of each node that reaches its entry over an internal network)   optional
 *   BONI_TZ     the time zone of the Boni API v1 and of the agent ("today")   default Europe/Madrid
 *   ANTHROPIC_API_KEY  turns the agent on (tailnet only) with Anthropic's models; off without it
 *   BONI_PLANNER_MODEL / BONI_READER_MODEL   default claude-opus-5-5 / claude-haiku-4-5
 *   OPENROUTER_API_KEY  without ANTHROPIC_API_KEY: the agent with OpenRouter's models (the defaults are then
 *                    anthropic/claude-haiku-5.5 / deepseek/deepseek-v4.1-flash); choosing them in the app
 *                    comes with plan PR 20. With it, also the decider (Jev, through OpenRouter's decisions)
 *   TYPESAFE_API_KEY  the decider (Jev) straight from TypeSafe: the mail's collection and its proposals' fields
 *                    (docs/extensiones.md 9); without either key the reader decides
 *   BONI_DECIDER_MODEL  default jev-1.14.0 (TypeSafe) / typesafe/jev-1.14 (OpenRouter); "off": no decider
 *   BONI_FILES  "db": the accounts' files go back into their stores (docs/datos.md §6.1, the way back of D1)
 *                    default: on disk, users/<id>/files, moved out of the stores while the server runs
 *   BONI_HISTORY  "ops": the history is read as before D2 and its move stands still (docs/datos.md §6.2, the way back)
 *                    default: kept as facts; the old form goes after seven days with both, once everything is checked
 *   BONI_UPDATE  the folder shared with the piece that installs a release from outside (updater/boni-update.py): `in/`
 *                    is written here, `out/` only read   optional: without it the app says this server is updated by hand
 * Memory: no cap is set here; Node's heap and SQLite's cache come from the limit the process sees (memory.ts, DT-07).
 */
const paths = databasePaths();
const dbPath = paths.system;
const { db } = openServerDb(paths);
const key = loadKey(dbPath); // secret.key next to the databases, as before
const mem = memory();
console.log(memoryLine(mem));
const onDisk = dbPath !== ":memory:";
const usersDir = join(dirname(dbPath), "users");
// The last step of each move (§6): a store whose files or old history were emptied is compacted now, before it is opened.
if (onDisk)
  compactStores(
    usersDir,
    listUsers(db).map((u) => u.id),
    (l) => console.log(l),
  );
const feeds = new Feeds(
  makeFetcher({ allowPrivate: process.env.BONI_FEEDS_ALLOW_PRIVATE === "1" }),
  onDisk ? (account) => join(usersDir, String(account), "feeds") : null,
);
const hosts = (process.env.BONI_PUSH_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
const push = hosts.length
  ? new Push(db, {
      hosts,
      ...(process.env.BONI_PUSH_TOKEN ? { token: process.env.BONI_PUSH_TOKEN } : {}),
      own:
        ownPush(hosts, {
          key: process.env.BONI_PUSH_READ_TOKEN,
          alerts: process.env.BONI_PUSH_ALERTS,
          writes: process.env.BONI_PUSH_TOKEN,
        }) ?? undefined,
    })
  : undefined;
const tz = process.env.BONI_TZ ?? "Europe/Madrid";
const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
const routerKey = process.env.OPENROUTER_API_KEY ?? "";
const router = (model: string, o: { reasoning?: "off" } = {}) =>
  new OpenAIProvider({ apiKey: routerKey, model, baseURL: "https://openrouter.ai/api/v1", ...o });
const deciderModel = process.env.BONI_DECIDER_MODEL;
const typesafeKey = process.env.TYPESAFE_API_KEY ?? "";
const decider =
  deciderModel === "off"
    ? undefined
    : typesafeKey
      ? new JevProvider({ apiKey: typesafeKey, via: "typesafe", model: deciderModel })
      : routerKey
        ? new JevProvider({ apiKey: routerKey, via: "openrouter", model: deciderModel })
        : undefined;
// The stores' commits never pay a checkpoint (a second on the NAS's disk): a thread of its own does them (task 43), and
// what was saved is written to the disk every few seconds, apart (task 174); a commit that still takes long is said with the WAL's
// size, so the log can answer.
const agent = new AgentHost({
  dataDir: onDisk ? dirname(dbPath) : null,
  storeOptions: {
    ...(onDisk ? { autoCheckpoint: false } : {}),
    files: process.env.BONI_FILES === "db" ? "db" : "disk",
    history: process.env.BONI_HISTORY === "ops" ? "ops" : "facts",
    cacheBytes: mem.cache,
    onSlowCommit: (ms, walBytes) => {
      note("commit", ms, 250);
      noteDisk(ms);
      console.warn(`slow commit: ${ms} ms, wal ${(walBytes / 1e6).toFixed(1)} MB`);
    },
  },
  providers: apiKey
    ? {
        planner: new AnthropicProvider({
          apiKey,
          model: process.env.BONI_PLANNER_MODEL ?? "claude-opus-5-5",
          ...anthropicOptions(process.env.BONI_PLANNER_MODEL ?? "claude-opus-5-5", "planner"),
        }),
        reader: new AnthropicProvider({
          apiKey,
          model: process.env.BONI_READER_MODEL ?? "claude-haiku-4-5",
          ...anthropicOptions(process.env.BONI_READER_MODEL ?? "claude-haiku-4-5", "reader"),
        }),
        ...(decider ? { decider } : {}),
      }
    : routerKey
      ? {
          planner: router(process.env.BONI_PLANNER_MODEL ?? "anthropic/claude-haiku-5.5"),
          reader: router(process.env.BONI_READER_MODEL ?? "deepseek/deepseek-v4.1-flash", {
            reasoning: "off",
          }),
          ...(decider ? { decider } : {}),
        }
      : null,
  tz,
});
// Before anything calls a model: somebody else's account never does with the server's keys (D-125).
agent.serverKeysFor = (account) => keepsServer(db, account);
const keep = backupsKept(process.env.BONI_BACKUPS, console.warn);
// system.db, and each account's store (encrypted with the account's data key).
const copiesSeen =
  dbPath !== ":memory:" && keep > 0 ? new CopiesSeen(join(dirname(dbPath), "backups")) : null;
const stopBackups = copiesSeen
  ? startBackups(
      db,
      copiesSeen.dir,
      keep,
      {
        usersDir,
        accounts: () => listUsers(db).map((u) => u.id),
        store: (a) => agent.store(a),
        master: key,
      },
      // The first round may end before the phone's notices are wired (makeApp, below): told once everything is.
      (code) =>
        void setImmediate(() => {
          for (const u of listUsers(db))
            agent.health.report(u.id, { key: "copies", kind: "copies" }, code);
        }),
      undefined,
      copiesSeen,
    )
  : () => {};
// The accounts' files out of their stores onto disk and their history to facts, a step at a time while the server
// answers, and the files' sweep.
const keys = wrappedKeyProvider(key, wrappedKeysIn(db));
const stopFileMoves =
  onDisk && agent.hasData
    ? startFileMoves({
        usersDir,
        backupsDir: join(dirname(dbPath), "backups"),
        accounts: () => listUsers(db).map((u) => u.id),
        store: (a) => agent.store(a),
        keyOf: (a) => keys.dataKey(String(a)),
        log: (l) => console.log(l),
        quiet: (t) => {
          const { minute } = toLocal(t, tz);
          return minute >= 2 * 60 && minute < 6 * 60;
        },
      })
    : () => {};
// «Modelos»: each account may choose its own model per role and its own keys; what it chose nothing for runs as
// above (the environment), described here so the page can show it.
const plannerModel = process.env.BONI_PLANNER_MODEL;
const readerModel = process.env.BONI_READER_MODEL;
// The account whose owner signed in to Claude Code in the box beside this server (docs/suscripciones.md, D-126).
const planOwner = process.env.BONI_SUBSCRIPTION;
const models = new AccountModels({
  db,
  key,
  host: agent,
  ...(planOwner
    ? {
        plan: new OwnerPlan({
          owner: () => listUsers(db).find((u) => u.name === planOwner)?.id ?? null,
          keepsServer: (account) => keepsServer(db, account),
          store: (account) => agent.store(account),
          call: planBox(),
        }),
      }
    : {}),
  // His ChatGPT plan: nothing to install, off until he signs in from Ajustes (D-185).
  chatgpt: new ChatGptPlan({
    keepsServer: (account) => keepsServer(db, account),
    store: (account) => agent.store(account),
    dataKey: (account) => wrappedKeyProvider(key, wrappedKeysIn(db)).dataKey(String(account)),
  }),
  zone: tz,
  defaults: apiKey
    ? {
        planner: { connection: "anthropic", model: plannerModel ?? "claude-opus-5-5" },
        reader: { connection: "anthropic", model: readerModel ?? "claude-haiku-4-5" },
        reviewer: { connection: "anthropic", model: readerModel ?? "claude-haiku-4-5" },
        ...(decider
          ? {
              decider: {
                connection: typesafeKey ? ("typesafe" as const) : ("openrouter" as const),
                model: deciderModel ?? (typesafeKey ? "jev-1.14.0" : "typesafe/jev-1.14"),
              },
            }
          : {}),
      }
    : routerKey
      ? {
          planner: {
            connection: "openrouter",
            model: plannerModel ?? "anthropic/claude-haiku-5.5",
          },
          reader: {
            connection: "openrouter",
            model: readerModel ?? "deepseek/deepseek-v4.1-flash",
          },
          reviewer: {
            connection: "openrouter",
            model: readerModel ?? "deepseek/deepseek-v4.1-flash",
          },
          ...(decider
            ? {
                decider: {
                  connection: "openrouter" as const,
                  model: deciderModel ?? "typesafe/jev-1.14",
                },
              }
            : {}),
        }
      : {},
  serverKeys: {
    ...(apiKey ? { anthropic: apiKey } : {}),
    ...(routerKey ? { openrouter: routerKey } : {}),
    ...(typesafeKey ? { typesafe: typesafeKey } : {}),
  },
});
agent.models = models;
agent.providersFor = (account) => models.providers(account);
agent.overBudget = (account, asking) => models.overBudget(account, asking);
agent.plannerChoices = (account, trust) => models.plannerChoices(account, trust);
agent.plannerFor = (account, id, trust) => models.plannerProvider(account, id, trust);
// The AI steps of automations (docs/automatizaciones.md §7, AU-199): the same «Modelos», by the account a store is of.
wireAutomationModels({
  models,
  accountOf: (store) => agent.accountOf(store),
});
// The Boni steps of automations (AU-127, AU-223): today's code through the account's agent.
wireBoni({
  reaches: (store) => agent.accountOf(store) !== null,
  agentOf: (store) => {
    const account = agent.accountOf(store);
    if (account === null) throw new Error("boni: a store of no account");
    return agent.agent(account, true);
  },
  // «Probar» of «Aviso del presupuesto»: the month's spending and the budget, as now, whatever is typed (models.ts).
  triggerRow: (store, automation) => {
    const account = agent.accountOf(store);
    return automation === "budgetNotice" && account !== null ? models.noticeRow(account) : null;
  },
  // «Leer correo»'s pieces and «Probar» of «Llega un correo» (AU-249): the mail's own code (mail.ts).
  mail: (store) => {
    const account = agent.accountOf(store);
    return account === null ? null : mails.hooksFor(account);
  },
  mailRow: (store, id) => {
    const account = agent.accountOf(store);
    return account === null ? null : mails.mailRow(account, id);
  },
});
// The accounts' mailboxes (mail.ts): new mail into each account's "Correos" every few minutes.
const mails = new Mails({ db, key, host: agent, feeds });
agent.mailAccountOf = (account) => mails.settings(account)?.user || null;
agent.devicesOf = (account) => {
  const user = listUsers(db).find((u) => u.id === account);
  const all = user ? devicesOf(db, user.name) : [];
  return new Set(all.filter((d) => d.sessions > 0).map((d) => d.name));
};
agent.mailTypeOf = (account) => mails.state(account).type;
// The owner's reading guide reaches the readers of mail in the conversation too (docs/correo.md §4.1, task 23).
agent.readingGuideOf = (account) => mails.readingGuide(account);
mails.start(() => listUsers(db));
// The banks each account lets Boni read (banks.ts, docs/bancos.md): twice a day, read only.
const banks = new Banks({ db, key, host: agent, tz });
banks.start(() => (agent.hasData ? listUsers(db).map((u) => u.id) : []));
// Each account's «Programada» automations (docs/automatizaciones.md AU-114): no model runs them, so they go on whether
// or not the agent is on; only an account whose store is open has any (automations/scheduler.ts).
const automationScheduler = new AutomationScheduler({
  accounts: () => listUsers(db).map((u) => u.id),
  hasStore: (account) => agent.hasData && agent.hasStore(account),
  store: (account) => agent.store(account),
  zone: () => tz,
  happening: (account, signs, from, to) =>
    agent.happening?.(account, signs, from, to) ?? Promise.resolve(new Map()),
  log: (line) => console.log(line),
  // His personal devices, by name as the operation log keeps them (automations/learning.ts, AU-207).
  personal: (account) => {
    const user = listUsers(db).find((u) => u.id === account);
    return new Set(
      user
        ? devicesOf(db, user.name)
            .filter((d) => d.trust === "personal")
            .map((d) => d.name)
        : [],
    );
  },
});
automationScheduler.start();
// What was left undone, told once a day at his hour to whoever turned it on (leftNotice.ts, task 331).
const leftNotices = new LeftNotices({
  host: agent,
  accounts: () => (agent.hasData ? listUsers(db).map((u) => u.id) : []),
  tz,
  log: (line) => console.log(line),
});
leftNotices.start();
// His phone ringing to ask him something (calls.ts, D-127).
agent.calls?.start(() => (agent.hasData ? listUsers(db).map((u) => u.id) : []));
// What waited for a situation to end, or for his word for now, let go (noticeDoor.ts, D-171).
agent.door.start(() => (agent.hasData ? listUsers(db).map((u) => u.id) : []));
// What stopped working and could not be told yet, and what nothing else would try soon, tried again (health.ts).
agent.health.start(
  () => listUsers(db).map((u) => u.id),
  (account) => {
    const { externals } = readAccount(db, key, account);
    recheckCalendars(agent.health, feeds, account, externals);
    renewCalendars(push, feeds, account, externals);
    forgetGone(agent.health, account, {
      phone: () => push?.reaches(account) ?? false,
      automation: (id) => {
        const a = agent.store(account).journal.automation(id);
        return !!a && !a.deleted && a.enabled && a.published !== null;
      },
    });
    if (agent.health.failing(account).push)
      push?.probe(account).catch((e) => console.warn("push not tried", (e as Error).message));
  },
);
// A run of an automation cut by the last stop is «Interrumpida» (decision 12): opening each account's store marks
// its runs that were queued or running, and none is continued by itself (automations/runs.ts).
if (agent.hasData) for (const u of listUsers(db)) agent.store(u.id);
// What is slow, once a minute in the log (perf.ts; task 35): `boni-status` shows it. And kept some days beside the
// databases, for the app and an assistant (task 247).
const slowDays = new SlowDays(onDisk ? join(dirname(dbPath), "slow-days.json") : null, tz);
const stopSlowness = watchSlowness(console.warn, {
  sample: true,
  keep: (minute) => {
    slowDays.add(minute);
    // Beside what failed around it, to be asked about later (failures.ts, task 355).
    agent.health.past.measured(minute);
  },
});
const measures = agent.hasData ? new ServerMeasures(agent, slowDays, copiesSeen) : null;
// Whole collections are read by a thread of its own (DT-36), started now: until it is ready, the server reads them.
const reads = agent.hasData ? new ReadThreads(agent) : null;
reads?.start();
const checkpoints = onDisk
  ? startCheckpoints({
      paths: () => agent.storePaths(),
      log: console.warn,
      onDone: (ms, what) => {
        noteBeside("wal checkpoint", ms, 250);
        // A checkpoint writes a great deal and takes long on a disk that is well.
        if (what === "sync") noteDisk(ms);
      },
    })
  : null;
// What Boni records by itself (docs/datos.md §6.5): its months closed, and what he deleted gone, once an hour.
const observations = agent.hasData ? observationsOf(agent) : null;
observations?.keeper.start(() => listUsers(db).map((u) => u.id));
const app = makeApp({
  db,
  write: process.env.BONI_WRITE === "1",
  key,
  feeds,
  ...(push ? { push } : {}),
  webDir: process.env.BONI_WEB ?? null,
  boniWebDir: process.env.BONI_BONI_WEB ?? null,
  tz,
  agent,
  mails,
  banks,
  update: new ServerUpdate(process.env.BONI_UPDATE || null),
  ...(measures ? { measures } : {}),
  ...(copiesSeen
    ? {
        copies: new CopiesOut(
          copiesSeen,
          (a) => keys.dataKey(String(a)),
          (a) => keepsServer(db, a),
        ),
      }
    : {}),
  ...(reads ? { reads } : {}),
  ...(observations ? { observations } : {}),
  trustedProxies: new Set(
    (process.env.BONI_TRUSTED_PROXIES ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  ),
});
const port = Number(process.env.BONI_PORT ?? 8787);
const host = process.env.BONI_HOST ?? "127.0.0.1";
// The whole API (the tailnet's entry). The log line is what the NAS notes check for.
const server = serve(app, "tailnet");
server.listen(port, host, () => console.log(`boni-calendar-server on http://${host}:${port}`));
console.log(agent.on ? "agent on (tailnet only)" : "agent off (no ANTHROPIC_API_KEY)");
// Which decider (Jev) is on, never its key: so a deploy can tell whether OPENROUTER_API_KEY reached it.
console.log(
  agent.on && decider
    ? `decider on (Jev via ${typesafeKey ? "typesafe" : "openrouter"})`
    : "decider off (no TYPESAFE_API_KEY or OPENROUTER_API_KEY)",
);
// The public entry (behind Funnel): the same app, only the allow-list.
const publicPort = process.env.BONI_PUBLIC_PORT ? Number(process.env.BONI_PUBLIC_PORT) : null;
const publicServer = publicPort === null ? null : serve(app, "public");
if (publicServer && publicPort !== null) {
  const publicHost = process.env.BONI_PUBLIC_HOST ?? "0.0.0.0";
  publicServer.listen(publicPort, publicHost, () =>
    console.log(
      `boni-calendar-server public entry (allow-list) on http://${publicHost}:${publicPort}`,
    ),
  );
}

const stop = () => {
  stopBackups();
  stopFileMoves();
  void checkpoints?.stop();
  app.close();
  void mails.close();
  void banks.close();
  void automationScheduler.close();
  void leftNotices.close();
  void agent.calls?.close();
  agent.door.close();
  agent.close();
  server.close();
  publicServer?.close();
  db.close();
  // The watchdog's thread first (perf.ts), at most half a second: the exit then waits for no debugger.
  void Promise.race([stopSlowness(), new Promise((r) => setTimeout(r, 500))]).finally(() =>
    process.exit(0),
  );
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
