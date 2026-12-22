import { openLayers, stepsBack, watchLayers } from "./core/back.ts";
import { host, phoneLayout } from "./host.ts";
import { androidBack, useStore } from "./store.ts";

/**
 * The browser's Back on the phone's layout (docs/design-guide.md, «El móvil»). The history holds one entry over
 * Inicio's per thing Back can close, each with its number (`history.state`), so a Back the browser makes lands on a
 * lower one and is passed on as Android's button is (`androidBack`: Esc, then `goBack`). Whatever else changes what
 * is open (a close button, a tab, the discard question, a reload that starts at Inicio with old entries under it)
 * is followed by adding or taking back entries, so none is left over to swallow a Back.
 *
 * The entries are added as things open, not again after each Back: Chrome's own Back skips entries added with no
 * touch since the last one. Only the discard question is added after a Back, so while something is typed the browser
 * is also told to ask before the page goes (`beforeunload`), at any width: a reload would lose it on a computer too.
 */
const KEY = "boniBack";

export function installBrowserBack() {
  // The apps have their own Back (or none); in Boni Calendar's window the history is not Boni's.
  if (host.desktop || host.phone || host.embed) return;
  const entry = () => Number((history.state as Record<string, unknown> | null)?.[KEY]) || 0;
  let at = Math.min(entry(), history.length - 1);
  /** Entries are being taken back: the `popstate` that comes is this module's own, not the user's. */
  let taking = false;
  let guarded = false;
  let due = false;

  const ask = (e: BeforeUnloadEvent) => e.preventDefault();
  /** As the letter is typed, not once it is drawn: a reload right behind it would lose it unasked. */
  const guard = () => {
    const s = useStore.getState();
    const typed = s.panel != null && s.panelEdited;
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
    if (taking) return;
    // The discard question is a sheet of its own (`useBackLayer`), counted there.
    const want = phone ? stepsBack({ ...s, discardAsk: false }) + openLayers() : 0;
    while (at < want) history.pushState({ [KEY]: ++at }, "");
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

  window.addEventListener("popstate", () => {
    const from = at;
    at = entry();
    if (taking) taking = false;
    else if (at < from) {
      // Out of the text first: its own Esc selects the block, which is no step of Back.
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.isContentEditable) el.blur();
      androidBack();
    }
    // Forward has nothing to open again: its entry is taken back.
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
