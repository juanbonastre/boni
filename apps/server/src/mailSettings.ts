/** What the mail (mail.ts) and its actions (connectorActions.ts) share: where its settings are kept and how it refuses. */

/** Where the store keeps the mailbox's settings and the owner's reading guide (sealed): a run's Undo takes them back as kept. */
export const MAIL_SETTINGS_AT = "ext/correo/settings";
export const MAIL_GUIDE_AT = "ext/correo/guide";

export class MailError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
