/**
 * A run in words, the same everywhere (task 90; decided 2026-11-06: the Recorrido said `entities.get`, `$mail` and «P20»
 * where the map said «Leer» and «Regla del remitente»): each step by the name the map and the editor give it, what came
 * of it, and in one line what it does; what it read, wrote, proposed and decided, and its models with their cost. The
 * Registro, the map's run card and «Copiar» say it so. Text from a mail or a model stays text.
 */
import { MODEL_ROLES, oneOf } from "@boni/entities/shared";
import { changeWords, type MapNode, type RunDetail, type RunStep } from "./agent.ts";
import { day, dayAndTime, localeOf, money, wholeNumber } from "./format.ts";
import { standInNames } from "./modelChoices.ts";
import { maybeYear } from "./years.ts";

type T = (k: string, p?: Record<string, string | number>) => string;
const or = (t: T, k: string, fallback: string) => {
  const v = t(k);
  return v === k ? fallback : v;
};

/**
 * A step's name, the one the map, a run's path, the Registro and «Copiar» give it (I-27): a reader's
 * in a word («Lectora»), a tool's title («Crear»), a question or a reply; its id only when Boni has no name for it.
 */
export function stepName(t: T, s: { op: string; what: string; title?: string | null }): string {
  if (s.op === "read") return or(t, `flow.node.${s.what}`, s.what);
  if (s.op === "call") return s.title ?? s.what;
  if (s.op === "ask") return t("flows.op.ask");
  if (s.op === "reply") return t("flows.op.reply");
  if (s.op === "agent") return t("flows.op.agent");
  return s.what;
}

/** What a step does, in one line (`flow.desc.<reader or tool>`, a question's or a reply's), or null when none. */
export function stepDesc(t: T, s: Pick<RunStep, "op" | "what">): string | null {
  if (s.op === "ask" || s.op === "reply") return or(t, `flow.desc.op.${s.op}`, "") || null;
  if (s.op !== "read" && s.op !== "call") return null;
  const k = `flow.desc.${s.what}`;
  const v = t(k);
  return v === k ? null : v;
}

/**
 * Why a step stopped, in words: a safety rule («P2-untrusted-destination»), the owner's own stop, or a fault. The code
 * itself is the policy's and the engine's, not the user's: only «Copiar» carries it, to fix what failed.
 */
export function whyText(t: T, code: string): string {
  // Stopped by the owner, by shape: runs kept from before task 193 carry an older spelling of the same code.
  if (code.startsWith("stopped-by-")) return t("run.why.stopped-by-owner");
  // The month's budget (Ajustes → Modelos), a day's own (P13) and a request's limits (P12) are limits, not safety rules.
  if (code === "P13-month-budget") return t("run.why.monthBudget");
  if (/^P13(-|$)/.test(code)) return t("run.why.budget");
  if (/^P12(-|$)/.test(code)) return t("run.why.limit");
  // A reader whose answer the code refused twice, the second time with its input shortened (AU-59, task 124): which
  // reader, by the name the map gives it, and why, from the engine's closed lists.
  const reader = /^reader-failed:([a-z_]{1,30}):([a-z-]{1,20})$/.exec(code);
  if (reader)
    return t("run.why.reader", {
      reader: or(t, `flow.node.${reader[1]}`, reader[1] ?? ""),
      why: or(t, `run.why.reader.${reader[2]}`, t("run.why.reader.shape")),
    });
  // A row «De la cuenta» left «Sin modelo»: no model was asked, so none failed to answer.
  if (code === "model-none-left") return t("run.why.noneLeft");
  // A model call that failed or that the provider refused (task 124): the reason from the provider's closed list
  // (`refusedCode`), and anything else (`model-http-400-invalid-request`, `model-failed`) as «refused» with no words of
  // the provider's.
  const model = /^model-([a-z0-9-]{1,30})$/.exec(code);
  if (model)
    return t("run.why.model", {
      why: or(t, `run.why.model.${model[1]}`, t("run.why.model.other")),
    });
  // The policy's rules (P…) and the readers' (R…: what a model may read).
  if (/^[PR]\d+(-|$)/.test(code)) return t("run.why.rule");
  return or(t, `run.why.${code}`, t("run.why.fault"));
}

