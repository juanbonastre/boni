/**
 * What «Ejecuciones» says of a run (docs/automatizaciones.md AU-99, AU-100, AU-18, AU-190; F14d P2): when it was, how
 * it ended, who started it and with which version, what it did in one line, and the words of a refused touch. All in
 * words of `i18n.ts`, from the run's summary (never its rows); a step is said by its name in the version that ran.
 */
import {
  type Automation,
  BONI_TRIGGER_OWNER,
  FAILURE_TYPE,
  FORGOTTEN,
  isChangeType,
  isTrigger,
  SITUATION_TYPE,
  type Step,
} from "@boni/automations";
import { civilFromDays, todayIn } from "@boni/calendar";
import type { PageButton } from "../core/pageLinks.ts";
import type { Refused, RunCount, RunSummary } from "./client.ts";
import { stepFailure } from "./failure.ts";
import { localeOf, rowsWords, type SaidNames, said, secsWords } from "./words.ts";

type T = (key: string, vars?: Record<string, string | number>) => string;
type Lang = "es" | "en";
/** What the server says of a line for the rows left out (runs.ts `keepMissed`). */
const MANY = "changes.many";

/** A run's moment as the list says it: «hoy, 09:12», «ayer, 19:44», «9 nov, 10:05», «9 nov 2025, 10:05». */
export function whenWords(t: T, lang: Lang, zone: string, at: number, now: number): string {
  const locale = localeOf(lang);
  const [day, today] = [todayIn(zone, at), todayIn(zone, now)];
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  if (day === today) return t("auto.runs.today", { time });
  if (day === today - 1) return t("auto.runs.yesterday", { time });
  const sameYear = civilFromDays(day).y === civilFromDays(today).y;
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** The run's moment in full, for its bar: «15 nov 2026, 09:12». */
export function fullWhen(lang: Lang, zone: string, at: number): string {
  return new Intl.DateTimeFormat(localeOf(lang), {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** Whether it has ended: only then is it undone, retried or said with its time. */
export const ended = (r: RunSummary) => r.state !== "queued" && r.state !== "running";
/**
 * Whether it went badly: a failure, an interruption, an hour it missed, or a state this app does not know. One that
 * waits for his answer, or that he cancelled, did not (AU-203), nor a mail's that waits for room to ask (AU-253).
 */
export const bad = (r: RunSummary) =>
  !r.held && r.state !== "done" && r.state !== "waiting" && r.state !== "cancelled" && ended(r);

/**
 * How it ended, in a few words (the list's second line, the bar's start): «Completada · 4,1 s», «Falló en «Analista» · 2,0 s»,
 * «Interrumpida en «Buscar»» (how long, when it is known), «En ejecución: «Buscar»», «En cola», «Omitida: …», «Esperando respuesta · hasta …».
 */
export function howWords(
  t: T,
  lang: Lang,
  r: RunSummary,
  nameOf: (step: string) => string | undefined,
  zone?: string,
): string {
  // A mail's that waits for room to ask, or waited (AU-253): the server keeps it as failed, and nothing failed.
  if (r.held) return t(`auto.run.how.held.${r.held}`);
  const secs = r.ms !== null ? ` · ${secsWords(t, lang, r.ms)}` : "";
  // A step the document no longer names is left unsaid, never shown by its id.
  const id = r.error?.step ?? r.step;
  const at = id ? nameOf(id) : undefined;
  switch (r.state) {
    case "queued":
      return t("auto.run.how.queued");
    case "running":
      return at ? t("auto.run.how.runningAt", { step: at }) : t("auto.run.how.running");
    case "done":
      // A «Preguntar» that ended by «sin respuesta» says so (AU-125, AU-203), never only «Completada».
      if (!r.test && r.line?.noAnswer) return `${t("auto.run.how.noAnswer")}${secs}`;
      if (!r.test && r.line?.noText) return `${t("auto.run.how.noText")}${secs}`;
      return `${t(r.test ? "auto.run.how.test" : "auto.run.how.done")}${secs}`;
    case "interrupted":
      return `${at ? t("auto.run.how.interruptedAt", { step: at }) : t("auto.run.how.interrupted")}${secs}`;
    case "missed":
      // Rows left out, too many at once (AU-113): the server says how many.
      if (r.error?.message === MANY) {
        const n = Number((r.error as { left?: number }).left ?? 0);
        return t(n === 1 ? "auto.run.how.left.one" : "auto.run.how.left", { n });
      }
      if (r.startedBy === FORGOTTEN) return t("auto.run.how.left.out");
      return t(r.startedBy === SITUATION_TYPE ? "auto.run.how.late" : "auto.run.how.missed");
    case "waiting":
      // It waits for the one it called (AU-112), or for an hour (AU-119): for no answer of his.
      if (r.line?.waits === "automation") return t("auto.run.how.waitingOther");
      if (r.line?.waits === "time")
        return r.until != null && zone
          ? t("auto.run.how.waitingTime", { when: fullWhen(lang, zone, r.until) })
          : t("auto.run.how.held.waiting");
      // Until when it waits for an answer (AU-203), in the device's zone; without it, only that it waits.
      return r.until != null && zone
        ? t("auto.run.how.waitingUntil", { when: fullWhen(lang, zone, r.until) })
        : t("auto.run.how.waiting");
    case "cancelled":
      return `${t("auto.run.how.cancelled")}${secs}`;
    default:
      // "failed", and a state a newer server may give: said as a failure, never as nothing.
      return `${at ? t("auto.run.how.failedAt", { step: at }) : t("auto.run.how.failed")}${secs}`;
  }
}

/** What of a page starts an automation (AU-116): «Botón «Repasar» de «Gastos»», «Control …», «Al abrir …». */
export const startedByWords = (t: T, b: PageButton): string =>
  t(
    b.event === "change"
      ? "auto.run.by.control"
      : b.event === "open"
        ? "auto.run.by.open"
        : "auto.run.by.button",
    { button: b.button, page: b.title || t("page.untitled") },
  );

const HOW_CHANGED = ["created", "updated", "trashed", "file"];
/**
 * What started it when it was not a page: the one that called it (AU-112) or failed (AU-118), the assistant (AU-142), the
 * row that changed (AU-113, AU-117), its hour, a situation, or his hand.
 */
function byWords(t: T, r: Pick<RunSummary, "startedBy" | "from" | "assistant" | "change">): string {
  if (r.assistant) return t("auto.run.by.assistant");
  if (r.change && HOW_CHANGED.includes(r.change.what))
    return t(`auto.run.by.change.${r.change.what}`, { collection: r.change.name });
  if (isChangeType(r.startedBy) || r.startedBy === SITUATION_TYPE || r.startedBy === FORGOTTEN)
    return t(`auto.run.by.${r.startedBy}`);
  if (r.from && (r.startedBy === "automation" || r.startedBy === "failure"))
    return t(`auto.run.by.${r.startedBy}`, { name: r.from.name || t("auto.call.gone") });
  return t(r.startedBy === "schedule" ? "auto.run.by.schedule" : "auto.run.by.user");
}

/** Who started it and which version ran (the list's third line): «Manual · versión 3 · reintento». */
export function whoWords(t: T, r: RunSummary): string {
  if (r.test) return t("auto.run.by.test");
  const parts = [
    // A page's button (AU-111), control or opening (AU-116), as they were called when it started.
    r.page ? startedByWords(t, r.page) : byWords(t, r),
  ];
  if (r.version !== null) parts.push(t("auto.run.by.version", { n: r.version }));
  if (r.retryOf) parts.push(t("auto.run.by.retry"));
  return parts.join(" · ");
}

/** One count of the line: «Creó 1 fila en Tareas», «Propuso modificar 12 filas en Gastos». */
function countWords(
  t: T,
  lang: Lang,
  c: RunCount,
  asked: boolean,
  names: (key: string) => string | undefined,
) {
  const collection = names(c.collection) ?? c.name ?? t("auto.run.did.gone");
  return t(`auto.run.${asked ? "asked" : "did"}.${c.action}`, {
    rows: rowsWords(t, lang, c.n),
    collection,
  });
}

/** Why something of a model's answer could not be used (packages/agent `LEFT_WHY`); any other code says nothing. */
const LEFT = [
  "answer",
  "shape",
  "actor",
  "kind",
  "title",
  "link",
  "due",
  "time",
  "count",
  "option",
  "box",
  "cut",
] as const;
const leftReasons = (t: T, codes: readonly string[]): string =>
  LEFT.filter((c) => codes.includes(c))
    .map((c) => t(`auto.run.left.${c}`))
    .join(", ");

/** «Dejó fuera 2 cosas que no valían: un enlace en un título, una hora que no existe» (task 345); null when nothing. */
function leftWords(t: T, lang: Lang, left: Record<string, number> | undefined): string | null {
  const n = Object.values(left ?? {}).reduce((sum, x) => sum + x, 0);
  if (!left || !n) return null;
  const said = t(n === 1 ? "auto.run.left.one" : "auto.run.left", {
    n: n.toLocaleString(localeOf(lang)),
  });
  const reasons = leftReasons(t, Object.keys(left));
  return reasons ? `${said}: ${reasons}` : said;
}

/**
 * What it did, in one line (AU-99), from what the log says it saved and what it proposed: «Creó 1 fila en Tareas ·
 * con datos de fuera», «Propuso modificar 12 filas en Gastos», «Sin cambios». A proposal is counted, and nothing
 * more is promised of it (it waits for the owner, S3). Null while it runs, and for a test, which saves nothing; while it
 * waits for an answer, only what it saved so far (AU-203).
 */
export function didWords(
  t: T,
  lang: Lang,
  r: RunSummary,
  names: (key: string) => string | undefined,
): string | null {
  if (r.test || !ended(r) || r.state === "missed" || r.held) return null;
  const line = r.line;
  // While it waits for an answer its proposal is not made yet (AU-203): only what it saved so far, if anything.
  const waiting = r.state === "waiting";
  const parts = [
    ...(line?.writes ?? []).map((c) => countWords(t, lang, c, false, names)),
    ...(waiting ? [] : (line?.asked ?? [])).map((c) => countWords(t, lang, c, true, names)),
  ];
  if (line?.prepared) parts.push(t("auto.prepared.left"));
  const left = leftWords(t, lang, line?.left);
  if (!parts.length && !waiting) parts.push(t("auto.run.did.nothing"));
  if (left) parts.push(left);
  if (!parts.length) return null;
  // What an «Agente» saved without asking, an AI chose (AU-200, AU-204): said in the same line, before «con datos de fuera».
  if (line?.byAgent && line.writes.length) parts.push(t("auto.conn.byAgent"));
  if (line?.outside) parts.push(t("auto.run.did.outside"));
  return parts.join(" · ");
}

/**
 * Why it failed, in words (A-34), as the failure says it in the editor (`failure.ts`): an AI step's or a Boni piece's
 * reason (AU-59, task 189: a key the provider refused, and whose), not their general `other`. Of a mail's that waits
 * for room to ask (AU-253), what it waits for and that it is read alone.
 */
export function failureWords(
  t: T,
  lang: Lang,
  r: RunSummary,
  names: SaidNames = {},
): string | null {
  if (r.held)
    return t(`auto.run.held.${r.held}`, { max: Number(r.error?.people?.detail?.max ?? 20) });
  if (r.error?.message === MANY) return null;
  const f = stepFailure(r.error);
  if (!f || typeof f.code !== "string") return null;
  const text = said(t, "failure", f as never, localeOf(lang), names);
  // What of the answer was of no use (task 345), when the server says it.
  const why = r.error?.failure?.detail?.why;
  const reasons =
    typeof why === "string" && /^boni: model-bad-answer$/.test(r.error?.message ?? "")
      ? leftReasons(t, why.split(","))
      : "";
  return reasons ? `${text}: ${reasons}` : text;
}

/**
 * The triggers «Ejecutar» may start from (AU-97): every one but those only Boni's code fires, which the server refuses
 * by hand (AU-220), a failure, which only a failure gives (AU-118), and a change of his data (AU-113). None: nothing
 * offers «Ejecutar» (task 222).
 */
export const handTriggers = (doc: Automation): Step[] =>
  doc.steps.filter(
    (s) =>
      isTrigger(s) &&
      !BONI_TRIGGER_OWNER[s.type] &&
      s.type !== FAILURE_TYPE &&
      !isChangeType(s.type),
  );

/** The words of a refused touch of a run (S2's `RunRefusal`): «No se pudo deshacer: «Comprar pan» cambió después». */
export function runRefusedWords(t: T, r: Refused): string {
  switch (r.refused) {
    case "not-personal":
      return t("mail.error.personal-device-only");
    case "changed":
      return t("auto.undo.changed", { title: r.title ?? "" });
    case "nothing":
      return t("auto.undo.nothing");
    case "not-waiting":
      return t("auto.undo.notWaiting");
    case "test":
      return t("auto.retry.test");
    case "untested":
      return t("auto.pin.untested");
    case "off":
      return t("auto.run.off");
    case "running":
      return t("auto.run.running");
    // «Reintentar» of one that a change started, its row deleted since (AU-113).
    case "no-row":
      return t("row.start.gone");
    default:
      return t("error.generic");
  }
}
