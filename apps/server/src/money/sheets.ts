/**
 * Reading bank statements as rows of cells (ported from `finanzas.py` of the gastos-app repo, 2026-10-23): CSV in
 * any of the usual encodings and separators, .xlsx (the first sheet) and the old binary .xls (BIFF8 inside an
 * OLE2 container, as ING still exports it). Numbers stay numbers (dates as Excel serials), text stays text. No
 * dependencies, and nothing of Node's (bytes.ts): the same code runs in the server and in the box (E4).
 */
import {
  concat,
  cp1252,
  f64,
  i32,
  inflateRaw,
  latin1,
  startsWith,
  u16,
  u32,
  utf8,
  utf16le,
} from "./bytes.ts";

export type Cell = string | number;
export type Row = Cell[];

/** Numbers as banks write them: -12.50, -12,50, 1.234,56, 1,234.56, "12,50 EUR". */
export function parseNum(v: unknown): number {
  if (typeof v === "number") return v;
  let s = String(v ?? "").replace(/[^0-9,.\-+]/g, "");
  if (!s || s === "+" || s === "-") return 0;
  if (s.includes(",") && s.includes(".")) {
    s =
      s.lastIndexOf(",") > s.lastIndexOf(".")
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Date formats the statements use, most specific first (finanzas.py's DT_FORMATS). */
const DATES: { re: RegExp; ymd: [number, number, number]; time: boolean; short?: boolean }[] = [
  { re: /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/, ymd: [1, 2, 3], time: true },
  { re: /^(\d{4})-(\d{2})-(\d{2})$/, ymd: [1, 2, 3], time: false },
  { re: /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/, ymd: [3, 2, 1], time: true },
  { re: /^(\d{2})\/(\d{2})\/(\d{4})$/, ymd: [3, 2, 1], time: false },
  { re: /^(\d{2})-(\d{2})-(\d{4})$/, ymd: [3, 2, 1], time: false },
  { re: /^(\d{2})\/(\d{2})\/(\d{2})$/, ymd: [3, 2, 1], time: false, short: true },
  { re: /^(\d{2})\.(\d{2})\.(\d{4})$/, ymd: [3, 2, 1], time: false },
];

/** A cell as (YYYY-MM-DD, "HH:MM" or "", "HH:MM:SS" or ""); text dates and Excel serial numbers. Throws if neither. */
export function parseDt(v: unknown): [string, string, string] {
  if (typeof v === "number") {
    const ms = Math.round((v - 25569) * 86400) * 1000; // 1899-12-30 is serial 0; 1970-01-01 is 25569
    const d = new Date(ms);
    const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const has = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds();
    const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return [day, has ? hm : "", has ? `${hm}:${pad(d.getUTCSeconds())}` : ""];
  }
  const s = String(v ?? "")
    .trim()
    .replace(/\.\d+$/, "");
  for (const f of DATES) {
    const m = f.re.exec(s);
    if (!m) continue;
    let y = Number(m[f.ymd[0]]);
    if (f.short) y += y < 69 ? 2000 : 1900;
    const mo = Number(m[f.ymd[1]]);
    const d = Number(m[f.ymd[2]]);
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) continue;
    const day = `${y}-${pad(mo)}-${pad(d)}`;
    if (!f.time) return [day, "", ""];
    const hm = `${m[4]}:${m[5]}`;
    return [day, hm, `${hm}:${m[6] ?? "00"}`];
  }
  throw new Error(`fecha no reconocida: '${s}'`);
}

/** Characters of one cell, at most: Excel's own limit. A sheet may point at one long text from every cell. */
export const CELL_MAX = 32_767;
const cellText = (s: string) => (s.length > CELL_MAX ? s.slice(0, CELL_MAX) : s);

// ------------------------------------------------------------------ CSV

function decodeText(raw: Uint8Array): string {
  try {
    const t = utf8(raw, { fatal: true });
    return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
  } catch {
    return cp1252(raw);
  }
}

/** CSV with quotes, its separator guessed from the first lines (comma, semicolon or tab), within `limits`. */
export function readCsvRows(raw: Uint8Array, limits: SheetLimits = SHEET_LIMITS): Row[] {
  const text = decodeText(raw);
  // The first 20 lines, found from the start (task 164: a split of the whole text held every line of a big file).
  let end = 0;
  for (let k = 0; k < 20 && end < text.length; k++) {
    const nl = text.indexOf("\n", end);
    end = nl < 0 ? text.length : nl + 1;
  }
  const marks = [",", ";", "\t"];
  const seen = [0, 0, 0];
  for (let i = 0; i < end; i++) {
    const k = marks.indexOf(text[i] as string);
    if (k >= 0) seen[k] = (seen[k] as number) + 1;
  }
  const most = seen.reduce((a, b, i) => (b > (seen[a] as number) ? i : a), 0);
  const delim = marks[most] as string;
  const rows: Row[] = [];
  let row: string[] = [];
  let laid = 0;
  // A cell is cut from the text whole, never built a character at a time: one of 20 MB took 30 times that (A-54).
  let cell = "";
  let from = 0;
  let quoted = false;
  const put = (at: number) => {
    row.push(cellText(cell + text.slice(from, at)));
    cell = "";
    if (++laid > limits.cells) throw new Error("hoja demasiado grande");
  };
  const endRow = () => {
    rows.push(row.length === 1 && row[0] === "" ? [] : row);
    row = [];
  };
  let i = 0;
  for (; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      const q = text.indexOf('"', i);
      if (q < 0) {
        i = text.length;
        break;
      }
      // Two together are one of the text; one alone ends the quotes. Either way what was read before it is kept.
      const pair = text[q + 1] === '"';
      if (cell.length <= CELL_MAX) cell += text.slice(from, pair ? q + 1 : q);
      i = pair ? q + 1 : q;
      from = i + 1;
      quoted = pair;
    } else if (ch === '"') {
      if (cell.length <= CELL_MAX) cell += text.slice(from, i);
      from = i + 1;
      quoted = true;
    } else if (ch === delim) {
      put(i);
      from = i + 1;
    } else if (ch === "\n" || ch === "\r") {
      put(i);
      endRow();
      if (ch === "\r" && text[i + 1] === "\n") i++;
      from = i + 1;
      if (rows.length >= limits.rows) break;
    }
  }
  if (rows.length < limits.rows && (row.length || cell || from < i)) {
    put(i);
    endRow();
  }
  return rows;
}

// ------------------------------------------------------------------ XLSX

/**
 * What one reading of a sheet may take (task 164: a mail's .xlsx hung the server). `bytes`: the archive's files
 * unpacked, together, at most (past it the reading throws, before anything is held whole); `cells`: cells laid out
 * in rows, empty ones of a row's width included (past it, it throws); `rows`: rows read (the rest are left out).
 */
export interface SheetLimits {
  bytes: number;
  cells: number;
  rows: number;
  /** Told the bytes unpacked, and whether they are read, for who counts the work of several files together. */
  unpacked?: (bytes: number, read: boolean) => void;
}
/** Unpacked bytes of one .xlsx, at most, for every reading: a statement of years is a few MB. */
export const SHEET_UNPACKED_MAX = 32 * 1024 * 1024;
/** Cells of one sheet, at most, for every reading: a statement of years is some hundred thousand. */
export const SHEET_CELLS_MAX = 2_000_000;
export const SHEET_LIMITS: SheetLimits = {
  bytes: SHEET_UNPACKED_MAX,
  cells: SHEET_CELLS_MAX,
  rows: Number.POSITIVE_INFINITY,
};

/**
 * The files of a ZIP by name (central directory; stored or deflated entries), each unpacked when asked and only up to
 * the bytes it is given (past them, it throws).
 */
function unzip(buf: Uint8Array): Map<string, (max: number) => Uint8Array> {
  const out = new Map<string, (max: number) => Uint8Array>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (u32(buf, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error("xlsx sin directorio");
  const n = u16(buf, eocd + 10);
  let p = u32(buf, eocd + 16);
  for (let k = 0; k < n; k++) {
    if (u32(buf, p) !== 0x02014b50) throw new Error("xlsx dañado");
    const method = u16(buf, p + 10);
    const size = u32(buf, p + 20);
    const nameLen = u16(buf, p + 28);
    const extra = u16(buf, p + 30);
    const comment = u16(buf, p + 32);
    const local = u32(buf, p + 42);
    const name = utf8(buf.subarray(p + 46, p + 46 + nameLen));
    const lh = local + 30 + u16(buf, local + 26) + u16(buf, local + 28);
    const data = buf.subarray(lh, lh + size);
    out.set(name, (max) => (method === 8 ? inflateRaw(data, max) : data));
    p += 46 + nameLen + extra + comment;
  }
  return out;
}
const xmlText = (s: string) =>
  s
    // A tag holds no «<» (XML escapes it), so each «<» starts at most one match: one pass.
    .replace(/<[^<>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
const ATTR_R = /\sr="([^"]*)"/;
const ATTR_T = /\st="([^"]*)"/;

function colIndex(ref: string | null): number | null {
  const m = /^[A-Z]+/.exec(ref ?? "");
  if (!m) return null;
  let n = 0;
  for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/**
 * Each element `<tag …>body</tag>` or `<tag …/>` of `xml`, in order: its opening tag and its body ("" when it closes
 * itself). One forward pass (task 164): each opening tag is found with `indexOf`, its end with `indexOf` from there,
 * never a pattern spanning the element; an opening tag left open ends the scan with what was read before it. `<tag`
 * counts when whitespace, «>» or «/» follows it (`<row`, not `<rowBreaks`).
 */
function* elements(xml: string, tag: string): Generator<{ open: string; body: string }> {
  const start = `<${tag}`;
  const close = `</${tag}>`;
  for (let i = 0; ; ) {
    const s = xml.indexOf(start, i);
    if (s < 0) return;
    const after = xml.charCodeAt(s + start.length);
    i = s + start.length;
    if (!(after === 62 || after === 47 || after === 32 || (after >= 9 && after <= 13))) continue;
    const gt = xml.indexOf(">", i);
    if (gt < 0) return;
    const open = xml.slice(s, gt + 1);
    if (xml.charCodeAt(gt - 1) === 47) {
      yield { open, body: "" };
      i = gt + 1;
      continue;
    }
    const end = xml.indexOf(close, gt + 1);
    if (end < 0) return;
    yield { open, body: xml.slice(gt + 1, end) };
    i = end + close.length;
  }
}

/** The text of an `<si>` or an inline `<is>`: its `<t>` pieces joined. */
const pieces = (body: string) => {
  let out = "";
  for (const t of elements(body, "t")) out += xmlText(t.body);
  return out;
};

const SHEET_FILE = /^xl\/worksheets\/sheet(\d+)\.xml$/;

/** The first worksheet of an .xlsx. */
export function readXlsxRows(raw: Uint8Array, limits: SheetLimits = SHEET_LIMITS): Row[] {
  const files = unzip(raw);
  let left = limits.bytes;
  const take = (name: string) => {
    const file = files.get(name);
    if (!file) return "";
    let bytes: Uint8Array;
    try {
      bytes = file(left);
    } catch (e) {
      // How far it got is not said: at most the limit, and at most what DEFLATE can make of the file (1,032 times).
      limits.unpacked?.(Math.min(left, raw.byteLength * 1032), false);
      throw e;
    }
    limits.unpacked?.(bytes.byteLength, true);
    if (bytes.byteLength > left) throw new Error("xlsx demasiado grande");
    left -= bytes.byteLength;
    return utf8(bytes);
  };
  const shared: string[] = [];
  const sst = take("xl/sharedStrings.xml");
  for (const si of elements(sst, "si")) shared.push(cellText(pieces(si.body)));
  const sheets = [...files.keys()]
    .filter((n) => SHEET_FILE.test(n))
    .sort((a, b) => Number(SHEET_FILE.exec(a)?.[1]) - Number(SHEET_FILE.exec(b)?.[1]));
  if (!sheets.length) throw new Error("xlsx sin hojas");
  const xml = take(sheets[0] as string);
  const rows: Row[] = [];
  let laid = 0;
  for (const r of elements(xml, "row")) {
    if (rows.length >= limits.rows) break;
    const cells = new Map<number, Cell>();
    let next = 0;
    let width = 0;
    for (const c of elements(r.body, "c")) {
      const col = colIndex(ATTR_R.exec(c.open)?.[1] ?? null) ?? next;
      next = col + 1;
      width = Math.max(width, next);
      const t = ATTR_T.exec(c.open)?.[1] ?? null;
      const vAt = c.body.indexOf("<v>");
      const vEnd = vAt < 0 ? -1 : c.body.indexOf("</v>", vAt + 3);
      const v = vEnd < 0 ? undefined : c.body.slice(vAt + 3, vEnd);
      let val: Cell;
      if (t === "s") val = v !== undefined ? (shared[Number(v)] ?? "") : "";
      else if (t === "inlineStr") val = cellText(pieces(c.body));
      else if (v === undefined) val = "";
      else if (t === "str" || t === "e" || t === "b") val = cellText(xmlText(v));
      else val = Number(v);
      cells.set(col, val);
    }
    laid += width;
    if (laid > limits.cells) throw new Error("hoja demasiado grande");
    rows.push(Array.from({ length: width }, (_x, i) => cells.get(i) ?? ""));
  }
  return rows;
}

// ------------------------------------------------------------------ XLS (BIFF8 in OLE2)

const OLE = Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const END = 0xfffffffa;

/** One stream of an OLE2 compound file (the container of an old .xls). */
function oleStream(data: Uint8Array, names = ["Workbook", "Book"]): Uint8Array {
  if (!startsWith(data, OLE)) throw new Error("no es un archivo OLE2");
  // Sectors are of 512 or 4,096 bytes, small ones of 64 ([MS-CFB] 2.2); any other size is a forged header, and a tiny
  // one made each table as long as the file has bytes (task 165).
  const shift = u16(data, 0x1e);
  const miniShift = u16(data, 0x20);
  if (shift < 7 || shift > 16 || miniShift < 4 || miniShift > shift)
    throw new Error("el .xls está dañado");
  const ssz = 1 << shift;
  const msz = 1 << miniShift;
  const nFat = u32(data, 0x2c);
  const firstDir = u32(data, 0x30);
  const cutoff = u32(data, 0x38);
  const firstMfat = u32(data, 0x3c);
  const nMfat = u32(data, 0x40);
  const firstDifat = u32(data, 0x44);
  const nDifat = u32(data, 0x48);
  // No table has more sectors than the file (task 164: a forged count, or a chain that loops, never runs on).
  const sectors = Math.ceil(data.length / ssz);
  const sector = (n: number) => data.subarray((n + 1) * ssz, (n + 2) * ssz);
  const u32s = (b: Uint8Array) => Array.from({ length: b.length >> 2 }, (_x, i) => u32(b, i * 4));
  const difat = u32s(data.subarray(0x4c, 0x4c + 109 * 4));
  let s = firstDifat;
  const per = ssz / 4 - 1;
  for (let k = 0; k < Math.min(nDifat, sectors) && s < END; k++) {
    const vals = u32s(sector(s));
    for (const v of vals.slice(0, per)) difat.push(v);
    s = vals[per] ?? END;
  }
  const fat: number[] = [];
  // A table names each sector of the file once: past that it repeats itself.
  for (const x of difat.slice(0, Math.min(nFat, sectors))) {
    if (fat.length > sectors) break;
    for (const v of u32s(sector(x))) fat.push(v);
  }
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    const seen = new Set<number>();
    let c = start;
    for (let guard = 0; c < END && guard <= table.length && !seen.has(c); guard++) {
      seen.add(c);
      out.push(c);
      c = c < table.length ? (table[c] as number) : 0xfffffffe;
    }
    return out;
  };
  const dirs = concat(chain(firstDir, fat).map(sector));
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let off = 0; off + 128 <= dirs.length; off += 128) {
    const nlen = u16(dirs, off + 0x40);
    entries.push({
      // A name has 64 bytes at most: a forged length read 64 KB for each of a hundred thousand entries (task 165).
      name: utf16le(dirs.subarray(off, off + Math.min(Math.max(nlen - 2, 0), 64))),
      type: dirs[off + 0x42] as number,
      start: u32(dirs, off + 0x74),
      size: u32(dirs, off + 0x78),
    });
  }
  const root = entries.find((e) => e.type === 5);
  for (const e of entries) {
    if (e.type !== 2 || !names.includes(e.name)) continue;
    if (e.size >= cutoff) return concat(chain(e.start, fat).map(sector)).subarray(0, e.size);
    const mfat: number[] = [];
    for (const x of chain(firstMfat, fat).slice(0, nMfat))
      for (const v of u32s(sector(x))) mfat.push(v);
    const mini = concat(chain(root?.start ?? END, fat).map(sector));
    return concat(chain(e.start, mfat).map((m) => mini.subarray(m * msz, (m + 1) * msz))).subarray(
      0,
      e.size,
    );
  }
  throw new Error("el .xls no tiene hoja de calculo (stream Workbook)");
}

