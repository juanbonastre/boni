/**
 * The records a mention `[[Título]]` may name, a line each (problem 383): its collection (a page's, where it is), the
 * day it last changed, and something of its own to know it by: what its fields say (`recordSays`) and how its text
 * starts. Two that still read the same say the time too.
 */
import { plainTitle } from "@boni/entities";
import { recordSays } from "@boni/views";
import type { DataRow, DataType, PageInfo, Titled } from "../core/agent.ts";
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
  // One of each for them all: thousands of records may have one title (A-15).
  const zone = deviceZone();
  const format = (time?: "short" | "medium") =>
    dateFormat(localeOf(lang), {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
      ...(time === "medium" ? { second: "2-digit" } : {}),
      timeZone: zone,
    });
  const days = format();
  const day = (ms: number, by = days) => (ms > 0 ? by.format(ms) : "");
  const lines = rows.map((row): MentionLine => {
    const page = row.type === "page" ? pages.find((p) => p.id === row.id) : undefined;
    const its = page
      ? pathOf(page, pages, t("page.untitled"))
      : [lineOf("", row.says, lang).sub, plainText(row.start ?? "")].filter(Boolean).join(" · ");
    const kind = row.type === "page" ? t("mention.page") : row.collection;
    // One renamed since (task 341) goes by its name of now: the mention's is not its own.
    const where = row.was
      ? [row.title || t("page.untitled"), kind].filter(Boolean).join(" · ")
      : kind;
    const more = row.was ? [t("mention.was"), its].filter(Boolean).join(" · ") : its;
    return { row, where, when: day(row.updated), more };
  });
  for (const time of ["short", "medium"] as const) {
    const said = (l: MentionLine) => `${l.where}\n${l.when}\n${l.more}`;
    const times = new Map<string, number>();
    for (const l of lines) times.set(said(l), (times.get(said(l)) ?? 0) + 1);
    const twice = lines.filter((l) => (times.get(said(l)) ?? 0) > 1);
    if (!twice.length) break;
    const by = format(time);
    for (const l of twice) l.when = day(l.row.updated, by);
  }
  return lines;
}

/**
 * What tells the records of one title in a list from each other, by their id (task 334): what their fields say, their
 * collection when it is not the same, and the day they last changed. Those with a title of their own have none.
 */
export function tellApart(
  rows: readonly { id: string; title: string; row: DataRow; titles: Record<string, string> }[],
  types: readonly DataType[],
  pages: readonly PageInfo[],
  lang: string,
  t: (key: string) => string,
): Map<string, string> {
  const of = new Map<string, Titled[]>();
  for (const { id, title, row, titles } of rows) {
    const def = types.find((d) => d.id === row.type);
    const says = def && recordSays(def, row.values, (x) => titles[x]);
    const name = plainTitle(title);
    const same = of.get(name) ?? [];
    of.set(name, same);
    same.push({
      id,
      type: row.type ?? "",
      collection: def?.name ?? "",
      title,
      updated: row.updated,
      ...(says ? { says } : {}),
    });
  }
  const out = new Map<string, string>();
  for (const same of of.values()) {
    if (same.length < 2) continue;
    const mixed = same.some((r) => r.type !== same[0]?.type);
    const lines = mentionLines(same, pages, lang, t);
    const line = (l: MentionLine, when: string) =>
      [mixed ? l.where : "", l.more, when].filter(Boolean).join(" · ");
    // The day they changed only where the rest does not tell them apart.
    const enough = new Set(lines.map((l) => line(l, "") || l.when)).size === lines.length;
    for (const l of lines) out.set(l.row.id, line(l, enough && line(l, "") ? "" : l.when));
  }
  return out;
}
