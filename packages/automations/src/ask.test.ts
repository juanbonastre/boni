// «Pedir a Boni» in the editor (docs/automatizaciones.md AU-141), its pure part: a model's edit read and applied over
// the draft, what it changes listed step by step, and only what is accepted taken. Invented automations with
// generated ids; the lives at the end are random drafts and edits from a seed.
import { describe, expect, it } from "vitest";
import { rng } from "../../entities/src/random.test-util.ts";
import {
  ARROWS,
  type AutomationEdit,
  CANNOT_MAX,
  changesOf,
  edited,
  incomplete,
  readEdit,
  taken,
  together,
  withoutHis,
} from "./ask.ts";
import { cite, ids, sketch } from "./automation.test-util.ts";
import type { Arrow, Automation, Step } from "./format.ts";
import { diffAutomations, isSame } from "./versions.ts";

const NONE: AutomationEdit = {
  steps: [],
  remove: [],
  arrows: { add: [], remove: [] },
  cannot: null,
};
const edit = (e: Partial<AutomationEdit>): AutomationEdit => ({ ...NONE, ...e });
const arrow = (from: string, to: string, output = "main", input = "main"): Arrow => ({
  from: { step: from, output },
  to: { step: to, input },
});
const made = (seed = 90_001) => {
  const next = ids(seed);
  return () => next("s");
};
const apply = (base: Automation, e: AutomationEdit): Automation => {
  const r = edited(base, e, made());
  if (!r.ok) throw new Error(r.problems.join("; "));
  return r.value;
};
const idOf = (a: Automation, name: string) => a.steps.find((s) => s.name === name)?.id as string;
/** The arrows by the names of the steps, sorted: what a person sees on the canvas. */
const lines = (a: Automation) => {
  const name = new Map(a.steps.map((s) => [s.id, s.name]));
  return a.arrows
    .map((r) => {
      const out = r.from.output === "main" ? "" : `.${r.from.output}`;
      return `${name.get(r.from.step)}${out} > ${name.get(r.to.step)}`;
    })
    .sort();
};
const notify = (id: string, name: string, text = "Hola"): Step => ({
  id,
  name,
  type: "notify",
  params: { text },
});

/** A schedule, a search and a notice in a chain. */
const chain = () =>
  sketch(3)
    .step("Cada día", "schedule", { every: "day", at: "09:00" })
    .step("Buscar", "collection", { action: "search" })
    .step("Avisar", "notify", { text: cite("$('Buscar').first().json.x") })
    .arrow("Cada día", "Buscar")
    .arrow("Buscar", "Avisar");

