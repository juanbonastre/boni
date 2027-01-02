import { expect, type Page, test } from "@playwright/test";
import { answered, CARD_DETAILED, FILE_ASK } from "./agent-scenarios.ts";
import { audit } from "./audit.ts";
import { EXAMPLES, inventedEars } from "./fixtures.ts";

/**
 * The page inside the Android app: everything goes through a stand-in for `window.boniAndroid` (AndroidBridge.kt)
 * with its asynchronous call / __boniReply / take protocol. The app owns the login, the requests, the files and
 * the live connection; the page never sees the token.
 */
test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

async function openAndroid(
  page: Page,
  opts: {
    configured?: boolean;
    launch?: string;
    url?: string;
    examples?: Record<string, string>;
    /** Routes this server does not have yet (an older version): FastAPI's own 404. */
    missing?: string[];
    /** What the device kept unsent at the start (`unsent.json`). */
    unsent?: unknown[];
    /** No connection at the start. */
    offline?: boolean;
    /** The account has a collection of files, «Archivos» (task 213). */
    archive?: boolean;
    /** What else the app keeps, by its file's name. */
    files?: Record<string, string>;
  } = {},
) {
  await page.addInitScript(
    ({ examples, configured, launch, missing, unsent, offline, archive, kept }) => {
      const w = window as unknown as Record<string, unknown>;
      const calls: string[] = [];
      const files = new Map<string, string>(Object.entries(kept));
      if (unsent) files.set("unsent.json", JSON.stringify(unsent));
      // No connection while it is true (`__offline`).
      w.__offline = offline;
      const answers = new Map<string, string>();
      const turns: unknown[] = [];
      const answered: unknown[] = [];
      let settings = {
        serverUrl: configured ? "https://boni.example.ts.net" : "",
        hasToken: configured,
        user: configured ? "ejemplo" : "",
        device: configured ? "pixel" : "",
        legacyToken: false,
        sessionEnded: false,
        live: false,
        theme: "dark",
        language: "es",
        showWidgets: false,
        hiddenWidgets: [],
        autostart: false,
        layerAvailable: false,
      };
      const answer = (method: string, path: string, body?: string | null): [number, string] => {
        const p = path.split("?")[0]!;
        if (missing.some((m) => p.endsWith(m))) return [404, '{"detail":"Not Found"}'];
        const ok = (n: string): [number, string] => [200, examples[n]!];
        if (p.endsWith("/home")) return ok("home.json");
        if (p.endsWith("/screens/capture-expense")) return ok("screen-capture-expense.json");
        if (p.includes("/options/")) return ok("options-people.json");
        if (p.endsWith("/charts/catalog")) return ok("chart-catalog.json");
        if (p.endsWith("/charts") && method === "GET") return ok("charts.json");
        if (p.endsWith("/shortcuts") && method === "GET") return ok("shortcuts.json");
        if (p.endsWith("/widgets")) return ok("widgets.json");
        if (p.endsWith("/actions")) return ok("action-result-ok.json");
        if (p.includes("spending-by-category") && p.includes("/data"))
          return ok(
            path.includes("drill=")
              ? "chart-spending-by-category-drill.json"
              : "chart-spending-by-category.json",
          );
        if (p === "api/agent/proposals" && examples["proposals.json"]) return ok("proposals.json");
        // A view of his own on a widget: its images, and its calculations.
        if (p.endsWith("/inline") && examples["inline.json"]) return ok("inline.json");
        if (p === "api/views/calc" && examples["calc.json"]) return ok("calc.json");
        // A record Boni Calendar opens in Boni («Abrir en Boni»), invented.
        if (p === "api/data/types")
          return [
            200,
            JSON.stringify({
              types: [
                {
                  id: "t_tarea",
                  name: "Tarea",
                  icon: "",
                  titleField: "f_titulo",
                  count: 1,
                  level: "visible",
                  fields: [
                    { id: "f_titulo", name: "Título", type: "text" },
                    { id: "f_hecha", name: "Hecha", type: "checkbox" },
                  ],
                  rowUi: { open: false, hidden: [] },
                },
                ...(archive
                  ? [
                      {
                        id: "t_archivo",
                        name: "Archivos",
                        icon: "",
                        titleField: "f_title",
                        count: 0,
                        level: "visible",
                        fields: [
                          { id: "f_title", name: "Título", type: "text" },
                          { id: "f_boni_file", name: "Archivo", type: "file" },
                        ],
                        rowUi: { open: true, hidden: [] },
                      },
                    ]
                  : []),
              ],
            }),
          ];
        // Boni's calls (D-127): this phone is the one that rings once it is turned on.
        if (p === "api/data/calls") {
          const now = (w.__calls ?? {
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
          }) as Record<string, unknown>;
          const mine = { device: "pixel", here: true, reached: true };
          const b = JSON.parse(body ?? "{}") as { on?: boolean };
          if (b.on && w.__callsNoPhone) return [409, '{"error":"no-phone"}'];
          w.__calls = { ...now, ...b, ...(b.on ? mine : {}) };
          return [200, JSON.stringify(w.__calls)];
        }
        // What this server has: his situations only where they are turned on (D-127).
        if (p === "api/agent/automations/pages" && w.__hasSituations)
          return [200, '{"knows":["rows","situations"],"situations":[]}'];
        // His situations, each told of by this phone.
        const situation = /^api\/data\/situations(?:\/([^/]+))?$/.exec(p);
        if (situation) {
          const all = (w.__situations ?? []) as { id: string }[];
          const id = situation[1];
          type Sent = { id?: string; kind?: string; place?: string };
          const b = JSON.parse(body ?? "{}") as { name?: string; signs?: Sent[]; every?: boolean };
          const named = (w.__named ?? []) as { id: string }[];
          const signs = b.signs?.map((x, i) => ({
            on: null,
            device: "pixel",
            here: true,
            reached: true,
            ...x,
            id: x.id ?? `g_${i + 1}`,
            ...(x.kind === "place" ? { place: named.find((p) => p.id === x.place) } : {}),
          }));
          // One that is sent by its id alone is as it was.
          const sign = (of: object, id?: string) =>
            (of as { signs: { id: string }[] }).signs.find((x) => x.id === id);
          if (method === "POST" && w.__situationsFull) return [409, '{"error":"full"}'];
          w.__situations =
            method === "POST"
              ? [...all, { id: "s_1", ...b, on: null, since: null, signs: signs ?? [] }]
              : method === "DELETE"
                ? all.filter((s) => s.id !== id)
                : all.map((s) =>
                    s.id === id && b.name
                      ? {
                          ...s,
                          ...b,
                          signs: signs?.map((x) => ({ ...sign(s, x.id), ...x })) ?? s.signs,
                          ...(signs?.length === 0 ? { on: false } : {}),
                        }
                      : s,
                  );
          const made = method === "POST" ? { made: "s_1" } : {};
          return [200, JSON.stringify({ ...made, situations: w.__situations })];
        }
        // The places he gave a name to (D-179).
        if (p === "api/data/places" && w.__hasSituations) {
          w.__named ??= [];
          const named = w.__named as object[];
          if (method === "POST" && w.__placeRefused)
            return [409, JSON.stringify({ error: w.__placeRefused })];
          if (method === "POST")
            named.push({ id: "p_1", used: false, ...JSON.parse(body ?? "{}") });
          const made = method === "POST" ? { made: "p_1" } : {};
          return [200, JSON.stringify({ ...made, places: named })];
        }
        if (p === "api/agent/visibility") return [200, '{"types":[]}'];
        if (p === "api/agent/access") return [200, '{"types":[]}'];
        if (p === "api/observations" || p === "api/observations/location") {
          const s = w.__series as Record<string, unknown> | undefined;
          if (method === "GET")
            return [200, JSON.stringify({ series: s ? [s] : [], known: ["location"] })];
          w.__series = {
            ...(s ?? {
              id: "location",
              name: "Dónde has estado",
              device: "pixel",
              ai: "restricted",
            }),
            ...(method === "POST" ? { device: "pixel" } : {}),
            on: method === "POST",
          };
          return [200, JSON.stringify(w.__series)];
        }
        if (p === "api/data/types/t_archivo/rows")
          return [200, JSON.stringify({ rows: [], titles: {}, truncated: false })];
        if (p === "api/data/rows/e_ejemplo1")
          return [
            200,
            JSON.stringify({
              row: {
                id: "e_ejemplo1",
                type: "t_tarea",
                values: { f_titulo: "Recoger exámenes inventados", f_hecha: false },
                updated: 1,
                body: "Llevar la lista.",
              },
            }),
          ];
        if (p.includes("/data")) return ok("chart-eating-out.json");
        return [404, examples["error.json"]!];
      };
      const run = (method: string, a: unknown[]): unknown => {
        switch (method) {
          case "request":
            if (!settings.hasToken) return { ok: false, offline: false, notConfigured: true };
            if (w.__offline) return { ok: false, offline: true, message: "offline" };
            // A turn of the conversation: kept to be looked at, answered with what a test set (`__nextTurns`, in
            // order) or one line of the model's.
            if (a[0] === "POST" && a[1] === "api/agent/turn") {
              turns.push(JSON.parse(a[2] as string));
              const next = (w.__nextTurns as unknown[] | undefined)?.shift();
              if (next) return { ok: true, status: 200, body: JSON.stringify(next) };
              return {
                ok: true,
                status: 200,
                body: JSON.stringify({
                  run: `r${turns.length}`,
                  status: "done",
                  replies: [
                    {
                      component: "text",
                      data: {
                        template: {
                          t: "v",
                          value: "{a}",
                          integrity: "model",
                          sensitivity: "public",
                        },
                        a: {
                          t: "v",
                          value: "El total es 1.234,56 €.",
                          integrity: "model",
                          sensitivity: "personal",
                        },
                      },
                    },
                  ],
                }),
              };
            }
            // An answer to a card's question (task 27): kept, answered with what a test set (`__nextAnswers`).
            if (a[0] === "POST" && a[1] === "api/agent/answer") {
              answered.push(JSON.parse(a[2] as string));
              const next = (w.__nextAnswers as unknown[] | undefined)?.shift() ?? {};
              return { ok: true, status: 200, body: JSON.stringify(next) };
            }
            {
              const [status, body] = answer(a[0] as string, a[1] as string, a[2] as string | null);
              return { ok: true, status, body };
            }
          case "storeRead":
            return files.get(a[0] as string) ?? null;
          case "storeWrite":
            files.set(a[0] as string, a[1] as string);
            return null;
          case "storeRemove":
            files.delete(a[0] as string);
            return null;
          case "storeNames":
            return [...files.keys()];
          case "getSettings":
            return settings;
          case "setSettings":
            settings = { ...settings, ...JSON.parse(a[0] as string) };
            return settings;
          case "login": {
            const form = JSON.parse(a[0] as string);
            if (form.password !== "una-contrasena-larga") return { ok: false, code: "bad-login" };
            settings = {
              ...settings,
              serverUrl: form.serverUrl,
              hasToken: true,
              user: form.user,
              device: form.device,
            };
            return { ok: true, settings };
          }
          case "logout":
            settings = { ...settings, hasToken: false, user: "" };
            return settings;
          case "suggestedDevice":
            return "pixel 8";
          case "pin":
            return true;
          case "setTargets":
            w.__targets = { entries: JSON.parse(a[0] as string), menu: a[1] };
            return null;
          // Where the phone is (docs/datos.md §6.5): what the test says the phone allows.
          case "recorder":
          case "setRecorder": {
            const now = (w.__recorder ?? { on: false, allowed: "always", waiting: 0 }) as object;
            w.__recorder =
              method === "recorder"
                ? now
                : { ...now, on: a[0] && (now as { allowed: string }).allowed !== "no" };
            return w.__recorder;
          }
          case "openPermissions":
          case "openBattery":
          case "openNotices":
            return null;
          case "askNotices":
            // The server is asked: from here on the phone has what it gives.
            if (w.__notices && w.__given)
              w.__notices = { ...(w.__notices as object), offered: true };
            return w.__notices ?? null;
          case "notices":
          case "setNotices": {
            const now = (w.__notices ?? null) as object | null;
            if (w.__noticesFail && method === "setNotices") throw new Error("not changed");
            if (now && method === "setNotices")
              w.__notices = { ...now, own: a[0], state: "down", since: 0 };
            return w.__notices ?? null;
          }
          // «Oye Boni» (D-124): what the phone has of it, and what was said after it, which is given once.
          case "wake":
          case "setWake":
            w.__wake = {
              ...((w.__wake ?? {
                on: false,
                assistant: false,
                allowed: true,
                seen: true,
                hears: false,
                times: [],
              }) as object),
              ...(method === "setWake" ? { on: a[0] } : {}),
            };
            return w.__wake;
          // Boni's calls (D-127): what the phone lets it do, and one to try.
          case "calls":
          case "readyCalls":
            if (w.__callsLost) throw new Error("lost");
            w.__phoneCalls ??= { allowed: true, seen: true, screen: true, voices: true };
            return w.__phoneCalls;
          // The places that begin his situations (D-179): where the phone is, and which signs it looks at.
          case "places":
          case "readyPlaces":
          case "setPlace": {
            w.__places ??= { allowed: "always", signs: [] };
            const at = w.__places as { allowed: string; signs: string[] };
            const [sign, lat] = a as [string, number | null];
            if (method === "setPlace")
              at.signs = [...at.signs.filter((x) => x !== sign), ...(lat === null ? [] : [sign])];
            return at;
          }
          case "placeHere":
            return w.__here ?? null;
          // What begins his situations on this phone (D-127): its paired devices, by their names alone.
          case "signs":
          case "pairedDevices":
          case "setSign": {
            w.__bluetooth ??= { allowed: true, on: true, names: {} };
            const bt = w.__bluetooth as {
              allowed: boolean;
              on: boolean;
              names: Record<string, string[]>;
            };
            const paired = w.__unpaired ? [] : ["Coche de ejemplo", "Reloj de ejemplo"];
            const [sign, ids] = a as [string, string];
            if (method === "setSign")
              bt.names[sign] = (JSON.parse(ids) as string[]).map((i) => paired[Number(i)] ?? "");
            if (method !== "pairedDevices") return bt;
            const mine = bt.names[sign] ?? [];
            const list = paired.map((name, i) => ({ id: `${i}`, name, mine: mine.includes(name) }));
            return { ...bt, paired: bt.allowed && bt.on ? list : [] };
          }
          case "tryCall":
            return w.__noCall ?? "";
          // The calls he tried, which the phone keeps for a week (D-186). `__trialsFail`: what it cannot do.
          case "callTrials":
          case "markCallTrial":
          case "removeCallTrial":
          case "callTrialSound":
          case "sendCallTrial": {
            if (w.__trialsFail === method) throw new Error("lost");
            const kept = (w.__trials ?? []) as Record<string, unknown>[];
            const one = kept.find((x) => x.id === a[0]);
            if (method === "callTrials") return { trials: kept };
            if (method === "markCallTrial")
              return !w.__trialsFull && !!one && !!Object.assign(one, { mark: a[1] });
            if (method === "sendCallTrial") {
              const why = (w.__trialNotSent as string) ?? (one ? "" : "gone");
              if (one && !why) one.sent = true;
              return why;
            }
            // Half a second of a silence: a WAV's 44 bytes, and its samples.
            if (method === "callTrialSound") return one ? btoa("\0".repeat(44 + 16_000)) : null;
            w.__trials = a[0] === null ? [] : kept.filter((x) => x !== one);
            return null;
          }
          case "callsScreen":
          case "wakeChoose":
          case "voiceMicrophone":
          case "voiceWarm":
          case "speechWarm":
            return null;
          case "wakeWaits":
            return !!w.__wakeSaid;
          case "wakeTake": {
            const said = w.__wakeSaid ?? null;
            w.__wakeSaid = null;
            return said;
          }
          case "voiceState":
          case "speechState":
            return { ready: true, bytes: 1, have: 1 };
          case "voiceModels":
            return w.__ears ?? [];
          case "useVoice":
            w.__ears = (w.__ears as { id: string }[]).map((m) => ({ ...m, used: m.id === a[0] }));
            return true;
          case "speaker":
            return { used: w.__speaker ?? 0, of: 10 };
          case "useSpeaker":
            w.__speaker = a[0];
            return null;
          // Half a second of a silence.
          case "speechSpeak":
            return { pcm: btoa("\0".repeat(16_000)), rate: 16_000 };
          case "voiceGet":
          case "speechGet":
            return "ready";
          case "voiceRecognise":
            return "Compra pilas.";
          case "pictureReady":
            w.__pictureReady = [...((w.__pictureReady as unknown[] | undefined) ?? []), a[0]];
            w.__drawn = JSON.parse((a[1] as string | null) ?? "null");
            return null;
          case "takeLaunch": {
            const l = launch;
            launch = null;
            return l;
          }
          default:
            throw new Error(`Unknown call: ${method}`);
        }
      };
      w.boniAndroid = {
        hasVoice: () => true,
        hasSpeech: () => true,
        hasWake: () => true,
        hasCalls: () => true,
        hasCallTrials: () => true,
        hasVoiceModels: () => true,
        hasSigns: () => true,
        hasPlaces: () => true,
        call(id: string, method: string, args: string) {
          const a = JSON.parse(args) as unknown[];
          // A file's id, another each time, apart from what is recorded of it (task 315).
          const said = JSON.stringify(a)
            .replace(/&id=e_[0-9a-z]{26}/, "")
            .replace(/,""\]$/, "]");
          calls.push(`${method} ${method === "login" ? "(form)" : said.slice(0, 120)}`);
          // «Adjuntar» (task 114): what the phone's picker gave, as the app tells the page (a key, a name, a
          // size). It is fixed when asked, as the phone's is once chosen: a test that sets `__chosen` right
          // after a cancelled pick must not have that pick answer with its files.
          if (method === "chooseFiles") {
            const chosen = JSON.stringify({ ok: true, value: w.__chosen ?? [] });
            setTimeout(() => {
              answers.set(id, chosen);
              (w.__boniReply as (id: string) => void)(id);
            }, 15);
            return;
          }
          // A chosen file goes from the phone in steps, saying how much has gone, and the server keeps it as a row
          // of his files (apps/server/src/drops.ts answers so).
          if (method === "uploadFile") {
            const file = ((w.__chosen ?? []) as { key: string; name: string; size: number }[]).find(
              (f) => f.key === a[0],
            );
            const answer = () => {
              const value = file
                ? {
                    status: 200,
                    body: JSON.stringify({
                      id: `e_01drop${file.key}`,
                      name: file.name,
                      type: "t_01archivos",
                      size: file.size,
                      folder: "conversación/2026-11",
                      state: file.name.endsWith(".pdf") ? "text" : "image",
                      values: { f_title: file.name, f_boni_file: `sha-${file.key}` },
                      updated: 1,
                    }),
                  }
                : { error: "unreadable" };
              answers.set(id, JSON.stringify({ ok: true, value }));
              (w.__boniReply as (id: string) => void)(id);
            };
            // Half of it has gone; the rest when the test lets it (`__held`), never on a timer it could miss.
            setTimeout(() => {
              if (file)
                (w.__boniEvent as (j: string) => void)(
                  JSON.stringify({
                    type: "upload",
                    key: file.key,
                    sent: Math.floor(file.size / 2),
                  }),
                );
              if (!w.__holdUploads) return void setTimeout(answer, 100);
              const held = (w.__held ?? []) as (() => void)[];
              held.push(answer);
              w.__held = held;
            }, 20);
            return;
          }
          setTimeout(() => {
            try {
              answers.set(id, JSON.stringify({ ok: true, value: run(method, a) }));
            } catch (e) {
              answers.set(id, JSON.stringify({ ok: false, code: "failed", message: String(e) }));
            }
            (w.__boniReply as (id: string) => void)(id);
          }, 15);
        },
        take(id: string) {
          const v = answers.get(id) ?? "";
          answers.delete(id);
          return v;
        },
        // Written before it returns, as the app does (task 106).
        keepUnsent(text: string) {
          calls.push(`keepUnsent ${text.slice(0, 120)}`);
          if (text === "[]") files.delete("unsent.json");
          else files.set("unsent.json", text);
        },
      };
      w.__androidCalls = calls;
      w.__turns = turns;
      w.__answered = answered;
      w.__androidFiles = files;
      w.__setLive = (live: boolean) => {
        settings = { ...settings, live };
        (w.__boniEvent as (j: string) => void)(JSON.stringify({ type: "settings", settings }));
      };
    },
    {
      examples: { ...EXAMPLES, ...opts.examples },
      configured: opts.configured ?? true,
      launch: opts.launch ?? null,
      missing: opts.missing ?? [],
      unsent: opts.unsent ?? null,
      offline: opts.offline ?? false,
      archive: opts.archive ?? false,
      kept: opts.files ?? {},
    },
  );
  await page.goto(opts.url ?? "/?still");
}

