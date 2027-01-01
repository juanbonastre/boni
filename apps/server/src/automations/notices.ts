/**
 * What a run tells when it ends (docs/automatizaciones.md AU-102, AU-167; decision 12 of §10). Only a real run that
 * started alone (`startedBy` one of `ALONE`, and not a retry: a retry is the owner's touch) tells anything; one his
 * hand started says it on its screen, and one another automation called is told by that one's (AU-112).
 *
 * - **A failure** (failed, interrupted, or an hour that did not run) tells once per streak: it tells when the run
 *   before it that marks the streak (store's `streakMark`) ended well, ran another version, or there is none. It goes
 *   to the app and to the phone (`AgentHost.notify`): the only thing of a run that reaches the phone.
 *   A mail of «Leer correo» that waits because 20 runs are without an answer did not fail (mailAgain.ts, AU-253): it
 *   tells the same two ways that mail waits, once while any does, and marks no streak. One left unread for good,
 *   its tries spent, tells too, once for each, in the middle of a streak as well (`lost`).
 * - **What it saved** tells once per run, in the app only: the counts and the collections' names of its line, with
 *   «Deshacer» beside it (the screen's).
 *
 * The words are the code's: the automation's and the step's names, and the reason from a closed list by the failure's
 * code. Never the message a code threw, what «Parar con error» says, or a row's value, which may come from outside;
 * and the same words whether the row a write missed exists or not (AU-177). Every text is plain text. The notice is
 * kept with the run (`notice`), so its line says it however late the app looks.
 */

import {
  ASK_LIMITS,
  CHANGE_TYPE,
  type CodeFailureCode,
  parseAutomation,
  SITUATION_TYPE,
  type StepError,
  type StepFailureCode,
  UPLOAD_TYPE,
  type WebFailureCode,
} from "@boni/automations";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { MAIL_FLOW } from "../boniIds.ts";
import { firstHeld, mailLeft, NO_ROOM, noRoom } from "./mailAgain.ts";
import type { RunCount, RunLine } from "./runs.ts";

/** `held`: mail waits for his answers (AU-253). `paused` and `suggested` are what Boni learned of a cell (learning.ts, AU-209, AU-210): in the app only. */
export type NoticeKind = "failed" | "held" | "wrote" | "paused" | "suggested";

/** What a run told (AU-102, AU-167), as kept with it. */
export interface RunNotice {
  kind: NoticeKind;
  text: string;
  /** A mail of «Leer correo» was left unread for good: said whatever else explains it (task 345). */
  lost?: true;
  /** It was not sent: something already told explained it (health.ts, task 208). The streak is still to be told. */
  explained?: boolean;
}

/** A notice on the account's stream: what told it, so the app opens that run. */
export interface AutomationNotice extends RunNotice {
  automation: string;
  run: string;
}

/**
 * Why a step failed, in a few words, by its code (failures.ts, code.ts): with no parameter, so nothing a row, a code or
 * a page wrote reaches a notice. The screen says more (boni-web's `auto.failure.*`).
 */
export const NOTICE_REASONS: Record<StepFailureCode | CodeFailureCode, string> = {
  "cite.unknownStep": "cita un paso que no existe",
  "cite.notRun": "cita un paso que no se ejecutó antes",
  "cite.noRows": "un paso que cita no dio filas",
  "cite.noPair": "no se sabe qué fila de un paso citado es la suya",
  "cite.noCurrentRow": "no hay una fila actual que citar",
  "policy.denied": "Boni no lo permite",
  "permission.denied": "no tiene permiso en esa colección",
  "policy.waits": "necesitaría tu permiso, y una lectura no puede esperar",
  "row.changed": "la fila cambió desde que se leyó",
  "row.missing": "la colección no tiene esa fila",
  "row.many": "coinciden varias filas y solo puede ser una",
  "row.notSaved": "la fila que llega no es de su colección",
  "row.matchUnwritten": "un campo para buscar no está entre los que escribe",
  "value.type": "un valor no es del tipo que hace falta",
  stopped: "lo paró «Parar con error»",
  "run.limit": "llegó a un límite de la ejecución",
  other: "el paso falló",
  "call.gone": "la automatización que llama ya no está",
  "call.off": "la automatización que llama está apagada",
  "call.closed": "la automatización que llama ya no deja que la inicien otras",
  "call.chain": "las llamadas de una a otra se pasan de tres o vuelven al principio",
  "call.fields": "la automatización que llama pide otros campos",
  "call.many": "llamaría a otra demasiadas veces",
  "call.failed": "la automatización que llama falló",
  "call.cancelled": "la automatización que llama se canceló mientras esperaba",
  "call.asks": "la automatización que llama se para a esperar, y una prueba no espera",
  "wait.value": "no se sabe hasta cuándo esperar",
  "wait.long": "esperaría más de 30 días",
  "batch.size": "el tamaño de las tandas no vale",
  "batch.waits": "algo esperaría dentro de «Por tandas»",
  "mailReply.off": "no hay un buzón conectado",
  "mailReply.day": "ya se han preparado todas las respuestas de hoy",
  "mailReply.closed": "Boni no puede leer ese correo",
  "code.threw": "el código falló",
  "code.limit": "el código se pasó de un tope",
  "code.result": "el código no devuelve lo que el paso toma",
  "code.frozen": "el código cambia algo que solo puede leer",
  "code.read.notConnected": "el código lee una colección a la que el paso no está conectado",
  "code.read.query": "el código pide una lectura que no vale",
  "code.unavailable": "ahora no se puede ejecutar código",
  "code.write.unseen": "el código guarda algo que no se vio al publicar",
  "code.write.notAllowed": "la conexión no le deja guardar eso",
  "code.write.outside": "el código guarda fuera de las filas que su conexión le deja",
  "code.write.hidden": "el código guarda un campo que su conexión no le deja ver",
  "code.write.request": "el código pide guardar algo que no vale",
};

