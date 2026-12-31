/**
 * HTML as plain text, for a mail whose only body is HTML (`htmlToText`) and for a web page (`pageText`). What a person would see, nothing more: scripts,
 * styles and the head are dropped, and so is every element hidden with inline CSS or the `hidden` attribute
 * (where prompt injections hide: white text is not caught, but a hidden block is). Their count is reported.
 * No DOM: a small tokenizer that never fails on broken markup (what it cannot parse stays text).
 */

const SKIP = new Set(["script", "style", "head", "title", "noscript", "template", "svg", "math"]);
const DRAWN = new Set(["svg", "math"]);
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
/** Of a page, more that begins a line of its own. */
const PAGE_BLOCK = new Set([
  ...BLOCK,
  ...["main", "nav", "aside", "form", "fieldset", "figure", "figcaption", "address", "details"],
  ...["summary", "dl", "dt", "dd", "thead", "tbody", "tfoot", "caption", "option", "label"],
]);
/** Of a page, the lines of one thing (a table, a list): each begins its own, with no gap after it. */
const PAGE_LINES = new Set(["tr", "li", "dt", "dd", "option"]);
/** What a page has around what it says: its menus, its foot, its buttons. */
const AROUND = new Set(["nav", "footer", "aside", "button", "select", "dialog", "menu", "iframe"]);
const AROUND_ROLES =
  /^(?:navigation|banner|contentinfo|complementary|search|dialog|alertdialog|menu|menubar|toolbar)$/i;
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

