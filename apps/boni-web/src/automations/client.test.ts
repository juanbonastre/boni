/** What the editor asks the server, as the apps' allowed paths see it (paths.cjs, Net.kt). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAsk, parseDecisions } from "../core/agent.ts";
import { ApiError, OfflineError, TimeoutError } from "../core/api.ts";
import { requestTimeout } from "../host.ts";
import {
  ASK_AGAIN,
  automationsClient,
  conversionListOf,
  PREVIEW_QUERY_CHARS,
  previewFits,
  runAsksOf,
  TEST_GONE,
} from "./client.ts";

/**
 * The paths the desktop app and Android let through, read out of their own files (`API_PATH` in paths.cjs and in
 * Net.kt), so a change in either is a change here: never a copy that could drift.
 */
const APPS = join(import.meta.dirname, "..", "..", "..");
const desktop = (() => {
  const src = readFileSync(join(APPS, "boni-desktop", "paths.cjs"), "utf8");
  const m = /const API_PATH =\s*\/(.+)\/;/.exec(src);
  if (!m?.[1]) throw new Error("paths.cjs: no API_PATH");
  return new RegExp(m[1]);
})();
const android = (() => {
  const src = readFileSync(
    join(
      APPS,
      "boni-android",
      "app",
      "src",
      "main",
      "java",
      ..."io/github/juanbonastre".split("/"),
      "boni",
      "Net.kt",
    ),
    "utf8",
  );
  const m = /API_PATH =\s*Regex\("(.+)"\)/.exec(src);
  if (!m?.[1]) throw new Error("Net.kt: no API_PATH");
  return new RegExp(m[1].replaceAll("\\\\", "\\"));
})();
/** What both apps let through: their pattern, and no `..` anywhere. */
const allowed = (p: string) => desktop.test(p) && android.test(p) && !p.includes("..");

