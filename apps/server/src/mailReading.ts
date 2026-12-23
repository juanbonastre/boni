/**
 * A mail's bytes read so that a failure never loses it (A-55, task 165): what cannot be read whole is kept with its
 * headers, or with nothing but the words that say so. Its original is kept beside it as any mail's (task 26).
 */
import { type Message, parseMessage } from "@boni/mail";
import { ATTACHMENT_MAX } from "./fileReading.ts";

/** What a mail that could not be read says instead of its text. */
export const UNREADABLE = "[Boni: no se ha podido leer el contenido de este correo]";

/** The message in `raw`; `partial` when only its beginning came. It never throws. `parse` is the tests' stand-in. */
export function readMail(raw: Uint8Array, partial: boolean, parse = parseMessage): Message {
  try {
    return parse(raw, partial, { keep: ATTACHMENT_MAX });
  } catch (e) {
    // Never its text in the log: the kind of failure is enough to look for it.
    console.error(`mail: a mail could not be read whole (${(e as Error).name})`);
  }
  const only: Partial<Message> = { text: UNREADABLE, format: "none" };
  try {
    return { ...parse(raw.subarray(0, headEnd(raw)), false), ...only };
  } catch {
    return { ...parseMessage(new Uint8Array()), ...only };
  }
}

/** Where a message's headers end: its first empty line. */
function headEnd(raw: Uint8Array): number {
  const b = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  const ends = ["\r\n\r\n", "\n\n"].map((e) => b.indexOf(e)).filter((i) => i >= 0);
  return ends.length ? Math.min(...ends) : 0;
}
