import { createHash, randomUUID } from "node:crypto";
import {
  type ConfirmView,
  codeLabel,
  confirmView,
  deepLabel,
  type Json,
  leaf,
  plain,
  type ReadStore,
  rec,
  type ToolDef,
  ToolError,
  type ToolRegistry,
  trusted,
  type Val,
} from "@boni/agent";
import { MS_DAY } from "@boni/calendar";
import type { Label, TypeDef } from "@boni/entities";
import {
  BODY,
  byOf,
  type Clash,
  type OpMeta,
  StoreError,
  type UserStore,
  type Writes,
} from "@boni/store";
import { closedLabel, closedRecords } from "./automations/closed.ts";

/**
 * A field that a person and what is no person wrote at once (docs/datos.md DT-16): the person's value stays, in either
 * order, and the other one waits in the Bandeja as a proposal made by code: «Poner el otro» or «Dejar el mío». It is
 * worth taking only while the field still holds what stayed; changed again since, it is stale.
 */
export const TAKE_OTHER = "records.take_other";

/** Who wrote the value that did not stay, as the store names who changed something (`actorsSince`). */
export interface ClashView {
  who: string;
  /** An automation's name as the version that ran says it, and its run. */
  name?: string;
  run?: string;
  /** What each field holds, painted as the proposal's own rows. */
  kept: ConfirmView["rows"];
  /** What the device wrote without network it came from (docs/datos.md §11.6): sent twice, it asks once. */
  entry?: string;
}

/**
 * What a device deleted without network and somebody changed meanwhile (docs/datos.md §11.6): it stays, and waits in the
 * Bandeja as a proposal made by code: «Borrar» or «Dejar».
 */
export const DROP_ANYWAY = "records.drop_anyway";

/** The questions of this file, which code makes and no model has to answer. */
export const isClash = (tool: string | undefined): boolean =>
  tool === TAKE_OTHER || tool === DROP_ANYWAY;

/** What a question about a deletion says of it (`view.drop`). */
export interface DropView {
  /** The device that deleted it. */
  who: string;
  /** Who changed it since, the last one. */
  by?: string;
  entry: string;
}

/** How a record's own text is called in a proposal's arguments: never as a column, whose key may be «body». */
const TEXT = "$body";
const keyOf = (def: TypeDef, field: string) =>
  field === BODY ? TEXT : (def.fields.find((f) => f.id === field)?.key ?? null);
const print = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v ?? null))
    .digest("base64url")
    .slice(0, 22);

/** An automation's name as the version that ran says it; empty when nothing says it. */
export function nameOfRun(store: UserStore, run: string): string {
  const r = store.journal.automationRun(run);
  const kept = r?.version != null ? store.journal.automationVersion(r.automation, r.version) : null;
  return kept ? String((JSON.parse(kept.doc) as { name?: unknown }).name ?? "") : "";
}

/** The title of the record a proposal of these is about, or null for any other proposal. */
export function takenTitle(p: { tool: string; view: unknown }): string | null {
  if (!isClash(p.tool)) return null;
  const rows = (p.view as { rows?: { arg: string; detail?: unknown }[] } | null)?.rows;
  const title = rows?.find((r) => r.arg === "id")?.detail;
  return typeof title === "string" ? title : "";
}

/**
 * The automation's run whose value the acceptance `run` put in place, or null for any other run: the value goes on being
 * that automation's, so it does not start it again (AU-113, `chainOfRun`).
 */
export function takenFrom(store: UserStore, run: string): string | null {
  const id = store.journal.run(run)?.proposal;
  const p = id ? store.journal.proposal(id) : null;
  if (p?.tool !== TAKE_OTHER) return null;
  return (p.view as { clash?: ClashView } | null)?.clash?.run ?? null;
}

const told = new WeakMap<UserStore, () => void>();
/** Who to tell that a proposal of these was made: the devices' Bandeja (the server's host). */
export const onClash = (store: UserStore, tell: () => void): void => void told.set(store, tell);

/** The refusals looked at so as not to ask the same again. */
const ASKED_DAYS = 30;
const ASKED = 200;

