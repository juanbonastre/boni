/**
 * What a step's connections say on the screen (docs/automatizaciones.md AU-40, AU-41, AU-44, AU-176, AU-178 to AU-181,
 * AU-189): the rows of its table with their cells, whether the code uses each and what it uses without permission;
 * the chip under the step; the sentence under the table; the card's mark; and «Haría esto» of a «Código». All of it
 * from the core's `permissions`, `connectionUses` and `stepChanges`, the same functions the engine and «Publicar» read:
 * nothing here decides what a step may do, only how it is said.
 */
import {
  AGENT_PARAMS,
  AGENT_TYPE,
  type AgentLine,
  type AgentRecord,
  type AiRecord,
  type CodeContext,
  type Connection,
  cellsOfStep,
  connectionUses,
  PAGE_TEXT_CHARS,
  readWrites,
  type Step,
  stepChanges,
  WRITE_ACTIONS,
  type WriteAction,
  type WriteMode,
} from "@boni/automations";
import type { AcceptedLine } from "../core/agent.ts";
import { calledModel, standInNames } from "../core/modelChoices.ts";
import { insteadText } from "../core/runText.ts";
import type { T } from "../i18n.ts";
import type { CellCount, CodeWould, StepTest } from "./client.ts";
import { isCode, sourceOf } from "./code.ts";
import { DO } from "./words.ts";

/** A cell of the table: «No», «Preguntar» or «Sí» (AU-41). Reading is always «Sí» in a «Código». */
export type WriteCell = false | WriteMode;

/** One row of the table (AU-41): a collection, its read limits said short, and its three write cells with their use. */
export interface ConnectionRow {
  collection: string;
  name: string;
  /** What limits its reading (AU-43), said short: «con filtro», «3 campos», «hasta 100 filas». Empty: none. */
  limits: string[];
  /** «Leer»: always in a «Código»; an «Agente»'s may be «No» (AU-41). */
  reads: boolean;
  cells: {
    action: WriteAction;
    cell: WriteCell;
    /** The action's own limits said short (AU-48, AU-196): «con filtro», «2 campos», «hasta 20». */
    limits: string[];
    /** The code asks for it (AU-179): «lo usa»; or does not: «sin usar». Undefined for «No» not used. */
    used: boolean;
    /** Used and not allowed: the problem of AU-176, painted red with the fix. */
    missing: boolean;
  }[];
}

/** The rows of a «Código»'s table, in the order of its connections. */
export function connectionRows(
  t: T,
  step: Step,
  context: Pick<CodeContext, "collectionNamed" | "collectionName">,
  locale: string,
): ConnectionRow[] {
  const connections = step.connections ?? [];
  const uses = isCode(step)
    ? connectionUses(connections, readWrites(sourceOf(step), "code"), context.collectionNamed)
    : [];
  return connections.map((c) => ({
    collection: c.collection,
    name: context.collectionName?.(c.collection) ?? c.collection,
    limits: limitsOf(t, c, locale),
    reads: c.read !== false,
    cells: WRITE_ACTIONS.map((action) => {
      const cell: WriteCell = c[action] === false ? false : (c[action] as { mode: WriteMode }).mode;
      const use = uses.find((u) => u.collection === c.collection && u.action === action);
      const used = use?.used ?? false;
      return {
        action,
        cell,
        limits: writeLimitsOf(t, c, action, locale, step.type === AGENT_TYPE),
        used,
        missing: used && cell === false,
      };
    }),
  }));
}

/** A connection's read limits said short (AU-41: «Sí · con filtro»). */
export function limitsOf(t: T, c: Connection, locale: string): string[] {
  if (c.read === false) return [];
  const out: string[] = [];
  if (c.read.where && c.read.where.length > 0) out.push(t("auto.conn.filtered"));
  if (c.read.fields)
    out.push(
      t(c.read.fields.length === 1 ? "auto.conn.someFields.one" : "auto.conn.someFields", {
        n: c.read.fields.length,
      }),
    );
  if (c.read.limit !== undefined)
    out.push(t("auto.conn.upTo", { n: c.read.limit.toLocaleString(locale) }));
  return out;
}

