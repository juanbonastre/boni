/**
 * The files on their way up to a message for Boni.
 */

import { withDraft } from "../core/drafts.ts";
import { sendFile } from "../core/fileSends.ts";
import { acceptedName } from "../core/filesNotKept.ts";
import { addPointed } from "../core/pointing.ts";
import {
  dropped,
  type Upload,
  type UploadAnswer,
  uploadEnd,
  uploadHeard,
  uploadsIn,
  withId,
  withUploads,
} from "../core/uploads.ts";
import { outgoing } from "./drafts.ts";
import { get, hostRef, type Outgoing, type State, set } from "./state.ts";

/** The open conversation's files going up, or that could not (A-24). */
export const uploadsOf = (s: Pick<State, "conversationId" | "chatUploads">): readonly Upload[] =>
  uploadsIn(s.chatUploads, s.conversationId);
/** Whether «Adjuntar» opens the host's own picker (the phone) instead of the page's file input. */
export const hostPicks = () => !!hostRef.chooseFiles;
let uploadKeys = 0;
export const nextUploadKey = () => ++uploadKeys;
/** A file on its way up to `place`, with its row's id: sent again after its answer was lost, it is the same one. */
export const sendUp = (
  file: Outgoing,
  progress: (sent: number) => void,
  place = "",
  question?: string,
): Promise<UploadAnswer> =>
  sendFile(
    question === undefined ? `up ${place}` : `answer ${question}`,
    file,
    (id) => file.send(progress, withId(place, id), nameToSend(file)),
    uploadHeard,
    question !== undefined,
  );
/** The name a file goes up with, everywhere the same: one the server would refuse is adapted (task 238). */
const nameToSend = (file: Outgoing): string => acceptedName(file.name, get().t("db.file"));
/**
 * Files dropped on Boni's window, or chosen with «Adjuntar» (docs/sistema.md §4.7, A-24): each goes up now, to his
 * files, whether or not the message is sent; once there it is a chip of this conversation's draft, as anything
 * pointed at.
 */
export function dropFiles(files: readonly File[]) {
  sendFiles(
    get().conversationId,
    files.flatMap((f) => outgoing(f) ?? []),
  );
}
/** «Adjuntar» on the phone (task 114): its own picker, and each file chosen goes up as a dropped one does. */
export async function attachFiles() {
  const choose = hostRef.chooseFiles;
  if (!choose) return;
  const conversation = get().conversationId;
  sendFiles(conversation, await choose());
}
function sendFiles(conversation: string | null, files: readonly Outgoing[]) {
  const change = (key: string, f: (u: Upload) => Upload | null) =>
    set((s) => ({
      chatUploads: withUploads(s.chatUploads, conversation, (l) =>
        l.flatMap((u) => (u.key === key ? (f(u) ?? []) : [u])),
      ),
    }));
  for (const file of files) {
    const u = dropped(`u${++uploadKeys}`, file);
    set((s) => ({ chatUploads: withUploads(s.chatUploads, conversation, (l) => [...l, u]) }));
    if (u.state !== "uploading") continue;
    let shown = 0;
    void sendUp(file, (sent) => {
      // A redraw a few times a second is enough for a bar.
      const now = Date.now();
      if (now - shown < 120) return;
      shown = now;
      change(u.key, (x) => ({ ...x, sent }));
    })
      // One the app could not even start ends as one cut does: left going up, it held every message after it.
      .catch((): UploadAnswer => ({ error: "offline" }))
      .then((answer) => {
        const end = uploadEnd(answer);
        if ("state" in end) return change(u.key, (x) => ({ ...x, state: end.state }));
        change(u.key, () => null);
        set((s) => ({
          chatDrafts: withDraft(s.chatDrafts, conversation, (d) => ({
            ...d,
            pointed: addPointed(d.pointed, [end.chip]),
          })),
        }));
      });
  }
}
/** Takes a file that could not go up off the bar. */
export const forgetUpload = (key: string) =>
  set((s) => ({
    chatUploads: withUploads(s.chatUploads, s.conversationId, (l) =>
      l.filter((u) => u.key !== key),
    ),
  }));
