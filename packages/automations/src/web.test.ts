import { masker } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { type AiPort, PAGE_TEXT_CHARS, READER_TEXT_CHARS, type ReaderCall } from "./ai.ts";
import { cite, sketch } from "./automation.test-util.ts";
import type { Automation, Step } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import type { Cell } from "./rows.ts";
import { clock, outOf, start } from "./run.test-util.ts";
import { canRun, validate } from "./validate.ts";
import { stopsRun } from "./versions.ts";
import {
  aboveWeb,
  addressFault,
  composeAddress,
  listsIn,
  pathKeys,
  pathText,
  readAnswer,
  readWith,
  WEB_LIMITS,
  WebFault,
  type WebPart,
  type WebPort,
  webAllowed,
  webHost,
  webPrint,
  webRows,
  webSites,
  websFrom,
  withoutKey,
} from "./web.ts";
import { lowerWebs, lowerYes } from "./writes.ts";

// «Consultar una web» in the core (docs/internet.md §4, F20a): the address, its permission, where the step may be, what an
// answer becomes and in what order a run asks. The request itself is @boni/net's and the server's.

const URL_: WebPart[] = ["https://api.example.org/precios?dia=", { day: "today", as: "iso" }];
const allowed = (parts: WebPart[] = URL_): Record<string, ParamValue> => ({
  address: parts as ParamValue,
  allowed: webPrint(parts),
});
const RULES = { rules: [{ key: "r_dia", every: "day", at: "07:00" }] };
const KNOWS = { collection: () => undefined, web: true };
const problems = (a: Automation) =>
  validate(a, KNOWS).flatMap((p) =>
    p.severity === "error" ? [`${a.steps.find((s) => s.id === p.step)?.name}:${p.code}`] : [],
  );
const bytes = (s: string) => new TextEncoder().encode(s);
const json = (v: unknown) => readAnswer("application/json", bytes(JSON.stringify(v)));
const failure = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof WebFault) return e.web;
    throw e;
  }
  return null;
};

describe("IN-02 · IN-03 · the address", () => {
  it("only its days change: today, yesterday or tomorrow, in one of three forms, also over a year's end", () => {
    const parts: WebPart[] = [
      "https://a.example.org/",
      { day: "yesterday", as: "digits" },
      "/",
      { day: "today", as: "slashes" },
      "?hasta=",
      { day: "tomorrow", as: "iso" },
    ];
    expect(composeAddress(parts, "2026-12-31")).toBe(
      "https://a.example.org/20261230/31/12/2026?hasta=2027-01-01",
    );
    expect(composeAddress(parts, "2028-02-29")).toBe(
      "https://a.example.org/20280228/29/02/2028?hasta=2028-03-01",
    );
  });

  it("no day in the name of the site, and a text that looks like a day or an expression is only text", () => {
    const day = { day: "today", as: "digits" } as const;
    expect(addressFault(["https://", day, ".example.org/"])).toBe("day");
    expect(addressFault(["https://a", day, ".example.org/"])).toBe("day");
    expect(addressFault([day, "https://a.example.org/"])).toBe("shape");
    expect(addressFault(["https://a.example.org", day])).toBe("day");
    expect(addressFault(["https://a.example.org?d=", day])).toBeNull();
    expect(addressFault(["https://a.example.org/{{ $json.x }}"])).toBe("shape");
    expect(addressFault([])).toBe("none");
    expect(composeAddress(['https://a.example.org/{"day":"today"}'], "2026-12-30")).toBe(
      'https://a.example.org/{"day":"today"}',
    );
  });

  it("AU-169 · an expression, a number or another piece is no address, at any depth, and cannot be published: what is worked out is never a destination", () => {
    for (const address of [
      cite("$json.url"),
      "https://api.example.org/",
      ["https://api.example.org/", cite("$json.x")],
      ["https://api.example.org/", { day: cite("$json.x"), as: "iso" }],
      ["https://api.example.org/", { day: "today", as: "iso", more: "x" }],
      ["https://api.example.org/", 7],
    ] as ParamValue[]) {
      const a = sketch()
        .step("Hora", "schedule", RULES)
        .step("Web", "web", { address, allowed: JSON.stringify(address) })
        .arrow("Hora", "Web")
        .build();
      expect(problems(a).length).toBeGreaterThan(0);
      expect(canRun(validate(a, KNOWS))).toBe(false);
      expect(webAllowed(a.steps[1] as Step)).toBe(false);
    }
  });
});

