import { openLayers, stepsBack, watchLayers } from "./core/back.ts";
import { returnable } from "./core/places.ts";
import { host, phoneLayout } from "./host.ts";
import { androidBack, dialogsOpen, unsavedPageChat, useStore, walk } from "./store.ts";

/**
 * The browser's Back (docs/design-guide.md, «El móvil» and «Atrás»). On the phone's layout the history holds one entry
 * over the first screen's per thing Back can close, each with its number (`history.state`), so a Back the browser makes
 * lands on a lower one and is passed on as Android's button is (`androidBack`: Esc, then `goBack`). On the computer,
 * one per screen visited (and per dialog over them), and Forward goes on to the next. Whatever else changes what is
 * open (a close button, a tab, the discard question, a reload that starts afresh with old entries under it) is
 * followed by adding or taking back entries, so none is left over to swallow a Back.
 *
 * The entries are added as things open, not again after each Back: Chrome's own Back skips entries added with no
 * touch since the last one. Only the discard question is added after a Back, so while something is typed the browser
 * is also told to ask before the page goes (`beforeunload`), at any width: a reload would lose it on a computer too.
 */
const KEY = "boniBack";
/** How long the page may take to go once it is leaving; still here after it, it was not (a download, «Stay»). */
const LEAVING_MS = 1000;

export function installBrowserBack() {
  // The desktop app has no browser around it: the mouse's own Back and Forward.
  if (host.desktop)
    window.addEventListener("mouseup", (e) => {
      if ((e.button !== 3 && e.button !== 4) || phoneLayout()) return;
      e.preventDefault();
      walk(e.button === 3 ? -1 : 1);
    });
  // The apps have their own Back (or none); in Boni Calendar's window the history is not Boni's.
  if (host.desktop || host.phone || host.embed) return;
  const entry = () => Number((history.state as Record<string, unknown> | null)?.[KEY]) || 0;
  let at = Math.min(entry(), history.length - 1);
  /**
   * Where the browser is in its own list, when it says it. A reload right behind a new entry drops or repeats one, and
   * then the numbers lie: a Back onto one with the same number did nothing (task 225, 352).
   */
  const place = () =>
    (window as { navigation?: { currentEntry: { index: number } | null } }).navigation?.currentEntry
      ?.index;
  let stood = place();
  /** Entries are being taken back: the `popstate` that comes is this module's own, not the user's. */
  let taking = false;
  let guarded = false;
  let due = false;
  /** Being reloaded or left: an entry added now makes the browser drop one, and a later Back would do nothing (352). */
  let leaving: ReturnType<typeof setTimeout> | undefined;

  const ask = (e: BeforeUnloadEvent) => e.preventDefault();
  /** As the letter is typed, not once it is drawn: a reload right behind it would lose it unasked. */
  const guard = () => {
    const s = useStore.getState();
    const typed = (s.panel != null && s.panelEdited) || unsavedPageChat(s);
    if (typed !== guarded) {
      guarded = typed;
      if (typed) window.addEventListener("beforeunload", ask);
      else window.removeEventListener("beforeunload", ask);
    }
  };
  const follow = () => {
    due = false;
    const s = useStore.getState();
    const phone = phoneLayout();
    if (taking || leaving) return;
    // The discard question is a sheet of its own (`useBackLayer`), counted there.
    const want = phone
      ? stepsBack({ ...s, discardAsk: false }) + openLayers()
      : dialogsOpen(s) + returnable(s.trail, { tab: s.tab, view: s.view, phone }, s).length;
    while (at < want) history.pushState({ [KEY]: ++at }, "");
    stood = place();
    if (at > want) {
      taking = true;
      history.go(want - at);
    }
  };
  // Once what is changing has been drawn: a menu that closes as its choice opens a sheet is one entry throughout.
  const changed = () => {
    if (due) return;
    due = true;
    setTimeout(follow, 0);
  };

  window.addEventListener("beforeunload", () => {
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      leaving = undefined;
      changed();
    }, LEAVING_MS);
  });
  window.addEventListener("popstate", () => {
    const from = at;
    const now = place();
    at = now === undefined || stood === undefined ? entry() : Math.max(0, from + now - stood);
    stood = now;
    if (taking) taking = false;
    else if (!phoneLayout()) walk(at - from);
    else if (at < from) {
      // Out of the text first: its own Esc selects the block, which is no step of Back.
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.isContentEditable) el.blur();
      androidBack();
    }
    // On the phone, Forward has nothing to open again: its entry is taken back.
    changed();
  });
  useStore.subscribe(() => {
    guard();
    changed();
  });
  watchLayers(changed);
  window.addEventListener("resize", changed);
  changed();
}