/** Bytes of a BIFF record and its CONTINUE records (strings may cross the boundary). */
class Pieces {
  private c: Uint8Array[];
  private i = 0;
  private p = 0;
  constructor(chunks: Uint8Array[]) {
    this.c = chunks.filter((x) => x.length);
  }
  private next() {
    while (this.i < this.c.length && this.p >= (this.c[this.i] as Uint8Array).length) {
      this.i++;
      this.p = 0;
    }
    if (this.i >= this.c.length) throw new Error("SST truncada");
  }
  read(n: number): Uint8Array {
    const out: Uint8Array[] = [];
    while (n) {
      this.next();
      const cur = this.c[this.i] as Uint8Array;
      const take = Math.min(n, cur.length - this.p);
      out.push(cur.subarray(this.p, this.p + take));
      this.p += take;
      n -= take;
    }
    return concat(out);
  }
  private chars(cch: number, high: number): string {
    let out = "";
    while (cch) {
      if (this.p >= (this.c[this.i] as Uint8Array).length) {
        // The characters go on in the next record, which starts with its own flags byte.
        this.i++;
        if (this.i >= this.c.length) throw new Error("SST truncada");
        high = ((this.c[this.i] as Uint8Array)[0] as number) & 1;
        this.p = 1;
      }
      const cur = this.c[this.i] as Uint8Array;
      const per = high ? 2 : 1;
      if (cur.length - this.p < per) {
        // Half a character at a record's end: the length was forged, and it went round here for ever (task 165).
        this.p = cur.length;
        continue;
      }
      const take = Math.min(cch, Math.floor((cur.length - this.p) / per));
      const raw = cur.subarray(this.p, this.p + take * per);
      out += high ? utf16le(raw) : latin1(raw);
      this.p += take * per;
      cch -= take;
    }
    return out;
  }
  xlstring(cchSize = 2): string {
    const b = this.read(cchSize);
    const cch = cchSize === 2 ? u16(b, 0) : (b[0] as number);
    const flags = this.read(1)[0] as number;
    const runs = flags & 0x08 ? u16(this.read(2), 0) : 0;
    const ext = flags & 0x04 ? u32(this.read(4), 0) : 0;
    const s = this.chars(cch, flags & 0x01);
    if (4 * runs + ext) this.read(4 * runs + ext);
    return s;
  }
}

