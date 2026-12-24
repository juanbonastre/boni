import { neutralize } from "@boni/agent";
import type { PropValue } from "@boni/calendar";
import type { Schema } from "@boni/entities";
import type { StoredEntity, UserStore } from "@boni/store";
import { blocksToMarkdown, headingLine, type PageBlock, withoutRetired } from "@boni/views";
import { ID_KEY, INTEGRITY_KEY, notDevice, safeName } from "./markdown.ts";

/**
 * The user's pages as Markdown notes, `paginas/<title>.md`: pages are a type of Boni's own, whose rows go only to
 * json/, so without these nobody could read them outside Boni. A subpage and a collection's table are links to
 * their file here; what Markdown cannot say (a chart, a number, a button) stays as a «boni» fence with its settings.
 */
export const PAGES_FOLDER = "paginas";

const text = (v: unknown) => (typeof v === "string" ? v : "");
/** A link's address or name with nothing in it that closes the link. */
const linked = (name: string, path: string) =>
  `[${name.replace(/[[\]\n]/g, " ")}](../${path.split("/").map(encodeURIComponent).join("/")})`;

/** Each page's file name, once each (two pages may have the same title). */
export function pagePaths(pages: readonly StoredEntity[]): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const s of pages) {
    const name = safeName(text(s.entity.values.f_title));
    let file = name;
    for (let i = 2; used.has(file.toLowerCase()); i++) file = `${name} ${i}`;
    used.add(file.toLowerCase());
    out.set(s.entity.id, `${PAGES_FOLDER}/${file}.md`);
  }
  return out;
}

const nameIn = (path: string | undefined) => path?.split("/").pop()?.replace(/\.md$/, "");

function blocksOf(spec: string): PageBlock[] {
  try {
    const s = withoutRetired(JSON.parse(spec)) as { blocks?: unknown } | null;
    return Array.isArray(s?.blocks) ? (s.blocks as PageBlock[]) : [];
  } catch {
    return [];
  }
}

/** A page's note: what it is inside of, its title as its first line and its blocks. */
export function pageNote(
  store: UserStore,
  schema: Schema,
  s: StoredEntity,
  paths: ReadonlyMap<string, string>,
): { props: Record<string, PropValue>; body: string } {
  const v = s.entity.values;
  const label = s.labels.f_spec;
  const outside = label?.integrity === "model" || label?.integrity === "external";
  const blocks = blocksOf(text(v.f_spec)).map((b): PageBlock => {
    if (b.type === "page") {
      const to = nameIn(paths.get(b.page));
      return to ? { id: b.id, type: "text", text: `[[${to}]]` } : b;
    }
    if (b.type === "database") {
      const t = schema.types[b.source];
      if (!t || t.system) return b;
      return { id: b.id, type: "text", text: linked(t.name, `csv/${notDevice(t.key)}.csv`) };
    }
    return b;
  });
  /** A file of the user's by its content, where the zip has it. */
  const fileOf = (id: string): string | null => {
    const e = store.get(id)?.entity;
    const f = e && schema.types[e.type]?.fields.find((x) => x.type === "file" && e.values[x.id]);
    return f ? text(e.values[f.id]) : null;
  };
  const written = blocksToMarkdown(blocks).replace(
    /\]\(boni:([a-z0-9][a-z0-9_-]{0,63})\)/gi,
    (whole, id: string) => {
      const sha = fileOf(id);
      return sha ? `](../files/${sha})` : whole;
    },
  );
  const title = text(v.f_title).trim() || "Sin título";
  const body = `${headingLine(1, [text(v.f_icon), title].filter(Boolean).join(" "))}\n\n${written}`;
  const parent = nameIn(paths.get(text(v.f_parent)));
  return {
    props: {
      ...(parent ? { "Dentro de": `[[${parent}]]` } : {}),
      [ID_KEY]: s.entity.id,
      [INTEGRITY_KEY]: label?.integrity ?? "user",
    },
    body: outside ? neutralize(body) : body,
  };
}