describe("IN-07 · D-120 · the permission is of one address", () => {
  const step = (params: Record<string, ParamValue>) => ({ params });
  it("another address, another day or another form of it has none", () => {
    expect(webAllowed(step(allowed()))).toBe(true);
    for (const parts of [
      ["https://api.example.org/precios?dia="],
      ["https://api.example.org/precios?dia=", { day: "yesterday", as: "iso" }],
      ["https://api.example.org/precios?dia=", { day: "today", as: "digits" }],
      ["https://api.example.org/precios?dia=", { day: "today", as: "iso" }, "&x=1"],
      ["https://api.example.net/precios?dia=", { day: "today", as: "iso" }],
    ] as WebPart[][])
      expect(webAllowed(step({ ...allowed(), address: parts as ParamValue }))).toBe(false);
    expect(webAllowed(step({ address: URL_ as ParamValue, allowed: true }))).toBe(false);
  });

  const doc = (params: Record<string, ParamValue>, rules: ParamValue = RULES.rules) =>
    sketch(3)
      .step("Hora", "schedule", { rules })
      .step("Web", "web", params)
      .arrow("Hora", "Web")
      .build();
  const web = (a: Automation) => a.steps.find((s) => s.name === "Web")?.params;

  it("written by a model it comes with no address nor permission; from a package or a template, with its address only", () => {
    expect(web(lowerYes(doc(allowed())))).toEqual({});
    expect(web(lowerYes(doc(allowed()), undefined, { shown: true }))).toEqual({ address: URL_ });
    expect(web(lowerWebs(doc(allowed())))).toEqual({ address: URL_ });
  });

  it("the one he had stays while it comes as it was; with another hour, address or list it is lowered", () => {
    const mine = doc(allowed());
    expect(web(lowerYes(structuredClone(mine), mine))).toEqual(allowed());
    expect(web(lowerWebs(structuredClone(mine), mine))).toEqual(allowed());
    const later = doc(allowed(), [{ key: "r_dia", every: "day", at: "08:00" }]);
    expect(web(lowerYes(later, mine))).toEqual({});
    const other = allowed(["https://api.example.org/?q=lo-suyo"]);
    expect(web(lowerYes(doc(other), mine))).toEqual({});
    expect(web(lowerYes(doc({ ...allowed(), list: "$/x" }), mine))).toEqual({ list: "$/x" });
    expect(web(lowerYes(doc({ ...allowed(), read: "page" }), mine))).toEqual({ read: "page" });
    // Another step with the same address is not the one he allowed.
    const copied = structuredClone(mine);
    copied.steps.push({ ...(copied.steps[1] as Step), id: "s_copia", name: "Web 2" });
    copied.arrows.push({
      from: { step: copied.steps[0]?.id as string, output: "main" },
      to: { step: "s_copia", input: "main" },
    });
    expect(lowerYes(copied, mine).steps[2]?.params).toEqual({});
  });
});

