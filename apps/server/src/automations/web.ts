/**
 * «Consultar una web» on the server (docs/internet.md §4, F20a): who may ask, what is asked and when. The step, its address
 * and how an answer becomes rows are the package's (`web.ts` of @boni/automations); the request itself is @boni/net's
 * (`askWeb`). This joins them, and keeps the rule behind both (D-120): no data decides what an automation asks of the
 * internet, whether it asks nor how many times.
 *
 * - **A capability** (IN-11): only a run that may ask gets a port that reaches the internet (`askingPort`): one its hour
 *   or his hand started (`mayAsk`), and his own test from a personal device. An assistant's test gets `testedPort`, which
 *   gives what he last tested; the rest get none, and the step says so.
 * - **All first** (IN-05): `ask` makes every request of the run at once, retries included, before any step starts, and
 *   only once. A run for real does it outside the account's lane (runs.ts).
 * - **Looked at each time** (IN-04, §4.3): just before each request, a retry too, the switch of Ajustes, the document that
 *   counts now (the version published; in his test, the draft), its permission and the policy (P34).
 * - **Counted** (IN-10): `WEB_LIMITS.perDay` requests a day for the account, in the store, so a restart does not reset it.
 */
import { codeLabel, decide, leaf, PAGE_LIMITS, type ToolDef, ToolError } from "@boni/agent";
import {
  type Automation,
  addressFault,
  addressOf,
  composeAddress,
  listsIn,
  readAnswer,
  readsPage,
  readWith,
  type Step,
  WEB_AGAIN,
  WEB_LIMITS,
  WebFault,
  type WebGiven,
  type WebPort,
  type WebRead,
  type WebRecord,
  webAllowed,
  webPrint,
  webRows,
  webSites,
  websFrom,
} from "@boni/automations";
import type { Label } from "@boni/entities";
import { askWeb, type WebAnswer, WebError } from "@boni/net";
import type { UserStore } from "@boni/store";
import { askPage, readPage } from "../webPage.ts";
import { runningOnes } from "./calls.ts";
import { dayOf } from "./mailCap.ts";
import { AUTOMATION } from "./policy.ts";

/** What asks and what waits: a test puts its own, against a server of the test itself. */
export interface WebTools {
  /** `page`: the text of a page is what is wanted, not data. */
  ask(address: string, page: boolean): Promise<WebAnswer>;
  wait(ms: number): Promise<void>;
  now(): number;
}
const REAL: WebTools = {
  ask: (address, page) =>
    page
      ? askPage(address)
      : askWeb(address, {
          maxBytes: WEB_LIMITS.bytes,
          timeoutMs: WEB_LIMITS.timeoutMs,
          redirects: WEB_LIMITS.redirects,
        }),
  wait: (ms) =>
    new Promise((r) => {
      setTimeout(r, ms).unref();
    }),
  now: () => Date.now(),
};
const tools = new WeakMap<UserStore, WebTools>();
/** Tests only: how this store's automations ask. */
export const setWebTools = (store: UserStore, t: Partial<WebTools>): void =>
  void tools.set(store, { ...REAL, ...t });

// ---------------------------------------------------------------- the switch of Ajustes (IN-13)

const OFF = "automations/web-off";
/** «Las automatizaciones pueden consultar webs»: on unless he turned it off. */
export const websOn = (store: UserStore): boolean => store.setting(OFF) !== "1";
export const setWebsOn = (store: UserStore, on: boolean): void =>
  store.setSetting(OFF, on ? "0" : "1");

/** An automation that may ask some site, as Ajustes lists it. */
export interface WebAsker {
  id: string;
  name: string;
  hosts: string[];
}

/** What Ajustes shows: the switch, and the automations that are on and whose version published now may ask a web. */
export function websView(store: UserStore): { on: boolean; askers: WebAsker[] } {
  const askers: WebAsker[] = [];
  for (const [id, a] of runningOnes(store)) {
    const hosts = a.on ? webSites({ steps: a.steps, arrows: a.arrows }).map((s) => s.host) : [];
    if (hosts.length) askers.push({ id, name: a.name, hosts });
  }
  return { on: websOn(store), askers: askers.sort((x, y) => x.name.localeCompare(y.name)) };
}

// ---------------------------------------------------------------- the policy (IN-08, P34)

