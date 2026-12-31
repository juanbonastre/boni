import { ImapConnection, ImapError, type ImapOptions, quote } from "./connection.ts";

/**
 * Leaves a draft in the owner's own mailbox and nothing else (docs/internet.md IN-24): apart from the one that reads
 * (imap.ts), with its own closed list of commands. It sees the folders, looks for a mail by its identifier and adds one to
 * the drafts' folder; it cannot delete, move, mark or read a mail, and it does not know how to send one.
 */
const ALLOWED = new Set([
  "CAPABILITY",
  "LOGIN",
  "LIST",
  "EXAMINE",
  "UID SEARCH",
  "APPEND",
  "LOGOUT",
]);

/** The drafts' folder of a server that does not mark it (RFC 6154), by the names it goes by. */
const DRAFTS =
  /^(?:INBOX[./]|\[(?:Gmail|Google Mail)\]\/)?(?:Drafts?|Borradores|Esborranys|Brouillons|Entw&APw-rfe|Bozze|Rascunhos)$/i;

export class ImapDrafts extends ImapConnection {
  protected readonly allowed = ALLOWED;

  static open(o: ImapOptions): Promise<ImapDrafts> {
    return ImapConnection.enter(ImapDrafts, o);
  }

  private async drafts(): Promise<string> {
    const all = (await this.folders()).filter((f) => !f.flags.includes("\\noselect"));
    const name = (
      all.find((f) => f.flags.includes("\\drafts")) ?? all.find((f) => DRAFTS.test(f.name))
    )?.name;
    if (!name) throw new ImapError("no-drafts", "the mailbox shows no drafts' folder");
    return name;
  }

  /**
   * Adds a mail (`raw`, whole) to the drafts, unless one with its identifier (without <>), or with one of those tried
   * before for the same (`tried`), is there already: pressing again after a cut never leaves two. It says which one it
   * found, or null once it left this one. `sending`: called when none is there and this one is about to go out.
   * ImapError "unsure" when it went out and the server never said whether it kept it.
   */
  async leave(
    messageId: string,
    raw: Uint8Array,
    o: { tried?: readonly string[]; sending?: () => void } = {},
  ): Promise<string | null> {
    const ids = [...new Set([messageId, ...(o.tried ?? [])])];
    if (!ids.every((id) => /^[^\s<>"\\]{1,300}$/.test(id)))
      throw new ImapError("refused", "bad identifier");
    const folder = await this.drafts();
    await this.examine(folder);
    for (const id of ids)
      if ((await this.found(`HEADER Message-ID ${quote(id)}`)).length) return id;
    o.sending?.();
    await this.command("APPEND", `${quote(folder)} (\\Draft)`, raw);
    return null;
  }
}
