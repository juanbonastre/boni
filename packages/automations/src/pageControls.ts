/**
 * «Leer valores» and «Poner valor» (docs/automatizaciones.md §5.11, AU-134, phase F17): the steps that work with the
 * controls of one of the owner's pages. The page and the control are fixed in the step, by their ids.
 *
 * «Leer valores» gives one row with what each control holds as the step runs, a field per control: an option by its name
 * and a record by its title, as a button passes them; one that holds nothing is null and, in a search, everything.
 * «Poner valor» makes a control hold a value of its kind, or nothing. It never starts what the page starts by itself: that
 * is only the owner's hand (`PageEvent`), so no automation can start itself by changing the control that started it. What
 * he changed after a run of his page began stays as he left it. In a test nothing changes.
 */
import type { Label, Labeled } from "@boni/entities";
import type { Step } from "./format.ts";
import { PeopleFault } from "./people.ts";
import type { Cell, FieldLabel } from "./rows.ts";

export const PAGE_READ_TYPE = "pageRead";
export const PAGE_SET_TYPE = "pageSet";

/** Their parameters by key: the page, its control (by id), and the value. */
export const CONTROL_PARAMS = { page: "page", control: "control", value: "value" } as const;

/** What a control holds, as the page keeps it: "" for nothing. */
export type HeldValue = string | number;

/** What a page's controls hold now. */
export interface ControlsRead {
  /** By control: as a person says them (an option's name, a record's title). */
  json: Record<string, Cell>;
  label: Label;
  /** The ones with another label, and the ones that hold nothing (`any`). */
  fields: Record<string, FieldLabel>;
  /** The same, as the page keeps them: what a result shown in the page is of. */
  held: Record<string, HeldValue>;
}

/** What came of putting a value in a control. */
export type ControlSet =
  /** It holds it (in a test, it would); `said`: as he reads it. `kept`: he changed it meanwhile, so it stays as it was. */
  | { held: HeldValue; said: string; kept?: true }
  /**
   * The page or its control is not there, the value is none of the control's, it is a text from outside, or it is of what
   * the owner keeps from the models (`closed`).
   */
  | { refused: "noControl" | "value" | "outside" | "closed" };

/** How these steps reach the controls: part of `PagesPort`. */
export interface ControlsPort {
  /** The ids of a page's controls; undefined: no such page. */
  ids(page: string): readonly string[] | undefined;
  read(page: string): ControlsRead | undefined;
  /**
   * `mine`: what this run put in it before, if it did, which is no change of the owner's. `read`: what the run read in it
   * first, if it did. `test`: nothing is saved.
   */
  set(
    of: { page: string; control: string; value: Cell },
    label: Label,
    o: { test: boolean; mine?: HeldValue; read?: HeldValue },
  ): ControlSet;
}

/** What a «Leer valores» read, kept with its step. */
export interface ControlsReadRecord {
  page: string;
  held: Record<string, HeldValue>;
}
/** What a «Poner valor» did, kept with its step: `set`, false in a test. */
export interface ControlSetRecord {
  page: string;
  control: string;
  held: HeldValue;
  said: string;
  set: boolean;
  kept?: true;
}

const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
/** The page a «Leer valores» or a «Poner valor» names. */
export const pageOfStep = (step: Step): string | undefined =>
  text(step.params[CONTROL_PARAMS.page]);

const noPage = () =>
  new PeopleFault("the page is not there", {
    code: "values.noPage",
    param: CONTROL_PARAMS.page,
  });

/** What the page a step names holds, or why it cannot be read. */
export function readControls(port: ControlsPort, step: Step): ControlsRead & { page: string } {
  const page = pageOfStep(step);
  const got = page && port.read(page);
  if (!page || !got) throw noPage();
  return { page, ...got };
}

/**
 * Puts `value` in the control a step names. A text from outside goes into no control: the page's text would be taken for
 * the owner's from his next change of the page on; an option, a month, a period or a number is one of a closed kind.
 * Nothing he keeps from the models goes into one either: they read his pages (AU-166).
 */
export function setControl(
  port: ControlsPort,
  step: Step,
  value: Labeled<Cell>,
  label: Label,
  o: { test: boolean; mine?: HeldValue; read?: HeldValue },
): ControlSetRecord {
  const page = pageOfStep(step);
  const control = text(step.params[CONTROL_PARAMS.control]);
  if (!page || !port.ids(page)) throw noPage();
  const got = control ? port.set({ page, control, value: value.value }, label, o) : undefined;
  if (!control || !got || ("refused" in got && got.refused === "noControl"))
    throw new PeopleFault("the control is not there", {
      code: "set.noControl",
      param: CONTROL_PARAMS.control,
    });
  if ("refused" in got)
    throw new PeopleFault("the control does not take that value", {
      code: `set.${got.refused as "value" | "outside" | "closed"}`,
      param: CONTROL_PARAMS.value,
    });
  return { page, control, ...got, set: !o.test && !got.kept };
}
