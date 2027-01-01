/**
 * Ajustes › Correo: the mailbox, its guide and what is read of it.
 */

import type { MailAuthserv, MailGuide, MailInput, MailView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { mailError } from "../core/mailWords.ts";
import { openUrl } from "../host.ts";
import { agent } from "./connection.ts";
import { FRESH_PANEL, get, hostRef, replyType, set, useStore } from "./state.ts";
import { toast } from "./toasts.ts";
import { loadDataTypes } from "./views.ts";

/**
 * A mail seen without leaving where the owner is (tasks 68 and 74; decided 2026-11-05: it opens as a peek; then, as it
 * opened in the Bandeja and hid every card, as a peek window): in the desktop app,
 * in the peek, its window of its own, as the conversation opens a mail (task 30); elsewhere in the side panel, where
 * «Agrandar» takes it to its page and closing it gives the inbox back.
 */
export async function peekMail(at: { type: string; id: string }) {
  if (!get().dataTypes) await loadDataTypes();
  const peek = hostRef.desktop?.openPeek;
  if (peek && replyType(at.type)?.view === "mail") peek(`note:${at.id}`);
  else set({ panel: { kind: "row", type: at.type, id: at.id }, ...FRESH_PANEL });
}

/** A mail in its webmail (task 68): the address the server gives (Gmail's own, in its account), opened outside. */
export async function openWebmail(id: string) {
  try {
    const url = await agent.mailWebmail(id);
    if (!url || (await openUrl(url)) === "error") toast(get().t("mail.webmailFailed"));
  } catch {
    toast(get().t("mail.webmailFailed"));
  }
}

/** The mailbox's host, asked once per session (a mail's webmail link needs it, task 55); null without a mailbox. */
let mailboxView: Promise<MailView | null | undefined> | null = null;
export const setMailboxView = (to: Promise<MailView | null | undefined> | null) => {
  mailboxView = to;
};
export function mailboxHost(): Promise<string | null> {
  const asked = mailboxView ?? loadMail();
  mailboxView = asked;
  return asked.then((m) => {
    // What could not be read is no answer: it is asked again the next time.
    if (m === undefined && mailboxView === asked) mailboxView = null;
    return m?.host ?? null;
  });
}

/** The account's mailbox: null when none is connected, undefined when it cannot be read (offline, shared device). */
export async function loadMail(): Promise<MailView | null | undefined> {
  try {
    return await agent.mail();
  } catch {
    return undefined;
  }
}

/** Connects or changes the mailbox; the server tries it first. Returns the view, or the error's code. */
export async function saveMail(input: MailInput): Promise<MailView | { error: string }> {
  mailboxView = null;
  try {
    const m = await agent.saveMail(input);
    return m ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

/** Says why something asked of the mailbox was not done. */
const mailFailed = (e: unknown) =>
  toast(mailError(useStore.getState().t, e instanceof ApiError ? e.code : "offline"));

/** The reviewer now; the mailbox's view with its suggestion (if any). */
export async function reviewMail(): Promise<MailView | null> {
  try {
    return await agent.reviewMail();
  } catch (e) {
    // «Revisar la guía» is off, or there are no models: said as such (D-51).
    if (e instanceof ApiError && e.status === 409) toast(useStore.getState().t("mail.review.off"));
    else mailFailed(e);
    return null;
  }
}

/** The owner's answer to the reviewer's suggestion (yes, no, or in his words): the guide and the mailbox after it. */
export async function answerSuggestion(id: string, accept: boolean, changed = false) {
  try {
    return await agent.answerSuggestion(id, accept, changed);
  } catch (e) {
    mailFailed(e);
    return null;
  }
}

export async function loadMailGuide(): Promise<MailGuide | null> {
  try {
    return await agent.mailGuide();
  } catch {
    return null;
  }
}

/** «Autenticación» of Ajustes › Correo (AU-250); null when the account has no mail or the server cannot be reached. */
export async function loadMailAuthserv(): Promise<MailAuthserv | null> {
  try {
    return await agent.mailAuthserv();
  } catch {
    return null;
  }
}

/** Sets the server he trusts (null: «Ninguno»); the new state, or the error's code. */
export async function saveMailAuthserv(
  id: string | null,
): Promise<MailAuthserv | { error: string }> {
  try {
    return (await agent.setMailAuthserv(id)) ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

/** Saves part of the reading guide; the new guide, or the error's code. */
export async function saveMailGuide(
  input: Parameters<typeof agent.saveMailGuide>[0],
): Promise<MailGuide | { error: string }> {
  try {
    return (await agent.saveMailGuide(input)) ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

export async function checkMail(): Promise<MailView | null> {
  try {
    return await agent.checkMail();
  } catch (e) {
    mailFailed(e);
    return null;
  }
}

/** Reads the last `days` days of mail again (its pending proposals are replaced); a toast says how many. */
export async function rereadMail(days: number): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    const r = await agent.rereadMail(days);
    toast(t("mail.reread.done", { n: r.mails }));
    return true;
  } catch (e) {
    mailFailed(e);
    return false;
  }
}

export async function forgetMail(): Promise<boolean> {
  try {
    await agent.forgetMail();
    return true;
  } catch (e) {
    mailFailed(e);
    return false;
  }
}
