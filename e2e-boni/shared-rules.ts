/**
 * Collections shared between two accounts, as `apps/server/src/shared.ts` answers for them (D-139): what the stand-in
 * server of these specs keeps of them and what it refuses. Run in the page with `server-rules.ts`.
 */
import { MAX_LONGTEXT } from "../packages/entities/src/values.ts";
import { textMark } from "../packages/views/src/textMark.ts";
import type { Answer, Collection } from "./server-rules.ts";
import { badFields, badValues } from "./server-rules.ts";

type Rec = Record<string, unknown>;
export interface SharedSeed {
  /** The collection as the server gives it (`SharedCollection`). */
  collection: {
    owner: { id: number; name: string };
    id: string;
    name: string;
    level: "read" | "propose" | "write";
    title: string;
    text: boolean;
    signed?: string;
    fields: { id: string; name: string; type: string; options?: { id: string; name: string }[] }[];
  };
  rows: { id: string; values: Rec; body?: string }[];
}
export interface SharesSeed {
  people: { id: number; name: string }[];
  shares: {
    type: string;
    account: number;
    name: string;
    level: string;
    fields: string[];
    key: string;
  }[];
  keeps: boolean;
}
/** Rows in one answer, as the server's `PAGE`. */
const PAGE = 2000;
const LEVELS: readonly unknown[] = ["read", "propose", "write"];