/**
 * Why an evaluation's case failed, in words (task 132): «<who>: <what>», who the use whose call failed by the label the
 * page gives it («Agente», «Lector»…) or «Proveedor», what from the evaluation's closed list, or for a provider (and a
 * call cut off or refused) the words a run that stopped on that code gets (`run.why.model.*`). Only fixed codes are
 * mapped: anything else, a model's or a provider's text included, is never painted (null).
 */
export function evalFailText(t: T, f: { who: string; what: string } | undefined): string | null {
  if (!f || !/^[a-z0-9-]{1,30}$/.test(f.what)) return null;
  const who =
    f.who === "provider"
      ? t("models.fail.provider")
      : oneOf(MODEL_ROLES, f.who)
        ? t(`models.role.${f.who}`)
        : null;
  if (!who) return null;
  const own = t(`models.fail.${f.what}`);
  const what =
    own !== `models.fail.${f.what}`
      ? own
      : or(t, `run.why.model.${f.what}`, t("run.why.model.other"));
  return `${who}: ${what}`;
}

/** What came of a whole run, in a word or two: «Hecho», «Parado: …» (its code only where it helps, `withCode`). */
export function runStatusLine(t: T, status: string, withCode = false): string {
  if (status === "done") return t("run.node.allow");
  if (status === "stopped" || status.startsWith("stopped:")) {
    const code = status.slice("stopped:".length);
    if (status === "stopped" || !code) return t("run.node.deny");
    const why = whyText(t, code);
    return t("run.node.stopped", { why: withCode ? `${why} (${code})` : why });
  }
  return or(t, `log.status.${status}`, status);
}

/** What came of a step in a run, in a word or two (no rule codes: they are the policy's, not the user's). */
/** The step a run stopped at: the last one an error, a denial or a piece that ended it left; null when none did. */
export function stopStep(
  steps: readonly Pick<RunStep, "id" | "error" | "decision">[],
): string | null {
  const stop = steps.filter(
    (x) => !!x.error || x.decision === "deny" || x.decision === "stopped" || x.decision === "end",
  );
  return stop.at(-1)?.id ?? null;
}

export function runStepLine(t: T, s: Pick<RunStep, "error" | "decision">): string {
  if (s.error) return t("run.node.stopped", { why: whyText(t, s.error) });
  if (s.decision === null) return t("run.node.never");
  return or(t, `run.node.${s.decision}`, s.decision);
}

export interface RunWords {
  steps: {
    id: string;
    name: string;
    line: string;
    desc: string | null;
    answers: string[];
    /** Why it stopped, as the engine says it (only «Copiar» shows it). */
    code: string | null;
  }[];
  read: string[];
  did: string[];
  proposed: string[];
  decided: string[];
  models: string[];
}

/** «en lugar de Claude Opus 5.5: la cuenta del proveedor no tiene saldo» (task 133): `of` as it is called. */
export const insteadText = (t: T, of: string, why: string): string =>
  t("model.instead", { of, why: refusedWhy(t, why) });
/** Why a provider refused the account, by its fixed code. */
export const refusedWhy = (t: T, why: string): string =>
  or(t, `run.why.model.${why}`, t("run.why.model.other"));

/** The run's words: its steps, then what it read, did, proposed and decided, and its models. */
export function runWords(t: T, d: RunDetail, money: (usd: number) => string): RunWords {
  const area = (a: string) => or(t, `log.area.${a}`, a);
  return {
    steps: d.steps.map((s) => ({
      id: s.id,
      name: [stepName(t, s), ...(s.said ?? [])].join(" "),
      line: runStepLine(t, s),
      desc: stepDesc(t, s),
      answers: s.answers,
      code: s.error,
    })),
    read: d.read.map(
      (r) =>
        `${r.collection}: ${r.titles.map((x) => `«${x}»`).join(", ")}${r.n > r.titles.length ? ` +${r.n - r.titles.length}` : ""}`,
    ),
    did: d.changes.map(
      (c) => `${changeWords(t, c)}${c.undone ? ` ${t("log.change.undone")}` : ""}`,
    ),
    proposed: d.proposals.map((p) => `«${p.title}» · ${t(`log.proposal.${p.status}`)}`),
    decided: d.decisions.map(
      (x) =>
        `${area(x.area)} · ${Math.round(x.p * 100)} % · ${t(`log.outcome.${x.outcome}`)}${x.result ? ` · ${t(`log.judged.${x.result}`)}` : ""}`,
    ),
    models: d.models.map((m) => {
      const [name, of] = standInNames(m.model, m.instead?.of ?? "");
      return `${or(t, `log.role.${m.role}`, m.role)} · ${name} · ${m.input} → ${m.output}${m.cost !== null ? ` · ${money(m.cost)}` : ""}${m.instead ? ` · ${insteadText(t, of, m.instead.why)}` : ""}`;
    }),
  };
}