describe("AU-141: a model's answer is an edit of the draft, read and applied by code", () => {
  it("AU-141: reads steps, what goes and the arrows, with the main way in and out unsaid", () => {
    const r = readEdit({
      steps: [notify("n1", "Otro")],
      remove: ["a"],
      arrows: { add: [{ from: "b", to: { step: "n1" } }] },
    });
    expect(r).toEqual({
      ok: true,
      value: edit({
        steps: [notify("n1", "Otro")],
        remove: ["a"],
        arrows: { add: [arrow("b", "n1")], remove: [] },
      }),
    });
    const no = readEdit({ cannot: ` ${"x".repeat(CANNOT_MAX + 50)}` });
    expect(no.ok && no.value.cannot).toBe("x".repeat(CANNOT_MAX));
  });

  it("AU-141: says what is wrong by its path in the answer, for the model to put right", () => {
    const wrong = (v: unknown) => {
      const r = readEdit(v);
      return r.ok ? [] : r.problems;
    };
    expect(wrong([])).toEqual(["answer: not an object"]);
    expect(wrong({ name: "x" })).toEqual(["name: not a key of the answer"]);
    expect(wrong({ steps: [{ id: "n", name: "N", type: "notify" }] })).toEqual([
      "steps.0.params: missing",
    ]);
    expect(wrong({ steps: [{ ...notify("n", "N"), when: "x" }] })).toEqual([
      "steps.0.when: not a key of this format",
    ]);
    expect(wrong({ arrows: { add: [{ from: "a" }] } })).toEqual(["arrows.add.0.to: missing"]);
    expect(wrong({ remove: "a" })).toEqual(["remove: not a list of step ids"]);
  });

  it("AU-141: a step the edit does not name stays as it was, and a new one gets an id made here", () => {
    const base = chain().build();
    const last = idOf(base, "Avisar");
    const next = apply(
      base,
      edit({ steps: [notify("n1", "Otro")], arrows: { add: [arrow(last, "n1")], remove: [] } }),
    );
    expect(next.steps.slice(0, 3)).toEqual(base.steps);
    expect(idOf(next, "Otro")).toMatch(/^s_/);
    expect(lines(next)).toEqual(["Avisar > Otro", "Buscar > Avisar", "Cada día > Buscar"]);
    expect({ name: next.name, settings: next.settings, id: next.id }).toEqual({
      name: base.name,
      settings: base.settings,
      id: base.id,
    });
  });

  it("AU-141: a step that goes takes its arrows, and one renamed is still cited by the rest", () => {
    const base = chain().build();
    const search = base.steps[1] as Step;
    const next = apply(base, edit({ steps: [{ ...search, name: "Leer" }] }));
    expect(next.steps[2]?.params.text).toEqual(cite("$('Leer').first().json.x"));
    expect(changesOf(base, next).map((c) => [c.id, c.kind])).toEqual([[search.id, "changed"]]);
    expect(lines(apply(base, edit({ remove: [search.id] })))).toEqual([]);
  });

  it("AU-141: an edit of what is not there, or with a type that does not exist, is refused whole", () => {
    const base = chain().build();
    const problems = (e: AutomationEdit) => {
      const r = edited(base, e, made());
      return r.ok ? [] : r.problems;
    };
    expect(problems(edit({ remove: ["x"] }))).toEqual(["remove: no step has the id x"]);
    expect(problems(edit({ steps: [{ ...notify("n", "N"), type: "email" }] }))).toEqual([
      "steps: n: no step type is called email",
    ]);
    expect(problems(edit({ arrows: { add: [arrow("n", "m")], remove: [] } }))).toEqual([
      "arrows.add: no step has the id n",
      "arrows.add: no step has the id m",
    ]);
    // Boni's own steps are not offered to a person, so neither here (AU-221).
    expect(problems(edit({ steps: [{ ...notify("n", "N"), type: "branchEnd" }] }))).toHaveLength(1);
  });

  it("AU-188, AU-243: a «Sí» and a «Modelo» of the model's do not get through; his stay in what is not touched", () => {
    const base = sketch(4)
      .step("Inicio", "manual")
      .step("Guardar", "collection", { action: "create", permission: "yes" })
      .arrow("Inicio", "Guardar")
      .build();
    const first = base.steps[0] as Step;
    const next = apply(
      base,
      edit({
        steps: [
          { ...(base.steps[1] as Step), id: "n1", name: "Guardar más" },
          { id: "n2", name: "Resumir", type: "summarize", params: { model: "tag:abcdef" } },
        ],
        arrows: { add: [arrow(first.id, "n1"), arrow("n1", "n2")], remove: [] },
      }),
    );
    expect(next.steps.map((s) => s.params.permission)).toEqual([
      undefined,
      "yes",
      "ask",
      undefined,
    ]);
    expect(next.steps[3]?.params.model).toBeUndefined();
  });

  it("AU-243: a step the model writes again keeps the «Modelo» he gave it, which it is not told of; of another type, none", () => {
    const base = sketch(5)
      .step("Inicio", "manual")
      .step("Resumir", "summarize", { text: "x", model: "tag:abcdef" })
      .arrow("Inicio", "Resumir")
      .build();
    const his = base.steps[1] as Step;
    expect(withoutHis(his).params).toEqual({ text: "x" });
    const model = (s: Partial<Step>) =>
      apply(base, edit({ steps: [{ ...withoutHis(his), ...s }] })).steps[1]?.params;
    expect(model({ params: { text: "y" } })).toEqual({ text: "y", model: "tag:abcdef" });
    expect(model({ params: { text: "y", model: "tag:fedcba" } })).toEqual({
      text: "y",
      model: "tag:abcdef",
    });
    expect(model({ type: "notify", params: { text: "y" } })).toEqual({ text: "y" });
  });

  it("D-171: a model neither sees nor sets in which situations of his a call may ring", () => {
    const his = { question: "¿Qué tal?", via: ["call"], callDuring: ["s_coche"] };
    const base = sketch(6)
      .step("Inicio", "manual")
      .step("Preguntar", "ask", his)
      .arrow("Inicio", "Preguntar")
      .build();
    const step = base.steps[1] as Step;
    expect(withoutHis(step).params).toEqual({ question: "¿Qué tal?", via: ["call"] });
    const params = { ...his, question: "¿Y ahora?", callDuring: ["s_clase"] };
    expect(apply(base, edit({ steps: [{ ...step, params }] })).steps[1]?.params).toEqual({
      ...params,
      callDuring: ["s_coche"],
    });
    // With no call left, there is none; nor in a step that is new.
    const noCall = { question: "¿Qué tal?", via: ["inbox"] };
    expect(apply(base, edit({ steps: [{ ...step, params: noCall }] })).steps[1]?.params).toEqual(
      noCall,
    );
    const added = apply(base, edit({ steps: [{ ...step, id: "nuevo", name: "Otra", params }] }));
    expect(added.steps[2]?.params.question).toBe("¿Y ahora?");
    expect(added.steps[2]?.params).not.toHaveProperty("callDuring");
  });
});

