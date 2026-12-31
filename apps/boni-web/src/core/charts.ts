import { ApiError, type BoniApi, NotConfiguredError, OfflineError, TimeoutError } from "./api.ts";
import type { ChartData } from "./contract.ts";
import { formatLanguage } from "./format.ts";
import { readJson, type TextStore } from "./storage.ts";

/** What a chart card or widget shows: fresh data, the last saved data (offline), or nothing yet. */
export interface ChartState {
  data: ChartData | null;
  loading: boolean;
  /** The data comes from the device because the server could not be reached. */
  offline: boolean;
  /**
   * "timeout": the server took longer than its limit (task 175), said as that, not as offline. "gone": the chart was
   * deleted; "signed-out": the session is over; "collection_gone" and "column_gone": what it counts is. Of none is an
   * older copy shown.
   */
  error: "offline" | "timeout" | "not-configured" | "gone" | "signed-out" | string | null;
}

export const emptyState = (data: ChartData | null = null): ChartState => ({
  data,
  loading: true,
  offline: false,
  error: null,
});

/** What the server answers of a chart whose collection went, or a column or an option it names (D-178). */
const LOST = ["collection_gone", "column_gone"] as const;
export const isChartGone = (code: string | null): boolean =>
  (LOST as readonly (string | null)[]).includes(code);

/** What asking again does not change. */
const FINAL: ReadonlySet<string> = new Set(["gone", "signed-out", "not-configured", ...LOST]);

/** Same file names as the first client: chart-<id>.json, chart-<id>--<drill>.json. */
export const cacheName = (chartId: string, drill?: string | null) =>
  `chart-${chartId}${drill ? `--${drill}` : ""}.json`.replace(/[^A-Za-z0-9._-]/g, "_");

/**
 * Loads chart data and keeps the last answer on the device so cards and widgets show something without network.
 * Every card showing the same chart shares one request per refresh: a load asks for a `generation` (the refresh
 * tick); an answer of that generation or newer, younger than `maxAgeMs`, is reused, and concurrent loads of the
 * same chart wait for the one in flight.
 */
export class ChartRepository {
  private readonly api: () => BoniApi | null;
  private readonly store: TextStore;
  private readonly maxAgeMs: number;
  private readonly now: () => number;
  private fresh = new Map<string, { generation: number; at: number; state: ChartState }>();
  private inFlight = new Map<string, { generation: number; job: Promise<ChartState> }>();
  /** The answers kept on the device in this run, by file. */
  private written = new Set<string>();
  /** Goes up when the account leaves: what was asked for it is not kept when it comes. */
  private era = 0;
  /** Those whose last answer did not come, by file. */
  private missed = new Set<string>();
  /** How many requests were actually sent (for tests). */
  requests = 0;

  constructor(api: () => BoniApi | null, store: TextStore, maxAgeMs = 5 * 60_000, now = Date.now) {
    this.api = api;
    this.store = store;
    this.maxAgeMs = maxAgeMs;
    this.now = now;
  }

  cached(chartId: string, drill?: string | null) {
    return readJson<ChartData>(this.store, cacheName(chartId, drill));
  }

  async load(chartId: string, drill: string | null = null, generation = 0): Promise<ChartState> {
    const key = cacheName(chartId, drill);
    const f = this.fresh.get(key);
    if (f && f.generation >= generation && this.now() - f.at < this.maxAgeMs) return f.state;
    const running = this.inFlight.get(key);
    // One asked for before what changed may not have it.
    if (running && running.generation >= generation) return running.job;
    const job = this.fetch(chartId, drill, key).then((state) => {
      if (state.error && !FINAL.has(state.error)) this.missed.add(key);
      else this.missed.delete(key);
      if (
        state.data &&
        !state.offline &&
        !state.error &&
        (this.fresh.get(key)?.generation ?? 0) <= generation
      ) {
        this.fresh.set(key, { generation, at: this.now(), state });
      }
      return state;
    });
    this.inFlight.set(key, { generation, job });
    try {
      return await job;
    } finally {
      if (this.inFlight.get(key)?.job === job) this.inFlight.delete(key);
    }
  }

