/**
 * «Consultar una web» (docs/internet.md §4, IN-01 to IN-13, F20a): the step that asks an address of the internet and gives
 * what comes back as rows. Pure, as the rest of the package: the server makes the request (its `web.ts`), and here are
 * the address, its permission, where the step may be and how an answer becomes rows.
 *
 * The one rule behind them (D-120): no data decides what an automation asks of the internet, whether it asks nor how
 * many times. So the address is fixed text with, at most, the day; the step hangs from the trigger alone; and every
 * request of a run ends before any other step starts (`WebPort.ask`).
 */

import { SITE_FAULTS, siteFault, WEB_ADDRESS_MAX } from "@boni/entities";
import { addDays } from "@boni/views";
import { StepFault } from "./failures.ts";
import type { Automation, Step } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import type { Cell } from "./rows.ts";

export const WEB_TYPE = "web";
export const WEB_PARAMS = {
  /** The address: text and, at most, days (`WebPart`). */
  address: "address",
  /** The key it is asked with (IN-30): its id, never the key. Missing, none. */
  key: "key",
  /** The address the owner allowed, with its key (IN-35), as `webPrint` writes it: another address has no permission, whoever changed it. */
  allowed: "allowed",
  /** «Qué trae» (`WEB_READS`). */
  read: "read",
  /** «Una fila por cada…»: a list of the JSON, as `pathText` writes it. Without it, one row. */
  list: "list",
  /** The fields every row must bring (IN-09). */
  required: "required",
} as const;

/**
 * «Qué trae» (IN-33, D-165): data, or the text of a page, for an «Extraer» after it. The owner says which, and neither
 * takes the other: a site of data that one day answers with a page of its own («en mantenimiento») is a failure, never
 * a row without its fields.
 */
export const WEB_READS = ["data", "page"] as const;
export const readsPage = (step: Pick<Step, "params">): boolean =>
  step.params[WEB_PARAMS.read] === "page";

/** The limits of asking a web (IN-10). Reasoned, not measured against real webs. */
export const WEB_LIMITS = {
  address: WEB_ADDRESS_MAX,
  bytes: 1_000_000,
  rows: 2_000,
  /** Of a CSV: with its rows, how many cells are made, which its size alone does not bound. */
  columns: 200,
  timeoutMs: 20_000,
  redirects: 3,
  /** The wait before each retry: two, and only for no answer or one of `WEB_AGAIN`. */
  retryMs: [60_000, 300_000],
  /** Steps like this in one automation. */
  steps: 5,
  /** Requests of the account in one of its days, tests and retries included. */
  perDay: 100,
  /** The rows of this step that a run keeps (IN-12). */
  keptRows: 50,
  /** How deep a JSON goes. */
  depth: 100,
} as const;
/** The answers worth asking again: too many requests, or the site is not up now. */
export const WEB_AGAIN: readonly number[] = [429, 502, 503, 504];

// ---------------------------------------------------------------- the address (IN-02, IN-03)

export const WEB_DAYS = ["today", "yesterday", "tomorrow"] as const;
export type WebDay = (typeof WEB_DAYS)[number];
/** How the day is written: 2026-12-30, 30/12/2026, 20261230. */
export const WEB_DAY_FORMS = ["iso", "slashes", "digits"] as const;
export type WebDayForm = (typeof WEB_DAY_FORMS)[number];
/** A piece of the address: text as it is, or a day, kept apart and never looked for in the text. */
export type WebPart = string | { day: WebDay; as: WebDayForm };

/** The pieces of an address as saved, or null when it is no address of this shape. */
export function webParts(v: unknown): WebPart[] | null {
  if (!Array.isArray(v)) return null;
  const out: WebPart[] = [];
  for (const x of v) {
    if (typeof x === "string") {
      out.push(x);
      continue;
    }
    if (typeof x !== "object" || x === null || Object.keys(x).length !== 2) return null;
    const day = WEB_DAYS.find((d) => d === (x as { day?: unknown }).day);
    const as = WEB_DAY_FORMS.find((f) => f === (x as { as?: unknown }).as);
    if (!day || !as) return null;
    out.push({ day, as });
  }
  return out;
}