describe("AU-141: accepted step by step", () => {
  /** Between the search and the notice a «Si» with two ways, and the search changed. */
  const branched = () => {
    const base = chain().build();
    const [, search, last] = base.steps as [Step, Step, Step];
    const next = apply(
      base,
      edit({
        steps: [
          { ...search, params: { ...search.params, limit: 5 } },
          { id: "n1", name: "¿Se pasa?", type: "if", params: {} },
          notify("n2", "Avisar del límite"),
        ],
        arrows: {
          remove: [arrow(search.id, last.id)],
          add: [arrow(search.id, "n1"), arrow("n1", "n2", "yes"), arrow("n1", last.id, "no")],
        },
      }),
    );
    return { base, next, id: (name: string) => idOf(next, name) };
  };

  it("AU-141: each step is one change, and the arrows go with the step they reach", () => {
    const { base, next, id } = branched();
    expect(changesOf(base, next).map((c) => [c.id, c.kind])).toEqual([
      [id("Buscar"), "changed"],
      [id("¿Se pasa?"), "added"],
      [id("Avisar del límite"), "added"],
    ]);
  });

  it("AU-141: what is left out leaves the rest joined as it was", () => {
    const { base, next, id } = branched();
    const only = (...names: string[]) => taken(base, next, new Set(names.map(id)));
    expect(only().steps).toEqual(base.steps);
    expect(lines(only())).toEqual(lines(base));
    expect(lines(only("Buscar", "¿Se pasa?", "Avisar del límite"))).toEqual(lines(next));
    // Without the notice, the condition stays with its other way.
    expect(lines(only("¿Se pasa?"))).toEqual([
      "Buscar > ¿Se pasa?",
      "Cada día > Buscar",
      "¿Se pasa?.no > Avisar",
    ]);
    // Without the condition, the notice is not sent always: it stays loose, for him to join.
    expect(lines(only("Avisar del límite"))).toEqual(["Buscar > Avisar", "Cada día > Buscar"]);
    expect(only("Buscar").steps[1]?.params.limit).toBe(5);
    expect(only("¿Se pasa?").steps[1]).toEqual(base.steps[1]);
  });

  it("AU-141: a chain of new steps stays a chain without one of them", () => {
    const base = chain().build();
    const [, search, last] = base.steps as [Step, Step, Step];
    const next = apply(
      base,
      edit({
        steps: [notify("n1", "Uno"), notify("n2", "Dos")],
        arrows: {
          remove: [arrow(search.id, last.id)],
          add: [arrow(search.id, "n1"), arrow("n1", "n2"), arrow("n2", last.id)],
        },
      }),
    );
    expect(lines(taken(base, next, new Set([idOf(next, "Dos")])))).toEqual([
      "Buscar > Dos",
      "Cada día > Buscar",
      "Dos > Avisar",
    ]);
  });

  it("AU-141: a step kept that the proposal removed comes back in its place", () => {
    const base = chain().build();
    const [first, search, last] = base.steps as [Step, Step, Step];
    const next = apply(
      base,
      edit({
        remove: [search.id],
        steps: [{ ...last, params: { text: "Sin buscar" } }],
        arrows: { add: [arrow(first.id, last.id)], remove: [] },
      }),
    );
    expect(changesOf(base, next).map((c) => c.kind)).toEqual(["changed", "removed"]);
    const kept = taken(base, next, new Set([last.id]));
    expect(lines(kept)).toEqual(lines(base));
    expect(kept.steps.map((s) => s.name)).toEqual(["Cada día", "Buscar", "Avisar"]);
    expect(lines(together(base, next))).toEqual([
      "Buscar > Avisar",
      "Cada día > Avisar",
      "Cada día > Buscar",
    ]);
  });

  it("AU-141: a name not accepted is given back in what cites it", () => {
    const base = chain().build();
    const search = base.steps[1] as Step;
    const next = apply(
      base,
      edit({
        steps: [
          { ...search, name: "Leer" },
          { ...notify("n1", "Otro"), params: { text: cite("$('Leer').first().json.y") } },
        ],
        arrows: { add: [arrow(search.id, "n1")], remove: [] },
      }),
    );
    const only = taken(base, next, new Set([idOf(next, "Otro")]));
    expect(only.steps.map((s) => s.name)).toEqual(["Cada día", "Buscar", "Avisar", "Otro"]);
    expect(only.steps[3]?.params.text).toEqual(cite("$('Buscar').first().json.y"));
    const other = taken(base, next, new Set([search.id]));
    expect(other.steps[2]?.params.text).toEqual(cite("$('Leer').first().json.x"));
  });

  it("AU-141: arrows that change by themselves are one change of their own", () => {
    const base = chain().build();
    const [first, search, last] = base.steps as [Step, Step, Step];
    const next = apply(
      base,
      edit({
        arrows: { add: [arrow(first.id, last.id)], remove: [arrow(search.id, last.id)] },
      }),
    );
    expect(changesOf(base, next)).toEqual([
      {
        id: ARROWS,
        kind: "arrows",
        added: [arrow(first.id, last.id)],
        removed: [arrow(search.id, last.id)],
      },
    ]);
    expect(lines(taken(base, next, new Set()))).toEqual(lines(base));
    expect(lines(taken(base, next, new Set([ARROWS])))).toEqual(lines(next));
  });

  it("AU-141, AU-188: his «Sí» stays where he takes nothing, and comes down where the step or what reaches it changes", () => {
    const base = sketch(6)
      .step("Inicio", "manual")
      .step("Guardar", "collection", { action: "create", permission: "yes" })
      .arrow("Inicio", "Guardar")
      .build();
    const [first, save] = base.steps as [Step, Step];
    const next = apply(
      base,
      edit({
        steps: [{ id: "n1", name: "Filtrar", type: "filter", params: {} }],
        arrows: {
          remove: [arrow(first.id, save.id)],
          add: [arrow(first.id, "n1"), arrow("n1", save.id)],
        },
      }),
    );
    const own = (a: Automation) => a.steps.find((s) => s.id === save.id)?.params.permission;
    expect(own(next)).toBe("ask");
    expect(own(taken(base, next, new Set()))).toBe("yes");
    expect(own(taken(base, next, new Set([idOf(next, "Filtrar")])))).toBe("ask");
  });

  it("AU-141: a part that needs a change he leaves out says in which step; what his draft or the whole proposal has is not told", () => {
    const base = sketch(6)
      .step("Cada día", "schedule", { rules: [{ key: "r_1", every: "day", at: "09:00" }] })
      .step("Buscar", "collection", { collection: "cosa", action: "find" })
      .step("Avisar", "notify", { text: "x" })
      .arrow("Cada día", "Buscar")
      .arrow("Buscar", "Avisar")
      .build();
    const [, find, tell] = base.steps as [Step, Step, Step];
    const next = apply(
      base,
      edit({
        steps: [
          { ...find, settings: { onError: "errorOutput" } },
          { ...tell, params: { text: cite("$('Contar').first().json.x") } },
          notify("n1", "Contar"),
          notify("n2", "Si falla"),
        ],
        arrows: {
          add: [arrow(find.id, "n1"), arrow("n1", tell.id), arrow(find.id, "n2", "error")],
          remove: [arrow(find.id, tell.id)],
        },
      }),
    );
    const all = changesOf(base, next).map((c) => c.id);
    const without = (...names: string[]) => {
      const out = new Set(names.map((n) => idOf(next, n)));
      const part = taken(base, next, new Set(all.filter((id) => !out.has(id))));
      return incomplete(base, next, part).map((id) => part.steps.find((s) => s.id === id)?.name);
    };
    expect(without()).toEqual([]);
    // Nobody is there to cite, and the way out by «error» is not open.
    expect(without("Contar")).toEqual(["Avisar"]);
    expect(without("Buscar")).toEqual(["Buscar"]);
    expect(without("Si falla")).toEqual([]);
    expect(without("Contar", "Avisar")).toEqual([]);
    expect(incomplete(base, next, base)).toEqual([]);
    // His draft was broken there before: it is his.
    const his = { ...base, steps: [...base.steps, notify("s_roto", "Avisar")] };
    expect(incomplete(his, his, his)).toEqual([]);
  });

  it("AU-141: over random drafts and edits, all is the proposal, none is the draft, and any part has no loose end", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const n = 2 + r.int(6);
      let s = sketch(seed).step("P0", "manual");
      for (let i = 1; i < n; i++) s = s.step(`P${i}`, "notify", { text: "x" });
      for (let i = 1; i < n; i++) if (r.int(5)) s = s.arrow(`P${r.int(i)}`, `P${i}`);
      const base = s.build();
      const some = base.steps.filter(() => !r.int(3));
      const gone = some.filter(() => r.int(2));
      const kept = base.steps.filter((x) => !gone.includes(x));
      const news = Array.from({ length: r.int(4) }, (_, i) => notify(`n${i}`, `N${i}`));
      const ends = [...kept.map((x) => x.id), ...news.map((x) => x.id)];
      const pick = () => ends[r.int(ends.length)] as string;
      const next = apply(
        base,
        edit({
          steps: [
            ...some
              .filter((x) => !gone.includes(x))
              .map((x) => ({
                ...x,
                name: r.int(2) ? `${x.name} bis` : x.name,
                settings: { note: "y" },
              })),
            ...news,
          ],
          remove: gone.map((x) => x.id),
          arrows: {
            add: ends.length
              ? Array.from({ length: r.int(6) }, () => arrow(pick(), pick())).filter(
                  (x) => x.from.step !== x.to.step,
                )
              : [],
            remove: base.arrows.filter(() => !r.int(3)),
          },
        }),
      );
      const changes = changesOf(base, next);
      const where = `seed ${seed}`;
      expect(isSame(diffAutomations(base, taken(base, next, new Set()))), where).toBe(true);
      const all = taken(base, next, new Set(changes.map((c) => c.id)));
      expect(isSame(diffAutomations(next, all)), where).toBe(true);
      expect(changes.length === 0, where).toBe(isSame(diffAutomations(base, next)));
      const part = new Set(changes.filter(() => r.int(2)).map((c) => c.id));
      const some2 = taken(base, next, part);
      const there = new Set(some2.steps.map((x) => x.id));
      for (const c of changes) {
        if (c.kind === "added") expect(there.has(c.id), where).toBe(part.has(c.id));
        if (c.kind === "removed") expect(there.has(c.id), where).toBe(!part.has(c.id));
        if (c.kind === "changed")
          expect(some2.steps.find((x) => x.id === c.id)?.settings?.note, where).toBe(
            part.has(c.id) ? "y" : undefined,
          );
      }
      for (const x of some2.arrows)
        expect(there.has(x.from.step) && there.has(x.to.step), where).toBe(true);
      expect(new Set(some2.arrows.map((x) => JSON.stringify(x))).size, where).toBe(
        some2.arrows.length,
      );
    }
  });
});
