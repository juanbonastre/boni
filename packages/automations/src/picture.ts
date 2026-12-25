/**
 * An automation as a picture of its steps (docs/sistema.md §4.4, task 300): each step by what its card says and the arrows
 * between them, and nothing else of it. Boni's map unfolds one from this: the version that runs, as the server sends it,
 * or the version a run ran, as the app has its document.
 */
import { BONI_READER_TYPE, boniPiece } from "./boni.ts";
import { AI_CATEGORY, outputsOf, ruleNamesOf, specOf } from "./catalogue.ts";
import type { Automation, Step } from "./format.ts";

export interface StepsGraph {
  /** `collection`: the key its settings name, when they name one. `ai`: it asks a model. */
  steps: {
    id: string;
    type: string;
    name?: string;
    off?: true;
    ai?: true;
    collection?: string;
  }[];
  /** A step's arrows in the order of its outputs. `name`: the output's own, a rule's of «Elegir rama». */
  arrows: { from: string; output: string; name?: string; to: string }[];
}

/** Whether a step asks a model: an AI step, or a piece of Boni's that calls a reader. */
const asksModel = (s: Step): boolean =>
  specOf(s.type)?.category === AI_CATEGORY ||
  s.type === BONI_READER_TYPE ||
  !!boniPiece(s.type)?.params.includes("model");

export function graphOf(a: Pick<Automation, "steps" | "arrows">): StepsGraph {
  const steps = new Map(
    a.steps.map((s, n) => [s.id, { n, outputs: outputsOf(s), names: ruleNamesOf(s) }]),
  );
  /** A step's place in the document, then its output's in the step (one it no longer has, last). */
  const rank = ({ from }: Automation["arrows"][number]): [number, number] => {
    const s = steps.get(from.step);
    const i = s?.outputs.indexOf(from.output) ?? -1;
    return [s?.n ?? steps.size, i < 0 ? Number.MAX_SAFE_INTEGER : i];
  };
  return {
    steps: a.steps.map((s) => ({
      id: s.id,
      type: s.type,
      ...(s.name ? { name: s.name } : {}),
      ...(s.settings?.off ? { off: true as const } : {}),
      ...(asksModel(s) ? { ai: true as const } : {}),
      ...(typeof s.params.collection === "string" && s.params.collection
        ? { collection: s.params.collection }
        : {}),
    })),
    arrows: [...a.arrows]
      .sort((x, y) => {
        const [a, b] = [rank(x), rank(y)];
        return a[0] - b[0] || a[1] - b[1];
      })
      .map(({ from, to }) => {
        const name = steps.get(from.step)?.names.get(from.output);
        return { from: from.step, output: from.output, ...(name ? { name } : {}), to: to.step };
      }),
  };
}
