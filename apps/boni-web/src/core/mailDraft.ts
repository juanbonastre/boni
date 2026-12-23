/**
 * What is typed in «Correo» before it connects: kept while the app is open, so a failed try, another tab of Ajustes or
 * closing them loses nothing. In memory only (it holds the password, which is never stored), and only for its account.
 */
import { useState } from "react";
import { useStore } from "../store.ts";

export interface MailForm {
  host: string;
  user: string;
  password: string;
  folder: string;
}
const EMPTY: MailForm = { host: "", user: "", password: "", folder: "INBOX" };
let draft: { account: string; form: MailForm } | null = null;

/** The form, what changes it (null: connected or cancelled, nothing is left) and whether something typed is kept. */
export function useMailDraft(): [MailForm, (form: MailForm | null) => void, boolean] {
  const account = useStore((s) => `${s.settings.serverUrl} ${s.settings.user}`);
  const [, again] = useState(0);
  if (draft && draft.account !== account) draft = null;
  const set = (form: MailForm | null) => {
    draft = form && { account, form };
    again((n) => n + 1);
  };
  return [draft?.form ?? EMPTY, set, draft !== null];
}
