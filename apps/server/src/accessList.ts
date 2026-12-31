/**
 * Who reaches each collection and up to where (Ajustes → Privacidad, docs/datos.md §6.4, DT-20): the assistants, the
 * automations, the extensions and the mail's connection, each with what the owner let it do and what it can do now. What
 * the models see is not here: it is the collection's own level, beside this list, and every assistant's ceiling.
 */

import { typesCalled } from "@boni/agent";
import {
  AGENT_PARAMS,
  type Automation,
  abilities,
  BONI_ACTION_TYPE,
  BONI_PARAMS,
  BONI_TRIGGERS,
  chatPageOf,
  pageAbilitiesOf,
  parseAutomation,
  watchOf,
} from "@boni/automations";
import { ancestors, type TypeDef } from "@boni/entities";
import type { AccessKind } from "@boni/entities/shared";
import {
  CONNECTION,
  hiddenBy,
  LEVELS,
  type Level,
  least,
  PART_LEVELS,
  type Part,
  type PartLevel,
  partHolds,
  reaches,
  StoreError,
  seriesScope,
  type UserStore,
} from "@boni/store";
import { filterErrors } from "@boni/views";
import { boniOwn } from "./automations/boni.ts";
import { actorOfAutomation } from "./automations/calls.ts";
import { collectionNamed } from "./automations/collections.ts";
import { installed } from "./extensions.ts";
import { extensionActor } from "./functions.ts";
import { pageTypes } from "./pageChat.ts";
import { getPage } from "./pages.ts";

export interface Reached {
  actor: string;
  kind: AccessKind;
  /** Null for the mail: the app says it in its language. */
  name: string | null;
  /** What it does here by itself: an assistant, whatever it is asked; the rest, what they declare. */
  most: Level;
  /** What the owner chose; null while he has not, which is `most`. */
  set: Level | null;
  /** What it can do now: the least of its own, of the collections above this one and of what the models see. */
  level: Level;
  /** The levels below `most` he can choose. */
  options: Level[];
  /** The parts of this collection he limited for it (§6.6), and how many more it has from the collections above. */
  parts: (Pick<Part, "id" | "field" | "filter" | "level"> & {
    /** Its filter holds for every record, and why (`partHolds`). */
    all?: "unread" | "unseen";
  })[];
  above: number;
  /** The levels a part can have, and the fields that cannot be at «nada»: what a record is not itself without. */
  partOptions: PartLevel[];
  needs: string[];
}

/** An extension's functions save what the owner accepts already seen, so it has no «propone»; the mail only writes. */
const CHOICES: Record<AccessKind, readonly Level[]> = {
  assistant: LEVELS,
  automation: ["none", "read", "propose", "write"],
  extension: ["none", "read", "write"],
  connection: ["none", "write"],
};
const optionsOf = (kind: AccessKind, most: Level): Level[] =>
  CHOICES[kind].filter((l) => l !== most && reaches(most, l));

/** The same for a part. An extension's function has no «propone»; the mail writes a field, or a mail, or does not. */
const PART_CHOICES: Record<AccessKind, readonly PartLevel[]> = {
  assistant: PART_LEVELS,
  automation: PART_LEVELS,
  extension: ["none", "read"],
  connection: ["none"],
};
const partOptionsOf = (kind: AccessKind, most: Level): PartLevel[] =>
  PART_CHOICES[kind].filter((l) => l !== most && reaches(most, l));
/** What tells a mail already in from a new one. */
const MAIL_ID = "f_id_mensaje";

/** The actions that change nothing, of those that name a collection or a record. */
const READS: ReadonlySet<string> = new Set([
  "entities.query",
  "entities.get",
  "entities.origin",
  "entities.aggregate",
  "entities.search",
  "schema.describe",
  "pages.figures",
  "files.read",
]);
/** Which argument of an action says what it reaches: a collection, a record, a page or a function. */
const NAMES: ReadonlySet<string> = new Set(["type", "parent", "id", "page", "funcion", "row"]);

/**
 * What an «Acción de Boni» reaches: the collections its arguments name, by themselves, by a record, by a page's figures or
 * by what a function declares. One that comes from an expression may be any, and so may a search in no collection.
 */