/**
 * Dollars as every place says them (the map, a run, the Registro): cents, and a small amount to its first
 * figures («0,004 US$», never «0,00 US$»).
 */
export function moneyText(lang: string, usd: number): string {
  return new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(usd) > 0 && Math.abs(usd) < 0.1 ? 4 : 2,
  }).format(usd);
}

/** The run as text to paste in a chat (`Copiar`): the same words, one per line. */
export function runCopy(t: T, d: RunDetail, w: RunWords, when: string): string {
  const lines = [
    `Boni · ${t("log.trace")} · ${runStatusLine(t, d.status, true)} · ${when} (${t("log.copyNote")})`,
    ...(d.request !== null ? [`${t("log.request")}: ${d.request}`] : []),
    `${t("log.steps")}:`,
    ...w.steps.flatMap((s, i) => [
      `${i + 1}. ${s.name} — ${s.line}${s.code ? ` (${s.code})` : ""}`,
      ...(s.desc ? [`   ${s.desc}`] : []),
      ...s.answers.map((a) => `   ${t("log.answer")}: ${a}`),
    ]),
    ...(
      [
        [t("log.read"), w.read],
        [t("log.did"), w.did],
        [t("log.proposed"), w.proposed],
        [t("log.decisions"), w.decided],
        [t("log.models"), w.models],
      ] as const
    ).flatMap(([name, items]) => (items.length ? [`${name}:`, ...items.map((x) => `- ${x}`)] : [])),
  ];
  return lines.join("\n");
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const CIVIL_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isAmount = (v: unknown): v is { amount: number; currency: string } =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as { amount?: unknown }).amount === "number" &&
  typeof (v as { currency?: unknown }).currency === "string";
/**
 * A value as text, as a person reads it and as the tables write it (task 309): an instant or a day as a date in the
 * user's language and zone, never in ISO form (decided 2026-11-02); a number, an amount of money, several values
 * joined; the rest as it is. `year`: whether a number is known to be a year, or not to be (core/years.ts).
 */
export function valueText(v: unknown, lang: string, year: boolean | null = null): string {
  const locale = localeOf(lang);
  if (typeof v === "string" && INSTANT.test(v)) {
    const ms = Date.parse(v);
    if (!Number.isNaN(ms)) return dayAndTime(ms, locale);
  }
  if (typeof v === "string" && CIVIL_DAY.test(v)) return day(v, locale);
  if (typeof v === "number") return (year ?? maybeYear(v)) ? String(v) : wholeNumber(v, locale);
  if (Array.isArray(v)) return v.map((x) => valueText(x, lang, year)).join(", ");
  if (isAmount(v)) return money(v.amount, { currency: v.currency, locale });
  if (typeof v === "boolean") return v ? "✓" : "✗";
  return typeof v === "string" ? v : JSON.stringify(v);
}

/** A map node's name: its own (a collection, a flow, a page, an assistant), or Boni's word for it (the map, a chat). */
export function mapNodeName(t: T, n: Pick<MapNode, "kind" | "code" | "name">): string {
  if (n.kind === "actor" && n.code === "assistant")
    return t("map.node.assistant", { name: n.name ?? "" });
  if (n.name) return n.name;
  // A page's block with no title: its kind («Cifra», «Base de datos», «Control»).
  if (n.kind === "block") return t(`block.kind.${n.code ?? "text"}`);
  return t(`map.node.${n.code ?? n.kind}`);
}