describe("IN-35 · D-183 · the permission is of the address and of its key", () => {
  const KEY = "k_01jcontador00000000000";
  const keyed = (key: string | null = KEY): Record<string, ParamValue> => ({
    address: URL_ as ParamValue,
    ...(key === null ? {} : { key }),
    allowed: webPrint(URL_, key),
  });

  it("with another key, without it or with one put after, there is none; and one given before keys still counts", () => {
    expect(webAllowed({ params: keyed() })).toBe(true);
    expect(webAllowed({ params: { ...keyed(), key: "k_01jotra0000000000000000" } })).toBe(false);
    const { key: _, ...without } = keyed();
    expect(webAllowed({ params: without })).toBe(false);
    expect(webAllowed({ params: { ...allowed(), key: KEY } })).toBe(false);
    expect(allowed().allowed).toBe('["https://api.example.org/precios?dia=",["today","iso"]]');
    // No text of an address writes what a key does.
    expect(webPrint([...URL_, `{"key":"${KEY}"}`])).not.toBe(webPrint(URL_, KEY));
  });

  it("whoever else writes the step takes its key with its permission; his own stays while nothing of it changed", () => {
    const doc = (params: Record<string, ParamValue>) =>
      sketch(4)
        .step("Hora", "schedule", RULES)
        .step("Web", "web", params)
        .arrow("Hora", "Web")
        .build();
    const web = (a: Automation) => a.steps.find((s) => s.name === "Web")?.params;
    expect(web(lowerYes(doc(keyed())))).toEqual({});
    expect(web(lowerYes(doc(keyed()), undefined, { shown: true }))).toEqual({ address: URL_ });
    expect(web(lowerWebs(doc(keyed())))).toEqual({ address: URL_ });
    expect(web(lowerYes(doc(keyed()), doc(keyed())))).toEqual(keyed());
    // His step without a key, and a model that puts one of his in it: neither the key nor the address stays.
    expect(web(lowerYes(doc({ ...allowed(), key: KEY }), doc(allowed())))).toEqual({});
  });

  it("a key that is not there, or is of another site, is not published and does not stop a run", () => {
    const a = sketch()
      .step("Hora", "schedule", RULES)
      .step("Web", "web", keyed())
      .arrow("Hora", "Web")
      .build();
    const with_ = (site: string | null | undefined) =>
      validate(a, { ...KNOWS, webKey: () => site }).map((p) => [p.code, p.detail, stopsRun(p)]);
    expect(with_("api.example.org")).toEqual([]);
    expect(with_(null)).toEqual([]);
    expect(with_(undefined)).toEqual([["web.key", { why: "gone" }, false]]);
    expect(with_("www.api.example.org")).toEqual([
      ["web.key", { why: "site", host: "www.api.example.org" }, false],
    ]);
  });

  it("IN-37 · what comes back is read without the key, in a text, a name, a number or an escape", () => {
    const secret = "20261230777";
    const mask = masker(secret);
    const clean = (type: string, body: string) => withoutKey(readAnswer(type, bytes(body)), mask);
    expect(
      clean(
        "application/json",
        `{"${secret}":[${secret},"a=2026123\\u00307\\u00377",7,true,null]}`,
      ),
    ).toEqual({ kind: "json", value: { "***": ["***", "a=***", 7, true, null] } });
    expect(clean("text/csv", `dia,${secret}\n1,${secret}x`)).toEqual({
      kind: "csv",
      rows: [{ dia: "1", "***": "***x" }],
    });
    expect(clean("text/plain", `es ${secret}`)).toEqual({ kind: "text", text: "es ***" });
    // Before it is read, where reading it would leave it in pieces: a long figure loses its end, a CSV is cut at commas.
    const long = masker("12345678901234567890");
    expect(
      readAnswer("application/json", bytes('{"k":12345678901234567890,"n":1.5,"t":"7"}'), long),
    ).toEqual({ kind: "json", value: { k: "***", n: 1.5, t: "7" } });
    expect(
      readAnswer("text/csv", bytes("a,b\n1,usuario1,clave2"), masker("usuario1,clave2")),
    ).toEqual({ kind: "csv", rows: [{ a: "1", b: "***" }] });
  });
});

