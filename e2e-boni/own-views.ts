/**
 * The views he builds, as the stand-in server keeps them (`GET|POST|PUT api/views`, apps/server/src/ownViews.ts): with the
 * checks of the real one, taken from the same code (T-28).
 */
import { OWN_LIMITS, ownColumns, ownViewErrors, useErrors } from "../packages/views/src/ownView.ts";

type Field = { id: string; name: string; type: string; relation?: { target: string } };
interface Collection {
  id: string;
  fields: Field[];
  titleField: string;
  rowUi: { views?: Record<string, unknown>[] };
}
export interface FakeOwnView {
  id: string;
  name: string;
  spec: unknown;
  version: number;
}
type Answer = [number, string];
const ok = (b: unknown): Answer => [200, JSON.stringify(b)];
const no = (status: number, error: string, more = {}): Answer => [
  status,
  JSON.stringify({ error, ...more }),
];

export function ownViewsServer(list: FakeOwnView[], types: () => Collection[]) {
  const usedBy = (id: string) =>
    types().reduce(
      (n, t) =>
        n + (t.rowUi.views ?? []).filter((v) => (v.own as { view?: string })?.view === id).length,
      0,
    );
  /** The tab it gets in a collection, or why not. */
  const placed = (view: FakeOwnView, b: Record<string, unknown>) => {
    const t = types().find((x) => x.id === b.type);
    if (!t) return no(404, "not-found");
    const slots = (b.slots ?? {}) as Record<string, string>;
    const columns = ownColumns(t, (id) => types().find((x) => x.id === id)?.fields);
    if (useErrors(view.spec as never, slots, columns).length) return no(400, "bad-slots");
    // With none kept, its table is there: the new one goes beside it (`tabsOf`).
    const views = t.rowUi.views?.length
      ? t.rowUi.views
      : [{ id: "v_inicio", name: "Tabla", layout: "table" }];
    const own = { view: view.id, slots };
    const had = views.find((v) => (v.own as { view?: string })?.view === view.id);
    const tab = had
      ? { ...had, own }
      : { id: `v_${view.id.slice(-6)}`, name: view.name, layout: "own", own };
    t.rowUi.views = had ? views.map((v) => (v === had ? tab : v)) : [...views, tab];
    return tab;
  };
  return (method: string, p: string, body: unknown): Answer => {
    const m = /^api\/views(?:\/([^/]+)(\/tab)?)?$/.exec(p);
    if (!m) return no(404, "not-found");
    if (method === "GET") return ok({ views: list.map((v) => ({ ...v, uses: usedBy(v.id) })) });
    const b = (body ?? {}) as Record<string, unknown>;
    const name = b.name === undefined ? undefined : String(b.name).trim();
    if (!m[2]) {
      if ((!m[1] || name !== undefined) && (!name || name.length > OWN_LIMITS.name))
        return no(400, "bad-name");
      if ((!m[1] || b.spec !== undefined) && ownViewErrors(b.spec).length)
        return no(400, "bad-view");
    }
    if (!m[1]) {
      if (typeof b.id !== "string" || !/^e_[0-9a-hjkmnp-tv-z]{26}$/.test(b.id))
        return no(400, "bad-id");
      const prior = list.find((v) => v.id === b.id);
      if (!prior && list.length >= OWN_LIMITS.views) return no(409, "too-many");
      const view = prior ?? { id: b.id, name: String(name), spec: b.spec, version: 1 };
      const tab = placed(view, b);
      if (Array.isArray(tab)) return tab;
      if (!prior) list.push(view);
      return ok({ view, tab });
    }
    const now = list.find((v) => v.id === m[1]);
    if (!now) return no(404, "not-found");
    if (!m[2] && b.base !== now.version) return no(409, "stale", { view: now });
    const next = m[2]
      ? now
      : { ...now, name: name ?? now.name, spec: b.spec ?? now.spec, version: now.version + 1 };
    const tab = b.type === undefined ? null : placed(next, b);
    if (Array.isArray(tab)) return tab;
    list.splice(list.indexOf(now), 1, next);
    return ok({ view: next, ...(tab ? { tab } : {}) });
  };
}
