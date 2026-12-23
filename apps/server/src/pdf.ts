/**
 * The text of a PDF and the photos of its scanned pages, read by code with no library (docs/sistema.md §4.7, A-24):
 * what a file the owner drops on Boni's window, or a mail's attachment, gives a reader. It reads the page tree, each page's
 * content (text shown with its font's ToUnicode map, or its simple encoding) and the JPEG images a scanner leaves;
 * an encrypted PDF gives nothing. Everything it reads is capped: pages, bytes inflated, images, and the work of it all
 * (`ReadingWork`): what says the same thing twice, points at itself or lies about its length ends there, and the
 * reading gives what it had until then (A-54, task 165).
 */
import { constants, inflateSync } from "node:zlib";
import { ReadingWork, WorkSpent } from "./readingWork.ts";

/** Pages read of one PDF, at most; the rest are left out and the reading says so. */
export const PDF_PAGES_MAX = 50;
/** Bytes inflated from one PDF, all its streams together: a «zip bomb» stops here. */
export const PDF_INFLATE_MAX = 64 * 1024 * 1024;
/** Characters of text taken from one PDF, at most: a reader gets fewer (`TEXT_MAX` of fileReading.ts). */
export const PDF_TEXT_MAX = 500_000;
/** Characters one code of a font may say, at most: a ligature has a few. */
const GLYPH_MAX = 32;
/** The longest number, name or operator told apart; a longer one is none of PDF's. */
const WORD_MAX = 127;
/** Values of one operand (a line's pieces, a font's table), at most: past them the rest is not read. */
const OPERAND_MAX = 100_000;
/** What reading one word counts as work besides its bytes: it is a value made, and an operator run now and then. */
const WORD_COST = 25;
/** Filters of one stream, one over another, at most. */
const FILTERS_MAX = 8;
/** Images kept from one PDF (a scan's pages), each a JPEG as it is inside. */
export const PDF_IMAGES_MAX = 5;

export interface PdfReading {
  text: string;
  /** JPEG images of its pages, in order (a scan), at most `PDF_IMAGES_MAX`. */
  images: Uint8Array[];
  pages: number;
  /** More pages than were read. */
  cut: boolean;
  encrypted: boolean;
}

type PdfVal =
  | null
  | boolean
  | number
  | { name: string }
  | { str: Uint8Array }
  | { ref: number }
  | PdfVal[]
  | Dict
  | Stream;
class Dict {
  m: Record<string, PdfVal> = {};
}
class Stream {
  dict: Dict;
  raw: Uint8Array;
  constructor(dict: Dict, raw: Uint8Array) {
    this.dict = dict;
    this.raw = raw;
  }
}
interface Kw {
  kw: string;
}

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** A lexer over bytes: PDF's tokens (and a content stream's operators, as keywords). */
class Lexer {
  b: Uint8Array;
  pos: number;
  work: ReadingWork;
  /** Values held for the operand under way, outside an object (`parseValue`). */
  operand = 0;
  constructor(b: Uint8Array, work: ReadingWork, pos = 0) {
    this.b = b;
    // A place the file gives: outside it, there is nothing to read (one far below 0 was walked up to it, byte by byte).
    this.pos = Number.isInteger(pos) && pos >= 0 ? Math.min(pos, b.length) : b.length;
    this.work = work;
  }
  /** The bytes from `from` to `to` as Latin-1. */
  text(from: number, to: number): string {
    return Buffer.from(this.b.buffer, this.b.byteOffset + from, to - from).toString("latin1");
  }
  skip() {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos] as number;
      if (WS.has(c)) this.pos++;
      else if (c === 37) {
        while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }
  /** The next token: a value, a keyword, or a structural mark («[», «]», «<<», «>>»); null at the end. */
  next(): PdfVal | Kw | null {
    const from = this.pos;
    try {
      return this.token();
    } finally {
      this.work.spend(this.pos - from + WORD_COST);
    }
  }
  private token(): PdfVal | Kw | null {
    this.skip();
    const b = this.b;
    if (this.pos >= b.length) return null;
    const c = b[this.pos] as number;
    if (c === 47) {
      // A name, with its #xx escapes.
      const from = ++this.pos;
      while (this.pos < b.length) {
        const d = b[this.pos] as number;
        if (WS.has(d) || DELIM.has(d)) break;
        this.pos++;
      }
      const name = this.text(from, Math.min(this.pos, from + WORD_MAX * 3));
      return {
        name: name.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) =>
          String.fromCharCode(Number.parseInt(h, 16)),
        ),
      };
    }
    if (c === 40) return { str: this.literal() };
    if (c === 60) {
      if (b[this.pos + 1] === 60) {
        this.pos += 2;
        return { kw: "<<" };
      }
      this.pos++;
      const end = b.indexOf(62, this.pos);
      const hex = b.subarray(this.pos, end < 0 ? b.length : end);
      this.pos += hex.length + 1;
      return { str: asciiHex(hex) };
    }
    if (c === 62 && b[this.pos + 1] === 62) {
      this.pos += 2;
      return { kw: ">>" };
    }
    if (c === 91 || c === 93 || c === 123 || c === 125) {
      this.pos++;
      return { kw: String.fromCharCode(c) };
    }
    const from = this.pos;
    while (this.pos < b.length) {
      const d = b[this.pos] as number;
      if (WS.has(d) || DELIM.has(d)) break;
      this.pos++;
    }
    if (this.pos - from > WORD_MAX) return { kw: "" };
    const s = this.text(from, this.pos);
    if (!s) {
      this.pos++; // a stray delimiter (a lone «)» or «>»)
      return { kw: "" };
    }
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return Number(s);
    if (s === "true") return true;
    if (s === "false") return false;
    if (s === "null") return null;
    return { kw: s };
  }
  literal(): Uint8Array {
    const b = this.b;
    const from = ++this.pos;
    // Its end first, so what it says is written once into its own size.
    let depth = 0;
    let end = from;
    for (; end < b.length; end++) {
      const c = b[end];
      if (c === 92) end++;
      else if (c === 40) depth++;
      else if (c === 41 && depth-- === 0) break;
    }
    end = Math.min(end, b.length);
    const out = new Uint8Array(end - from);
    let n = 0;
    while (this.pos < end) {
      const c = b[this.pos++] as number;
      if (c !== 92) {
        out[n++] = c;
        continue;
      }
      const d = b[this.pos++] as number;
      if (d in ESCAPES) out[n++] = ESCAPES[d] as number;
      else if (d >= 48 && d <= 55) {
        let v = d - 48;
        for (
          let i = 0;
          i < 2 && (b[this.pos] as number) >= 48 && (b[this.pos] as number) <= 55;
          i++
        )
          v = v * 8 + ((b[this.pos++] as number) - 48);
        out[n++] = v & 255;
      } else if (d === 13) {
        if (b[this.pos] === 10) this.pos++;
      } else if (d !== 10 && d !== undefined) out[n++] = d;
    }
    this.pos = Math.min(end + 1, b.length);
    return out.slice(0, n);
  }
}
const ESCAPES: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
const hexVal = (c: number) =>
  c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
