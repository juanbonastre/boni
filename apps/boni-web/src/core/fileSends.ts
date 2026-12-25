/**
 * A file sent again because its answer was lost (task 315). The server may have kept it, and sending it again made it
 * twice («foto (2).jpg»). So each file goes with the id its row will have, given here, and one that got no answer keeps
 * it for the next time the same file (its name and its size) is sent to the same place, by «Reintentar» or added again
 * by hand: the server answers the row it made with it. It looks at the bytes too, and says `taken` when that id is not
 * this file's, or its row was deleted since: it goes at once with another. Once answered, the same file added again is
 * another one. A server from before it ignores the id. In memory: an app loaded again starts anew.
 */
import { newId } from "@boni/entities";

/** What an answer says of the file: its row is there, its id is not this file's, or nothing sure. */
export type Heard = "kept" | "taken" | "unsure";

/**
 * The ids sent with no answer yet, by where to and which file: two of one name and size at once have one each. `refused`:
 * the server said once that it was not the file's; it may still be another's of that name and size, and goes at the second.
 */
interface Waiting {
  id: string;
  refused?: boolean;
}
const unanswered = new Map<string, Waiting[]>();

/** Another account comes in: what this one sent is not its. */
export const forgetFiles = (): void => unanswered.clear();

/**
 * `send` with the id for this file. `keep`: its id is kept for the next time also once answered, for a place that takes
 * a file only once (a question: chosen again, its answer did not arrive).
 */
export async function sendFile<T>(
  to: string,
  file: { name: string; size: number },
  send: (id: string) => Promise<T>,
  heard: (answer: T) => Heard,
  keep = false,
): Promise<T> {
  const key = JSON.stringify([to, file.name, file.size]);
  const next = (): Waiting => {
    const [first, ...rest] = unanswered.get(key) ?? [];
    if (rest.length) unanswered.set(key, rest);
    else unanswered.delete(key);
    return first ?? { id: newId("e") };
  };
  const others: Waiting[] = [];
  let at = next();
  let kept = false;
  try {
    let answer = await send(at.id);
    while (heard(answer) === "taken") {
      if (!at.refused) others.push({ id: at.id, refused: true });
      at = next();
      answer = await send(at.id);
    }
    kept = heard(answer) === "kept";
    return answer;
  } finally {
    const left = [...(!kept || keep ? [{ id: at.id }] : []), ...others];
    if (left.length) unanswered.set(key, [...(unanswered.get(key) ?? []), ...left]);
  }
}