/** The request as the policy is told it: the address as he allowed it, and the day, which is the code's. */
export const WEB_ASK: ToolDef = {
  name: "web.ask",
  title: "Consultar una web",
  run: () => {
    throw new Error("a web is asked by its port, not by a tool");
  },
  effect: "egress",
  area: "data",
  describe: "an automation's step reads an address of the internet that the owner allowed",
  args: {
    address: { role: "url", required: true, describe: "the address, as it was allowed" },
    day: { role: "value", required: true, describe: "the civil day that goes in it" },
  },
};

// ---------------------------------------------------------------- who may ask (IN-06)

/** What started a run, as runs.ts is told it. */
export interface WebStart {
  startedBy: string;
  /** A «Programada»'s hour. */
  slot?: number;
  /** «Reintentar»: his hand, whatever started that one. */
  retryOf?: string;
  page?: { event?: unknown };
  call?: unknown;
  turn?: { run: string };
  boni?: unknown;
  chat?: unknown;
}

/**
 * Whether what started a run may ask a web: its hour, the button of a page, or his hand. Another automation, the
 * assistant, a change, a page that opens or a control that moves say something by starting it.
 */
export function mayAsk(o: WebStart): boolean {
  if (o.turn?.run || o.boni || o.chat || o.page?.event) return false;
  if (o.retryOf !== undefined) return true;
  if (o.startedBy === "schedule") return o.slot !== undefined;
  return o.startedBy === "user" && !o.call;
}

// ---------------------------------------------------------------- the ports

/** Where a port reads what counts now: the version published, or in his own test the draft; null when it may not ask. */
export interface WebSource {
  trigger: string;
  zone: string;
  own: Label;
  now(): Automation | null;
  /** A test never retries: he is looking, and he can press again. */
  retries: boolean;
}

const FAULTS: Readonly<Record<WebError["code"], (e: WebError, page: boolean) => WebFault>> = {
  shape: () => new WebFault("web.moved", {}),
  redirects: () => new WebFault("web.moved", {}),
  "other-site": (e) => new WebFault("web.moved", { host: (e.host ?? "").slice(0, 100) }),
  "not-public": () => new WebFault("web.private"),
  certificate: () => new WebFault("web.certificate"),
  "no-answer": () => new WebFault("web.silent"),
  "too-large": (_, page) =>
    new WebFault("web.large", { max: page ? PAGE_LIMITS.bytes : WEB_LIMITS.bytes }),
};

