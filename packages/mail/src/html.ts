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
const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];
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

/** An attribute of a mail's tag by its name: its value, "" when it has none, null when the tag does not have it. */
const attrOf = (name: string) => {
  const re = new RegExp(`\\s${name}(?:\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+))?`, "i");
  return (tag: string): string | null => {
    const m = re.exec(tag);
    return m ? (m[1] ?? "").replace(/^["']|["']$/g, "") : null;
  };
};
const styleOf = attrOf("style");
const hiddenOf = attrOf("hidden");
/** Those a page's tag is gone by. */
type Attrs = Partial<Record<"style" | "hidden" | "aria-hidden" | "role", string>>;
const ATTRS = new Set(["style", "hidden", "aria-hidden", "role"]);
const ATTR =
  /([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*("[^"]*"|'[^']*'|[^\t\n\f\r >]*))?/g;
/**
 * Those a page's tag has, from after its name, told apart as a browser does (junk between them is a name of its own): by
 * their names, never a word inside another's value; the first of two alike.
 */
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
  /(?:^|;)\s*(?:(?:left|top|text-indent|margin-left)\s*:\s*-(?:\d{4}|[5-9]\d\d)|clip(?:-path)?\s*:\s*(?:rect\(\s*0|inset\(\s*(?:50|100)%))/i;
/** Nor is a page's text hidden for being clear: many show it so, a little at a time, as one goes down them. */
const CLEAR = /opacity\s*:/gi;
/** What the next one of its kind closes when nothing closed it (HTML lets its end be left out), and what holds it. */
const NEXT = new Map<string, [closes: string[], within: string[]]>([
  ["li", [["li"], ["ul", "ol", "menu", "td", "th"]]],
  ...["td", "th"].map(
    (t) =>
      [
        t,
        [
          ["td", "th"],
          ["tr", "table"],
        ],
      ] as const,
  ),
  [
    "tr",
    [
      ["tr", "colgroup", "caption"],
      ["table", "thead", "tbody", "tfoot"],
    ],
  ],
  ["colgroup", [["colgroup", "caption"], ["table"]]],
  ...["dt", "dd"].map((t) => [t, [["dt", "dd"], ["dl"]]] as const),
  ["option", [["option"], ["select"]]],
  ["optgroup", [["optgroup"], ["select"]]],
  ...["rt", "rp"].map((t) => [t, [["rt", "rp"], ["ruby"]]] as const),
  ...["thead", "tbody", "tfoot"].map(
    (t) => [t, [["thead", "tbody", "tfoot", "tr", "colgroup", "caption"], ["table"]]] as const,
  ),
] as [string, [string[], string[]]][]);
const PARAGRAPH: [string[], string[]] = [["p"], ["td", "th", "table", "button", "caption"]];
/** Opened inside a paragraph, they end it. */
const ENDS_P = new Set(
  "p div ul ol dl menu h1 h2 h3 h4 h5 h6 table section article main nav header footer aside form fieldset pre blockquote hr details figure figcaption address center dialog hgroup search summary li dt dd".split(
    " ",
  ),
);
/** What holds what is in it: nothing opened inside closes what is around. */
const HOLDS = new Set(
  "table caption object marquee applet template button section article main nav header footer aside form fieldset figure figcaption details summary blockquote center pre".split(
    " ",
  ),
);
/** These go on after what they are in ends: a hidden one hides on. */
const GOES_ON = new Set("a b big code em font i nobr s small strike strong tt u".split(" "));
const PAGE_COMMENT =
  /(<(script|style|title|textarea)(?=[\s>])[^<>]*>[\s\S]*?(?:<\/\2|$))|<!--(?:-?>|[\s\S]*?(?:--!?>|$))/gi;
/** How far up an element left open is looked for: a page's own nest far less. */
const UP = 30;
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
  /** Of those a page marks as its own, the ones whose end has not come though something around them ended. */
  const unended = new Map<string, number>();
  let hiddenDepth = 0;
  let aroundDepth = 0;
  let mainDepth = 0;
  let hidden = 0;
  let gathered = 0;
  let title: string | null = null;
  // In a page, what looks like one inside a script or a title is part of it, and it also ends as a browser lets it end.
  const plain = page
    ? html.replace(PAGE_COMMENT, (_, kept?: string) => kept ?? "")
    : html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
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
    /** Closes what the next of its kind closes, unless it is of another list or table around this one. */
    const next = ([closes, within]: [string[], string[]]) => {
      let to = -1;
      for (let i = stack.length - 1; i >= 0 && i >= stack.length - UP; i--) {
        const { tag: of, hide } = stack[i] as (typeof stack)[number];
        if (closes.includes(of)) to = i;
        else if (within.includes(of) || HOLDS.has(of) || (hide && GOES_ON.has(of))) break;
      }
      while (to >= 0 && stack.length > to) close((stack.at(-1) as (typeof stack)[number]).tag);
    };
    const close = (name: string) => {
      while (open.get(name)) {
        const s = stack.pop() as (typeof stack)[number];
        open.set(s.tag, (open.get(s.tag) as number) - 1);
        if (s.hide) hiddenDepth--;
        if (s.around) aroundDepth--;
        // One end too many of something around does not end what the page marks as its own: that waits for its own end.
        if (s.main && s.tag !== name) unended.set(s.tag, (unended.get(s.tag) ?? 0) + 1);
        else if (s.main) mainDepth--;
        if (s.tag === name) break;
      }
    };
    if (closing) {
      const ends = open.get(tag)
        ? tag
        : HEADINGS.includes(tag) && HEADINGS.find((h) => open.get(h));
      if (ends) close(page || ends === tag ? ends : tag);
      else if (unended.get(tag)) {
        unended.set(tag, (unended.get(tag) as number) - 1);
        mainDepth--;
      }
      continue;
    }
    if (page) {
      if (open.get("head") && !HEAD_TAGS.has(tag)) close("head");
      if (open.get("p") && ENDS_P.has(tag)) next(PARAGRAPH);
      const ends = NEXT.get(tag);
      if (ends) next(ends);
    }
    if (VOID.has(tag)) continue;
    // In a page «<div/>» opens as «<div>» does; only a drawing ends itself.
    const selfClosed = whole.slice(0, -1).trimEnd().endsWith("/");
    if ((!page || DRAWN.has(tag)) && selfClosed) continue;
    const attrs = page ? attrsOf(whole, (m[0] as string).length) : {};
    const style = page
      ? styleSaid(attrs.style ?? "").replace(CLEAR, "clear:")
      : (styleOf(whole) ?? "");
    const hide =
      SKIP.has(tag) ||
      HIDDEN.test(style) ||
      (page
        ? attrs.hidden !== undefined ||
          AWAY.test(style) ||
          // An icon written «<i aria-hidden="true"/>» means to hide itself, not what comes after.
          (!selfClosed && attrs["aria-hidden"]?.toLowerCase() === "true")
        : hiddenOf(whole) !== null);
    if (page) {
      const role = attrs.role ?? "";
      // The head of the site is around what a page says; the one of an article has its title and its day.
      const around =
        // The button that opens an answer is its question.
        (AROUND.has(tag) && !(tag === "button" && HEADINGS.some((h) => open.get(h)))) ||
        AROUND_ROLES.test(role) ||
        (tag === "header" && mainDepth === 0);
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
      const from = at;
      at = ends.exec(src)?.index ?? src.length;
      re.lastIndex = at;
      if (page && tag === "title") title ??= src.slice(from, Math.min(at, from + 1_000));
    }
  }
  if (!stopped) text(src.slice(at));
  return { out, places, hidden, cut, title: title ?? "" };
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
 * stylesheets are not read, nor how clear it is, so what those hide is. `cut`: it was longer than is read.
 */
export function pageText(html: string): { title: string; text: string; cut: boolean } {
  const { out, places, cut, title: named } = visible(html, true);
  const from = (least: Place) => tidy(out.filter((_, i) => (places[i] as Place) >= least));
  const main = from(2);
  const rest = from(1);
  const body = main.length >= MAIN_MIN && main.length >= rest.length * MAIN_SHARE ? main : rest;
  const text = body.length >= MAIN_MIN ? body : from(0);
  const title = tidy([decodeEntities(named)]);
  return { title: title.replaceAll("\n", " "), text, cut };
}
