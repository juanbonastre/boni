import type { DataRow } from "./agent.ts";
import {
  type ActionRequest,
  type ActionResult,
  type ChartCatalog,
  type ChartData,
  type ChartSpec,
  type Option,
  parseScreen,
  parseShortcut,
  parseSpec,
  type Screen,
  type Shortcut,
  type Widget,
} from "./contract.ts";
import type { QueuedAction } from "./queue.ts";

/** A chart's rows: their collection, those listed (the latest), how many they are and the titles they name. */
export interface ChartRows {
  type: string;
  rows: DataRow[];
  total: number;
  titles: Record<string, string>;
  /** What they were made of, as a chart's. */
  version?: number;
  reads?: string[];
}
/** What the server says of a chart it deleted; sent back as it came to have it again. */
export type DeletedChart = Record<string, unknown>;

/** The server answered with an error (bad token, not found, data source down...). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The server's whole answer, parsed (a `409` that says where something is used, AU-233). */
  readonly body: unknown;
  constructor(status: number, code: string, message: string, body: unknown = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** The server could not be reached at all (no network, laptop outside the tailnet, NAS off). */
export class OfflineError extends Error {}

/**
 * The server took the whole of a request's limit and the app cut it (task 175): it is reachable but slow. An
 * `OfflineError` still, so what falls back to the device (the offline queue, the last answers) goes on doing so;
 * `seconds` is the limit, for the words that say it.
 */
export class TimeoutError extends OfflineError {
  readonly seconds: number;
  constructor(seconds: number) {
    super(`timeout ${seconds}s`);
    this.seconds = seconds;
  }
}

/**
 * The server was not reached and what was asked for is not in this device's copy (docs/datos.md DT-46): never taken for
 * «there is none». `types`: the collections it is of, by their names, when they are what is missing.
 */
export class NotHereError extends OfflineError {
  readonly types: readonly string[];
  constructor(types: readonly string[]) {
    super("not on this device");
    this.types = types;
  }
}

/** What a request that did not reach an answer throws: cut at its limit (`timedOut`, its seconds) or offline. */
export const offlineError = (r: {
  message: string;
  timedOut?: number;
  notHere?: string[];
}): OfflineError =>
  r.notHere
    ? new NotHereError(r.notHere)
    : r.timedOut
      ? new TimeoutError(r.timedOut)
      : new OfflineError(r.message);

/** What a request is told when the server turns out to be out of reach while it waits (core/reach.ts `waits`). */
export const GIVEN_UP = "connection abort: the server is out of reach";
/** The connection went with the request on its way, in the words of Chromium's network and of Android's sockets. */
const CUT_ON_ITS_WAY =
  /ERR_(CONNECTION_(RESET|CLOSED|ABORTED|TIMED_OUT)|EMPTY_RESPONSE|NETWORK_CHANGED|NETWORK_IO_SUSPENDED|HTTP2|QUIC|INCOMPLETE|CONTENT_LENGTH|SOCKET_NOT)|connection reset|connection abort|unexpected end of stream|socket (is )?closed|broken pipe/i;
/** It never got to connect, whatever ended the try (Android's «failed to connect to …: ECONNABORTED»). */
const NEVER_CONNECTED = /fail(ed)? to connect|connect failed/i;
/** That, of a request's `message`: however long it took, the server did not have it. */
export const neverConnected = (message: string) => NEVER_CONNECTED.test(message);

/**
 * Whether a request that got no answer may be at the server all the same: cut at its limit, or its connection lost
 * once it was open (task 343: an expense so was said undone with no network, and counted). A browser says only
 * «Failed to fetch», which is taken as never sent, as with no network.
 */
export const mayHaveArrived = (e: unknown): boolean =>
  e instanceof TimeoutError ||
  (e instanceof OfflineError && CUT_ON_ITS_WAY.test(e.message) && !NEVER_CONNECTED.test(e.message));

/** No server configured yet. */
export class NotConfiguredError extends Error {}

/** One HTTP exchange with the server; `path` is relative to the server ("api/v1/..."). */
export interface Transport {
  request(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<TransportAnswer>;
}

export type TransportAnswer =
  /** `json`: already read, when it did not come as text (this device's copy, docs/datos.md §11.5). */
  | { ok: true; status: number; body: string; json?: unknown }
  /** `notHere`: the server was not reached, and it is not in this device's copy: the collections it is of. */
  | { ok: false; offline: true; message: string; timedOut?: number; notHere?: string[] }
  | { ok: false; offline: false; notConfigured: true };

const q = (params: Record<string, string | number | undefined>) => {
  const s = Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
  return s ? `?${s}` : "";
};

/** API v1 client. Errors: `OfflineError`, `ApiError`, `NotConfiguredError`. */
export class BoniApi {
  private readonly transport: Transport;
  constructor(transport: Transport) {
    this.transport = transport;
  }

  private async call<V>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<V> {
    const r = await this.transport.request(method, `api/v1/${path}`, body);
    if (!r.ok) {
      if (r.offline) throw offlineError(r);
      throw new NotConfiguredError("not configured");
    }
    if (r.status < 200 || r.status >= 300) {
      let code = `http_${r.status}`;
      let message = "";
      try {
        const e = JSON.parse(r.body)?.error;
        if (e?.code) code = String(e.code);
        if (e?.message) message = String(e.message);
      } catch {
        // Not the server's own answer (a proxy's page): nothing of it is for a person.
      }
      throw new ApiError(r.status, code, message || code);
    }
    try {
      return (r.body ? JSON.parse(r.body) : null) as V;
    } catch {
      throw new ApiError(0, "bad-answer", "bad-answer");
    }
  }

  home = async (): Promise<Screen> => parseScreen(await this.call("GET", "home"));
  screen = async (id: string): Promise<Screen> =>
    parseScreen(await this.call("GET", `screens/${encodeURIComponent(id)}`));
  charts = async (): Promise<ChartSpec[]> =>
    ((await this.call<{ charts: unknown[] }>("GET", "charts")).charts ?? []).map(parseSpec);
  /** `lang`: of the months and of what the server words; Spanish when not said. */
  chartData = (id: string, drill?: string | null, lang?: string) =>
    this.call<ChartData>(
      "GET",
      `charts/${encodeURIComponent(id)}/data${q({ drill: drill ?? undefined, lang: lang === "en" ? lang : undefined })}`,
    );
  /** The movements one point of a chart's detail counts, as the collection's table shows them. */
  chartRows = (id: string, drill: string | null, point: string) =>
    this.call<ChartRows>(
      "GET",
      `charts/${encodeURIComponent(id)}/rows${q({ drill: drill ?? undefined, point })}`,
    );
  catalog = () => this.call<ChartCatalog>("GET", "charts/catalog");
  createChart = async (spec: ChartSpec) => parseSpec(await this.call("POST", "charts", spec));
  updateChart = async (spec: ChartSpec) =>
    parseSpec(await this.call("PUT", `charts/${encodeURIComponent(spec.id)}`, spec));
  /** Deletes a chart; what comes back puts it where it was (`restoreChart`). */
  deleteChart = (id: string) =>
    this.call<DeletedChart | null>("DELETE", `charts/${encodeURIComponent(id)}`);
  restoreChart = (gone: DeletedChart) => this.call("POST", "charts/restore", gone);
  orderCharts = async (ids: string[]) =>
    ((await this.call<{ charts: unknown[] }>("PUT", "charts/order", { ids })).charts ?? []).map(
      parseSpec,
    );
  preview = (spec: ChartSpec, drill?: string | null, lang?: string) =>
    this.call<ChartData>("POST", "charts/preview", {
      spec,
      drill: drill ?? null,
      ...(lang === "en" ? { lang } : {}),
    });
  widgets = async () => (await this.call<{ widgets: Widget[] }>("GET", "widgets")).widgets ?? [];
  addWidget = (chartId: string, size: string) =>
    this.call<Widget>("POST", "widgets", { chart_id: chartId, size });
  updateWidget = (id: string, chartId: string, size: string) =>
    this.call<Widget>("PUT", `widgets/${encodeURIComponent(id)}`, { chart_id: chartId, size });
  deleteWidget = (id: string) => this.call<null>("DELETE", `widgets/${encodeURIComponent(id)}`);
  shortcuts = async (): Promise<Shortcut[]> =>
    ((await this.call<{ shortcuts: unknown[] }>("GET", "shortcuts")).shortcuts ?? []).map(
      parseShortcut,
    );
  createShortcut = async (s: Shortcut) =>
    parseShortcut(await this.call("POST", "shortcuts", { ...s, id: "" }));
  updateShortcut = async (s: Shortcut) =>
    parseShortcut(await this.call("PUT", `shortcuts/${encodeURIComponent(s.id)}`, s));
  deleteShortcut = (id: string) => this.call<null>("DELETE", `shortcuts/${encodeURIComponent(id)}`);
  orderShortcuts = async (ids: string[]) =>
    (
      (await this.call<{ shortcuts: unknown[] }>("PUT", "shortcuts/order", { ids })).shortcuts ?? []
    ).map(parseShortcut);
  options = async (source: string, query = "", limit = 50) =>
    (
      await this.call<{ options: Option[] }>(
        "GET",
        `options/${encodeURIComponent(source)}${q({ q: query, limit })}`,
      )
    ).options ?? [];
  action = (request: ActionRequest) => this.call<ActionResult>("POST", "actions", request);
  /**
   * The captures the server said it kept and refused since, with why; none from a server before task 332. Once this
   * device has them, `letGo` takes each from there.
   */
  refused = async (): Promise<QueuedAction[]> =>
    (await this.call<{ refused?: QueuedAction[] }>("GET", "actions/refused")).refused ?? [];
  /** One refused, taken by this device: never the same one corrected and saved since. */
  letGo = (clientId: string) =>
    this.call<ActionResult>("DELETE", `actions/${encodeURIComponent(clientId)}?refused=1`);
  /** Takes a capture just saved out again (its notice's Undo; the same device, minutes after). */
  undoAction = (clientId: string) =>
    this.call<ActionResult>("DELETE", `actions/${encodeURIComponent(clientId)}`);
}