describe("IN-05 · IN-06 · D-120 · where it may be", () => {
  const under = (type: string, params: Record<string, ParamValue> = {}) =>
    sketch()
      .step("Inicio", "manual", {})
      .step("Encima", type, params)
      .step("Web", "web", allowed())
      .arrow("Inicio", "Encima")
      .arrow("Encima", "Web")
      .build();

  it("only under a «Programada» or a «Disparado por el usuario» that asks for no row", () => {
    const top = (type: string, params: Record<string, ParamValue>) =>
      sketch().step("Inicio", type, params).step("Web", "web", allowed()).arrow("Inicio", "Web");
    expect(problems(top("schedule", RULES).build())).toEqual([]);
    expect(problems(top("manual", {}).build())).toEqual([]);
    const row = { key: "fila", name: "Fila", type: "row", collection: "pedido" };
    expect(problems(top("manual", { fields: [row] }).build())).toContain("Web:web.place");
    for (const [type, params] of [
      ["change", { collection: "pedido", on: ["created"] }],
      ["upload", { collection: "pedido" }],
      ["failure", {}],
    ] as const) {
      const a = top(type, params as Record<string, ParamValue>).build();
      expect([type, aboveWeb(a, a.steps[1]?.id as string)]).toEqual([type, a.steps[0]?.id]);
      expect(websFrom(a, a.steps[0]?.id as string)).toEqual([]);
    }
  });

  it("nothing goes between: not a condition, a limit, another web nor a step that is off", () => {
    for (const [type, params] of [
      ["if", { conditions: [] }],
      ["limit", { count: 1 }],
      ["web", allowed()],
      ["collection", { collection: "pedido", action: "find" }],
    ] as const) {
      const a = under(type, params as Record<string, ParamValue>);
      expect(problems(a)).toContain("Web:web.place");
      expect(websFrom(a, a.steps[0]?.id as string).map((s) => s.name)).toEqual(
        type === "web" ? ["Encima"] : [],
      );
    }
    // A second way in, beside the trigger's, counts too.
    const both = sketch()
      .step("Inicio", "manual", {})
      .step("Antes", "limit", { count: 1 })
      .step("Web", "web", allowed())
      .arrow("Inicio", "Antes")
      .arrow("Antes", "Web")
      .arrow("Inicio", "Web")
      .build();
    expect(problems(both)).toContain("Web:web.place");
    expect(websFrom(both, both.steps[0]?.id as string)).toEqual([]);
  });

  it("is not published with no address, no permission, a general «Reintentar» or more than five", () => {
    const one = (params: Record<string, ParamValue>, settings = {}) =>
      sketch()
        .step("Inicio", "manual", {})
        .step("Web", "web", params, settings)
        .arrow("Inicio", "Web")
        .build();
    expect(problems(one({}))).toEqual(["Web:web.address"]);
    expect(problems(one({ address: URL_ as ParamValue }))).toEqual(["Web:web.permission"]);
    expect(problems(one(allowed(), { retry: { times: 5, waitMs: 1 } }))).toEqual([
      "Web:step.settings",
    ]);
    const many = sketch().step("Inicio", "manual", {});
    for (let i = 0; i <= WEB_LIMITS.steps; i++)
      many.step(`Web ${i}`, "web", allowed()).arrow("Inicio", `Web ${i}`);
    expect(problems(many.build()).map((p) => p.split(":")[1])).toEqual(["web.many"]);
    // A server without it does not know the step.
    expect(validate(one(allowed()), { collection: () => undefined }).map((p) => p.code)).toContain(
      "step.unknownType",
    );
  });

  it("the sites an automation asks are the ones of the steps that are on", () => {
    const a = sketch()
      .step("Hora", "schedule", RULES)
      .step("Una", "web", allowed())
      .step("Otra", "web", allowed(["https://b.example.org/"]), { off: true })
      .arrow("Hora", "Una")
      .arrow("Hora", "Otra")
      .build();
    const [hour, one] = a.steps;
    expect(webSites(a)).toEqual([
      { host: "api.example.org", steps: [one?.id], triggers: [hour?.id] },
    ]);
    expect(websFrom(a, hour?.id as string).map((s) => s.name)).toEqual(["Una"]);
    expect(webHost(["http://b.example.org/"])).toBeNull();
  });
});