const FAILED = new Set(["failed", "interrupted", "missed"]);

/** The end that marks no streak, by automation: a mail's that waits. */
const NO_ROOM_OF: Readonly<Record<string, string | undefined>> = { [MAIL_FLOW]: NO_ROOM };

const ALONE: ReadonlySet<string> = new Set([
  "schedule",
  "failure",
  CHANGE_TYPE,
  UPLOAD_TYPE,
  SITUATION_TYPE,
]);
/** A run that started alone, real and not a retry: the only one that tells (AU-102, AU-167). */
const alone = (r: AutomationRunRow) => !r.test && ALONE.has(r.startedBy) && r.retryOf === null;

/** The automation's name as the list says it (its draft's), or its version's. */
function nameOf(store: UserStore, r: AutomationRunRow, doc: { name: string } | null): string {
  return store.journal.automationDraft(r.automation)?.name || doc?.name || "Una automatización";
}

function docOf(store: UserStore, r: AutomationRunRow) {
  if (r.version === null) return null;
  const v = store.journal.automationVersion(r.automation, r.version);
  if (!v) return null;
  try {
    return parseAutomation(JSON.parse(v.doc));
  } catch {
    return null;
  }
}

/** Why a web gave no rows (IN-09): what the site wrote in its answer is never here, only its number and its name. */
export const WEB_REASONS: Record<WebFailureCode, string> = {
  "web.address": "falta la dirección",
  "web.permission": "esa dirección no tiene permiso",
  "web.off": "las consultas a webs están apagadas",
  "web.changed": "la automatización cambió mientras se pedía la web",
  "web.start": "así iniciada no puede consultar webs",
  "web.today": "ya se han pedido todas las webs de hoy",
  "web.silent": "la web no contestó",
  "web.status": "la web contestó con un error",
  "web.moved": "la web envía a otro sitio",
  "web.keyMoved": "la web envía a otra dirección, y con clave no se sigue",
  "web.key": "la web no acepta la clave",
  "web.noKey": "la clave de esa web ya no está",
  "web.keySite": "la clave es de otro sitio",
  "web.private": "esa dirección lleva a una red privada",
  "web.certificate": "el certificado de la web no vale",
  "web.large": "la respuesta de la web es demasiado grande",
  "web.type": "la web no contestó con datos",
  "web.page": "la web contestó con una página y no con datos",
  "web.notPage": "la dirección no lleva a una página con texto",
  "web.noText": "la página no trae texto",
  "web.list": "la lista elegida no está en la respuesta",
  "web.empty": "la lista llegó vacía",
  "web.many": "la web dio demasiadas filas",
  "web.columns": "la web dio demasiadas columnas",
  "web.field": "falta un campo necesario en lo que llegó",
  "web.untested": "hay que probar ese paso en la app",
};

/** Why it failed, by code: a code's own failure (`why`) first, then the step's; a run refused before it ran. */
function reasonOf(error: (StepError & { refused?: unknown }) | null): string {
  if (!error) return NOTICE_REASONS.other;
  if (error.refused) return "no pudo empezar";
  if (error.web) {
    const { status } = error.web.detail ?? {};
    return error.web.code === "web.status" && typeof status === "number"
      ? `la web contestó ${status}`
      : (WEB_REASONS[error.web.code] ?? NOTICE_REASONS.other);
  }
  const code = (error.why?.code ?? error.failure?.code) as keyof typeof NOTICE_REASONS | undefined;
  return (code && NOTICE_REASONS[code]) || NOTICE_REASONS.other;
}