  /** Some chart's last answer did not come: asking again may bring it. */
  get behind(): boolean {
    return this.missed.size > 0;
  }

  /** The quiet ones on their way (`newer`), by file. */
  private asking = new Map<string, Promise<ChartState>>();
  /**
   * An answer newer than the one of version `have` (its rows changed elsewhere, task 279): the one another card already
   * got, or the server's, one request for every card of the chart. It fails when it does not come: what is shown stays.
   */
  async newer(chartId: string, drill: string | null, have: number): Promise<ChartState> {
    const key = cacheName(chartId, drill);
    const f = this.fresh.get(key);
    if (f && (f.state.data?.version ?? have) > have) return f.state;
    const running = this.asking.get(key);
    if (running) return running;
    const job = this.fetch(chartId, drill, key).then((state) => {
      // What it counts went: its last numbers do not stay as if they were today's.
      if (isChartGone(state.error)) return state;
      if (!state.data || state.offline || state.error) throw new Error(state.error ?? "no data");
      // A refresh went by meanwhile, and what it got is as new or newer.
      const now = this.fresh.get(key);
      if (now && now !== f && (now.state.data?.version ?? 0) >= (state.data.version ?? 0))
        return now.state;
      // Of the refresh there is: a later one asks again as ever.
      this.fresh.set(key, {
        generation: this.fresh.get(key)?.generation ?? 0,
        at: this.now(),
        state,
      });
      return state;
    });
    this.asking.set(key, job);
    try {
      return await job;
    } finally {
      this.asking.delete(key);
    }
  }

  private async fetch(chartId: string, drill: string | null, key: string): Promise<ChartState> {
    const api = this.api();
    const base = { loading: false, offline: false };
    if (!api) return { ...base, data: await this.cached(chartId, drill), error: "not-configured" };
    this.requests++;
    const { era } = this;
    try {
      const data = await api.chartData(chartId, drill, formatLanguage());
      if (era !== this.era) return { ...base, data: null, error: "signed-out" };
      this.written.add(key);
      await this.store.write(key, JSON.stringify(data));
      return { ...base, data, error: null };
    } catch (e) {
      const over = e instanceof ApiError && (e.status === 404 || e.status === 401);
      if (over) {
        // Deleted, or no longer this account's to see: its last numbers would look like today's.
        if (e.status === 404) await this.store.remove(key).catch(() => undefined);
        return { ...base, data: null, error: e.status === 404 ? "gone" : "signed-out" };
      }
      if (e instanceof ApiError && isChartGone(e.code)) {
        await this.store.remove(key).catch(() => undefined);
        return { ...base, data: null, error: e.code };
      }
      const data = await this.cached(chartId, drill);
      if (e instanceof TimeoutError) return { ...base, data, error: "timeout" };
      if (e instanceof OfflineError) return { ...base, data, offline: true, error: "offline" };
      if (e instanceof NotConfiguredError) return { ...base, data, error: "not-configured" };
      // 502 to 504: the network answered, and Boni's server behind it did not.
      if (e instanceof ApiError)
        return {
          ...base,
          data,
          offline: e.status > 501 && e.status < 505,
          error: e.message === e.code ? "failed" : e.message,
        };
      throw e;
    }
  }

  /** The account left: what the device keeps of its charts goes (`ids`: those it had). */
  async forgetAll(ids: readonly string[]) {
    this.era++;
    this.fresh.clear();
    this.missed.clear();
    const files = new Set([...this.written, ...ids.map((id) => cacheName(id))]);
    this.written.clear();
    await Promise.all([...files].map((f) => this.store.remove(f).catch(() => undefined)));
  }

  /** Forget fresh answers (the server changed, a chart was edited). */
  invalidate() {
    this.fresh.clear();
  }
}
