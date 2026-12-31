/** What a write of this device's that the server took leaves over its copy until the copy has it (docs/datos.md DT-45). */
import type { DataValue, Page } from "../core/agent.ts";
import type { Sent } from "./keep.ts";

const ROW = /^api\/data\/rows\/([^/?]+)$/;
const NEW_ROW = /^api\/data\/types\/([^/?]+)\/rows$/;
const ROW_BACK = /^api\/data\/rows\/([^/?]+)\/restore$/;
const PAGE_BACK = /^api\/pages\/([^/?]+)\/restore$/;
const SEVERAL = ["api/data/series", "api/data/audit/undo"];
const PAGE = /^api\/pages\/([^/?]+)$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const values = (v: unknown) => (isObj(v) ? (v as Record<string, DataValue>) : {});

/** A page's fields as its record keeps them (apps/server pages.ts). */
export function pageValues(
  p: Partial<Pick<Page, "title" | "icon" | "parent" | "position" | "spec">>,
) {
  return {
    ...(p.title !== undefined ? { f_title: p.title } : {}),
    ...(p.icon !== undefined ? { f_icon: p.icon } : {}),
    ...(p.parent !== undefined ? { f_parent: p.parent ?? "" } : {}),
    ...(p.position !== undefined ? { f_position: String(p.position) } : {}),
    ...(p.spec !== undefined ? { f_spec: JSON.stringify(p.spec) } : {}),
  };
}

/**
 * A request and the answer that took it, as what it wrote; nothing for one that wrote no record, or of a server that
 * does not say the number of the change. A long text sent as what changed in it is not here (`updateRow` says it whole).
 */
export function sentBy(
  method: string,
  route: string,
  body: unknown,
  answer: unknown,
): Omit<Sent, "id">[] {
  if (method === "GET" || !isObj(answer) || typeof answer.seq !== "number") return [];
  const { seq } = answer;
  const [path = ""] = route.split("?");
  const said = isObj(body) ? body : {};
  const own = Array.isArray(answer.own) ? answer.own.filter((x) => typeof x === "number") : [];
  const mine = own.length ? { own } : {};
  const id = (m: RegExpExecArray) => decodeURIComponent(m[1] as string);
  const row = ROW.exec(path);
  // Asked about in the Bandeja (`asked`), or brought back before (`back`), it is there.
  if (row && method === "DELETE")
    return answer.asked === true || answer.back === true
      ? []
      : [{ seq, row: id(row), gone: true, ...mine }];
  // Written without network, what went in is what the row says now: a field may have clashed, or have no place in it.
  if (row && method === "PUT" && said.offer === true) {
    const now = isObj(answer.row) ? answer.row : {};
    const has = values(now.values);
    const not = isObj(answer.not) && Array.isArray(answer.not.fields) ? answer.not.fields : [];
    const fields = Object.keys(values(said.values)).filter((f) => !not.includes(f));
    return [
      {
        seq,
        row: id(row),
        values: Object.fromEntries(fields.map((f) => [f, has[f] ?? null])),
        ...(said.body !== undefined && typeof now.body === "string" ? { text: now.body } : {}),
        ...(typeof now.updated === "number" ? { updated: now.updated } : {}),
        ...mine,
      },
    ];
  }
  if (row && method === "PUT") {
    const now = isObj(answer.row) ? answer.row : {};
    // What the row says, when it says it: one that came late was not written (D-119).
    const has = values(now.values);
    const wrote = Object.entries(values(said.values));
    const text = typeof now.body === "string" ? now.body : said.body;
    return [
      {
        seq,
        row: id(row),
        values: Object.fromEntries(wrote.map(([f, v]) => [f, f in has ? (has[f] ?? null) : v])),
        ...(said.body !== undefined && typeof text === "string" ? { text } : {}),
        ...(typeof now.updated === "number" ? { updated: now.updated } : {}),
        ...mine,
      },
    ];
  }
  const made = NEW_ROW.exec(path);
  // Back from the trash it comes whole, as one that is new: the copy may have seen it go already.
  if ((made || ROW_BACK.test(path)) && method === "POST" && isObj(answer.row)) {
    const now = answer.row;
    const type = made ? id(made) : now.type;
    if (typeof now.id !== "string" || typeof type !== "string") return [];
    return [
      {
        seq,
        row: now.id,
        made: type,
        values: values(now.values),
        ...(typeof now.created === "number" ? { created: now.created } : {}),
        ...(typeof now.updated === "number" ? { updated: now.updated } : {}),
        ...(typeof now.body === "string" ? { text: now.body } : {}),
        ...mine,
      },
    ];
  }
  // Several at once: one day of a repeated event with the ones it was for, or that taken back (D-143).
  if (SEVERAL.includes(path) && Array.isArray(answer.rows))
    return answer.rows.filter(isObj).flatMap((r): Omit<Sent, "id">[] => {
      if (typeof r.id !== "string") return [];
      const its = Array.isArray(r.own) ? r.own.filter((x) => typeof x === "number") : [];
      const one = { seq, row: r.id, ...(its.length ? { own: its } : {}) };
      if (r.gone === true) return [{ ...one, gone: true }];
      return [
        {
          ...one,
          values: values(r.values),
          ...(typeof r.made === "string" ? { made: r.made } : {}),
          ...(typeof r.created === "number" ? { created: r.created } : {}),
          ...(typeof r.updated === "number" ? { updated: r.updated } : {}),
          ...(typeof r.body === "string" ? { text: r.body } : {}),
        },
      ];
    });
  const page = PAGE.exec(path);
  if (page && method === "DELETE") return [{ seq, row: id(page), gone: true }];
  if (
    ((page && method === "PUT") ||
      ((path === "api/pages" || PAGE_BACK.test(path)) && method === "POST")) &&
    isObj(answer.page)
  ) {
    const p = answer.page as unknown as Page & { updated?: number };
    if (typeof p.id !== "string") return [];
    return [
      {
        seq,
        row: p.id,
        ...(method === "POST" ? { made: "page" } : {}),
        values: pageValues(p),
        ...(p.version !== undefined ? { version: p.version } : {}),
        ...(p.updated !== undefined ? { updated: p.updated } : {}),
      },
    ];
  }
  return [];
}