function ofAction(store: UserStore, params: Record<string, unknown>): [string, Level][] {
  const action = String(params[BONI_PARAMS.action] ?? "");
  const rows = params[BONI_PARAMS.args];
  const args = new Map(
    (Array.isArray(rows) ? rows : []).map((r) => [String(r?.key), r?.value as unknown]),
  );
  const level: Level = READS.has(action) || action === "function.run" ? "read" : "propose";
  const types = Object.values(store.schema().types).filter(listed);
  const all = () => types.map((t): [string, Level] => [t.id, level]);
  if (action === "entities.search" && !args.has("type")) return all();
  return [...args].flatMap(([key, value]): [string, Level][] => {
    if (!NAMES.has(key)) return [];
    if (typeof value !== "string") return value === null || value === undefined ? [] : all();
    if (key === "type" || key === "parent")
      return typesCalled(types, value).map((t) => [t.id, level]);
    if (key === "page")
      return pageTypes(store, getPage(store, value)?.spec.blocks ?? []).map((id) => [id, "read"]);
    if (key === "funcion") {
      const [ext, name] = value.split("/");
      const fn = installed(store)
        .find((i) => i.manifest.id === ext)
        ?.manifest.functions?.find((f) => f.name === name);
      const idOf = (k: string) => types.filter((t) => t.key === k).map((t) => t.id);
      return [
        ...(fn?.reads ?? []).flatMap((r) => idOf(r.collection).map((id) => [id, "read"] as const)),
        ...(fn?.writes ?? []).flatMap((w) =>
          idOf(w.collection).map((id) => [id, "propose"] as const),
        ),
      ].map(([id, l]): [string, Level] => [id, l]);
    }
    const type = store.get(value, { body: false })?.entity.type;
    return type ? [[type, level]] : [];
  });
}

/**
 * The most an automation does in each collection, by its id, as its document says: what its steps read and write, what
 * starts it, what «Incluir relacionadas» brings and what the page it answers in shows it in figures.
 */
export function declared(store: UserStore, a: Automation, mailType: string | null) {
  const out = new Map<string, Level>();
  const types = store.schema().types;
  const byKey = new Map(Object.values(types).map((t) => [t.key, t]));
  const put = (id: string | null, level: Level) => {
    const was = id === null ? undefined : out.get(id);
    if (id !== null && types[id] && (!was || reaches(level, was))) out.set(id, level);
  };
  const add = (key: string, level: Level) => put(byKey.get(key)?.id ?? null, level);
  for (const x of abilities(a, { collectionNamed: collectionNamed(store) }))
    add(x.collection, x.action === "read" ? "read" : x.how === "asks" ? "propose" : "write");
  for (const s of a.steps) {
    const watch = watchOf(s);
    if (watch) add(watch.collection, "read");
    if (s.type === BONI_TRIGGERS.mail) put(mailType, "read");
    if (s.params.related === true && typeof s.params.collection === "string")
      for (const f of byKey.get(s.params.collection)?.fields ?? [])
        if (f.type === "relation" && !f.archived) put(f.relation?.target ?? null, "read");
  }
  for (const s of a.steps)
    if (s.type === BONI_ACTION_TYPE)
      for (const [id, level] of ofAction(store, s.params)) put(id, level);
  const page = chatPageOf(a);
  if (
    page &&
    a.steps.some((s) => pageAbilitiesOf(s.params[AGENT_PARAMS.page])?.includes("figures"))
  )
    for (const id of pageTypes(store, getPage(store, page)?.spec.blocks ?? [])) put(id, "read");
  return out;
}

interface Source {
  actor: string;
  kind: AccessKind;
  name: string | null;
  /** By the collection's id; every collection when it is one level. */
  most: Level | Map<string, Level>;
}

/** The automations as they run (the published version) and as they are being written (the draft), together. */
function automationsOf(store: UserStore, mailType: string | null): Source[] {
  const j = store.journal;
  return j.automations().flatMap((row) => {
    // Boni's own have their switch, and he sees what they do in their page.
    if (boniOwn(row.by)) return [];
    const docs = [
      row.published === null ? null : j.automationVersion(row.id, row.published)?.doc,
      j.automationDraft(row.id)?.doc,
    ];
    const most = new Map<string, Level>();
    for (const doc of docs) {
      if (!doc) continue;
      let a: Automation;
      try {
        a = parseAutomation(JSON.parse(doc));
      } catch {
        continue;
      }
      for (const [id, level] of declared(store, a, mailType)) {
        const was = most.get(id);
        if (!was || reaches(level, was)) most.set(id, level);
      }
    }
    return [
      { actor: actorOfAutomation(row.id), kind: "automation" as const, name: row.name, most },
    ];
  });
}

