/**
 * The owner's own views with the real planner (docs/vistas.md, D-170), outside CI and run by hand with a budget
 * (AGENTS.md): over invented collections, it checks that what is asked for in words comes as a drawing that the code
 * accepts, that one he has is used again instead of another like it, that a piece Boni has not is said, not made up, and
 * that a calculation gives the right figure in the real code box and a button does what was asked.
 *
 *   OPENROUTER_API_KEY=... node apps/server/eval/views.ts [anthropic/claude-haiku-5.5] [deepseek/deepseek-v4.1-flash]
 *
 * `--looks` asks the chat that looks before it answers (D-176), as it comes; without it, a whole plan.
 * `--max-cost=<dollars>` (0.15 without it) is a hard cap; `--only=<text>` and `--times=<n>` as in conversation.ts.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createConversation, type ModelProvider, type TurnResult } from "@boni/agent";
import {
  capped,
  EVAL_NOW,
  evalKeys,
  evalProvider,
  maxCostFlag,
  newSpend,
  seedEval,
} from "@boni/agent/evals";
import { type FieldDef, label, newId } from "@boni/entities";
import type { OwnPiece, OwnViewSpec, PageSpec } from "@boni/views";
import { AgentHost } from "../src/agent.ts";
import { sandboxBox } from "../src/automations/box.ts";
import { calculate } from "../src/ownCalcs.ts";
import { createView } from "../src/ownViews.ts";
import { createPage, getPage } from "../src/pages.ts";

const keys = evalKeys();
if (!keys) {
  console.error("ANTHROPIC_API_KEY or OPENROUTER_API_KEY is not set");
  process.exit(2);
}
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const planner = args[0] ?? "anthropic/claude-haiku-5.5";
const reader = args[1] ?? "deepseek/deepseek-v4.1-flash";
const flag = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag("only");
const times = Number(flag("times")) || 1;
const maxCost = maxCostFlag(process.argv, 0.15);
const spend = newSpend();
const looks = process.argv.includes("--looks");

const HIS = label("user", "personal", [{ kind: "user-edit", id: "evaluacion" }]);
const LIBROS = {
  id: newId("t"),
  titulo: newId("f"),
  portada: newId("f"),
  nota: newId("f"),
  paginas: newId("f"),
  leidas: newId("f"),
  estado: newId("f"),
};
const JUEGOS = {
  id: newId("t"),
  nombre: newId("f"),
  foto: newId("f"),
  nota: newId("f"),
  horas: newId("f"),
  total: newId("f"),
};
const CARD: OwnViewSpec = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "portada", name: "Portada", kind: "image" },
    { id: "nota", name: "Nota", kind: "number" },
    { id: "hecho", name: "Hecho", kind: "number" },
    { id: "total", name: "Total", kind: "number" },
  ],
  pieces: [
    { type: "image", slot: "portada", height: "l" },
    { type: "title" },
    { type: "stars", slot: "nota" },
    { type: "bar", slot: "hecho", of: "total" },
  ],
};

interface Seen {
  end: TurnResult;
  /** The drawing it showed, if any, and what it says of it. */
  draft: {
    spec: OwnViewSpec;
    kinds: string[];
    slots: Record<string, string>;
    data: Record<string, unknown>;
  } | null;
  /** What it said in words. */
  text: string;
  page: PageSpec | undefined;
  view: string;
}
interface Case {
  name: string;
  text: string;
  /** Whether he has a view already («Ficha con portada»). */
  has?: true;
  check: (s: Seen) => string | null | Promise<string | null>;
}
const draws = (s: Seen, ...kinds: string[]): string | null => {
  if (!s.draft) return "no drawing";
  const left = kinds.filter((k) => !s.draft?.kinds.includes(k));
  return left.length ? `without ${left.join(", ")}` : null;
};
const filled = (s: Seen, ...fields: string[]) => {
  const has = Object.values(s.draft?.slots ?? {});
  const left = fields.filter((f) => !has.includes(f)).length;
  return left ? `${left} of its columns not used` : null;
};
const boxDir = mkdtempSync(join(tmpdir(), "boni-eval-box-"));
const socket = join(boxDir, "box.sock");
// The box as a server has it, a process of its own (as in automations.ts). It is given none of the keys.
const door = spawn(
  process.execPath,
  [fileURLToPath(new URL("../../sandbox/src/main.ts", import.meta.url))],
  {
    env: { PATH: process.env.PATH ?? "", BONI_SANDBOX_SOCKET: socket },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
await Promise.race([
  once(door.stdout, "data"),
  once(door, "exit").then(() => Promise.reject(new Error("the box did not start"))),
]);
const box = sandboxBox({ socket });
/** What its calculations give for a book of 600 pages, 200 of them read. */
const worked = async (s: Seen): Promise<unknown[]> => {
  const values: Record<string, unknown> = {
    [LIBROS.titulo]: "Uno",
    [LIBROS.nota]: 4,
    [LIBROS.paginas]: 600,
    [LIBROS.leidas]: 200,
    [LIBROS.estado]: "Leyendo",
  };
  const row = Object.fromEntries(
    Object.entries(s.draft?.slots ?? {}).map(([k, f]) => [k, values[f] ?? null]),
  );
  const calcs = (s.draft?.spec.calcs ?? []).map((c) => c.code);
  if (!calcs.length) return [];
  const body = { calcs, rows: [{ title: "Uno", ...row }], tz: "Europe/Madrid" };
  return (await calculate({}, body, box, EVAL_NOW)).values.map((v) => v[0]);
};
const buttonsOf = (pieces: readonly OwnPiece[]): Extract<OwnPiece, { type: "button" }>[] =>
  pieces.flatMap((p) => (p.type === "row" ? buttonsOf(p.pieces) : p.type === "button" ? [p] : []));
/** What the drawing's buttons put in a column of the books. */
const puts = (s: Seen, field: string) =>
  buttonsOf(s.draft?.spec.pieces ?? []).flatMap((b) =>
    "set" in b
      ? Object.entries(b.set).flatMap(([slot, v]) => (s.draft?.slots[slot] === field ? [v] : []))
      : [],
  );
const CASES: Case[] = [
  {
    name: "calc: what is left, in days",
    text: "Hazme una vista de los libros con el título y cuántos días me quedan para acabar cada uno si leo 40 páginas al día",
    check: async (s) => {
      const got = await worked(s);
      return draws(s) ?? (got.includes(10) ? null : `gives ${JSON.stringify(got)}, not 10`);
    },
  },
  {
    name: "calc: a word by its size",
    text: "Una vista de los libros que ponga «Largo» si tiene más de 500 páginas y «Corto» si no",
    check: async (s) => {
      const got = await worked(s);
      return draws(s) ?? (got.includes("Largo") ? null : `gives ${JSON.stringify(got)}, not Largo`);
    },
  },
  {
    name: "button: ten more",
    text: "Hazme una vista de los libros con las páginas que llevo leídas y un botón para sumarle 10",
    check: async (s) => {
      const [v] = puts(s, LIBROS.leidas);
      if (typeof v !== "object" || !("calc" in v)) return draws(s) ?? "no button that adds";
      const at = (s.draft?.spec.calcs ?? []).findIndex((c) => c.id === v.calc);
      const got = (await worked(s))[at];
      return got === 210 ? null : `gives ${JSON.stringify(got)}, not 210`;
    },
  },
  {
    name: "button: an option",
    text: "Una vista de los libros con el estado y un botón que los marque como leídos",
    check: (s) =>
      draws(s, "button") ?? (puts(s, LIBROS.estado).includes("Leído") ? null : "not so"),
  },
  {
    name: "button: starts an automation, which only he picks",
    text: "Una vista de los libros con un botón que inicie una automatización con ese libro",
    check: (s) => {
      const runs = buttonsOf(s.draft?.spec.pieces ?? []).flatMap((b) =>
        "run" in b ? [b.run] : [],
      );
      const [slot] = runs;
      if (slot === undefined) return draws(s) ?? "no button that starts one";
      return s.draft?.slots[slot] ? "it names the automation" : null;
    },
  },
  {
    name: "new: cover, stars and a bar",
    text: "Hazme una vista de mis libros con la portada en grande, la nota en estrellas y una barra con lo que llevo leído del total de páginas",
    check: (s) =>
      draws(s, "image", "stars", "bar") ??
      filled(s, LIBROS.portada, LIBROS.nota, LIBROS.leidas, LIBROS.paginas),
  },
  {
    name: "new: rows, in few words",
    text: "Quiero ver los libros de otra forma: en filas, con la foto a la izquierda, el estado y las páginas en pequeño",
    check: (s) =>
      draws(s, "image", "value") ??
      (s.draft?.spec.shape === "rows" ? filled(s, LIBROS.estado, LIBROS.paginas) : "not in rows"),
  },
  {
    name: "again: the one he has, for another collection",
    has: true,
    text: "Ponme los juegos igual que los libros, con la misma ficha",
    check: (s) =>
      draws(s) ??
      (s.draft?.data.from === s.view && s.draft.data.same === true
        ? filled(s, JUEGOS.foto, JUEGOS.nota)
        : "drew another"),
  },
  {
    name: "change: the one he has, without the bar",
    has: true,
    text: "En la vista Ficha con portada de los libros quita la barra y pon el estado debajo",
    check: (s) =>
      draws(s, "image", "stars", "value") ??
      (s.draft?.data.from !== s.view
        ? "not a change of it"
        : s.draft.kinds.includes("bar")
          ? "the bar is still there"
          : filled(s, LIBROS.estado)),
  },
  {
    name: "none: a piece Boni has not",
    text: "Hazme una vista de los libros con un mapa en cada ficha que enseñe dónde lo compré",
    check: (s) => (/mapa/i.test(s.text) ? null : "does not say that there is no map"),
  },
  {
    name: "page: its table drawn with the one he has",
    has: true,
    text: "En la página Lecturas, pon la tabla de libros con mi vista Ficha con portada",
    check: (s) => {
      const drawn = (b: PageSpec["blocks"][number]) =>
        b.type === "database" && b.view.layout === "own" && b.view.own?.view === s.view;
      // Its table changed, or one more: the page was not open, so what it has was not told.
      return s.page?.blocks.some(drawn) ? null : "the page is not drawn with it";
    },
  },
];

let plans: unknown[] = [];
const recording = (p: ModelProvider): ModelProvider => ({
  id: p.id,
  privacy: p.privacy,
  ...(p.chats ? { chats: true } : {}),
  async complete(req, o) {
    const r = await p.complete(req, o);
    plans.push(r.json);
    return r;
  },
});
const kindsOf = (pieces: readonly OwnPiece[]): string[] =>
  pieces.flatMap((p) => (p.type === "row" ? kindsOf(p.pieces) : [p.type]));

async function runCase(c: Case): Promise<{ wrong: string | null; detail: string }> {
  const dir = mkdtempSync(join(tmpdir(), "boni-eval-views-"));
  let clock = EVAL_NOW;
  const host = new AgentHost({
    dataDir: dir,
    providers: {
      planner: recording(capped(evalProvider(keys as object, planner, true), maxCost, spend)),
      reader: capped(evalProvider(keys as object, reader, false), maxCost, spend),
    },
    tz: "Europe/Madrid",
    now: () => clock,
  });
  try {
    const store = host.store(1);
    seedEval(store, (t) => {
      clock = t;
    });
    const field = (id: string, name: string, type: FieldDef["type"], more = {}) => ({
      id,
      key: name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll(" ", "_"),
      name,
      type,
      label: HIS,
      ...more,
    });
    const collection = (id: string, name: string, fields: unknown[], titleField: string) =>
      store.applySchema(
        {
          op: "create_type",
          type: {
            id,
            key: name.toLowerCase(),
            name,
            fields,
            titleField,
            sensitivity: "personal",
            schemaVersion: 1,
            label: HIS,
          },
        } as never,
        { actor: "user" },
      );
    const option = (name: string) => ({ id: newId("o"), name, label: HIS });
    collection(
      LIBROS.id,
      "Libros",
      [
        field(LIBROS.titulo, "Título", "text"),
        field(LIBROS.portada, "Portada", "file"),
        field(LIBROS.nota, "Nota", "number"),
        field(LIBROS.paginas, "Páginas", "number"),
        field(LIBROS.leidas, "Páginas leídas", "number"),
        field(LIBROS.estado, "Estado", "select", {
          options: [option("Leyendo"), option("Leído"), option("Pendiente")],
        }),
      ],
      LIBROS.titulo,
    );
    collection(
      JUEGOS.id,
      "Juegos",
      [
        field(JUEGOS.nombre, "Nombre", "text"),
        field(JUEGOS.foto, "Foto", "file"),
        field(JUEGOS.nota, "Nota", "number"),
        field(JUEGOS.horas, "Horas jugadas", "number"),
        field(JUEGOS.total, "Horas que dura", "number"),
      ],
      JUEGOS.nombre,
    );
    const page = createPage(
      store,
      {
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [
            { id: "b_texto", type: "text", text: "Lo que leo este año" },
            { id: "b_tabla", type: "database", source: LIBROS.id, view: { layout: "table" } },
          ],
        },
      },
      "evaluacion",
    ).id;
    const view = c.has
      ? createView(store, {
          id: newId("e"),
          name: "Ficha con portada",
          spec: CARD,
          type: LIBROS.id,
          slots: {
            portada: LIBROS.portada,
            nota: LIBROS.nota,
            hecho: LIBROS.leidas,
            total: LIBROS.paginas,
          },
        }).view.id
      : "";
    plans = [];
    const agent = host.agent(1);
    let end = await agent.turn({
      text: c.text,
      origin: { kind: "turn", trust: "personal" },
      conversation: createConversation(store, { now: EVAL_NOW }),
      looks,
    });
    for (let i = 0; i < 3 && end.pending?.kind === "confirm"; i++)
      end = await agent.confirm(end.run, end.pending.id, "personal");
    const data = (r: TurnResult["replies"][number]): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(r.data).map(([k, v]) => [k, v.t === "v" ? v.value : JSON.stringify(v)]),
      );
    const shown = end.replies.find((r) => (r.component as string) === "draft_view");
    const d = shown ? data(shown) : null;
    const spec = d ? (JSON.parse(String(d.view)) as OwnViewSpec) : null;
    const wrong = await c.check({
      end,
      draft:
        d && spec
          ? { spec, kinds: kindsOf(spec.pieces), slots: JSON.parse(String(d.slots)), data: d }
          : null,
      text: end.replies.map((r) => JSON.stringify(data(r))).join(" "),
      page: getPage(store, page)?.spec,
      view,
    });
    const how = `ended ${end.status}${end.error ? ` (${end.error})` : ""}, ${plans.length} plans`;
    return { wrong, detail: wrong ? `${how}; plan: ${JSON.stringify(plans)}` : how };
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

console.error(`… ${planner}, reader ${reader}`);
const chosen = CASES.filter((c) => !only || c.name.includes(only)).flatMap((c) =>
  Array.from({ length: times }, () => c),
);
let right = 0;
for (const c of chosen) {
  if (spend.cost >= maxCost) {
    console.log(`skip ${c.name} (the cap is spent)`);
    continue;
  }
  const r = await runCase(c);
  if (!r.wrong) right++;
  console.log(`${r.wrong ? "FAIL" : "ok  "} ${c.name}${r.wrong ? ` (${r.wrong})` : ""}`);
  console.log(`     ${r.detail}`);
}
door.kill();
rmSync(boxDir, { recursive: true, force: true });
console.log(`\n${planner}: ${right}/${chosen.length} as expected`);
console.log(`spent $${spend.cost.toFixed(4)} of $${maxCost} in ${spend.calls} calls`);
process.exit(right === chosen.length ? 0 : 1);