const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __androidCalls: string[] }).__androidCalls);

/** What the app was told each time a picture was drawn: when its numbers are from, or null. */
const pictures = (page: Page) =>
  page.evaluate(() => (window as unknown as { __pictureReady?: unknown[] }).__pictureReady);

test("in the Android app the page talks only to the app: requests, files, settings", async ({
  page,
}) => {
  await openAndroid(page);
  await page.locator(".m-fab").tap();
  await expect(page.locator(".m-shortcut")).toHaveCount(2);
  await page.keyboard.press("Escape");
  const list = await calls(page);
  expect(list.some((c) => c.startsWith('request ["GET","api/v1/home"'))).toBe(true);
  expect(list.some((c) => c.startsWith('storeWrite ["shortcuts.json"'))).toBe(true);
  // the live connection is the app's: "Offline" until it says it is up
  await expect(page.locator(".m-status")).toHaveText("Sin conexión");
  await page.evaluate(() =>
    (window as unknown as { __setLive: (v: boolean) => void }).__setLive(true),
  );
  await expect(page.locator(".m-status")).toHaveCount(0);
  // live changes and ticks come as events
  await page.evaluate(() =>
    (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
      JSON.stringify({ type: "changed", what: "shortcuts" }),
    ),
  );
  await expect
    .poll(
      async () =>
        (await calls(page)).filter((c) => c.startsWith('request ["GET","api/v1/shortcuts"')).length,
    )
    .toBe(2);
});