function extensionsOf(store: UserStore, idOf: (key: string) => string | undefined): Source[] {
  return installed(store).flatMap(({ manifest }) => {
    const most = new Map<string, Level>();
    for (const f of manifest.functions ?? []) {
      for (const r of f.reads) {
        const id = idOf(r.collection);
        if (id && !most.has(id)) most.set(id, "read");
      }
      for (const w of f.writes) {
        const id = idOf(w.collection);
        if (id) most.set(id, "write");
      }
    }
    const actor = extensionActor(manifest.id);
    return most.size ? [{ actor, kind: "extension" as const, name: manifest.name, most }] : [];
  });
}

/** What the server knows beside the store. */
export interface Around {
  /** The devices that can still ask in the account's name; null when it is not known, and none is left out. */
  devices: ReadonlySet<string> | null;
  /** The collection the account's mailbox writes in. */
  mailType: string | null;
}

function sourcesOf(store: UserStore, around: Around): Source[] {
  const types = Object.values(store.schema().types);
  const byKey = new Map(types.map((t) => [t.key, t.id]));
  const idOf = (key: string) => byKey.get(key);
  const set = new Set([...store.access.grants(), ...store.access.parts()].map((g) => g.actor));
  const assistants = store.access
    .actors()
    .filter((a) => a.kind === "assistant" && a.id.startsWith("mcp:"))
    // One whose access was taken away has nothing to be given, unless something was chosen for it.
    .filter((a) => !around.devices || around.devices.has(a.id.slice(4)) || set.has(a.id))
    .map((a) => ({
      actor: a.id,
      kind: "assistant" as const,
      name: a.name ?? a.id.slice(4),
      most: "admin" as const,
    }));
  return [
    ...assistants.sort((a, b) => a.name.localeCompare(b.name, "es")),
    ...automationsOf(store, around.mailType).sort((a, b) =>
      (a.name ?? "").localeCompare(b.name ?? "", "es"),
    ),
    ...extensionsOf(store, idOf),
    ...(around.mailType
      ? [
          {
            actor: CONNECTION,
            kind: "connection" as const,
            name: null,
            most: new Map<string, Level>([[around.mailType, "write"]]),
          },
        ]
      : []),
  ];
}

const listed = (t: TypeDef) => !t.system && !t.archived;

/** The list of each of his collections, by its id. */
export function accessList(
  store: UserStore,
  around: Around,
  /** Whether it is his own device that asks: one he lent is not told what Boni records of him. */
  personal = true,
): { id: string; actors: Reached[] }[] {
  const sources = sourcesOf(store, around);
  // A collection the models do not see is given to no extension either (E5), whatever was chosen for it.
  const models = store.aiAccess();
  const shut = (type: string) => models[type] === "restricted" || models[type] === "private";
  const rows = new Map(store.access.grants().map((g) => [`${g.type} ${g.actor}`, g.level]));
  const parts = store.access.parts();
  const schema = store.schema();
  // What Boni records by itself (docs/datos.md DT-20, D5): only an assistant can ask for it, and it is only read.
  const series = (personal ? store.observations.series() : []).map((s) => {
    const id = seriesScope(s.id);
    return {
      id,
      actors: sources
        .filter((x) => x.kind === "assistant")
        .map((x) => ({
          actor: x.actor,
          kind: x.kind,
          name: x.name,
          most: "read" as const,
          set: rows.get(`${id} ${x.actor}`) ?? null,
          level: reaches(store.access.level([x.actor], id), "read")
            ? ("read" as const)
            : ("none" as const),
          options: ["none" as const],
          // Seen whole or not at all.
          parts: [],
          above: 0,
          partOptions: [],
          needs: [],
        })),
    };
  });
  const types = Object.values(schema.types)
    .filter(listed)
    .map((t) => ({
      id: t.id,
      actors: sources.flatMap((s) => {
        const set = rows.get(`${t.id} ${s.actor}`) ?? null;
        const most = typeof s.most === "string" ? s.most : s.most.get(t.id);
        const its = parts.filter((p) => p.actor === s.actor);
        const here = its.filter((p) => p.type === t.id);
        // One he limited here stays in sight when it no longer asks for this collection.
        if (!most && !set && !here.length) return [];
        const top = most ?? "write";
        return [
          {
            actor: s.actor,
            kind: s.kind,
            name: s.name,
            most: top,
            set,
            level:
              s.kind === "extension" && shut(t.id)
                ? ("none" as const)
                : least(top, store.access.level([s.actor], t.id)),
            options: optionsOf(s.kind, top),
            parts: here.map((p) => {
              const { id, field, filter, level } = p;
              const holds = field === null && partHolds(p, t, hiddenBy(its, schema, t.id));
              return {
                id,
                field,
                filter,
                level,
                ...(holds && holds !== "match" ? { all: holds } : {}),
              };
            }),
            above: its.filter((p) => ancestors(schema, t.id).includes(p.type)).length,
            partOptions: partOptionsOf(s.kind, top),
            needs: [t.titleField, ...(s.kind === "connection" ? [MAIL_ID] : [])],
          },
        ];
      }),
    }));
  return [...types, ...series];
}

