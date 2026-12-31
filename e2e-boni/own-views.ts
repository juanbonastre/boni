/**
 * The views he builds, as the stand-in server keeps them (`api/views`, apps/server/src/ownViews.ts): with the checks of the
 * real one, taken from the same code (T-28).
 */
import { plainName } from "../packages/entities/src/names.ts";
import {
  keepSlots,
  OWN_LIMITS,
  type OwnViewSpec,
  ownColumns,
  ownViewErrors,
  ownViewOf,
  useErrors,
} from "../packages/views/src/ownView.ts";
import { MAX_VIEWS } from "../packages/views/src/page.ts";

type Field = { id: string; name: string; type: string; relation?: { target: string } };
interface Collection {
  id: string;
  fields: Field[];
  titleField: string;
  rowUi: { views?: Record<string, unknown>[] };
}
interface PageOf {
  id: string;
  title: string;
  spec: { blocks: { id: string; type: string; source?: string; view?: unknown }[] };
}
interface Version {
  seq: number;
  at: number;
  name: string;
  spec: unknown;
}
export interface FakeOwnView {
  id: string;
  name: string;
  spec: unknown;
  version: number;
  /** The collection it was made for. */
  madeFor?: string;
  /** The drawings it had before the one of now, the newest first. */
  versions?: Version[];
}
type Answer = [number, string];
type Row = Record<string, unknown>;
/** The calculations of the tests, each by its code and with what it gives; `{}`, it throws. */
const CODES: Record<string, (r: Row) => string | number | object> = {
  "$json.largo + 10": (r) => Number(r.largo) + 10,
  "Math.ceil($json.largo / 40)": (r) => Math.ceil(Number(r.largo) / 40),
  "$json.largo.toUpperCase()": () => ({}),
  "Math.min(5, $json.largo / 100)": (r) => Math.min(5, Number(r.largo) / 100),
};
const ok = (b: unknown): Answer => [200, JSON.stringify(b)];
const no = (status: number, error: string, more = {}): Answer => [
  status,
  JSON.stringify({ error, ...more }),
];
type Own = { view?: string; slots?: Record<string, string> } | undefined;
const ownOf = (view: unknown): Own => (view as { own?: Own } | undefined)?.own;
const shown = ({ madeFor: _made, versions: _versions, ...v }: FakeOwnView) => v;