const isKw = (t: unknown, k?: string): t is Kw =>
  !!t && typeof t === "object" && "kw" in t && (k === undefined || (t as Kw).kw === k);

/** A value from the lexer: arrays and dictionaries whole, `n g R` as a reference (when `refs`). */
function parseValue(lx: Lexer, refs: boolean, depth = 0): PdfVal | Kw | null {
  if (depth > 64) throw new Error("too deep");
  const t = lx.next();
  // An object stays in memory; what a page shows (`refs` false) goes with its operator, one operand at a time.
  if (depth === 0) lx.operand = 0;
  const hold = () => {
    if (refs) lx.work.hold(1);
    else if (++lx.operand > OPERAND_MAX) throw new WorkSpent();
  };
  if (isKw(t, "[")) {
    const out: PdfVal[] = [];
    for (;;) {
      const v = parseValue(lx, refs, depth + 1);
      if (v === null && lx.pos >= lx.b.length) break;
      if (isKw(v, "]")) break;
      if (isKw(v)) continue;
      hold();
      out.push(v as PdfVal);
    }
    return out;
  }
  if (isKw(t, "<<")) {
    const d = new Dict();
    for (;;) {
      const k = lx.next();
      if (k === null || isKw(k, ">>")) break;
      if (!k || typeof k !== "object" || !("name" in k)) continue;
      const v = parseValue(lx, refs, depth + 1);
      if (isKw(v, ">>")) break;
      hold();
      if (!isKw(v)) d.m[k.name] = v as PdfVal;
    }
    return d;
  }
  if (refs && typeof t === "number" && Number.isInteger(t)) {
    const at = lx.pos;
    const g = lx.next();
    if (typeof g === "number" && Number.isInteger(g)) {
      const r = lx.next();
      if (isKw(r, "R")) return { ref: t };
    }
    lx.pos = at;
  }
  return t;
}

const asName = (v: PdfVal | undefined): string | null =>
  v && typeof v === "object" && "name" in v ? v.name : null;

