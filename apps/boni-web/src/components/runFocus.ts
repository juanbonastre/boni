/**
 * The text taking the focus, without losing the key that comes right after (task 271). Whatever gave it (↓ from the
 * page's name, Tab, a menu that closed), the browser may put the caret where it likes, so the engine puts its own back a
 * moment later: `prosemirror-view` 1.42 does it in a timer of 20 ms, and again when the caret is read at the text's start
 * within 200 ms. Neither asks whether a key was pressed since: a caret the browser had just moved for End, Home or an
 * arrow, and not told yet (`selectionchange` comes later than the key), was put back, and the next letters went to the
 * wrong place. Here the engine's caret goes back before the first key does its work, and never after it, nor when a
 * press of the pointer gave the focus: that press says where the caret goes. (Its 1.44.2 mends the timer alone.)
 */
import type { EditorView } from "prosemirror-view";

/** What the engine keeps of its focus, in no public type (`prosemirror-view`'s `handlers.focus` and `flush`). */
interface Engine {
  focused: boolean;
  input: { lastFocus: number; mouseDown: unknown };
  domObserver: {
    stop(): void;
    start(): void;
    currentSelection: { eq(range: unknown): boolean };
  };
  domSelectionRange(): unknown;
}
const engine = (view: EditorView) => view as unknown as Engine;

/** The texts whose caret is still to be put back, each with its timer. */
const waiting = new WeakMap<EditorView, ReturnType<typeof setTimeout>>();

/** The engine's caret on the screen, once, if the browser gave another with the focus. */
function putBack(view: EditorView) {
  const timer = waiting.get(view);
  if (timer === undefined) return;
  clearTimeout(timer);
  waiting.delete(view);
  if (view.isDestroyed || !view.hasFocus()) return;
  const e = engine(view);
  // Focused already, so this only writes the engine's selection.
  if (!e.domObserver.currentSelection.eq(e.domSelectionRange())) view.focus();
}

/** The text has the focus: called before the engine's own handler, which finds it done and starts no timer. */
export function focusTaken(view: EditorView) {
  const e = engine(view);
  if (e.focused) return;
  e.domObserver.stop();
  view.dom.classList.add("ProseMirror-focused");
  e.domObserver.start();
  e.focused = true;
  if (!e.input.mouseDown)
    waiting.set(
      view,
      setTimeout(() => putBack(view), 20),
    );
}

/** A key goes down in the text: from here on the caret is where the keys take it. */
export function keyInText(view: EditorView) {
  putBack(view);
  engine(view).input.lastFocus = 0;
}
