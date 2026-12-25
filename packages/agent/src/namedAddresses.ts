/**
 * The names a text gives to addresses, as Markdown does (`[name]: https://…`, after what may start a line): an image may
 * use one (`![x][name]`). Read in one pass (A-55, task 321): a pattern looks up to 999 characters ahead from each line
 * that starts with a bracket, which is fifty million steps on 100 KB of them.
 */

/** Longest name there may be, an escaped character counted as one. */
const NAME_MAX = 999;
/** What decides: a line that starts a name, an escaped character, and the bracket or the lone bar that ends one. */
const MARKS = /^[ \t>*+\-\d.)]*\[|\\.|[\]\\]/gm;

/** Where each one starts (its line) and where it ends (after its colon), in order and with none inside another. */
export function namedAddresses(text: string): { index: number; end: number }[] {
  const out: { index: number; end: number }[] = [];
  /** The names that may still close, the oldest first from `first`: a line's start, and where its name's characters do. */
  let open: { index: number; from: number }[] = [];
  let first = 0;
  let escaped = 0;
  for (const m of text.matchAll(MARKS)) {
    const mark = m[0];
    const after = m.index + mark.length;
    if (mark.endsWith("[") && !mark.startsWith("\\")) {
      // Positions are counted without the bars that escape, so a name's length is a subtraction.
      open.push({ index: m.index, from: after - escaped });
      continue;
    }
    if (mark.length === 2) {
      escaped++;
      continue;
    }
    // A closing bracket ends every name that is open; so does a bar that escapes nothing.
    if (mark === "]" && text[after] === ":") {
      const at = m.index - escaped;
      while (first < open.length && at - (open[first]?.from ?? 0) > NAME_MAX) first++;
      const name = open[first];
      if (name && at > name.from) out.push({ index: name.index, end: after + 1 });
    }
    open = [];
    first = 0;
  }
  return out;
}