test("Back asks the page: it closes one thing at a time, then lets the app go to the background", async ({
  page,
}) => {
  await openAndroid(page);
  const back = () =>
    page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());
  // «Crear» from the + button: Back closes it.
  await page.locator(".m-fab").tap();
  await expect(page.locator(".m-bottom-sheet")).toBeVisible();
  expect(await back()).toBe(true);
  await expect(page.locator(".m-bottom-sheet")).toHaveCount(0);
  await page.locator(".m-fab").tap();
  await page.locator(".m-capture").tap();
  await expect(page.locator(".m-sheet")).toBeVisible();
  expect(await back()).toBe(true);
  await expect(page.locator(".m-sheet")).toHaveCount(0);

  // Something typed: Back asks first; Back again keeps editing; the close button asks too; "Descartar" closes
  await page.locator(".m-fab").tap();
  await page.locator(".m-capture").tap();
  const amount = page.locator(".m-sheet .form input").first();
  await amount.pressSequentially("12", { delay: 80 });
  expect(await back()).toBe(true);
  const question = page.getByRole("menu", { name: "¿Descartar lo que has escrito?" });
  await expect(question).toBeVisible();
  expect(await back()).toBe(true);
  await expect(question).toHaveCount(0);
  await expect(amount).toHaveValue("12");
  await page.locator(".m-sheet .m-top .m-icon").tap();
  await question.getByRole("button", { name: "Seguir editando" }).tap();
  await expect(amount).toHaveValue("12");
  await page.locator(".m-sheet .m-top .m-icon").tap();
  await question.getByRole("menuitem", { name: "Descartar" }).tap();
  await expect(page.locator(".m-sheet")).toHaveCount(0);

  // A chart's detail with its menu open: the menu, the detail, the chart, then Inicio
  await page.locator(".m-chart-row", { hasText: "Gasto del mes" }).tap();
  await page.locator(".m-chart-body .chart svg").waitFor();
  await page.waitForTimeout(300);
  const ranking = (await page.locator(".m-chart-body .chart").boundingBox())!;
  await page.touchscreen.tap(ranking.x + ranking.width / 2, ranking.y + 20);
  const detail = page.locator(".m-chart-body .card-sub", { hasText: "Comida" });
  await expect(detail).toBeVisible();
  await page.getByRole("button", { name: "Opciones de la gráfica" }).tap();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await back()).toBe(true);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(detail).toBeVisible();
  expect(await back()).toBe(true);
  await expect(detail).toHaveCount(0);
  await expect(page.locator(".m-title")).toHaveText("Gasto del mes");
  expect(await back()).toBe(true);
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");

  // Another place: what it opened first (the conversations' drawer), then Inicio; there the app goes to the background.
  await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
  await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).tap();
  await expect(page.locator(".chat-drawer")).toBeVisible();
  expect(await back()).toBe(true);
  await expect(page.locator(".chat-drawer")).toHaveCount(0);
  expect(await back()).toBe(true);
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  expect(await back()).toBe(false);
});

test("«Adjuntar» in the conversation (task 114, A-24, I-36): the phone's own picker, each file sent by the app with its percent where its chip will be, then a chip of his files that goes with the message by reference; the page never has the file", async ({
  page,
}) => {
  await openAndroid(page);
  await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeVisible();
  const attach = page.getByRole("button", { name: "Adjuntar" });
  // A cancelled picker leaves the bar as it was.
  await attach.tap();
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("chooseFiles")))
    .toHaveLength(1);
  await expect(page.locator(".chat-composer .chat-chip")).toHaveCount(0);
  // A PDF and a photo of the phone, as the picker gives them.
  await page.evaluate(() => {
    const w = window as unknown as { __chosen: unknown; __holdUploads: boolean };
    w.__chosen = [
      { key: "f1", name: "Factura FAC-2026-0142.pdf", size: 182_000 },
      { key: "f2", name: "IMG_0042.jpg", size: 3_400_000 },
    ];
    w.__holdUploads = true;
  });
  await attach.tap();
  const bar = page.locator(".chat-composer .chat-pointed");
  const going = bar.locator(".chat-chip.upload.uploading");
  await expect(going).toHaveCount(2);
  await expect(going.first().locator(".chat-chip-text")).toHaveText("Factura FAC-2026-0142.pdf");
  // How much has gone, from the app's `upload` events, by each file's key.
  await expect(going.locator(".chat-chip-word")).toHaveText(["50 %", "50 %"]);
  await expect(going.first().getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(going.first().getByRole("progressbar")).toBeVisible();
  await box.fill("¿cuánto es el total?");
  await expect(page.getByRole("button", { name: "Subiendo" })).toBeDisabled();
  await page.screenshot({ path: "e2e-boni/screenshots/android-attach-uploading.png" });
  await page.evaluate(() => {
    for (const done of (window as unknown as { __held: (() => void)[] }).__held) done();
  });
  // Up: chips of his files, read for the message, and the page only ever named their keys.
  const chips = bar.locator('.chat-chip:has([data-boni-action="files.read"])');
  await expect(chips).toHaveText(["Factura FAC-2026-0142.pdf", "IMG_0042.jpg"]);
  await expect(going).toHaveCount(0);
  const sent = (await calls(page)).filter((c) => c.startsWith("uploadFile"));
  expect(sent).toEqual(['uploadFile ["f1"]', 'uploadFile ["f2"]']);
  await page.screenshot({ path: "e2e-boni/screenshots/android-attach-chips.png" });
  await page.getByRole("button", { name: "Enviar" }).tap();
  await expect(page.locator(".turn-answer").last()).toContainText("El total es 1.234,56 €.");
  const turns = await page.evaluate(
    () => (window as unknown as { __turns: { screen: { pointed: unknown[] } }[] }).__turns,
  );
  expect(turns.at(-1)?.screen.pointed).toEqual([
    { kind: "row", id: "e_01dropf1" },
    { kind: "row", id: "e_01dropf2" },
  ]);
  await expect(bar.locator(".chat-chip")).toHaveCount(0);
  expect(await audit(page, "android attach")).toEqual([]);
});

test("«+» in a collection of files (task 213): the phone's own picker, a cancelled one makes nothing, and each file chosen goes to that collection with its line while it goes, one that is too big says so, and the other is its row", async ({
  page,
}) => {
  await openAndroid(page, { archive: true });
  // From «Crear», «En una colección…»: the picker opens over the collection; cancelled, nothing is there.
  await page.locator(".m-fab").tap();
  await page.getByRole("button", { name: "En una colección…" }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Archivos" }).tap();
  const chosen = async () => (await calls(page)).filter((c) => c.startsWith("chooseFiles"));
  await expect.poll(chosen).toHaveLength(1);
  const rows = page.locator(".m-screen .m-group .m-item-title");
  await expect(page.locator(".m-large h1")).toHaveText("Archivos");
  await expect(rows).toHaveCount(0);
  await page.evaluate(() => {
    const w = window as unknown as { __chosen: unknown; __holdUploads: boolean };
    w.__chosen = [
      { key: "f1", name: "vídeo de las vacaciones.mp4", size: 1_200_000_000 },
      {
        key: "f2",
        name: "IMG_0042 de la excursión con todos los de la clase.jpg",
        size: 9_400_000,
      },
    ];
    w.__holdUploads = true;
  });
  // In the collection, the + button itself.
  await page.locator(".m-fab").tap();
  await expect.poll(chosen).toHaveLength(2);
  const lines = page.locator(".db-upload");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Pasa de 1 GB");
  await expect(lines.nth(1).locator(".db-upload-word")).toHaveText("50 %");
  await page.screenshot({ path: "e2e-boni/screenshots/android-files-adding.png" });
  expect(await audit(page, "android files")).toEqual([]);
  await page.evaluate(() => {
    for (const done of (window as unknown as { __held: (() => void)[] }).__held) done();
  });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("IMG_0042");
  // Only the one that fits was sent, to that collection; no empty row was asked for.
  const list = await calls(page);
  expect(list.filter((c) => c.startsWith("uploadFile"))).toEqual([
    'uploadFile ["f2","&into=t_archivo"]',
  ]);
  expect(list.filter((c) => c.startsWith('request ["POST"'))).toEqual([]);
  await page.getByRole("button", { name: "Quitar: vídeo de las vacaciones.mp4" }).tap();
  await expect(lines).toHaveCount(0);
});

test("a file as a card's answer on the phone (task 27, §3.4): the phone's own picker, the file goes up as an attached one does, and its row of his files is the answer", async ({
  page,
}) => {
  await openAndroid(page);
  const done = answered(
    "r-arch",
    "¿Qué factura es?",
    { t: "v", value: "Factura FAC-2026-0142.pdf", integrity: "user", sensitivity: "personal" },
    "file",
  );
  await page.evaluate(
    ([ask, answer]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__nextTurns = [ask];
      w.__nextAnswers = [answer];
    },
    [FILE_ASK, done],
  );
  await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("guarda la factura del taller");
  await box.press("Enter");
  const card = page.locator(".ask");
  const upload = card.getByRole("button", { name: "Subir un archivo…" });
  await expect(upload).toBeVisible();
  // Nothing to drop on, on a phone; and no word that it cannot.
  await expect(card).not.toContainText("o arrástralo aquí");
  await expect(card).not.toContainText("aún no se puede subir");
  // A cancelled picker answers nothing.
  await upload.tap();
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("chooseFiles")))
    .toHaveLength(1);
  await expect(upload).toBeEnabled();
  await page.evaluate(() => {
    (window as unknown as { __chosen: unknown }).__chosen = [
      { key: "f1", name: "Factura FAC-2026-0142.pdf", size: 182_000 },
    ];
  });
  await upload.tap();
  await expect(page.locator(".reply-asked").last()).toContainText("Factura FAC-2026-0142.pdf");
  // Sent by the app from where it is on the phone; the page named only its key. Its row is the answer, and no chip
  // was left on the bar.
  expect((await calls(page)).filter((c) => c.startsWith("uploadFile"))).toEqual([
    'uploadFile ["f1"]',
  ]);
  const sent = await page.evaluate(
    () => (window as unknown as { __answered: unknown[] }).__answered,
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ run: "r-arch", ask: "a-arch", file: "e_01dropf1" });
  await expect(page.locator(".chat-composer .chat-chip")).toHaveCount(0);
  expect(await audit(page, "android file answer")).toEqual([]);
});