const MOVES: Record<WebDay, number> = { today: 0, yesterday: -1, tomorrow: 1 };

/** A day as the address writes it, from the civil day of the run («2026-12-30»). */
export function webDay(today: string, day: WebDay, as: WebDayForm): string {
  const [y, m, d] = addDays(today, MOVES[day]).split("-") as [string, string, string];
  return as === "iso" ? `${y}-${m}-${d}` : as === "slashes" ? `${d}/${m}/${y}` : `${y}${m}${d}`;
}

/** The address of a run, by its civil day. */
export const composeAddress = (parts: readonly WebPart[], today: string): string =>
  parts.map((p) => (typeof p === "string" ? p : webDay(today, p.day, p.as))).join("");

/** Why an address may not be asked: `none`, there is none yet; `day`, a day in the name of the site. */
export const ADDRESS_FAULTS = ["none", "day", ...SITE_FAULTS] as const;
export type AddressFault = (typeof ADDRESS_FAULTS)[number];

/** Why this address may not be asked, by its shape alone, or null. Any day gives the same: only digits change. */
export function addressFault(parts: readonly WebPart[] | null): AddressFault | null {
  if (!parts) return "shape";
  if (!parts.some((p) => typeof p !== "string" || p.trim())) return "none";
  const whole = composeAddress(parts, "2026-12-30");
  if (whole.includes("{{")) return "shape";
  const fault = siteFault(whole);
  if (fault) return fault;
  // The whole name of the site is in the first text: a day after it changes the path or the query, never where it goes.
  const [first] = parts;
  if (parts.some((p) => typeof p !== "string"))
    if (typeof first !== "string" || !/^https:\/\/[^/?#]+[/?#]/i.test(first)) return "day";
  return null;
}

/** The site of an address («api.esios.ree.es»), or null when it may not be asked. */
export function webHost(parts: readonly WebPart[] | null): string | null {
  if (!parts || addressFault(parts)) return null;
  return new URL(composeAddress(parts, "2026-12-30")).hostname;
}

/**
 * The address as the permission keeps it (IN-07): any other address, or another day in it, has another; and so has the same
 * one with a key, or with another key (IN-35).
 */
export const webPrint = (parts: readonly WebPart[], key: string | null = null): string =>
  JSON.stringify([
    ...parts.map((p) => (typeof p === "string" ? p : [p.day, p.as])),
    ...(key === null ? [] : [{ key }]),
  ]);

/** The key a step says it asks with, by its id, or null. */
export const keyOf = (step: Pick<Step, "params">): string | null => {
  const key = step.params[WEB_PARAMS.key];
  return typeof key === "string" && key ? key : null;
};

export const addressOf = (step: Pick<Step, "params">): WebPart[] | null =>
  webParts(step.params[WEB_PARAMS.address] ?? []);

/** Whether the owner allowed the address this step has now, with the key it has now. */
export function webAllowed(step: Pick<Step, "params">): boolean {
  const parts = addressOf(step);
  return (
    !!parts &&
    !addressFault(parts) &&
    step.params[WEB_PARAMS.allowed] === webPrint(parts, keyOf(step))
  );
}

// ---------------------------------------------------------------- where it may be (IN-05)

/** The triggers that may start one: an hour, or his hand. */
export const WEB_TRIGGERS: readonly string[] = ["schedule", "manual"];

/**
 * Whether a trigger may start a web: one of `WEB_TRIGGERS`, and not one that asks for a row, which is offered in that
 * row's menu (IN-06): which rows there are is of his data.
 */
function startsWeb(step: Step | undefined): boolean {
  if (!step || !WEB_TRIGGERS.includes(step.type)) return false;
  const { fields } = step.params;
  return !(
    step.type === "manual" &&
    Array.isArray(fields) &&
    fields.some((f) => typeof f === "object" && f !== null && "type" in f && f.type === "row")
  );
}

/** What reaches a web step besides a trigger that may start one, by its id; undefined when nothing does. */
export function aboveWeb(
  automation: Pick<Automation, "steps" | "arrows">,
  step: string,
): string | undefined {
  const byId = new Map(automation.steps.map((s) => [s.id, s]));
  return automation.arrows.find((a) => a.to.step === step && !startsWeb(byId.get(a.from.step)))
    ?.from.step;
}

/** The web steps a run from `trigger` asks: the ones that hang from it and are on. Read from the document alone. */
export const websFrom = (
  automation: Pick<Automation, "steps" | "arrows">,
  trigger: string,
): Step[] =>
  automation.steps.filter(
    (s) =>
      s.type === WEB_TYPE &&
      !s.settings?.off &&
      aboveWeb(automation, s.id) === undefined &&
      automation.arrows.some((a) => a.from.step === trigger && a.to.step === s.id),
  );

/** What «Publicar» and Ajustes say of each site an automation may ask: its steps, and the triggers that start them. */
export interface WebSite {
  host: string;
  steps: string[];
  triggers: string[];
}
export function webSites(automation: Pick<Automation, "steps" | "arrows">): WebSite[] {
  const by = new Map<string, WebSite>();
  for (const s of automation.steps) {
    const host = s.type === WEB_TYPE && !s.settings?.off ? webHost(addressOf(s)) : null;
    if (!host) continue;
    const site = by.get(host) ?? { host, steps: [], triggers: [] };
    by.set(host, site);
    site.steps.push(s.id);
    for (const a of automation.arrows)
      if (a.to.step === s.id && !site.triggers.includes(a.from.step))
        site.triggers.push(a.from.step);
  }
  return [...by.values()].sort((a, b) => (a.host < b.host ? -1 : 1));
}

// ---------------------------------------------------------------- arriving written by another (IN-07)

/**
 * A web step that arrives not written by the owner's hand (`lowerYes`): without its permission nor its key (IN-35), and from a model without
 * its address either, since one that has seen his data could hide them in it. `shown`: a package or a template, whose
 * address he sees whole when he allows it.
 */
export function loweredWeb(step: Step, shown: boolean): Step {
  const { address, allowed: _allowed, key: _key, ...rest } = step.params;
  return { ...step, params: shown && address !== undefined ? { address, ...rest } : rest };
}

// ---------------------------------------------------------------- failures

/** Why it failed, while `failure.code` is `other`. The words of an answer that is an error are never here (IN-09). */
export const WEB_FAILURES = [
  "web.address", // none, or one that may not be asked. detail: why
  "web.permission", // not allowed, or no longer: what is published now is looked at just before each request
  "web.off", // switched off in Ajustes, or the automation is
  "web.changed", // the automation was changed while its webs were being asked
  "web.start", // what started this run may not ask a web (IN-06)
  "web.today", // the account's requests of today are spent. detail: max
  "web.silent", // no answer in time
  "web.status", // detail: status
  "web.moved", // it sends to another site. detail: host
  "web.keyMoved", // asked with a key, it sends elsewhere, which is not followed (IN-36). detail: host
  "web.key", // the site does not take the key: a 401 or a 403 (IN-40). detail: status
  "web.noKey", // the key is not there any more
  "web.keySite", // the key is of another site. detail: host
  "web.private", // its name leads to a private network
  "web.certificate",
  "web.large", // detail: max
  "web.type", // it is not JSON, CSV nor text. detail: type
  "web.page", // it is a page, and the step waits for data
  "web.notPage", // the step waits for a page, and it is something else. detail: type
  "web.noText", // a page with nothing to read until a browser puts it together
  "web.list", // the list chosen is not in the answer
  "web.empty", // the list has nothing
  "web.many", // detail: max
  "web.columns", // detail: max
  "web.field", // a row lacks a field that must be there. detail: field, row
  "web.untested", // an assistant's test, of a step the owner never tested as it is now
] as const;
export type WebFailureCode = (typeof WEB_FAILURES)[number];
export interface WebFailure {
  code: WebFailureCode;
  param?: string;
  detail?: Record<string, string | number>;
}
export class WebFault extends StepFault {
  readonly web: WebFailure;
  constructor(
    code: WebFailureCode,
    detail?: Record<string, string | number>,
    param: string = WEB_PARAMS.address,
  ) {
    super(code, { code: "other", param });
    this.name = "WebFault";
    this.web = { code, param, ...(detail ? { detail } : {}) };
  }
}

// ---------------------------------------------------------------- the engine's port

/** A list found in an answer: what «Una fila por cada…» offers, with the fields its first rows bring. */
export interface WebList {
  path: string;
  n: number;
  fields: string[];
}

/** What a run keeps of a request (IN-12): never the whole answer. */
export interface WebRecord {
  /** The address as it was asked; absent when nothing was. */
  asked?: string;
  host?: string;
  status?: number;
  bytes?: number;
  /** How many times it was asked. */
  tries: number;
  /** How many rows it gave, when the run keeps fewer. */
  rows?: number;
  lists?: WebList[];
  /** It read a page: its text whole, or only the start of a longer one. */
  page?: "whole" | "start";
  /** What its rows were read with (`readWith`): an assistant's test takes them only while it is the same. */
  with?: string;
}
export type WebGiven = { record: WebRecord } & (
  | { rows: readonly Record<string, Cell>[] }
  | { fault: WebFault }
);

/**
 * How a run reaches the internet: the server's. `ask` makes every request of the run, with its retries, before any step
 * starts, and never throws; `given` says what came of one. Without a port the step fails (`web.start`): asking is a
 * capability a run is given, not a check it passes.
 */
export interface WebPort {
  ask(steps: readonly string[], at: number): Promise<void>;
  given(step: Step): WebGiven;
}

/** The parameters that say what comes out of a step: with others, a kept test is another step's. */
export const readWith = (step: Pick<Step, "params">): string =>
  JSON.stringify([
    addressOf(step),
    step.params[WEB_PARAMS.list] ?? null,
    requiredOf(step.params[WEB_PARAMS.required]),
    ...(readsPage(step) ? ["page"] : []),
    ...(keyOf(step) === null ? [] : [{ key: keyOf(step) }]),
  ]);

// ---------------------------------------------------------------- the answer (IN-09)

/** A list's place as the step keeps it: `$` is the answer itself, and each key after a `/`, with `~` and `/` escaped. */
export const pathText = (keys: readonly (string | number)[]): string =>
  ["$", ...keys.map((k) => String(k).replaceAll("~", "~0").replaceAll("/", "~1"))].join("/");
export const pathKeys = (path: string): string[] =>
  path
    .split("/")
    .slice(1)
    .map((k) => k.replaceAll("~1", "/").replaceAll("~0", "~"));

export type WebRead =
  | { kind: "json"; value: Cell }
  | { kind: "csv"; rows: Record<string, Cell>[] }
  | { kind: "text"; text: string }
  /** Read by the server, which is who takes a page's text out of its marks. */
  | { kind: "page"; title: string; text: string };

/** Whether a JSON text nests deeper than `max`, read once and without building anything. */
function deeper(text: string, max: number): boolean {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (quoted) {
      if (c === 92) i++;
      else if (c === 34) quoted = false;
    } else if (c === 34) quoted = true;
    else if (c === 91 || c === 123) {
      if (++depth > max) return true;
    } else if (c === 93 || c === 125) depth--;
  }
  return false;
}

/** A key no object of Boni takes: written over one, it would change what the object is. */
const UNSAFE = "__proto__";

function jsonOf(text: string, mask: (text: string) => string): { value: Cell } | null {
  if (deeper(text, WEB_LIMITS.depth)) return null;
  try {
    // A figure that is the key is taken out as it came written: once a number, a long one has lost its end.
    const read = (k: string, v: Cell, as?: { source?: string }) => {
      if (k === UNSAFE) return undefined;
      const source = typeof v === "number" ? as?.source : undefined;
      const left = source === undefined ? undefined : mask(source);
      return left === source ? v : left;
    };
    const value = JSON.parse(text, read) as Cell | undefined;
    return value === undefined ? null : { value };
  } catch {
    return null;
  }
}

/** The bytes as text: by what the answer says, else UTF-8, else the Windows of before that many public files use. */
function decoded(body: Uint8Array, charset: string | undefined): string | null {
  for (const as of charset ? [charset] : ["utf-8", "windows-1252"])
    try {
      return new TextDecoder(as, { fatal: true }).decode(body);
    } catch {
      // Not that one, or one nobody knows.
    }
  return null;
}

/** The records of a CSV: `,`, `;` or a tab, the one its first line has most; quotes as RFC 4180. One pass. */
function csvRecords(text: string): string[][] {
  const line = text.slice(0, (text.indexOf("\n") + 1 || text.length + 1) - 1);
  const sep = [";", "\t", ","].reduce((a, b) =>
    line.split(b).length > line.split(a).length ? b : a,
  );
  const out: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let quoted = false;
  const end = () => {
    record.push(cell);
    cell = "";
    if (record.length > 1 || record[0] !== "") out.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      record.push(cell);
      cell = "";
    } else if (c === "\n") end();
    else if (c !== "\r" || text[i + 1] !== "\n") cell += c;
  }
  if (cell !== "" || record.length) end();
  return out;
}

