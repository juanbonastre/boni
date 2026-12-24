import { branch, type FieldDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import type { CategoryKind, Debt, Movement } from "@boni/views";
import { CATEGORIES, type MoneyReads, storeNotes, titleOf } from "../money/book.ts";
import { categoryRows } from "../money/collections.ts";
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
  people(): Person[];
  /** The other relations of a movement, in the collection's order; and the records one of them may name. */
  links?(): MoneyLink[];
  linked?(field: string): Person[];
  fingerprint(): string;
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
  private store: MoneyReads & Partial<Pick<UserStore, "stamp">>;
  constructor(store: MoneyReads & Partial<Pick<UserStore, "stamp">>) {
    this.store = store;
  }

  private typeOf(key: string): string | null {
    return Object.values(this.store.schema().types).find((t) => t.key === key)?.id ?? null;
  }

  /** What a list names, by name: a record by its title, anything else as it was written. */
  private named(v: unknown): string[] {
    const list = v === null || v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
    return list
      .map((x) => String(x).trim())
      .filter(Boolean)
      .map((x) => titleOf(this.store, x) || oldLink(x));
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

  movements(): Movement[] {
    const links = this.linkFields().filter((f) => f.name !== "related");
    return byDate(storeNotes(this.store)(MOVEMENTS))
      .map((n) =>
        parseMovement({
          ...n.fm,
          id: n.id,
          people: this.named(n.fm.people),
          invited: this.named(n.fm.invited),
          related: [
            ...new Set(
              [n.fm.related, ...links.map((f) => n.fm[f.name])].flatMap((v) => this.named(v)),
            ),
          ],
        }),
      )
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
    return new Map((categoryRows(this.store) ?? []).map((c) => [c.name, c.kind]));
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
   * Changes when a movement or a debt does (how many, and the latest change), asked every minute: counted by the
   * store without reading them (task 43: reading them all held the NAS up to 0.7 s).
   */
  fingerprint(): string {
    return [MOVEMENTS, DEBTS]
      .map((t) => {
        const s = this.store.stamp?.(t);
        return `${t}:${s?.count ?? 0}:${s?.updated ?? 0}`;
      })
      .join("|");
  }
}
