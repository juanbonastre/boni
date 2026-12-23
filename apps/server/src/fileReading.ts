/**
 * What code reads of a file for a reader (docs/sistema.md §4.7, docs/correo.md §4.6; A-24): a sheet's rows, a text
 * file, a PDF's text, or the image itself (a photo, a scan's pages). One reader for a mail's attachments and for a
 * file the owner drops on Boni's window. Each cap is here, and each says what the reading left out.
 */
import { readRows, type SheetLimits } from "./money/sheets.ts";
import { readPdf } from "./pdf.ts";
import { ReadingWork } from "./readingWork.ts";

/** Bytes kept of one attachment of a mail (decided 2026-11-02). */
export const ATTACHMENT_MAX = 8 * 1024 * 1024;
/** Text handed to a reader of one file, at most (as of a mail's attachments together). */
export const TEXT_MAX = 50_000;
/** Bytes of a file opened to be read, at most: a bigger one stays a reference (its name, type, size and folder). */
export const READ_MAX = 20_000_000;
/** One image shown to a model, at most (the Anthropic API's own limit); a bigger photo stays a reference. */
export const IMAGE_MAX = 5_000_000;
/** The images a model is shown: what the APIs take. A HEIC photo, a TIFF, stay references. */
export const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);
/** Rows of a sheet read, at most. */
export const ROWS_MAX = 2000;
/**
 * An attached .xlsx's files unpacked, at most (task 164): 2,000 rows of a wide statement are well under 2 MB of XML,
 * and of all of it the reader gets `TEXT_MAX` characters. Past it the sheet is not read, as a damaged one.
 */
export const SHEET_READ_MAX = 8 * 1024 * 1024;
/**
 * Cells of an attached sheet laid out, at most: `ROWS_MAX` rows of 500 columns. Each cell takes at least a tab of the
 * reader's `TEXT_MAX`, so a wider sheet gives the reader nothing more; past it the sheet is not read.
 */
export const SHEET_CELLS_READ_MAX = ROWS_MAX * 500;
export const ATTACHED: SheetLimits = {
  bytes: SHEET_READ_MAX,
  cells: SHEET_CELLS_READ_MAX,
  rows: ROWS_MAX,
};
/**
 * What a reader gets of a file, as a word the chip says: its text, its image, or only the file (too big to read,
 * or of a kind code does not read).
 */
export type FileState = "text" | "image" | "too-big" | "unreadable";

const SHEET = /\.(csv|xlsx|xls)$/;
const TEXT = /\.(txt|md)$/;
const isPdf = (name: string, mime: string) => mime === "application/pdf" || /\.pdf$/.test(name);

/** What a file will give a reader, from its name, type and size, before reading it (the chip says it at once). */
export function fileState(name: string, mime: string, size: number): FileState {
  const n = name.toLowerCase();
  if (IMAGE_TYPES.has(mime)) return size > IMAGE_MAX ? "too-big" : "image";
  if (
    !(
      SHEET.test(n) ||
      TEXT.test(n) ||
      mime === "text/csv" ||
      mime === "text/plain" ||
      isPdf(n, mime)
    )
  )
    return "unreadable";
  return size > READ_MAX ? "too-big" : "text";
}

/** A file's reading: the text (cut at `TEXT_MAX`), the images, and whether anything was left out. */
export interface FileReading {
  state: FileState;
  text: string;
  images: { mime: string; data: Uint8Array }[];
  /** Text or pages left out by a cap. */
  cut: boolean;
  pages?: number;
}

/** What a byte of a sheet counts as work: its cells are laid out one by one, a PDF's bytes are mostly passed over. */
const SHEET_COST = 4;
/**
 * Rows as text, a line each, up to a little over `TEXT_MAX`: every cell of a sheet may point at the same long text,
 * and all of them together are thousands of times the file (task 165).
 */
function rowsText(rows: readonly (readonly (string | number)[])[]): string {
  const out: string[] = [];
  // The empty cells before the first with something are not text yet: a sheet may start far from its corner.
  let size = 0;
  for (const [i, r] of rows.entries()) {
    if (i) out.push("\n");
    for (const [k, c] of r.entries()) {
      const s = String(c ?? "");
      if (k) out.push("\t");
      out.push(s);
      if (size || s.trim()) size += s.length + 1;
      if (size > TEXT_MAX + 1) return out.join("");
    }
  }
  return out.join("");
}

/** A PDF whose pages say almost nothing is a scan: its pages' images are what can be read. */
const SCAN_CHARS_PER_PAGE = 20;

/** What code reads of a file's bytes. */
export function readFile(name: string, mime: string, bytes: Uint8Array): FileReading {
  const nothing = (state: FileState): FileReading => ({ state, text: "", images: [], cut: false });
  const before = fileState(name, mime, bytes.byteLength);
  if (before !== "text" && before !== "image") return nothing(before);
  if (before === "image") return { ...nothing("image"), images: [{ mime, data: bytes }] };
  const n = name.toLowerCase();
  if (isPdf(n, mime)) {
    let p: ReturnType<typeof readPdf>;
    try {
      p = readPdf(bytes);
    } catch {
      return nothing("unreadable");
    }
    const scan = p.text.replace(/\s+/g, "").length < SCAN_CHARS_PER_PAGE * Math.max(1, p.pages);
    const images = scan
      ? p.images
          .filter((d) => d.byteLength <= IMAGE_MAX)
          .map((data) => ({ mime: "image/jpeg", data }))
      : [];
    if (!p.text.trim() && !images.length) return { ...nothing("unreadable"), pages: p.pages };
    return {
      state: p.text.trim() && !scan ? "text" : images.length ? "image" : "text",
      text: p.text.slice(0, TEXT_MAX),
      images,
      cut: p.cut || p.text.length > TEXT_MAX,
      pages: p.pages,
    };
  }
  const all = attachmentText({ name, type: mime, content: bytes });
  // A sheet that starts far from its corner: the empty cells before are not what is asked of it.
  const text = all.slice(0, TEXT_MAX).trim() ? all : all.trimStart();
  if (!text.trim()) return nothing("unreadable");
  return { state: "text", text: text.slice(0, TEXT_MAX), images: [], cut: text.length > TEXT_MAX };
}

/**
 * What the code reads of an attachment for the reader: a sheet's rows (csv, xlsx, xls), a text file or a PDF's
 * text; else nothing. Nothing over `READ_MAX` is opened, a sheet is read within `ATTACHED`, all of it within `work`
 * (one for all the attachments of a mail), and it never throws: a file it cannot or may not read gives "".
 */
export function attachmentText(
  a: { name: string; type: string; content?: Uint8Array },
  work = new ReadingWork(),
): string {
  if (!a.content || a.content.byteLength > READ_MAX) return "";
  try {
    const name = a.name.toLowerCase();
    if (SHEET.test(name) || a.type === "text/csv") {
      work.spend(a.content.byteLength * SHEET_COST);
      return rowsText(
        readRows(a.content, name.endsWith(".csv") || a.type === "text/csv" ? "x.csv" : name, {
          ...ATTACHED,
          unpacked: (bytes, read) => work.spend(read ? bytes * SHEET_COST : bytes),
        }),
      );
    }
    work.spend(a.content.byteLength);
    if (TEXT.test(name) || a.type === "text/plain")
      return new TextDecoder("utf-8").decode(a.content);
    if (isPdf(name, a.type)) return readPdf(a.content, work).text;
  } catch {
    // an attachment the reader cannot parse: its name is still in the mail
  }
  return "";
}
