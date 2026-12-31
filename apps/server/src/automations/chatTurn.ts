/**
 * A message of a page's chat, which is an automation (docs/automatizaciones.md AU-137): the turn route sends it here.
 * What runs is read from what is stored, never from the
 * request: the automation the conversation names, its published version, the page its «Mensaje de chat» names and
 * that page's «Chat» block naming it. The message is one run of the automation (its row in «Ejecuciones»), started
 * from the device that sent it; its row carries the page's values and the chat's last messages (`$chat`), each with
 * its label. What the run answers is the turn's reply, as plain text; what it asks is the card of always in the chat,
 * the run's one proposal, which only a personal device accepts (A-45, A-46). The conversation, its turns and its
 * title stay where they are (`docs/conversacion.md`); the turn names the run.
 */

import {
  type AskView,
  type ChatButton,
  type ConversationInfo,
  deepLabel,
  type HistoryTurn,
  history,
  historyNow,
  type Json,
  leaf,
  list,
  type Pending,
  paint,
  type Reply,
  type RowsOf,
  rec,
  recordTurn,
  rowsOfVal,
  type TurnResult,
  turnByRun,
  turnOfRun,
  turnViews,
  type Val,
} from "@boni/agent";
import {
  type AskAnswer,
  BONI_PARAMS,
  BONI_TRIGGERS,
  type Cell,
  type ChatLine,
  type ChatMessage,
  chatMemoryOf,
  chatPageOf,
  type Execution,
  type ReplySlot,
  type RunReply,
} from "@boni/automations";
import { join, type Label, type Labeled, label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { heldValue } from "@boni/views";
import { handLabel } from "../ownerLabels.ts";
import { getPage } from "../pages.ts";
import { fileOnScreen } from "../screen.ts";
import { refusalCode } from "./boni.ts";
import { type ChatSettings, chatSettings } from "./chatSettings.ts";
import { runReadClosed } from "./closed.ts";
import { chatCardOf } from "./proposal.ts";
import { publishedOf } from "./published.ts";
import {
  answerRunGoing,
  askGivenOf,
  askInInbox,
  type RunHand,
  type RunQuestion,
  runAsks,
  runChat,
  undoable,
} from "./runs.ts";
import { leaving } from "./words.ts";

/**
 * How many earlier messages a chat's run receives in `$chat` when nothing says otherwise; its «Agente»'s «Memoria»
 * makes it his, 0 to 20 (AU-222, `chatMemoryOf`).
 */
export const CHAT_MEMORY = 10;
/** The longest reply or message of an earlier turn kept in `$chat`: the rest is cut. */
export const CHAT_LINE = 2000;

const CODE = label("own", "personal", [{ kind: "code", id: "chat" }]);

/** A page's chat as its block shows it: what its automation's published version says. */
export interface ChatView extends ChatSettings {
  /** The automation's id (a «Chat» block names it in `flow`, from when it was one). */
  flow: string;
  version: number;
  name: string;
  page: string;
  welcome: string;
  buttons: ChatButton[];
  enabled: boolean;
  /** Always. The two after it are there for an app of before, which reads them. */
  automation: true;
  actions: never[];
  defaults: { instructions: ""; actions: never[] };
}

/**
 * The chat an automation is, as stored now: its published version, the page its «Mensaje de chat» names, and a «Chat»
 * block of that page naming it. `no-chat`: gone, unpublished, with no chat trigger, or no block names it; `chat-off`:
 * switched off.
 */
export function chatAutomationOf(
  store: UserStore,
  id: string,
): { id: string; page: string } | { error: "no-chat" | "chat-off" } {
  const row = store.journal.automation(id);
  const doc = publishedOf(store, id)?.automation;
  const page = doc ? chatPageOf(doc) : null;
  const p = page ? getPage(store, page) : null;
  if (!row || !doc || !page || !p || !p.spec.blocks.some((b) => b.type === "chat" && b.flow === id))
    return { error: "no-chat" };
  if (!row.enabled) return { error: "chat-off" };
  return { id, page };
}

/** The chat an automation is, for its block; null when it is no page's chat, or is not published. */
export function chatView(store: UserStore, id: string): ChatView | null {
  const row = store.journal.automation(id);
  const doc = publishedOf(store, id)?.automation;
  const page = doc ? chatPageOf(doc) : null;
  if (!row || !doc || !page) return null;
  const t = doc.steps.find((s) => s.type === BONI_TRIGGERS.chat);
  const welcome = t?.params[BONI_PARAMS.welcome];
  const buttons = t?.params[BONI_PARAMS.buttons];
  return {
    flow: id,
    version: row.published ?? 0,
    name: doc.name,
    page,
    welcome: typeof welcome === "string" ? welcome : "",
    buttons: Array.isArray(buttons)
      ? buttons.flatMap((b) => {
          const o = b as { label?: unknown; text?: unknown } | null;
          return o && typeof o.label === "string" && typeof o.text === "string"
            ? [{ label: o.label, text: o.text }]
            : [];
        })
      : [],
    enabled: row.enabled,
    automation: true,
    ...chatSettings(store, doc),
    actions: [],
    defaults: { instructions: "", actions: [] },
  };
}

/**
 * What the device that sent it says the message is: typed on a personal device, the person's own; on a shared one, an
 * ambient voice's, as a turn's words quoted from one are (the model does not read it, and nothing of it is saved alone).
 */
export const messageLabel = (hand: Pick<RunHand, "device" | "trust">): Label =>
  hand.trust === "personal"
    ? handLabel(hand.device)
    : label("ambient", "personal", [{ kind: "user-edit", id: `device:${hand.device}` }]);

/** The values the page's controls hold now, by their names, each labelled as the page's words are. */
export function pageValues(
  store: UserStore,
  page: string,
): Record<string, Labeled<string | number>> {
  const p = getPage(store, page);
  const s = store.get(page);
  if (!p || !s) return {};
  const by = join(CODE, ...Object.values(s.labels));
  const types = store.schema().types;
  const out: Record<string, Labeled<string | number>> = {};
  for (const b of p.spec.blocks) {
    if (b.type !== "control") continue;
    const v = heldValue(b);
    if (v === undefined) continue;
    // An option by its name, as the screen says it; anything else as it holds it.
    const f = b.collection ? types[b.collection]?.fields.find((x) => x.id === b.field) : undefined;
    const o = f?.options?.find((x) => x.id === v);
    out[b.name] = { value: o ? o.name : v, label: o ? join(by, o.label) : by, derived: false };
  }
  return out;
}

/**
 * The chat's last messages before this one (`$chat`), oldest first, with the label of what they are: each reply's as
 * it was kept (a model's is model text, one quoting outside is outside) and each message's who wrote it as its turn
 * kept it. A message the person did not write on a personal device (a shared one's, an ambient voice's; or one kept
 * without who wrote it, by the engine of before) leaves its words out, its line kept with its reply: the planner never
 * reads ambient text, and one label for the whole list cannot keep it ambient beside a model's reply (`join` keeps
 * the lowest, model, which the planner reads). One label for all, the lowest: none reads as a «Sí» (A-46).
 */
export function chatMemory(
  store: UserStore,
  conversation: string,
  n = CHAT_MEMORY,
): Labeled<ChatLine[]> | undefined {
  const turns = historyNow(store, conversation, n).filter((t) => !t.corrected);
  if (!turns.length) return undefined;
  const labels: Label[] = [label("own", "personal", [{ kind: "turn", id: conversation }])];
  const lines = turns.map((t) => {
    const his = t.requestLabel && t.requestLabel.integrity === "user" ? t.requestLabel : null;
    if (his) labels.push(his);
    const parts: string[] = [];
    // What something closed decided is as if it had not been said (D-133).
    const said = t.replies.filter((r) => !r.closed);
    // An answer with something the owner has closed to the models since leaves its words out too (AU-166).
    const closed =
      said.some((r) => Object.values(r.data).some((v) => deepLabel(v).noModel)) ||
      (!!t.run && runReadClosed(store, t.run));
    for (const r of closed ? [] : said) {
      const text = replyText(r.data);
      if (text) parts.push(text);
      for (const v of Object.values(r.data)) labels.push(deepLabel(v));
    }
    return {
      message: his ? t.request.slice(0, CHAT_LINE) : "",
      reply: parts.join(" ").slice(0, CHAT_LINE),
    };
  });
  return { value: lines, label: join(labels[0] as Label, ...labels.slice(1)), derived: true };
}

/** A kept reply's words, as plain text (a list's and a record's joined). */
const textOf = (v: Val): string =>
  v.t === "v"
    ? typeof v.value === "string" || typeof v.value === "number"
      ? String(v.value)
      : ""
    : v.t === "list"
      ? v.items.map(textOf).filter(Boolean).join(", ")
      : Object.values(v.fields).map(textOf).filter(Boolean).join(", ");

/** A kept reply's words as one line: a text's template with its figures in, the rest's values joined. */
function replyText(data: Record<string, Val>): string {
  const { template, ...rest } = data;
  if (!template) return Object.values(rest).map(textOf).filter(Boolean).join(", ");
  return textOf(template).replace(/\{([a-d])\}/g, (all, k: string) => {
    const v = rest[k];
    return v ? textOf(v) : all;
  });
}

/** A value of a reply as the chat keeps it: plain JSON, with the label code gave it. */
const valOf = (value: Cell, l: Label): Val => leaf(value as Json, l, true);

/**
 * A reply of the run as the chat keeps it (AU-202, AU-222): by its «Se ve como», with what each part is labelled as.
 * «Texto» is its words in a fixed template, or, with figures, the model's template and each figure in its slot as code
 * gave it, with the rows it is (AU-137, D-62); «Número» the number; «Lista» and «Tabla» the rows that came in, with
 * «Respuesta» as their caption; «Gráfica» the field its step names as «Etiqueta», a text or a number (a year), against
 * the one it names as «Valor», and for one it does not name, each row's first text or first number. Nothing of it is
 * read as code: the screen paints every part as plain text.
 */
export function replyOf(e: Stood | null): HistoryTurn["replies"] {
  const r = e?.reply;
  if (!r) return [];
  const caption: Record<string, Val> = r.text ? { caption: valOf(r.text, r.label) } : {};
  switch (r.as) {
    case "number": {
      if (!r.value) return [];
      const rows = rowsOf({ value: r.value });
      return [
        {
          component: "number",
          data: { value: valOf(r.value.value, r.value.label) },
          ...(rows ? { rows } : {}),
        },
      ];
    }
    case "list":
    case "table": {
      const items = (r.rows ?? []).map((row) =>
        rec(
          Object.fromEntries(Object.entries(row).map(([k, f]) => [k, valOf(f.value, f.label)])),
          r.label,
          true,
        ),
      );
      const all = list(items, r.label, true);
      return [
        {
          component: r.as,
          data: r.as === "list" ? { ...caption, items: all } : { ...caption, rows: all },
        },
      ];
    }
    case "chart": {
      const rows = r.rows ?? [];
      const chosen = r.chart ?? {};
      // The first field that holds such a value: in the first row, as a chart that names none was always drawn; when
      // its other field is named, in the first row that has one.
      const firstOf = (type: "string" | "number", other: string | undefined) => {
        for (const row of other === undefined ? rows.slice(0, 1) : rows) {
          const k = Object.keys(row).find((x) => x !== other && typeof row[x]?.value === type);
          if (k) return k;
        }
        return undefined;
      };
      const name = chosen.label ?? firstOf("string", chosen.value);
      const figure = chosen.value ?? firstOf("number", chosen.label);
      if (!name || !figure) return [{ component: "text", data: plainText(r) }];
      const points = rows.filter(
        (x) =>
          // A number is a label only when he chose that field as «Etiqueta».
          (typeof x[name]?.value === "string" ||
            (chosen.label !== undefined && typeof x[name]?.value === "number")) &&
          typeof x[figure]?.value === "number",
      );
      if (!points.length) return [{ component: "text", data: plainText(r) }];
      const labels = list(
        points.map((x) => valOf(x[name]?.value ?? "", x[name]?.label ?? r.label)),
        r.label,
        true,
      );
      const values = list(
        points.map((x) => valOf(x[figure]?.value ?? 0, x[figure]?.label ?? r.label)),
        r.label,
        true,
      );
      return [{ component: "chart", data: { ...caption, labels, values } }];
    }
    default: {
      if (!r.text) return [];
      if (!r.template || !r.slots) return [{ component: "text", data: plainText(r) }];
      const slots = r.slots;
      const rows = rowsOf(slots);
      return [
        {
          component: "text",
          // The template is the model's words: its label is the reply's, never the code's.
          data: {
            template: valOf(r.template, r.label),
            ...Object.fromEntries(
              Object.entries(slots).map(([k, x]) => [k, valOf(x.value, x.label)]),
            ),
          },
          ...(rows ? { rows } : {}),
        },
      ];
    }
  }
}
/** A reply's whole text in the one slot of a fixed template. */
const plainText = (r: RunReply): Record<string, Val> => ({
  template: { t: "v", value: "{a}", label: CODE, derived: false },
  a: valOf(r.text, r.label),
});
/** Of the figures given, which rows each is, when a block's numbers gave it (D-08). */
function rowsOf(slots: Record<string, ReplySlot>): Record<string, RowsOf> | null {
  const out: Record<string, RowsOf> = {};
  for (const [k, x] of Object.entries(slots)) {
    const of = x.rows !== undefined ? rowsOfVal(x.rows) : null;
    if (of) out[k] = of;
  }
  return Object.keys(out).length ? out : null;
}
export const painted = (replies: HistoryTurn["replies"]): Reply[] =>
  replies.map((r) => ({
    component: r.component,
    data: Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, paint(v)])),
    ...(r.rows ? { rows: r.rows } : {}),
  }));

