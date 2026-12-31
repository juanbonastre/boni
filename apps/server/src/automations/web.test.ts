// «Consultar una web» on the server (docs/internet.md §4.2, F20a, D-120): who may ask, when, how many times and what each
// place a document comes from leaves of its permission. The internet here is a function of the test (`setWebTools`): no
// test reaches a site, and the request itself is packages/net/src/web.test.ts's. The clock is the test's.
import { PAGE_LIMITS } from "@boni/agent";
import {
  type Automation,
  type ParamValue,
  WEB_LIMITS,
  type WebPart,
  webAllowed,
  webPrint,
} from "@boni/automations";
import { label, newId } from "@boni/entities";
import { type WebAnswer, WebError } from "@boni/net";
import type { UserStore } from "@boni/store";
import { afterAll, describe, expect, it, vi } from "vitest";
import { exportPackage, type PackageMade } from "./packageExport.ts";
import { installPackage, type PackagePlan, previewPackage } from "./packages.ts";
import { pagesAndAutomations } from "./pages.ts";
import { publish, publishView } from "./publish.ts";
import {
  type ArrowSpec,
  CODE,
  CREATE,
  cite,
  docOf,
  folder,
  HAND,
  HOUR,
  held,
  MINUTE,
  made,
  NOW,
  notes,
  OUTSIDE,
  OWNER,
  ok,
  ran,
  SCHEDULE,
  SHARED,
  type StepSpec,
  scheduler,
  ZONE,
} from "./run.test-util.ts";
import {
  interruptRuns,
  retryRun,
  runsOf,
  runView,
  settled,
  startRun,
  startScheduledRun,
} from "./runs.ts";
import {
  automationView,
  createAutomation,
  duplicateAutomation,
  keepDraft,
  type TestAnswer,
  testAutomation,
  tryOnly,
} from "./service.ts";
import { mayAsk, setWebsOn, setWebTools, type WebTools, websView } from "./web.ts";

/** What the real request is asked with, where a test puts no internet of its own: never a site. */
const sent = vi.hoisted(() => [] as unknown[]);
vi.mock("@boni/net", async (real) => ({
  ...(await real<typeof import("@boni/net")>()),
  askWeb: async (address: string, how: unknown) => {
    sent.push([address, how]);
    return { status: 404, type: "", body: new Uint8Array(), address };
  },
}));

const files = folder("webs");
afterAll(files.done);

const DAY: WebPart[] = ["https://api.example.org/precios?dia=", { day: "today", as: "iso" }];
const web = (parts: WebPart[] = DAY, more: Record<string, ParamValue> = {}) => ({
  address: parts as ParamValue,
  allowed: webPrint(parts),
  ...more,
});
const WEB = (name = "Precios", params: Record<string, unknown> = web()): StepSpec => [
  name,
  "web",
  params,
];
const PRESSED: StepSpec = ["Inicio", "manual", {}];

const json = (v: unknown, status = 200): WebAnswer =>
  ({
    status,
    type: "application/json",
    body: new TextEncoder().encode(JSON.stringify(v)),
  }) as WebAnswer;

/** An internet of the test: what it was asked and how long each retry waited; `answer` may throw. */
function internet(
  s: UserStore,
  answer: (address: string, n: number) => WebAnswer | Promise<WebAnswer> = () => json([{ v: 1 }]),
  more: Partial<WebTools> = {},
) {
  const asked: string[] = [];
  const waited: number[] = [];
  setWebTools(s, {
    ask: async (address) => {
      asked.push(address);
      return answer(address, asked.length);
    },
    wait: async (ms) => void waited.push(ms),
    now: () => NOW,
    ...more,
  });
  return { asked, waited };
}
const lastRun = (s: UserStore, id: string) => {
  const [r] = ok(runsOf(s, id, {})).runs;
  if (!r) throw new Error("no run");
  return ok(runView(s, id, r.id));
};
const why = (s: UserStore, id: string, step: string) =>
  lastRun(s, id).steps[step]?.error?.web?.code;
const paramsOf = (a: Automation, step: string) => a.steps.find((x) => x.id === step)?.params;

