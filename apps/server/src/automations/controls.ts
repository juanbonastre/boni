/**
 * The controls of the user's pages as an automation reads and sets them (docs/automatizaciones.md §5.11, AU-134, phase
 * F17): the engine's `ControlsPort` over the saved pages. A control is read as a button passes it (an option by its name, a
 * record by its title), and set as the page's own actions set one (pageActions.ts `withValue`): the value has to be one of
 * its kind. `passLabel`, the label of what a page holds, is said here for the two and for the buttons.
 *
 * A value an automation puts is saved without the run's id, so «Deshacer lo que hizo» leaves it: what a page is set to is
 * no data of his, and a control he changed since would otherwise stop the undo of the rows. He changes it back by hand.
 */

import { closedNow, type ReadStore, ToolError } from "@boni/agent";
import type { Cell, ControlsPort, FieldLabel, HeldValue } from "@boni/automations";
import { atLeast, join, type Label, label } from "@boni/entities";
import { closedToAi, type UserStore, wholeOf } from "@boni/store";
import { type ControlBlock, controlsOf, controlValueOk, heldValue } from "@boni/views";
import { valueFor, withValue } from "../pageActions.ts";
import { getPage, PageError, updatePage } from "../pages.ts";
import { closedLabel, titleOf } from "./closed.ts";
import { titled } from "./titled.ts";

/** The label of what a page passes: the user's when he (or Boni's code) wrote the page last, else its writer's. */
export function passLabel(store: UserStore, page: string): Label {
  const l = store.get(page)?.labels.f_spec;
  return l && atLeast(l, "own")
    ? label("user", "personal", [{ kind: "user-edit", id: `page:${page}` }])
    : (l ?? label("model", "personal", [{ kind: "code", id: "pages" }]));
}

/** The label of words of his own that carry none. */
const WORDS = label("user", "personal", [{ kind: "code", id: "pages" }]);

/**
 * What an option's control holds, as a person would type it (what a model reads, what a search finds it by: collections.ts
 * `byWord`): an option's name, a record's title with its label; a title two records of the collection share, by the
 * record's id. Any other value, as it is. The words of what the owner keeps from the models are labelled so (AU-166): his
 * page names the record by its id, and only here does its title come out.
 */
export function heldWords(
  store: UserStore,
  c: ControlBlock | undefined,
  v: HeldValue,
  /** Whether whoever asks may read a collection (DT-22): a record of one it may not stays as its id. */
  mayRead: (type: string) => boolean = () => true,
): { value: HeldValue; label?: Label; record?: string } {
  if (typeof v !== "string" || c?.kind !== "option") return { value: v };
  const types = store.schema().types;
  const t = titled(store, types, v);
  if (t) {
    const of = store.get(v)?.entity.type as string;
    if (!mayRead(of)) return { value: v };
    const key = types[of]?.titleField as string;
    const same = store
      .list(of, { body: false })
      .filter((e) => e.entity.values[key] === t.text).length;
    const own = titleOf(t.label ?? WORDS, v);
    return {
      value: t.text && same === 1 ? t.text : v,
      label: closedNow(store).has(v) ? closedLabel(own) : own,
      record: v,
    };
  }
  const f = c.collection ? types[c.collection]?.fields.find((x) => x.id === c.field) : undefined;
  // A record that went is nobody's name.
  // For one the owner limited (§6.6) it keeps its id, whether it went or is one of those kept from it: neither tells
  // which, and nothing would be every row to a condition.
  if (f?.type === "relation") return { value: wholeOf(store) === store ? "" : v };
  const name = f?.options?.find((o) => o.id === v)?.name;
  // The names of a collection the models know that is there (`opaque`) are in what they are told of it (nucleo.md §7.3).
  const shut = c.collection && closedToAi(store.aiAccess()[c.collection]);
  return { value: name ?? v, ...(name && shut ? { label: closedLabel(WORDS) } : {}) };
}

/** What each control of a page holds, as the page keeps it: "" for nothing. */
export const heldNow = (controls: readonly ControlBlock[]): Record<string, HeldValue> =>
  Object.fromEntries(controls.map((c) => [c.id, heldValue(c) ?? ""]));