/** A «Preguntar»'s kind of answer as the chat's card asks it. */
const ASK_CONTROL: Record<AskAnswer, AskView["control"]> = {
  yesNo: "yesno",
  one: "choice",
  several: "several",
  text: "text",
  number: "number",
  date: "date",
  row: "choice",
  file: "file",
};

/**
 * The card of what a waiting run asks, in its chat (AU-222): its first question still without an answer, with only
 * its own controls (no «Otra…»), when this device may answer it (decision 26); its id is `step:question`.
 */
const askOf = (store: UserStore, run: string, trust: RunHand["trust"]): AskView | null =>
  askCard(store, run, trust)?.view ?? null;
export function askCard(
  store: UserStore,
  run: string,
  trust: RunHand["trust"],
): { view: AskView; q: RunQuestion } | null {
  const leaves = leaving(store);
  for (const a of runAsks(store, run, trust)) {
    if (!a.mayAnswer) continue;
    const i = a.questions.findIndex((q) => !q.answered);
    const q = a.questions[i];
    if (!q) continue;
    const view: AskView = {
      kind: "ask",
      id: `${a.step}:${i}`,
      control: ASK_CONTROL[a.answer],
      prompt: paint(valOf(q.text, leaves(q.label))),
      // «Una fila de…» shows each row by its title (AU-222); its value, the row's id, is what is answered.
      options: (q.options ?? []).map((o) => paint(valOf(o.text ?? o.value, leaves(o.label)))),
      closed: true,
    };
    return { view, q };
  }
  return null;
}

