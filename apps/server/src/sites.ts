/**
 * The websites the owner has told Boni of (docs/correo.md §9, D-142): what is in «Memoria», «Hechos», with a web address
 * in it («Paso la asistencia en https://asistencia.example.org»). A mail that asks for something done in one brings a
 * button that opens it. The address is only ever read here, by code, from the memory as it is now: the reader of a mail
 * is not given it, and cannot answer with one.
 */
import { addressIn, type Memory, memoriesOf } from "@boni/agent";
import { PIECE_SITES } from "@boni/automations";
import { type Label, LINK_OR_HTML, label } from "@boni/entities";
import type { UserStore } from "@boni/store";

export interface Site {
  /** The memory it is said in, and its place among the addresses there: what a card keeps. */
  id: string;
  address: string;
  /** What he said of it, without its address: what the reader of a mail gets. */
  said: string;
  label: Label;
}

/** His own words for how his mail is read, as his guide is: the source of what he said of his websites. */
const SITE_SOURCE = { kind: "guide", id: "sites" } as const;
/** The most addresses one memory gives. */
const PER_MEMORY = 10;
/** Any other thing with the look of an address, a user's name or a file: no reader needs it (D-142). */
const ADDRESS_LIKE = /:\/\/|@|[\p{L}\p{N}][.。．][\p{L}\p{N}-]*\p{L}/u;
const addressLike = (word: string): boolean =>
  ADDRESS_LIKE.test(word) || (word.includes("/") && /[.:。．]/.test(word));

/** The websites one memory says. */
function sitesIn(m: Memory): Site[] {
  const words = m.text.split(/(\s+)/).map((word) => ({ word, at: addressIn(word) }));
  return words
    .filter((w) => w.at)
    .slice(0, PER_MEMORY)
    .flatMap((own, i) => {
      const said = words
        .map((w) =>
          w.at
            ? `${w.word.slice(0, w.at.from)}${w === own ? "this site" : "another site"}${w.word.slice(w.at.to)}`
            : addressLike(w.word)
              ? "…"
              : w.word,
        )
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      // An address alone says nothing of what it is for; and no link or HTML of any other kind goes to a reader.
      const told = words.some((w) => !w.at && /\p{L}{3}/u.test(w.word));
      if (!told || LINK_OR_HTML.test(said)) return [];
      return [
        {
          id: `${m.id}.${i}`,
          address: (own.at as { address: string }).address,
          said: said.slice(0, PIECE_SITES.chars),
          label: label("user", m.label.sensitivity, [SITE_SOURCE], m.label.thirdParty),
        },
      ];
    });
}

/**
 * Every website of his Boni may offer, the last said first. Only facts whose words he has seen and taken as his: with
 * his «Sí» to «¿Lo recuerdo?» or written by his hand in «Memoria» (its source says so). Neither what was quoted from a
 * message of his with no question (he may have pasted a mail in it), nor what a model wrote or an import brought and
 * waits for him, nor what he keeps from the models.
 */
export const sitesOf = (store: UserStore): Site[] =>
  memoriesOf(store)
    .filter(
      (m) =>
        m.state === "used" &&
        m.part === "fact" &&
        m.label.integrity === "user" &&
        m.label.sources.some((s) => s.kind === "user-edit"),
    )
    .reverse()
    .flatMap(sitesIn);