test("the first start logs in through the app (the password never stays in the page)", async ({
  page,
}) => {
  await openAndroid(page, { configured: false });
  await page.getByRole("button", { name: "Configurar servidor" }).tap();
  const form = page.locator(".modal .server-form");
  await expect(form.locator("input").nth(3)).toHaveValue("pixel 8");
  await form.locator("input").nth(0).fill("https://boni.example.ts.net");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator("input").nth(2).fill("una-contrasena-larga");
  await form.locator("button[type=submit]").tap();
  // In, the window goes and the app is there (task 384).
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator(".m-tabs")).toBeVisible();
  expect((await calls(page)).filter((c) => c.startsWith("login"))).toEqual(["login (form)"]);
});

test("home-screen shortcuts: pinned from a shortcut's or a chart's menu; the launcher's list follows them", async ({
  page,
}) => {
  await openAndroid(page);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __targets?: { menu: number; entries: { target: string }[] } })
            .__targets,
      ),
    )
    .toMatchObject({
      menu: 2,
      entries: expect.arrayContaining([
        expect.objectContaining({ target: "shortcut:cafe", label: "Café", color: "#fb923c" }),
        expect.objectContaining({ target: "chart:eating-out" }),
      ]),
    });
  await page.locator(".m-fab").tap();
  await expect(page.locator(".m-shortcut")).toHaveCount(2);
  await page.getByRole("button", { name: "Opciones de Café" }).tap();
  await page.getByRole("menuitem", { name: "Añadir a la pantalla de inicio" }).tap();
  const pins = (await calls(page)).filter((c) => c.startsWith("pin "));
  expect(pins).toHaveLength(1);
  expect(pins[0]).toContain("shortcut:cafe");
  await page.locator(".m-chart-row", { hasText: "Comida fuera" }).tap();
  await page.getByRole("button", { name: "Opciones de la gráfica" }).tap();
  await page.getByRole("menuitem", { name: "Añadir a la pantalla de inicio" }).tap();
  expect((await calls(page)).filter((c) => c.startsWith("pin ")).at(-1)).toContain(
    "chart:eating-out",
  );
});

test("a home-screen shortcut opens what it points to: at start, and while the app runs", async ({
  page,
}) => {
  await openAndroid(page, { launch: "shortcut:comida-con-pablo" });
  await expect(page.locator(".m-sheet .m-title")).toHaveText("Comida con Pablo");
  await page.evaluate(() =>
    (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
      JSON.stringify({ type: "navigate", screen: "chart:eating-out" }),
    ),
  );
  await expect(page.locator(".m-sheet")).toHaveCount(0);
  await expect(page.locator(".m-title")).toHaveText("Comida fuera");
  const back = () =>
    page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());
  expect(await back()).toBe(true);
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  await page.evaluate(() =>
    (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
      JSON.stringify({ type: "navigate", screen: "shortcut:nope" }),
    ),
  );
  await expect(page.locator(".toast")).toHaveText("Ese atajo ya no existe");
});

test("Boni's circle on the home screen opens the conversation: at start, and over what is open", async ({
  page,
}) => {
  const navigate = (screen: string) =>
    page.evaluate(
      (s) =>
        (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
          JSON.stringify({ type: "navigate", screen: s }),
        ),
      screen,
    );
  const onBoni = async () => {
    await expect(page.locator(".m-tab.on .m-tab-label")).toHaveText("Boni");
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
  };
  // ChatWidget's tap started the app (Launcher.CHAT).
  await openAndroid(page, { launch: "chat" });
  await onBoni();
  // While the app runs: over a chart on its own, over the settings, over a record from another app.
  await navigate("chart:eating-out");
  await expect(page.locator(".m-title")).toHaveText("Comida fuera");
  await navigate("chat");
  await onBoni();
  await expect(page.locator(".m-title")).toHaveText("Boni");
  await navigate("settings");
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  await navigate("chat");
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toHaveCount(0);
  await onBoni();
  await navigate("note:e_ejemplo1");
  await expect(page.locator(".m-row")).toBeVisible();
  await navigate("chat");
  await expect(page.locator(".m-row")).toHaveCount(0);
  await onBoni();
  // Over the list of conversations: the conversation itself.
  await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).click();
  await expect(page.getByRole("dialog", { name: "Conversaciones" })).toBeVisible();
  await navigate("chat");
  await expect(page.getByRole("dialog", { name: "Conversaciones" })).toHaveCount(0);
  await onBoni();
  expect(await audit(page, "android widget conversation")).toEqual([]);
});

test("a notice touched with the app closed opens its run: the app starts on it (task 148)", async ({
  page,
}) => {
  await openAndroid(page, { launch: "run:a_01jx8p3k5m7n9q2r4t6v8w0y1z:r_01jespera" });
  await expect(page.locator(".m-tab.on .m-tab-label")).toHaveText("Páginas");
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("request ")).join("\n"))
    .toContain("api/agent/automations/a_01jx8p3k5m7n9q2r4t6v8w0y1z");
});

test("a home-screen widget's picture: the chart card alone, and the app is told when it is drawn", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 220 });
  await openAndroid(page, { url: "/?picture=monthly-spending&still" });
  const card = page.locator(".picture .chart-card");
  await expect(card).toBeVisible();
  await expect(card.locator(".card-title")).toHaveText("Gasto por mes");
  await expect(card.locator(".chart svg")).toBeVisible();
  // Told once, with when the numbers of the picture are from (the example's).
  await expect.poll(() => pictures(page)).toEqual([Date.parse("2026-10-12T18:30:00+02:00")]);
  const box = (await card.boundingBox())!;
  expect(box.width).toBeGreaterThan(350);
  expect(box.height).toBeGreaterThan(210);
  await page.screenshot({ path: "e2e-boni/screenshots/phone-widget.png" });
});

test("a home-screen widget's picture with nothing new to show: the app is told that it has no numbers, or that the chart is gone (task 317)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 220 });
  await openAndroid(page, { url: "/?picture=monthly-spending&still", offline: true });
  await expect.poll(() => pictures(page)).toEqual([null]);
  // A chart that was deleted takes the place of its last picture.
  const other = await page.context().newPage();
  await openAndroid(other, {
    url: "/?picture=monthly-spending&still",
    missing: ["/charts/monthly-spending/data"],
  });
  await expect(other.locator(".picture")).toContainText("Esta gráfica ya no existe");
  await expect.poll(async () => typeof (await pictures(other))?.[0]).toBe("number");
});

/** The list that the phone keeps for a widget of a view drawn with one of his own, as ListRules.kt writes it. */
const SHELF = (() => {
  const titles = ["El faro inventado", "Mapa de un río", "Tres inviernos", "La casa sin número"];
  const field = (id: string, name: string, type: string) => ({ id, name, type });
  const own = {
    spec: {
      version: 1,
      shape: "cards",
      slots: [
        { id: "portada", name: "Portada", kind: "image" },
        { id: "nota", name: "Nota", kind: "number" },
        { id: "leido", name: "Leído", kind: "number" },
      ],
      calcs: [{ id: "quedan", name: "Quedan", code: "100 - $json.leido" }],
      pieces: [
        { type: "image", slot: "portada", height: "s" },
        { type: "title" },
        { type: "stars", slot: "nota" },
        { type: "bar", slot: "leido", of: 100 },
        { type: "value", slot: "quedan", named: true },
        { type: "button", label: "Terminado", set: { leido: 100 } },
      ],
    },
    slots: { portada: "f_portada", nota: "f_nota", leido: "f_leido" },
    titles: {},
    type: {
      id: "t_libros",
      name: "Libros",
      icon: "",
      titleField: "f_titulo",
      count: 9,
      level: "visible",
      fields: [
        field("f_titulo", "Título", "text"),
        field("f_portada", "Portada", "file"),
        field("f_nota", "Nota", "number"),
        field("f_leido", "Leído", "number"),
      ],
      rowUi: { open: true, hidden: [] },
    },
  };
  const rows = titles.map((title, i) => ({
    id: `e_${i}`,
    title,
    done: false,
    values: {
      f_titulo: title,
      f_portada: `${i}`.repeat(64),
      f_nota: 5 - i,
      f_leido: 100 - 25 * i,
    },
  }));
  return { mark: "1.a", name: "Estantería", collection: "Libros", own, rows, total: 9 };
})();
const SHELF_FILE = "view-t_libros.v_fichas.json";
const keptShelf = (list: object) =>
  JSON.stringify({ account: "https://boni.example.ts.net ejemplo", at: 1792340000000, list });
const COVER = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#4f6d8f"/><circle cx="150" cy="100" r="60" fill="#e8c26a"/></svg>',
).toString("base64");

test("D-170 · the cards of a view of his own drawn for the phone's widget: from the list the app keeps, with its images and calculations, none of its buttons, and the app is told where each is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 330 });
  const url = "/?picture=%40view%3At_libros%3Av_fichas&still";
  const inline = JSON.stringify({ mime: "image/svg+xml", data: COVER });
  const calc = JSON.stringify({ values: [[0, 25, 50, 75]], failed: [] });
  await openAndroid(page, {
    url,
    files: { [SHELF_FILE]: keptShelf(SHELF) },
    examples: { "inline.json": inline, "calc.json": calc },
  });
  const drawn = (p: Page) =>
    p.evaluate(
      () =>
        (window as unknown as { __drawn?: import("../apps/boni-web/src/host.ts").DrawnCards })
          .__drawn,
    );
  const cards = page.locator(".picture-cards .own-item");
  await expect.poll(async () => (await drawn(page))?.whole).toBe(true);
  expect(await pictures(page)).toEqual([1792340000000]);
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(1)).toContainText("Mapa de un río");
  await expect(cards.nth(1)).toContainText(/Quedan\s*25/);
  await expect(page.getByRole("button")).toHaveCount(0);
  const said = (await drawn(page))!;
  expect(said.mark).toBe("1.a");
  expect(said.cards.map((c) => c.id)).toEqual(["e_0", "e_1", "e_2", "e_3"]);
  // Two in each row that fill it with half of a gap at each side: the phone cuts pieces that touch (ListCards.kt).
  const [a, b] = said.cards;
  expect([a!.x, a!.y, a!.w, b!.x, b!.y]).toEqual([4, 4, 152, 164, 4]);
  await page.screenshot({
    path: "e2e-boni/screenshots/phone-widget-cards.png",
    omitBackground: true,
  });
  // It is only read: nothing of the widget's list is asked for nor written.
  expect((await calls(page)).filter((c) => c.includes("/views/v_fichas"))).toEqual([]);
  expect(
    (await calls(page)).filter((c) => c.startsWith("storeWrite") && c.includes("view-")),
  ).toEqual([]);

  // What does not come is said, and the rest is drawn; a drawing that this app cannot read has no card.
  const other = await page.context().newPage();
  const images = {
    ...SHELF,
    own: {
      ...SHELF.own,
      spec: { ...SHELF.own.spec, calcs: [], pieces: SHELF.own.spec.pieces.slice(0, 4) },
    },
  };
  await openAndroid(other, {
    url: `${url}&theme=light`,
    files: { [SHELF_FILE]: keptShelf(images) },
    offline: true,
  });
  await expect(other.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(async () => (await drawn(other))?.whole, { timeout: 15_000 }).toBe(false);
  expect((await drawn(other))!.cards).toHaveLength(4);
  const newer = { ...SHELF, own: { ...SHELF.own, spec: { ...SHELF.own.spec, version: 9 } } };
  const third = await page.context().newPage();
  await openAndroid(third, { url, files: { [SHELF_FILE]: keptShelf(newer) } });
  await expect.poll(() => drawn(third)).toEqual({ mark: "1.a", whole: true, cards: [] });
  const none = await page.context().newPage();
  await openAndroid(none, { url });
  await expect.poll(() => pictures(none)).toEqual([null]);
});

