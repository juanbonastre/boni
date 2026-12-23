/**
 * The records a mention `[[Título]]` may name, a line each (problem 383): its collection (a page's, where it is), the
 * day it last changed, and something of its own to know it by: what its fields say (`recordSays`) and how its text
 * starts. Two that still read the same say the time too.
 */
import type { PageInfo, Titled } from "../core/agent.ts";
import { deviceZone } from "../core/clock.ts";
import { dateFormat, localeOf } from "../core/format.ts";
import { plainText } from "../core/inline.ts";
import { lineOf } from "../core/recordLine.ts";
import { pathOf } from "./findWords.ts";

export interface MentionLine {
  row: Titled;
  where: string;
  when: string;
  more: string;
}

export function mentionLines(
  rows: readonly Titled[],
  pages: readonly PageInfo[],
  lang: string,
  t: (key: string) => string,
): MentionLine[] {
  const day = (ms: number, time?: "short" | "medium") =>
    ms > 0
      ? dateFormat(localeOf(lang), {
          day: "numeric",
          month: "short",
          year: "numeric",
          ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
          ...(time === "medium" ? { second: "2-digit" } : {}),
          timeZone: deviceZone(),
        }).format(ms)
      : "";
  const lines = rows.map((row): MentionLine => {
    const page = row.type === "page" ? pages.find((p) => p.id === row.id) : undefined;
    const more = page
      ? pathOf(page, pages, t("page.untitled"))
      : [lineOf("", row.says, lang).sub, plainText(row.start ?? "")].filter(Boolean).join(" · ");
    const where = row.type === "page" ? t("mention.page") : row.collection;
    return { row, where, when: day(row.updated), more };
  });
  for (const time of ["short", "medium"] as const) {
    const said = (l: MentionLine) => `${l.where}\n${l.when}\n${l.more}`;
    const seen = lines.map(said);
    const twice = lines.filter(
      (_, i) => seen.indexOf(seen[i] as string) !== seen.lastIndexOf(seen[i] as string),
    );
    for (const l of twice) l.when = day(l.row.updated, time);
  }
  return lines;
}