export function sharedServer(
  seeds: SharedSeed[],
  first: SharesSeed,
  own: () => readonly Collection[],
) {
  const shared = structuredClone(seeds);
  const mine = structuredClone(first);
  /** Each time it is shared or changed. */
  let times = 0;
  const kept: SharedSeed[] = [];
  const gone = new Map<string, SharedSeed["rows"][number]>();
  const ok = (v: unknown): Answer => [200, JSON.stringify(v)];
  const no = (status: number, error: string, more: Rec = {}): Answer => [
    status,
    JSON.stringify({ error, ...more }),
  ];
  const rowOf = (s: SharedSeed, r: SharedSeed["rows"][number], text = true) => ({
    id: r.id,
    values: r.values,
    ...(text && s.collection.text ? { body: r.body ?? "", bodyMark: textMark(r.body ?? "") } : {}),
  });
  const shares = (method: string, type: string, account: number, b: Rec): Answer => {
    if (method === "GET") return ok(mine);
    const had = mine.shares.find((s) => s.type === type && s.account === account);
    const person =
      mine.people.find((p) => p.id === account) ?? (had && { id: account, name: had.name });
    const def = own().find((c) => c.id === type);
    if (method === "PUT") {
      if (!person || !def) return no(404, "not-found");
      if (!LEVELS.includes(b.level)) return no(400, "bad-level");
      const can = new Set([
        "$body",
        ...def.fields.filter((f) => f.type !== "relation" && f.type !== "file").map((f) => f.id),
      ]);
      if (!Array.isArray(b.fields) || !b.fields.every((f) => can.has(f)))
        return no(400, "bad-field");
      if (b.was !== undefined && b.was !== (had?.key ?? null)) return no(409, "changed");
      const fields = [...new Set([def.titleField, ...(b.fields as string[])])];
      const key = `k${++times}`;
      const now = { type, account, name: person.name, level: b.level as string, fields, key };
      mine.shares = [...mine.shares.filter((s) => s !== had), now];
    } else {
      if (!had) return no(404, "not-found");
      mine.shares = mine.shares.filter((s) => s !== had);
    }
    return ok(mine);
  };
  return (method: string, path: string, sent: unknown): Answer | null => {
    const p = path.split("?")[0] ?? "";
    const b = (sent ?? {}) as Rec;
    const own = /^api\/shares(?:\/([^/]+)\/(\d+))?$/.exec(p);
    if (own) return shares(method, own[1] ?? "", Number(own[2]), b);
    if (p === "api/shared") return ok({ collections: shared.map((s) => s.collection) });
    const at = /^api\/shared\/(\d+)\/([^/]+)\/rows(?:\/([^/]+)(\/restore)?)?$/.exec(p);
    // What the owner does meanwhile, which no route of the guest's can: another level, or not shared any more.
    if (p === "api/__shared") {
      const s = shared[0] as SharedSeed;
      if (b.again) shared.push(...kept.splice(0));
      else if (b.stop) kept.push(...shared.splice(0));
      else Object.assign(s.collection, b);
      return ok({});
    }
    if (!at) return null;
    const s = shared.find(
      (x) => x.collection.owner.id === Number(at[1]) && x.collection.id === at[2],
    );
    if (!s) return no(404, "not-found");
    const { level, fields, title, text } = s.collection;
    const type = { id: s.collection.id, name: "", titleField: title, fields } as Collection;
    const id = at[3];
    const row = s.rows.find((r) => r.id === id);
    if (method === "GET") {
      if (id) return row ? ok({ row: rowOf(s, row) }) : no(404, "not-found");
      const mark = textMark(JSON.stringify([s.collection, s.rows.map((r) => [r.id, r.values])]));
      const asked = new URLSearchParams(path.split("?")[1] ?? "");
      if (asked.get("mark") === mark) return ok({ mark, same: true });
      const after = asked.get("after");
      const from = after ? s.rows.findIndex((r) => r.id === after.split(",")[1]) + 1 : 0;
      const rows = s.rows.slice(from, from + PAGE).map((r) => rowOf(s, r, false));
      const end = from + rows.length < s.rows.length ? `${from},${rows.at(-1)?.id}` : null;
      return ok({
        ...{ collection: s.collection, rows, total: s.rows.length, next: end },
        mark: after ? null : mark,
      });
    }
    if (level === "read") return no(400, "read-only");
    if (b.body !== undefined && typeof b.body !== "string") return no(400, "bad-body");
    if (b.body !== undefined && !text) return no(400, "bad-field");
    if (typeof b.body === "string" && b.body.length > MAX_LONGTEXT)
      return no(400, "too-long", { max: MAX_LONGTEXT });
    if (at[4]) {
      const back = gone.get(id ?? "");
      if (!back) return no(404, "not-found");
      gone.delete(back.id);
      s.rows.unshift(back);
      return ok({ row: rowOf(s, back) });
    }
    if (id && !row) return no(404, "not-found");
    const was = (b.was ?? {}) as Record<string, unknown[]>;
    const same = (x: unknown, y: unknown) =>
      JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
    /** The text is not one of those the change says it was made over. */
    const textSince =
      row &&
      Array.isArray(b.bodyWas) &&
      b.body !== (row.body ?? "") &&
      !b.bodyWas.includes(textMark(row.body ?? ""));
    if (method === "DELETE" && row) {
      const fields = Object.keys(was).filter((f) => !was[f]?.some((v) => same(v, row.values[f])));
      if (fields.length) return no(409, "changed", { fields, row: rowOf(s, row) });
      if (textSince) return no(409, "text-changed", { text: row.body ?? "" });
      if (level === "propose") return ok({ proposed: true });
      gone.set(row.id, row);
      s.rows = s.rows.filter((r) => r !== row);
      return ok({});
    }
    const values = (b.values ?? {}) as Rec;
    const wrong = badFields(type, values);
    if (wrong) return wrong;
    const changed = row
      ? Object.keys(values).filter(
          (f) => was[f] && ![values[f], ...was[f]].some((v) => same(v, row.values[f])),
        )
      : [];
    if (row && changed.length) return no(409, "changed", { fields: changed, row: rowOf(s, row) });
    const misfit = badValues(type, values, { kindOf: () => undefined, collections: [] } as never);
    if (misfit) return misfit;
    if (b.body !== undefined && textSince)
      return no(409, "text-changed", { text: row?.body ?? "" });
    if (level === "propose") return ok({ proposed: true });
    // Never the id it was sent with, and the same one each time.
    const made = `made_${b.id ?? s.rows.length}`;
    const known = row ?? s.rows.find((r) => r.id === made);
    const next = known ?? { id: made, values: {} };
    next.values = Object.fromEntries(
      Object.entries({ ...next.values, ...values }).filter(([, v]) => v !== null && v !== false),
    );
    if (b.body !== undefined) next.body = b.body as string;
    if (!known) s.rows.unshift(next);
    return ok({ row: rowOf(s, next) });
  };
}
