import { getHost } from "./host.ts";

/**
 * Where an event's note opens, as the host provides it: the desktop shell exposes this as `window.boniNotes`
 * (absent in a plain browser and on Android); another host passes its own (see `host.ts`).
 */
export type NotesResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

export interface NotesBridge {
  /**
   * Opens a row's record (by its id: notes have no paths) in Boni, the desktop app (a `boni://` link; `peek`: in
   * in the calendar's own small window, which loads Boni's page from its address in Settings or from `server`, the
   * calendar's own).
   */
  openNote?(id: string, opts?: { peek?: boolean; server?: string }): Promise<NotesResult<null>>;
  /**
   * Opens a proposal waiting in Boni's inbox (a `ghost:` row drawn in the calendar) in that small window, where it is
   * accepted or rejected (plan b2). Only where Boni opens notes (`noteApp: "boni"`).
   */
  openProposal?(id: string, server?: string): Promise<NotesResult<null>>;
  /**
   * The account of `server` is out of the calendar: the small window, which has a session of its own there, is signed
   * out too (task 280). None: a desktop app from before 0.8.37, and where there is no small window.
   */
  signedOut?(server: string): Promise<NotesResult<null>>;
  /** Where `openNote` opens a note: Boni, in every shell that opens them. */
  noteApp?: "boni";
  /** Whether a note can open in a peek (a double click; the desktop): not on a phone, where it opens in Boni. */
  peek?: boolean;
}

export function notesBridge(): NotesBridge | null {
  return getHost().notes;
}