interface TakeArgs {
  id: string;
  kept: Record<string, string>;
  values: Record<string, unknown>;
  /** The fields closed to the models only by their record's level then, not by a mark of their own. */
  open: string[];
}
const argsOf = (args: unknown): TakeArgs | null => {
  const v = (args as { values?: Record<string, Val> } | null)?.values;
  if (!v?.id || !v.kept || !v.values) return null;
  return {
    id: String(plain(v.id)),
    kept: plain(v.kept) as Record<string, string>,
    values: plain(v.values) as Record<string, unknown>,
    open: v.open ? (plain(v.open) as string[]) : [],
  };
};

/** The person's own Bandeja: each value by its name, as the app paints it, also of a record closed to the models. */
const byHand = (store: UserStore): ReadStore => ({
  schema: () => store.schema(),
  get: (x) => store.get(x),
  getMany: (ids) => ids.map((x) => store.get(x)),
  list: (type, o) => store.list(type, o),
  search: (text, o) => store.search(text, o),
});

/**
 * Puts in the Bandeja what did not stay of a write (`merge`), in the caller's transaction. `meta`: who wrote it, when
 * the value left out is the write's own. The same value over the same one is asked once: not while it waits, nor again
 * once refused; another value of the same author for the same fields takes the place of the one that waited. What a
 * person wrote without network (`entry`: from which write waiting on the device it came) is its author's alone: only
 * another sending of the same write takes its place or is the same question (docs/datos.md §11.6).
 */