/**
 * A write action's own limits said short, as its cell says them (AU-48, AU-196): «con filtro» (`where`), «2 campos»
 * (`fields`), «hasta 20» («Como mucho»). Empty for «No» or no limits. `agent`: an «Agente» writes only the fields marked
 * for it (AU-52), so a cell with none marked nor fixed says «ningún campo», which nothing it asks gets past.
 */
export function writeLimitsOf(
  t: T,
  c: Connection,
  action: WriteAction,
  locale: string,
  agent = false,
): string[] {
  const cell = c[action];
  if (cell === false) return [];
  const out: string[] = [];
  if ("where" in cell && cell.where && cell.where.length > 0) out.push(t("auto.conn.filtered"));
  const fields = "fields" in cell ? cell.fields : undefined;
  const fixed = "fixed" in cell ? Object.keys(cell.fixed ?? {}).length : 0;
  if (agent && action !== "remove" && !fields?.length && !fixed)
    out.push(t("auto.conn.someFields.none"));
  else if ((agent || fields) && !fields?.length && fixed)
    // Every field it writes is fixed: the AI decides none, and «0 campos» would say that it writes nothing.
    out.push(t(fixed === 1 ? "auto.conn.fixedFields.one" : "auto.conn.fixedFields", { n: fixed }));
  else if (fields)
    out.push(
      t(fields.length === 1 ? "auto.conn.someFields.one" : "auto.conn.someFields", {
        n: fields.length,
      }),
    );
  if (cell.limit !== undefined)
    out.push(t("auto.conn.atMost", { n: cell.limit.toLocaleString(locale) }));
  return out;
}

/** «a», «a y b», «a, b y c»; with `nor`, «a ni b», «a, b ni c». */
export function listed(t: T, items: readonly string[], nor = false): string {
  if (items.length <= 1) return items[0] ?? "";
  const last = items[items.length - 1] as string;
  return `${items.slice(0, -1).join(", ")} ${t(nor ? "auto.list.nor" : "auto.list.and")} ${last}`;
}

const cap = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/**
 * An action as a verb inside a sentence («leer», «modificar»). Removing is said by the editor's own word for it,
 * lowered, so that «Eliminar» has one key (AU-85).
 */
export function actionWord(t: T, a: WriteAction | "read"): string {
  return a === "remove" ? t(DO.remove).toLocaleLowerCase() : t(`auto.conn.to.${a}`);
}

/** An action as the head of its column in the table: «Eliminar» is the editor's own word (AU-85). */
export function columnWord(t: T, a: WriteAction | "read" | "collection"): string {
  return a === "remove" ? t(DO.remove) : t(`auto.conn.col.${a}`);
}

/**
 * The chip of a connection under its step (AU-40, AU-178, AU-189): «Solo lee», «Lee · con filtro», «Lee y modifica
 * · pregunta antes», «Lee y elimina · sin preguntar». A removal with «Sí» is said apart from what asks. An «Agente»'s
 * that writes says so too (AU-200): «Lee y crea · pregunta antes · decidido por un modelo».
 */
export function chipWords(t: T, c: Connection, locale: string, type?: string): string {
  const writes = WRITE_ACTIONS.filter((a) => c[a] !== false);
  const limits = limitsOf(t, c, locale);
  const reads = c.read !== false;
  if (reads && writes.length === 0 && limits.length === 0) return t("auto.conn.onlyReads");
  if (!reads && writes.length === 0) return t("auto.conn.mode.no");
  const verbs = [
    ...(reads ? [t("auto.conn.does.read")] : []),
    ...writes.map((a) => t(`auto.conn.does.${a}`)),
  ];
  const parts = [cap(listed(t, verbs)), ...limits];
  const modeOf = (a: WriteAction) => (c[a] as { mode: WriteMode }).mode;
  const asks = writes.filter((a) => modeOf(a) === "ask");
  if (asks.length === writes.length && asks.length > 0) parts.push(t("auto.conn.asks"));
  else if (asks.length > 0)
    parts.push(
      t("auto.conn.asksTo", {
        actions: listed(
          t,
          asks.map((a) => actionWord(t, a)),
        ),
      }),
    );
  if (writes.includes("remove") && modeOf("remove") === "yes")
    parts.push(t(writes.length === 1 ? "auto.conn.noAsk" : "auto.conn.removesNoAsk"));
  if (type === AGENT_TYPE && writes.length > 0) parts.push(t("auto.conn.byAgent"));
  return parts.join(" · ");
}