/** What a turn reads of how its run stands. */
export type Stood = Pick<Execution, "state" | "error" | "reply">;

/** What a run's answer is as the chat's turn: done, waiting or stopped, its reply, and its card. */
function turnOf(
  store: UserStore,
  run: string,
  e: Stood | null,
  trust: RunHand["trust"],
): {
  status: TurnResult["status"];
  pending: Pending | null;
  notices: TurnResult["notices"];
  error: string | null;
} {
  // A fixed code, never the step's words: «Ejecuciones» says why. A model call refused says its reason too (task 189:
  // a key the provider rejected, and whose), for the chat to say it in words.
  const refused = e?.state === "failed" ? refusalCode(e.error) : null;
  const error =
    !e || e.state === "failed" ? (refused ? `run-failed:${refused}` : "run-failed") : null;
  const card = chatCardOf(store, run);
  const ask = e?.state === "waiting" ? askOf(store, run, trust) : null;
  return {
    status: e?.state === "waiting" ? "waiting" : e?.state === "failed" ? "stopped" : "done",
    pending:
      card && "proposal" in card
        ? { kind: "confirm", id: card.proposal, view: card.view }
        : (ask ?? null),
    notices: card && "proposals" in card ? [{ code: "proposals", n: card.proposals }] : [],
    error,
  };
}

