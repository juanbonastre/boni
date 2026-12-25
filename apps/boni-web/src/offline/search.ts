/**
 * «Buscar» over this device's copy (docs/datos.md §11.5): the server's rule (`foundRows`, and `searchText` and
 * `soughtIn` of its index: D-93), every word typed as the start of a word, accents and case aside; the titles first, then
 * the last changed. There is no index: the texts are gone through (§11.3), made ready in short stretches so the page
 * never stops, and let go of a minute after «Buscar» closes.
 */
import { type Sought, searchText, soughtIn, type TypeDef } from "@boni/entities";
import { type FoundRow, firstLine, foundRow, MAX_FOUND, sameSaid, sayer } from "@boni/views";
import type { Look, Reader } from "./reader.ts";

/** The page is given back at least this often (ms). */
const STRETCH = 8;
/** So many notes are read at once. */
const READ = 50;
/** A long text is folded a piece at a time. */
const PIECE = 40_000;
/** Kept so long after «Buscar» closes. */
export const KEPT_FOR = 60_000;

export interface FoundHere {
  rows: FoundRow[];
  /** The collections that are not on this device, by their names (DT-46). */
  missing: string[];
  /** The texts are still being gone through: more may come. */
  more: boolean;
}

/** Without accents or case, each word after a space: what the server's index makes of a text (unicode61). */
export const folded = (text: string): string =>
  ` ${text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")}`;
/** What `q` asks for, each word as it is looked for: the start of one of a folded text. */
const wordsOf = (q: string): Sought[] =>
  soughtIn(q).map(({ each, ways }) => {
    const start = (w: string) => ` ${folded(w).trim()}`;
    return { each: each.map(start), ways: ways.map(start) };
  });
const says = (text: string, sought: readonly Sought[]) =>
  sought.every(
    ({ each, ways }) => each.every((w) => text.includes(w)) || ways.some((w) => text.includes(w)),
  );

type Rec = Awaited<ReturnType<Look["own"]>>[number];
interface Entry {
  rec: Rec;
  title: string;
  /** The title, the texts of its columns and its note. Empty until it is ready. */
  all: string;
}

const hop = () => new Promise<void>((ok) => setTimeout(ok, 0));
/** Gives the page back when the stretch is over. */
function pace() {
  let from = performance.now();
  return async () => {
    if (performance.now() - from < STRETCH) return;
    await hop();
    from = performance.now();
  };
}

/** Every record's words, made ready from the last changed on: what is ready can be searched while the rest comes. */
class Ready {
  readonly look: Look;
  readonly entries: Entry[] = [];
  /** How many have their texts. */
  done = 0;
  readonly titles: Promise<void>;
  private waiting: (() => void)[] = [];
  private stopped = false;

  constructor(look: Look) {
    this.look = look;
    this.titles = this.first();
    this.titles.then(() => this.rest()).catch(() => this.stop());
  }
  stop() {
    this.stopped = true;
    this.said();
  }
  get over() {
    return this.stopped || this.done === this.entries.length;
  }
  /** Until more is ready, or nothing more comes. */
  next(): Promise<void> {
    return this.over ? Promise.resolve() : new Promise((ok) => this.waiting.push(ok));
  }
  private said() {
    const w = this.waiting;
    this.waiting = [];
    for (const f of w) f();
  }
  private async first() {
    const turn = pace();
    const { types } = this.look.schema;
    const recs: Rec[] = [];
    for (const t of Object.values(types))
      if ((!t.system || t.id === "page") && this.look.whole(t.id))
        recs.push(...(await this.look.own(t.id)));
    recs.sort((a, b) => b.updated - a.updated);
    for (const rec of recs) {
      if (this.stopped) return;
      const def = types[rec.type] as TypeDef;
      this.entries.push({ rec, title: folded(String(rec.values[def.titleField] ?? "")), all: "" });
      await turn();
    }
  }
  private async rest() {
    const turn = pace();
    const { types } = this.look.schema;
    for (let i = 0; i < this.entries.length && !this.stopped; i += READ) {
      const part = this.entries.slice(i, i + READ);
      const texts = await this.look.texts(part.map((e) => e.rec.id));
      for (const [k, e] of part.entries()) {
        const text = searchText(types[e.rec.type] as TypeDef, e.rec.values, texts[k]);
        const pieces = [e.title];
        for (let at = 0; at < text.length; ) {
          // Cut between words: at the first space after a piece.
          const cut = text.length - at > PIECE ? text.slice(at + PIECE).search(/\s/) : -1;
          const to = cut < 0 ? text.length : at + PIECE + cut;
          pieces.push(folded(text.slice(at, to)));
          at = to;
          await turn();
          if (this.stopped) return;
        }
        e.all = pieces.join("");
        this.done++;
      }
      this.said();
      await turn();
    }
    this.said();
  }
}

