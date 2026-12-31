/**
 * The account leaving this window (task 221, problems 119 and 230): signed out here or in another tab, or its session
 * no longer taken by the server. Nothing of it stays on the screen nor in the device's copies; what was typed and not
 * sent does, put aside for its account's next sign-in and never shown to another one's.
 */
import type { ClientSettings } from "../host.ts";
import type { State } from "../store.ts";
import { readKept } from "./boniWindow.ts";
import { both, type Drafts, withQueued } from "./drafts.ts";
import { pointKey } from "./pointing.ts";
import type { QueuedAction } from "./queue.ts";
import { readJson, type TextStore } from "./storage.ts";

type Session = Pick<ClientSettings, "serverUrl" | "hasToken" | "sessionEnded">;

/** Whether an account is in: its session is the server's too, as far as it is known here. */
export const inAccount = (s: Session) => Boolean(s.serverUrl && s.hasToken && !s.sessionEnded);
/** Whether one was in, and is no longer: the server is known and there is no session of it. */
export const signedOut = (s: Session) => Boolean(s.serverUrl) && !inAccount(s);

/** What the window shows of an account, as it is before anyone signs in. */
export const nobody = (): Partial<State> => ({
  view: { kind: "home" },
  tab: "home",
  trail: [],
  ahead: [],
  home: null,
  editPreview: null,
  options: {},
  chartSpecs: [],
  deleting: [],
  shortcuts: [],
  deletingShortcuts: [],
  catalog: null,
  widgets: [],
  rowTicks: {},
  pending: 0,
  rejected: [],
  loadError: null,
  toast: null,
  chat: [],
  chatBusy: false,
  chatsAway: {},
  chatQueue: [],
  conversations: null,
  pageChats: {},
  pageChatEdits: {},
  pageChatAsked: null,
  conversationId: null,
  chatDrafts: {},
  chatUploads: {},
  tableUploads: {},
  pointing: false,
  live: null,
  modelChoices: {},
  chatList: false,
  today: null,
  todayLeft: [],
  rowHistory: false,
  longNotes: {},
  held: [],
  pages: null,
  page: null,
  pageFocus: null,
  chartForPage: null,
  movingPage: null,
  yourViews: null,
  findOpen: false,
  trash: null,
  trashNext: null,
  trashColumns: null,
  fileUse: null,
  seriesAsk: null,
  fileChoice: null,
  dataTypes: null,
  functions: null,
  dataUsage: null,
  tree: null,
  recent: [],
  fold: { sections: [], branches: [], pages: [] },
  rows: {},
  tables: {},
  fromCopy: {},
  openedNote: null,
  row: null,
  rowDoc: null,
  side: null,
  inSide: false,
  related: null,
  historyMarks: null,
  blockSel: null,
  inbox: [],
  requests: [],
  cellNotices: [],
  instructionNotices: [],
  habitNotices: [],
  inboxOpen: false,
  boniWindow: "closed",
  chosenRows: {},
  tableNow: {},
  runOpen: null,
  chatAbout: null,
  screenLight: null,
  boniFilter: null,
  runs: [],
  accuracy: [],
  autoAccept: null,
});

/** What was typed and not sent, by whom: a conversation's draft, a note too long to save, a capture in the queue. */
export interface Aside {
  drafts: Drafts;
  longNotes: Record<string, string>;
  queue: QueuedAction[];
}
type KeptAside = Aside & { by: string };
export const ASIDE_FILE = "set-aside.json";

const isRecord = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const texts = (x: unknown) =>
  Object.fromEntries(
    Object.entries(isRecord(x) ? x : {}).filter(
      (e): e is [string, string] => typeof e[1] === "string",
    ),
  );
async function kept(store: TextStore): Promise<KeptAside[]> {
  const list = await readJson<unknown>(store, ASIDE_FILE).catch(() => null);
  return (Array.isArray(list) ? list : []).filter(isRecord).flatMap((a) =>
    typeof a.by === "string"
      ? [
          {
            by: a.by,
            drafts: readKept({ drafts: a.drafts }).drafts,
            longNotes: texts(a.longNotes),
            queue: Array.isArray(a.queue)
              ? a.queue.filter((q) => isRecord(q) && isRecord(q.request))
              : [],
          },
        ]
      : [],
  );
}
const save = (store: TextStore, list: KeptAside[]) =>
  list.length ? store.write(ASIDE_FILE, JSON.stringify(list)) : store.remove(ASIDE_FILE);

/** What was left in one conversation's bar by two tabs, which may have had the same lines in it. */
function bothDrafts(had: Drafts, more: Drafts): Drafts {
  const all = { ...had };
  const holds = (a: string, b: string) => !b || `\n${a}\n`.includes(`\n${b}\n`);
  for (const [conversation, d] of Object.entries(more)) {
    const was = had[conversation];
    if (!was) all[conversation] = d;
    else
      all[conversation] = {
        text: holds(d.text, was.text)
          ? d.text
          : holds(was.text, d.text)
            ? was.text
            : `${was.text}\n${d.text}`,
        pointed: [
          ...was.pointed,
          ...d.pointed.filter((p) => !was.pointed.some((w) => pointKey(w.ref) === pointKey(p.ref))),
        ],
        ...both(was.unheard, d.unheard),
      };
  }
  return all;
}

/**
 * Kept for `by`, with what it had there already (another tab left it at the same moment). `back`: messages that were on
 * their way and did not arrive, written before all that.
 */
export async function putAside(
  store: TextStore,
  by: string,
  what: Aside,
  back: Parameters<typeof withQueued>[1] = [],
): Promise<void> {
  if (![what.drafts, what.longNotes, what.queue, back].some((x) => Object.keys(x).length)) return;
  const list = await kept(store);
  const had = list.find((a) => a.by === by);
  const mine = new Set(what.queue.map((q) => q.request.client_id));
  await save(store, [
    ...list.filter((a) => a !== had),
    {
      by,
      drafts: withQueued(bothDrafts(had?.drafts ?? {}, what.drafts), back),
      longNotes: { ...had?.longNotes, ...what.longNotes },
      queue: [...(had?.queue ?? []).filter((q) => !mine.has(q.request.client_id)), ...what.queue],
    },
  ]);
}

/** One capture out of what was kept for `by`: the server answered it after its account had left (task 332). */
export async function notAside(store: TextStore, by: string, clientId: string): Promise<void> {
  const list = await kept(store);
  const without = (a: Aside) => a.queue.filter((q) => q.request.client_id !== clientId);
  if (list.some((a) => a.by === by && without(a).length < a.queue.length))
    await save(
      store,
      list.map((a) => (a.by === by ? { ...a, queue: without(a) } : a)),
    );
}

/** What was kept for `by`, out of the device: it is that account's window's again. */
export async function takeAside(store: TextStore, by: string): Promise<Aside | null> {
  const list = await kept(store);
  const mine = list.find((a) => a.by === by);
  if (!mine) return null;
  await save(
    store,
    list.filter((a) => a !== mine),
  );
  return mine;
}
