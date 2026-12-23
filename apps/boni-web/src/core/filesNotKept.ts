/**
 * Files pasted, dropped or chosen that Boni could not keep (task 217, problems 72 and 73): one notice names them all
 * and says of each why, so none of them goes without a word and a lost connection is called that.
 */
import { ApiError, OfflineError, TimeoutError } from "./api.ts";
import { fileName } from "./fileName.ts";

export type FileWhy = "big" | "empty" | "name" | "offline" | "slow" | "refused" | "unplaced";
export interface NotKept {
  name: string;
  why: FileWhy;
}

/** The longest a file's name goes to the server (it takes 200; a number may follow, for one that is taken). */
const NAME_MAX = 180;
/**
 * A file's name as the server takes it (task 223): one name, no folder, not hidden, not too long; its extension kept,
 * so it is still an image. `fallback`, for one with nothing left, or with only its extension («.png»). Two that end up alike are told apart by the server.
 */
export function acceptedName(raw: string, fallback: string): string {
  const bare = /^[\s.]*(\.(?:png|jpe?g|gif|webp|avif|svg|heic|pdf))$/i.exec(raw)?.[1];
  if (bare) return fallback + bare;
  const name = raw
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a name has none
    .replace(/[/\\\u0000-\u001f]+/g, "-")
    .replace(/^[\s.]+/, "")
    .trim();
  if (!name) return fallback;
  if (name.length <= NAME_MAX) return name;
  const ext = /\.[^.\s]{1,12}$/.exec(name)?.[0] ?? "";
  let base = "";
  for (const c of name.slice(0, name.length - ext.length)) {
    if (base.length + c.length + ext.length > NAME_MAX) break;
    base += c;
  }
  return base.trimEnd() + ext;
}

/** Why a file cannot even be sent: nothing in it, or over the limit. */
export const unsendable = (size: number, max: number): FileWhy | null =>
  size === 0 ? "empty" : size > max ? "big" : null;

/** Why a file that was sent was not kept. */
export function whyNotKept(e: unknown): FileWhy {
  if (e instanceof TimeoutError) return "slow";
  if (e instanceof OfflineError) return "offline";
  if (e instanceof ApiError && e.code === "too-big") return "big";
  if (e instanceof ApiError && e.code === "bad-name") return "name";
  return "refused";
}

/** The names a notice shows before it only counts the rest. */
const NAMED = 4;

/** The notice: «No se guardó…», with each file and its reason. */
export function notKeptText(
  t: (key: string, params?: Record<string, string | number>) => string,
  files: readonly NotKept[],
): string {
  const one = (f: NotKept) =>
    t("file.lost.one", { name: fileName(f.name), why: t(`file.why.${f.why}`) });
  if (files.length === 1) return t("file.lost", { list: one(files[0] as NotKept) });
  const rest = files.length - NAMED;
  return t("file.lostN", {
    n: files.length,
    list: [
      ...files.slice(0, NAMED).map(one),
      ...(rest > 0 ? [t("file.lost.more", { n: rest })] : []),
    ].join("; "),
  });
}