/**
 * The sentence under the table (AU-44, AU-178): «Puede leer Categorías, y leer y modificar Gastos (con filtro). No
 * puede crear ni eliminar nada.» Connections that may do the same are said together. Empty with no connections. An
 * «Agente» says it as AU-200 does (`agentSentence`), with who reads (`code`: «Las hace este código», AU-51) and the
 * fields it does not choose (`fieldName` names them, AU-48).
 */
export function connectionsSentence(
  t: T,
  connections: readonly Connection[],
  nameOf: (key: string) => string,
  type?: string,
  locale = "es",
  agent: AgentSays = {},
): string {
  if (connections.length === 0) return "";
  if (type === AGENT_TYPE) return agentSentence(t, connections, nameOf, locale, agent);
  const groups: { actions: string; names: string[] }[] = [];
  for (const c of connections) {
    const writes = WRITE_ACTIONS.filter((a) => c[a] !== false);
    const verbs = [
      ...(c.read !== false ? [actionWord(t, "read")] : []),
      ...writes.map((a) => actionWord(t, a)),
    ];
    if (verbs.length === 0) continue;
    const actions = listed(t, verbs);
    const limited =
      c.read !== false &&
      ((c.read.where?.length ?? 0) > 0 ||
        c.read.fields !== undefined ||
        c.read.limit !== undefined);
    const name = nameOf(c.collection) + (limited ? ` (${t("auto.conn.filtered")})` : "");
    const group = groups.find((g) => g.actions === actions);
    if (group) group.names.push(name);
    else groups.push({ actions, names: [name] });
  }
  const can = groups.map((g) => `${g.actions} ${listed(t, g.names)}`);
  const last = can.length > 1 ? `, ${t("auto.list.and")} ${can[can.length - 1]}` : "";
  if (can.length === 0) return "";
  const first = t("auto.conn.can", {
    what: `${can.slice(0, can.length > 1 ? -1 : 1).join(", ")}${last}`,
  });
  return [first, ...neverSaid(t, connections)].join(" ");
}

/** What the sentence of an «Agente» says beside its connections. */
export interface AgentSays {
  /** Its reads are made by its code («Las hace este código», AU-51), not decided by the model. */
  code?: boolean;
  /** A field's name, to say the ones the owner fixed (AU-48). */
  fieldName?: (collection: string, field: string) => string;
}

/** «No puede modificar ni eliminar nada.», or nothing when some connection lets each. */
function neverSaid(t: T, connections: readonly Connection[]): string[] {
  const never = WRITE_ACTIONS.filter((a) => connections.every((c) => c[a] === false));
  if (never.length === 0) return [];
  const verbs = never.map((a) => actionWord(t, a));
  return [t("auto.conn.cannot", { what: listed(t, verbs, true) })];
}

/** «Valor fijo en Tareas: Estado y Prioridad.», one per collection: what neither the model nor its code chooses. */
function fixedSaid(
  t: T,
  connections: readonly Connection[],
  nameOf: (key: string) => string,
  fieldName: AgentSays["fieldName"],
): string[] {
  return connections.flatMap((c) => {
    const fields = new Set(
      [c.create, c.update].flatMap((cell) => (cell ? Object.keys(cell.fixed ?? {}) : [])),
    );
    if (!fields.size) return [];
    const names = [...fields].map((f) => fieldName?.(c.collection, f) ?? f);
    return [t("auto.conn.agent.fixed", { name: nameOf(c.collection), fields: listed(t, names) })];
  });
}

/**
 * The sentence of an «Agente» (AU-200): what it reads, then what it proposes and what it does by its
 * cells, each collection with its «Como mucho», and who chooses: «Puede leer Gastos (con filtro) y Categorías, y
 * proponer filas nuevas en Notas (como mucho 20), lo que decida la IA. No puede modificar ni eliminar nada.» A cell in
 * «Sí» says the verb itself: «…y crear y modificar filas en Tareas (como mucho 20)…». One that only reads, or whose code
 * reads, says who decides it (AU-51): «Lee lo que hace su código en Gastos y Categorías.» Last, the owner's fixed fields.
 */
