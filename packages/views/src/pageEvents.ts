import { type ButtonArgs, buttonArgsOk } from "./buttons.ts";
import type { PageBlock, PageSpec } from "./page.ts";
import type { ControlBlock } from "./pageValues.ts";

/**
 * What a page starts by itself (docs/automatizaciones.md §5.9 and §5.11, AU-116, phase F17): an automation when the
 * owner changes a control by hand («Al cambiar», kept in the control) or opens the page («Al abrir», kept in the page).
 * What it passes is said as a button's (buttons.ts): a literal or `$<a control's id>`. A control removed since leaves the
 * setting as it is, and it is said when it would start: a page is never refused for it.
 */
export const PAGE_EVENTS = ["change", "open"] as const;
export type PageEventKind = (typeof PAGE_EVENTS)[number];

export interface PageEvent {
  /** The automation it starts. */
  flow: string;
  inputs?: ButtonArgs;
  /**
   * The owner's word that this one may start by itself also when it writes his data, uses the AI, or tells or asks
   * people something. Without it such an automation is not started (the server decides it, by the version that runs).
   */
  acts?: true;
}

/** What the setting of an event is called where it is kept: in the control's block, and in the page. */
export const EVENT_KEYS = { change: "onChange", open: "onOpen" } as const;

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Whether an event is well formed: an automation, what it passes, and the owner's word. */
export function pageEventOk(v: unknown): v is PageEvent {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const { flow, inputs, acts, ...rest } = v as Record<string, unknown>;
  return (
    Object.keys(rest).length === 0 &&
    typeof flow === "string" &&
    ID.test(flow) &&
    (inputs === undefined || buttonArgsOk(inputs)) &&
    (acts === undefined || acts === true)
  );
}

/** A block as its copy starts: what it starts by itself, without the word, which was given for the one it is copied from. */
export function blockWithoutWord<B extends { type: string }>(b: B): B {
  const { onChange } = b as { onChange?: PageEvent };
  if (b.type !== "control" || !onChange?.acts) return b;
  const { acts: _word, ...rest } = onChange;
  return { ...b, onChange: rest };
}

/** The same of a whole page: its copy opens at once, before he has seen what it starts. */
export function pageWithoutWord(spec: PageSpec): PageSpec {
  const { onOpen, blocks, ...rest } = spec;
  const { acts: _word, ...open } = onOpen ?? {};
  return {
    ...rest,
    ...(onOpen ? { onOpen: open as PageEvent } : {}),
    blocks: blocks.map(blockWithoutWord),
  };
}

/** One automation a page starts by itself: when, and the control it is of (none when it opens). */
export interface PageEventAt {
  event: PageEventKind;
  control?: ControlBlock;
  start: PageEvent;
}

/** All a page starts by itself: as it opens, then its controls in the page's order. */
export function pageEventsOf(spec: Pick<PageSpec, "blocks" | "onOpen">): PageEventAt[] {
  return [
    ...(spec.onOpen ? [{ event: "open" as const, start: spec.onOpen }] : []),
    ...spec.blocks.flatMap((b: PageBlock): PageEventAt[] =>
      b.type === "control" && b.onChange
        ? [{ event: "change", control: b, start: b.onChange }]
        : [],
    ),
  ];
}

/** What a page starts as it opens, or as one of its controls changes; undefined when nothing is set. */
export const pageEventAt = (
  spec: Pick<PageSpec, "blocks" | "onOpen">,
  event: PageEventKind,
  block?: string,
): PageEventAt | undefined =>
  pageEventsOf(spec).find((e) => e.event === event && e.control?.id === block);