/** The models that answered in a chat's run in place of its steps' own (A-54), as a turn says them; nothing if none. */
const others = (store: UserStore, run: string): Pick<TurnResult, "instead"> => {
  const instead = store.journal.standIns(run);
  return instead.length ? { instead } : {};
};

/**
 * A message of a page's chat that is an automation (`c.flow`): its run, and the turn kept in the
 * conversation. Refused before it ran (the chat is gone, off, or a run of it is under way), nothing is kept.
 */
export async function chatTurn(
  store: UserStore,
  c: ConversationInfo,
  text: string,
  /** `sent`: the id its device gave the message (`turnSent`). */
  hand: RunHand & { sent?: string },
): Promise<{ result: TurnResult } | { status: number; body: unknown }> {
  const chat = chatAutomationOf(store, c.flow);
  if ("error" in chat) return { status: 409, body: { error: chat.error } };
  // «Memoria» as the version that runs says it (AU-222): 0 sends no `$chat` at all.
  const doc = publishedOf(store, chat.id)?.automation;
  const n = doc ? chatMemoryOf(doc) : CHAT_MEMORY;
  const memory = n > 0 ? chatMemory(store, c.id, n) : undefined;
  const message: ChatMessage = {
    text: { value: text, label: messageLabel(hand), derived: false },
    page: chat.page,
    values: pageValues(store, chat.page),
    ...(memory ? { chat: memory } : {}),
  };
  const r = await runChat(store, chat.id, message, hand);
  if ("error" in r) return { status: r.error === "not-found" ? 404 : 400, body: r };
  if ("refused" in r) return { status: 409, body: { error: r.refused } };
  const kept = replyOf(r.execution);
  const t = turnOf(store, r.run, r.execution, hand.trust);
  const turn = recordTurn(store, {
    id: null,
    conversation: c.id,
    request: text,
    requestLabel: message.text.label,
    run: r.run,
    status: t.status,
    replies: kept,
    pending: t.pending,
    error: t.error,
    at: hand.now,
    device: hand.device,
    ...(hand.sent ? { sent: hand.sent } : {}),
  });
  // Its conversation was deleted while it ran: what it asks goes to the Bandeja.
  if (!turn) askInInbox(store, r.run, hand.now);
  return {
    result: {
      run: r.run,
      status: t.status,
      replies: painted(kept),
      pending: t.pending,
      proposals: t.pending?.kind === "confirm" ? [t.pending.id] : [],
      notices: t.notices,
      ...others(store, r.run),
      error: t.error,
      changed: false,
    },
  };
}

