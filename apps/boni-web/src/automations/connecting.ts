/**
 * «Conexión nueva» while it is made (docs/internet.md §12.3): what is written and what the web answered, kept in memory
 * while the app is open, so that another section, a cut or a refusal loses nothing (it may hold a key, which is never
 * stored here), and only for its account; and the steps that «Consultar» and «Crear» ask of the server, each of which
 * may be pressed again after a cut without doing anything twice.
 */
import { type Automation, MAIN, type Problem, webHost, webPrint } from "@boni/automations";
import { AUTHORIZATION, sameName, WEB_KEYS, type WebKeyInfo } from "@boni/entities";
import { create } from "zustand";
import type { DataType } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { agentApi, loadDataTypes, useStore } from "../store.ts";
import { automationsClient, isRefused } from "./client.ts";
import {
  type Answer,
  answerOf,
  askingDraft,
  type ConnectionForm,
  type Datum,
  dataIn,
  emptyConnection,
  freshKey,
  inNewTable,
  isMoment,
  likelyBy,
  likelyList,
  lostColumn,
  momentOf,
  NEW_KEY,
  newTable,
  rowsOr,
  type StepNames,
  savingDraft,
  type Target,
  takes,
  withData,
} from "./connection.ts";
import { stepFailure } from "./failure.ts";
import { tidy } from "./places.ts";
import { sameDraft } from "./state.ts";
import { KEY, namer } from "./words.ts";

const client = automationsClient(agentApi);

/** Why it stopped: the web's own failure, what publishing refuses, or a word of i18n. */
export type Stop =
  | { kind: "web"; code: string; detail?: Record<string, string | number> }
  | { kind: "problem"; problem: Problem }
  | { kind: "words"; key: string; with?: Record<string, string> }
  | { kind: "error"; error: unknown };

export interface Connecting {
  form: ConnectionForm;
  answer: Answer | null;
  /** The address and the key that answered: with others, it is the answer of another question. */
  of: string | null;
  /** What was last asked, whole, while nothing came of it. */
  stop: Stop | null;
  /** The table was asked for with this name, and its answer may have been lost. */
  tried: string | null;
}

interface Held {
  account: string;
  now: Connecting | null;
  busy: "asking" | "making" | null;
}
/** Of one account: what another one sees is its own, or nothing. */
export const useConnecting = create<Held>(() => ({ account: "", now: null, busy: null }));

const accountNow = () => {
  const { serverUrl, user } = useStore.getState().settings;
  return `${serverUrl} ${user}`;
};
export const connectingNow = (): Connecting | null => {
  const h = useConnecting.getState();
  return h.account === accountNow() ? h.now : null;
};
export const begin = (form: ConnectionForm = emptyConnection()): void =>
  useConnecting.setState({
    account: accountNow(),
    now: { form, answer: null, of: null, stop: null, tried: null },
    busy: null,
  });
export const leave = (): void => useConnecting.setState({ now: null, busy: null });

/** Changes it if it is still the same one: what a slow answer brings is of nothing once it was left. */
function change(once: string, f: (c: Connecting) => Connecting): void {
  const now = connectingNow();
  if (now?.form.once === once) useConnecting.setState({ now: f(now) });
}
export const write = (f: (form: ConnectionForm) => ConnectionForm): void => {
  const now = connectingNow();
  if (now) change(now.form.once, (c) => ({ ...c, form: f(c.form), stop: null }));
};
const busy = (b: Held["busy"]) => useConnecting.setState({ busy: b });

// ---------------------------------------------------------------- what it reads of the app

/** The key it asks with, as the address is now: a kept one of another site is none (IN-35). */
export function keyChosen(form: ConnectionForm, keys: readonly WebKeyInfo[]): string {
  if (form.key === NEW_KEY || !form.key) return form.key;
  const host = webHost(form.address);
  return keys.some((k) => k.id === form.key && k.site === host) ? form.key : "";
}
export const askedAs = (form: ConnectionForm, keys: readonly WebKeyInfo[]): string =>
  webPrint(form.address, keyChosen(form, keys) || null);