function csvRows(text: string): Record<string, Cell>[] {
  const [head = [], ...rest] = csvRecords(text);
  if (rest.length > WEB_LIMITS.rows) throw new WebFault("web.many", { max: WEB_LIMITS.rows });
  if (head.length > WEB_LIMITS.columns)
    throw new WebFault("web.columns", { max: WEB_LIMITS.columns });
  // Each column under a name of its own: with two of one name, the first would be lost and nobody told.
  const names = new Set<string>();
  for (const [i, h] of head.entries()) {
    const own = h.trim() && h.trim() !== UNSAFE ? h.trim() : String(i + 1);
    let name = own;
    for (let n = i + 1; names.has(name); n++) name = `${own} ${n}`;
    names.add(name);
  }
  const keys = [...names];
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

/**
 * What an answer of data is, by what it says it is and by what it holds (IN-09): JSON, CSV or text. Anything else fails
 * by its name: an image, or a page, which a step only takes when it is the one that reads pages. `mask`: what takes the key
 * out of a text (IN-37), where reading it would leave it in pieces: a long figure loses its end, a CSV is cut at each
 * comma. `withoutKey` takes out the rest.
 */
export function readAnswer(
  type: string,
  body: Uint8Array,
  mask: (text: string) => string = (x) => x,
): WebRead {
  const [name = "", ...rest] = type.toLowerCase().split(";");
  const mime = name.trim();
  const charset = rest
    .map((x) => x.trim())
    .find((x) => x.startsWith("charset="))
    ?.slice("charset=".length)
    .replaceAll('"', "");
  // Its name alone: the header is the site's to write, and nothing else of it is ever shown.
  const refused = () =>
    new WebFault("web.type", {
      type: /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/.test(mime) ? mime : "?",
    });
  if (mime === "text/html" || mime === "application/xhtml+xml") throw new WebFault("web.page");
  const json = mime.endsWith("/json") || mime.endsWith("+json");
  const csv = mime === "text/csv" || mime === "application/csv";
  const plain = ["", "text/plain", "application/octet-stream", "text/json"].includes(mime);
  if (!json && !csv && !plain) throw refused();
  const text = decoded(body, charset)?.replace(/^\ufeff/, "");
  if (text === undefined || text.includes("\u0000")) throw refused();
  const start = text.trimStart()[0];
  if (json || (!csv && (start === "{" || start === "["))) {
    const read = jsonOf(text, mask);
    if (read) return { kind: "json", ...read };
    if (json) throw refused();
  }
  // A page that says it is plain text, or CSV, is still a page.
  if (/^\s*<(?:!doctype\s+html|html|head|body)\b/i.test(text)) throw new WebFault("web.page");
  if (csv) return { kind: "csv", rows: csvRows(mask(text)) };
  if (start === "<") throw refused();
  return { kind: "text", text };
}

/**
 * An answer without the key it was asked with (IN-37), whatever the site wrote around it: taken out of what was read and
 * not of its bytes, so that no escape nor another alphabet hides it. Names of fields too, and a number that is the key.
 */
export function withoutKey(read: WebRead, mask: (text: string) => string): WebRead {
  const clean = (v: Cell): Cell => {
    if (typeof v === "string") return mask(v);
    if (typeof v === "number") return mask(String(v)) === String(v) ? v : mask(String(v));
    if (Array.isArray(v)) return v.map(clean);
    return isRecord(v) ? record(v) : v;
  };
  const record = (r: Record<string, Cell>): Record<string, Cell> =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [mask(k), clean(v)]));
  if (read.kind === "json") return { kind: "json", value: clean(read.value) };
  if (read.kind === "csv") return { kind: "csv", rows: read.rows.map(record) };
  if (read.kind === "text") return { kind: "text", text: mask(read.text) };
  return { kind: "page", title: mask(read.title), text: mask(read.text) };
}

