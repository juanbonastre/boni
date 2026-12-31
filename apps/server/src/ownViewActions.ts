/**
 * What the chat does with the views the owner builds (docs/vistas.md §2, D-170): it reads the ones he has, and shows him a
 * drawing with his real rows. Neither writes: a drawing is an action of the screen (only in his own turn, and nothing from
 * outside chooses it, P22), its rows are asked for by his app, and only his hand saves it (ownViews.ts).
 */
import {
  codeLabel,
  deepLabel,
  leaf,
  list,
  plain,
  type ReadStore,
  rec,
  ToolError,
  type ToolRegistry,
  typeByKey,
  typeName,
  type Val,
} from "@boni/agent";
import { newId, plainName, type TypeDef } from "@boni/entities";
import {
  OWN_LIMITS,
  OWN_VIEW_FOR_AI,
  type OwnViewSpec,
  ownViewErrors,
  ownViewWritten,
  slotKindOf,
} from "@boni/views";
import { calcErrors, calcReads } from "./ownCalcs.ts";
import { isObj, slotsFrom, UnfitError, viewCalled, viewsIn } from "./pageActions.ts";

const code = codeLabel("views");

/** The same one level or more inside, where a drawing has no part called «lit» of its own. */
const unwrapped = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(unwrapped);
  if (!isObj(v)) return v;
  const [[key, inner] = [], ...more] = Object.entries(v);
  if (key === "lit" && !more.length) return unwrapped(inner);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrapped(x)]));
};
const jsonOf = (v: Val | undefined): unknown => {
  const said = v ? plain(v) : null;
  // A model writes a literal inside another now and then ({"lit": {"lit": {...}}}): it is what is in it.
  const [[key, inner] = [], ...more] = isObj(said) ? Object.entries(said) : [];
  const raw = key === "lit" && !more.length && isObj(inner) ? inner : said;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new UnfitError("bad-view", "the view is an object, not a text");
  }
};

/**
 * What a calculation reads by its column's own key, with no slot said for it, is a slot that this column fills: the
 * drawing with them, and their columns.
 */
function readBySlots(raw: unknown, def: TypeDef): { view: unknown; reads: Record<string, string> } {
  const none = { view: raw, reads: {} };
  if (!isObj(raw) || !Array.isArray(raw.calcs) || !Array.isArray(raw.slots)) return none;
  const said = new Set(["title", ...raw.slots.map((s) => (isObj(s) ? s.id : null))]);
  const more = raw.calcs
    .flatMap((c) => (isObj(c) && typeof c.code === "string" ? calcReads(c.code) : []))
    .flatMap((k) => {
      const f = said.has(k) ? undefined : def.fields.find((x) => x.key === k);
      said.add(k);
      return f ? [f] : [];
    });
  if (!more.length) return none;
  const slots = more.map((f) => ({
    id: f.key,
    name: f.name.slice(0, OWN_LIMITS.slotName),
    kind: slotKindOf(f.type),
  }));
  return {
    view: { ...raw, slots: [...raw.slots, ...slots] },
    reads: Object.fromEntries(more.map((f) => [f.key, f.key])),
  };
}

/** How many of his views a turn is told of, and of how many their whole drawing without being named. */
const TOLD = 40;
const WHOLE = 3;
/** His views as his turn is told them (`AgentOptions.views`): with their drawing when a text names one, or they are few. */
export function viewsTold(ro: ReadStore, said: readonly string[]) {
  const texts = said.map(plainName).join("\n");
  const all = viewsIn(ro).flatMap((v) => (v.spec ? [{ ...v, spec: v.spec }] : []));
  const named = (v: { name: string }) => texts.includes(plainName(v.name));
  return [...all.filter(named), ...all.filter((v) => !named(v))].slice(0, TOLD).map((v) => ({
    id: v.id,
    version: v.version,
    name: v.name,
    slots: v.spec.slots.map((s) => ({ slot: s.id, name: s.name, takes: s.kind })),
    ...(all.length <= WHOLE || named(v) ? { view: v.spec } : {}),
  }));
}