/** His collections as the form offers them: the ones he writes, with the columns that take what a web brings. */
export const targets = (types: readonly DataType[] | null): Target[] =>
  (types ?? []).flatMap((x) => {
    if (x.system || x.readOnly || !x.key) return [];
    const t = {
      id: x.id,
      key: x.key,
      name: x.name,
      fields: x.fields.flatMap((f) => (f.key ? [{ key: f.key, name: f.name, type: f.type }] : [])),
    };
    return takes(t).length ? [t] : [];
  });

function stepNames(): StepNames {
  const { t } = useStore.getState();
  return {
    when: t(KEY.step("schedule")),
    web: t(KEY.step("web")),
    save: (collection) =>
      namer(t, { x: collection }).auto({
        id: "",
        name: "",
        type: "collection",
        params: { action: "upsert", collection: "x" },
      }),
  };
}

// ---------------------------------------------------------------- «Consultar»

/** Stops it with its own word. */
class Stopped extends Error {
  readonly why: Stop;
  constructor(why: Stop) {
    super(why.kind);
    this.why = why;
  }
}
const stopOf = (e: unknown): Stop => (e instanceof Stopped ? e.why : { kind: "error", error: e });
const words = (key: string, w?: Record<string, string>) =>
  new Stopped({ kind: "words", key, ...(w ? { with: w } : {}) });

/** How a datum is called: by its place in the answer. */
export const nameOf = (d: Datum): string =>
  isMoment(d) ? useStore.getState().t("connections.data.moment") : d.path.join(" › ");

/** Keeps the draft and gives its id and its revision: one sent twice, or whose answer was lost, is the same one. */
async function keepDraft(
  form: ConnectionForm,
  doc: Automation,
): Promise<{ id: string; rev: number }> {
  if (!form.id) {
    const made = await client.create(doc, undefined, form.once);
    // Made by a try whose answer was lost: what is written now goes over it.
    if (sameDraft(doc, made.automation)) return { id: made.id, rev: made.rev };
    return { id: made.id, rev: (await client.save(made.id, doc, made.rev)).rev };
  }
  try {
    return { id: form.id, rev: (await client.save(form.id, doc, form.rev)).rev };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 404 || e.status === 410) throw words("connections.error.gone");
    if (e.code !== "stale") throw e;
    const now = await client.open(form.id);
    if (sameDraft(doc, now.automation)) return { id: form.id, rev: now.rev };
    throw words("connections.error.changed");
  }
}

/** The key being written, kept before it is asked with: what fails after does not ask for it again (§12.3). */
async function keepFresh(form: ConnectionForm): Promise<{ id: string; keys: WebKeyInfo[] }> {
  const { fresh } = form;
  const kept = await agentApi.keepWebKey(fresh.id, {
    name: (fresh.name.trim() || form.name.trim()).slice(0, WEB_KEYS.name).trim(),
    site: webHost(form.address) ?? "",
    header: fresh.header.trim() || AUTHORIZATION,
    bearer: fresh.bearer,
    key: fresh.key.trim(),
  });
  return { id: fresh.id, keys: kept.kept?.keys ?? [] };
}

/**
 * «Consultar»: keeps the key and the draft, asks the web as «Probar paso» does and takes the whole answer. `known`: the
 * keys there are; `keysNow`: told when there is another.
 */
