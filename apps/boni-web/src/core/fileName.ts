/**
 * A file's name as it is shown (task 225, problem 541): a character that hides or turns text round is written out, as
 * the confirmation cards do, so «informe⟦U+202E⟧fdp.exe» never reads as a .pdf. The name kept is not touched.
 */
import { type DataType, reveal } from "./agent.ts";

/** An emoji with the joiners and the variation it is made of, which are no trick. */
const EMOJI =
  /(\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\ufe0f|\u200d\p{Extended_Pictographic})*|\ufe0f\u20e3)/u;

export const fileName = (name: string): string =>
  name
    .split(EMOJI)
    .map((part, i) => (i % 2 ? part : reveal(part)))
    .join("");

/** The title of a record of `type`: a file's name when the collection keeps files, else as it is. */
export const titleShown = (
  type: Pick<DataType, "fields"> | null | undefined,
  title: string,
): string => (type?.fields.some((f) => f.type === "file") ? fileName(title) : title);