test("signing out on the phone leaves no file of the account in the app (A-61, task 317)", async ({
  page,
}) => {
  await openAndroid(page);
  await expect(page.locator(".m-chart-row").first()).toBeVisible();
  const files = () =>
    page.evaluate(() => [
      ...(window as unknown as { __androidFiles: Map<string, string> }).__androidFiles.keys(),
    ]);
  await expect.poll(files).toContain("charts.json");
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  await page
    .getByRole("dialog", { name: "Ajustes" })
    .getByRole("button", { name: "Cerrar sesión", exact: true })
    .tap();
  await expect.poll(files).toEqual([]);
});

test("D-199 · the phone counts its own screens and what its widgets open, and signing out takes the counts with it", async ({
  page,
}) => {
  await openAndroid(page);
  const kept = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("boni:uses") ?? "null")?.days ?? null);
  const all = async () => Object.assign({}, ...Object.values((await kept()) ?? {}));
  await expect.poll(all).toEqual({ "app.phone": 1, "screen.home": 1 });
  await page.evaluate(() =>
    (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
      JSON.stringify({ type: "navigate", screen: "today:widget" }),
    ),
  );
  await expect.poll(all).toEqual({ "app.phone": 1, "screen.home": 1, "widget.open": 1 });
  await page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  await page
    .getByRole("dialog", { name: "Ajustes" })
    .getByRole("button", { name: "Cerrar sesión", exact: true })
    .tap();
  await expect.poll(kept).toBeNull();
});

test("D-142 · the website of a mail's card opens in the phone's browser; one the phone could not open says so, and the card stays", async ({
  page,
}) => {
  const site = "https://asistencia.example.org/hoy";
  const p = { ...CARD_DETAILED, card: { ...CARD_DETAILED.card, site } };
  // This stand-in's phone has no browser: every «openUrl» fails.
  await openAndroid(page, { examples: { "proposals.json": JSON.stringify({ proposals: [p] }) } });
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Bandeja/ })
    .tap();
  await page.getByRole("button", { name: "Abrir asistencia.example.org" }).tap();
  await expect(page.locator(".toast")).toContainText("No se pudo abrir");
  expect((await calls(page)).filter((c) => c.startsWith("openUrl"))).toEqual([
    `openUrl ["${site}"]`,
  ]);
  await expect(page.locator(".inbox-card")).toHaveCount(1);
});

test("a server older than a feature says so instead of showing its raw answer", async ({
  page,
}) => {
  await openAndroid(page, { missing: ["/shortcuts"] });
  await page.locator(".m-fab").tap();
  await page.locator(".m-capture").tap();
  await page.locator(".m-sheet .form input").first().pressSequentially("1", { delay: 80 });
  await page.getByRole("button", { name: "Guardar como atajo" }).tap();
  await page.getByRole("button", { name: "Crear atajo" }).tap();
  const message = page.getByText("Tu servidor de Boni es anterior a esta función: actualízalo");
  await expect(message).toBeInViewport();
  // above the sticky buttons, not hidden under them
  await page.waitForTimeout(400);
  const shown = (await message.boundingBox())!;
  const foot = (await page.locator(".m-sheet .form-foot").boundingBox())!;
  expect(shown.y + shown.height).toBeLessThanOrEqual(foot.y);
  await expect(page.getByText("Not Found")).toHaveCount(0);
});

test("a narrow widget cuts long axis labels instead of running them together", async ({ page }) => {
  const chart = JSON.parse(EXAMPLES["chart-spending-by-category.json"]!);
  const point = (label: string, value: number) => ({
    key: label.toLowerCase(),
    label,
    value,
    partial: false,
    no_data: false,
  });
  chart.kind = "bar";
  chart.series[0].points = [
    point("Otros", 690),
    point("Comida", 115),
    point("Suscripciones", 21),
    point("Transporte", 15),
  ];
  await page.setViewportSize({ width: 300, height: 220 });
  await openAndroid(page, {
    url: "/?picture=spending-by-category&still",
    examples: { "chart-spending-by-category.json": JSON.stringify(chart) },
  });
  const labels = page.locator(".picture .chart text[dominant-baseline=hanging]");
  await expect(labels).toHaveCount(4);
  const boxes = (await labels.evaluateAll((els) =>
    els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })),
  )) as { left: number; right: number }[];
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right + 2);
  }
  await expect(labels.nth(2)).toHaveText(/…$/);
});

test("Boni Calendar's «Abrir en Boni»: its link opens the record as a page; Back goes back to the calendar", async ({
  page,
}) => {
  // boni://note?id=e_ejemplo1 started the app (Links.kt makes it this target).
  await openAndroid(page, { launch: "note:e_ejemplo1" });
  await expect(page.locator(".m-title")).toHaveText("Tarea");
  await expect(page.locator(".m-row").locator(".row-title, .doc-title").first()).toHaveValue(
    "Recoger exámenes inventados",
  );
  await page.screenshot({ path: "e2e-boni/screenshots/android-note.png" });
  // A surface of its own on the phone: everything fits (docs/principios.md I-03).
  expect(await audit(page, "android note")).toEqual([]);
  // Nothing of Boni's own to close: Back leaves the app, back in Boni Calendar.
  expect(
    await page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack()),
  ).toBe(false);
  await expect(page.locator(".m-row")).toHaveCount(0);
});

test("back from the background, the page does not send again what the app sent while it was hidden (task 109)", async ({
  page,
}) => {
  const write = (id: string, title: string) => ({
    path: `api/pages/${id}`,
    at: 1_000,
    id,
    kind: "page",
    patch: { title },
  });
  // Offline at the start: what the device kept stays kept.
  await openAndroid(page, {
    offline: true,
    unsent: [write("e_ejemplo_a", "Plan de ejemplo"), write("e_ejemplo_b", "Lista inventada")],
  });
  const puts = async (id: string) =>
    (await calls(page)).filter((c) => c.startsWith(`request ["PUT","api/pages/${id}"`)).length;
  const shown = (state: "hidden" | "visible") =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const tick = () =>
    page.evaluate(() =>
      (window as unknown as { __boniEvent: (j: string) => void }).__boniEvent(
        JSON.stringify({ type: "tick", minute: 1 }),
      ),
    );
  await expect.poll(() => puts("e_ejemplo_a")).toBeGreaterThan(0);
  // And what the start asks has been answered: an answer after the network is back would send it all at once.
  await expect
    .poll(async () => {
      const asked = (await calls(page)).length;
      await page.waitForTimeout(300);
      return (await calls(page)).length - asked;
    })
    .toBe(0);
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = false;
  });
  // The app goes to the background: the page keeps its list; the app's worker sends one of them and takes it out.
  await shown("hidden");
  await page.evaluate(() => {
    const files = (window as unknown as { __androidFiles: Map<string, string> }).__androidFiles;
    const list = JSON.parse(files.get("unsent.json") ?? "[]") as { id: string }[];
    files.set("unsent.json", JSON.stringify(list.filter((x) => x.id !== "e_ejemplo_a")));
  });
  const [a, b] = [await puts("e_ejemplo_a"), await puts("e_ejemplo_b")];
  // Back: the next minute sends only what the app did not.
  await shown("visible");
  await expect
    .poll(async () => {
      await tick();
      return puts("e_ejemplo_b");
    })
    .toBeGreaterThan(b);
  expect(await puts("e_ejemplo_a")).toBe(a);
});

test("DT-23: where the phone is, is turned on from the phone, once it lets Boni know it; off, the phone stops too", async ({
  page,
}) => {
  await openAndroid(page);
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__recorder = {
      on: false,
      allowed: "no",
      waiting: 0,
    };
  });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Privacidad" }).tap();
  // Nothing is recorded yet: the switch is there without looking for it.
  const on = settings.getByRole("checkbox", { name: "Dónde has estado" });
  await expect(on).not.toBeChecked();
  await on.tap();
  await expect(settings).toContainText("El móvil no deja a Boni saber dónde estás.");
  expect((await calls(page)).filter((c) => c.includes('"POST","api/observations"'))).toEqual([]);
  await settings.getByRole("button", { name: "Abrir los permisos" }).tap();
  expect((await calls(page)).filter((c) => c.startsWith("openPermissions"))).toHaveLength(1);
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__recorder = {
      on: false,
      allowed: "always",
      waiting: 0,
    };
  });
  await on.tap();
  await expect(on).toBeChecked();
  await expect(settings).toContainText("Lo recoge pixel");
  await expect(settings.getByRole("button", { name: "Abrir los permisos" })).toHaveCount(0);
  await on.tap();
  await expect(on).not.toBeChecked();
  expect((await calls(page)).filter((c) => c.startsWith("setRecorder")).at(-1)).toBe(
    "setRecorder [false]",
  );
  // It can be turned on again from here.
  await expect(on).toBeEnabled();

  // Turned off with no network, the phone stops all the same: only the server is left to be told, and it is said.
  await on.tap();
  await expect(on).toBeChecked();
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await on.tap();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(on).not.toBeChecked();
  await expect(settings).toContainText("Este móvil ya no lo recoge");
  expect((await calls(page)).filter((c) => c.startsWith("setRecorder")).at(-1)).toBe(
    "setRecorder [false]",
  );
});