describe("IN-09 · an answer as rows", () => {
  const asked = (params: Record<string, ParamValue> = {}) => ({ params });

  it("JSON: one row, or one for each thing of the list he chose, wherever it is", () => {
    const v = {
      zona: "PEN",
      precios: [
        { h: 0, v: "1,2" },
        { h: 1, v: "3" },
      ],
      "a/b~c": [[1, 2]],
    };
    expect(webRows(json(v), asked())).toEqual([v]);
    expect(webRows(json(v), asked({ list: "$/precios" }))).toEqual(v.precios);
    expect(webRows(json(v), asked({ list: pathText(["a/b~c"]) }))).toEqual([{ 1: 1, 2: 2 }]);
    expect(webRows(json([1, "x"]), asked({ list: "$" }))).toEqual([{ value: 1 }, { value: "x" }]);
    expect(webRows(json(7), asked())).toEqual([{ value: 7 }]);
    expect(pathKeys(pathText(["a/b~c", "", 0, "~1"]))).toEqual(["a/b~c", "", "0", "~1"]);
    expect(listsIn({ x: { y: [{ a: 1 }, { b: 2 }] }, z: [] })).toEqual([
      { path: "$/x/y", n: 2, fields: ["a", "b"] },
    ]);
  });

  it("a list that is not there, one with nothing, too many rows or a needed field that is missing fail whole", () => {
    const at = (v: unknown, params: Record<string, ParamValue>) =>
      failure(() => webRows(json(v), asked(params)));
    expect(at({ a: 1 }, { list: "$/precios" })?.code).toBe("web.list");
    // A name every object has is not a list of the answer.
    expect(at({ a: 1 }, { list: "$/constructor" })?.code).toBe("web.list");
    expect(at({ a: [] }, { list: "$/a" })?.code).toBe("web.empty");
    expect(at({ a: Array(WEB_LIMITS.rows + 1).fill(1) }, { list: "$/a" })?.code).toBe("web.many");
    const required = [{ field: "v" }];
    for (const hole of [{}, { v: null }, { v: "" }])
      expect(at([{ v: 0 }, hole], { list: "$", required })).toMatchObject({
        code: "web.field",
        detail: { field: "v", row: 2 },
      });
    expect(at([{ v: false }], { list: "$", required })).toBeNull();
    expect(at([{}], { list: "$", required: [{ field: "toString" }] })?.code).toBe("web.field");
  });

  it("CSV by its own separator, with quotes, repeated names and empty lines; text as one row", () => {
    const csv = (s: string) => webRows(readAnswer("text/csv; charset=utf-8", bytes(s)), asked());
    expect(csv('﻿hora;precio\r\n0;"1,5"\r\n\r\n1;"a ""b""\nc"')).toEqual([
      { hora: "0", precio: "1,5" },
      { hora: "1", precio: 'a "b"\nc' },
    ]);
    expect(csv("a,a,,__proto__\n1,2,3,4")).toEqual([{ a: "1", "a 2": "2", 3: "3", 4: "4" }]);
    expect(failure(() => csv("a,b\n"))?.code).toBe("web.empty");
    expect(webRows(readAnswer("text/plain", bytes("hola")), asked())).toEqual([{ text: "hola" }]);
    // Latin letters of an old file, by what it says and by what it holds.
    const latin = new Uint8Array([0x61, 0x3b, 0x62, 0x0a, 0xf1, 0x3b, 0x31]);
    expect(webRows(readAnswer("text/csv; charset=ISO-8859-1", latin), asked())).toEqual([
      { a: "ñ", b: "1" },
    ]);
    expect(webRows(readAnswer("text/csv", latin), asked())).toEqual([{ a: "ñ", b: "1" }]);
  });

  it("IN-10 · a CSV of too many columns is refused before a cell of it is made, and no column takes another's name", () => {
    const csv = (s: string) => webRows(readAnswer("text/csv", bytes(s)), asked());
    const wide = failure(() => csv(`${",".repeat(400_000)}\n${"1\n".repeat(WEB_LIMITS.rows)}`));
    expect(wide).toMatchObject({ code: "web.columns", detail: { max: WEB_LIMITS.columns } });
    const most = Array.from({ length: WEB_LIMITS.columns }, (_, i) => `c${i}`).join(",");
    expect(Object.keys(csv(`${most}\n1`)[0] ?? {})).toHaveLength(WEB_LIMITS.columns);
    expect(csv("a 3,a,a\n1,2,3")).toEqual([{ "a 3": "1", a: "2", "a 4": "3" }]);
  });

  it("a page, an image, a broken JSON, one a thousand levels deep: refused by its name, never by its words", () => {
    const type = (t: string, body: string) => failure(() => readAnswer(t, bytes(body)));
    // A page has a code of its own: the step says how to read one (D-165).
    for (const page of ["text/html; charset=utf-8", "application/xhtml+xml"])
      expect(type(page, "<p>")).toEqual({ code: "web.page", param: "address" });
    expect(type("text/plain", " <!DOCTYPE html>")?.code).toBe("web.page");
    expect(type("text/plain", '<?xml version="1.0"?>')?.code).toBe("web.type");
    expect(type("image/png", "x")?.detail).toEqual({ type: "image/png" });
    expect(type("Pulsa aquí https://malo.example/", "x")?.detail).toEqual({ type: "?" });
    expect(type("application/json", '{"a":')?.code).toBe("web.type");
    const deep = `${"[".repeat(1_000)}${"]".repeat(1_000)}`;
    expect(type("application/json", deep)?.code).toBe("web.type");
    expect(type("application/json", `"${"[".repeat(1_000)}"`)).toBeNull();
    // Said to be octets, it is what it holds.
    expect(readAnswer("application/octet-stream", bytes("[1]"))).toMatchObject({ kind: "json" });
  });

  it("a key that would change what an object is, is left out", () => {
    const read = readAnswer("application/json", bytes('[{"__proto__":{"x":1},"a":2}]'));
    const [row] = webRows(read, asked({ list: "$" }));
    expect(row).toEqual({ a: 2 });
    expect((row as Record<string, unknown>).x).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe("IN-05 · D-120 · every web first", () => {
  /** A port that keeps the order of what happens, with what each step gives. */
  function port(log: string[], fault?: WebFault): WebPort {
    return {
      ask: async (steps, at) => {
        await Promise.resolve();
        log.push(`ask ${steps.length} ${new Date(at).toISOString()}`);
      },
      given: (step) => ({
        record: { tries: 1, host: "api.example.org" },
        ...(fault ? { fault } : { rows: [{ de: step.name }] }),
      }),
    };
  }

  it("asked once, all together, before any step starts, also with a sibling that fails first", async () => {
    // The sibling's id sorts before or after: whichever, it never comes before the request.
    for (const seed of [1, 2, 3, 4]) {
      const s = sketch(seed)
        .step("Hora", "schedule", RULES)
        .step("Falla", "stop", { message: "no" })
        .step("Web", "web", allowed())
        .step("Otra", "web", allowed(["https://b.example.org/"]))
        .arrow("Hora", "Falla")
        .arrow("Hora", "Web")
        .arrow("Hora", "Otra");
      const log: string[] = [];
      const due = Date.UTC(2026, 11, 30, 6);
      const e = await start(
        s.build(),
        s.id("Hora"),
        { date: due },
        {
          web: port(log),
          clock: clock(due + 3_600_000 * 30),
          onStep: (step, _, phase) => log.push(`${phase} ${step === s.id("Falla") ? "falla" : ""}`),
        },
      );
      expect(e.state).toBe("failed");
      expect(log[0]).toBe("ask 2 2026-12-30T06:00:00.000Z");
      expect(log.filter((x) => x.startsWith("ask"))).toHaveLength(1);
    }
  });

  it("IN-06 · once, and what arrives does not reach it", async () => {
    const s = sketch()
      .step("Inicio", "manual", { fields: [{ key: "nota", name: "Nota", type: "text" }] })
      .step("Web", "web", allowed())
      .arrow("Inicio", "Web");
    const log: string[] = [];
    const e = await start(s.build(), s.id("Inicio"), { nota: "x" }, { web: port(log) });
    expect(outOf(e, s.id("Web"))).toEqual([{ de: "Web" }]);
    expect(log).toHaveLength(1);
  });

  it("IN-09 · what it gives is from outside and from that site, and goes on being so", async () => {
    const s = sketch()
      .step("Inicio", "manual", {})
      .step("Web", "web", allowed())
      .step("Uno", "limit", { count: 1 })
      .arrow("Inicio", "Web")
      .arrow("Web", "Uno");
    const e = await start(s.build(), s.id("Inicio"), {}, { web: port([]) });
    expect(e.steps[s.id("Uno")]?.out.main?.[0]?.label).toMatchObject({
      integrity: "external",
      sources: expect.arrayContaining([{ kind: "web", id: "api.example.org" }]),
    });
  });

  it("a failure is its own code, and with no way to ask it asks nothing and says so", async () => {
    const s = sketch()
      .step("Inicio", "manual", {})
      .step("Web", "web", allowed())
      .arrow("Inicio", "Web");
    const go = (web?: WebPort) =>
      start(s.build(), s.id("Inicio"), {}, web ? { web } : {}).then(
        (e) => e.steps[s.id("Web")]?.error?.web?.code,
      );
    expect(await go(port([], new WebFault("web.status", { status: 404 })))).toBe("web.status");
    expect(await go()).toBe("web.start");
  });

  it("a kept test is of another step once its address, its list or its fields are others", () => {
    const of = (params: Record<string, ParamValue>) => readWith({ params });
    const same = of(allowed());
    expect(of({ ...allowed(), allowed: "" })).toBe(same);
    expect(of({ ...allowed(), list: "$" })).not.toBe(same);
    expect(of({ ...allowed(), required: [{ field: "a" }] })).not.toBe(same);
    expect(of(allowed(["https://b.example.org/"]))).not.toBe(same);
    expect(of({ ...allowed(), read: "page" })).not.toBe(same);
    expect(of({ ...allowed(), read: "data" })).toBe(same);
  });
});

describe("IN-33 · D-165 · the text of a page", () => {
  const PAGE = `${"palabra ".repeat(3_000)}`;
  /** A web that gives `text` and, from the site `host`, an AI step that reads it through an «Editar campos». */
  async function read(
    text: string,
    o: { params?: Record<string, ParamValue>; type?: string; answers?: unknown[] } = {},
  ) {
    const type = o.type ?? "extract";
    const params: Record<string, ParamValue> =
      type === "extract"
        ? { fields: [{ key: "plazo", type: "text" }] }
        : type === "write"
          ? { instructions: "Escribe" }
          : {};
    const s = sketch()
      .step("Inicio", "manual", {})
      .step("Web", "web", { ...allowed(), ...(o.params ?? { read: "page" }) })
      .step("Uno", "limit", { count: 1 })
      .step("Leer", type, { text: cite("$json.text"), ...params })
      .arrow("Inicio", "Web")
      .arrow("Web", "Uno")
      .arrow("Uno", "Leer");
    const calls: ReaderCall[] = [];
    const answers = o.answers ?? [
      type === "extract"
        ? { plazo: "junio" }
        : type === "write"
          ? { text: "Hay" }
          : { items: [{ line: "Hay" }] },
    ];
    const web: WebPort = {
      ask: async () => {},
      given: () => ({
        record: { tries: 1, host: "api.example.org" },
        rows: [{ title: "Bases", text }],
      }),
    };
    const ai = {
      read: async (c: ReaderCall) => {
        calls.push(c);
        return { answer: answers[calls.length - 1], model: "m" };
      },
    } as unknown as AiPort;
    const e = await start(s.build(), s.id("Inicio"), {}, { web, ai });
    return { calls, step: e.steps[s.id("Leer")] };
  }

  it("a page gives one row, with its title and its text, whatever list or fields were chosen for data", () => {
    const page = { kind: "page", title: "Bases", text: "Hasta junio" } as const;
    expect(webRows(page, { params: { list: "$/a", required: [{ field: "v" }] } })).toEqual([
      { title: "Bases", text: "Hasta junio" },
    ]);
  });

  it("«Extraer» reads 20,000 letters of it, and says when it was longer; asked again, it reads the same", async () => {
    const long = await read(PAGE);
    expect(long.calls.map((c) => c.texts[0]?.length)).toEqual([PAGE_TEXT_CHARS]);
    expect(long.step?.ai).toMatchObject({ cut: 1, pages: 1 });
    expect(long.step?.out.main?.[0]?.json.plazo).toBe("junio");
    expect(long.step?.out.main?.[0]?.label.integrity).toBe("external");
    const whole = await read(PAGE.slice(0, PAGE_TEXT_CHARS));
    expect(whole.calls[0]?.texts[0]).toHaveLength(PAGE_TEXT_CHARS);
    expect(whole.step?.ai).toMatchObject({ cut: 0 });
    expect(whole.step?.ai).not.toHaveProperty("pages");
    const twice = await read(PAGE, { answers: [{}, { plazo: null }] });
    expect(twice.calls.map((c) => c.texts[0]?.length)).toEqual([PAGE_TEXT_CHARS, PAGE_TEXT_CHARS]);
    expect(twice.calls[1]?.again?.short).toEqual([0]);
  });

  it("it is known by what it says, not by its site: data of the same one, or a long note beside a page, stay at 4,000", async () => {
    const note = "nota ".repeat(4_000);
    const page = `"${PAGE}"\n`;
    const texts: [string, Cell, number, number | undefined][] = [
      ["{{ $json.text }}", note, PAGE_TEXT_CHARS, 1],
      ["{{ $json.title }}", page.slice(100, 12_000), 11_900, undefined],
      ["De la web: {{ $json.text }}", note, PAGE_TEXT_CHARS, 1],
      ["{{ $json.title }}", { bases: page }, PAGE_TEXT_CHARS, 1],
      ["{{ $json.title }}", note, READER_TEXT_CHARS, undefined],
      ["{{ $json.title }}{{ $json.text }}", note, READER_TEXT_CHARS, undefined],
      ["{{ $json.title }}", { bases: page, note }, READER_TEXT_CHARS, undefined],
    ];
    for (const [expr, title, read, pages] of texts) {
      const s = sketch()
        .step("Inicio", "manual", {})
        .step("Página", "web", { ...allowed(), read: "page" })
        .step("Leer", "extract", { text: { expr }, fields: [{ key: "plazo", type: "text" }] })
        .arrow("Inicio", "Página")
        .arrow("Página", "Leer");
      const calls: ReaderCall[] = [];
      const web: WebPort = {
        ask: async () => {},
        given: () => ({
          record: { tries: 1, host: "api.example.org" },
          rows: [{ title, text: page }],
        }),
      };
      const ai = {
        read: async (c: ReaderCall) => {
          calls.push(c);
          return { answer: { plazo: "junio" }, model: "m" };
        },
      } as unknown as AiPort;
      const e = await start(s.build(), s.id("Inicio"), {}, { web, ai });
      expect([calls[0]?.texts[0]?.length, e.steps[s.id("Leer")]?.ai?.pages]).toEqual([read, pages]);
    }
  });

  it("with «Por tandas», the pages cut in every group are counted together", async () => {
    const s = sketch()
      .step("Inicio", "manual", {})
      .step("Página", "web", { ...allowed(), read: "page" })
      .step("Tandas", "batch", { size: 1 })
      .step("Leer", "extract", {
        text: cite("$json.text"),
        fields: [{ key: "plazo", type: "text" }],
      })
      .arrow("Inicio", "Página")
      .arrow("Página", "Tandas")
      .arrow("Tandas", "Leer");
    const web: WebPort = {
      ask: async () => {},
      given: () => ({
        record: { tries: 1, host: "api.example.org" },
        rows: [{ text: PAGE }, { text: PAGE }],
      }),
    };
    const ai = {
      read: async () => ({ answer: { plazo: "junio" }, model: "m" }),
    } as unknown as AiPort;
    const e = await start(s.build(), s.id("Inicio"), {}, { web, ai });
    expect(e.steps[s.id("Leer")]?.ai).toMatchObject({ calls: 2, cut: 2, pages: 2 });
  });

  it("any other text goes on at 4,000: of data, though of a web, and of the other steps of AI", async () => {
    const others: Parameters<typeof read>[1][] = [
      { params: {} },
      { params: { read: "data" } },
      { type: "write" },
    ];
    for (const o of others) {
      const got = await read(PAGE, o);
      expect(got.calls[0]?.texts[0]).toHaveLength(READER_TEXT_CHARS);
      expect(got.step?.ai).toMatchObject({ cut: 1 });
      expect(got.step?.ai).not.toHaveProperty("pages");
    }
  });
});
