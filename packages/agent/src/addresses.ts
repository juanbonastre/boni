/**
 * The web addresses in what the owner says (docs/correo.md §9, D-142): the one place that says what counts as one, for
 * the question before it is remembered (policy.ts, P9) and for the button a mail's card brings (the server's sites.ts).
 */

/** The longest address a host opens (the apps' `opensOutside`, the desktop's `outsideLink`). */
const ADDRESS_MAX = 2000;
/** An address without its «https://», as it is often said: a name of three parts or more, or one with a path. */
const BARE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i;
/** A site's name as the browser reads it: letters and digits, no comma of an address joined to another. */
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;
const AFTER = new Set([...".,;:!?)]}>»”\"'…*`"]);
const BEFORE = new Set([..."([{<«“\"'¿¡*`"]);

export interface Address {
  /** As the browser reads it. */
  address: string;
  /** Where it is in its word, without the marks around it. */
  from: number;
  to: number;
}

/** The address in one word of a text; null when it has none. */
export function addressIn(word: string): Address | null {
  const scheme = word.search(/https?:\/\//i);
  let from = Math.max(scheme, 0);
  let to = word.length;
  if (scheme < 0) while (from < to && BEFORE.has(word[from] as string)) from++;
  // A «)» whose «(» is in the address is of the address («…/Ley_(derecho)»); any other closes what is around it.
  let unopened = 0;
  for (let i = from; i < to; i++) unopened += word[i] === ")" ? 1 : word[i] === "(" ? -1 : 0;
  while (to > from && AFTER.has(word[to - 1] as string)) {
    if (word[to - 1] === ")" && unopened-- <= 0) break;
    to--;
  }
  const said = word.slice(from, to);
  if (said.length > ADDRESS_MAX) return null;
  if (scheme < 0) {
    const name = said.split(/[/?#]/, 1)[0] as string;
    const parts = name.split(".");
    if (!BARE.test(said) || (parts.length < 3 && name === said)) return null;
    if (!/^[a-z]{2,}$/i.test(parts.at(-1) as string)) return null;
  }
  const address = scheme < 0 ? `https://${said}` : said;
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  // A name in front of the address («https://bank.example@other.example») hides where it goes.
  if (!HOST.test(url.hostname) || url.username || url.password) return null;
  return url.href.length > ADDRESS_MAX ? null : { address: url.href, from, to };
}

/** Whether a text says a web address: what he is shown whole before Boni remembers it. */
export const saysAddress = (text: string): boolean =>
  text.split(/\s+/).some((word) => addressIn(word) !== null);