/** His own automation reads his store whole: what is closed to the models is not closed to code he wrote. */
const whole = (store: UserStore): ReadStore => ({
  schema: () => store.schema(),
  get: (id) => store.get(id),
  getMany: (ids) => ids.map((id) => store.get(id)),
  list: (type, o) => store.list(type, o),
  search: (text, o) => store.search(text, o),
});

/** The text a value of an expression is for a control, or undefined when it can be none of its kind. */
function asHeld(store: UserStore, c: ControlBlock, value: Cell): HeldValue | undefined {
  if (value === null || value === "") return "";
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const v = c.kind === "text" ? String(value) : value;
  try {
    const held = valueFor(whole(store), c, v);
    return controlValueOk(c.kind, held) ? held : undefined;
  } catch (e) {
    if (e instanceof ToolError) return undefined;
    throw e;
  }
}

/**
 * The port for one run (or one test) of an automation, for `device`. `start`: what the controls of the page that started
 * it held then, so that what he changed since stays as he left it; in another page, what the run read there first.
 */
export function controlsPort(
  store: UserStore,
  start: { page: string; now?: Record<string, HeldValue> } | null,
  device: string | null,
  mayRead: (type: string) => boolean = () => true,
  /** What a package's words are to who reads them (words.ts). */
  enters: (l: Label) => Label = (l) => l,
): ControlsPort {
  const of = (page: string) => {
    const p = getPage(store, page);
    return p && { page: p, controls: controlsOf(p.spec.blocks) };
  };
  return {
    ids: (page) => of(page)?.controls.map((c) => c.id),
    read(page) {
      const at = of(page);
      if (!at) return undefined;
      const said = passLabel(store, page);
      const json: Record<string, Cell> = {};
      const fields: Record<string, FieldLabel> = {};
      for (const c of at.controls) {
        const v = heldValue(c);
        if (v === undefined) {
          json[c.id] = null;
          // As in the page's own tables, nothing is everything.
          fields[c.id] = { label: said, derived: false, any: true };
          continue;
        }
        const words = heldWords(store, c, v, mayRead);
        json[c.id] = words.value;
        if (words.label) fields[c.id] = { label: join(said, enters(words.label)), derived: false };
      }
      return { json, label: said, fields, held: heldNow(at.controls) };
    },
    set({ page, control, value }, l, { test, mine, read }) {
      const at = of(page);
      const c = at?.controls.find((x) => x.id === control);
      if (!at || !c) return { refused: "noControl" };
      const held = asHeld(store, c, value);
      if (held === undefined) return { refused: "value" };
      if (c.kind === "text" && held !== "" && l.integrity === "external")
        return { refused: "outside" };
      // The models read what his pages hold, and the page's label is his again from his next change of it on. A record is
      // held by its id: its title comes out closed (`heldWords`).
      if (l.noModel && held !== "" && !titled(store, store.schema().types, String(held)))
        return { refused: "closed" };
      const now = heldValue(c) ?? "";
      const words = (v: HeldValue) => String(heldWords(store, c, v, mayRead).value);
      const was = mine ?? (start?.page === page ? start.now?.[control] : undefined) ?? read;
      if (was !== undefined && now !== was && now !== held)
        return { held: now, said: words(now), kept: true };
      if (!test && now !== held) {
        // What is left of a closed value here is a record's id, or nothing: the page is as open as it was.
        const { noModel: _said, ...open } = l;
        const spec = withValue(at.page, whole(store), control, held === "" ? null : held);
        try {
          updatePage(
            store,
            page,
            { spec, base: at.page.version },
            // The whole page is written, and nobody looked at the rest of it: what is from outside there stays so.
            {
              meta: { actor: "user", ...(device ? { device } : {}) },
              label: join(open, passLabel(store, page)),
            },
          );
        } catch (e) {
          if (e instanceof PageError) return { refused: "noControl" };
          throw e;
        }
      }
      return { held, said: words(held) };
    },
  };
}