export function offerClashes(
  store: UserStore,
  id: string,
  clashes: readonly Clash[],
  meta: Pick<OpMeta, "actor" | "device" | "run" | "by">,
  now: number = Date.now(),
  entry?: string,
): string[] {
  if (!clashes.length) return [];
  const stored = store.get(id);
  const def = stored ? store.schema().types[stored.entity.type] : undefined;
  if (!stored || !def) return [];
  const closed = closedRecords(store)(stored);
  const as = (l: Label) => (closed ? closedLabel(l) : l);
  const code = as(codeLabel("clashes"));
  const by = new Map<string, Clash[]>();
  const run = new Map<string, string | null>();
  for (const c of clashes) {
    const r = c.mine ? (meta.run ?? null) : c.other.run;
    const auto = r ? store.journal.automationRun(r) : null;
    const who = auto
      ? `automation:${auto.automation}`
      : c.mine
        ? (meta.by ?? (entry !== undefined ? byOf(meta.actor, meta.device) : meta.actor))
        : c.other.by;
    by.set(who, [...(by.get(who) ?? []), c]);
    run.set(who, r);
  }
  const made: string[] = [];
  const viewOf = (p: { view: unknown }) => (p.view as { clash?: ClashView } | null)?.clash ?? null;
  for (const [who, all] of by) {
    const waits = store.journal
      .proposals("pending")
      .filter((p) => p.tool === TAKE_OTHER && argsOf(p.args)?.id === id);
    // Asked already of this very write, whatever was answered: its answer to the device was lost.
    const before =
      entry === undefined
        ? []
        : [...waits, ...store.journal.decidedOf(TAKE_OTHER, 0, ASKED)].filter(
            (p) => argsOf(p.args)?.id === id && viewOf(p)?.entry === entry,
          );
    const list = all.filter((c) => {
      const key = keyOf(def, c.field);
      return !before.some((p) => {
        const said = argsOf(p.args)?.values ?? {};
        return key !== null && Object.hasOwn(said, key) && print(said[key]) === print(c.left);
      });
    });
    if (!list.length) continue;
    const fields: Record<string, Val> = {};
    const stays: Record<string, Val> = {};
    const kept: Record<string, string> = {};
    const open: string[] = [];
    for (const c of list) {
      const key = keyOf(def, c.field);
      if (key === null) continue;
      fields[key] = leaf(c.left as Json, as(c.label));
      stays[key] = leaf(c.kept as Json, as(stored.labels[c.field] ?? c.label));
      kept[key] = print(c.kept);
      if (closed && !c.label.noModel) open.push(key);
    }
    const values = {
      type: leaf(def.key, code),
      id: leaf(id, code),
      values: rec(fields, code),
      kept: leaf(kept, code),
      ...(open.length ? { open: leaf(open, code) } : {}),
    };
    const same = (p: { args: unknown; view: unknown }) => {
      // Two writes of a person's are two questions.
      if (entry !== undefined || viewOf(p)?.entry !== undefined) return false;
      const a = argsOf(p.args);
      return (
        !!a &&
        a.id === id &&
        JSON.stringify([a.kept, a.values]) === JSON.stringify([kept, plain(values.values)])
      );
    };
    const refused = store.journal
      .rejectedSince(now - ASKED_DAYS * MS_DAY, ASKED)
      .filter((p) => p.tool === TAKE_OTHER);
    if ([...waits, ...refused].some(same)) continue;
    for (const p of waits) {
      const a = argsOf(p.args);
      const from = viewOf(p);
      if (
        from?.who === who &&
        from.entry === entry &&
        a &&
        Object.keys(a.values).every((k) => k in fields)
      )
        store.journal.setProposal(p.id, "stale", now);
    }
    const hand = byHand(store);
    const shown = confirmView(
      TAKE_DEF,
      { type: values.type, id: values.id, values: values.values },
      hand,
    );
    // A field it emptied, which has no row there: said too, or an app that only paints these would not tell of it.
    for (const c of list) {
      const key = keyOf(def, c.field);
      if (key === null || (c.left ?? null) !== null) continue;
      const f = def.fields.find((x) => x.id === c.field);
      shown.rows.push({
        arg: `values.${key}`,
        role: "content",
        value: "",
        integrity: c.label.integrity,
        sources: c.label.sources.map((s) => s.kind),
        marks: [],
        ...(f && trusted(f.label) ? { name: f.name } : {}),
      });
    }
    const ran = run.get(who) ?? null;
    const name = ran ? nameOfRun(store, ran) : "";
    const clash: ClashView = {
      who,
      ...(name ? { name } : {}),
      ...(ran && store.journal.automationRun(ran) ? { run: ran } : {}),
      kept: confirmView(
        TAKE_DEF,
        { type: values.type, values: rec(stays, code) },
        hand,
      ).rows.filter((r) => r.arg !== "type"),
      ...(entry !== undefined ? { entry } : {}),
    };
    made.push(
      ask(
        store,
        TAKE_OTHER,
        values,
        { ...shown, title: TAKE_DEF.title, clash },
        list.flatMap((c) => c.label.sources.map((s) => `${s.kind}:${s.id}`)),
        now,
      ),
    );
  }
  if (made.length) told.get(store)?.();
  return made;
}

/** One question of these in the Bandeja, made by code. */
function ask(
  store: UserStore,
  tool: string,
  values: Record<string, Val>,
  view: unknown,
  sources: readonly string[],
  at: number,
): string {
  const run = randomUUID();
  const id = randomUUID();
  store.journal.startRun({ id: run, turn: null, origin: "clash", device: null, started: at });
  store.journal.addProposal({
    id,
    run,
    tool,
    args: { values, origins: [] },
    view,
    sources: [...new Set(sources)],
    created: at,
  });
  store.journal.finishRun(run, "proposed", null, at);
  return id;
}

/**
 * Asks whether what `device` deleted without network goes to the trash, somebody having changed it since (`by`), in the
 * caller's transaction. The same deletion (`entry`) asks once, whatever was answered.
 */
export function offerDrop(
  store: UserStore,
  id: string,
  drop: DropView,
  now: number = Date.now(),
): void {
  const stored = store.get(id);
  const def = stored ? store.schema().types[stored.entity.type] : undefined;
  if (!stored || !def) return;
  const asked = [
    ...store.journal.proposals("pending").filter((p) => p.tool === DROP_ANYWAY),
    ...store.journal.decidedOf(DROP_ANYWAY, 0, ASKED),
  ].some((p) => (p.view as { drop?: DropView } | null)?.drop?.entry === drop.entry);
  if (asked) return;
  const code = codeLabel("clashes");
  const l = closedRecords(store)(stored) ? closedLabel(code) : code;
  const values = { type: leaf(def.key, l), id: leaf(id, l) };
  const shown = confirmView(DROP_DEF, values, byHand(store));
  ask(store, DROP_ANYWAY, values, { ...shown, title: DROP_DEF.title, drop }, [], now);
  told.get(store)?.();
}

