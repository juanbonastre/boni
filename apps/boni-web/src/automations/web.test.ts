// «Consultar una web» on the screen (docs/internet.md §4.2): its address in pieces, the day put in it, its permission, when
// a button really asks, and what «Publicar» says. Each test with its rule's id in its name (`make check` reads them).
import {
  type Automation,
  FORMAT,
  type ParamValue,
  type Step,
  WEB_PARAMS,
  type WebPart,
  webAllowed,
  webPrint,
} from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import type { Opened } from "./client.ts";
import { copySteps, pasteSteps, setParam } from "./edit.ts";
import { listName } from "./listName.ts";
import { missingOf } from "./panel.ts";
import { openedEditor, saved } from "./state.ts";
import {
  addressWords,
  allowed,
  listWords,
  partsOf,
  reallyAsks,
  type Slots,
  siteLines,
  slotsOf,
  withDay,
  withDayAs,
  withoutDay,
} from "./web.ts";
import { namer } from "./words.ts";

const t = translator("es");
const NAMES = namer(t, {});
const DAY = { day: "today", as: "iso" } as const;
const PARTS: WebPart[] = ["https://api.example.org/p?d=", DAY];
const step = (id: string, type: string, params: Step["params"] = {}): Step => ({
  id,
  name: id,
  type,
  params,
});
const arrow = (from: string, to: string) => ({
  from: { step: from, output: "main" },
  to: { step: to, input: "main" },
});
const automation = (steps: Step[], arrows: Automation["arrows"]): Automation => ({
  format: FORMAT,
  id: "a_01jejemplo",
  version: 0,
  name: "Mirar precios",
  steps,
  arrows,
  settings: {},
});
const web = (parts: WebPart[] = PARTS, yes = true) =>
  step("s_web", "web", {
    address: parts as ParamValue,
    ...(yes ? { allowed: webPrint(parts) } : {}),
  });
const draft = (w: Step = web()) =>
  automation(
    [step("s_inicio", "manual"), w, step("s_filtrar", "filter")],
    [arrow("s_inicio", "s_web"), arrow("s_web", "s_filtrar")],
  );
const stepOf = (a: Automation, id = "s_web") => a.steps.find((s) => s.id === id) as Step;
const one = (text: string): Slots => slotsOf([text]);
const end = (text: string) => ({ text: 0, from: text.length, to: text.length });

describe("IN-03 · the day in the address", () => {
  it("«Poner el día» takes the place of the day written in the address, in its own form, and of nothing else", () => {
    for (const [text, parts] of [
      ["https://a.example.org/?d=2026-12-30&x=1", ["https://a.example.org/?d=", DAY, "&x=1"]],
      [
        "https://a.example.org/30/12/2026",
        ["https://a.example.org/", { day: "today", as: "slashes" }],
      ],
      [
        "https://a.example.org/v2/20261230.csv",
        ["https://a.example.org/v2/", { day: "today", as: "digits" }, ".csv"],
      ],
      // A long number is no day, though eight of its figures could be one.
      ["https://a.example.org/202612301", ["https://a.example.org/202612301", DAY]],
      ["https://a.example.org/20269930", ["https://a.example.org/20269930", DAY]],
    ] as [string, WebPart[]][])
      expect(partsOf(withDay(one(text), end(text)))).toEqual(parts);
    // What he selected goes first.
    const text = "https://a.example.org/AQUI/2026-12-30";
    const from = text.indexOf("AQUI");
    expect(partsOf(withDay(one(text), { text: 0, from, to: from + 4 }))).toEqual([
      "https://a.example.org/",
      DAY,
      "/2026-12-30",
    ]);
  });

  it("two days, each its own; taking one away joins the texts beside it, and a space never stays", () => {
    const first = withDay(one("https://a.example.org/?a=&b="), { text: 0, from: 25, to: 25 });
    const both = withDay(first, { text: 1, from: 3, to: 3 });
    const said = withDayAs(withDayAs(both, 1, { day: "tomorrow" }), 1, { as: "digits" });
    const parts = ["https://a.example.org/?a=", DAY, "&b=", { day: "tomorrow", as: "digits" }];
    expect(partsOf(said)).toEqual(parts);
    expect(slotsOf(partsOf(said) as ParamValue)).toEqual(said);
    expect(partsOf(withoutDay(said, 0))).toEqual(["https://a.example.org/?a=&b=", parts[3]]);
    expect(partsOf(one(" https://a.example.org/ x\n"))).toEqual(["https://a.example.org/x"]);
    // What is no address of this shape shows empty, and is not half shown.
    expect(slotsOf({ expr: "{{ 1 }}" })).toEqual({ texts: [""], days: [] });
  });
});

