/** What a write of this device's that the server took leaves over its copy until the copy has it (docs/datos.md DT-45). */
import type { DataValue, Page } from "../core/agent.ts";
import type { Sent } from "./keep.ts";

const ROW = /^api\/data\/rows\/([^/?]+)$/;
const NEW_ROW = /^api\/data\/types\/([^/?]+)\/rows$/;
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
  path: string,
  body: unknown,
  answer: unknown,
): Omit<Sent, "id">[] {
  if (method === "GET" || !isObj(answer) || typeof answer.seq !== "number") return [];
  const { seq } = answer;
  const said = isObj(body) ? body : {};
  const id = (m: RegExpExecArray) => decodeURIComponent(m[1] as string);
  const row = ROW.exec(path);
  if (row && method === "DELETE") return [{ seq, row: id(row), gone: true }];
  if (row && method === "PUT") {
    const now = isObj(answer.row) ? answer.row : {};
    return [
      {
        seq,
        row: id(row),
        values: values(said.values),
        ...(typeof said.body === "string" ? { text: said.body } : {}),
        ...(typeof now.updated === "number" ? { updated: now.updated } : {}),
      },
    ];
  }
  const made = NEW_ROW.exec(path);
  if (made && method === "POST" && isObj(answer.row) && typeof answer.row.id === "string")
    return [
      {
        seq,
        row: answer.row.id,
        made: id(made),
        values: values(answer.row.values),
        ...(typeof answer.row.updated === "number" ? { updated: answer.row.updated } : {}),
      },
    ];
  const page = PAGE.exec(path);
  if (page && method === "DELETE") return [{ seq, row: id(page), gone: true }];
  if (
    ((page && method === "PUT") || (path === "api/pages" && method === "POST")) &&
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