/** The attributes this file goes by. */
type Attrs = Partial<Record<"style" | "hidden" | "aria-hidden" | "role", string>>;
const ATTRS = new Set(["style", "hidden", "aria-hidden", "role"]);
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>][^\s>]*))?/g;
/** Those a tag has, from after its name: by their names, never a word inside another's value; the first of two alike. */
function attrsOf(tag: string, from: number): Attrs {
  const found: Attrs = {};
  ATTR.lastIndex = from;
  for (let m = ATTR.exec(tag); m; m = ATTR.exec(tag)) {
    const name = (m[1] as string).toLowerCase() as keyof Attrs;
    if (ATTRS.has(name) && found[name] === undefined)
      found[name] = (m[2] ?? "").replace(/^["']|["']$/g, "");
  }
  return found;
}
/** A style as a browser reads it: without its comments, and with its letters written as marks read. */
function styleSaid(style: string): string {
  const css = decodeEntities(style);
  let out = "";
  let at = 0;
  for (let i = css.indexOf("/*"); i >= 0; i = css.indexOf("/*", at)) {
    out += css.slice(at, i);
    const end = css.indexOf("*/", i + 2);
    if (end < 0) return out;
    at = end + 2;
  }
  return out + css.slice(at);
}
/** Of a page, more that is not seen: taken off the screen, or cut to nothing. */
const AWAY =
  /(?:left|top|text-indent|margin-left)\s*:\s*-(?:\d{4}|[5-9]\d\d)|clip(?:-path)?\s*:\s*(?:rect\(\s*0|inset\(\s*(?:50|100)%)/i;
/** What the head of a page may hold: anything else is already its body, also with no `</head>` before. */
const HEAD_TAGS = new Set(
  "head title meta link style script base noscript template basefont bgsound noframes".split(" "),
);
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

/** Where a piece of a page's text is: around what it says, in its body, or in the part it marks as its own. */
type Place = 0 | 1 | 2;

/** The visible text of an HTML, in pieces. `page`: read as a web page, each piece with its place in it. */
function visible(html: string, page: boolean) {
  const out: string[] = [];
  const places: Place[] = [];
  const stack: { tag: string; hide: boolean; around?: boolean; main?: boolean }[] = [];
  /** How many of each tag are open: closing one that is not leaves the stack alone. */
  const open = new Map<string, number>();
  let hiddenDepth = 0;
  let aroundDepth = 0;
  let mainDepth = 0;
  let hidden = 0;
  let gathered = 0;
  const plain = html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  // What a page says it is written in («<!doctype html>», «<?xml …?>») is nothing it says.
  const src = page ? plain.replace(/<[!?][^<>]{0,500}>/g, "") : plain;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/g;
  const failed = new Uint8Array(src.length);
  let at = 0;
  const put = (s: string) => {
    out.push(s);
    if (page) places.push(aroundDepth ? 0 : mainDepth ? 2 : 1);
  };
  const text = (s: string) => {
    if (hiddenDepth === 0 && s) {
      gathered += s.length;
      put(decodeEntities(s));
    }
  };
  const blocks = page ? PAGE_BLOCK : BLOCK;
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
    const closing = m[1] === "/";
    const tag = (m[2] as string).toLowerCase();
    if (blocks.has(tag) && hiddenDepth === 0 && !(page && closing && PAGE_LINES.has(tag)))
      put("\n");
    const close = (name: string) => {
      while (open.get(name)) {
        const s = stack.pop() as (typeof stack)[number];
        open.set(s.tag, (open.get(s.tag) as number) - 1);
        if (s.hide) hiddenDepth--;
        if (s.around) aroundDepth--;
        if (s.main) mainDepth--;
        if (s.tag === name) break;
      }
    };
    if (closing) {
      close(tag);
      continue;
    }
    if (page && open.get("head") && !HEAD_TAGS.has(tag)) close("head");
    if (VOID.has(tag)) continue;
    // In a page «<div/>» opens as «<div>» does; only a drawing ends itself.
    if ((!page || DRAWN.has(tag)) && whole.slice(0, -1).trimEnd().endsWith("/")) continue;
    const attrs = attrsOf(whole, (m[0] as string).length);
    const style = page ? styleSaid(attrs.style ?? "") : (attrs.style ?? "");
    const hide =
      SKIP.has(tag) ||
      HIDDEN.test(style) ||
      attrs.hidden !== undefined ||
      (page && (AWAY.test(style) || attrs["aria-hidden"]?.toLowerCase() === "true"));
    if (page) {
      const role = attrs.role ?? "";
      // The head of the site is around what a page says; the one of an article has its title and its day.
      const around =
        AROUND.has(tag) || AROUND_ROLES.test(role) || (tag === "header" && mainDepth === 0);
      const main = tag === "main" || tag === "article" || role.toLowerCase() === "main";
      // The cells of a row are told apart, as they are on the page, and so is each thing of a list.
      if (hiddenDepth === 0 && !hide) {
        if (tag === "td" || tag === "th") put(" | ");
        else if (tag === "li") put("- ");
      }
      stack.push({ tag, hide, around, main });
      if (around) aroundDepth++;
      if (main) mainDepth++;
    } else stack.push({ tag, hide });
    open.set(tag, (open.get(tag) ?? 0) + 1);
    if (hide) {
      if (!SKIP.has(tag) && hiddenDepth === 0) hidden++;
      hiddenDepth++;
    }
    // The content of a script or style is not markup: skip to its end tag.
    const ends = page && tag === "head" ? undefined : END_OF.get(tag);
    if (ends) {
      ends.lastIndex = at;
      at = ends.exec(src)?.index ?? src.length;
      re.lastIndex = at;
    }
  }
  if (!stopped) text(src.slice(at));
  return { out, places, hidden, cut };
}

const tidy = (pieces: readonly string[]): string =>
  pieces
    .join("")
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function htmlToText(html: string): { text: string; hidden: number; cut: boolean } {
  const { out, hidden, cut } = visible(html, false);
  return { text: tidy(out), hidden, cut };
}

/** Under these letters, the part a page marks as its own is not what it says: a teaser, or one left empty. */
const MAIN_MIN = 200;
/** Nor is it under this share of the body: some teasers or comments, beside a text that nothing marks. */
const MAIN_SHARE = 1 / 3;

/**
 * What a web page says (docs/internet.md IN-33): its title, and the text of the part it marks as its own (`main`,
 * `article`), else of its body without its menus and its foot, else all that shows. The marks a browser would act on
 * (scripts, frames, forms) are left out as text is, and so is what it hides with `hidden` or with a style of its own; its
 * stylesheets are not read, so what those hide is. `cut`: it was longer than is read.
 */
export function pageText(html: string): { title: string; text: string; cut: boolean } {
  const { out, places, cut } = visible(html, true);
  const from = (least: Place) => tidy(out.filter((_, i) => (places[i] as Place) >= least));
  const main = from(2);
  const rest = from(1);
  const body = main.length >= MAIN_MIN && main.length >= rest.length * MAIN_SHARE ? main : rest;
  const text = body.length >= MAIN_MIN ? body : from(0);
  const open = /<title(?:\s[^<>]{0,200})?>/i.exec(html);
  const at = open ? open.index + open[0].length : 0;
  const end = open ? html.indexOf("<", at) : 0;
  const title = tidy([decodeEntities(html.slice(at, end < 0 ? at : Math.min(end, at + 1_000)))]);
  return { title: title.replaceAll("\n", " "), text, cut };
}
