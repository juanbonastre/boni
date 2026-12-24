/**
 * A change of a long text as splices (docs/datos.md DT-09): where, what went and what came, so it is applied forwards
 * and backwards with nothing else read. The texts are compared by lines (Myers' shortest edit) and each piece is then
 * cut down to the words that differ. Positions count as JavaScript counts them (UTF-16) and never fall inside a word
 * nor a character: an emoji stays whole, and so does a file's sha256 named in a text (what looks for one in the history
 * finds it, DT-03). Pure.
 */

/** `[position in the text of before, what went, what came]`, in order, none over another. */
export type Splice = [at: number, gone: string, came: string];

/** Past this many different lines the middle of a change is one splice: comparing on costs more than it saves. */
const MAX_EDITS = 400;
/** How far a cut moves back or on to leave a word whole (a sha256 is 64). */
const MAX_WORD = 200;

const surrogate = (c: number) => c >= 0xd800 && c <= 0xdfff;
const MARK = /\p{M}|\u200d|\ufe0e|\ufe0f/u;
const WORD = /[\p{L}\p{N}_]/u;
/** Whether cutting `s` at `i` leaves a character in two (a pair, a mark on its letter, a joined emoji). */
function splitsCharacter(s: string, i: number): boolean {
  if (i <= 0 || i >= s.length) return false;
  if (surrogate(s.charCodeAt(i))) return surrogate(s.charCodeAt(i - 1)) || s[i - 1] === "\u200d";
  return MARK.test(s[i] as string) || s[i - 1] === "\u200d";
}
const splitsWord = (s: string, i: number) =>
  i > 0 && i < s.length && WORD.test(s[i - 1] as string) && WORD.test(s[i] as string);

/** How many characters `a` and `b` share at their start, never cutting a word of either. */
function sharedStart(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let n = 0;
  while (n < max && a.charCodeAt(n) === b.charCodeAt(n)) n++;
  const least = n - MAX_WORD;
  while (
    n > 0 &&
    (splitsCharacter(a, n) ||
      splitsCharacter(b, n) ||
      (n > least && (splitsWord(a, n) || splitsWord(b, n))))
  )
    n--;
  return n;
}
/** How many they share at their end, past the first `from` of each. */
function sharedEnd(a: string, b: string, from: number): number {
  const max = Math.min(a.length, b.length) - from;
  let n = 0;
  while (n < max && a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n)) n++;
  const least = n - MAX_WORD;
  const cuts = (s: string, by: (s: string, i: number) => boolean) => by(s, s.length - n);
  while (
    n > 0 &&
    (cuts(a, splitsCharacter) ||
      cuts(b, splitsCharacter) ||
      (n > least && (cuts(a, splitsWord) || cuts(b, splitsWord))))
  )
    n--;
  return n;
}

/** A piece that differs, cut down to what differs in it; none when it does not. */
function trimmed(at: number, gone: string, came: string): Splice[] {
  if (gone === came) return [];
  const start = sharedStart(gone, came);
  const end = sharedEnd(gone, came, start);
  return [[at + start, gone.slice(start, gone.length - end), came.slice(start, came.length - end)]];
}

const lines = (s: string): string[] => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The lines both texts keep, as pairs of indexes in order; null when they differ in more than `MAX_EDITS`. */
function kept(a: readonly string[], b: readonly string[]): [number, number][] | null {
  const n = a.length;
  const m = b.length;
  const most = Math.min(n + m, MAX_EDITS);
  const mid = most + 1;
  const v = new Int32Array(2 * most + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= most; d++) {
    trace.push(v.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (v[mid + k - 1] as number) < (v[mid + k + 1] as number));
      let x = down ? (v[mid + k + 1] as number) : (v[mid + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[mid + k] = x;
      if (x < n || y < m) continue;
      // Back from the end, through what each step knew.
      const out: [number, number][] = [];
      for (let e = d; e >= 0; e--) {
        const was = trace[e] as Int32Array; // its diagonals from -e-1 to e+1
        const at = (q: number) => was[q + e + 1] as number;
        const kk = x - y;
        const wentDown = kk === -e || (kk !== e && at(kk - 1) < at(kk + 1));
        const pk = wentDown ? kk + 1 : kk - 1;
        const px = e === 0 ? 0 : at(pk);
        const py = e === 0 ? 0 : px - pk;
        while (x > px && y > py) out.push([--x, --y]);
        x = px;
        y = py;
      }
      return out.reverse();
    }
  }
  return null;
}

/** What makes `b` of `a`. */
export function splices(a: string, b: string): Splice[] {
  const start = sharedStart(a, b);
  const end = sharedEnd(a, b, start);
  const gone = a.slice(start, a.length - end);
  const came = b.slice(start, b.length - end);
  if (!gone || !came) return trimmed(start, gone, came);
  const from = lines(gone);
  const to = lines(came);
  const pairs = kept(from, to);
  if (!pairs?.length) return trimmed(start, gone, came);
  const out: Splice[] = [];
  let [i, j, at] = [0, 0, start];
  for (const [x, y] of [...pairs, [from.length, to.length] as const]) {
    const g = from.slice(i, x).join("");
    out.push(...trimmed(at, g, to.slice(j, y).join("")));
    at += g.length + (from[x]?.length ?? 0);
    [i, j] = [x + 1, y + 1];
  }
  return out;
}

/** The text of after, from the one of before; null when they are not of this text. */
export function forwards(before: string, change: readonly Splice[]): string | null {
  const out: string[] = [];
  let from = 0;
  for (const [at, gone, came] of change) {
    if (at < from || !before.startsWith(gone, at)) return null;
    out.push(before.slice(from, at), came);
    from = at + gone.length;
  }
  out.push(before.slice(from));
  return out.join("");
}

/** The text of before, from the one of after. */
export function backwards(after: string, change: readonly Splice[]): string | null {
  let moved = 0;
  const back = change.map(([at, gone, came]): Splice => {
    const s: Splice = [at + moved, came, gone];
    moved += came.length - gone.length;
    return s;
  });
  return forwards(after, back);
}