const rows = (n: number) => (n === 1 ? "1 fila" : `${n} filas`);
function said(c: RunCount): string {
  const where = c.name ?? c.collection;
  if (c.action === "create") return `creó ${rows(c.n)} en ${where}`;
  if (c.action === "update") return `modificó ${rows(c.n)} en ${where}`;
  return `mandó a la papelera ${rows(c.n)} de ${where}`;
}
const listed = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;

/** How many rows a line of what a change left out says (`keepMissed`); null for any other. */
const leftOf = (r: AutomationRunRow): number | null =>
  r.error ? ((JSON.parse(r.error) as { left?: number }).left ?? null) : null;

/** Which automation failed, in which step and why, in the code's words: what «Falla una automatización» gives (AU-118). */
export function failureOf(
  store: UserStore,
  r: AutomationRunRow,
): { name: string; step: string | null; reason: string } {
  const doc = docOf(store, r);
  const name = nameOf(store, r, doc);
  if (r.state === "missed") {
    const left = leftOf(r);
    return {
      name,
      step: null,
      reason: left
        ? `no corrió con ${rows(left)}: cambiaron demasiadas a la vez`
        : r.startedBy === SITUATION_TYPE
          ? "no corrió: Boni lo supo demasiado tarde"
          : "no corrió a su hora: Boni estaba apagado",
    };
  }
  const step = (r.step && doc?.steps.find((s) => s.id === r.step)?.name) || null;
  if (r.state === "interrupted")
    return { name, step, reason: "se cortó: Boni se apagó mientras corría" };
  let error: (StepError & { refused?: unknown }) | null = null;
  try {
    error = r.error ? JSON.parse(r.error) : null;
  } catch {
    error = null;
  }
  return { name, step, reason: reasonOf(error) };
}

/** The words of a failure (AU-102). */
function failureText(store: UserStore, r: AutomationRunRow): string {
  const { name, step, reason } = failureOf(store, r);
  if (r.state === "missed") return `${name} ${reason}.`;
  const at = step ? ` en «${step}»` : "";
  if (r.state === "interrupted") return `${name} se cortó${at}: Boni se apagó mientras corría.`;
  return `${name} falló${at}: ${reason}.`;
}

/** What a run that ended tells, if anything: read from what the store kept of it. */
export function noticeOf(store: UserStore, r: AutomationRunRow): RunNotice | null {
  if (!alone(r)) return null;
  if (noRoom(r)) {
    if (firstHeld(store, r, r.ended ?? r.at))
      return {
        kind: "held",
        text: `${nameOf(store, r, docOf(store, r))} tiene correo en espera: ya hay ${ASK_LIMITS.waiting} preguntas sin contestar. Lo leerá por su cuenta cuando contestes alguna.`,
      };
  } else if (FAILED.has(r.state)) {
    // One mail given up is said once, in the middle of a streak too (task 345): nothing else will say it was not read.
    const mail = mailLeft(store, r, r.ended ?? r.at);
    if (mail === "lost")
      return {
        kind: "failed",
        lost: true,
        text: `${nameOf(store, r, docOf(store, r))} dejó un correo sin leer: lo intentó varias veces y ninguna salió bien. Ábrelo desde aquí o prueba otra vez con «Reintentar».`,
      };
    const before = store.journal.streakMark(r.id, NO_ROOM_OF[r.automation]);
    const opens =
      !before ||
      before.state === "done" ||
      before.version !== r.version ||
      !!before.notice?.includes('"explained":true');
    if (opens && mail === "again")
      return {
        kind: "failed",
        text: `${nameOf(store, r, docOf(store, r))} no pudo leer un correo: la respuesta del modelo no valió. Lo leerá otra vez por su cuenta.`,
      };
    if (opens) return { kind: "failed", text: failureText(store, r) };
  }
  let line: RunLine | null = null;
  try {
    line = r.line ? (JSON.parse(r.line) as RunLine) : null;
  } catch {
    line = null;
  }
  if (!line?.writes.length) return null;
  const name = nameOf(store, r, docOf(store, r));
  return { kind: "wrote", text: `${name} ${listed(line.writes.map(said))}.` };
}

/** Works out what a run that just ended tells and keeps it with the run; null when it tells nothing. */
export function keepNotice(store: UserStore, run: string): AutomationNotice | null {
  const r = store.journal.automationRun(run);
  if (!r || r.state === "queued" || r.state === "running") return null;
  const n = noticeOf(store, r);
  if (!n) return null;
  store.journal.setAutomationRunNotice(run, JSON.stringify(n));
  return { ...n, automation: r.automation, run };
}