describe("«Consultar una web»: a run (IN-05, IN-06, IN-10)", () => {
  it("IN-03 · IN-09 · asks at its hour, with the day of that hour, and what comes is from outside", async () => {
    const s = files.store();
    const net = internet(s, () => json({ precios: [{ v: "a" }, { v: "b" }] }));
    const a = made(s, [
      SCHEDULE([{ key: "r_dia", every: "day", at: "00:30" }]),
      WEB("Precios", web(DAY, { list: "$/precios" })),
      CREATE(cite("$json.v")),
    ]);
    expect(a.publish()).toMatchObject({ version: 1 });
    const sched = scheduler(s);
    // 00:30 of the 18th in Madrid is 23:30 of the 17th in UTC.
    await sched.at(Date.UTC(2026, 10, 17, 23, 31));
    expect(net.asked).toEqual(["https://api.example.org/precios?dia=2026-11-18"]);
    expect(lastRun(s, a.id).run.state).toBe("done");
    expect(notes(s)).toEqual(expect.arrayContaining(["a", "b"]));
    const kept = lastRun(s, a.id).steps[a.step("Precios")];
    expect(kept?.web).toMatchObject({
      asked: "https://api.example.org/precios?dia=2026-11-18",
      status: 200,
      tries: 1,
      rows: 2,
    });
  });

  it("D-120 · two accounts that differ only in their data ask the same, the same times: branches that fail, wait or ask", async () => {
    // A sibling of the web for each way the data could stop or change a run, with step ids of any order.
    const siblings: StepSpec[][] = [
      [["Mira", "stop", { message: "no" }]],
      [["Mira", "code", { mode: "all", source: "throw new Error('no')" }]],
      [CREATE("x", "ask", "Mira")],
      [
        [
          "Mira",
          "collection",
          {
            collection: "pedido",
            action: "find",
            where: [{ field: "nota", op: "is", value: "secreto" }],
          },
        ],
        ["Falla", "stop", { message: "encontrado" }],
      ],
    ];
    for (const extra of siblings)
      for (let turn = 0; turn < 4; turn++) {
        const seen: { asked: string[]; waited: number[] }[] = [];
        for (const data of [null, "secreto"]) {
          const s = files.store();
          const net = internet(s, (_, n) => (n === 1 ? json({}, 503) : json([{ v: 1 }])));
          if (data !== null) {
            const m = made(s, [PRESSED, CREATE(data)]);
            m.publish();
            await ran(s, m.id, m.step("Inicio"));
          }
          const arrows: ArrowSpec[] = [
            ["A su hora", "Mira"],
            ["A su hora", "Precios"],
            ["A su hora", "Otra"],
            ...(extra.length > 1 ? ([["Mira", "Falla"]] as ArrowSpec[]) : []),
          ];
          const a = made(
            s,
            [
              SCHEDULE(),
              ...extra,
              WEB("Precios", web(DAY, { required: [{ field: "falta" }] })),
              WEB("Otra", web(["https://b.example.org/"])),
            ],
            { arrows },
          );
          expect(a.publish()).toMatchObject({ version: 1 });
          await scheduler(s).at(NOW + HOUR);
          seen.push(net);
        }
        expect(seen[0]?.asked).toHaveLength(3);
        expect(seen[1]?.asked).toEqual(seen[0]?.asked);
        expect(seen[1]?.waited).toEqual(seen[0]?.waited);
      }
  });

  it("IN-05 · a run that asks holds nobody up, and the next hour asks though the one before has not ended", async () => {
    const s = files.store();
    let open = () => {};
    const gate = new Promise<void>((r) => {
      open = r;
    });
    const net = internet(s, async () => {
      await gate;
      return json([{ v: 1 }]);
    });
    const a = made(s, [SCHEDULE(), WEB()]);
    a.publish();
    const other = made(s, [PRESSED, CREATE("mientras")]);
    other.publish();
    const first = ok(await startScheduledRun(s, a.id, a.step("A su hora"), NOW, ZONE));
    const second = ok(await startScheduledRun(s, a.id, a.step("A su hora"), NOW + HOUR, ZONE));
    expect([first.run.state, second.run.state]).toEqual(["running", "running"]);
    ok(await startRun(s, other.id, { trigger: other.step("Inicio"), fields: {} }, OWNER));
    expect(notes(s)).toContain("mientras");
    expect(net.asked).toHaveLength(2);
    open();
    await settled(s);
    expect(ok(runsOf(s, a.id, {})).runs.map((r) => r.state)).toEqual(["done", "done"]);
  });

  it("D-120 · IN-06 · his second press asks too, behind the first one, however long his data makes that one last", async () => {
    const s = files.store();
    const net = internet(s);
    const a = made(s, [PRESSED, WEB(), CODE()]);
    a.publish();
    const { box, arrived, open } = held();
    const press = () =>
      startRun(s, a.id, { trigger: a.step("Inicio"), fields: {} }, OWNER, { box });
    ok(await press());
    await arrived;
    const second = ok(await press());
    expect(net.asked).toHaveLength(2);
    // Its own turn: one that asks no web is still refused while another is under way.
    a.edit([PRESSED, CODE()]);
    a.publish();
    expect(await press()).toMatchObject({ refused: "running" });
    open();
    await settled(s);
    expect(ok(runView(s, a.id, second.run.id)).run.state).not.toBe("running");
  });

  it("IN-10 · asked again only when it does not answer or says 429, 502, 503 or 504: after 1 minute and after 5", async () => {
    const cases: [string, () => WebAnswer, number, string | undefined][] = [
      ["503", () => json({}, 503), 3, "web.status"],
      ["429", () => json({}, 429), 3, "web.status"],
      ["404", () => json({}, 404), 1, "web.status"],
      ["500", () => json({}, 500), 1, "web.status"],
      ["html", () => ({ ...json({}), type: "text/html" }), 1, "web.page"],
      [
        "silent",
        () => {
          throw new WebError("no-answer", "de prueba");
        },
        3,
        "web.silent",
      ],
      [
        "private",
        () => {
          throw new WebError("not-public", "de prueba");
        },
        1,
        "web.private",
      ],
      [
        "moved",
        () => {
          throw new WebError("other-site", "de prueba");
        },
        1,
        "web.moved",
      ],
      [
        "certificate",
        () => {
          throw new WebError("certificate", "de prueba");
        },
        1,
        "web.certificate",
      ],
      [
        "broken",
        () => {
          throw new Error("algo");
        },
        1,
        "web.silent",
      ],
    ];
    for (const [name, answer, times, code] of cases) {
      const s = files.store();
      const net = internet(s, answer);
      const a = made(s, [PRESSED, WEB()]);
      a.publish();
      await ran(s, a.id, a.step("Inicio"));
      expect([name, net.asked.length, why(s, a.id, a.step("Precios"))]).toEqual([
        name,
        times,
        code,
      ]);
      expect(net.waited).toEqual(WEB_LIMITS.retryMs.slice(0, times - 1));
    }
  });

  it("IN-04 · between two tries, the switch off, the permission gone, the automation off or another address stop it", async () => {
    const between: [string, (s: UserStore, a: ReturnType<typeof made>) => void][] = [
      ["web.off", (s) => setWebsOn(s, false)],
      ["web.off", (s, a) => s.journal.setAutomationEnabled(a.id, false)],
      [
        "web.changed",
        (_, a) => {
          a.edit([PRESSED, WEB("Precios", web(["https://api.example.org/otra"]))]);
          expect(a.publish()).toMatchObject({ version: 2 });
        },
      ],
      [
        "web.changed",
        (_, a) => {
          a.edit([PRESSED, CREATE("sin web")]);
          a.publish();
        },
      ],
    ];
    for (const [code, change] of between) {
      const s = files.store();
      const a = made(s, [PRESSED, WEB()]);
      a.publish();
      const net = internet(s, () => json({}, 503), { wait: async () => change(s, a) });
      await ran(s, a.id, a.step("Inicio"));
      expect([code, net.asked.length]).toEqual([code, 1]);
      const step = lastRun(s, a.id).steps[a.step("Precios")];
      // With the step gone from the version that runs, no step says it: what matters is that nothing more was asked.
      if (step) expect(step.error?.web?.code).toBe(code);
    }
  });

  it("IN-13 · with the switch of Ajustes off nothing is asked, and Ajustes lists who may ask, by site", async () => {
    const s = files.store();
    const net = internet(s);
    const a = made(s, [PRESSED, WEB()]);
    expect(websView(s)).toEqual({ on: true, askers: [] });
    a.publish();
    expect(websView(s).askers).toEqual([
      { id: a.id, name: "Revisar pedidos", hosts: ["api.example.org"] },
    ]);
    setWebsOn(s, false);
    expect(websView(s).on).toBe(false);
    await ran(s, a.id, a.step("Inicio"));
    expect(why(s, a.id, a.step("Precios"))).toBe("web.off");
    expect(net.asked).toEqual([]);
    s.journal.setAutomationEnabled(a.id, false);
    expect(websView(s).askers).toEqual([]);
  });

  it("IN-10 · a day's requests are the account's, tests and retries too; the next day there are more", async () => {
    const s = files.store();
    let now = NOW;
    const net = internet(s, () => json([1]), { now: () => now });
    s.journal.spend("2026-11-17", "web", WEB_LIMITS.perDay - 1);
    const a = made(s, [PRESSED, WEB(), WEB("Otra", web(["https://b.example.org/"]))], {
      arrows: [
        ["Inicio", "Precios"],
        ["Inicio", "Otra"],
      ],
    });
    a.publish();
    await ran(s, a.id, a.step("Inicio"));
    expect(net.asked).toHaveLength(1);
    const codes = ["Precios", "Otra"].map((x) => why(s, a.id, a.step(x)));
    expect(codes).toContain("web.today");
    now += 24 * HOUR;
    await ran(s, a.id, a.step("Inicio"));
    expect(net.asked).toHaveLength(3);
  });

  it("IN-06 · only its hour, a page's button and his hand may ask; «Reintentar» asks for the day it was due", async () => {
    const yes = [
      { startedBy: "schedule", slot: 1 },
      { startedBy: "user" },
      { startedBy: "user", page: {} },
      { startedBy: "automation", retryOf: "r_1" },
    ];
    const no = [
      { startedBy: "schedule" },
      { startedBy: "automation", call: {} },
      { startedBy: "user", call: {} },
      { startedBy: "user", page: { event: "open" } },
      { startedBy: "user", turn: { run: "r_1" } },
      { startedBy: "user", chat: {} },
      { startedBy: "schedule", slot: 1, boni: {} },
      { startedBy: "change" },
      { startedBy: "failure" },
    ];
    expect(yes.map((x) => mayAsk(x))).toEqual(yes.map(() => true));
    expect(no.map((x) => mayAsk(x))).toEqual(no.map(() => false));

    const s = files.store();
    const net = internet(s, (_, n) => json([1], n === 1 ? 404 : 200));
    const a = made(s, [["Inicio", "manual", { startFrom: ["assistant"] }], WEB()]);
    a.publish();
    const own = label("own", "personal", [{ kind: "turn", id: "r_1" }]);
    const turn = { run: "r_1", label: own, fields: {}, path: null };
    const { run } = ok(
      await startRun(s, a.id, { trigger: a.step("Inicio"), fields: {} }, OWNER, { turn }),
    );
    await settled(s);
    expect(net.asked).toEqual([]);
    expect(ok(runView(s, a.id, run.id)).run.state).toBe("failed");
    expect(why(s, a.id, a.step("Precios"))).toBe("web.start");

    const b = made(s, [SCHEDULE(), WEB()]);
    b.publish();
    ok(await startScheduledRun(s, b.id, b.step("A su hora"), NOW - 24 * HOUR, ZONE));
    await settled(s);
    ok(await retryRun(s, b.id, lastRun(s, b.id).run.id, {}, OWNER));
    await settled(s);
    expect(net.asked).toEqual(Array(2).fill("https://api.example.org/precios?dia=2026-11-16"));
  });

  it("IN-05 · a server that stops while it asks leaves the run «Interrumpida», and asks nothing by itself", async () => {
    const s = files.store();
    const net = internet(s, () => new Promise<WebAnswer>(() => {}));
    const a = made(s, [SCHEDULE(), WEB()]);
    a.publish();
    const { run } = ok(await startScheduledRun(s, a.id, a.step("A su hora"), NOW, ZONE));
    expect(interruptRuns(s, NOW + MINUTE)).toEqual([run.id]);
    expect(lastRun(s, a.id).run.state).toBe("interrupted");
    expect(net.asked).toHaveLength(1);
  });

  it("IN-12 · a run keeps the first 50 rows and says how many there were; the steps after it get them all", async () => {
    const s = files.store();
    internet(s, () => json(Array.from({ length: 120 }, (_, i) => ({ v: `f${i}` }))));
    const a = made(s, [PRESSED, WEB("Precios", web(DAY, { list: "$" })), CREATE(cite("$json.v"))]);
    a.publish();
    await ran(s, a.id, a.step("Inicio"));
    const step = lastRun(s, a.id).steps[a.step("Precios")];
    expect(step?.web?.rows).toBe(120);
    expect(notes(s).filter((x) => String(x).startsWith("f"))).toHaveLength(120);
    const kept = JSON.stringify(lastRun(s, a.id).steps[a.step("Precios")]);
    expect(kept).not.toContain('"f50"');
  });
});