const isRecord = (v: Cell | undefined): v is Record<string, Cell> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One thing of a list as a row: its own fields; the places of a list («1», «2»…); or `value`. */
const asRow = (v: Cell): Record<string, Cell> =>
  isRecord(v)
    ? { ...v }
    : Array.isArray(v)
      ? Object.fromEntries(v.map((x, i) => [String(i + 1), x]))
      : { value: v };

/** The most lists offered, how far they are looked for, and how many of their fields are named. */
const LISTS = { max: 20, looked: 2_000, fields: 50, sampled: 20, name: 200, path: 500 } as const;

/** The lists of a JSON, the nearest first: what «Una fila por cada…» offers. */
export function listsIn(value: Cell): WebList[] {
  const out: WebList[] = [];
  const queue: { v: Cell; keys: (string | number)[] }[] = [{ v: value, keys: [] }];
  for (let i = 0; i < queue.length && i < LISTS.looked && out.length < LISTS.max; i++) {
    const { v, keys } = queue[i] as (typeof queue)[number];
    if (Array.isArray(v)) {
      const fields = new Set(
        v
          .slice(0, LISTS.sampled)
          .flatMap((x) => Object.keys(asRow(x)))
          .filter((k) => k.length <= LISTS.name),
      );
      if (v.length && pathText(keys).length <= LISTS.path)
        out.push({ path: pathText(keys), n: v.length, fields: [...fields].slice(0, LISTS.fields) });
      // Only the first few: every row of a list of thousands has the same lists inside.
      for (const [k, x] of v.slice(0, 3).entries())
        if (typeof x === "object" && x !== null) queue.push({ v: x, keys: [...keys, k] });
    } else if (isRecord(v))
      for (const [k, x] of Object.entries(v))
        if (typeof x === "object" && x !== null) queue.push({ v: x, keys: [...keys, k] });
  }
  return out;
}