export function ownViewsServer(
  list: FakeOwnView[],
  types: () => Collection[],
  pages: () => PageOf[],
) {
  /** The ones in the Papelera, and every one that was there: one that is in neither place was deleted for good. */
  const gone: FakeOwnView[] = [];
  const once = new Set<string>();
  let seq = 1000;
  const usesOf = (id: string) => [
    ...types().flatMap((t) =>
      (t.rowUi.views ?? []).flatMap((v) =>
        ownOf(v)?.view === id
          ? [{ type: t.id, slots: ownOf(v)?.slots, tab: { id: v.id, name: v.name } }]
          : [],
      ),
    ),
    ...pages().flatMap((p) =>
      p.spec.blocks.flatMap((b) =>
        ownOf(b.view)?.view === id
          ? [
              {
                type: b.source,
                slots: ownOf(b.view)?.slots,
                page: { id: p.id, title: p.title, block: b.id },
              },
            ]
          : [],
      ),
    ),
  ];
  const freeName = (name: string, own?: string) => {
    const taken = list.filter((v) => v.id !== own).map((v) => plainName(v.name));
    let free = name;
    for (let n = 2; taken.includes(plainName(free)); n++)
      free = `${name.slice(0, OWN_LIMITS.name - 4).trimEnd()} ${n}`;
    return free;
  };
  /** The tab it gets in a collection, or why not; `instead`, the view whose tab it takes. */
  const placed = (view: FakeOwnView, b: Record<string, unknown>, instead?: FakeOwnView) => {
    const t = types().find((x) => x.id === b.type);
    if (!t) return no(404, "not-found");
    const slots = (b.slots ?? {}) as Record<string, string>;
    const columns = ownColumns(t, (id) => types().find((x) => x.id === id)?.fields);
    const spec = ownViewOf(JSON.stringify(view.spec)) as OwnViewSpec | null;
    if (!spec) return no(400, "bad-view");
    if (useErrors(spec, slots, columns).length) return no(400, "bad-slots");
    // With none kept, its table is there: the new one goes beside it (`tabsOf`).
    const views = t.rowUi.views?.length
      ? t.rowUi.views
      : [{ id: "v_inicio", name: "Tabla", layout: "table" }];
    const its = (v: unknown) => ownOf(v)?.view === (instead ?? view).id;
    const had = views.find(its);
    if (instead && !had) return no(404, "not-found");
    if (!had && views.length >= MAX_VIEWS) return no(409, "too-many-views");
    const taken = (v: Record<string, unknown>, now: Record<string, string>) => ({
      ...v,
      own: { view: view.id, slots: keepSlots(spec, ownOf(v)?.slots, now) },
      ...(instead && v.name === instead.name ? { name: view.name } : {}),
    });
    const kept = (v: unknown) =>
      Object.entries(ownOf(v)?.slots ?? {}).filter(([k]) => spec.slots.some((s) => s.id === k));
    const tab = had
      ? taken(had, slots)
      : {
          id: `v_${view.id.slice(-6)}`,
          name: view.name,
          layout: "own",
          own: { view: view.id, slots },
        };
    t.rowUi.views = had
      ? views.map((v) =>
          v === had
            ? tab
            : instead && its(v)
              ? taken(v, { ...slots, ...Object.fromEntries(kept(v)) })
              : v,
        )
      : [...views, tab];
    return tab;
  };
  /** The code box, as `apps/server/src/ownCalcs.ts` answers. The page's own rules let nothing be evaluated: see `CODES`. */
  const worked = (b: { calcs: string[]; rows: Row[]; tz?: string }): Answer => {
    if (!b.calcs?.length || b.calcs.length > 6 || !b.rows?.length || b.rows.length > 200 || !b.tz)
      return no(400, "bad-body");
    const failed: { calc: number; rows: number[]; message: string }[] = [];
    const values = b.calcs.map((code, calc) => {
      const run = CODES[code];
      if (!run) throw new Error(`the stand-in's code box does not know ${code}`);
      const fails: number[] = [];
      const out = b.rows.map((r, i) => {
        if (Object.entries(r).some(([k, v]) => v === null && code.includes(k))) return null;
        const got = run(r);
        if (typeof got !== "object") return got;
        fails.push(i);
        return null;
      });
      if (fails.length) failed.push({ calc, rows: fails, message: "not a function" });
      return out;
    });
    return ok({ values, failed });
  };
  const answer = (method: string, path: string, body: unknown): Answer => {
    const [p = "", query] = path.split("?");
    if (method === "POST" && p === "api/views/calc") return worked(body as never);
    const m = /^api\/views(?:\/([^/]+)(\/tab|\/restore)?)?$/.exec(p);
    if (!m) return no(404, "not-found");
    if (method === "GET" && !m[1])
      return ok({
        views: list
          .toSorted((a, b) => a.name.localeCompare(b.name, "es"))
          .map((v) => ({ ...shown(v), uses: usesOf(v.id).length })),
      });
    const b = (body ?? {}) as Record<string, unknown>;
    if (m[2] === "/restore") {
      const back = gone.find((v) => v.id === m[1]);
      if (!back)
        return no(404, once.has(m[1]) && !list.some((v) => v.id === m[1]) ? "purged" : "not-found");
      if (list.length >= OWN_LIMITS.views) return no(409, "too-many");
      gone.splice(gone.indexOf(back), 1);
      const view = { ...back, name: freeName(back.name), version: back.version + 1 };
      list.push(view);
      return ok({ view: shown(view) });
    }
    const name = b.name === undefined ? undefined : String(b.name).trim();
    if (!m[2] && (method === "POST" || method === "PUT")) {
      if ((!m[1] || name !== undefined) && (!name || name.length > OWN_LIMITS.name))
        return no(400, "bad-name");
      if ((!m[1] || b.spec !== undefined) && ownViewErrors(b.spec).length)
        return no(400, "bad-view");
    }
    if (!m[1]) {
      if (typeof b.id !== "string" || !/^e_[0-9a-hjkmnp-tv-z]{26}$/.test(b.id))
        return no(400, "bad-id");
      const prior = list.find((v) => v.id === b.id);
      if (gone.some((v) => v.id === b.id)) return no(410, "deleted");
      if (!prior && list.length >= OWN_LIMITS.views) return no(409, "too-many");
      const madeFor = String(b.type ?? b.madeFor ?? "");
      const view = prior ?? {
        id: b.id,
        name: freeName(String(name)),
        spec: b.spec,
        version: 1,
        madeFor,
      };
      const instead =
        b.instead === undefined || prior ? undefined : list.find((v) => v.id === b.instead);
      if (b.instead !== undefined && !prior && !instead) return no(404, "not-found");
      const tab = b.type === undefined ? null : placed(view, b, instead);
      if (Array.isArray(tab)) return tab;
      if (!prior) list.push(view);
      return ok({ view: shown(view), ...(tab ? { tab } : {}) });
    }
    const now = list.find((v) => v.id === m[1]);
    if (!now) return no(404, "not-found");
    if (method === "GET") {
      const uses = usesOf(now.id);
      const one = { seq: 0, at: Date.now(), name: now.name, spec: now.spec };
      return ok({
        view: { ...shown(now), uses: uses.length },
        ...(now.madeFor ? { madeFor: now.madeFor } : {}),
        uses,
        versions: [one, ...(now.versions ?? [])],
        older: 0,
      });
    }
    if (method === "DELETE") {
      if (Number(new URLSearchParams(query).get("base")) !== now.version)
        return no(409, "stale", { view: shown(now) });
      list.splice(list.indexOf(now), 1);
      once.add(now.id);
      gone.push({ ...now, version: now.version + 1 });
      return ok({ ok: true });
    }
    if (!m[2] && !Number.isInteger(b.base)) return no(400, "bad-base");
    if (!m[2] && !ownViewOf(JSON.stringify(now.spec))) return no(400, "unreadable");
    if (!m[2] && name === undefined && b.spec === undefined) return no(400, "bad-body");
    if (!m[2] && b.base !== now.version) return no(409, "stale", { view: shown(now) });
    const was = { seq: ++seq, at: Date.now(), name: now.name, spec: now.spec };
    const next = m[2]
      ? now
      : {
          ...now,
          name: name === undefined ? now.name : freeName(name, now.id),
          spec: b.spec ?? now.spec,
          version: now.version + 1,
          versions: [was, ...(now.versions ?? [])],
        };
    const tab = b.type === undefined ? null : placed(next, b);
    if (Array.isArray(tab)) return tab;
    list.splice(list.indexOf(now), 1, next);
    return ok({ view: shown(next), ...(tab ? { tab } : {}) });
  };
  return { answer, gone };
}