function rk(raw: Uint8Array): number {
  const u = u32(raw, 0);
  let x: number;
  if (u & 2) x = i32(raw, 0) >> 2;
  else {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setUint32(4, (u & 0xfffffffc) >>> 0, true);
    x = f64(b, 0);
  }
  return u & 1 ? x / 100 : x;
}

/** The first worksheet of an old binary .xls (BIFF8). */
export function readXlsRows(raw: Uint8Array, limits: SheetLimits = SHEET_LIMITS): Row[] {
  const wb = oleStream(raw);
  const sst: string[] = [];
  /** Each row's cells by column; the rows past `limits.rows` count for the width alone. */
  const cells = new Map<number, Map<number, Cell>>();
  let count = 0;
  let maxC = 0;
  let maxR = 0;
  const set = (r: number, c: number, v: Cell) => {
    maxR = Math.max(maxR, r);
    maxC = Math.max(maxC, c);
    if (r >= limits.rows) return;
    let row = cells.get(r);
    if (!row) {
      row = new Map();
      cells.set(r, row);
    }
    if (!row.has(c) && ++count > limits.cells) throw new Error("hoja demasiado grande");
    row.set(c, typeof v === "string" ? cellText(v) : v);
  };
  let sheet = -1;
  let pending: [number, number] | null = null;
  // Record by record, none kept: a file of empty ones held a hundred times its size (task 165).
  for (let pos = 0; pos + 4 <= wb.length; ) {
    const type = u16(wb, pos);
    const len = u16(wb, pos + 2);
    const d = wb.subarray(pos + 4, pos + 4 + len);
    pos += 4 + len;
    if (type === 0x0809) {
      sheet++;
      continue;
    }
    if (type === 0x00fc) {
      const chunks = [d.subarray(8)];
      while (pos + 4 <= wb.length && u16(wb, pos) === 0x003c) {
        const more = u16(wb, pos + 2);
        chunks.push(wb.subarray(pos + 4, pos + 4 + more));
        pos += 4 + more;
      }
      const pieces = new Pieces(chunks);
      const n = u32(d, 4);
      for (let i = 0; i < n; i++) {
        if (sst.length >= limits.cells) throw new Error("hoja demasiado grande");
        sst.push(cellText(pieces.xlstring()));
      }
      continue;
    }
    if (sheet !== 1) {
      if (sheet > 1) break;
      continue;
    }
    if (type === 0x00fd) {
      const idx = u32(d, 6);
      set(u16(d, 0), u16(d, 2), sst[idx] ?? "");
    } else if (type === 0x0203) {
      set(u16(d, 0), u16(d, 2), f64(d, 6));
    } else if (type === 0x027e) {
      set(u16(d, 0), u16(d, 2), rk(d.subarray(6, 10)));
    } else if (type === 0x00bd) {
      const r = u16(d, 0);
      const c0 = u16(d, 2);
      for (let n = 0; n < Math.floor((d.length - 6) / 6); n++)
        set(r, c0 + n, rk(d.subarray(4 + n * 6 + 2, 4 + n * 6 + 6)));
    } else if (type === 0x0204 || type === 0x00d6) {
      set(u16(d, 0), u16(d, 2), new Pieces([d.subarray(6)]).xlstring());
    } else if (type === 0x0006) {
      const [r, c] = [u16(d, 0), u16(d, 2)];
      const res = d.subarray(6, 14);
      if (res[6] === 0xff && res[7] === 0xff) {
        pending = res[0] === 0 ? [r, c] : null;
        if (res[0] !== 0) set(r, c, "");
      } else set(r, c, f64(res, 0));
    } else if (type === 0x0207 && pending) {
      set(pending[0], pending[1], new Pieces([d]).xlstring());
      pending = null;
    }
  }
  if (!cells.size) return [];
  // Every row with a cell is as wide as the widest; empty ones are []. Counted before laying out (task 164).
  const many = Math.min(maxR + 1, limits.rows);
  if (cells.size * (maxC + 1) > limits.cells) throw new Error("hoja demasiado grande");
  const rows: Row[] = [];
  for (let r = 0; r < many; r++) {
    const row = cells.get(r);
    rows.push(row ? Array.from({ length: maxC + 1 }, (_x, c) => row.get(c) ?? "") : []);
  }
  return rows;
}

/** Any statement by its first bytes (and a .csv name for text), within `limits` (`SHEET_LIMITS` by default). */
export function readRows(raw: Uint8Array, name: string, limits: SheetLimits = SHEET_LIMITS): Row[] {
  if (raw[0] === 0x50 && raw[1] === 0x4b) return readXlsxRows(raw, limits);
  if (startsWith(raw, OLE)) return readXlsRows(raw, limits);
  if (name.toLowerCase().endsWith(".csv")) return readCsvRows(raw, limits);
  const ext = /\.[^.]*$/.exec(name)?.[0] ?? "";
  throw new Error(`formato no soportado (${ext}): guardalo como .xlsx o .csv`);
}
