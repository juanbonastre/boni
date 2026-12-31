/**
 * The one list of what may start an automation (docs/automatizaciones.md §5.11, AU-139, phase F18): the triggers a
 * document has and, of a «Disparado por el usuario», who else may start it («La pueden iniciar», AU-111). «Se inicia»,
 * the map, the assistant and the MCP read it. A new trigger, or a new option of «La pueden iniciar», is added here, and a
 * test holds the list to the catalogue. Which button, which control or which other automation uses it is said by its
 * other halves: what in a page uses it (packages/views `pageUses.ts`) and what calls what (`callsOf`).
 */
import { BONI_TRIGGERS } from "./boni.ts";
import { FAILURE_TYPE, FROM_AUTOMATIONS } from "./calls.ts";
import { CHANGE_TYPE, UPLOAD_TYPE } from "./changes.ts";
import type { Automation, Step } from "./format.ts";
import { START_FROM } from "./pageShow.ts";
import { SITUATION_TYPE } from "./situation.ts";

/** «La pueden iniciar» (AU-111), beside pages and other automations: the assistant, when he asks for it (AU-142). */
export const FROM_ASSISTANT = "assistant";

const MANUAL = "manual";

/** What starts an automation: its trigger's type and, for one that others may start by hand's trigger, who. */
export const STARTERS = {
  /** Him, from Boni: «Ejecutar». */
  hand: { trigger: MANUAL, open: null },
  /** His pages: a button, a control he changes, a page that opens, a table's row, a block that takes its data. */
  page: { trigger: MANUAL, open: "page" },
  /** Another automation, by «Llamar automatización». */
  automation: { trigger: MANUAL, open: FROM_AUTOMATIONS },
  /** The assistant, in his conversation, when he asks for it and says yes on its card. */
  assistant: { trigger: MANUAL, open: FROM_ASSISTANT },
  /** The clock, at its hours. */
  schedule: { trigger: "schedule", open: null },
  /** Another automation that failed. */
  failure: { trigger: FAILURE_TYPE, open: null },
  /** A row of a collection made, changed or put in the trash (AU-113). */
  change: { trigger: CHANGE_TYPE, open: null },
  /** A file put in a collection (AU-117). */
  upload: { trigger: UPLOAD_TYPE, open: null },
  /** A situation of his begins or ends (D-127). */
  situation: { trigger: SITUATION_TYPE, open: null },
  /** A mail that arrives. */
  mail: { trigger: BONI_TRIGGERS.mail, open: null },
  /** A message in a page's chat. */
  chat: { trigger: BONI_TRIGGERS.chat, open: null },
  /** Boni's code, for its own automations. */
  mailbox: { trigger: BONI_TRIGGERS.mailbox, open: null },
  decisions: { trigger: BONI_TRIGGERS.decisions, open: null },
  spending: { trigger: BONI_TRIGGERS.spending, open: null },
} as const satisfies Record<string, { trigger: string; open: string | null }>;
export type Starter = keyof typeof STARTERS;

/** Whether a «Disparado por el usuario» lets `who` start it, besides him. */
const opensTo = (s: Step, who: string): boolean => {
  const from = s.type === MANUAL ? s.params[START_FROM] : undefined;
  return Array.isArray(from) && from.includes(who);
};

/** What may start a document, trigger by trigger, in the list's order. */
export const startersOf = (a: Pick<Automation, "steps">): { by: Starter; step: string }[] =>
  a.steps.flatMap((s) =>
    (Object.keys(STARTERS) as Starter[]).flatMap((by) => {
      const { trigger, open } = STARTERS[by];
      return s.type === trigger && (open === null || opensTo(s, open)) ? [{ by, step: s.id }] : [];
    }),
  );

/** The trigger the assistant starts it by (AU-142): a «Disparado por el usuario» open to it. */
export const assistantTrigger = (a: Pick<Automation, "steps">): Step | undefined =>
  a.steps.find((s) => opensTo(s, FROM_ASSISTANT));
