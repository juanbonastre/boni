/**
 * What Ctrl+Z takes back outside a page's text (task 219): the changes made in a table, a row's properties, a view, a
 * column, «Mis datos» or a chart, each with how to undo it, kept by the place it was made in. Only that place's are
 * undone there: nothing changes where the user is not looking. A page's text has its own history (store.ts).
 */
export interface Step {
  undo: () => unknown;
  /** Ctrl+Shift+Z after it; a step without it cannot be done again. */
  redo?: () => unknown;
  /** A row's own value (its title, a property), which is no part of its page's text. */
  value?: true;
}
interface Kept extends Step {
  place: string;
  at: number;
}
/** One place, or the several in sight at once (a screen and the inbox beside it). */
type Places = string | readonly string[];
const isIn = (places: Places, s: Kept) =>
  typeof places === "string" ? s.place === places : places.includes(s.place);

const LIMIT = 100;
let past: Kept[] = [];
let future: Kept[] = [];

/** A change just made in `place`; what is given back forgets it (undone from its toast, or refused by the server). */
export function addStep(place: string, step: Step): () => void {
  const kept = { ...step, place, at: Date.now() };
  past = [...past, kept].slice(-LIMIT);
  future = future.filter((s) => s.place !== place);
  return () => {
    past = past.filter((s) => s !== kept);
    future = future.filter((s) => s !== kept);
  };
}

/** When the change of `place` that would be undone (or, with `redo`, done again) was made; 0 when there is none. */
export const lastStepAt = (place: Places, redo = false): number =>
  (redo ? future : past).findLast((s) => isIn(place, s))?.at ?? 0;

/** Whether that one is of a row's own value. */
export const lastStepIsValue = (place: Places): boolean =>
  past.findLast((s) => isIn(place, s))?.value === true;

/** Undoes the last change of `place` (or, with `redo`, does again the last one undone); false when there is none. */
export function runStep(place: Places, redo = false): boolean {
  const from = redo ? future : past;
  const step = from.findLast((s) => isIn(place, s));
  if (!step) return false;
  const rest = from.filter((s) => s !== step);
  if (redo) {
    future = rest;
    past = [...past, step];
  } else {
    past = rest;
    if (step.redo) future = [...future, step];
  }
  void (redo ? step.redo : step.undo)?.();
  return true;
}

export function clearSteps() {
  past = [];
  future = [];
}