function agentSentence(
  t: T,
  connections: readonly Connection[],
  nameOf: (key: string) => string,
  locale: string,
  { code = false, fieldName }: AgentSays,
): string {
  const reads: string[] = [];
  const writes = new Map<string, string[]>();
  for (const c of connections) {
    if (c.read !== false) {
      const limited =
        (c.read.where?.length ?? 0) > 0 ||
        c.read.fields !== undefined ||
        c.read.limit !== undefined;
      reads.push(nameOf(c.collection) + (limited ? ` (${t("auto.conn.filtered")})` : ""));
    }
    const on = WRITE_ACTIONS.filter((a) => c[a] !== false);
    for (const mode of ["yes", "ask"] as const) {
      const acts = on.filter((a) => (c[a] as { mode: WriteMode }).mode === mode);
      if (acts.length === 0) continue;
      const most = [
        ...new Set(
          acts.flatMap((a) => {
            const n = (c[a] as { limit?: number }).limit;
            return n === undefined ? [] : [n];
          }),
        ),
      ].sort((x, y) => x - y);
      const name =
        nameOf(c.collection) +
        (most.length > 0
          ? ` (${t("auto.conn.mostN", {
              n: listed(
                t,
                most.map((n) => n.toLocaleString(locale)),
              ),
            })})`
          : "");
      const phrase = t(`auto.conn.agent.${mode}`, {
        what: listed(
          t,
          acts.map((a) =>
            mode === "yes" && a === "remove" ? actionWord(t, a) : t(`auto.conn.agent.${mode}.${a}`),
          ),
        ),
      });
      writes.set(phrase, [...(writes.get(phrase) ?? []), name]);
    }
  }
  const apart = reads.length > 0 && (code || writes.size === 0);
  const can = [
    ...(reads.length > 0 && !apart ? [`${actionWord(t, "read")} ${listed(t, reads)}`] : []),
    ...[...writes].map(([phrase, names]) => `${phrase} ${listed(t, names)}`),
  ];
  const last = can.length > 1 ? `, ${t("auto.list.and")} ${can[can.length - 1]}` : "";
  const what = `${can.slice(0, can.length > 1 ? -1 : 1).join(", ")}${last}`;
  return [
    ...(apart
      ? [t(`auto.conn.agent.reads.${code ? "code" : "ai"}`, { names: listed(t, reads) })]
      : []),
    ...(can.length > 0 ? [t("auto.conn.canAgent", { what })] : []),
    ...neverSaid(t, connections),
    ...fixedSaid(t, connections, nameOf, fieldName),
  ].join(" ");
}

/**
 * The card's mark (AU-180, AU-189): what the step can change, from `stepChanges`, the one place «Publicar» and the
 * map read too: «Modifica Gastos», «Crea y modifica Gastos», «Elimina en Gastos · sin preguntar», «Cambia Gastos y
 * Notas». Empty for a step that only reads or calculates.
 */
export function changeMark(
  t: T,
  step: Step,
  context: Pick<CodeContext, "collectionNamed">,
  nameOf: (key: string) => string,
): string {
  const changes = stepChanges(step, context);
  if (changes.length === 0) return "";
  const noAsk = changes.some((c) =>
    c.actions.some((a) => a.action === "remove" && a.mode === "yes"),
  );
  let mark: string;
  if (changes.length > 1)
    mark = t("auto.mark.changes", {
      names: listed(
        t,
        changes.map((c) => nameOf(c.collection)),
      ),
    });
  else {
    const [one] = changes as [(typeof changes)[number]];
    const actions = one.actions.map((a) => a.action);
    const verbs = cap(
      listed(
        t,
        actions.map((a) => t(`auto.conn.does.${a}`)),
      ),
    );
    mark = t(actions.includes("remove") ? "auto.mark.in" : "auto.mark.of", {
      verbs,
      name: nameOf(one.collection),
    });
  }
  return noAsk ? `${mark} · ${t("auto.conn.noAsk")}` : mark;
}

/**
 * «Haría esto» of a «Código» (AU-181, AU-189): one line per collection and action, «Modificaría 12 filas en Gastos»,
 * with «sin preguntar» for a removal a run would not ask, in the order asked.
 */
export function wouldLines(
  t: T,
  would: CodeWould,
  locale: string,
  nameOf: (key: string) => string,
): string[] {
  return would.counts.map((c) => {
    const line = t(`auto.would.code.${c.action}${c.n === 1 ? ".one" : ""}`, {
      n: c.n.toLocaleString(locale),
      name: nameOf(c.collection),
    });
    return c.action === "remove" && !would.asks ? `${line} · ${t("auto.conn.noAsk")}` : line;
  });
}

