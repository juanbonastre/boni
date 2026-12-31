/**
 * The saved charts that count one of the user's collections (D-178, docs/clases.md §6, step 3e): those of Inicio, of a
 * page and of the widgets, side by side with the money's, which know what spending is (v1/service.ts). They are kept in
 * the user's own store, with his data; the money's stay where the first Boni's API keeps them.
 */
import { branch, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  type ChartGone,
  type ChartLang,
  type CollectionChart,
  chartGone,
  checkCollectionChart,
  collectionChartFields,
  collectionChartRows,
  computeCollectionChart,
} from "@boni/views";
import { recordUserRead } from "./audit.ts";
import { listedRows } from "./blocks.ts";
import { madeOf, recordsNamed, userTypes } from "./data.ts";
import { moneyIn } from "./money/places.ts";
import { type AnyChartSpec, isOfCollection, normalizeSpec } from "./v1/contract.ts";

const CHARTS = "ui/charts";

/** A chart that names a collection or a column that is no longer there. */
export class Gone extends Error {
  readonly what: ChartGone;
  constructor(what: ChartGone) {
    super(
      what === "collection"
        ? "La colección de esta gráfica ya no está"
        : "Falta una columna u opción que usa esta gráfica",
    );
    this.what = what;
  }
}

export interface PlacedChart {
  spec: AnyChartSpec;
  position: number;
}

export class AnyCharts {
  // No parameter properties: the server runs TypeScript with Node's type stripping (AGENTS.md).
  private store: UserStore;
  private when: { today: string; zone: string; now: number };
  constructor(store: UserStore, when: { today: string; zone: string; now: number }) {
    this.store = store;
    this.when = when;
  }

  // ----- what is kept -----
  list(): PlacedChart[] {
    return this.kept().charts;
  }
  /** Those kept, and apart the ones this server cannot read: a later one's, neither shown nor lost with a write. */
  private kept(): { charts: PlacedChart[]; unread: unknown[] } {
    const charts: PlacedChart[] = [];
    const unread: unknown[] = [];
    let kept: unknown;
    try {
      kept = JSON.parse(this.store.setting(CHARTS) ?? "[]");
    } catch {
      return { charts, unread };
    }
    for (const k of Array.isArray(kept) ? kept : []) {
      try {
        const spec = normalizeSpec(k.spec);
        if (!isOfCollection(spec)) throw new Error("of no collection");
        charts.push({ spec, position: Number(k.position) || 0 });
      } catch {
        unread.push(k);
      }
    }
    return { charts, unread };
  }
  private keep(charts: readonly PlacedChart[]): void {
    const all = [...charts, ...this.kept().unread];
    this.store.setSetting(CHARTS, all.length ? JSON.stringify(all) : null);
  }
  /** Kept in its place, or in the one it had. */
  put(spec: AnyChartSpec, position: number): void {
    const rest = this.list().filter((k) => k.spec.id !== spec.id);
    this.keep([...rest, { spec, position }]);
  }
  remove(id: string): PlacedChart | null {
    const all = this.list();
    const gone = all.find((k) => k.spec.id === id);
    if (gone) this.keep(all.filter((k) => k !== gone));
    return gone ?? null;
  }
  /** Each one's place among every chart, by its id. */
  order(places: ReadonlyMap<string, number>): void {
    const all = this.list();
    if (all.length)
      this.keep(all.map((k) => ({ ...k, position: places.get(k.spec.id) ?? k.position })));
  }

  // ----- what they count -----
  private types(): Record<string, TypeDef> {
    return Object.fromEntries(userTypes(this.store).map((t) => [t.id, t]));
  }
  /** `Gone` when it names what is no longer there, `SpecError` when it is badly put together. */
  check(spec: CollectionChart): void {
    const types = this.types();
    const gone = chartGone(spec, types);
    if (gone) throw new Gone(gone);
    checkCollectionChart(spec, types[spec.collection] as TypeDef);
  }

  /** A record's title, and the collections of those asked for. */
  private titles(read: Set<string>) {
    const { types } = this.store.schema();
    return (id: string) => {
      const e = this.store.get(id, { body: false })?.entity;
      if (!e) return null;
      read.add(e.type);
      return String(e.values[types[e.type]?.titleField ?? ""] ?? "");
    };
  }
  private rowsOf(spec: CollectionChart) {
    // A collection's numbers count her daughters' records too (docs/clases.md §2.3).
    return this.store.entities(spec.collection, { deep: true });
  }

  data(spec: CollectionChart, device: string, lang?: ChartLang) {
    this.check(spec);
    const { today, zone, now } = this.when;
    const types = this.types();
    const read = new Set([spec.collection, ...this.named(spec)]);
    const version = this.store.version();
    const rows = this.rowsOf(spec);
    const data = computeCollectionChart(spec, types, rows, {
      today,
      zone,
      titleOf: this.titles(read),
      ...(lang ? { lang } : {}),
    });
    recordUserRead(
      this.store,
      device,
      "data.blocks",
      spec.collection,
      rows.map((e) => e.id),
      false,
      now,
      collectionChartFields(spec, types),
    );
    return { data, made: madeOf(this.store, read, version) };
  }

  /** The rows it counts, or one of its points', the latest first. */
  rows(spec: CollectionChart, point: string | null, device: string) {
    this.check(spec);
    const { today, zone, now } = this.when;
    const types = this.types();
    const read = new Set([spec.collection, ...this.named(spec)]);
    const counted = collectionChartRows(spec, types, this.rowsOf(spec), { today, zone, point });
    const listed = listedRows(
      this.store,
      types[spec.collection] as TypeDef,
      counted.sort((a, b) => b.updated - a.updated),
      collectionChartFields(spec, types),
      { device, now },
    );
    return { ...listed, ...madeOf(this.store, read) };
  }

  /** The collections whose records it says by their titles. */
  private named(spec: CollectionChart): string[] {
    const fields = this.store.schema().types[spec.collection]?.fields ?? [];
    return [spec.x?.field, spec.split?.field].flatMap(
      (id) => fields.find((f) => f.id === id)?.relation?.target ?? [],
    );
  }
  version(): number {
    return this.store.version();
  }
  /** The collection of the money, whose own chart knows what spending is. */
  money(): string | null {
    return moneyIn(this.store).movements ?? null;
  }
  /** Whether something any of them counts has changed since that version of the store. */
  changedSince(version: number): boolean {
    const all = this.list();
    if (!all.length) return false;
    const schema = this.store.schema();
    const touched = this.store.touchedSince(version);
    return all.some(({ spec }) =>
      [spec.collection, ...this.named(spec)].some(
        (t) => !!schema.types[t] && branch(schema, t).some((x) => touched[x] !== undefined),
      ),
    );
  }

  /** The records one of its columns may name, by their titles; null when there is no such column. */
  options(type: string, field: string): { id: string; label: string }[] | null {
    const f = this.types()[type]?.fields.find((x) => x.id === field);
    return f?.relation && !f.archived && !f.hidden
      ? recordsNamed(this.store, f.relation.target)
      : null;
  }
}