test("D-114: the phone receives Boni's notices by itself: it is chosen in Ajustes, which says how the connection is and asks about the battery", async ({
  page,
}) => {
  await openAndroid(page);
  const put = (more: object) =>
    page.evaluate((more) => {
      const w = window as unknown as Record<string, unknown>;
      w.__notices = {
        offered: true,
        own: false,
        otherApp: true,
        state: "down",
        since: 0,
        unlimited: false,
        ...((w.__notices as object) ?? {}),
        ...more,
      };
    }, more);
  await put({ offered: false });
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  const open = async () => {
    await page.getByRole("button", { name: "Ajustes" }).first().tap();
    await settings.getByRole("tab", { name: "Avisos" }).tap();
    await expect(settings.getByRole("tabpanel", { name: "Avisos" })).toBeVisible();
  };
  await open();
  const own = settings.getByRole("checkbox", { name: "Recibir los avisos sin otra aplicación" });
  // The server does not give what it needs: there is nothing to choose.
  await expect(own).toHaveCount(0);
  await settings.getByRole("button", { name: "Cerrar" }).first().tap();

  // The server has it since: opening «Avisos» asks, with no new start of the app. Until it is chosen, the app that
  // brought them goes on.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__given = true;
  });
  await open();
  await expect(own).not.toBeChecked();
  await expect(settings).toContainText("Ahora llegan con otra aplicación del móvil (ntfy).");
  const how = settings.locator(".phone-notices-state");
  await expect(how).not.toHaveClass(/ (up|bad|waiting)$/);
  await expect(settings.getByRole("button", { name: "Permitir" })).toHaveCount(0);
  await own.tap();
  await expect(own).toBeChecked();
  expect((await calls(page)).filter((c) => c.startsWith("setNotices")).at(-1)).toBe(
    "setNotices [true]",
  );
  await expect(settings).toContainText("Conectando…");
  await expect(how).toHaveClass(/ waiting$/);
  await settings.getByRole("button", { name: "Permitir" }).tap();
  expect((await calls(page)).filter((c) => c.startsWith("openBattery"))).toHaveLength(1);
  // What changes on the phone is seen without coming back.
  await put({ state: "refused" });
  await expect(settings).toContainText("El servidor de avisos no acepta la clave");
  await expect(how).toHaveClass(/ bad$/);
  await put({ state: "up", unlimited: true });
  await expect(settings.getByText("Conectado", { exact: true })).toBeVisible();
  // It is told apart from the help above it: its own mark, and not its grey.
  await expect(how).toHaveClass(/ up$/);
  const colour = (e: Element) => getComputedStyle(e).color;
  expect(await how.evaluate(colour)).not.toBe(
    await settings.getByText("Boni mantiene su propia conexión").evaluate(colour),
  );
  await expect(settings.getByRole("button", { name: "Permitir" })).toHaveCount(0);
  await page.screenshot({ path: "e2e-boni/screenshots/android-own-notices.png" });
  // Connected is not seen: what the phone hides is said, with its own page one touch away, and when the last one came.
  await expect(settings).not.toContainText("Último aviso recibido");
  await put({ seen: "no", last: Date.now() });
  await expect(settings).toContainText("Android no enseña los avisos de Boni");
  await expect(settings).toContainText("Último aviso recibido: Hoy, ");
  await page.screenshot({ path: "e2e-boni/screenshots/android-hidden-notices.png" });
  await settings.getByRole("button", { name: "Permitir" }).tap();
  expect((await calls(page)).filter((c) => c.startsWith("openNotices"))).toHaveLength(1);
  await put({ seen: "muted" });
  await expect(settings).toContainText("Android enseña los avisos de Boni sin sonido");
  await put({ seen: "yes" });
  await expect(settings.getByRole("button", { name: "Permitir" })).toHaveCount(0);
  // Cut while the page is open: it does not go on saying that it is connected.
  await put({ state: "down", since: Date.now() - 60_000 });
  await expect(settings).toContainText("Sin conexión desde:");
  await expect(how).toHaveClass(/ bad$/);
  // With no other app, turning it off is losing them, and it is said.
  await put({ otherApp: false });
  await own.tap();
  await expect(settings).toContainText("Ahora no llega ninguno");
  await expect(own).not.toBeChecked();

  // The phone could not change it: it is said, and the switch stays as the phone has it.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__noticesFail = true;
  });
  await own.tap();
  await expect(page.locator(".toast")).toContainText("No se ha podido cambiar.");
  await expect(own).not.toBeChecked();
  // No connection for a while: since when. And in English.
  await put({
    own: true,
    state: "down",
    since: Date.now() - 60_000,
    unlimited: false,
    seen: "no",
  });
  await settings.getByRole("tab", { name: "Apariencia" }).tap();
  await settings
    .getByRole("group", { name: "Idioma" })
    .getByRole("button", { name: "English" })
    .tap();
  const english = page.getByRole("dialog", { name: "Settings" });
  await english.getByRole("tab", { name: "Notifications" }).tap();
  await expect(
    english.getByRole("checkbox", { name: "Receive notices without another app" }),
  ).toBeChecked();
  await expect(english).toContainText("Not connected since:");
  await expect(english).toContainText("Android does not show Boni's notices");
  await expect(english).toContainText("Last notice received:");
  await expect(english.getByRole("button", { name: "Allow" })).toHaveCount(2);
  // Nothing of it is wider than the phone.
  expect(await english.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
});

test("DT-23: another phone's recording is taken over from this one; a phone that stopped by itself says so; allowed only while Boni is open, it says that too", async ({
  page,
}) => {
  await openAndroid(page);
  const set = (recorder: object, device: string) =>
    page.evaluate(
      ([r, device]) => {
        const w = window as unknown as Record<string, unknown>;
        w.__recorder = r;
        w.__series = {
          id: "location",
          name: "Dónde has estado",
          device,
          ai: "restricted",
          on: true,
        };
      },
      [recorder, device] as const,
    );
  await set({ on: false, allowed: "in-use", waiting: 0 }, "movil-viejo");
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Privacidad" }).tap();
  await settings.getByRole("button", { name: "Lo que Boni recoge solo" }).tap();
  await expect(settings).toContainText("Lo recoge movil-viejo");
  await settings.getByRole("button", { name: "Recogerlo en este móvil" }).tap();
  await expect(settings).toContainText("Lo recoge pixel");
  await expect(settings.getByRole("button", { name: "Recogerlo en este móvil" })).toHaveCount(0);
  await expect(settings).toContainText("mientras lo usas. Elige «Permitir siempre»");
  await page.screenshot({ path: "e2e-boni/screenshots/android-recorded.png" });

  // Its session was closed with no network, and opened again: the server still has it on, this phone does not.
  await set({ on: false, allowed: "always", waiting: 0 }, "pixel");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const on = settings.getByRole("checkbox", { name: "Dónde has estado" });
  await expect(on).not.toBeChecked();
  await expect(settings).toContainText("Este móvil ya no lo recoge");
  await on.tap();
  await expect(on).toBeChecked();
  expect((await calls(page)).filter((c) => c.startsWith("setRecorder")).at(-1)).toBe(
    "setRecorder [true]",
  );
});

test("D-124 · «Oye Boni» is off until it is turned on in Privacidad, and says what the phone still needs", async ({
  page,
}) => {
  await openAndroid(page);
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Privacidad" }).tap();
  const head = settings.getByRole("button", { name: "«Oye Boni»" });
  await expect(head).toContainText("Apagado");
  await head.tap();
  const on = settings.getByRole("checkbox", { name: "Escuchar «Oye Boni»" });
  await expect(on).not.toBeChecked();
  await on.tap();
  await expect(on).toBeChecked();
  await expect(head).toContainText("Falta un paso");
  await expect(settings).toContainText("Falta elegir Boni como asistente del móvil");
  await settings.getByRole("button", { name: "Elegir asistente" }).tap();
  expect((await calls(page)).filter((c) => c.startsWith("wakeChoose"))).toHaveLength(1);
  // Chosen, and heard once: said when Boni is in front again.
  const now = (wake: object) =>
    page.evaluate((state) => {
      const w = window as unknown as Record<string, unknown>;
      w.__wake = { on: true, assistant: true, allowed: true, times: [Date.now()], ...state };
      (w.__boniEvent as (j: string) => void)(JSON.stringify({ type: "wake" }));
    }, wake);
  await now({ seen: false, hears: false });
  await expect(settings).toContainText("Sin su aviso a la vista, no escucha");
  await now({ seen: true, hears: false });
  await expect(head).toContainText("En pausa");
  await now({ seen: true, hears: true });
  await expect(head).toContainText("Escuchando");
  await expect(settings).toContainText("Las últimas veces que la oyó: Hoy");
  await page.screenshot({ path: "e2e-boni/screenshots/android-wake.png" });
  await on.tap();
  await expect(on).not.toBeChecked();
});

test("D-127 · Boni's calls are off until they are turned on in Avisos, and say what the phone still needs", async ({
  page,
}) => {
  await openAndroid(page);
  const phone = (state: object) =>
    page.evaluate((s) => {
      (window as unknown as Record<string, unknown>).__phoneCalls = {
        allowed: true,
        seen: true,
        screen: true,
        voices: true,
        ...s,
      };
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const asked = async (what: string) =>
    (await calls(page)).filter((c) => c.startsWith(what)).length;
  await phone({ allowed: false, screen: false, voices: false });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Avisos" }).tap();
  const on = settings.getByRole("checkbox", { name: "Que Boni me llame para preguntarme" });
  await expect(on).not.toBeChecked();
  expect(await asked("readyCalls")).toBe(0);
  // No notice reaches this phone yet: the server says no, it goes back to off and says what comes first.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__callsNoPhone = true;
  });
  await on.tap();
  await expect(page.locator(".toast")).toContainText("Primero hacen falta los avisos de Boni");
  await expect(on).not.toBeChecked();
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__callsNoPhone = false;
  });
  await on.tap();
  await expect(on).toBeChecked();
  await expect(settings).not.toContainText("ya no recibe los avisos");
  expect(await asked("readyCalls")).toBe(2);
  // One thing at a time. The one to try is there all the while, and pressed too soon it says what is missing.
  await expect(settings).toContainText("El móvil no deja a Boni usar el micrófono");
  const missing = (why: string) =>
    page.evaluate((w) => {
      (window as unknown as Record<string, unknown>).__noCall = w;
    }, why);
  await missing("no-voices");
  await settings.getByRole("button", { name: "Probar" }).tap();
  await expect(page.locator(".toast").last()).toContainText("Falta descargar");
  await missing("");
  // The phone does not say how it is: it is told, and asked again.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__callsLost = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(settings).toContainText("No se ha podido saber si este móvil está listo");
  await expect(settings.getByRole("button", { name: "Probar" })).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__callsLost = false;
  });
  await settings.getByRole("button", { name: "Reintentar" }).last().tap();
  await expect(settings).not.toContainText("No se ha podido saber si este móvil está listo");
  await phone({ screen: false, voices: false });
  await expect(settings).toContainText("tu voz no sale de él");
  await settings.getByRole("button", { name: "Descargar" }).tap();
  await phone({ screen: false });
  await expect(settings).toContainText("se verá solo el aviso");
  await settings.getByRole("button", { name: "Permitir" }).tap();
  await expect.poll(() => asked("callsScreen")).toBe(1);
  await phone({});
  await settings.getByRole("combobox", { name: "Desde" }).selectOption("10:00");
  await settings.getByRole("combobox", { name: "Llamadas al día, como mucho" }).selectOption("1");
  await settings
    .getByRole("combobox", { name: "Tiempo entre dos llamadas" })
    .selectOption({ label: "2 horas" });
  await page.screenshot({ path: "e2e-boni/screenshots/android-calls.png" });
  await expect.poll(() => asked('request ["PUT","api/data/calls"')).toBe(5);
  await settings.getByRole("button", { name: "Probar" }).tap();
  await expect(page.locator(".toast")).toContainText("Boni te llama en unos segundos");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__noCall = "silent";
  });
  await settings.getByRole("button", { name: "Probar" }).tap();
  await expect(page.locator(".toast").last()).toContainText("en silencio");
  await on.tap();
  await expect(on).not.toBeChecked();
  await expect(settings.getByRole("combobox", { name: "Desde" })).toHaveCount(0);
});