/**
 * The collections «Conectar» of an «Agente» offers (AU-166): never one no model may read, which is any level but
 * «visible», nor Boni's own records, nor one already connected; one with no key cannot be cited and is left out. The
 * server refuses the publish of one connected all the same (`connection.notAllowed`, `why: "private"`).
 */
export function agentConnectable(
  collections: readonly { key?: string; name: string; level: string; system?: boolean }[],
  connected: ReadonlySet<string>,
): { key: string; name: string }[] {
  return collections.flatMap((c) =>
    c.key && c.level === "visible" && !c.system && !connected.has(c.key)
      ? [{ key: c.key, name: c.name }]
      : [],
  );
}

/** «Lo que hizo» of an «Agente» (AU-54): a head with its cost, and each unit of work with its lines. */
export interface AgentDid {
  /** «2 rondas · 3 llamadas al modelo · el modelo · 3,6 s». */
  head: string;
  units: { title: string | null; lines: string[] }[];
  /** Units past `DID_UNITS`, with «Una vez por fila» over many rows: «y 4.980 filas más». */
  more: number;
}

/** The units «Lo que hizo» paints (A-15): a test over 5.000 rows one by one has 5.000, and the rest are counted. */
export const DID_UNITS = 20;

const READ_OPS: readonly string[] = ["find", "get", "count", "sum"];
/** The keys of a refusal (AU-198) the screen has words for; any other is «no se pudo». */
const DID_WHY: readonly string[] = [
  "read-off",
  "not-connected",
  "action-off",
  "outside-rows",
  "outside-fields",
  "over-limit",
  "bad-option",
  "bad-value",
  "not-read",
  "bad-query",
  "bad-request",
  "too-many",
  "code-failed",
];

/** A count's key: `.one` for one (AU-54's lines say «1 fila»). */
const counted = (key: string, n: number) => (n === 1 ? `${key}.one` : key);

/**
 * What a step's calls to a model cost (AU-54, AU-57), each part plain text: «1 llamada al modelo · el modelo · 0,8 s»,
 * with the calls «Reintentar si el modelo falla» asked again beside them, and «recortó 3 textos» when texts went cut
 * to the reader's length (`AiRecord.cut`). With no record, only its time.
 */
export function aiCost(t: T, ai: AiRecord | undefined, ms: number, locale: string): string[] {
  const num = (n: number) => n.toLocaleString(locale);
  const parts: string[] = [];
  if (ai) {
    parts.push(t(counted("auto.did.calls", ai.calls), { n: num(ai.calls) }));
    // Of those calls, the ones «Reintentar si el modelo falla» asked again (decision 28): said beside them.
    if (ai.retried) parts.push(t(counted("auto.did.retried", ai.retried), { n: num(ai.retried) }));
    // One that answered in place of the step's own says in place of which and why (task 133).
    const named = (m: string) => {
      const x = ai.instead?.find((i) => i.model === m);
      if (!x) return calledModel(m);
      const [name, of] = standInNames(m, x.of, calledModel);
      return `${name} (${insteadText(t, of, x.why)})`;
    };
    if (ai.models.length > 0) parts.push(ai.models.map(named).join(", "));
  }
  parts.push(
    `${((ai?.ms ?? ms) / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`,
  );
  const pages = ai?.pages ?? 0;
  if (pages)
    parts.push(t(counted("auto.did.pages", pages), { n: num(pages), max: num(PAGE_TEXT_CHARS) }));
  const cut = (ai?.cut ?? 0) - pages;
  if (cut > 0) parts.push(t(counted("auto.did.cut", cut), { n: num(cut) }));
  return parts;
}

/**
 * «Lo que hizo» of one of the four readers (AU-57): one line with its cost, as an «Agente»'s head says it
 * (AU-54). Null when the test made no call to a model.
 */
export function readerDid(t: T, test: Pick<StepTest, "ai" | "ms">, locale: string): string | null {
  return test.ai ? aiCost(t, test.ai, test.ms, locale).join(" · ") : null;
}

