import { branch, type FieldDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { accountName, type CategoryKind, type Debt, fold, type Movement } from "@boni/views";
import { madeOf } from "../data.ts";
import { categoryNameField, type MoneyReads, moneyNotes, storeNotes } from "../money/book.ts";
import { categoryKinds, categoryRows, kindsSaid } from "../money/collections.ts";
import { type MoneyPlaces, moneyColumn, moneyIn } from "../money/places.ts";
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

/** What «Apuntar gasto» asks for, by the columns the collection it writes in has. */
export interface MoneyAsks {
  /** The accounts to choose from; null when it has no column for one. */
  accounts: { value: string; label: string }[] | null;
  /** Whether another account than those is taken too: the column is a text, where they are the ones written before. */
  anyAccount: boolean;
  /** Whether it has a column for the category, with some to choose from. */
  category: boolean;
  merchant: boolean;
  people: boolean;
  /** Whether part of it may be others': a column for his share, and one for whom he invited. */
  share: boolean;
  invited: boolean;
}

/** What the API v1 reads of an account's money (`StoreMoney`). */
export interface MoneySource {
  movements(): Movement[];
  debts(): Debt[];
  categories(): string[];
  /** What each category is (spending, income, neither), when the account keeps it (Categorías). */
  categoryKinds?(): Map<string, CategoryKind>;
  /** Whether the categories say what is spending: where they do not, the sign does. */
  kindsSaid?(): boolean;
  /** What the form asks for; all of it when it is not said. */
  asks?(): MoneyAsks;
  /** Changes when a category does; and the name now of each of `names` that a category had and none has any more. */
  categoriesStamp?(): string;
  renamedCategories?(names: readonly string[]): Map<string, string>;
  /** The same of groups («comida» of «comida/cafe») none of whose categories is called so now, but some in the trash. */
  renamedGroups?(groups: readonly string[]): Map<string, string>;
  people(): Person[];
  /** The other relations of a movement, in the collection's order; and the records one of them may name. */
  links?(): MoneyLink[];
  linked?(field: string): Person[];
  /** The title of a record a movement names, by its id: null when there is none. */
  title?(id: string): string | null;
  fingerprint(): string;
  /** The store's last change of anything: while it is the same, so is the fingerprint. */
  version?(): number | undefined;
  /** What its charts are made of, and at which version, for the app to ask one again only when that changes. */
  madeOf?(): { version: number; reads: string[] };
}

/** An account no bank has: money in hand. */
const CASH = "efectivo";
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
/** Whether a category is that group or one of its own, as the charts read it. */
export const inGroup = (name: string, group: string) =>
  fold(name) === fold(group) || fold(name).startsWith(`${fold(group)}/`);
const ENTITY = /^e_[0-9a-z]{26}$/;
const UNTITLED = "Sin título";
const MOST_ACCOUNTS = 20;
interface Named {
  name: string;
  id: string | null;
}
const names = (list: Named[]) => [...new Set(list.map((x) => x.name))];
const idsIn = (list: Named[]) => [...new Set(list.flatMap((x) => x.id ?? []))];
/** "[[name|alias]]" → "name": a value written before people were a relation. */
const oldLink = (s: string) => /^\[\[([^\]|#]+)/.exec(s)?.[1]?.trim() ?? s;

/**
 * The money read from Boni itself (decided 2026-10-23: no more vault): each movement and debt from its properties
 * by name (`parseMovement`, `parseDebt`), named by its id; a movement's people by their names, so the charts
 * group and label them as people. Over the whole store, or over what the models may see of it (`MoneyReads`: a
 * chart pointed at on the screen, F9); only the whole store has a fingerprint.
 */
export class StoreMoney implements MoneySource {
  // No parameter properties: the server runs TypeScript with Node's type stripping (AGENTS.md).
  private store: MoneyReads & Partial<Pick<UserStore, "stamp" | "log" | "version">>;
  constructor(store: MoneyReads & Partial<Pick<UserStore, "stamp" | "log" | "version">>) {
    this.store = store;
  }

  private get places(): MoneyPlaces {
    return moneyIn(this.store);
  }
  /** The movements, the debts and the categories: the collections its numbers are made of. */
  private get made(): string[] {
    const { movements, debts, categories } = this.places;
    return [movements, debts, categories].filter((t): t is string => t !== null);
  }
  private column(name: string): FieldDef | undefined {
    const { movements } = this.places;
    return movements ? moneyColumn(this.store.schema(), movements, name) : undefined;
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
    const { movements, made } = { movements: this.places.movements, made: this.made };
    return (types[movements ?? ""]?.fields ?? []).filter((f) => {
      const to = f.type === "relation" ? types[f.relation?.target ?? ""] : undefined;
      return (
        !!to &&
        !f.archived &&
        !f.hidden &&
        !to.archived &&
        !to.system &&
        !made.includes(to.id) &&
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
    return (
      e?.deleted !== undefined &&
      branch(this.store.schema(), this.places.debts ?? "").includes(e.type)
    );
  }

  movements(): Movement[] {
    const links = this.linkFields().filter((f) => f.name !== "related");
    return byDate(moneyNotes(this.store).movements())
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
    return byDate(moneyNotes(this.store).debts())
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

  kindsSaid(): boolean {
    return kindsSaid(this.store);
  }

  asks(): MoneyAsks {
    const account = this.column("account");
    const relates = (name: string) => this.column(name)?.type === "relation";
    const category = this.column("category");
    const list = account?.type === "select";
    return {
      accounts: !account
        ? null
        : list
          ? (account.options ?? []).map((o) => ({ value: o.name, label: accountName(o.name) }))
          : this.accountsUsed().map((value) => ({ value, label: accountName(value) })),
      anyAccount: !list,
      category:
        !!category &&
        ((categoryRows(this.store)?.length ?? 0) > 0 ||
          // With the categories of the first Boni still to come, it says that it has none to choose from.
          category.type === "text"),
      merchant: !!this.column("merchant"),
      people: relates("people"),
      share: relates("people") && !!this.column("my_share"),
      invited: relates("invited"),
    };
  }

  /** The accounts his movements name, the most used first, after the money in hand. */
  private accountsUsed(): string[] {
    const count = new Map<string, number>();
    for (const n of moneyNotes(this.store).movements()) {
      const name = String(n.fm.account ?? "").trim();
      if (name) count.set(name, (count.get(name) ?? 0) + 1);
    }
    count.delete(CASH);
    return [
      CASH,
      ...[...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([x]) => x),
    ].slice(0, MOST_ACCOUNTS);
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

  private get categoryTypes(): string[] {
    const { categories } = this.places;
    return categories ? [categories] : [];
  }

  categoriesStamp(): string {
    return this.stamps(this.categoryTypes);
  }

  /** From each category's own history: only when a name is missing, so its few changes are read, never the log. */
  renamedCategories(names: readonly string[]): Map<string, string> {
    const { store } = this;
    if (!store.log) return new Map();
    const now = new Map<string, Set<string>>();
    for (const e of this.categoryTypes
      .flatMap((t) => branch(store.schema(), t))
      .flatMap((t) => store.entities(t)))
      for (const op of store.log({ target: e.id })) {
        const was = (op.before as { values?: Record<string, unknown> } | null)?.values?.[
          categoryNameField(store.schema(), e.type)
        ];
        const name = typeof was === "string" ? was.trim() : "";
        if (names.includes(name))
          now.set(
            name,
            (now.get(name) ?? new Set()).add(
              String(e.values[categoryNameField(store.schema(), e.type)] ?? "").trim(),
            ),
          );
      }
    // A name two of them had says neither.
    return new Map(
      [...now].flatMap(([was, is]) => {
        const [name] = is;
        return is.size === 1 && name ? [[was, name]] : [];
      }),
    );
  }

  /**
   * Where each group's categories went, when all went to the same new one (task 277). One that joined a group that was
   * there already changed its group, and says nothing of the others: a chart never becomes the one of another group. One
   * in the trash keeps its group's old name: those that had left before it came had nothing to do with that group, which
   * is another's by the same name.
   */
  renamedGroups(groups: readonly string[]): Map<string, string> {
    const { store } = this;
    const out = new Map<string, string>();
    if (!store.log || !groups.length) return out;
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const all = this.categoryTypes
      .flatMap((t) => branch(store.schema(), t))
      .flatMap((t) => store.list(t, { includeDeleted: true, body: false }))
      .map(({ entity: e }) => {
        const ops = store.log?.({ target: e.id }) ?? [];
        const named = categoryNameField(store.schema(), e.type);
        // Each name it had, and the operation that took it away.
        const had = ops.flatMap((op) => {
          const was = text(
            (op.before as { values?: Record<string, unknown> } | null)?.values?.[named],
          );
          return was ? [{ name: was, seq: op.seq }] : [];
        });
        const since = Math.max(ops[0]?.seq ?? 0, ...had.map((x) => x.seq));
        const name = text(e.values[named]);
        const first = ops[0]?.seq ?? 0;
        /** What it was called when that operation came; nothing before it was made. */
        const at = (seq: number) =>
          first < seq ? (had.find((x) => x.seq > seq)?.name ?? name) : "";
        return { name, gone: e.deleted !== undefined, had, since, at };
      });
    for (const group of groups) {
      const under = (name: string) => inGroup(name, group);
      const stayed = all.filter((c) => under(c.name));
      if (stayed.some((c) => !c.gone)) continue;
      const since = Math.max(0, ...stayed.map((c) => c.since));
      const to = new Set<string>();
      const itself = new Set<string>();
      for (const c of all.filter((x) => !x.gone && x.name)) {
        const left = c.had.filter((x) => x.seq > since && under(x.name)).at(-1);
        if (!left) continue;
        const rest = left.name.slice(group.length);
        // Its own name changed too: a whole group's new one is the start of it; of one inside another, it is not known.
        const now = !rest
          ? c.name
          : c.name.endsWith(rest)
            ? c.name.slice(0, -rest.length)
            : group.includes("/")
              ? ""
              : (c.name.split("/")[0] ?? "");
        // Another's group already when it came: one that was in it and had not left this one.
        const joined = all.some(
          (x) =>
            !x.gone && now && inGroup(x.at(left.seq), now) && !x.had.some((y) => under(y.name)),
        );
        if (!joined) (rest ? to : itself).add(now);
      }
      const [name] = to.size ? to : itself;
      const agree = to.size ? to.size === 1 : itself.size === 1;
      if (name && agree && [...itself].every((x) => inGroup(x, name))) out.set(group, name);
    }
    return out;
  }

  people(): Person[] {
    const f = this.column("people");
    const type = (f?.type === "relation" && f.relation?.target) || this.typeOf("persona");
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
   * theirs too, asked after each change of the store: counted by the store without reading them (task 43: reading them all held the NAS up to 0.7 s).
   */
  fingerprint(): string {
    return this.stamps(this.made);
  }

  version(): number | undefined {
    return this.store.version?.();
  }

  /** The same three, as `fingerprint`: a person's or a project's own record is not the money's (task 279). */
  madeOf() {
    return madeOf(this.store as UserStore, this.made);
  }
}
