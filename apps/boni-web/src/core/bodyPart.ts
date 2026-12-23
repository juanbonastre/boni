/**
 * A long note's text sent as what changed in it (task 225, problem 411), never the whole at each pause. The server
 * names a long text it holds with a mark (`bodyMark`, apps/server/src/data.ts); the part says the mark it was made
 * on, and the server puts it in only while it holds that very text. Otherwise (changed elsewhere, an answer that was
 * lost) it writes nothing and the whole text goes, as always. A server that gives no mark is sent the whole one. What
 * is kept on the device without a connection is always the whole text (core/unsent.ts).
 */

/** In the text `of` names, `cut` characters from `at` go and `put` comes in their place. */
export interface BodyPart {
  of: string;
  at: number;
  cut: number;
  put: string;
}

/** The server's copy of a note's text and its mark. */
interface Known {
  text: string;
  mark: string;
}

/** Half of a pair of UTF-16 units (an emoji): a part never begins nor ends between the two. */
const high = (c: number) => c >= 0xd800 && c <= 0xdbff;

/** What turns `known` into `text`; null when it is not much less than the whole of it. */
export function partOf(known: Known, text: string): BodyPart | null {
  const was = known.text;
  const most = Math.min(was.length, text.length);
  let at = 0;
  while (at < most && was.charCodeAt(at) === text.charCodeAt(at)) at++;
  if (at > 0 && high(was.charCodeAt(at - 1))) at--;
  let end = 0;
  while (
    end < most - at &&
    was.charCodeAt(was.length - 1 - end) === text.charCodeAt(text.length - 1 - end)
  )
    end++;
  if (end > 0 && at < was.length - end && high(was.charCodeAt(was.length - end - 1))) end--;
  const put = text.slice(at, text.length - end);
  if (put.length > text.length / 2) return null;
  return { of: known.mark, at, cut: was.length - end - at, put };
}

/** The last long notes this window read or wrote: the open one, and one just left. */
const KEPT = 3;

/** What sends the notes' texts: each as a part when the server's copy is known, else whole. */
export function bodySender() {
  const known = new Map<string, Known>();
  /** The last text sent of each note: a part refused after a newer one left never puts the older text over it. */
  const last = new Map<string, string>();
  const know = (id: string, text: string | undefined, mark: unknown) => {
    known.delete(id);
    if (text === undefined || typeof mark !== "string") return;
    known.set(id, { text, mark });
    for (const old of known.keys()) if (known.size > KEPT) known.delete(old);
  };
  return {
    know,
    /**
     * `put` sends the request with what it is given of the text and answers with the server's mark; `stale`, whether
     * its error says that the server holds another text than the part was made on.
     */
    async send<R extends { mark: unknown }>(
      id: string,
      text: string,
      put: (body: { body: string } | { bodyPart: BodyPart }) => Promise<R>,
      stale: (e: unknown) => boolean,
    ): Promise<R> {
      last.delete(id);
      last.set(id, text);
      for (const old of last.keys()) if (last.size > KEPT) last.delete(old);
      const base = known.get(id);
      const part = base ? partOf(base, text) : null;
      let sent = text;
      const whole = () => {
        known.delete(id);
        sent = last.get(id) ?? text;
        return put({ body: sent });
      };
      const r = await (part
        ? put({ bodyPart: part }).catch((e) => {
            if (stale(e)) return whole();
            throw e;
          })
        : put({ body: text }));
      know(id, sent, r.mark);
      return r;
    },
  };
}