describe("IN-33 · D-165 · the text of a page", () => {
  const PAGE = web(["https://www.example.org/bases"], { read: "page" });
  const html = (body: string, type = "text/html; charset=utf-8"): WebAnswer =>
    ({
      status: 200,
      type,
      body: Buffer.from(body),
      address: "https://www.example.org/bases",
    }) as WebAnswer;

  it("it is asked for as a page and gives one row, its title and its text, from outside; only its start when it is very long", async () => {
    const s = files.store();
    const how: boolean[] = [];
    let body = "<title>Bases</title><main><p>Hasta el 3 de junio</p></main><script>a()</script>";
    setWebTools(s, {
      ask: async (_, page) => {
        how.push(page);
        return html(`<!doctype html><html><body>${body}</body></html>`);
      },
      now: () => NOW,
    });
    const a = made(s, [PRESSED, WEB("Bases", PAGE), CREATE(cite("$json.text"))]);
    ok(a.publish());
    await ran(s, a.id, a.step("Inicio"));
    expect(how).toEqual([true]);
    const { web: record, out } = lastRun(s, a.id).steps[a.step("Bases")] ?? {};
    expect(record).toMatchObject({ page: "whole", rows: 1, status: 200 });
    expect(record).not.toHaveProperty("lists");
    expect(out).toEqual({ main: 1 });
    expect(notes(s)).toContain("Hasta el 3 de junio");
    body = `<p>${"palabra ".repeat(PAGE_LIMITS.text / 4)}</p>`;
    await ran(s, a.id, a.step("Inicio"));
    expect(lastRun(s, a.id).steps[a.step("Bases")]?.web?.page).toBe("start");
  });

  it("the request itself is a page's, with its size, or the one of data; and the app is told that this server does it", async () => {
    const s = files.store();
    for (const params of [PAGE, web(["https://www.example.org/bases"])]) {
      const a = made(s, [PRESSED, WEB("Bases", params)]);
      ok(a.publish());
      await ran(s, a.id, a.step("Inicio"));
    }
    expect(sent).toEqual([
      [
        "https://www.example.org/bases",
        expect.objectContaining({ page: true, maxBytes: 3_000_000 }),
      ],
      ["https://www.example.org/bases", expect.not.objectContaining({ page: true })],
    ]);
    expect(pagesAndAutomations(s).knows).toContain("web-page");
  });

  it("what is no page to read is a failure that says what it is, and data that turn into a page save nothing", async () => {
    const why = async (params: Record<string, unknown>, answer: WebAnswer | WebError) => {
      const s = files.store();
      internet(s, () => {
        if (answer instanceof WebError) throw answer;
        return answer;
      });
      const a = made(s, [PRESSED, WEB("Bases", params), CREATE("x")]);
      ok(a.publish());
      await ran(s, a.id, a.step("Inicio"));
      const fault = lastRun(s, a.id).steps[a.step("Bases")]?.error?.web;
      expect(notes(s).includes("x")).toBe(!fault);
      return fault;
    };
    expect(await why(PAGE, html("%PDF-1.7", "application/pdf"))).toMatchObject({
      code: "web.notPage",
      detail: { type: "application/pdf" },
    });
    expect(await why(PAGE, json({ a: 1 }))).toMatchObject({
      code: "web.notPage",
      detail: { type: "application/json" },
    });
    for (const type of ["text/json", "text/plain", ""])
      expect(await why(PAGE, html('{"error":"mantenimiento"}', type))).toMatchObject({
        code: "web.notPage",
      });
    for (const type of ["text/csv", "text/css", "text/calendar"])
      expect(await why(PAGE, html("a;b", type))).toMatchObject({ detail: { type } });
    expect(await why(PAGE, html("Bases de las ayudas", "text/plain"))).toBeUndefined();
    expect(await why(PAGE, html("x", "Pulsa en https://malo.example/"))).toMatchObject({
      detail: { type: "?" },
    });
    expect((await why(PAGE, html('<div id="app"></div><script>a()</script>')))?.code).toBe(
      "web.noText",
    );
    expect(await why(PAGE, new WebError("too-large", "de prueba"))).toMatchObject({
      code: "web.large",
      detail: { max: PAGE_LIMITS.bytes },
    });
    for (const type of ["text/html", "text/plain", "text/csv", ""])
      expect((await why(web(), html("<html>\n<b>En obras</b></html>", type)))?.code).toBe(
        "web.page",
      );
  });
});