/**
 * The cost beside an «Agente»'s «Se ejecuta» (AU-55, AU-206): «Llegaron 41 filas en la última prueba · hasta 20
 * llamadas a modelos por ejecución», or only the limit before any test. `over` when the limit cannot reach those rows
 * with «Una vez por fila» (one call a row at least): painted red, and nothing stops «Publicar» for it; what stops a
 * run is the limit, when it runs.
 */
export function runCost(
  t: T,
  rows: number | null,
  calls: number,
  perRow: boolean,
  locale: string,
): { text: string; over: boolean } {
  const limit = t(counted("auto.cost.calls", calls), { n: calls.toLocaleString(locale) });
  if (rows === null) return { text: cap(limit), over: false };
  return {
    text: `${t(counted("auto.cost.rows", rows), { n: rows.toLocaleString(locale) })} · ${limit}`,
    over: perRow && rows > calls,
  };
}

/**
 * «Lo que hizo» of an «Agente»'s test or run (AU-54), every line from the engine's record (`StepRecord.agent`), never
 * from the model: the screen paints them as plain text (A-01). Writes in a row to one collection with one state are
 * said together («Creó 3 filas en Notas»). In a test, what it would write says «Propondría…» when its cell asks and
 * «Crearía…» when it saves (`step`'s connection, as the draft holds it). Null when the test has no record.
 */
export function didLines(
  t: T,
  test: Pick<StepTest, "agent" | "ai" | "ms">,
  step: Step,
  locale: string,
  nameOf: (key: string) => string,
): AgentDid | null {
  const record: AgentRecord | undefined = test.agent;
  if (!record) return null;
  const number = new Intl.NumberFormat(locale);
  const num = (n: number) => number.format(n);
  const rounds = record.units.reduce((n, u) => n + u.rounds, 0);
  const head = [
    t(counted("auto.did.rounds", rounds), { n: num(rounds) }),
    ...aiCost(t, test.ai, test.ms, locale),
  ];
  const modeOf = (collection: string, action: WriteAction) => {
    const c = (step.connections ?? []).find((x) => x.collection === collection);
    const cell = c?.[action];
    return cell ? cell.mode : "ask";
  };
  const verbOf = (tool: string): string | null => {
    if (READ_OPS.includes(tool)) return t(`auto.did.verb.${tool}`);
    if (tool === "create" || tool === "update") return actionWord(t, tool);
    if (tool === "trash" || tool === "remove") return actionWord(t, "remove");
    return null;
  };
  const lineOf = (l: AgentLine, n: number): string => {
    switch (l.op) {
      case "find":
      case "get":
      case "count":
      case "sum": {
        const parts = [
          t(counted(`auto.did.${l.op}`, l.rows), {
            n: num(l.rows),
            name: nameOf(l.collection),
          }),
        ];
        if (l.where !== undefined && l.where !== null) parts.push(t("auto.conn.filtered"));
        if (l.limit !== undefined) parts.push(t("auto.conn.atMost", { n: num(l.limit) }));
        return parts.join(" · ");
      }
      case "create":
      case "update":
      case "remove": {
        const vars = {
          n: num(n),
          name: nameOf(l.collection),
          verb: actionWord(t, l.op),
        };
        if (l.state === "applied") return t(counted(`auto.did.applied.${l.op}`, n), vars);
        if (l.state === "asked") return t(counted(`auto.did.asked.${l.op}`, n), vars);
        if (l.state === "tested")
          return modeOf(l.collection, l.op) === "yes"
            ? t(counted(`auto.would.code.${l.op}`, n), vars)
            : t(counted(`auto.did.would.${l.op}`, n), vars);
        if (l.state === "failed") return t(counted("auto.did.failed", n), vars);
        return t(counted("auto.did.planned", n), vars);
      }
      case "refused": {
        // A read refused because its connection's «Leer» is «No» says that; with «Las hace este código», that it does
        // not read on its own (AU-198, AU-51): the engine has one key for both.
        const off = l.why === "read-off" && step.params[AGENT_PARAMS.reads] !== "code";
        const why = t(
          `auto.did.why.${off ? "action-off" : DID_WHY.includes(l.why) ? l.why : "other"}`,
        );
        const verb = verbOf(l.tool);
        if (verb === null) return t("auto.did.refused.tool", { tool: l.tool, why });
        return l.collection
          ? t("auto.did.refused", { verb, name: nameOf(l.collection), why })
          : t("auto.did.refused.nowhere", { verb, why });
      }
      case "code":
        return t(counted("auto.did.code", l.rows), { n: num(l.rows) });
      case "tool":
        return t(counted("auto.did.tool", l.rows), {
          name: l.name,
          n: num(l.rows),
        });
      case "hidden": {
        const own = l.integrity === "private";
        if (l.field === "")
          return t(own ? "auto.did.hidden.wholePrivate" : "auto.did.hidden.whole");
        return t(own ? "auto.did.hidden.private" : "auto.did.hidden", { field: l.field });
      }
    }
  };
  const sameWrite = (a: AgentLine, b: AgentLine) =>
    "state" in a &&
    "state" in b &&
    a.op === b.op &&
    a.collection === b.collection &&
    a.state === b.state;
  const many = record.units.length > 1;
  const units = record.units.slice(0, DID_UNITS).map((u, i) => {
    const lines: string[] = [];
    for (let k = 0; k < u.lines.length; ) {
      const l = u.lines[k] as AgentLine;
      let n = 1;
      while (k + n < u.lines.length && sameWrite(l, u.lines[k + n] as AgentLine)) n++;
      lines.push(lineOf(l, n));
      k += n;
    }
    for (const seen of u.seen)
      lines.push(
        t("auto.did.seen", {
          saw: num(seen.saw),
          of: num(seen.of),
        }),
      );
    if (u.more > 0) lines.push(t("auto.did.more", { n: num(u.more) }));
    const row = u.row ?? (many ? i : undefined);
    return {
      title: row === undefined ? null : t("auto.did.unit", { n: num(row + 1) }),
      lines,
    };
  });
  return { head: head.join(" · "), units, more: Math.max(0, record.units.length - DID_UNITS) };
}

