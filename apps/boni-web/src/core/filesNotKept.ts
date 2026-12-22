/**
 * Files pasted, dropped or chosen that Boni could not keep (task 217, problems 72 and 73): one notice names them all
 * and says of each why, so none of them goes without a word and a lost connection is called that.
 */
import { ApiError, OfflineError, TimeoutError } from "./api.ts";

export type FileWhy = "big" | "empty" | "name" | "offline" | "slow" | "refused" | "unplaced";
export interface NotKept {
  name: string;
  why: FileWhy;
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
  const one = (f: NotKept) => t("file.lost.one", { name: f.name, why: t(`file.why.${f.why}`) });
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
