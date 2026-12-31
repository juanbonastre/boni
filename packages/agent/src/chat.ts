/**
 * A page's chat (docs/sistema.md §4.6 point 6, docs/conversacion.md §3.2, D-61): a flow whose trigger is «Chat» (the
 * page it is on, its welcome and its buttons) and whose plan is one «Agente» step (its instructions and the actions it
 * may use, from a fixed list). A new one is drawn so and kept as the automation it translates to (newChat.ts); one of
 * before is read so as it is converted. What it does is then the automation's: only that page and the collections it
 * shows (P26), its figures the code's (AU-137).
 */
/**
 * What a page's chat may do, at most: read the page's figures as the server computes them (with its values), read
 * and count the collections it shows, change the page's values, and add a block to the page over one of those
 * collections (confirmed first, P27). A chat's step names some of these; nothing else
 * is ever offered or allowed to it (P26).
 */
export const CHAT_ACTIONS = [
  "pages.figures",
  "entities.query",
  "entities.aggregate",
  "pages.set_value",
  "pages.add_block",
] as const;
export type ChatAction = (typeof CHAT_ACTIONS)[number];
/**
 * What a chat writes without asking: the page's values, which only change what the page shows. Anything else it
 * writes (a block it adds to the page) is shown on a card and done only when the owner confirms it (P27, D-62).
 */
export const CHAT_UNASKED: readonly ChatAction[] = ["pages.set_value"];

export const CHAT_LIMITS = {
  welcome: 400,
  buttons: 6,
  label: 40,
  text: 300,
} as const;

/** A button of the chat: its label, and what pressing it writes in the chat as the owner's message. */
export interface ChatButton {
  label: string;
  text: string;
}
/** The «Chat» trigger: the page it is on, what it says before anything is written, and its buttons. */
export interface ChatTrigger {
  page: string;
  welcome: string;
  buttons: ChatButton[];
}
/** The «Agente» step: what it is told (English or the owner's words) and the actions it may use. */
export interface AgentStep {
  id: string;
  op: "agent";
  instructions: string;
  actions: ChatAction[];
}

const PAGE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const only = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k));
const short = (v: unknown, max: number, empty = false) =>
  typeof v === "string" && v.length <= max && (empty || v.trim().length > 0);

/** The chat a trigger is, or null when it is no chat or not a well-formed one. */
export function chatTrigger(trigger: unknown): ChatTrigger | null {
  if (!isObj(trigger) || !only(trigger, ["chat"]) || !isObj(trigger.chat)) return null;
  const c = trigger.chat;
  if (!only(c, ["page", "welcome", "buttons"])) return null;
  if (typeof c.page !== "string" || !PAGE_ID.test(c.page)) return null;
  if (!short(c.welcome ?? "", CHAT_LIMITS.welcome, true)) return null;
  const buttons = c.buttons ?? [];
  if (!Array.isArray(buttons) || buttons.length > CHAT_LIMITS.buttons) return null;
  for (const b of buttons)
    if (
      !isObj(b) ||
      !only(b, ["label", "text"]) ||
      !short(b.label, CHAT_LIMITS.label) ||
      !short(b.text, CHAT_LIMITS.text)
    )
      return null;
  return {
    page: c.page,
    welcome: (c.welcome as string | undefined) ?? "",
    buttons: (buttons as ChatButton[]).map((b) => ({ label: b.label, text: b.text })),
  };
}

/**
 * What a new chat is told until the owner says what it is for (task 361). How a page is read and changed is not here:
 * it is the same for all of them (rounds.ts `PAGE_PROMPT`), and what matters is the code's (P26, AU-137).
 */
export const CHAT_INSTRUCTIONS =
  "Answer the user's questions about what this page shows, with the figures it computes.";
/** What the chats made before task 361 were born with: they too have nobody's instructions. */
export const CHAT_INSTRUCTIONS_BEFORE =
  "You answer in the chat of one of the owner's pages. To answer a question about what the page shows, first set the page's controls with pages.set_value (by the control's name, as the screen lists them) so the page shows what he asks, then read the figure with pages.figures (the block whose numbers answer it, by its id) and reply with that figure by ref, with how many rows it counts (count) by ref too. When he asks for something new on the page (a number, a chart, a table, a control), add it with pages.add_block over one of the collections the page shows; he confirms it on a card. Never write a number yourself.";

/** A chat flow's plan, with its one «Agente» step. */
export const chatPlan = (
  instructions: string = CHAT_INSTRUCTIONS,
  actions: readonly ChatAction[] = CHAT_ACTIONS,
) => ({
  version: 1 as const,
  steps: [{ id: "agente", op: "agent" as const, instructions, actions: [...actions] }],
});

/**
 * Where a chat's run is decided (policy P26): the actions its step gives, the page it is on and the collections that
 * page shows (by id). The agent resolves each `type` argument to its collection's id for the policy.
 */
export interface ChatScope {
  actions: readonly string[];
  page: string;
  types: readonly string[];
}