/** Ajustes › Avisos on a phone that keeps the three calls he tried, the last one three minutes ago. */
async function openTrials(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const began = Date.now();
    const heard = (...all: string[]) => all.map((text) => ({ what: "heard", text }));
    const replies = [
      { rest: 500, read: 300, voice: 100 },
      { rest: 700, read: 500, voice: 100 },
    ];
    w.__trials = [
      {
        id: "t-3",
        began: began - 180_000,
        ms: 21_400,
        ears: "sherpa-onnx-tiny-asr-zipformer-es-int8",
        speaker: 2,
        replies,
        events: heard("Sí.", "Mañana."),
      },
      { id: "t-2", began: began - 86_400_000, ms: 9_000, mark: "bad", events: [] },
      { id: "t-1", began: began - 2 * 86_400_000, ms: 30_000, events: heard("<b>Hola</b>") },
    ];
  });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Avisos" }).tap();
  const list = settings.getByRole("region", { name: "Llamadas de prueba" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  return { list, rows: list.getByRole("listitem") };
}

test("D-186 · the calls he tried are in Avisos for a week: he hears them, says how each went, sends one and deletes them", async ({
  page,
}) => {
  await openAndroid(page);
  const { list, rows } = await openTrials(page);
  const asked = async (what: string) => (await calls(page)).filter((c) => c.startsWith(what));
  await expect(list).toContainText("Se borran solas a los 7 días");
  await expect(rows.nth(0)).toContainText("21 s · tardó 1,1 s de media en contestarte");
  await expect(rows.nth(0)).toContainText("Entendió: «Sí.» «Mañana.»");
  await expect(rows.nth(1)).toContainText("No entendió nada.");
  // What he said is text, whatever it says.
  await expect(rows.nth(2)).toContainText("«<b>Hola</b>»");
  const mark = (name: string) => rows.nth(0).getByRole("button", { name, exact: true });
  const [good, bad] = [mark("Bien"), mark("Mal")];
  await good.tap();
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await bad.tap();
  await expect(bad).toHaveAttribute("aria-pressed", "true");
  await expect(good).toHaveAttribute("aria-pressed", "false");
  // Pressed again, he says nothing of it.
  await bad.tap();
  await expect(bad).toHaveAttribute("aria-pressed", "false");
  expect(await asked("markCallTrial")).toEqual([
    'markCallTrial ["t-3","good"]',
    'markCallTrial ["t-3","bad"]',
    'markCallTrial ["t-3",null]',
  ]);
  // Heard to its end, it can be heard again. None was sent by it.
  await rows.nth(0).getByRole("button", { name: /^Oír/ }).tap();
  await expect(rows.nth(0).getByRole("button", { name: /^Parar/ })).toBeVisible();
  await expect(rows.nth(0).getByRole("button", { name: /^Oír/ })).toBeVisible();
  expect(await asked("sendCallTrial")).toEqual([]);
  await rows
    .nth(0)
    .getByRole("button", { name: /^Enviar/ })
    .tap();
  await expect(rows.nth(0)).toContainText("Enviada");
  await expect(rows.nth(0).getByRole("button", { name: /^Enviar/ })).toHaveCount(0);
  await expect(rows.nth(1).getByRole("button", { name: /^Enviar/ })).toBeVisible();
  expect(await asked("sendCallTrial")).toEqual(['sendCallTrial ["t-3"]']);
  await page.screenshot({ path: "e2e-boni/screenshots/android-call-trials.png" });
  // Each is deleted with two presses, and the focus goes to the list's name.
  await rows
    .nth(1)
    .getByRole("button", { name: /^Borrar/ })
    .tap();
  expect(await asked("removeCallTrial")).toEqual([]);
  await rows
    .nth(1)
    .getByRole("button", { name: /^¿Borrarla\?/ })
    .tap();
  await expect(rows).toHaveCount(2);
  await expect(list.getByRole("heading")).toBeFocused();
  // Two touches at once are one press: the question was not read yet. And with the keyboard.
  await list.getByRole("button", { name: "Borrar todas" }).press("Enter");
  await list.getByRole("button", { name: "¿Borrar todas?" }).press("Enter");
  await expect(rows).toHaveCount(0);
  await expect(list).toContainText("No queda ninguna guardada.");
  expect(await asked("removeCallTrial")).toEqual([
    'removeCallTrial ["t-2"]',
    "removeCallTrial [null]",
  ]);
});

test("D-187 · on the phone he chooses what hears him and in which voice Boni speaks, and a call he tried says which", async ({
  page,
}) => {
  await openAndroid(page);
  await page.evaluate(
    (all) => void Object.assign(window as object, { __ears: all }),
    inventedEars().map((m) => ({ ...m, ready: true, have: m.bytes })),
  );
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Voz" }).tap();
  const tiny = settings.getByRole("radio", { name: /^TinyASR/ });
  await expect(settings.getByRole("radio", { name: /^Parakeet v3/ })).toBeChecked();
  await tiny.tap();
  await expect(tiny).toBeChecked();
  const third = settings.getByRole("radio", { name: "Voz 3", exact: true });
  await settings.getByRole("button", { name: "Oír: Voz 3" }).tap();
  await expect(settings.getByRole("button", { name: "Parar: Voz 3" })).toBeVisible();
  await third.tap();
  await expect(third).toBeChecked();
  await page.screenshot({ path: "e2e-boni/screenshots/android-voices.png" });
  const asked = (await calls(page)).filter((c) => /^(use|speechSpeak)/.test(c));
  expect(asked).toEqual([
    'useVoice ["sherpa-onnx-tiny-asr-zipformer-es-int8"]',
    'speechSpeak ["Hola, soy Boni. Mañana tienes el taller a las nueve y media.","es",2]',
    "useSpeaker [2]",
  ]);
  await settings.getByRole("button", { name: "Cerrar", exact: true }).tap();
  const { rows } = await openTrials(page);
  await expect(rows.nth(0)).toContainText("TinyASR · Voz 3");
  await expect(rows.nth(1)).not.toContainText("Voz");
});

test("D-186 · what fails with a call he tried is said, and the list stays as the phone has it", async ({
  page,
}) => {
  await openAndroid(page);
  const { list, rows } = await openTrials(page);
  const set = (what: object) => page.evaluate((w) => void Object.assign(window as object, w), what);
  const toast = page.locator(".toast").last();
  const send = rows.nth(0).getByRole("button", { name: /^Enviar/ });
  await set({ __trialNotSent: "offline" });
  await send.tap();
  await expect(toast).toContainText("Sin conexión");
  await set({ __trialNotSent: "refused" });
  await send.tap();
  await expect(toast).toContainText("No se ha podido enviar");
  await expect(send).toBeVisible();
  await set({ __trialNotSent: "gone" });
  await send.tap();
  await expect(toast).toContainText("ya no está en este móvil");
  await set({ __trialsFull: true });
  const good = rows.nth(0).getByRole("button", { name: "Bien", exact: true });
  await good.tap();
  await expect(toast).toContainText("No se pudo cambiar");
  await expect(good).toHaveAttribute("aria-pressed", "false");
  await set({ __trialsFail: "callTrialSound" });
  await rows.nth(0).getByRole("button", { name: /^Oír/ }).tap();
  await expect(toast).toContainText("ya no está en este móvil");
  await expect(rows.nth(0).getByRole("button", { name: /^Oír/ })).toBeVisible();
  // One that went meanwhile, a week old, is not there when he comes back to Boni.
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown[]>;
    w.__trials = (w.__trials ?? []).slice(0, 1);
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(rows).toHaveCount(1);
  await set({ __trialsFail: "removeCallTrial" });
  await rows
    .nth(0)
    .getByRole("button", { name: /^Borrar/ })
    .tap();
  await rows
    .nth(0)
    .getByRole("button", { name: /^¿Borrarla\?/ })
    .tap();
  await expect(toast).toContainText("No se pudo cambiar");
  await expect(rows).toHaveCount(1);
  // Nothing of it is left half done by leaving the question.
  await set({ __trialsFail: "" });
  await rows
    .nth(0)
    .getByRole("button", { name: /^Borrar/ })
    .press("Enter");
  await page.keyboard.press("Tab");
  await expect(rows.nth(0).getByRole("button", { name: /^Borrar/ })).toBeVisible();
  await rows
    .nth(0)
    .getByRole("button", { name: /^Borrar/ })
    .tap();
  await list.getByRole("heading").tap();
  await expect(rows.nth(0).getByRole("button", { name: /^Borrar/ })).toBeVisible();
  await expect(rows).toHaveCount(1);
});

test("D-186 · his calls are there though the server does not say how it calls, and with none there is no list", async ({
  page,
}) => {
  await openAndroid(page, { missing: ["api/data/calls"] });
  const { list, rows } = await openTrials(page);
  await rows.nth(0).getByRole("button", { name: /^Oír/ }).tap();
  await expect(rows.nth(0).getByRole("button", { name: /^Parar/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__trials = [];
  });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Avisos" }).tap();
  // Asked when he opened it with them, and now.
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("callTrials")))
    .toHaveLength(2);
  await expect(list).toHaveCount(0);
});