export class CopySearch {
  private readonly reader: Reader;
  private ready: Ready | null = null;
  private letGo: ReturnType<typeof setTimeout> | null = null;

  constructor(reader: Reader) {
    this.reader = reader;
  }

  private async over(): Promise<Ready> {
    if (this.letGo) clearTimeout(this.letGo);
    this.letGo = null;
    const look = await this.reader.look();
    if (this.ready?.look !== look) {
      this.ready?.stop();
      this.ready = new Ready(look);
    }
    return this.ready;
  }
  /** «Buscar» closed: what was made ready is kept a minute, for the next time. */
  closed() {
    if (this.letGo) clearTimeout(this.letGo);
    this.letGo = setTimeout(() => this.forget(), KEPT_FOR);
  }
  forget() {
    if (this.letGo) clearTimeout(this.letGo);
    this.letGo = null;
    this.ready?.stop();
    this.ready = null;
  }

  /** What `q` finds, told as it is found: `told` is called with all of it so far, the last time with `more` false. */
  async search(q: string, told: (f: FoundHere) => void, still: () => boolean): Promise<void> {
    const ready = await this.over();
    const { look } = ready;
    const missing = look.missing(
      Object.values(look.schema.types)
        .filter((t) => !t.system || t.id === "page")
        .map((t) => t.id),
    );
    const words = wordsOf(q);
    const turn = pace();
    await ready.titles;
    const hits: { rec: Rec; inTitle: boolean }[] = [];
    const seen = new Set<string>();
    // Signs alone are no word: the record titled so, whole (task 225, 540).
    const same = q.normalize("NFC").trim().toLowerCase();
    for (const e of ready.entries) {
      if (hits.length >= MAX_FOUND || !still()) break;
      const def = look.schema.types[e.rec.type] as TypeDef;
      const titled = words.length
        ? says(e.title, words)
        : !!same &&
          String(e.rec.values[def.titleField] ?? "")
            .normalize("NFC")
            .trim()
            .toLowerCase() === same;
      if (titled) {
        hits.push({ rec: e.rec, inTitle: true });
        seen.add(e.rec.id);
      }
      await turn();
    }
    const tell = async (more: boolean) => {
      const rows = await rowsOf(look, hits);
      if (still()) told({ rows, missing, more });
    };
    const texts = words.length > 0 && hits.length < MAX_FOUND;
    if (!still()) return;
    await tell(texts);
    if (!texts) return;
    let shown = hits.length;
    for (let i = 0; i < ready.entries.length && hits.length < MAX_FOUND && still(); i++) {
      if (i >= ready.done) {
        if (hits.length > shown) await tell(true);
        shown = hits.length;
        await ready.next();
        // Let go of, or the copy changed under it: what was found is what there is.
        if (i >= ready.done) break;
      }
      const e = ready.entries[i] as Entry;
      if (!seen.has(e.rec.id) && says(e.all, words)) hits.push({ rec: e.rec, inTitle: false });
      await turn();
    }
    if (still()) await tell(false);
  }
}

/** The rows «Buscar» shows, each with what tells it from another of its name (the server's `foundRows`). */
async function rowsOf(look: Look, hits: readonly { rec: Rec; inTitle: boolean }[]) {
  const line = sayer(look.schema, await look.named(hits.map((h) => h.rec)));
  const rows = hits.flatMap((h) => foundRow(look.schema, h.rec, h.inTitle, line) ?? []);
  const alike = sameSaid(rows);
  const texts = await look.texts(alike.map((r) => r.id));
  for (const [i, r] of alike.entries()) {
    const words = firstLine(texts[i] ?? "");
    if (words) r.says = { ...r.says, words };
  }
  return rows;
}
