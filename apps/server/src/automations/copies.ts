/**
 * Whether a text a model proposed copies the outside text it was written from (AU-211, part 2b; A-01): pure code,
 * imported by the mail's review and by «Revisar instrucciones» alike, with no imports of its own.
 */

/** Six words in a row taken from outside: a quote, not a lesson (A-01; option A of AU-211 part 2b). */
const COPIED_WORDS = 6;
/** What no general instruction needs and outside text carries: a link, an address, a long figure. */
const OUTSIDE_MARKS =
  /(https?:\/\/|www\.|[^\s@]{1,64}@[^\s@]{1,255}\.[a-z]{2,}|@[a-z0-9-]+\.[a-z]{2,}|\d[\d .,-]{5,}\d)/i;
const wordsOf = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether a proposed text copies the outside it was written from (AU-211, part 2b; A-01): a link, an address or a
 * long figure that his text did not have, or six words in a row from one of `outside` that his text does not hold.
 * Such a text is refused before it is measured: whatever a mail says reaches his instructions only in his words.
 */
export function copiesOutside(text: string, outside: readonly string[], his = ""): boolean {
  const marks = (t: string) =>
    new Set((t.match(new RegExp(OUTSIDE_MARKS, "gi")) ?? []).map((m) => m.toLowerCase()));
  const had = marks(his);
  for (const m of marks(text)) if (!had.has(m)) return true;
  const runs = (t: string) => {
    const w = wordsOf(t);
    const out = new Set<string>();
    for (let i = 0; i + COPIED_WORDS <= w.length; i++)
      out.add(w.slice(i, i + COPIED_WORDS).join(" "));
    return out;
  };
  const mine = runs(his);
  const proposed = [...runs(text)].filter((r) => !mine.has(r));
  if (!proposed.length) return false;
  for (const o of outside) {
    const theirs = runs(o);
    if (proposed.some((r) => theirs.has(r))) return true;
  }
  return false;
}