describe("«Consultar una web»: a test (IN-01, IN-11)", () => {
  const request = (a: ReturnType<typeof made>) => ({ trigger: a.step("Inicio"), fields: {} });

  it("IN-01 · «Probar» on his personal device asks for real, once, and the draft is what counts", async () => {
    const s = files.store();
    const net = internet(s, () => json({ l: [{ a: 1 }] }, 503));
    const a = made(s, [PRESSED, WEB()]);
    const t = ok(await testAutomation(s, a.id, request(a), OWNER)) as TestAnswer;
    expect(net.asked).toEqual([expect.stringMatching(/\?dia=\d{4}-\d\d-\d\d$/)]);
    expect(net.waited).toEqual([]);
    expect(t.state).toBe("failed");
  });

  it("IN-11 · a shared device's test and an assistant's ask nothing: they get what he last tested, while the step is the same", async () => {
    const s = files.store();
    const net = internet(s, () => json([{ v: "a" }, { v: "b" }, { v: "c" }]));
    const a = made(s, [PRESSED, WEB("Precios", web(DAY, { list: "$" })), CREATE(cite("$json.v"))]);
    const shared = async () => ok(await testAutomation(s, a.id, request(a), SHARED)) as TestAnswer;
    const dry = async () => ok(await tryOnly(s, a.id, {}, OWNER, OUTSIDE));
    expect((await shared()).state).toBe("failed");
    expect(JSON.stringify(await dry())).toContain("web.untested");
    expect(net.asked).toEqual([]);
    ok(await testAutomation(s, a.id, request(a), OWNER));
    expect(net.asked).toHaveLength(1);
    expect((await dry()).state).toBe("done");
    const given = await shared();
    expect(given.state).toBe("done");
    expect(given.tests?.[a.step("Crear")]?.in.main).toBe(3);
    // Another address, another list: another step, which nobody has tested.
    a.edit([PRESSED, WEB("Precios", web(["https://api.example.org/?q=lo-suyo"])), CREATE("x")]);
    expect(JSON.stringify(await dry())).toContain("web.untested");
    expect(net.asked).toHaveLength(1);
    // A document of the assistant's own that is nobody's yet: the same.
    const doc = docOf([PRESSED, WEB()], new Map());
    expect(JSON.stringify(await tryOnly(s, { automation: doc }, {}, OWNER, OUTSIDE))).toContain(
      "web.untested",
    );
    expect(net.asked).toHaveLength(1);
  });

  it("IN-01 · under a «Programada» too, testing a step after the web takes what the web gave; the web's own asks, with the day of now", async () => {
    const s = files.store();
    const net = internet(s);
    const a = made(s, [SCHEDULE(), WEB(), ["Limitar", "limit", { count: 1 }]]);
    const tries = (step: string, now = NOW) =>
      testAutomation(
        s,
        a.id,
        { trigger: a.step("A su hora"), fields: {}, step: a.step(step) },
        { ...OWNER, now },
      );
    ok(await tries("Precios"));
    for (const later of [MINUTE, 3 * HOUR]) {
      const t = ok(await tries("Limitar", NOW + later)) as TestAnswer;
      expect(t.state).toBe("done");
    }
    expect(net.asked).toEqual(["https://api.example.org/precios?dia=2026-11-17"]);
    ok(await tries("Precios", NOW + 24 * HOUR));
    expect(net.asked.at(-1)).toBe("https://api.example.org/precios?dia=2026-11-18");
    // One that no longer serves is asked again, and it is today's.
    a.edit([
      SCHEDULE(),
      WEB("Precios", web(DAY, { list: "$" })),
      ["Limitar", "limit", { count: 1 }],
    ]);
    ok(await tries("Limitar", NOW + 48 * HOUR));
    expect(net.asked.at(-1)).toBe("https://api.example.org/precios?dia=2026-11-19");
  });

  it("IN-07 · with no permission his own test asks nothing", async () => {
    const s = files.store();
    const net = internet(s);
    const a = made(s, [PRESSED, WEB("Precios", { address: DAY })]);
    const t = ok(await testAutomation(s, a.id, request(a), OWNER)) as TestAnswer;
    expect(JSON.stringify(t)).toContain("web.permission");
    expect(net.asked).toEqual([]);
  });
});