/** Under 5 decisions a cell says no count (AU-208): too few to read anything from. */
export const COUNT_FROM = 5;

/**
 * What a cell says of his answers (AU-208): «Sí · en pausa» while paused, then its count, «18 de 20 aceptadas»
 * for «Preguntar» and «12 de 12 sin deshacer» for «Sí», from 5 decisions on. Only when the draft's cell still has
 * the published cell's mode: another mode is another count. Code's words over the server's numbers.
 */
export function learnedWords(
  t: T,
  cell: false | "ask" | "yes",
  count: { mode: "yes" | "ask"; decided: number; right: number; paused: boolean } | undefined,
): string[] {
  if (!count || cell !== count.mode) return [];
  const out: string[] = [];
  if (count.paused && count.mode === "yes") out.push(t("auto.conn.paused"));
  if (count.decided >= COUNT_FROM)
    out.push(
      t(count.mode === "ask" ? "inbox.learn.right" : "auto.conn.count.kept", {
        right: count.right,
        n: count.decided,
      }),
    );
  return out;
}

/**
 * What «Permiso» of a «Colección» says of his answers (AU-208): as a cell of the table does, and by its action when the
 * step has two («Crear o modificar»: «Crear: 18 de 20 aceptadas»).
 */
export function permissionWords(t: T, step: Step, counts: readonly CellCount[]): string[] {
  const cells = cellsOfStep(step);
  return cells.flatMap((c) =>
    learnedWords(
      t,
      c.mode,
      counts.find(
        (x) => x.step === c.step && x.collection === c.collection && x.action === c.action,
      ),
    ).map((words) => (cells.length > 1 ? `${columnWord(t, c.action)}: ${words}` : words)),
  );
}

/**
 * What the card of a run's proposal says of his answers (AU-208): «Has aceptado 18 de las últimas 20 de «Analista» en
 * Notas», a line a step, from `COUNT_FROM` on. A step that asks for two things in one collection says which.
 */
export function acceptedWords(t: T, lines: readonly AcceptedLine[]): string[] {
  const same = (a: AcceptedLine, b: AcceptedLine) =>
    a.step === b.step && a.collection === b.collection;
  return lines
    .filter((x) => x.decided >= COUNT_FROM)
    .map((x) => {
      const words = t("inbox.run.answers", {
        right: x.right,
        n: x.decided,
        step: x.stepName || t("auto.value.empty"),
        collection: x.collectionName,
      });
      return lines.filter((y) => same(x, y)).length > 1
        ? `${words} · ${columnWord(t, x.action)}`
        : words;
    });
}