export async function ask(
  known: readonly WebKeyInfo[],
  keysNow: (keys: WebKeyInfo[]) => void,
): Promise<void> {
  const start = connectingNow();
  if (!start || useConnecting.getState().busy) return;
  const { once } = start.form;
  const still = () => connectingNow()?.form.once === once;
  busy("asking");
  change(once, (c) => ({ ...c, stop: null }));
  let written = false;
  try {
    let keys = known;
    let key = keyChosen(start.form, keys);
    if (key === NEW_KEY) {
      const kept = await keepFresh(start.form);
      keys = kept.keys;
      key = kept.id;
      written = true;
      keysNow(kept.keys);
      change(once, (c) => ({ ...c, form: { ...c.form, key, fresh: freshKey() } }));
    }
    const form = { ...start.form, key };
    const doc = askingDraft(form, stepNames(), key || null);
    const kept = await keepDraft(form, doc);
    change(once, (c) => ({ ...c, form: { ...c.form, ...kept } }));
    const { when, web } = form.steps;
    const tested = await client.test(kept.id, { trigger: when, step: web, fields: {} }, still);
    if (!tested) return;
    const [problem] = tested.problems;
    if (tested.state === "invalid" && problem) throw new Stopped({ kind: "problem", problem });
    const step = tested.tests[web];
    if (step?.state !== "done") {
      const why = stepFailure(step?.error) as Omit<Extract<Stop, { kind: "web" }>, "kind"> | null;
      throw why
        ? new Stopped({
            kind: "web",
            code: why.code,
            ...(why.detail ? { detail: why.detail } : {}),
          })
        : words("error.generic");
    }
    const page = (offset: number) =>
      client.rows(kept.id, { step: web, side: "out", name: MAIN, offset });
    const first = await page(0);
    // A CSV comes row by row: all of them, as what is decided of each column looks at every one.
    const size = first.rows.length || 1;
    const rest = Array.from({ length: Math.ceil(first.total / size) - 1 }, (_, i) =>
      page((i + 1) * size),
    );
    const rows = [first, ...(await Promise.all(rest))].flatMap((p) => p.rows);
    const answer = answerOf(
      rows.map((r) => r.json),
      step.web?.lists ?? [],
    );
    change(once, (c) => arrived({ ...c, answer, of: webPrint(form.address, key || null) }));
  } catch (e) {
    const stop = stopOf(e);
    // The key he has just written is no good: it is written again over that one, not beside it.
    const again = written && stop.kind === "web" && stop.code === "web.key";
    const fresh = { ...start.form.fresh, key: "" };
    change(once, (c) => ({
      ...c,
      stop,
      form: again ? { ...c.form, key: NEW_KEY, fresh } : c.form,
    }));
    await keysAgain(stop, keysNow);
  } finally {
    if (still()) busy(null);
  }
}

/** With what came: the list he had chosen if it is still there, its data, and what tells a row from another. */
function arrived(c: Connecting): Connecting {
  const { answer, form } = c;
  if (!answer) return c;
  const had = form.list !== null && answer.lists.some((l) => l.path === form.list);
  return relisted(c, had ? form.list : likelyList(answer.lists));
}
/** «Una fila por cada…» with another list: other rows, and other data. */
export function relisted(c: Connecting, list: string | null): Connecting {
  const { t, dataTypes } = useStore.getState();
  let rows: ReturnType<Answer["rows"]> = [];
  try {
    rows = c.answer?.rows(list) ?? [];
  } catch {
    // The form says what is wrong with that list.
  }
  const { data } = dataIn(rows);
  const form = withData({ ...c.form, list }, [
    ...data,
    momentOf(t("connections.data.momentName"), data, list),
  ]);
  const into = targets(dataTypes).find((x) => x.id === form.into) ?? null;
  return { ...c, form: form.by.length ? form : { ...form, by: likelyBy(form, rows, into) } };
}
export const chooseList = (list: string | null): void => {
  const now = connectingNow();
  if (now) change(now.form.once, (c) => relisted({ ...c, stop: null }, list));
};

// ---------------------------------------------------------------- «Crear»

/** The table it is saved in: his, or the new one, made once whatever is cut (§12.3). */
async function tableOf(
  c: Connecting,
): Promise<{ form: ConnectionForm; into: Target; title: string | null }> {
  const { form } = c;
  const all = async () => targets(await loadDataTypes());
  if (form.into) {
    const had = targets(useStore.getState().dataTypes).find((x) => x.id === form.into);
    const into = (await all()).find((x) => x.id === form.into);
    if (!into)
      throw had
        ? words("connections.error.goneTable", { name: had.name })
        : words("connections.lacks.gone");
    const lost = lostColumn(form, into);
    if (lost) throw words("connections.lacks.column", { name: nameOf(lost) });
    return { form, into, title: null };
  }
  const table = newTable(form);
  change(form.once, (x) => ({ ...x, tried: table.name }));
  let made: Target | undefined;
  try {
    const id = await agentApi.createTable(table);
    made = (await all()).find((x) => x.id === id);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "taken") throw e;
    // One that an earlier try made and could not say: it has every column as they were asked, or it is not it.
    if (c.tried && sameName(c.tried, table.name))
      made = (await all()).find((x) => sameName(x.name, table.name));
    if (!made || !inNewTable(form, made))
      throw words("connections.error.taken", { name: table.name });
  }
  const there = made && inNewTable(form, made);
  if (!made || !there) throw words("connections.error.cut");
  return { form: there.form, into: made, title: there.title };
}