/** The chat's actions over his views, added to a registry (the server's). */
export function withOwnViewActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "views.list",
    icon: "LayoutGrid",
    effect: "read",
    area: "data",
    title: "Ver tus vistas",
    describe:
      "The views he built, to use one again before drawing another: id, name, its shape, its slots (name and what each takes) and its whole drawing (view)",
    args: {},
    run(c) {
      return list(
        viewsIn(c.store).flatMap((v) => {
          if (!v.spec) return [];
          const by = c.store.get(v.id)?.labels.f_spec ?? code;
          return [
            rec(
              {
                id: leaf(v.id, code),
                name: leaf(v.name, by),
                slots: list(
                  v.spec.slots.map((s) =>
                    rec(
                      { slot: leaf(s.id, by), name: leaf(s.name, by), takes: leaf(s.kind, code) },
                      code,
                    ),
                  ),
                  code,
                ),
                view: leaf(v.spec as never, by),
              },
              code,
            ),
          ];
        }),
        code,
      );
    },
  });
  r.register({
    name: "screen.draft_view",
    icon: "LayoutGrid",
    effect: "screen",
    area: "screen",
    title: "Enseñar una vista",
    describe: `Show him, with his real rows, a view of his own for a collection («hazme una vista de…», «ponme los juegos igual»): NOTHING is saved, he saves it with its button. First views.list: when one he has fits, give only from (its id) and collection. A new one: name and view {"lit": ${OWN_VIEW_FOR_AI}}. To change one: from and the whole view as it would be. slots {"lit": {slot id: field key}} says which column fills each slot (null: none); the ones left out are filled when only one fits. There is no other piece: what he asks for and none of them does is said to him, never made up`,
    args: {
      collection: { role: "type", required: true, describe: "a collection's key" },
      name: { role: "content", describe: "its name, by how it looks and not by the collection" },
      view: { role: "definition", describe: "the drawing" },
      slots: { role: "definition", describe: "the column of each slot" },
      from: { role: "option", describe: "a view he has: its id or its name" },
      caption: { role: "content", describe: "a few words for the conversation" },
    },
    run(c, a) {
      const key = a.collection ? plain(a.collection) : null;
      if (typeof key !== "string") throw new ToolError("bad-argument");
      const def = typeByKey(c.store, key);
      if (def.system) throw new ToolError("unknown-type");
      const said = a.from ? plain(a.from) : null;
      const from = typeof said === "string" ? viewCalled(c.store, said) : null;
      const { view: read, reads } = readBySlots(a.view ? unwrapped(jsonOf(a.view)) : null, def);
      const written = ownViewWritten(read);
      const raw = written.view;
      if (raw === null && !from) throw new ToolError("bad-argument");
      const [bad] = raw === null ? [] : ownViewErrors(raw);
      const wrong = bad ?? (raw === null ? undefined : calcErrors(raw as OwnViewSpec)[0]);
      if (wrong) throw new UnfitError("bad-view", wrong);
      const spec = raw === null ? (from as { spec: OwnViewSpec }).spec : (raw as OwnViewSpec);
      // Saved, it is told to every later turn: a value closed to the models does not leave its row by being a name.
      if (a.name && deepLabel(a.name).noModel)
        throw new UnfitError("bad-view", "its name is not taken from what is closed to the models");
      const name = (a.name ? String(plain(a.name) ?? "") : (from?.name ?? "")).trim();
      if (!name || name.length > OWN_LIMITS.name || /[\r\n]/.test(name))
        throw new UnfitError("bad-view", `name is a line of at most ${OWN_LIMITS.name} letters`);
      const filled = a.slots ? jsonOf(a.slots) : null;
      // A slot nothing drew has no column to take; and «none» for an automation is what it is until he picks one.
      const runs = spec.slots.flatMap((s) => (s.kind === "automation" ? [s.id] : []));
      const columns = isObj(filled ?? {})
        ? Object.fromEntries(
            Object.entries({ ...reads, ...(filled ?? {}) }).filter(
              ([k, v]) => !written.dropped.includes(k) && !(v === null && runs.includes(k)),
            ),
          )
        : filled;
      const slots = slotsFrom(c.store, spec, def, columns);
      const its = from ? c.store.get(from.id)?.labels.f_spec : undefined;
      const by = a.view?.label ?? its ?? code;
      return rec(
        {
          collection: leaf(def.id, code),
          title: leaf(typeName(def), code),
          // The one it will have if his hand saves it as a new one: sent twice, it is saved once.
          id: leaf(newId("e"), code),
          name: leaf(name, a.name?.label ?? by),
          view: leaf(JSON.stringify(spec), by),
          slots: leaf(JSON.stringify(slots), a.slots?.label ?? code),
          ...(from ? { from: leaf(from.id, code), version: leaf(from.version, code) } : {}),
          // The one he has as it is, for another collection: only its tab would be saved.
          ...(from && raw === null ? { same: leaf(true, code) } : {}),
          ...(a.caption ? { caption: a.caption } : {}),
        },
        code,
      );
    },
  });
  return r;
}