/** What the server gives the action (agent.ts `service`, "clashes"): the store and who writes, in the acceptance's run. */
export interface ClashesService {
  store: UserStore;
  meta: OpMeta;
}

const TAKE_DEF: ToolDef<"write"> = {
  name: TAKE_OTHER,
  icon: "Check",
  effect: "write",
  area: "data",
  service: "clashes",
  acceptedOnly: true,
  undo: ["run"],
  hide: ["kept", "open"],
  title: "Poner el otro valor",
  describe:
    "Put the value that did not stay when a person and an automation or an assistant wrote the same field at once: only the owner's acceptance of its proposal in the inbox calls it",
  args: {
    type: { role: "type", required: true, describe: "the record's collection" },
    id: { role: "entity", required: true, describe: "the record" },
    values: {
      role: "content",
      required: true,
      describe: "the values that did not stay, by field key",
    },
    kept: { role: "option", required: true, describe: "what each field held when it was proposed" },
    open: { role: "option", describe: "the fields to keep no mark of their own on" },
  },
  run(c, a) {
    const s = c.service as ClashesService | null | undefined;
    if (!s || typeof s !== "object" || !s.store) throw new ToolError("not-available");
    const { store, meta } = s;
    const said = argsOf({ values: a });
    const values = a.values;
    if (!said || values?.t !== "rec") throw new ToolError("bad-argument");
    const e = store.get(said.id);
    const def = e ? store.schema().types[e.entity.type] : undefined;
    if (!e || !def || e.entity.deleted !== undefined) throw new ToolError("stale");
    const writes: Writes = {};
    for (const [key, v] of Object.entries(values.fields)) {
      const f = key === TEXT ? null : def.fields.find((x) => x.key === key && !x.archived);
      // Changed again since, or its column gone: what was proposed is of another moment.
      const now = f ? e.entity.values[f.id] : f === null ? e.entity.body : undefined;
      if (f === undefined || print(now) !== said.kept[key]) throw new ToolError("stale");
      const { noModel, ...rest } = deepLabel(v);
      const l = noModel && !said.open.includes(key) ? { ...rest, noModel } : rest;
      writes[f ? f.id : BODY] = { value: plain(v), label: l };
    }
    try {
      return leaf(store.update(said.id, writes, meta).entity.version, codeLabel("clashes"));
    } catch (e) {
      // An option taken away since, a relation to what is now in the trash: it cannot be put any more.
      if (e instanceof StoreError && e.code !== "broken") throw new ToolError("stale");
      throw e;
    }
  },
};

const DROP_DEF: ToolDef<"write"> = {
  name: DROP_ANYWAY,
  icon: "Trash",
  effect: "write",
  area: "data",
  service: "clashes",
  acceptedOnly: true,
  undo: ["run"],
  title: "Borrar",
  describe:
    "Move to the trash a record a device deleted without network and somebody changed meanwhile: only the owner's acceptance of its proposal in the inbox calls it",
  args: {
    type: { role: "type", required: true, describe: "the record's collection" },
    id: { role: "entity", required: true, describe: "the record" },
  },
  run(c, a) {
    const s = c.service as ClashesService | null | undefined;
    if (!s || typeof s !== "object" || !s.store) throw new ToolError("not-available");
    const id = a.id ? String(plain(a.id)) : "";
    const e = s.store.get(id, { body: false });
    if (!e || e.entity.deleted !== undefined) throw new ToolError("stale");
    s.store.remove(id, s.meta);
    return leaf(true, codeLabel("clashes"));
  },
};

/** `records.take_other` and `records.drop_anyway`, added to a registry. */
export function withClashes(r: ToolRegistry): ToolRegistry {
  r.register(TAKE_DEF);
  r.register(DROP_DEF);
  return r;
}