describe("what the installed apps let through", () => {
  it("D-170 · every part of the server the app calls is let through by the desktop app and by Android: one left out works in the browser and says «sin conexión» in them", () => {
    const calls = readFileSync(join(import.meta.dirname, "..", "core", "agent.ts"), "utf8");
    const areas = new Set([...calls.matchAll(/"(api\/[a-z0-9-]+)/g)].map((m) => m[1] as string));
    expect(areas.size).toBeGreaterThan(5);
    // Not let through yet: what is shared between accounts (D-139) is seen in the browser alone.
    const BROWSER = ["api/shared", "api/shares"];
    expect([...areas].filter((a) => !allowed(a)).sort()).toEqual(BROWSER);
  });
});

describe("the line under an expression asked of the server", () => {
  it("AU-23 · any expression goes in a path the apps let through, and the server reads it back as it was typed", async () => {
    const asked: string[] = [];
    const client = automationsClient({
      automations: async (_method: string, path: string) => {
        asked.push(`api/agent/automations/${path}`);
        return { state: "value", value: 1, row: 0, of: 1 };
      },
    } as never);
    const typed = [
      "{{ $json.importe * 2 }}",
      "{{ [...$input.all()].map((p) => p.nota ?? '—').join(', ') }}",
      "Total: {{ $json.a + $json.b }} € (sin IVA) ~ ¡ya! ...",
    ];
    for (const expr of typed) {
      await client.preview("a_01kx3m9q2a7v", {
        step: "s_01kx3doblar",
        param: "fields.0.value",
        row: 41,
        expr,
      });
      const p = asked.at(-1) as string;
      expect(allowed(p), p).toBe(true);
      const q = new URLSearchParams(p.split("?")[1]);
      expect(q.get("expr")).toBe(expr);
      expect([q.get("step"), q.get("param"), q.get("row")]).toEqual([
        "s_01kx3doblar",
        "fields.0.value",
        "41",
      ]);
    }
  });
  it("AU-23 · both apps' patterns are read and are the same: a path outside them is refused by both", () => {
    expect(desktop.source).toBe(android.source);
    expect(allowed("api/agent/automations/a_01/test/preview?expr=%7B%7B")).toBe(true);
    expect(allowed("api/agent/automations/a_01/test/preview?expr={{")).toBe(false);
    expect(allowed("api/agent/../../etc")).toBe(false);
  });
  it("AU-23 · an expression within its 2,000 characters that would not fit a request once escaped is not asked", () => {
    expect(previewFits(`{{ ${"$json.a + ".repeat(180)}1 }}`)).toBe(true);
    // 2,000 characters of three bytes each: about 18 KB once escaped.
    const wide = `{{ '${"—".repeat(1990)}' }}`;
    expect(wide.length).toBeLessThanOrEqual(2000);
    expect(previewFits(wide)).toBe(false);
    expect(PREVIEW_QUERY_CHARS).toBeLessThan(16 * 1024);
  });
});

describe("«Probar» of one that takes long (task 347)", () => {
  const done = { state: "done", ms: 40_000, ran: ["s_01"], tests: {} };
  const running = { state: "running", test: "7b1f" };
  const request = { trigger: "s_01", fields: {} };
  /** A client whose answers come in this order, an error thrown; and what it asked. */
  const answering = (answers: unknown[]) => {
    const asked: string[] = [];
    const client = automationsClient({
      automations: async (method: string, path: string, body?: { later?: boolean }) => {
        asked.push(`${method} api/agent/automations/${path}${body?.later ? " later" : ""}`);
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    } as never);
    return { asked, client };
  };
  afterEach(() => vi.useRealTimers());

  it("AU-64 · it is asked for by its id until it ends, through the paths the apps let by; an older server's whole answer is taken as it is", async () => {
    const { asked, client } = answering([running, running, done]);
    expect(await client.test("a_01", request)).toMatchObject({ state: "done", ms: 40_000 });
    const question = "GET api/agent/automations/a_01/test?test=7b1f";
    expect(asked).toEqual(["POST api/agent/automations/a_01/test later", question, question]);
    expect(allowed(question.slice(4))).toBe(true);
    const old = answering([done]);
    expect(await old.client.test("a_01", request)).toMatchObject({ state: "done" });
    expect(old.asked).toHaveLength(1);
  });

  it("AU-64 · a connection lost meanwhile is only that question: it is asked again, and given up after about a minute without one; a refusal is said at once", async () => {
    vi.useFakeTimers();
    const off = () => new OfflineError("sin red");
    const back = answering([running, off(), new TimeoutError(30), running, off(), done]);
    const answer = back.client.test("a_01", request);
    await vi.runAllTimersAsync();
    expect(await answer).toMatchObject({ state: "done" });
    const never = answering([running, ...Array.from({ length: 9 }, off)]);
    const lost = never.client.test("a_01", request).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(await lost).toBeInstanceOf(OfflineError);
    expect(never.asked).toHaveLength(2 + ASK_AGAIN.length);
    const gone = answering([running, new ApiError(404, "not-found", "")]);
    await expect(gone.client.test("a_01", request)).rejects.toMatchObject({
      status: 404,
      code: TEST_GONE,
    });
    // The first request lost: nobody knows whether it runs, so it is said, never sent twice.
    const first = answering([off()]);
    await expect(first.client.test("a_01", request)).rejects.toBeInstanceOf(OfflineError);
    expect(first.asked).toHaveLength(1);
  });

  it("AU-64 · nobody asks for the test of an automation he has left", async () => {
    const { asked, client } = answering([running, running, done]);
    let here = 2;
    expect(await client.test("a_01", request, () => here-- > 1)).toBeNull();
    expect(asked).toHaveLength(2);
    // Left while the last question waited: its answer is nobody's either.
    const last = answering([running, done]);
    expect(await last.client.test("a_01", request, () => last.asked.length < 2)).toBeNull();
  });
});

describe("«Publicar», the versions, the switch and «Ejecutar» asked of the server", () => {
  it("AU-95 · AU-96 · AU-194 · AU-97 · each path the editor asks goes through both apps' allowed paths", async () => {
    const asked: string[] = [];
    const client = automationsClient({
      automations: async (method: string, path: string) => {
        asked.push(`${method} api/agent/automations/${path}`);
        if (path.endsWith("/versions/1")) return { automation: {} };
        return {};
      },
    } as never);
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6k9p";
    await client.publishView(id);
    await client.publishView(id, 2);
    await client.publish(id, { rev: 4 });
    await client.versions(id);
    await client.version(id, 1);
    await client.setEnabled(id, false);
    await client.run(id, { trigger: "s_01jinicio", fields: {} });
    expect(asked).toEqual([
      `GET api/agent/automations/${id}/publish`,
      `GET api/agent/automations/${id}/publish?version=2`,
      `POST api/agent/automations/${id}/publish`,
      `GET api/agent/automations/${id}/versions`,
      `GET api/agent/automations/${id}/versions/1`,
      `PUT api/agent/automations/${id}/enabled`,
      `POST api/agent/automations/${id}/run`,
    ]);
    for (const p of asked) expect(allowed(p.split(" ")[1] as string), p).toBe(true);
  });

  it("AU-141 · AU-39 · a change and a code are asked of one route, which both apps let through and wait minutes for; what the server refuses comes with why", async () => {
    const asked: [string, unknown][] = [];
    let answer: unknown = { automation: { name: "Una" }, outside: ["correo"] };
    const client = automationsClient({
      automations: async (_: string, path: string, body: unknown) => {
        asked.push([`api/agent/automations/${path}`, body]);
        return answer;
      },
    } as never);
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6k9p";
    expect(await client.askChange(id, { rev: 3, text: "añade un aviso" })).toEqual({
      automation: { name: "Una" },
      outside: ["correo"],
    });
    answer = { source: "return [];" };
    expect(
      await client.askCode(id, { rev: 3, text: "cuenta", step: "s_1", param: "text" }),
    ).toEqual({ source: "return [];" });
    expect(asked.map(([, body]) => body)).toEqual([
      { what: "change", rev: 3, text: "añade un aviso" },
      { what: "code", rev: 3, text: "cuenta", step: "s_1", param: "text" },
    ]);
    for (const [p] of asked) {
      expect(allowed(p), p).toBe(true);
      expect(requestTimeout(p), p).toBe(180_000);
    }
    answer = { refused: "cannot", why: "no hay correo" };
    expect(await client.askChange(id, { rev: 3, text: "x" })).toEqual({
      refused: "cannot",
      names: [],
      why: "no hay correo",
    });
  });

  it("AU-98 · AU-192 · a version comes with the names its code kept, and none from a server before them", async () => {
    const names = { s_01jcodigo: { Gastos: "c_gastos" } };
    let with_ = true;
    const client = automationsClient({
      automations: async () =>
        with_ ? { automation: { name: "Una" }, names } : { automation: { name: "Una" } },
    } as never);
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6k9p";
    expect(await client.version(id, 3)).toEqual({ automation: { name: "Una" }, names });
    with_ = false;
    expect((await client.version(id, 3)).names).toEqual({});
  });

  it("AU-191 · «Eliminadas» is the list's own read with `deleted=1`, which both apps let through", () => {
    expect(allowed("api/data/types/t_sys_flujos/rows?deleted=1")).toBe(true);
  });
});

describe("«Ejecuciones» asked of the server", () => {
  it("AU-99 · AU-100 · AU-18 · AU-93 · each path goes through both apps' allowed paths, a run's id escaped", async () => {
    const asked: string[] = [];
    const client = automationsClient({
      automations: async (method: string, path: string) => {
        asked.push(`${method} api/agent/automations/${path}`);
        return {};
      },
    } as never);
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6k9p";
    const run = "r_01jx8x0t2v4x6z8b0d2f4h6k9q";
    await client.runs(id, { filter: "failed", before: run });
    await client.runView(id, run);
    await client.runRows(id, run, { step: "s_01jbuscar", side: "out", name: "main", offset: 50 });
    await client.retry(id, run, true);
    await client.undoRun(id, run);
    await client.pin(id, "s_01jbuscar");
    await client.unpin(id, "s_01jbuscar");
    await client.pinFromRun(id, run);
    const at = `api/agent/automations/${id}`;
    expect(asked.map((a) => a.split("?")[0])).toEqual([
      `GET ${at}/runs`,
      `GET ${at}/runs/${run}`,
      `GET ${at}/runs/${run}/rows`,
      `POST ${at}/runs/${run}/retry`,
      `POST ${at}/runs/${run}/undo`,
      `PUT ${at}/pins/s_01jbuscar`,
      `DELETE ${at}/pins/s_01jbuscar`,
      `POST ${at}/runs/${run}/pin`,
    ]);
    for (const p of asked) expect(allowed(p.split(" ")[1] as string), p).toBe(true);
    expect(new URLSearchParams(asked[0]?.split("?")[1]).get("filter")).toBe("failed");
  });
  it("AU-100 · AU-111 · «Reintentar» pressed again after its answer was lost sends the same word, so the server gives the run it started (task 263)", async () => {
    const sent: Record<string, unknown>[] = [];
    let lost = true;
    const client = automationsClient({
      automations: async (_method: string, _path: string, body: Record<string, unknown>) => {
        sent.push(body);
        if (lost) throw new Error("offline");
        return { run: { id: "r_02", state: "running" } };
      },
    } as never);
    await expect(client.retry("a_01", "r_01", true)).rejects.toThrow();
    lost = false;
    expect(await client.retry("a_01", "r_01", true)).toMatchObject({ run: { id: "r_02" } });
    // Answered: pressed again, it is another run; and without undoing it is not the same thing.
    await client.retry("a_01", "r_01", true);
    await client.retry("a_01", "r_01", false);
    expect(sent.map((x) => x.undo)).toEqual([true, true, true, undefined]);
    const words = sent.map((x) => x.once);
    expect(words[0]).toEqual(expect.any(String));
    expect(words[1]).toBe(words[0]);
    expect(new Set(words).size).toBe(3);
  });
  it("AU-203 · AU-134 · «Cancelar la espera» asks the undo's path to stop only, and a server of before offers neither that nor a called one's page", async () => {
    const asked: unknown[] = [];
    let view: Record<string, unknown> = { canStop: true, opens: "p_1", mayOpen: true };
    const client = automationsClient({
      automations: async (...x: unknown[]) => {
        asked.push(x);
        return x[0] === "GET" ? view : { refused: "not-waiting" };
      },
    } as never);
    expect(await client.runView("a_01", "r_01")).toMatchObject(view);
    expect(await client.stopWaiting("a_01", "r_01")).toEqual({ refused: "not-waiting" });
    expect(asked[1]).toEqual(["POST", "a_01/runs/r_01/undo", { wait: true }]);
    view = {};
    expect(await client.runView("a_01", "r_01")).toMatchObject({
      canStop: false,
      opens: null,
      mayOpen: false,
    });
  });
  it("AU-247 · a waiting run's question is answered by its own path, which both apps let through: one question a call, «Sin respuesta» with no answer, and what the server sends of the run's questions is read with nothing invented", async () => {
    const asked: { path: string; body: unknown }[] = [];
    const client = automationsClient({
      automations: async (method: string, path: string, body?: unknown) => {
        asked.push({ path: `${method} api/agent/automations/${path}`, body });
        return asked.length === 1 ? { run: "r_01jx8x0t2v4x6z8b0d2f4h6k9q" } : { gone: true };
      },
    } as never);
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6k9p";
    const run = "r_01jx8x0t2v4x6z8b0d2f4h6k9q";
    expect(
      await client.answerRun(id, run, { step: "s_01jpreguntar", i: 2 }, { yes: true }),
    ).toEqual({
      run,
    });
    expect(await client.answerRun(id, run, { step: "s_01jpreguntar", i: 0 }, null)).toEqual({
      gone: true,
    });
    expect(asked.map((a) => a.path)).toEqual([
      `POST api/agent/automations/${id}/runs/${run}/answer`,
      `POST api/agent/automations/${id}/runs/${run}/answer`,
    ]);
    expect(asked.map((a) => a.body)).toEqual([
      { step: "s_01jpreguntar", i: 2, answer: { yes: true } },
      { step: "s_01jpreguntar", i: 0 },
    ]);
    for (const a of asked) expect(allowed(a.path.split(" ")[1] as string), a.path).toBe(true);
    // What the run's view brings of its questions: a list of options as values or texts, and nothing that is not one.
    expect(
      runAsksOf([
        {
          step: "s_01jpreguntar",
          answer: "one",
          until: 1_800_000_000_000,
          mayAnswer: true,
          questions: [
            { text: "¿Cuál?", options: [{ value: "A" }, "B", 3], answered: false },
            { text: "¿Y esta?", answered: true },
            { options: [] },
          ],
        },
        { step: "s_x", answer: "draw" },
        "nada",
      ]),
    ).toEqual([
      {
        step: "s_01jpreguntar",
        answer: "one",
        until: 1_800_000_000_000,
        mayAnswer: true,
        questions: [
          { text: "¿Cuál?", options: ["A", "B"], answered: false },
          { text: "¿Y esta?", options: [], answered: true },
        ],
      },
    ]);
    // Without its word the server's `mayAnswer`, the controls are not there: never answered by default.
    expect(runAsksOf([{ step: "s_p", answer: "text", questions: [] }])[0]?.mayAnswer).toBe(false);
  });

  it("AU-222 · a «Preguntar» takes a number or a day too; in its chat its card has only its own controls", () => {
    for (const answer of ["number", "date"])
      expect(runAsksOf([{ step: "s_p", answer, until: 1, questions: [] }])[0]?.answer).toBe(answer);
    const ask = (closed: unknown) =>
      parseAsk({
        kind: "ask",
        id: "s_01jpreguntar:0",
        control: "number",
        prompt: { t: "v", value: "¿Cuántos?" },
        closed,
      });
    expect(ask(true)?.closed).toBe(true);
    // Anything but `true` is not closed: the ways out stay.
    expect(ask("yes")?.closed).toBeUndefined();
    expect(ask(undefined)).not.toHaveProperty("closed");
  });

  it("AU-222 · «Una fila de…» shows each row by its title, never its id; «Un archivo» is a question of its own kind", () => {
    const [row] = runAsksOf([
      {
        step: "s_p",
        answer: "row",
        until: 1,
        mayAnswer: true,
        questions: [
          {
            text: "¿Cuál?",
            options: [
              { value: "o_01jpedidouno", text: "Pedido de ejemplo" },
              { value: "o_01jpedidodos", text: "" },
            ],
            answered: false,
          },
        ],
      },
    ]);
    expect(row?.answer).toBe("row");
    expect(row?.questions[0]?.options).toEqual(["Pedido de ejemplo", ""]);
    expect(runAsksOf([{ step: "s_p", answer: "file", until: 1, questions: [] }])[0]?.answer).toBe(
      "file",
    );
  });
});

describe("a flow off because it cannot be converted (AU-150)", () => {
  it("AU-150 · the conversion's list reads each flow's reasons, and one that is not off has none", () => {
    const list = conversionListOf({
      closed: null,
      items: [
        {
          id: "arreglar-pedido-a1b2c3",
          name: "Arreglar pedido",
          state: "kept",
          at: 1,
          changes: [],
          skipped: 0,
          off: [{ what: "tool:entities.update", reason: "noCollection" }, { what: 3 }],
        },
        { id: "contar-pedidos-d4e5f6", name: "Contar", state: "converted", at: 1, changes: [] },
      ],
    });
    expect(list.items.map((x) => x.off)).toEqual([
      [{ what: "tool:entities.update", reason: "noCollection" }],
      null,
    ]);
  });
});

describe("his answers to a cell (AU-209, AU-210)", () => {
  const cell = { step: "s_uno", collection: "tareas", action: "create" };
  const answering = (r: unknown) => automationsClient({ automations: async () => r } as never);

  it("AU-209 · «Deshacer» only with a server that says what takes the answer back: up to 0.8.133 none does", async () => {
    const learn = (r: unknown) => answering(r).learn("a_uno", "decline", cell as never);
    expect(await learn({ done: true, undo: "undecline" })).toEqual({
      done: true,
      undo: "undecline",
    });
    expect(await learn({ done: true })).toEqual({ done: true, undo: null });
    expect(await learn({ done: true, undo: "yes" })).toEqual({ done: true, undo: null });
  });

  it("AU-209 · the decisions of a server of before have no cells, and a cell that cannot be read is left out", () => {
    expect(parseDecisions({ areas: [], learning: true })).toMatchObject({
      cells: [],
      mayDecide: false,
    });
    const read = { automation: "a_uno", ...cell, mode: "ask", decided: 6, right: 5 };
    const { cells } = parseDecisions({
      cells: [read, { ...read, step: 3 }, null],
      mayDecide: true,
    });
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({ step: "s_uno", decided: 6, right: 5, undo: null });
  });
});
