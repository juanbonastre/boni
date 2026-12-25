import { Document, parseDocument, Scalar, YAMLSeq } from "yaml";
import type { PropValue } from "./model.ts";

/**
 * Markdown notes with YAML properties ("frontmatter"): what the export writes (`formatNote`), and its reading, which
 * never fails. Notes are edited in their account's store, never in a file (A-07).
 */

export interface ParsedNote {
  /** Scalars and lists of scalars; nested maps and other shapes are left out (they stay in the file). */
  values: Record<string, PropValue>;
  /** Everything after the closing `---` line. */
  body: string;
  hasFrontmatter: boolean;
  /** Set when the properties could not be parsed. */
  error?: string;
}

const FRONTMATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
const OPTIONS = { nullStr: "", lineWidth: 0, flowCollectionPadding: false } as const;

interface Split {
  yaml: string;
  body: string;
  eol: "\n" | "\r\n";
  has: boolean;
}

function split(text: string): Split {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const m = FRONTMATTER.exec(text);
  if (!m) return { yaml: "", body: text, eol, has: false };
  return { yaml: m[1] ?? "", body: text.slice(m[0].length), eol, has: true };
}

function plain(v: unknown): PropValue | undefined {
  if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
    return v;
  }
  if (
    Array.isArray(v) &&
    v.every((x) => x === null || ["string", "number", "boolean"].includes(typeof x))
  ) {
    return v.filter((x) => x !== null).map(String);
  }
  return undefined;
}

export function parseNote(text: string): ParsedNote {
  const s = split(text);
  if (!s.has) return { values: {}, body: s.body, hasFrontmatter: false };
  const doc = parseDocument(s.yaml);
  const first = doc.errors[0];
  if (first) return { values: {}, body: s.body, hasFrontmatter: true, error: first.message };
  const js = doc.toJS();
  const values: Record<string, PropValue> = {};
  if (js && typeof js === "object" && !Array.isArray(js)) {
    for (const [k, v] of Object.entries(js)) {
      const p = plain(v);
      if (p !== undefined) values[k] = p;
    }
  } else if (js !== null && js !== undefined) {
    return { values: {}, body: s.body, hasFrontmatter: true, error: "properties are not a map" };
  }
  return { values, body: s.body, hasFrontmatter: true };
}

/** A node for a new value: strings are always double-quoted ("09:30", "[[link]]"), lists use flow style. */
function nodeFor(doc: Document, v: Exclude<PropValue, null>): unknown {
  if (Array.isArray(v)) {
    const seq = new YAMLSeq();
    seq.flow = true;
    for (const x of v) seq.items.push(nodeFor(doc, x));
    return seq;
  }
  const n = new Scalar(v);
  if (typeof v === "string") n.type = "QUOTE_DOUBLE";
  return n;
}

/** A new note: the properties in `order` first, then the rest, then the body. */
export function formatNote(
  values: Record<string, PropValue>,
  body: string,
  order: readonly string[] = [],
): string {
  const doc = new Document({});
  const keys = [
    ...order.filter((k) => k in values),
    ...Object.keys(values).filter((k) => !order.includes(k)),
  ];
  for (const k of keys) {
    const v = values[k];
    if (v !== undefined) doc.set(k, v === null ? new Scalar(null) : nodeFor(doc, v));
  }
  const yamlText = keys.length ? doc.toString(OPTIONS).replace(/\n$/, "") : "";
  return `---\n${yamlText}${yamlText ? "\n" : ""}---\n${body}`;
}