/** What a page may say it is, of the texts: the rest (CSV, a style, a calendar) is something else. */
const PAGE_TYPES = ["text/html", "text/plain", "text/markdown"];
/** Whether a text is a list or a record written as JSON, whatever it says it is. */
function isData(body: Uint8Array): boolean {
  const text = new TextDecoder().decode(body).trimStart();
  if (text[0] !== "{" && text[0] !== "[") return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** A page's text as a row's (D-165), taken out as the chat's is (`readPage`); or why it is no page to read. */
function pageOf(answer: WebAnswer): { read: WebRead; whole: boolean } {
  // Its name alone, as `readAnswer` gives it: the header is the site's to write.
  const mime = (answer.type.split(";")[0] as string).trim().toLowerCase();
  const other = (type: string) =>
    new WebFault("web.notPage", {
      type: /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/.test(type) ? type : "?",
    });
  // Narrower than the chat, where he sees what was read: data, or the error of a service, are saved by nobody as a page.
  if (mime.startsWith("text/") && !PAGE_TYPES.includes(mime)) throw other(mime);
  if (!mime.includes("html") && isData(answer.body)) throw other("application/json");
  try {
    const { title, text, whole } = readPage(answer);
    return { read: { kind: "page", title, text }, whole };
  } catch (e) {
    if (!(e instanceof ToolError)) throw e;
    if (e.code === "page-empty") throw new WebFault("web.noText");
    throw other(e.code === "page-pdf" ? "application/pdf" : mime);
  }
}

/** The address to ask now, or why it is not asked: everything that may have changed since is looked at here. */
function allowedNow(
  store: UserStore,
  source: WebSource,
  step: string,
  first: string | null,
  day: string,
): { address: string; print: string; step: Step } {
  if (!websOn(store)) throw new WebFault("web.off");
  const doc = source.now();
  if (!doc) throw new WebFault("web.off");
  const now = websFrom(doc, source.trigger).find((s) => s.id === step);
  if (!now) throw new WebFault("web.changed");
  const parts = addressOf(now);
  const why = addressFault(parts);
  if (!parts || why) throw new WebFault("web.address", { why: why ?? "none" });
  if (!webAllowed(now)) throw new WebFault("web.permission");
  const print = webPrint(parts);
  if (first !== null && print !== first) throw new WebFault("web.changed");
  const d = decide(
    {
      tool: WEB_ASK,
      args: { address: leaf(print, source.own), day: leaf(day, codeLabel("schedule")) },
      control: null,
      flow: true,
      web: true,
    },
    AUTOMATION,
    { writes: 0, sensitiveReads: 0 },
  );
  if (d.kind !== "allow") throw new WebFault("web.permission");
  return { address: composeAddress(parts, day), print, step: now };
}

/** One step's web, asked until it answers, fails or runs out of tries. Never throws. */
async function askOne(
  store: UserStore,
  source: WebSource,
  step: string,
  at: number,
): Promise<{ given: WebGiven; with: string | null }> {
  const t = tools.get(store) ?? REAL;
  const day = dayOf(at, source.zone);
  const record: WebRecord = { tries: 0 };
  let print: string | null = null;
  let read: string | null = null;
  const waits = source.retries ? WEB_LIMITS.retryMs : [];
  const failed = (fault: WebFault) => ({ given: { record, fault }, with: read });
  try {
    for (let i = 0; ; i++) {
      const now = allowedNow(store, source, step, print, day);
      print = now.print;
      read = readWith(now.step);
      const today = dayOf(t.now(), source.zone);
      if (store.journal.spent(today, "web") >= WEB_LIMITS.perDay)
        throw new WebFault("web.today", { max: WEB_LIMITS.perDay });
      store.journal.spend(today, "web", 1);
      record.asked = now.address;
      record.host = new URL(now.address).hostname;
      record.tries = i + 1;
      delete record.status;
      delete record.bytes;
      let again: WebFault;
      const page = readsPage(now.step);
      try {
        const answer = await t.ask(now.address, page);
        record.status = answer.status;
        if (answer.status >= 200 && answer.status < 300) {
          record.bytes = answer.body.length;
          const paged = page ? pageOf(answer) : null;
          if (paged) record.page = paged.whole ? "whole" : "start";
          const got = paged?.read ?? readAnswer(answer.type, answer.body);
          if (got.kind === "json") record.lists = listsIn(got.value);
          const rows = webRows(got, now.step);
          record.rows = rows.length;
          record.with = read;
          return { given: { record, rows }, with: read };
        }
        again = new WebFault("web.status", { status: answer.status });
        if (!WEB_AGAIN.includes(answer.status)) throw again;
      } catch (e) {
        if (!(e instanceof WebError)) throw e;
        again = FAULTS[e.code](e, page);
        if (e.code !== "no-answer") throw again;
      }
      const wait = waits[i];
      if (wait === undefined) throw again;
      await t.wait(wait);
    }
  } catch (e) {
    if (e instanceof WebFault) return failed(e);
    console.error("automations, a web:", e);
    return failed(new WebFault("web.silent"));
  }
}

/** A port that reaches the internet. `ask` asks once, whoever calls it again; `given` gives nothing it did not ask. */
export function askingPort(store: UserStore, source: WebSource): WebPort {
  const got = new Map<string, Awaited<ReturnType<typeof askOne>>>();
  let asked: Promise<void> | null = null;
  return {
    ask(steps, at) {
      asked ??= Promise.all(
        steps.map(async (s) => {
          got.set(s, await askOne(store, source, s, at));
        }),
      ).then(() => undefined);
      return asked;
    },
    given(step) {
      const g = got.get(step.id);
      // Published again while it was asked: what came was read as the step was then (IN-05: nothing is asked now).
      if (!g || (g.with !== null && g.with !== readWith(step)))
        return {
          record: g?.given.record ?? { tries: 0 },
          fault: new WebFault("web.changed"),
        };
      return g.given;
    },
  };
}

/** What a test an assistant starts is given (IN-11): the rows he last tested, while the step asks and reads the same. */
export function testedPort(last: (step: Step) => WebGiven | null): WebPort {
  return {
    ask: async () => {},
    given(step) {
      const g = last(step);
      return g && ("fault" in g || g.record.with === readWith(step))
        ? g
        : { record: { tries: 0 }, fault: new WebFault("web.untested") };
    },
  };
}