/**
 * The chat's card answered (AU-137): its turn kept as it now stands, the card gone once accepted or declined. Null when
 * the conversation has no turn of that run.
 */
export function chatCardAnswered(
  store: UserStore,
  conversation: string,
  run: string,
  o: { error: string | null; device: string; now: number },
): TurnResult | null {
  const turn = turnOfRun(store, conversation, run);
  if (!turn) return null;
  const replies =
    history(store, conversation, Number.MAX_SAFE_INTEGER).find((h) => h.run === run)?.replies ?? [];
  const pending = o.error ? (chatCardOf(store, run) ?? null) : null;
  const card =
    pending && "proposal" in pending
      ? ({ kind: "confirm", id: pending.proposal, view: pending.view } as const)
      : null;
  recordTurn(store, {
    id: turn.id,
    conversation,
    request: turn.request,
    run,
    status: "done",
    replies,
    pending: card,
    error: o.error,
    at: o.now,
    device: o.device,
  });
  return {
    run,
    status: "done",
    replies: painted(replies),
    pending: card,
    proposals: [],
    notices: [],
    ...others(store, run),
    error: o.error,
    changed: !o.error && undoable(store, run),
  };
}

/**
 * A question of a chat's run answered from its card (AU-222): through the run's own answer (`answerRunGoing`, the one the
 * Bandeja and «Ejecuciones» use, so who may answer and what fits are checked there), the run left to go on, and the
 * turn kept as it then stands: the question and its answer, then what the run answers or asks next. `ask` is the
 * card's id, `step:question`.
 */
export async function chatAskAnswered(
  store: UserStore,
  conversation: string,
  run: string,
  ask: string,
  body: unknown,
  hand: RunHand,
): Promise<{ result: TurnResult } | { status: number; body: unknown }> {
  const r = store.journal.automationRun(run);
  const turn = turnOfRun(store, conversation, run);
  const at = ask.lastIndexOf(":");
  const step = ask.slice(0, at);
  const i = Number(ask.slice(at + 1));
  if (!r || !turn || at < 1 || !Number.isInteger(i))
    return { status: 404, body: { error: "not-found" } };
  const shown = askCard(store, run, hand.trust);
  const given = askGivenOf(body);
  if (!given) return { status: 400, body: { error: "bad-request" } };
  const before =
    history(store, conversation, Number.MAX_SAFE_INTEGER).find((h) => h.run === run)?.replies ?? [];
  const keep = (
    status: TurnResult["status"],
    replies: HistoryTurn["replies"],
    pending: Pending | null,
    error: string | null,
  ): TurnResult => {
    recordTurn(store, {
      id: turn.id,
      conversation,
      request: turn.request,
      run,
      status,
      replies,
      pending,
      error,
      at: hand.now,
      device: hand.device,
    });
    return {
      run,
      status,
      replies: painted(replies),
      pending,
      proposals: pending?.kind === "confirm" ? [pending.id] : [],
      notices: [],
      ...others(store, run),
      error,
      changed: false,
    };
  };
  const done = answerRunGoing(store, r.automation, run, step, i, given, hand);
  if ("gone" in done)
    return {
      result: keep("stopped", before, null, done.cancelled ? "run-cancelled" : "run-expired"),
    };
  if ("refused" in done) return { status: 403, body: { error: done.refused } };
  if ("error" in done) return { status: done.error === "not-found" ? 404 : 400, body: done };
  // The question and his answer stay in the turn as text, as an answered question of the chat does (§3.4, rule 3).
  const asked =
    shown && shown.view.id === ask ? askedOf(store, shown.view, shown.q, given, hand) : null;
  const e = done.going ? await done.going : waitingOf(store, run);
  const t = turnOf(store, run, e, hand.trust);
  const replies = [
    ...before.filter((x) => x.component === "asked"),
    ...(asked ? [asked] : []),
    ...replyOf(e),
  ];
  return { result: keep(t.status, replies, t.pending, t.error) };
}

