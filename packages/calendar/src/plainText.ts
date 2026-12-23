/** The description of an external calendar's event, which Google and others send as HTML, read as plain text. */

/** The tags a calendar's description brings (Google Calendar's editor, Outlook), and what each reads as in plain text. */
const TAGS: Record<string, string> = {
  br: "\n",
  p: "\n",
  div: "\n",
  tr: "\n",
  ul: "\n",
  ol: "\n",
  h1: "\n",
  h2: "\n",
  h3: "\n",
  h4: "\n",
  h5: "\n",
  h6: "\n",
  hr: "\n",
  li: "\n",
  ...Object.fromEntries(
    "a b i u s strong em span font small big sub sup code pre blockquote img table tbody thead td th html body head html-blob wbr"
      .split(" ")
      .map((tag) => [tag, ""]),
  ),
};
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const unentity = (s: string): string =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/**
 * A text that may come as HTML, as plain text: its lines where the tags broke them, «• » before each item of a list and
 * a link's address after its words, so nothing of it is lost. What is not one of the known tags («a < b», an address in
 * angle brackets) stays as it is, and a text with none is not touched. In one pass: a text of any size and shape takes
 * time in proportion to its length.
 */
export function plainText(raw: string): string {
  const out: string[] = [];
  /** The address of the link being read, and where its words start in `out`. */
  let link: { href: string; from: number } | null = null;
  let tags = 0;
  let at = 0;
  let close = -1;
  const words = (s: string) => {
    if (s) out.push(unentity(s));
  };
  while (at < raw.length) {
    const open = raw.indexOf("<", at);
    if (open < 0) break;
    if (close < open) close = raw.indexOf(">", open);
    if (close < 0) break;
    // The next one starts before this one ends: this one was no tag.
    const again = raw.indexOf("<", open + 1);
    if (again >= 0 && again < close) {
      words(raw.slice(at, again));
      at = again;
      continue;
    }
    const inside = raw.slice(open + 1, close);
    const name = /^\/?([a-z][a-z\d-]*)(?=[\s/]|$)/i.exec(inside)?.[1]?.toLowerCase() ?? "";
    const reads = Object.hasOwn(TAGS, name) ? TAGS[name] : undefined;
    if (reads === undefined) {
      words(raw.slice(at, close + 1));
      at = close + 1;
      continue;
    }
    tags++;
    words(raw.slice(at, open));
    at = close + 1;
    const ends = inside.startsWith("/");
    if (name === "a") {
      if (link) {
        const said = out.slice(link.from).join("");
        if (/^https?:/i.test(link.href) && !said.includes(link.href)) out.push(` (${link.href})`);
        link = null;
      }
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(inside);
      if (!ends && href)
        link = { href: unentity(href[1] ?? href[2] ?? href[3] ?? "").trim(), from: out.length };
    } else if (name === "li") out.push(ends ? "" : "\n• ");
    else if (reads && (ends || !/^[uo]l$/.test(name))) out.push(reads);
  }
  words(raw.slice(at));
  if (tags === 0) return raw;
  return out
    .join("")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
