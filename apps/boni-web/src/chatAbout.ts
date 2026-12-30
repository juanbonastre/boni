/**
 * What the conversation goes with when it fills the screen (docs/sistema.md §4.7, task 351): the phone's «Boni» and the
 * computer's «Conversación» cover what the owner was looking at, and his message is about it all the same. As the
 * conversation takes the screen, what was on it is kept by reference, said over the bar with its «×», and goes with each
 * message until he takes it off or comes back from another place.
 */
import { screenName } from "./components/windowTitle.ts";
import { refsOf, type State, screenView, useStore, type View } from "./store.ts";

/** What a message can be about: one thing of his, a list of them, the Bandeja. Inicio, «Hoy» and the lists of places are none. */
const ABOUT = new Set<View["kind"]>([
  "page",
  "row",
  "collection",
  "flows",
  "chart",
  "proposal",
  "inbox",
]);
/** Screens of the conversation's own, from which he comes back to it as he left it. */
const ITS_OWN = new Set<View["kind"]>(["log", "audit", "memory"]);

/** What the line says: the screen's name, or, with the thing still on its way here, what kind of thing it is. */
function nameOf(s: State, view: View): string {
  const type = view.kind === "row" && s.dataTypes?.find((x) => x.id === view.type)?.name;
  return screenName({ ...s, view }, false) || type || s.t("page.untitled");
}

useStore.subscribe((s, was) => {
  if (s.view === was.view && s.tab === was.tab) return;
  const view = screenView(was);
  const from = view.kind;
  if (screenView(s).kind !== "chat" || from === "chat" || ITS_OWN.has(from)) return;
  // Another account's, or no screen of anybody's: nothing.
  const name = ABOUT.has(from) && s.settings.user === was.settings.user ? nameOf(was, view) : "";
  if (!name) {
    if (s.chatAbout) useStore.setState({ chatAbout: null });
    return;
  }
  // The page still shows that screen: it is drawn again after this.
  const { open, controls: _, controlsLeft: __, focus: ___, ...rest } = refsOf(was);
  // None of its controls is in view now, which is another thing than not saying them (I-46).
  const refs = { ...rest, open: open && { ...open, before: true as const }, controls: [] };
  useStore.setState({ chatAbout: { name, refs } });
});
