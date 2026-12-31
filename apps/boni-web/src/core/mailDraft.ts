/**
 * What is typed or marked in «Correo» and not sent yet: kept while the app is open, so a failed try, another tab of
 * Ajustes or closing them loses nothing. In memory only (it holds the password, which is never stored), and only for its
 * account.
 */
import { useState } from "react";
import { useStore } from "../store.ts";

export interface MailForm {
  host: string;
  user: string;
  password: string;
  folder: string;
}
export const EMPTY_FORM: MailForm = { host: "", user: "", password: "", folder: "INBOX" };

interface MailDraft {
  form: MailForm;
  /** The collections marked in «Colecciones de destino». */
  marks: readonly string[];
  /** «Tus indicaciones». */
  guide: string;
}
let kept: { account: string; draft: Partial<MailDraft> } = { account: "", draft: {} };

const accountNow = () => {
  const { serverUrl, user } = useStore.getState().settings;
  return `${serverUrl} ${user}`;
};
/** What is kept of one of them now, or null. */
export function mailDraft<K extends keyof MailDraft>(k: K): MailDraft[K] | null {
  if (kept.account !== accountNow()) kept = { account: accountNow(), draft: {} };
  return kept.draft[k] ?? null;
}

/** One of them and what changes it (null: sent or cancelled, nothing is left). */
export function useMailDraft<K extends keyof MailDraft>(
  k: K,
): [MailDraft[K] | null, (v: MailDraft[K] | null) => void] {
  useStore((s) => `${s.settings.serverUrl} ${s.settings.user}`);
  const [, again] = useState(0);
  const set = (v: MailDraft[K] | null) => {
    mailDraft(k);
    if (v === null) delete kept.draft[k];
    else kept.draft[k] = v;
    again((n) => n + 1);
  };
  return [mailDraft(k), set];
}
