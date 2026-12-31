/**
 * Why a save was not taken, in words (task 220, problem 322): one reading of the server's codes for a page's, a cell's,
 * a row's, a column's and a collection's saves. It says the limit passed or what does not fit; «Inténtalo de nuevo»
 * only where trying again can work (no answer, or a server that failed).
 */
import { MAX_NAME, MAX_OPTIONS } from "@boni/entities";
import { MAX_VIEWS, PAGE_LIMITS } from "@boni/views";
import type { T } from "../i18n.ts";
import { ApiError } from "./api.ts";
import { refused } from "./unsent.ts";

/** What was being saved. `own`: a row of «Mis datos» or «Automatizaciones», which stands for something else. */
export type Saving = "page" | "row" | "own" | "column" | "collection";

/** What to say when no reason is known: retrying may work, or cannot. */
const FAILED: Record<Saving, [again: string, no: string]> = {
  page: ["page.error", "page.refused"],
  row: ["db.saveError", "db.refused"],
  own: ["db.saveError", "db.refused"],
  column: ["db.col.failed", "db.col.failed"],
  collection: ["tree.failed", "tree.failed"],
};
const TAKEN: Partial<Record<Saving, string>> = {
  own: "tree.taken",
  collection: "tree.taken",
  column: "db.col.taken",
};
const GONE: Record<Saving, string> = {
  page: "block.pageGone",
  row: "db.rowGone",
  own: "db.rowGone",
  column: "db.columnGone",
  collection: "db.gone",
};
/** The kinds of value with words of their own for one that does not fit. */
const BAD: Record<string, string> = {
  number: "ask.badNumber",
  money: "ask.badNumber",
  date: "db.bad.date",
  datetime: "db.bad.date",
  time: "db.bad.time",
  duration: "db.bad.duration",
  url: "db.bad.url",
  email: "db.bad.email",
  phone: "db.bad.phone",
  select: "db.bad.option",
  multiselect: "db.bad.option",
};

export function refusalText(t: T, lang: string, e: unknown, what: Saving): string {
  const [again, no] = FAILED[what];
  if (!(e instanceof ApiError)) return t(again);
  if (e.status === 401) return t("error.session");
  if (e.code === "personal-device-only") return t("ai.personal");
  if (!refused(e.status)) return t(again);
  const body = (e.body ?? {}) as Record<string, unknown>;
  // A server of before says that a value is too long and not how long it may be: only a name's limit is known here.
  const named = what !== "row" && what !== "page";
  const most = (key: string, usual: number) =>
    t(key, {
      n: (typeof body.max === "number" ? body.max : usual).toLocaleString(
        lang === "en" ? "en-GB" : "es-ES",
      ),
    });
  // Whoever answers it (the server, something before it): the page weighs too much.
  if (e.status === 413 && what === "page")
    return t("page.over.size", { max: PAGE_LIMITS.size / 1e6 });
  // «Automatizaciones» (automationsCollection.ts): what a change to a flow's row was refused for.
  if (e.code.startsWith("flow-")) return t(`flows.err.${e.code.slice(5)}`);
  switch (e.code) {
    case "too-long":
      return named || typeof body.max === "number" ? most("db.tooLong", MAX_NAME) : t(no);
    case "bad-title":
      return most("db.tooLong", PAGE_LIMITS.title);
    case "too-many":
      if (what === "row") return most("db.tooManyRows", 5_000);
      return most("db.col.tooMany", MAX_OPTIONS);
    case "too-many-views":
      return most("db.view.tooMany", MAX_VIEWS);
    case "taken":
      return t(TAKEN[what] ?? no);
    case "option-taken":
      return t("db.col.optionTaken");
    case "plays-role":
      return t("db.col.playsRole");
    case "in-use":
      return t("db.col.inUse");
    case "not-empty": {
      const inside = Array.isArray(body.inside) ? body.inside.filter((x) => x) : [];
      return inside.length
        ? t("tree.holds", {
            names: inside.map((x) => (lang === "en" ? `“${x}”` : `«${x}»`)).join(", "),
          })
        : t("tree.notEmpty");
    }
    // A collection moved inside another: which column is in the way, and what to do about it.
    case "columns-differ": {
      const [column, at, other, into, missing] = [
        body.column,
        body.at,
        body.other,
        body.into,
        [body.missing].flat().join(", "),
      ].map((x) => String(x ?? ""));
      const why = ["kind", "name", "taken", "options"].includes(String(body.why)) ? body.why : null;
      return why === null
        ? t(no)
        : t(`tree.differ.${why}`, { column, at, other, into, missing } as Record<string, string>);
    }
    case "unreadable":
      return t("page.unreadable");
    case "locked":
      return t("data.locked");
    case "changed":
    case "stale":
      return t("db.changed");
    case "not-found":
    case "deleted":
      return t(GONE[what]);
    case "purged":
      return t("trash.purged");
    case "bad-values":
      return t(typeof body.kind === "string" ? (BAD[body.kind] ?? "db.bad.value") : no);
    default:
      return t(e.status === 404 && e.code === "http_404" ? "error.serverOld" : no);
  }
}