/** One PDF's objects, read when asked (the last definition of a number wins, as incremental updates mean). */
class Doc {
  b: Uint8Array;
  offsets = new Map<number, number>();
  cache = new Map<number, PdfVal>();
  /** The objects kept compressed inside object streams: each one's stream, unpacked, and where it is in it. */
  inner = new Map<number, { data: Uint8Array; at: number }>();
  /** The catalogues the file says it has, the last one said first. */
  roots: number[] = [];
  /** Bytes its streams were decoded into, together. */
  inflated = 0;
  work: ReadingWork;
  /** Where each «endstream» is, in order: looked for once, not again from each stream that does not say its length. */
  private ends: number[] = [];
  constructor(b: Uint8Array, work: ReadingWork) {
    this.b = b;
    this.work = work;
    const all = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
    const starts: { at: number; n: number }[] = [];
    for (let at = all.indexOf("endstream"); at >= 0; at = all.indexOf("endstream", at + 9)) {
      work.hold(1);
      this.ends.push(at);
    }
    const s = all.toString("latin1");
    // Only from the start of a run of digits: from inside one, the run was retried to its end at each digit, and a
    // long run took the square of its length (task 164).
    for (const m of s.matchAll(/(?<!\d)(\d+)\s+(\d+)\s+obj\b/g)) {
      work.hold(1);
      const o = { at: (m.index ?? 0) + m[0].length, n: Number(m[1]) };
      this.offsets.set(o.n, o.at);
      starts.push(o);
    }
    for (const m of s.matchAll(/\/Root\s+(\d{1,10})\s+\d{1,5}\s+R\b/g)) {
      work.hold(1);
      this.roots.unshift(Number(m[1]));
      if (this.roots.length > 10) this.roots.pop();
    }
    // The object streams: only the objects that say they are one are read now. The rest are when something asks for
    // them: a long report has hundreds of thousands (each paragraph's place in its outline) and its text needs few.
    const packed = new Set<number>();
    for (let at = all.indexOf("/ObjStm"), k = 0; at >= 0; at = all.indexOf("/ObjStm", at + 7)) {
      while (k < starts.length && (starts[k] as { at: number }).at <= at) k++;
      const o = starts[k - 1];
      if (o) packed.add(o.n);
    }
    for (const n of this.offsets.keys()) if (packed.has(n)) this.unpack(n);
  }
  /** Notes where each object of an object stream is. */
  private unpack(n: number) {
    const o = this.get(n);
    if (!(o instanceof Stream) || asName(o.dict.m.Type) !== "ObjStm") return;
    const data = this.decode(o);
    if (!data) return;
    const first = this.num(o.dict.m.First);
    const head = new Lexer(data, this.work);
    const count = Math.min(this.num(o.dict.m.N), 100_000);
    for (let i = 0; i < count; i++) {
      const num = head.next();
      const off = head.next();
      if (typeof num !== "number") break;
      this.work.hold(1);
      if (!this.offsets.has(num) && !this.inner.has(num))
        this.inner.set(num, { data, at: first + (typeof off === "number" ? off : 0) });
    }
  }
  num(v: PdfVal | undefined): number {
    const x = this.res(v);
    return typeof x === "number" ? x : 0;
  }
  /** A value with its reference followed. */
  res(v: PdfVal | undefined, depth = 0): PdfVal | undefined {
    if (depth > 8) return undefined;
    if (v && typeof v === "object" && "ref" in v)
      return this.res(this.get(v.ref) ?? undefined, depth + 1);
    return v;
  }
  dict(v: PdfVal | undefined): Dict | null {
    const x = this.res(v);
    return x instanceof Dict ? x : x instanceof Stream ? x.dict : null;
  }
  get(n: number): PdfVal {
    if (this.cache.has(n)) return this.cache.get(n) ?? null;
    const at = this.offsets.get(n);
    const inside = at === undefined ? this.inner.get(n) : undefined;
    if (at === undefined && !inside) return null;
    this.cache.set(n, null); // a cycle through itself reads nothing
    let v: PdfVal = null;
    try {
      const lx = new Lexer(inside?.data ?? this.b, this.work, inside?.at ?? at);
      const x = parseValue(lx, true);
      v = isKw(x) ? null : (x as PdfVal);
      if (v instanceof Dict && !inside) {
        const save = lx.pos;
        const k = lx.next();
        if (isKw(k, "stream")) {
          let p = lx.pos;
          if (this.b[p] === 13) p++;
          if (this.b[p] === 10) p++;
          const len = this.lengthOf(v.m.Length);
          const end = this.endOf(p, len);
          v = new Stream(v, this.b.subarray(p, end));
        } else lx.pos = save;
      }
    } catch (e) {
      if (e instanceof WorkSpent) throw e;
      v = null;
    }
    this.cache.set(n, v);
    return v;
  }
  private lengthOf(v: PdfVal | undefined): number {
    if (typeof v === "number") return v;
    if (v && typeof v === "object" && "ref" in v) {
      const at = this.offsets.get(v.ref);
      if (at !== undefined) {
        const x = new Lexer(this.b, this.work, at).next();
        if (typeof x === "number") return x;
      }
    }
    return -1;
  }
  /** Where a stream's data ends: by its length when «endstream» follows it, else by «endstream». */
  private endOf(p: number, len: number): number {
    const b = this.b;
    if (len >= 0 && p + len <= b.length) {
      let q = p + len;
      while (q < b.length && WS.has(b[q] as number)) q++;
      if (
        Buffer.from(b.buffer, b.byteOffset + q, Math.min(9, b.length - q)).toString("latin1") ===
        "endstream"
      )
        return p + len;
    }
    // The first one from here on.
    let lo = 0;
    for (let hi = this.ends.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if ((this.ends[mid] as number) < p) lo = mid + 1;
      else hi = mid;
    }
    let end = this.ends[lo] ?? b.length;
    if (b[end - 1] === 10) end--;
    if (b[end - 1] === 13) end--;
    return end;
  }
  /** The filters of a stream, as names. */
  filters(s: Stream): string[] {
    const f = this.res(s.dict.m.Filter);
    return Array.isArray(f) ? f.map((x) => asName(this.res(x)) ?? "") : f ? [asName(f) ?? ""] : [];
  }
  /** A stream's bytes, decoded; null for a filter it does not read (an image's, an unknown one). */
  decode(s: Stream): Uint8Array | null {
    let data = s.raw;
    const parms = this.res(s.dict.m.DecodeParms);
    const fs = this.filters(s);
    if (fs.length > FILTERS_MAX) return null;
    for (const [i, f] of fs.entries()) {
      // The same stream may be asked for from everywhere: each time counts what it costs to decode it again.
      this.work.spend(data.byteLength + 1000);
      if (f === "FlateDecode" || f === "Fl") {
        data = this.inflate(data);
        const p = this.dict(Array.isArray(parms) ? parms[i] : parms);
        const predictor = p ? this.num(p.m.Predictor) : 0;
        if (predictor >= 10) {
          this.work.spend(data.byteLength);
          const out = unpredict(
            data,
            p ? this.num(p.m.Columns) || 1 : 1,
            p ? this.num(p.m.Colors) || 1 : 1,
          );
          if (!out) return null;
          data = out;
        } else if (predictor > 1) return null;
      } else if (f === "ASCIIHexDecode" || f === "AHx") {
        const end = data.indexOf(62);
        data = asciiHex(end < 0 ? data : data.subarray(0, end));
      } else if (f === "ASCII85Decode" || f === "A85") {
        const out = ascii85(data, PDF_INFLATE_MAX - this.inflated);
        if (!out) return null;
        data = out;
      } else return null;
    }
    this.inflated += data.byteLength;
    if (this.inflated > PDF_INFLATE_MAX) return null;
    this.work.spend(1000);
    return data;
  }
  private inflate(data: Uint8Array): Uint8Array {
    const room = PDF_INFLATE_MAX - this.inflated;
    if (room <= 0) return new Uint8Array();
    const one = (o: { finishFlush?: number }) => {
      try {
        return inflateSync(data, { ...o, maxOutputLength: room });
      } catch (e) {
        // One that passes the room left is not tried again, nor any after it: each one cost the whole room.
        if ((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE")
          this.inflated = PDF_INFLATE_MAX;
        return null;
      }
    };
    const whole = one({});
    if (whole) return whole;
    if (this.inflated >= PDF_INFLATE_MAX) return new Uint8Array();
    // A stream cut short still gives what it had.
    return one({ finishFlush: constants.Z_SYNC_FLUSH }) ?? new Uint8Array();
  }
}
/** PNG predictors (10 to 15), each row with its own filter byte. */
function unpredict(data: Uint8Array, columns: number, colors: number): Uint8Array | null {
  if (!(Number.isInteger(columns) && Number.isInteger(colors) && columns > 0 && colors > 0))
    return null;
  const bpp = colors;
  const row = columns * colors;
  const rows = Math.floor(data.length / (row + 1));
  const out = new Uint8Array(rows * row);
  for (let r = 0; r < rows; r++) {
    const f = data[r * (row + 1)] as number;
    for (let i = 0; i < row; i++) {
      const x = data[r * (row + 1) + 1 + i] as number;
      const a = i >= bpp ? (out[r * row + i - bpp] as number) : 0;
      const up = r > 0 ? (out[(r - 1) * row + i] as number) : 0;
      const c = r > 0 && i >= bpp ? (out[(r - 1) * row + i - bpp] as number) : 0;
      let v: number;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + up;
      else if (f === 3) v = x + ((a + up) >> 1);
      else if (f === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
      } else return null;
      out[r * row + i] = v & 255;
    }
  }
  return out;
}
/** Hexadecimal digits as bytes; whatever is not one is left out. */
function asciiHex(data: Uint8Array): Uint8Array {
  const out = new Uint8Array((data.length + 1) >> 1);
  let n = 0;
  let half = -1;
  for (const c of data) {
    const h = hexVal(c);
    if (h < 0) continue;
    if (half < 0) half = h;
    else {
      out[n++] = half * 16 + h;
      half = -1;
    }
  }
  if (half >= 0) out[n++] = half * 16;
  return out.slice(0, n);
}
/** What ASCII85 says, or null when it may be over `max` bytes. */
function ascii85(data: Uint8Array, max: number): Uint8Array | null {
  // A «z» is four zeros: counted first, so the result has its size from the start.
  let zeros = 0;
  for (const c of data) if (c === 122) zeros++;
  if (zeros * 4 + data.length > max) return null;
  const out = new Uint8Array(zeros * 4 + data.length);
  let n = 0;
  let v = 0;
  let k = 0;
  const flush = (bytes: number) => {
    for (; k < 5; k++) v = v * 85 + 84;
    for (let i = 0; i < bytes; i++) out[n++] = (v >>> (24 - 8 * i)) & 255;
    v = 0;
    k = 0;
  };
  for (const c of data) {
    if (c === 126) break; // ~>
    if (WS.has(c)) continue;
    if (c === 122 && k === 0) {
      n += 4;
      continue;
    }
    if (c < 33 || c > 117) continue;
    v = v * 85 + (c - 33);
    if (++k === 5) flush(4);
  }
  if (k) flush(k - 1);
  return out.slice(0, n);
}

/** How a font's codes become text: its ToUnicode map, or its simple encoding. */
interface Font {
  bytes: 1 | 2;
  map: Map<number, string>;
  /** A simple font's code with no map: its encoding (WinAnsi, or its Differences). */
  simple: boolean;
  /** Each code's advance, in thousandths of the size (`Widths`, or a CID font's `W`); `dw` for the rest. */
  widths: Map<number, number>;
  dw: number;
}

/** Glyph names a font's Differences give, as text (the Adobe Glyph List, the part European text uses). */
const GLYPHS: Record<string, string> = {
  space: " ",
  exclam: "!",
  quotedbl: '"',
  numbersign: "#",
  dollar: "$",
  percent: "%",
  ampersand: "&",
  quotesingle: "'",
  parenleft: "(",
  parenright: ")",
  asterisk: "*",
  plus: "+",
  comma: ",",
  hyphen: "-",
  period: ".",
  slash: "/",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  colon: ":",
  semicolon: ";",
  less: "<",
  equal: "=",
  greater: ">",
  question: "?",
  at: "@",
  bracketleft: "[",
  backslash: "\\",
  bracketright: "]",
  underscore: "_",
  braceleft: "{",
  bar: "|",
  braceright: "}",
  asciitilde: "~",
  quoteright: "’",
  quoteleft: "‘",
  quotedblleft: "“",
  quotedblright: "”",
  endash: "–",
  emdash: "—",
  bullet: "•",
  ellipsis: "…",
  Euro: "€",
  euro: "€",
  ordfeminine: "ª",
  ordmasculine: "º",
  degree: "°",
  exclamdown: "¡",
  questiondown: "¿",
  guillemotleft: "«",
  guillemotright: "»",
  periodcentered: "·",
  minus: "−",
  multiply: "×",
  divide: "÷",
  copyright: "©",
  registered: "®",
  section: "§",
  paragraph: "¶",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  ntilde: "ñ",
  Ntilde: "Ñ",
  udieresis: "ü",
  Udieresis: "Ü",
  agrave: "à",
  egrave: "è",
  igrave: "ì",
  ograve: "ò",
  ugrave: "ù",
  Agrave: "À",
  Egrave: "È",
  ccedilla: "ç",
  Ccedilla: "Ç",
  adieresis: "ä",
  odieresis: "ö",
  Adieresis: "Ä",
  Odieresis: "Ö",
  germandbls: "ß",
  acircumflex: "â",
  ecircumflex: "ê",
  icircumflex: "î",
  ocircumflex: "ô",
  ucircumflex: "û",
  idieresis: "ï",
  edieresis: "ë",
  atilde: "ã",
  otilde: "õ",
  fi: "fi",
  fl: "fl",
  nbspace: " ",
  sterling: "£",
  yen: "¥",
  cent: "¢",
};
const glyphText = (name: string): string => {
  if (name in GLYPHS) return GLYPHS[name] as string;
  if (/^[A-Za-z]$/.test(name)) return name;
  const u = /^uni([0-9A-Fa-f]{4})$/.exec(name) ?? /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  const code = u ? Number.parseInt(u[1] as string, 16) : 0;
  return code && code <= 0x10ffff ? String.fromCodePoint(code) : "";
};
/** Windows-1252's bytes 0x80–0x9F (WinAnsiEncoding, the usual simple font's); the rest is Latin-1. */
const CP1252: Record<number, string> = {
  128: "€",
  130: "‚",
  131: "ƒ",
  132: "„",
  133: "…",
  134: "†",
  135: "‡",
  136: "ˆ",
  137: "‰",
  138: "Š",
  139: "‹",
  140: "Œ",
  142: "Ž",
  145: "‘",
  146: "’",
  147: "“",
  148: "”",
  149: "•",
  150: "–",
  151: "—",
  152: "˜",
  153: "™",
  154: "š",
  155: "›",
  156: "œ",
  158: "ž",
  159: "Ÿ",
};

function utf16be(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i + 1 < b.length && s.length < GLYPH_MAX; i += 2)
    s += String.fromCharCode(((b[i] as number) << 8) | (b[i + 1] as number));
  return s;
}
/** The highest code a font's map has: what a text shows are one or two bytes. */
const CODE_MAX = 0xffff;
/** A code of a map, or -1: one of more bytes shows nothing, and past what a number tells apart it never ended. */
const codeOf = (b: Uint8Array): number => {
  const v = b.length > 6 ? -1 : b.reduce((n, x) => n * 256 + x, 0);
  return v > CODE_MAX ? -1 : v;
};
const isCode = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= CODE_MAX;

/** What an entry of a font's map counts as work: it takes its place in memory too. */
const MAP_COST = 64;
/** A font's ToUnicode CMap: its code size and what each code says. */
function readCMap(data: Uint8Array, work: ReadingWork): { bytes: 1 | 2; map: Map<number, string> } {
  const lx = new Lexer(data, work);
  const map = new Map<number, string>();
  let bytes: 1 | 2 = 1;
  const ops: (PdfVal | Kw)[] = [];
  for (let t = lx.next(); t !== null; t = lx.next()) {
    if (isKw(t, "[")) {
      lx.pos--;
      const arr = parseValue(lx, false);
      ops.push(arr as PdfVal);
      continue;
    }
    if (isKw(t, "endcodespacerange")) {
      const lens = ops.filter(
        (x): x is { str: Uint8Array } => !!x && typeof x === "object" && "str" in x,
      );
      if (lens.length && lens.every((x) => x.str.length === 2)) bytes = 2;
      ops.length = 0;
    } else if (isKw(t, "endbfchar")) {
      for (let i = 0; i + 1 < ops.length; i += 2) {
        const a = ops[i];
        const v = ops[i + 1];
        if (a && typeof a === "object" && "str" in a && v && typeof v === "object" && "str" in v) {
          work.spend(MAP_COST);
          map.set(codeOf(a.str), utf16be(v.str));
        }
      }
      ops.length = 0;
    } else if (isKw(t, "endbfrange")) {
      for (let i = 0; i + 2 < ops.length; i += 3) {
        const lo = ops[i];
        const hi = ops[i + 1];
        const v = ops[i + 2];
        if (
          !(
            lo &&
            typeof lo === "object" &&
            "str" in lo &&
            hi &&
            typeof hi === "object" &&
            "str" in hi
          )
        )
          continue;
        const a = codeOf(lo.str);
        const z = codeOf(hi.str);
        if (a < 0 || z < a) continue;
        if (Array.isArray(v))
          v.forEach((x, k) => {
            if (x && typeof x === "object" && "str" in x && a + k <= z)
              map.set(a + k, utf16be(x.str));
          });
        else if (v && typeof v === "object" && "str" in v) {
          const base = v.str.subarray(0, GLYPH_MAX * 2);
          work.spend((z - a + 1) * (MAP_COST + base.length * 4));
          for (let c = a; c <= z; c++) {
            const d = Uint8Array.from(base);
            const last = d.length - 1;
            if (last >= 0) {
              const sum = (d[last] as number) + (c - a);
              d[last] = sum & 255;
              if (last >= 1) d[last - 1] = ((d[last - 1] as number) + (sum >> 8)) & 255;
            }
            map.set(c, utf16be(d));
          }
        }
      }
      ops.length = 0;
    } else if (
      isKw(t, "begincodespacerange") ||
      isKw(t, "beginbfchar") ||
      isKw(t, "beginbfrange")
    ) {
      ops.length = 0;
    } else if (!isKw(t)) {
      // Both ends and the text of every code there is: more is not a map's.
      if (ops.length > CODE_MAX * 3) break;
      ops.push(t);
    } else ops.length = 0;
  }
  return { bytes, map };
}

function fontOf(doc: Doc, v: PdfVal | undefined, cache: Map<unknown, Font>): Font {
  const key = v && typeof v === "object" && "ref" in v ? v.ref : v;
  const hit = cache.get(key);
  if (hit) return hit;
  const d = doc.dict(v);
  const font: Font = { bytes: 1, map: new Map(), simple: true, widths: new Map(), dw: 500 };
  if (d) {
    const type0 = asName(d.m.Subtype) === "Type0";
    readWidths(doc, d, type0, font);
    const tu = doc.res(d.m.ToUnicode);
    if (tu instanceof Stream) {
      const data = doc.decode(tu);
      if (data) {
        const c = readCMap(data, doc.work);
        font.bytes = type0 ? 2 : c.bytes;
        font.map = c.map;
      }
    } else if (type0) font.bytes = 2;
    font.simple = !type0;
    const enc = doc.res(d.m.Encoding);
    const diffs = enc instanceof Dict ? doc.res(enc.m.Differences) : undefined;
    if (!type0 && Array.isArray(diffs)) {
      let code = 0;
      for (const x of diffs) {
        doc.work.spend(MAP_COST);
        const y = doc.res(x);
        if (typeof y === "number") code = y;
        else {
          const n = asName(y);
          if (n !== null) {
            const t = glyphText(n);
            if (t && !font.map.has(code)) font.map.set(code, t);
            code++;
          }
        }
      }
    }
  }
  cache.set(key, font);
  return font;
}
/** How far each code moves the pen: what tells a space from a pen moved between two pieces of one word. */
function readWidths(doc: Doc, d: Dict, type0: boolean, font: Font) {
  if (type0) {
    const desc = doc.res(d.m.DescendantFonts);
    const cid = doc.dict(Array.isArray(desc) ? desc[0] : undefined);
    if (!cid) return;
    font.dw = cid.m.DW !== undefined ? doc.num(cid.m.DW) : 1000;
    const w = doc.res(cid.m.W);
    if (!Array.isArray(w)) return;
    for (let i = 0; i < w.length; ) {
      const first = doc.num(w[i]);
      const next = doc.res(w[i + 1]);
      doc.work.spend(MAP_COST);
      if (Array.isArray(next)) {
        widthsFrom(doc, font, first, next);
        i += 2;
      } else {
        const last = Math.min(doc.num(next), CODE_MAX);
        const width = doc.num(w[i + 2]);
        if (isCode(first) && last >= first) {
          doc.work.spend((last - first + 1) * MAP_COST);
          for (let c = first; c <= last; c++) font.widths.set(c, width);
        }
        i += 3;
      }
    }
    return;
  }
  const fd = doc.dict(d.m.FontDescriptor);
  if (fd?.m.MissingWidth !== undefined) font.dw = doc.num(fd.m.MissingWidth);
  const ws = doc.res(d.m.Widths);
  const first = doc.num(d.m.FirstChar);
  if (Array.isArray(ws)) widthsFrom(doc, font, first, ws);
}
/** The widths of the codes from `first` on, one each. */
function widthsFrom(doc: Doc, font: Font, first: number, widths: readonly PdfVal[]) {
  const n = isCode(first) ? Math.min(widths.length, CODE_MAX + 1 - first) : 0;
  doc.work.spend(n * MAP_COST);
  for (let k = 0; k < n; k++) font.widths.set(first + k, doc.num(widths[k]));
}
/** How far a string moves the pen, in text space at size `size`. */
function advance(font: Font | null, s: Uint8Array, size: number): number {
  let w = 0;
  if (font?.bytes === 2)
    for (let i = 0; i + 1 < s.length; i += 2)
      w += font.widths.get(((s[i] as number) << 8) | (s[i + 1] as number)) ?? font.dw;
  else for (const c of s) w += font?.widths.get(c) ?? font?.dw ?? 500;
  return (w / 1000) * size;
}
/** What a string says, up to a little over `PDF_TEXT_MAX`: one may be as long as all that a PDF unpacks. */
function show(font: Font | null, all: Uint8Array): string {
  const s = all.subarray(0, (PDF_TEXT_MAX + 1) * 2);
  if (!font) return Buffer.from(s).toString("latin1");
  let out = "";
  if (font.bytes === 2) {
    for (let i = 0; i + 1 < s.length && out.length <= PDF_TEXT_MAX; i += 2)
      out += font.map.get(((s[i] as number) << 8) | (s[i + 1] as number)) ?? "";
    return out;
  }
  for (const c of s) {
    if (out.length > PDF_TEXT_MAX) break;
    out +=
      font.map.get(c) ??
      (font.simple ? (CP1252[c] ?? (c >= 32 ? String.fromCharCode(c) : "")) : "");
  }
  return out;
}

interface Run {
  doc: Doc;
  lines: string[];
  line: string;
  /** Where the last piece shown ended, in the page's text space. */
  end: { x: number; y: number } | null;
  images: Uint8Array[];
  fonts: Map<unknown, Font>;
  /** Characters shown so far, and whether they reached `PDF_TEXT_MAX`: nothing more is read then. */
  shown: number;
  full: boolean;
}
/** What a piece shown adds to the line. */
const say = (r: Run, s: string) => {
  r.line += s.length > PDF_TEXT_MAX ? s.slice(0, PDF_TEXT_MAX) : s;
  r.shown += s.length;
  r.doc.work.spend(s.length);
  if (r.shown > PDF_TEXT_MAX) r.full = true;
};
const newline = (r: Run) => {
  const t = r.line.replace(/\s+/g, " ").trim();
  if (t) r.lines.push(t);
  r.line = "";
};

/** Runs a content stream for its text (and its images), Form XObjects inside it up to depth 3. */
function runContent(r: Run, data: Uint8Array, res: Dict | null, depth: number) {
  const { doc } = r;
  const lx = new Lexer(data, doc.work);
  const stack: (PdfVal | Kw)[] = [];
  let font: Font | null = null;
  let size = 1;
  // The text matrix's scale and origin (Tm, moved by Td), and where the last piece shown ended: a piece on the same
  // line that starts further than a fifth of the size from there follows a space; one on another line, a new line.
  let tm = [1, 0, 0, 1, 0, 0];
  let line = [0, 0];
  let pen = 0;
  const at = (s0: Uint8Array) => {
    const x = (tm[4] as number) + pen * (tm[0] as number);
    const y = tm[5] as number;
    const scale = Math.abs(tm[0] as number) || 1;
    if (r.end) {
      if (Math.abs(y - r.end.y) > Math.max(1, size * scale * 0.4)) newline(r);
      else if (x - r.end.x > size * scale * 0.2 || r.end.x - x > size * scale * 4) r.line += " ";
    }
    pen += advance(font, s0, size);
    r.end = { x: (tm[4] as number) + pen * (tm[0] as number), y };
  };
  const resDict = (k: string) => (res ? doc.dict(res.m[k]) : null);
  for (let t = lx.next(); t !== null && !r.full; t = lx.next()) {
    if (stack.length > 1000) stack.shift();
    if (isKw(t, "[") || isKw(t, "<<")) {
      lx.pos -= t.kw.length;
      const v = parseValue(lx, false) as PdfVal;
      // Only text and moves are read of an operand: a list as long as one may be is not held beside a thousand more.
      if (lx.operand > 1000) stack.length = 0;
      stack.push(v);
      continue;
    }
    if (!isKw(t)) {
      stack.push(t);
      continue;
    }
    const op = t.kw;
    const arg = (i: number) => stack[stack.length - 1 - i];
    switch (op) {
      case "BT":
        tm = [1, 0, 0, 1, 0, 0];
        line = [0, 0];
        pen = 0;
        break;
      case "Tf": {
        const n = asName(arg(1) as PdfVal);
        const fonts = resDict("Font");
        font = n && fonts ? fontOf(doc, fonts.m[n], r.fonts) : null;
        const z = arg(0);
        size = typeof z === "number" && z !== 0 ? Math.abs(z) : 1;
        break;
      }
      case "Td":
      case "TD": {
        const tx = arg(1);
        const ty = arg(0);
        if (typeof tx !== "number" || typeof ty !== "number") break;
        line = [
          (line[0] as number) + tx * (tm[0] as number) + ty * (tm[2] as number),
          (line[1] as number) + tx * (tm[1] as number) + ty * (tm[3] as number),
        ];
        tm = [tm[0], tm[1], tm[2], tm[3], line[0], line[1]] as number[];
        pen = 0;
        break;
      }
      case "Tm": {
        const m = [5, 4, 3, 2, 1, 0].map((k) => arg(k));
        if (!m.every((x) => typeof x === "number")) break;
        tm = m as number[];
        line = [tm[4] as number, tm[5] as number];
        pen = 0;
        break;
      }
      case "T*":
        newline(r);
        r.end = null;
        pen = 0;
        break;
      case "Tj":
      case "'":
      case '"': {
        if (op !== "Tj") {
          newline(r);
          r.end = null;
          pen = 0;
        }
        const s = arg(0);
        if (s && typeof s === "object" && "str" in s) {
          at(s.str);
          say(r, show(font, s.str));
        }
        break;
      }
      case "TJ": {
        const a = arg(0);
        if (Array.isArray(a))
          for (const x of a) {
            if (r.full) break;
            if (x && typeof x === "object" && "str" in x) {
              at(x.str);
              say(r, show(font, x.str));
            } else if (typeof x === "number") pen -= (x / 1000) * size;
          }
        break;
      }
      case "Do": {
        const n = asName(arg(0) as PdfVal);
        const xs = resDict("XObject");
        const x = n && xs ? doc.res(xs.m[n]) : undefined;
        if (!(x instanceof Stream)) break;
        const sub = asName(x.dict.m.Subtype);
        if (sub === "Form" && depth < 3) {
          const data2 = doc.decode(x);
          if (data2) runContent(r, data2, doc.dict(x.dict.m.Resources) ?? res, depth + 1);
        } else if (sub === "Image" && r.images.length < PDF_IMAGES_MAX) {
          const fs = doc.filters(x);
          if (fs.length === 1 && (fs[0] === "DCTDecode" || fs[0] === "DCT")) r.images.push(x.raw);
        }
        break;
      }
      case "BI": {
        // An inline image: its data is skipped to its «EI».
        const b = lx.b;
        const id = Buffer.from(b.buffer, b.byteOffset, b.byteLength).indexOf(
          "ID",
          lx.pos,
          "latin1",
        );
        if (id < 0) return;
        let p = id + 3;
        for (; p < b.length - 2; p++)
          if (
            WS.has(b[p - 1] as number) &&
            b[p] === 69 &&
            b[p + 1] === 73 &&
            (p + 2 >= b.length || WS.has(b[p + 2] as number))
          )
            break;
        lx.pos = p + 2;
        break;
      }
    }
    stack.length = 0;
  }
}

/** The objects that may be the catalogue: those the file says, then every one. */
function* catalogues(doc: Doc): Generator<number> {
  yield* doc.roots;
  yield* doc.offsets.keys();
  yield* doc.inner.keys();
}
/** The pages in order, each with the resources it inherits. */
function pagesOf(doc: Doc): { page: Dict; res: Dict | null }[] {
  const out: { page: Dict; res: Dict | null }[] = [];
  const seen = new Set<Dict>();
  const walk = (v: PdfVal | undefined, res: Dict | null, depth: number) => {
    const d = doc.dict(v);
    if (!d || seen.has(d) || depth > 32 || out.length > PDF_PAGES_MAX) return;
    seen.add(d);
    const here = doc.dict(d.m.Resources) ?? res;
    const kids = doc.res(d.m.Kids);
    if (Array.isArray(kids)) doc.work.spend(kids.length * 10);
    if (Array.isArray(kids)) for (const k of kids) walk(k, here, depth + 1);
    else if (asName(d.m.Type) === "Page" || d.m.Contents !== undefined)
      out.push({ page: d, res: here });
  };
  for (const n of catalogues(doc)) {
    const d = doc.dict(doc.get(n));
    if (d && asName(d.m.Type) === "Catalog") {
      walk(d.m.Pages, null, 0);
      if (out.length) return out;
    }
  }
  // No catalogue to follow (a broken file): its pages in the order of their numbers.
  for (const n of [...doc.offsets.keys()].sort((a, b) => a - b)) {
    const d = doc.dict(doc.get(n));
    if (d && asName(d.m.Type) === "Page") out.push({ page: d, res: doc.dict(d.m.Resources) });
  }
  return out;
}

/** What code reads of a PDF within `work`: its pages' text, and its scanned pages' JPEGs. */
export function readPdf(bytes: Uint8Array, work = new ReadingWork()): PdfReading {
  const head = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    Math.min(bytes.byteLength, 1024),
  ).toString("latin1");
  const none = (encrypted: boolean): PdfReading => ({
    text: "",
    images: [],
    pages: 0,
    cut: false,
    encrypted,
  });
  if (!head.includes("%PDF-")) return none(false);
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (/\/Encrypt\s*(\d+\s+\d+\s+R|<<)/.test(all.toString("latin1"))) return none(true);
  let read: { pages: { page: Dict; res: Dict | null }[]; r: Run } | null = null;
  let spent = false;
  try {
    const doc = new Doc(bytes, work);
    const pages = pagesOf(doc);
    read = {
      pages,
      r: {
        doc,
        lines: [],
        line: "",
        end: null,
        images: [],
        fonts: new Map(),
        shown: 0,
        full: false,
      },
    };
    readPages(read.r, pages.slice(0, PDF_PAGES_MAX));
  } catch (e) {
    // What was read before the work ran out is given, and said to be cut.
    if (!(e instanceof WorkSpent)) throw e;
    spent = true;
    if (read) newline(read.r);
  }
  if (!read) return { ...none(false), cut: true };
  const { r, pages } = read;
  return {
    // A ligature («ﬁ») is its letters.
    text: r.lines
      .join("\n")
      .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"))
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    images: r.images,
    pages: pages.length,
    cut: pages.length > PDF_PAGES_MAX || spent || r.full,
    encrypted: false,
  };
}

/** The pages' content, one after another, each on lines of its own. */
function readPages(r: Run, pages: readonly { page: Dict; res: Dict | null }[]) {
  const { doc } = r;
  for (const { page, res } of pages) {
    if (r.full) return;
    const c = doc.res(page.m.Contents);
    const parts = Array.isArray(c) ? c.map((x) => doc.res(x)) : [c];
    const data = parts.flatMap((p) => {
      const d = p instanceof Stream ? doc.decode(p) : null;
      return d ? [d, Uint8Array.of(10)] : [];
    });
    if (data.length) runContent(r, Buffer.concat(data), res, 0);
    newline(r);
    r.end = null;
    r.lines.push("");
  }
}