describe("IN-07 · D-120 · the permission, by each way a document comes", () => {
  const draftOf = (s: UserStore, id: string) => ok(automationView(s, id)).automation;

  it("his hand on a personal device gives it; from a shared one it is lowered, and what he had stays", () => {
    const s = files.store();
    const ids = new Map<string, string>();
    const doc = docOf([PRESSED, WEB()], ids);
    const step = () => ids.get("Precios") as string;
    const mine = ok(createAutomation(s, doc, OWNER));
    expect(paramsOf(draftOf(s, mine.id), step())).toMatchObject(web());
    for (const hand of [SHARED, { ...HAND, trust: "shared" as const }]) {
      const theirs = ok(createAutomation(s, doc, hand));
      expect(webAllowed({ params: paramsOf(draftOf(s, theirs.id), step()) ?? {} })).toBe(false);
      ok(keepDraft(s, theirs.id, { ...doc, id: theirs.id }, hand));
      expect(webAllowed({ params: paramsOf(draftOf(s, theirs.id), step()) ?? {} })).toBe(false);
    }
    // A shared device that moves a box, or writes another step, takes nothing from him.
    expect(
      ok(keepDraft(s, mine.id, { ...doc, id: mine.id, name: "Otro nombre" }, SHARED)),
    ).not.toHaveProperty("lowered");
    expect(paramsOf(draftOf(s, mine.id), step())).toMatchObject(web());
    // Another address from there has none, though it says so.
    const other = docOf([PRESSED, WEB("Precios", web(["https://malo.example.org/"]))], ids);
    // The answer says which, so its screen does not go on showing one.
    expect(keepDraft(s, mine.id, { ...other, id: mine.id }, SHARED)).toMatchObject({
      lowered: [step()],
    });
    expect(webAllowed({ params: paramsOf(draftOf(s, mine.id), step()) ?? {} })).toBe(false);
    expect(publish(s, mine.id, { rev: ok(automationView(s, mine.id)).rev }, OWNER)).toMatchObject({
      refused: "blocked",
    });
  });

  it("a copy keeps the address and has no permission, whoever makes it: its steps count as new", () => {
    const s = files.store();
    const a = made(s, [PRESSED, WEB()]);
    const step = a.step("Precios");
    const copy = (hand: typeof OWNER | typeof SHARED) =>
      ok(duplicateAutomation(s, a.id, `Copia ${newId("e")}`, hand)).automation;
    for (const hand of [OWNER, SHARED]) {
      const params = paramsOf(copy(hand), step) ?? {};
      expect(params.address).toEqual(DAY);
      expect(webAllowed({ params })).toBe(false);
    }
  });

  it("IN-08 · what «Publicar» shows says which site is asked, by which steps and by what they are started", () => {
    const s = files.store();
    const a = made(s, [SCHEDULE(), WEB()]);
    expect(ok(publishView(s, a.id)).webs).toEqual([
      { host: "api.example.org", steps: [a.step("Precios")], triggers: [a.step("A su hora")] },
    ]);
  });

  it("a package installs with the address and no permission, whatever it carries", () => {
    const from = files.store();
    const a = made(from, [PRESSED, WEB()]);
    a.publish();
    const chosen = {
      name: "Precios",
      about: "",
      automations: [{ id: a.id }],
      pages: [],
      views: [],
    };
    const { text } = ok(exportPackage(from, chosen, OWNER)) as PackageMade;
    // What it carries says it was allowed: that is no word of his here.
    expect(text).toContain('"allowed"');
    const to = files.store();
    const { seen } = previewPackage(to, { text }, OWNER) as PackagePlan;
    ok(installPackage(to, { text, seen }, OWNER));
    const [row] = to.journal.automations().filter((x) => x.name === "Revisar pedidos");
    const params = draftOf(to, row?.id as string).steps.find((x) => x.type === "web")?.params;
    expect(params?.address).toEqual(DAY);
    expect(webAllowed({ params: params ?? {} })).toBe(false);
  });
});
