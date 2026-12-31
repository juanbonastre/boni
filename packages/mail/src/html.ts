/**
 * HTML as plain text, for a mail whose only body is HTML. What a person would see, nothing more: scripts,
 * styles and the head are dropped, and so is every element hidden with inline CSS or the `hidden` attribute
 * (where prompt injections hide: white text is not caught, but a hidden block is). Their count is reported.
 * No DOM: a small tokenizer that never fails on broken markup (what it cannot parse stays text).
 */

const SKIP = new Set(["script", "style", "head", "title", "noscript", "template", "svg", "math"]);
const VOID = new Set([
  "br",
  "img",
  "hr",
  "meta",
  "link",
  "input",
  "area",
  "base",
  "col",
  "embed",
  "source",
  "track",
  "wbr",
  "param",
]);
const BLOCK = new Set([
  "p",
  "div",
  "br",
  "li",
  "tr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "blockquote",
  "section",
  "article",
  "header",
  "footer",
  "ul",
  "ol",
  "pre",
  "hr",
]);
const HIDDEN =
  /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]*[1-9])|opacity\s*:\s*0(?![.\d]*[1-9])|max-height\s*:\s*0(?![.\d]*[1-9])|(?:^|;)\s*(?:width|height)\s*:\s*0(?:px)?\s*(?:;|$)/i;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  iexcl: "¡",
  iquest: "¿",
  laquo: "«",
  raquo: "»",
  euro: "€",
  copy: "©",
  reg: "®",
  deg: "°",
  middot: "·",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  ordf: "ª",
  ordm: "º",
};
for (const [n, c] of Object.entries({
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  uuml: "ü",
  agrave: "à",
  egrave: "è",
  ccedil: "ç",
})) {
  NAMED[n] = c;
  NAMED[n[0]?.toUpperCase() + n.slice(1)] = c.toUpperCase();
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});?/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

/** An attribute of a tag by its name: its value, "" when it has none, null when the tag does not have it. */
const attrOf = (name: string) => {
  const re = new RegExp(`\\s${name}(?:\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+))?`, "i");
  return (tag: string): string | null => {
    const m = re.exec(tag);
    return m ? (m[1] ?? "").replace(/^["']|["']$/g, "") : null;
  };
};
const styleOf = attrOf("style");
const hiddenOf = attrOf("hidden");
const END_OF = new Map([...SKIP].map((tag) => [tag, new RegExp(`</${tag}`, "gi")]));

/**
 * Where the tag opened before `from` ends: its «>» outside quotes, or -1. `failed` marks the places a search that
 * found none went through outside quotes: another search that reaches one finds none either, so all the searches of a
 * text together read it once (A-55, task 165: a mail of tags left open was read to its end from each one).
 */
function tagEnd(src: string, from: number, failed: Uint8Array): number {
  let i = from;
  for (; i < src.length && !failed[i]; i++) {
    const c = src.charCodeAt(i);
    if (c === 62) return i;
    failed[i] = 1;
    if (c === 34 || c === 39) {
      i = src.indexOf(c === 34 ? '"' : "'", i + 1);
      if (i < 0) return -1;
    }
  }
  return -1;
}

/** Tags of one HTML body read, at most: the longest newsletters have some thousands. The rest of it is left out. */
export const HTML_TAGS_MAX = 100_000;
/** Characters of one HTML body's text gathered, at most (`parseMessage` keeps fewer). */
export const HTML_TEXT_MAX = 1_000_000;

export function htmlToText(html: string): { text: string; hidden: number; cut: boolean } {
  const out: string[] = [];
  const stack: { tag: string; hide: boolean }[] = [];
  /** How many of each tag are open: closing one that is not leaves the stack alone. */
  const open = new Map<string, number>();
  let hiddenDepth = 0;
  let hidden = 0;
  let gathered = 0;
  const src = html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  // Also what a browser reads and draws nothing of: «<!doctype …>», «<?xml …?>», «<![if …]>».
  const re = /<(?:(\/?)([a-zA-Z][a-zA-Z0-9:-]*)|[!?](?=[a-zA-Z[]))/g;
  const failed = new Uint8Array(src.length);
  let at = 0;
  const text = (s: string) => {
    if (hiddenDepth === 0 && s) {
      gathered += s.length;
      out.push(decodeEntities(s));
    }
  };
  let tags = 0;
  let stopped = false;
  let cut = false;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const end = tagEnd(src, re.lastIndex, failed);
    // Not a tag: it stays text, and the next one may start inside it.
    if (end < 0) {
      re.lastIndex = m.index + 1;
      continue;
    }
    if (++tags > HTML_TAGS_MAX || gathered > HTML_TEXT_MAX) {
      cut = true;
      stopped = true;
      break;
    }
    text(src.slice(at, m.index));
    const whole = src.slice(m.index, end + 1);
    at = end + 1;
    re.lastIndex = at;
    if (!m[2]) continue;
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (BLOCK.has(tag) && hiddenDepth === 0) out.push("\n");
    if (closing) {
      while (open.get(tag)) {
        const s = stack.pop() as { tag: string; hide: boolean };
        open.set(s.tag, (open.get(s.tag) as number) - 1);
        if (s.hide) hiddenDepth--;
        if (s.tag === tag) break;
      }
      continue;
    }
    if (VOID.has(tag) || whole.slice(0, -1).trimEnd().endsWith("/")) continue;
    const hide = SKIP.has(tag) || HIDDEN.test(styleOf(whole) ?? "") || hiddenOf(whole) !== null;
    stack.push({ tag, hide });
    open.set(tag, (open.get(tag) ?? 0) + 1);
    if (hide) {
      if (!SKIP.has(tag) && hiddenDepth === 0) hidden++;
      hiddenDepth++;
    }
    // The content of a script or style is not markup: skip to its end tag.
    const ends = END_OF.get(tag);
    if (ends) {
      ends.lastIndex = at;
      at = ends.exec(src)?.index ?? src.length;
      re.lastIndex = at;
    }
  }
  if (!stopped) text(src.slice(at));
  const t = out
    .join("")
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: t, hidden, cut };
}