/** The fields a step says every row must bring. */
export const requiredOf = (v: ParamValue | undefined): string[] =>
  (Array.isArray(v) ? v : []).flatMap((x) =>
    typeof x === "object" && x !== null && "field" in x && typeof x.field === "string" && x.field
      ? [x.field]
      : [],
  );

const missing = (v: Cell | undefined) => v === undefined || v === null || v === "";

/** The rows of an answer (IN-09), all of them or none: never a gap kept as if it were a value. Throws `WebFault`. */
export function webRows(read: WebRead, step: Pick<Step, "params">): Record<string, Cell>[] {
  const list = step.params[WEB_PARAMS.list];
  let rows: Record<string, Cell>[];
  if (read.kind === "page") return [{ title: read.title, text: read.text }];
  if (read.kind === "text") rows = [{ text: read.text }];
  else if (read.kind === "csv") rows = read.rows;
  else if (typeof list !== "string" || !list)
    rows = [isRecord(read.value) ? { ...read.value } : { value: read.value }];
  else {
    let at: Cell | undefined = read.value;
    for (const k of pathKeys(list))
      at =
        Array.isArray(at) || isRecord(at)
          ? Object.hasOwn(at, k)
            ? (at as Record<string, Cell>)[k]
            : undefined
          : undefined;
    if (!Array.isArray(at)) throw new WebFault("web.list", undefined, WEB_PARAMS.list);
    if (at.length > WEB_LIMITS.rows)
      throw new WebFault("web.many", { max: WEB_LIMITS.rows }, WEB_PARAMS.list);
    rows = at.map(asRow);
  }
  if (!rows.length) throw new WebFault("web.empty", undefined, WEB_PARAMS.list);
  for (const field of requiredOf(step.params[WEB_PARAMS.required]))
    for (const [i, r] of rows.entries())
      if (!Object.hasOwn(r, field) || missing(r[field]))
        throw new WebFault("web.field", { field, row: i + 1 }, WEB_PARAMS.required);
  return rows;
}