test("D-186 · the calls he tried, in English and no wider than the phone", async ({ page }) => {
  await openAndroid(page);
  await openTrials(page);
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Apariencia" }).tap();
  await settings
    .getByRole("group", { name: "Idioma" })
    .getByRole("button", { name: "English" })
    .tap();
  const english = page.getByRole("dialog", { name: "Settings" });
  await english.getByRole("tab", { name: "Notifications" }).tap();
  const list = english.getByRole("region", { name: "Test calls" });
  const rows = list.getByRole("listitem");
  await expect(list).toContainText("They delete themselves after 7 days");
  await expect(rows.nth(0)).toContainText("took 1.1 s on average to answer you");
  await expect(rows.nth(0)).toContainText("It understood: “Sí.” “Mañana.”");
  await expect(rows.nth(0)).toContainText("TinyASR · Voice 3");
  await expect(rows.nth(1)).toContainText("It understood nothing.");
  await rows.nth(0).getByRole("button", { name: /^Send/ }).tap();
  await expect(rows.nth(0)).toContainText("Sent");
  await rows
    .nth(0)
    .getByRole("button", { name: /^Delete/ })
    .tap();
  await expect(rows.nth(0).getByRole("button", { name: /^Delete it\?/ })).toBeVisible();
  expect(await english.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
});

test("D-127 · a situation is made with its name and the devices that begin it; nothing is asked of the phone before he goes to choose them", async ({
  page,
}) => {
  await openAndroid(page);
  const phone = (state: object) =>
    page.evaluate((s) => {
      const w = window as unknown as Record<string, object>;
      w.__bluetooth = { allowed: true, on: true, names: {}, ...w.__bluetooth, ...s };
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const asked = async (what: string) =>
    (await calls(page)).filter((c) => c.startsWith(what)).length;
  await page.evaluate(() => {
    (window as unknown as Record<string, boolean>).__hasSituations = true;
  });
  await phone({ allowed: false });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Situaciones" }).tap();
  await settings.getByRole("button", { name: "Nueva situación" }).tap();
  const create = settings.getByRole("button", { name: "Crear" });
  await settings.getByRole("textbox", { name: "Nombre" }).fill("En el coche");
  // With nothing that says it, it is one that he begins and ends himself.
  await expect(settings).toContainText("Sin nada que lo diga, la empiezas y la acabas tú");
  await expect(create).toBeEnabled();
  await settings
    .getByRole("combobox", { name: "Qué dice que empieza y que acaba" })
    .selectOption({ label: "Este móvil se conecta por Bluetooth" });
  await expect(settings).toContainText("Cuáles eliges no sale de este móvil");
  await expect(create).toBeDisabled();
  expect(await asked("pairedDevices")).toBe(0);
  await page.screenshot({ path: "e2e-boni/screenshots/android-situation-new.png" });
  // He said no to Android's question: what is missing, and where it is given.
  await settings.getByRole("button", { name: "Elegir aparatos" }).tap();
  await expect(settings).toContainText("no deja a Boni ver los aparatos emparejados");
  await expect(settings.getByRole("button", { name: "Permitir" })).toBeVisible();
  await phone({ allowed: true, on: false });
  await settings.getByRole("button", { name: "Volver a mirar" }).tap();
  await expect(settings).toContainText("Enciende el Bluetooth");
  // On, but with no car nor earphones paired; then with them.
  const unpaired = (is: boolean) =>
    page.evaluate((x) => {
      (window as unknown as Record<string, boolean>).__unpaired = x;
    }, is);
  await phone({ on: true });
  await unpaired(true);
  await settings.getByRole("button", { name: "Volver a mirar" }).tap();
  await expect(settings).toContainText("Empareja el tuyo en los ajustes de Bluetooth");
  await unpaired(false);
  await settings.getByRole("button", { name: "Volver a mirar" }).tap();
  await settings.getByRole("checkbox", { name: "Coche de ejemplo" }).tap();
  await page.screenshot({ path: "e2e-boni/screenshots/android-situation-devices.png" });
  // One too many, by another device's: it is said, and what he wrote and chose stays.
  const full = (is: boolean) =>
    page.evaluate((x) => {
      (window as unknown as Record<string, boolean>).__situationsFull = x;
    }, is);
  await full(true);
  await create.tap();
  await expect(page.locator(".toast")).toContainText("Ya tienes 30 situaciones");
  await expect(settings.getByRole("checkbox", { name: "Coche de ejemplo" })).toBeChecked();
  await full(false);
  await create.tap();
  const its = settings.getByRole("region", { name: "En el coche" });
  await expect(its).toContainText("Al conectarse este móvil a: Coche de ejemplo");
  await expect(its).toContainText("No se sabe si está pasando");
  // What the server was told: the name, and nothing of the device.
  const told = (await calls(page)).filter((c) => c.includes("api/data/situations"));
  expect(told.join()).toContain("En el coche");
  expect(told.join()).not.toContain("Coche de ejemplo");
  await phone({ allowed: false });
  await expect(its).toContainText("no deja a Boni ver los aparatos emparejados");
  await expect(its.getByRole("button", { name: "Permitir" })).toBeVisible();
  // Its name can still be changed, looked at the devices or not.
  await its.getByRole("button", { name: "Cambiar" }).tap();
  await settings.getByRole("button", { name: "Elegir aparatos" }).tap();
  await expect(settings.getByRole("button", { name: "Volver a mirar" })).toBeVisible();
  await expect(settings.getByRole("button", { name: "Guardar" })).toBeEnabled();
  await settings.getByRole("button", { name: "Cancelar" }).tap();
  await phone({ allowed: true });
  await expect(its).toContainText("No se sabe si está pasando");
  await page.screenshot({ path: "e2e-boni/screenshots/android-situations.png" });
  await its.getByRole("button", { name: "Cambiar" }).tap();
  await settings.getByRole("textbox", { name: "Nombre" }).fill("Conduciendo");
  await settings.getByRole("button", { name: "Guardar" }).tap();
  const renamed = settings.getByRole("region", { name: "Conduciendo" });
  await expect(renamed).toContainText("Coche de ejemplo");
  await renamed.getByRole("button", { name: "Eliminar" }).tap();
  // Two taps in a row are one press (Sure.tsx).
  await renamed.getByRole("button", { name: "¿Eliminarla?" }).press("Enter");
  await expect(renamed).toHaveCount(0);
  await expect.poll(() => asked('setSign ["g_1","[]"]')).toBe(1);
});

test("D-179 · a situation by a place: where he is gets a name there and then, only when the phone is sure, and only the server and this phone know of it", async ({
  page,
}) => {
  await openAndroid(page);
  const phone = (state: object) =>
    page.evaluate((s) => Object.assign(window, s), state as Record<string, unknown>);
  await phone({ __hasSituations: true, __places: { allowed: "no", signs: [] } });
  await page.getByRole("button", { name: "Ajustes" }).first().tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await settings.getByRole("tab", { name: "Situaciones" }).tap();
  await settings.getByRole("button", { name: "Nueva situación" }).tap();
  const create = settings.getByRole("button", { name: "Crear" });
  await settings.getByRole("textbox", { name: "Nombre", exact: true }).fill("En la oficina");
  await settings
    .getByRole("combobox", { name: "Qué dice que empieza y que acaba" })
    .selectOption({ label: "Este móvil está en un sitio" });
  await expect(create).toBeDisabled();
  const here = settings.getByRole("button", { name: "Poner nombre a donde estoy ahora" });
  // He said no to Android's question; then the phone is not sure; then it is.
  await here.tap();
  await expect(settings.getByRole("button", { name: "Permitir" })).toBeVisible();
  await phone({
    __places: { allowed: "always", signs: [] },
    __here: { lat: 40.5, lon: -3.5, accuracy: 900 },
  });
  await here.tap();
  await expect(settings.getByRole("button", { name: "Permitir" })).toHaveCount(0);
  const named = settings.getByRole("textbox", { name: "Cómo se llama donde estás" });
  await expect(named).toHaveCount(0);
  await phone({ __here: { lat: 40.5, lon: -3.5, accuracy: 12 } });
  await here.tap();
  await named.fill("Oficina");
  // Refused, by one that is there already or by too many: said, and the name stays.
  for (const [why, said] of [
    ["near", "Ya tienes un sitio"],
    ["full", "500 sitios"],
  ]) {
    await phone({ __placeRefused: why });
    await named.press("Enter");
    await expect(page.locator(".toast").last()).toContainText(said as string);
    await expect(named).toHaveValue("Oficina");
  }
  await phone({ __placeRefused: null });
  // Enter names the place; the situation being made stays open.
  await named.press("Enter");
  await expect(settings.getByRole("combobox", { name: "Elegir un sitio" })).toHaveValue("p_1");
  await page.screenshot({ path: "e2e-boni/screenshots/android-situation-place.png" });
  await create.tap();
  const its = settings.getByRole("region", { name: "En la oficina" });
  await expect(its).toContainText("Al estar este móvil en: Oficina");
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("setPlace")))
    .toEqual(['setPlace ["g_1",40.5,-3.5]']);
  // Android is asked before the place is given to it.
  expect((await calls(page)).filter((c) => /^(readyPlaces|setPlace)/.test(c))[0]).toContain(
    "readyPlaces",
  );
  // The permission is taken away in Android: said beside it, with where it is given.
  await phone({ __places: { allowed: "no", signs: ["g_1"] } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(its).toContainText("no deja a Boni saber dónde está");
  await page.screenshot({ path: "e2e-boni/screenshots/android-situations-place.png" });
  // Its sign is taken away: this phone looks no more.
  await its.getByRole("button", { name: "Cambiar" }).tap();
  await settings.getByRole("button", { name: "Quitar: Este móvil está en un sitio" }).tap();
  await settings.getByRole("button", { name: "Guardar" }).tap();
  await expect(its).toContainText("Ahora no");
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.startsWith("setPlace")).at(-1))
    .toBe('setPlace ["g_1",null,null]');
});

test("D-124 · opened by «Oye Boni», what was said right after it is heard, and the phone lets the microphone go", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // A second and a half of a voice after the phrase, as the phone hands it over; the microphone, a silent one.
    const said = Int16Array.from({ length: 24_000 }, (_, i) => 9000 * Math.sin(i / 8));
    const bytes = new Uint8Array(said.buffer);
    (window as unknown as { __wakeSaid: string }).__wakeSaid = btoa(
      Array.from(bytes, (b) => String.fromCharCode(b)).join(""),
    );
    navigator.mediaDevices.getUserMedia = async () =>
      new AudioContext().createMediaStreamDestination().stream;
  });
  await openAndroid(page, { launch: "chat" });
  await expect(page.locator(".chat-voice [role=status]")).toHaveText("Te escucho");
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.includes('"POST","api/agent/turn"')))
    .toHaveLength(1);
  const all = await calls(page);
  expect(all.find((c) => c.includes('"POST","api/agent/turn"'))).toContain("Compra pilas.");
  // The phone's microphone is let go when the page's is open and has what the phone heard.
  expect(all.filter((c) => /^(wakeTake|voiceMicrophone)/.test(c)).slice(0, 2)).toEqual([
    "wakeTake []",
    "voiceMicrophone [true]",
  ]);
  // Once: asked again, there is nothing.
  await page.getByRole("button", { name: "Dejar de hablar" }).tap();
  await expect(page.getByRole("button", { name: "Hablar", exact: true })).toBeVisible();
  expect((await calls(page)).filter((c) => c.startsWith("voiceMicrophone")).at(-1)).toBe(
    "voiceMicrophone [false]",
  );
});
