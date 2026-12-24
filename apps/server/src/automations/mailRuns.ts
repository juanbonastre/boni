/**
 * His own automations that start with «Llega un correo» (AU-220, AU-253; decided 2026-12-04): each new
 * mail goes through every one of them by itself, once «Leer correo» has had its turn with that mail, one run per mail
 * and automation, in the account's lane (`runBoni`, with the same row «Leer correo» gets). Past an automation's day cap
 * the mail does not go through it and is not kept for the next day: it is counted, and the day's count is told once,
 * the next day (mail.ts).
 */

import { AGENT_TYPE, BONI_TRIGGERS, DAY_MS, isReaderType } from "@boni/automations";
import { reaches, type UserStore } from "@boni/store";
import { type BoniRow, boniOf } from "./boni.ts";
import { actorOfAutomation } from "./calls.ts";
import { mailCapLeft } from "./mailCap.ts";
import { runBoni } from "./runs.ts";
import { publishedOf } from "./service.ts";

/** One of his automations a mail starts: its id, its name and the «Llega un correo» step it starts at. */
export interface MailAutomation {
  id: string;
  name: string;
  trigger: string;
  /** Whether a step of it asks a model: with none to ask, a mail waits for its turn with it. */
  asks: boolean;
}

/**
 * His automations that a new mail starts now: on, published, not Boni's, their running version with a «Llega un
 * correo». Read once per check of the mailbox, not once per mail.
 */
export function mailAutomations(store: UserStore): MailAutomation[] {
  const out: MailAutomation[] = [];
  for (const a of store.journal.automations()) {
    if (a.deleted || !a.enabled || a.published === null || boniOf(store, a.id)) continue;
    const doc = publishedOf(store, a.id)?.automation;
    const trigger = doc?.steps.find((s) => s.type === BONI_TRIGGERS.mail);
    const asks = !!doc?.steps.some(
      (s) =>
        s.type === AGENT_TYPE ||
        isReaderType(s.type) ||
        (s !== trigger && s.type.startsWith("boni.")),
    );
    if (trigger) out.push({ id: a.id, name: a.name, trigger: trigger.id, asks });
  }
  return out;
}

/** Whether `automation` already has a run that started with `mail`, asked from `from` on. */
export function startedWith(store: UserStore, automation: string, mail: string, from = 0): boolean {
  return startedMails(store, automation, [mail], from).has(mail);
}

/** Those of `mails` that `automation` already has a run with, asked from `from` on. */
export function startedMails(
  store: UserStore,
  automation: string,
  mails: readonly string[],
  from = 0,
): Set<string> {
  if (!mails.length) return new Set();
  const created = Math.min(...mails.map((x) => store.get(x)?.entity.created ?? Infinity));
  const since = Math.max(from, (Number.isFinite(created) ? created : 0) - DAY_MS);
  const of = new Set(mails);
  const started = store.journal
    .automationRunsSince(automation, since)
    .map((r) => (JSON.parse(r.fields) as { id?: unknown }).id);
  return new Set(started.filter((x): x is string => typeof x === "string" && of.has(x)));
}

/**
 * One new mail through each of `automations`, in their order: started when the day's cap of that automation (and of
 * the mail's sender in it) still lets a model be called, else skipped. Each run is awaited, as «Leer correo»'s is, so
 * the lane keeps the mails in the order they came. What did not start is said by the run itself (refused, failed).
 */
export async function passMail(
  store: UserStore,
  automations: readonly MailAutomation[],
  row: BoniRow,
  sender: string | null,
  zone: string,
  now: () => number,
): Promise<{ ran: string[]; skipped: string[] }> {
  const ran: string[] = [];
  const skipped: string[] = [];
  const mail = typeof row.json.id === "string" ? row.json.id : "";
  const type = store.typesOf([mail]).get(mail);
  for (const a of automations) {
    // One that may not read the mails is given none (DT-21).
    if (type && !reaches(store.access.granted([actorOfAutomation(a.id)], type), "read")) continue;
    if (!mailCapLeft(store, a.id, sender, zone, now())) {
      skipped.push(a.id);
      continue;
    }
    try {
      const r = await runBoni(store, a.id, { trigger: a.trigger, fields: row.json }, { row }, zone);
      if ("id" in r) ran.push(a.id);
      else
        console.warn(
          `automation ${a.id}: a mail did not start it (${"refused" in r ? r.refused : r.error})`,
        );
    } catch (e) {
      console.error(`automation ${a.id}: a mail did not start it (${(e as Error).message})`);
    }
  }
  return { ran, skipped };
}

/**
 * The notice of one automation's day past its cap (AU-253), told at the first check of a later day: how many mails did
 * not go through it. `day` is that civil day; told the very next day, it is «ayer», else its date.
 */
export function skippedNotice(name: string, n: number, day: string, yesterday: boolean): string {
  const when = yesterday
    ? "ayer"
    : `el ${new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(`${day}T12:00:00Z`))}`;
  return `${n === 1 ? "1 correo" : `${n} correos`} sin pasar por «${name}»: ${when} llegó a su tope de llamadas a modelos.`;
}