/**
 * A chat's run that waited ended away from its card (AU-222): its wait's limit passed, it was cancelled, or its question
 * was answered in «Ejecuciones». Its turn, still «waiting», is kept as the run ended: what it answered, or why it
 * stopped, the card gone. A turn its card already keeps (`chatAskAnswered`) is left as it is, and so is one whose run
 * still waits, unless after an «Esperar» or a call (AU-119, AU-112) it now asks: then its question's card comes to the
 * turn. `e`: what the run gave as it ended; null when it was cancelled. `back`: its conversation came back from the trash,
 * and the question it kept may have been answered meanwhile.
 */
export function chatRunEnded(
  store: UserStore,
  run: string,
  e: Stood | null,
  at: number,
  back = false,
): void {
  const turn = turnByRun(store, run);
  if (!turn) return;
  const kept = turnViews(store, turn.conversation).find((t) => t.run === run);
  if (kept?.status !== "waiting" || (e?.state === "waiting" && kept.pending && !back)) return;
  const before =
    history(store, turn.conversation, Number.MAX_SAFE_INTEGER).find((h) => h.run === run)
      ?.replies ?? [];
  const t = e ? turnOf(store, run, e, "personal") : null;
  const now = replyOf(e);
  const same = new Set(now.map((x) => JSON.stringify(x)));
  // Brought back, what it had answered before it waited stays: how it ended says nothing of it.
  const stays = before.filter((x) =>
    back ? !same.has(JSON.stringify(x)) : x.component === "asked",
  );
  const state = store.journal.automationRun(run)?.state;
  recordTurn(store, {
    id: turn.id,
    conversation: turn.conversation,
    request: turn.request,
    run,
    status: t ? t.status : "stopped",
    replies: [...stays, ...now],
    pending: t?.pending ?? null,
    error: t ? t.error : state === "cancelled" ? "run-cancelled" : "run-failed",
    at,
  });
}

/** The run as its wait keeps it, while it still waits for the step's other questions. */
export function waitingOf(store: UserStore, run: string): Execution | null {
  const w = store.journal.automationWait(run);
  return w ? (JSON.parse(w.execution) as Execution) : null;
}

/** A question of the card with his answer, as the turn keeps it: the option he chose by its value, his words as his. */
export function askedOf(
  store: UserStore,
  shown: AskView,
  q: RunQuestion,
  given: NonNullable<ReturnType<typeof askGivenOf>>,
  hand: RunHand,
): HistoryTurn["replies"][number] | null {
  const his = messageLabel(hand);
  const option = (n: number): Val | null => {
    const o = q.options?.[n];
    return o ? valOf(o.text ?? o.value, o.label) : null;
  };
  let answer: Val | null = null;
  if ("yes" in given) answer = valOf(given.yes, his);
  else if ("choice" in given) answer = option(given.choice);
  else if ("choices" in given) {
    const all = given.choices.map(option);
    answer = all.every(Boolean) ? list(all as Val[], his, true) : null;
  } else if ("text" in given) answer = valOf(given.text, his);
  else if ("number" in given) answer = valOf(given.number, his);
  else if ("date" in given) answer = valOf(given.date, his);
  // A file as the turn of before kept it: its row as the screen shows it, by its name.
  else if ("file" in given) answer = fileOnScreen(store, given.file);
  if (!answer) return null;
  return {
    component: "asked",
    data: {
      prompt: valOf(q.text, q.label),
      answer,
      control: { t: "v", value: shown.control, label: CODE, derived: false },
    },
  };
}
