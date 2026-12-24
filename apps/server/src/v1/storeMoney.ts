import { branch, type FieldDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import type { CategoryKind, Debt, Movement } from "@boni/views";
import { madeOf } from "../data.ts";
import { CATEGORIES, type MoneyReads, storeNotes } from "../money/book.ts";
import { categoryKinds, categoryRows } from "../money/collections.ts";
import { type Person, parseDebt, parseMovement } from "./finanzas.ts";

/**
 * A relation the owner gave his movements beyond the money's own (a project, a trip): «Apuntar gasto» asks for it and
 * the charts filter by it (task 236, problem 307). Nothing here names one: they are what the collection has.
 */
export interface MoneyLink {
  /** The field's id. */
  id: string;
  /** The field's name, as the owner sees it. */
  name: string;
  many: boolean;
}

/** What the API v1 reads of an account's money (`StoreMoney`). */
export interface MoneySource {
  movements(): Movement[];
  debts(): Debt[];
  categories(): string[];
  /** What each category is (spending, income, neither), when the account keeps it (Categorías). */
  categoryKinds?(): Map<string, CategoryKind>;
  /** Changes when a category does; and the name now of each of `names` that a category had and none has any more. */
  categoriesStamp?(): string;
  renamedCategories?(names: readonly string[]): Map<string, string>;
  people(): Person[];
  /** The other relations of a movement, in the collection's order; and the records one of them may name. */
  links?(): MoneyLink[];
  linked?(field: string): Person[];
  /** The title of a record a movement names, by its id: null when there is none. */
  title?(id: string): string | null;
  fingerprint(): string;
  /** What its charts are made of, and at which version, for the app to ask one again only when that changes. */
  madeOf?(): { version: number; reads: string[] };
}

const MOVEMENTS = "t_movimiento";
const DEBTS = "t_deuda";
/** What the money itself keeps of a movement by name: the form has its own control for each, or none on purpose. */
const OWN_LINKS = new Set(
  "people invited settles category account merchant concept date time amount currency my_share status source created".split(
    " ",
  ),
);
/** By date and time, then title and id: lists that keep the first seen match read them always in this order. */
const byDate = <T extends { title: string; id: string; fm: Record<string, unknown> }>(l: T[]) => {
  const key = (n: T) => `${String(n.fm.date ?? "")} ${String(n.fm.time ?? "")}`;
  return [...l].sort((a, b) =>
    key(a) !== key(b)
      ? key(a) < key(b)
        ? -1
        : 1
      : a.title !== b.title
        ? a.title < b.title
          ? -1
          : 1
        : a.id < b.id
          ? -1
          : 1,
  );
};
const ENTITY = /^e_[0-9a-z]{26}$/;
const UNTITLED = "Sin título";
interface Named {
  name: string;
  id: string | null;
}
const names = (list: Named[]) => [...new Set(list.map((x) => x.name))];
const idsIn = (list: Named[]) => [...new Set(list.flatMap((x) => x.id ?? []))];
/** "[[name|alias]]" → "name": a value written before people were a relation, until the reshape converts it. */
const oldLink = (s: string) => /^\[\[([^\]|#]+)/.exec(s)?.[1]?.trim() ?? s;

/**
 * The money read from Boni itself (decided 2026-10-23: no more vault): each movement and debt from its properties
 * by name (`parseMovement`, `parseDebt`), named by its id; a movement's people by their names, so the charts
 * group and label them as people. Over the whole store, or over what the models may see of it (`MoneyReads`: a
 * chart pointed at on the screen, F9); only the whole store has a fingerprint.
 */
export class StoreMoney implements MoneySource {
  // No parameter properties: the server runs TypeScript with Node's type stripping (AGENTS.md).
  private store: MoneyReads & Partial<Pick<UserStore, "stamp" | "log">>;
  constructor(store: MoneyReads & Partial<Pick<UserStore, "stamp" | "log">>) {
    this.store = store;
  }

  private typeOf(key: string): string | null {
    return Object.values(this.store.schema().types).find((t) => t.key === key)?.id ?? null;
  }

  /**
   * A record's title: null when there is none by that id. One in the trash has it too, for the owner: what names it
   * goes on naming it. To the models it is not said.
   */
  title(id: string): string | null {
    const e = this.store.get(id, { body: false })?.entity;
    const def = e && this.store.schema().types[e.type];
    if (!e || !def || (e.deleted !== undefined && !this.store.stamp)) return null;
    return String(e.values[def.titleField] ?? "").trim() || UNTITLED;
  }

  /** What a list names: a record by its title, with its id, anything else as it was written. */
  private named(v: unknown): Named[] {
    const list = v === null || v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
    return list
      .map((x) => String(x).trim())
      .filter(Boolean)
      .flatMap((x): Named[] => {
        const title = this.title(x);
        if (title !== null) return [{ name: title, id: x }];
        // One deleted for good names nothing any more. Of what the models may see, it may be one kept from them.
        return this.store.stamp && ENTITY.test(x) ? [] : [{ name: oldLink(x), id: null }];
      });
  }

  /** The movements' relations to the owner's other collections; files are kept with a movement, not chosen in a form. */
  private linkFields(): FieldDef[] {
    const { types } = this.store.schema();
    return (types[MOVEMENTS]?.fields ?? []).filter((f) => {
      const to = f.type === "relation" ? types[f.relation?.target ?? ""] : undefined;
      return (
        !!to &&
        !f.archived &&
        !f.hidden &&
        !to.archived &&
        !to.system &&
        ![MOVEMENTS, DEBTS, CATEGORIES].includes(to.id) &&
        !OWN_LINKS.has(f.name) &&
        !OWN_LINKS.has(f.key) &&
        !to.fields.some((x) => x.type === "file" && !x.archived)
      );
    });
  }

  links(): MoneyLink[] {
    return this.linkFields().map((f) => ({
      id: f.id,
      name: f.name,
      many: f.relation?.many === true,
    }));
  }

  /** The records a movement's relation may name: its collection's and those of the collections inside it. */
  linked(field: string): Person[] {
    const target = this.linkFields().find((f) => f.id === field)?.relation?.target;
    if (!target) return [];
    const schema = this.store.schema();
    return branch(schema, target)
      .flatMap((type) => {
        const def = schema.types[type];
        if (!def) return [];
        return this.store.entities(type).map((e) => ({
          id: e.id,
          label: String(e.values[def.titleField] ?? "").trim(),
          hint: null,
        }));
      })
      .filter((x) => x.label)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }

  /**
   * Whether a payment is of a debt now in the trash, which the debts no longer list: a friend paying back all the
   * same, never a shop's refund (task 257).
   */
  private wasDebt(id: string): boolean {
    const e = this.store.get(id, { body: false })?.entity;
    return e?.deleted !== undefined && branch(this.store.schema(), DEBTS).includes(e.type);
  }

  movements(): Movement[] {
    const links = this.linkFields().filter((f) => f.name !== "related");
    return byDate(storeNotes(this.store)(MOVEMENTS))
      .map((n): Movement | null => {
        const people = this.named(n.fm.people);
        const invited = this.named(n.fm.invited);
        const related = [n.fm.related, ...links.map((f) => n.fm[f.name])].flatMap((v) =>
          this.named(v),
        );
        const m = parseMovement({
          ...n.fm,
          id: n.id,
          people: names(people),
          invited: names(invited),
          related: names(related),
        });
        return (
          m && {
            ...m,
            ...(m.settles && this.wasDebt(m.settles) ? { settles: "" } : {}),
            ids: { people: idsIn(people), invited: idsIn(invited), related: idsIn(related) },
          }
        );
      })
      .filter((m): m is Movement => m !== null);
  }

  debts(): Debt[] {
    return byDate(storeNotes(this.store)(DEBTS))
      .map((n) => parseDebt({ ...n.fm, id: n.id }))
      .filter((d): d is Debt & { date: string | null } => d !== null);
  }

  /** The rows of Categorías (none before the money has them). */
  categories(): string[] {
    return (categoryRows(this.store) ?? []).map((c) => c.name);
  }

  categoryKinds(): Map<string, CategoryKind> {
    return categoryKinds(this.store);
  }

  private stamps(types: readonly string[]): string {
    const schema = this.store.schema();
    return types
      .flatMap((t) => (schema.types[t] ? branch(schema, t) : []))
      .map((t) => {
        const s = this.store.stamp?.(t);
        return `${t}:${s?.count ?? 0}:${s?.updated ?? 0}`;
      })
      .join("|");
  }

  categoriesStamp(): string {
    return this.stamps([CATEGORIES]);
  }

  /** From each category's own history: only when a name is missing, so its few changes are read, never the log. */
  renamedCategories(names: readonly string[]): Map<string, string> {
    const { store } = this;
    if (!store.log) return new Map();
    const now = new Map<string, Set<string>>();
    for (const e of branch(store.schema(), CATEGORIES).flatMap((t) => store.entities(t)))
      for (const op of store.log({ target: e.id })) {
        const was = (op.before as { values?: Record<string, unknown> } | null)?.values?.f_nombre;
        const name = typeof was === "string" ? was.trim() : "";
        if (names.includes(name))
          now.set(name, (now.get(name) ?? new Set()).add(String(e.values.f_nombre ?? "").trim()));
      }
    // A name two of them had says neither.
    return new Map(
      [...now].flatMap(([was, is]) => {
        const [name] = is;
        return is.size === 1 && name ? [[was, name]] : [];
      }),
    );
  }

  people(): Person[] {
    const type = this.typeOf("persona");
    if (!type) return [];
    return storeNotes(this.store)(type)
      .filter((n) => n.title.trim())
      .map((n) => ({
        id: n.id,
        label: n.title.trim(),
        hint: typeof n.fm.summary === "string" && n.fm.summary ? n.fm.summary : null,
      }))
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }

  /**
   * Changes when a movement, a debt or a category does (how many, and the latest change), in the collections inside
   * theirs too, asked every minute: counted by the store without reading them (task 43: reading them all held the NAS up to 0.7 s).
   */
  fingerprint(): string {
    return this.stamps([MOVEMENTS, DEBTS, CATEGORIES]);
  }

  /** The same three, as `fingerprint`: a person's or a project's own record is not the money's (task 279). */
  madeOf() {
    return madeOf(this.store as UserStore, [MOVEMENTS, DEBTS, CATEGORIES]);
  }
}
