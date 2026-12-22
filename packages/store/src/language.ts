import type { UserStore } from "./store.ts";

/**
 * The language of the person's app, kept in his store: what Boni writes on its own (a notice, the name of something
 * new) is in it. The app says it when it starts and when it changes; Spanish until it has.
 */
export type AppLanguage = "es" | "en";
const LANGUAGE = "app/language";

export const languageOf = (store: Pick<UserStore, "setting">): AppLanguage =>
  store.setting(LANGUAGE) === "en" ? "en" : "es";

/** Keeps it; false when it is none of Boni's languages. */
export function setLanguage(
  store: Pick<UserStore, "setting" | "setSetting">,
  language: unknown,
): boolean {
  if (language !== "es" && language !== "en") return false;
  if (languageOf(store) !== language) store.setSetting(LANGUAGE, language);
  return true;
}

/** The title column of a collection just made. */
export const titleColumn = (store: Pick<UserStore, "setting">): string =>
  languageOf(store) === "en" ? "Title" : "Título";
