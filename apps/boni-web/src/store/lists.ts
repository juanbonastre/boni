/**
 * What is kept on the device and the lists everything asks for: the options, the server's screens and the pages.
 */

import type { DataType, PageInfo } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import type { Option } from "../core/contract.ts";
import { formOf } from "../core/shortcuts.ts";
import { api, away, ownWindow, setListsMissed } from "./connection.ts";
import { withMade } from "./editing.ts";
import { HELD_FILE, orKept, pagesOver } from "./kept.ts";
import { FILES, get, OPTION_LIST_LIMIT, quickButtons, sayTray, set, store } from "./state.ts";

// ---------- the server's screens and lists ----------
/** What the device remembers of the main window: where it was, its sidebar and its conversation. */
const OF_MAIN: readonly string[] = [FILES.lastPage, FILES.recent, FILES.sidebar, FILES.boniWindow];
export async function keep(file: string, value: unknown) {
  if (ownWindow && OF_MAIN.includes(file)) return;
  // Nobody is in: nothing of an account is written, but what waits for it.
  if (away && file !== HELD_FILE) return;
  await store.write(file, JSON.stringify(value)).catch(() => undefined);
}

/** A source's list as the server has it now, kept on the device: without network a form still needs its lists (I-51). */
export async function askOptions(source: string): Promise<Option[]> {
  const list = await api.options(source, "", OPTION_LIST_LIMIT);
  set((s) => ({ options: { ...s.options, [source]: list } }));
  // One after another: several lists come at once, and an older file must not end last.
  optionsKept = optionsKept.then(() => keep(FILES.options, get().options));
  return list;
}
let optionsKept = Promise.resolve();

/**
 * The whole list of a source (categories, people: tens of items), filtered here. The one known answers at once, and is
 * asked for again behind it: what was made since is in `options`, which an open list follows (task 244).
 */
export async function optionList(source: string, query = ""): Promise<Option[]> {
  if (query) return api.options(source, query, OPTION_LIST_LIMIT);
  const known = get().options[source];
  const asked = askOptions(source);
  if (!known) return asked;
  asked.catch(() => undefined); // offline: the one known stays
  return known;
}

/** A server screen (a form), kept on the device for the next time. */
export async function loadScreen(id: string) {
  const screen = await api.screen(id);
  set((s) => ({ screens: { ...s.screens, [id]: screen } }));
  await keep(FILES.screens, get().screens);
  return screen;
}

/** A form whose collection went goes from this device too; one that could not be read now stays. */
export const noScreen = (id: string) => (e: unknown) => {
  if (!(e instanceof ApiError) || e.status !== 404) return null;
  const { [id]: _gone, ...screens } = get().screens;
  set({ screens });
  void keep(FILES.screens, screens);
  return null;
};
/** What the forms are made of, as the collections said it when they were last read. */
let formsMark: string | undefined;
/** Another form, name or column of one: what notes down is asked for again. */
export function formsIn(types: readonly DataType[]) {
  const mark = JSON.stringify(types.map((d) => [d.quick, d.form, d.quick?.on && d.fields]));
  const first = formsMark === undefined;
  if (mark === formsMark) return;
  formsMark = mark;
  const { screens } = get();
  if (!first || types.some((d) => d.form && !screens[d.form])) void prefetch();
}
/**
 * The home screen (what can be noted down), and ahead of use every form there is a way to: its button, a shortcut,
 * «Nuevo» in a collection that has one (D-144), or one this device had; each with its lists.
 */
export async function prefetch() {
  try {
    const home = await api.home();
    set({ home });
    sayTray();
    await keep(FILES.home, home);
    const { shortcuts, dataTypes, screens } = get();
    const ids = new Set([
      ...quickButtons(home).map((b) => b.screen),
      ...shortcuts.map((x) => x.screen),
      ...(dataTypes ?? []).flatMap((d) => d.form ?? []),
      ...Object.keys(screens),
    ]);
    const forms = await Promise.all([...ids].map((id) => loadScreen(id).catch(noScreen(id))));
    const sources = new Set<string>();
    for (const screen of forms)
      for (const f of formOf(screen)?.fields ?? [])
        if ((f.type === "choice" || f.type === "multi_choice") && f.source) sources.add(f.source);
    await Promise.all([...sources].map((src) => askOptions(src).catch(() => undefined)));
  } catch {
    // offline: what the device kept is shown; next round
  }
}

/** The user's pages, kept on the device too. Null when the server has none to give (an older server). */
export async function loadPages(): Promise<PageInfo[] | null> {
  try {
    const pages = await orKept(
      "pages",
      (a) => a.pages(),
      (kept) => !get().pages && set({ pages: withMade(pagesOver(kept)) }),
    );
    // A page still being made on the server stays in the list (task 36), kept or not (task 109).
    set({ pages: withMade(pagesOver(pages)) });
    await keep(FILES.pages, { pages });
    return pages;
  } catch {
    setListsMissed(true);
    return get().pages;
  }
}