/**
 * «Crear» (IN-38): the table, the whole draft, and published by his hand, which turns it on; and a first run, so that the
 * data are there at once. Gives the collection it saves in, or null when it stopped.
 */
export async function make(
  known: readonly WebKeyInfo[],
  keysNow: (keys: WebKeyInfo[]) => void,
): Promise<Target | null> {
  const start = connectingNow();
  if (!start || useConnecting.getState().busy) return null;
  const { once } = start.form;
  busy("making");
  change(once, (c) => ({ ...c, stop: null }));
  try {
    const { form, into, title } = await tableOf(start);
    change(once, (c) => ({ ...c, form: { ...form, rev: c.form.rev, id: c.form.id } }));
    const doc = savingDraft(form, stepNames(), keyChosen(form, known) || null, into, title);
    const { id, rev } = await keepDraft(form, doc);
    change(once, (c) => ({ ...c, form: { ...c.form, id, rev } }));
    // Where its boxes are in the editor: without it, they are tidied when it is opened.
    void client.place(id, Object.entries(tidy(doc)).map(placed)).catch(() => undefined);
    const seen = await client.publishView(id);
    const [block] = seen.blocks;
    if (block) throw new Stopped({ kind: "problem", problem: block });
    const r = await client.publish(id, { rev: seen.rev });
    // «unchanged»: an earlier try published it and its answer was lost.
    if (isRefused(r) && r.refused !== "unchanged")
      throw words(r.refused === "stale" ? "connections.error.changed" : "error.generic");
    if (!isRefused(r) && !r.enabled) await client.setEnabled(id, true);
    await client.run(id, { trigger: form.steps.when, fields: {} }).catch(() => undefined);
    if (connectingNow()?.form.once === once) leave();
    return into;
  } catch (e) {
    const stop = stopOf(e);
    change(once, (c) => ({ ...c, stop }));
    await keysAgain(stop, keysNow);
    return null;
  } finally {
    if (connectingNow()?.form.once === once) busy(null);
  }
}
const placed = ([step, at]: [string, { x: number; y: number }]) => ({ step, ...at });

/** A key deleted elsewhere meanwhile: with the ones there are now, another is chosen (§12.3). */
async function keysAgain(stop: Stop, keysNow: (keys: WebKeyInfo[]) => void): Promise<void> {
  const lost =
    (stop.kind === "problem" && stop.problem.code === "web.key") ||
    (stop.kind === "web" && stop.code === "web.noKey");
  const now = lost ? await agentApi.webs().catch(() => null) : null;
  if (now?.kept) keysNow(now.kept.keys);
}

/** «Cancelar»: its draft goes to the trash, as it does nothing yet; what is written goes with it. */
export async function cancel(): Promise<void> {
  const now = connectingNow();
  if (now?.form.id) await client.remove(now.form.id);
  leave();
}

/** «Guardar en»: in a table of his, each datum goes to the column of its name, if it takes it; he changes any. */
export function saveIn(id: string): void {
  const into = targets(useStore.getState().dataTypes).find((x) => x.id === id);
  write((form) => ({
    ...form,
    into: id,
    by: [],
    data: form.data.map((d) => ({
      ...d,
      field: (into && takes(into).find((f) => sameName(f.name, d.name)))?.key ?? "",
    })),
  }));
  const now = connectingNow();
  if (!now?.answer) return;
  const { rows } = rowsOr(now.answer, now.form.list);
  write((form) => ({ ...form, by: likelyBy(form, rows, into ?? null) }));
}