describe("IN-07 · the permission on the screen", () => {
  it("is given to the address there is, and goes when any piece of it changes", () => {
    const yes = allowed(draft(web(PARTS, false)), "s_web", true);
    expect(webAllowed(stepOf(yes))).toBe(true);
    expect(webAllowed(stepOf(allowed(yes, "s_web", false)))).toBe(false);
    const other = setParam(
      yes,
      "s_web",
      WEB_PARAMS.address,
      ["https://api.example.org/p?d="],
      NAMES,
    );
    expect(stepOf(other).params).not.toHaveProperty("allowed");
    // Back to the one it had: he allows it again.
    const back = setParam(other, "s_web", WEB_PARAMS.address, PARTS as ParamValue, NAMES);
    expect(webAllowed(stepOf(back))).toBe(false);
    // Which list it takes its rows from is not the address.
    expect(webAllowed(stepOf(setParam(yes, "s_web", WEB_PARAMS.list, "$", NAMES)))).toBe(true);
    // One that may not be asked is not allowed.
    const bad = draft(web(["http://api.example.org/"], false));
    expect(stepOf(allowed(bad, "s_web", true)).params).not.toHaveProperty("allowed");
  });

  it("a step pasted keeps its address and has none", () => {
    const a = draft();
    const pasted = pasteSteps(a, copySteps(a, ["s_web"], {}), () => "s_copia");
    const copy = stepOf(pasted.draft, "s_copia");
    expect(copy.params.address).toEqual(PARTS);
    expect(webAllowed(copy)).toBe(false);
  });

  it("a permission the server did not keep, since this device cannot give it, goes off on the screen too", () => {
    const state = openedEditor({
      id: "a_01jejemplo",
      rev: 1,
      automation: draft(),
      places: [],
      tests: {},
      tested: {},
    } as unknown as Opened);
    const kept = saved(state, { rev: 2, stale: [], lowered: ["s_web"] });
    expect(webAllowed(stepOf(kept.draft))).toBe(false);
    expect(stepOf(kept.draft).params.address).toEqual(PARTS);
    expect(webAllowed(stepOf(saved(state, { rev: 2, stale: [] }).draft))).toBe(true);
  });

  it("what is missing is the address, and then its permission", () => {
    expect(missingOf(step("s", "web")).map((p) => p.key)).toEqual(["address"]);
    expect(missingOf(web(PARTS, false)).map((p) => p.key)).toEqual(["allowed"]);
    expect(missingOf(web())).toEqual([]);
  });

  it("the address is said whole, with each day apart: no text of it passes for a day", () => {
    expect(addressWords(t, PARTS as ParamValue)).toBe(
      "https://api.example.org/p?d=[Hoy: AAAA-MM-DD]",
    );
  });
});

describe("IN-01 · when the button says that it really asks", () => {
  const state = (over: Record<string, unknown> = {}, d = draft()) =>
    ({ draft: d, tests: {}, pins: {}, ...over }) as Parameters<typeof reallyAsks>[0];
  const kept = (more = {}) => ({ s_web: { state: "done", stale: false, ...more } });
  it("the whole test and the web's own always; a step after it, only while the web has no test that serves", () => {
    expect(reallyAsks(state(), null)).toBe(true);
    expect(reallyAsks(state({ tests: kept() }), "s_web")).toBe(true);
    expect(reallyAsks(state(), "s_filtrar")).toBe(true);
    expect(reallyAsks(state({ tests: kept() }), "s_filtrar")).toBe(false);
    expect(reallyAsks(state({ tests: kept({ stale: true }) }), "s_filtrar")).toBe(true);
    expect(reallyAsks(state({ tests: kept({ state: "failed" }) }), "s_filtrar")).toBe(true);
    expect(reallyAsks(state(), "s_inicio")).toBe(false);
    // With no permission, or its rows pinned, nothing goes out.
    expect(reallyAsks(state({}, draft(web(PARTS, false))), null)).toBe(false);
    expect(reallyAsks(state({ pins: { s_web: {} } }), null)).toBe(false);
  });
});

describe("IN-08 · IN-09 · what is said of a site and of its answer", () => {
  it("«Publicar» says the site, when it is asked, and what it gets to know", () => {
    const d = automation(
      [
        step("s_hora", "schedule", { rules: [{ key: "r", every: "day", at: "07:00" }] }),
        step("s_boton", "manual"),
      ],
      [],
    );
    const line = (triggers: string[]) =>
      siteLines(t, [{ host: "api.example.org", steps: ["s_web"], triggers }], d);
    const sees = "Ese sitio verá la dirección de internet de tu casa, y nada de tus datos";
    expect(line([])).toEqual([`Consulta api.example.org. ${sees}`]);
    expect(line(["s_boton"])).toEqual([`Consulta api.example.org, cuando la ejecutes. ${sees}`]);
    expect(line(["s_hora", "s_boton"])[0]).toMatch(
      /^Consulta api\.example\.org, cada día a las 0?7:00, cuando la ejecutes\. /,
    );
  });

  it("a list of the answer is said by where it is, how many it had and its first fields", () => {
    expect(listName(t, "$")).toBe("La respuesta");
    expect(listName(t, "$/a~1b/0")).toBe("a/b › 0");
    const list = { path: "$/precios", n: 24, fields: ["a", "b", "c", "d", "e"] };
    expect(listWords(t, list, "es")).toBe("precios: 24 filas (a, b, c, d…)");
  });
});
