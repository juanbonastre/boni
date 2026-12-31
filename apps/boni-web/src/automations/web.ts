/**
 * «Consultar una web» on the screen, as data and words (docs/internet.md §4, IN-01 to IN-13): its address in the pieces
 * its editor paints, the day put in one of them, its permission, whether a test really asks, and what «Publicar» says of
 * each site. Pure: the server makes the request and decides whether it may.
 */
import {
  type Automation,
  addressFault,
  addressOf,
  loweredWeb,
  type ParamValue,
  pathKeys,
  type Step,
  WEB_PARAMS,
  WEB_TYPE,
  type WebDay,
  type WebDayForm,
  type WebList,
  type WebPart,
  type WebSite,
  webAllowed,
  webParts,
  webPrint,
  websFrom,
} from "@boni/automations";
import type { T } from "../i18n.ts";
import { stepsBefore, triggerFor } from "./panel.ts";
import type { EditorState } from "./state.ts";
import { ruleWords } from "./words.ts";

export type WebDayPart = Exclude<WebPart, string>;

/** The address as its editor has it: a text, and after it a day and another text, as many times as there are days. */
export interface Slots {
  texts: string[];
  days: WebDayPart[];
}

export function slotsOf(value: ParamValue | undefined): Slots {
  const out: Slots = { texts: [""], days: [] };
  for (const p of webParts(value ?? []) ?? []) {
    if (typeof p === "string") out.texts[out.texts.length - 1] += p;
    else {
      out.days.push(p);
      out.texts.push("");
    }
  }
  return out;
}

/** The same as the step keeps it: no empty text, and no space, which an address never has. */
export function partsOf({ texts, days }: Slots): WebPart[] {
  return texts.flatMap((text, i) => {
    const own = text.replace(/\s/g, "");
    const day = days[i];
    return [...(own ? [own] : []), ...(day ? [day] : [])];
  });
}

/** A day written in an address, as the site's own example brings it, and how each is written. */
const WRITTEN = /\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}|\d+/g;
function formOf(text: string): WebDayForm | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return "iso";
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return "slashes";
  return /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(text) ? "digits" : null;
}

/** Where a day goes: a place of one of the texts, or a stretch of it. */
export interface SlotAt {
  text: number;
  from: number;
  to: number;
}

/**
 * «Poner el día»: in place of what is selected; with nothing selected, of the first day written in the address, in its
 * own form; and with none, where the caret was. It is today until he says another.
 */
export function withDay(slots: Slots, at: SlotAt): Slots {
  const chosen = at.from < at.to ? at : (dayWritten(slots) ?? at);
  const text = slots.texts[chosen.text] ?? "";
  const day: WebDayPart = {
    day: "today",
    as: formOf(text.slice(chosen.from, chosen.to)) ?? "iso",
  };
  return {
    texts: slots.texts.flatMap((x, i) =>
      i === chosen.text ? [text.slice(0, chosen.from), text.slice(chosen.to)] : [x],
    ),
    days: [...slots.days.slice(0, chosen.text), day, ...slots.days.slice(chosen.text)],
  };
}
function dayWritten({ texts }: Slots): SlotAt | null {
  for (const [text, own] of texts.entries())
    for (const m of own.matchAll(WRITTEN))
      if (formOf(m[0])) return { text, from: m.index, to: m.index + m[0].length };
  return null;
}

/** Without that day: the two texts beside it are one again. */
export function withoutDay({ texts, days }: Slots, i: number): Slots {
  return {
    texts: texts.flatMap((x, j) =>
      j === i ? [`${x}${texts[i + 1] ?? ""}`] : j === i + 1 ? [] : [x],
    ),
    days: days.filter((_, j) => j !== i),
  };
}

export const withDayAs = (
  slots: Slots,
  i: number,
  change: { day: WebDay } | { as: WebDayForm },
): Slots => ({ ...slots, days: slots.days.map((d, j) => (j === i ? { ...d, ...change } : d)) });

/** The whole address in words, each day apart from its text: «https://…?date=[hoy: AAAA-MM-DD]». */
export const addressWords = (t: T, value: ParamValue): string =>
  (webParts(value) ?? [])
    .map((p) =>
      typeof p === "string" ? p : `[${t(`auto.web.day.${p.day}`)}: ${t(`auto.web.as.${p.as}`)}]`,
    )
    .join("");

/** His permission for the address it has now (IN-07), or without it. */
export function allowed(draft: Automation, step: string, on: boolean): Automation {
  return {
    ...draft,
    steps: draft.steps.map((s) => {
      if (s.id !== step || s.type !== WEB_TYPE) return s;
      const parts = addressOf(s);
      const { [WEB_PARAMS.allowed]: _had, ...params } = s.params;
      return on && parts && !addressFault(parts)
        ? { ...s, params: { ...params, [WEB_PARAMS.allowed]: webPrint(parts) } }
        : { ...s, params };
    }),
  };
}

/** Another address has no permission: it goes with the one it was given for. */
export const withoutPermission = (params: Step["params"], type: string, key: string) => {
  if (type !== WEB_TYPE || key !== WEB_PARAMS.address) return params;
  const { [WEB_PARAMS.allowed]: _had, ...rest } = params;
  return rest;
};

/** A step pasted or duplicated is a new one: its address stays, and he allows it again. */
export const pastedWeb = (s: Step): Step => (s.type === WEB_TYPE ? loweredWeb(s, true) : s);

/** A list of the answer by where it is: «precios › horas»; the answer itself, when it is the list. */
export const listName = (t: T, path: string): string =>
  pathKeys(path).join(" › ") || t("auto.web.whole");

/** The same with how many it had in the last test and its first fields. */
export function listWords(t: T, l: WebList, locale: string): string {
  const fields = `${l.fields.slice(0, 4).join(", ")}${l.fields.length > 4 ? "…" : ""}`;
  return t("auto.web.list", { name: listName(t, l.path), n: l.n.toLocaleString(locale), fields });
}

/**
 * Whether a test really asks a web (IN-01), which its button says: the whole one from `trigger`; or one step's, when it is
 * the web or hangs from one with nothing kept that serves.
 */
export function reallyAsks(
  state: Pick<EditorState, "draft" | "tests" | "pins">,
  step: string | null,
  trigger = triggerFor(state.draft, step),
): boolean {
  if (!trigger) return false;
  const before = step === null ? null : new Set(stepsBefore(state.draft, step));
  return websFrom(state.draft, trigger).some((w) => {
    if (state.pins[w.id] || !webAllowed(w)) return false;
    if (before === null || w.id === step) return true;
    const kept = state.tests[w.id];
    return before.has(w.id) && (kept?.state !== "done" || kept.stale);
  });
}

/** What «Publicar» says of each site (IN-08): what is asked, when, and what the site gets to know. */
export function siteLines(t: T, sites: readonly WebSite[], draft: Automation): string[] {
  return sites.map(({ host, triggers }) => {
    const when = triggers.flatMap((id) => {
      const s = draft.steps.find((x) => x.id === id);
      if (!s) return [];
      if (s.type !== "schedule") return [t("auto.web.byHand")];
      const rules = Array.isArray(s.params.rules) ? s.params.rules : [];
      return rules.map((r) => lowerFirst(ruleWords(t, r as Record<string, ParamValue>)));
    });
    const said = [...new Set(when)].join(", ");
    return `${t(said ? "auto.web.can.when" : "auto.web.can", { host, when: said })} ${t("auto.web.sees")}`;
  });
}
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