/**
 * He chooses what one of them can do in a collection (from a personal device); `level` null leaves it as it came. With
 * `part`, in a part of it: a field or the records a filter matches, new or (`id`) one there is, which alone with a level
 * stays the same part; `level` null takes it away.
 */
export function setAccess(
  store: UserStore,
  type: string,
  body: Record<string, unknown>,
  device: string,
  around: Around,
): { id: string; actors: Reached[] } | { status: number; error: string } {
  if (body.part !== undefined) return setPart(store, type, body, device, around);
  const { actor, level } = body;
  const bad = { status: 400, error: "bad-level" };
  if (level !== null && !(LEVELS as readonly unknown[]).includes(level)) return bad;
  const at = () => accessList(store, around).find((x) => x.id === type);
  const row = at()?.actors.find((x) => x.actor === actor);
  if (!row) return { status: 404, error: "not-found" };
  if (level !== null && !row.options.includes(level as Level) && level !== row.most) return bad;
  try {
    store.access.setGrant(
      row.actor,
      type,
      level === row.most ? null : (level as Level | null),
      `user:${device}`,
    );
  } catch (e) {
    if (e instanceof StoreError && e.code === "not-found") return { status: 404, error: e.code };
    throw e;
  }
  return at() as { id: string; actors: Reached[] };
}

function setPart(
  store: UserStore,
  type: string,
  { actor, part }: Record<string, unknown>,
  device: string,
  around: Around,
): { id: string; actors: Reached[] } | { status: number; error: string } {
  const bad = (error: string) => ({ status: 400, error });
  const missing = { status: 404, error: "not-found" };
  if (typeof part !== "object" || part === null || Array.isArray(part)) return bad("bad-part");
  const p = part as Record<string, unknown>;
  const byField = typeof p.field === "string";
  const byFilter = Array.isArray(p.filter);
  if (byField && byFilter) return bad("bad-part");
  if (typeof p.id !== "string" && (p.level === null || byField === byFilter))
    return bad("bad-part");
  const level = PART_LEVELS.find((l) => l === p.level);
  if (p.level !== null && !level) return bad("bad-level");
  if (level && byFilter && filterErrors(p.filter as unknown[]).length) return bad("bad-filter");
  const at = () => accessList(store, around).find((x) => x.id === type);
  const row = at()?.actors.find((x) => x.actor === actor);
  if (!row) return missing;
  const was = store.access.parts().find((x) => x.id === p.id);
  if (p.id !== undefined && !row.parts.some((x) => x.id === p.id)) return missing;
  if (!level) {
    store.access.removePart(p.id as string);
    return at() as { id: string; actors: Reached[] };
  }
  if (!row.partOptions.includes(level)) return bad("bad-level");
  const about = {
    ...(typeof p.id === "string" ? { id: p.id } : {}),
    actor: row.actor,
    type,
    level,
  };
  const field = byField ? (p.field as string) : byFilter ? null : (was?.field ?? null);
  if (field && level === "none" && row.needs.includes(field)) return bad("bad-field");
  try {
    store.access.setPart(
      field !== null
        ? { ...about, field }
        : byFilter
          ? { ...about, filter: p.filter as unknown[] }
          : { ...about, filter: was?.filter ?? [], kinds: was?.kinds },
      `user:${device}`,
    );
  } catch (e) {
    if (e instanceof StoreError && e.code !== "broken")
      return bad(field !== null ? "bad-field" : "bad-filter");
    throw e;
  }
  return at() as { id: string; actors: Reached[] };
}
