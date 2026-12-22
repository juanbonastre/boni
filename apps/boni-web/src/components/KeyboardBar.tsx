// The bar over the phone's keyboard while the owner writes a page or a note (docs/design-guide.md, «El móvil»).
import { CheckSquare, Heading1, List, Plus, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { undoPage, useStore } from "../store.ts";
import { type TextKind, turnBlock } from "./PageView.tsx";
import { addFromBar, caretAboveBar, caretInText, setTextBar } from "./TextRun.tsx";

/** Whatever takes typing on the phone: then the keyboard is up and the tab bar steps aside. */
const typing = (el: Element | null) =>
  !!el?.closest(".m-app") &&
  (el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement &&
      /^(text|search|email|url|tel|number|password)$/.test(el.type)) ||
    (el instanceof HTMLElement && el.isContentEditable));
/** The text of a page or a note being written (TextRun.tsx): what the bar works on. */
const inText = (el: Element | null): boolean =>
  el instanceof HTMLElement && el.classList.contains("doc-run") && !!el.closest(".m-app");

/**
 * While the owner writes, the tab bar and the + button step aside (the keyboard is up); in a page or a note's block a bar
 * sits on the keyboard (Notion's): a block from the menu, a heading, a list, a to-do (each turns the block the caret is
 * in into that kind, or back to text), undo, and «Listo».
 */
export function KeyboardBar() {
  const t = useStore((s) => s.t);
  const [block, setBlock] = useState(false);
  // In a browser the keyboard covers the page instead of shrinking it: the bar sits on what is left visible.
  const [bottom, setBottom] = useState(0);
  useEffect(() => {
    const update = () => {
      const el = document.activeElement;
      document.body.classList.toggle("m-typing", typing(el));
      setBlock(inText(el));
      const vv = window.visualViewport;
      setBottom(vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0);
      // Once the bar is where it goes: a line tapped near the bottom would be left behind it.
      requestAnimationFrame(caretAboveBar);
    };
    // A finger down keeps the screen as it is: what comes back at the bottom would move the button from under it, and
    // the press would be lost (task 222, problem 255). The check waits for it to be up, and for its click.
    let down = false;
    let waits = false;
    const press = (e: PointerEvent) => {
      if (e.isPrimary) down = true;
    };
    const lift = () => {
      down = false;
      if (!waits) return;
      waits = false;
      setTimeout(update, 50);
    };
    // Focus moves between blocks through nothing: the check waits for where it lands.
    const out = () =>
      setTimeout(() => {
        if (down) waits = true;
        else update();
      }, 50);
    // The press itself moves the focus to the button: out of the text, that waits too.
    const into = () => {
      if (down && !typing(document.activeElement)) waits = true;
      else update();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", lift, true);
    window.addEventListener("pointercancel", lift, true);
    document.addEventListener("focusin", into);
    document.addEventListener("focusout", out);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", lift, true);
      window.removeEventListener("pointercancel", lift, true);
      document.removeEventListener("focusin", into);
      document.removeEventListener("focusout", out);
      window.visualViewport?.removeEventListener("resize", update);
      document.body.classList.remove("m-typing");
    };
  }, []);
  // A keyboard that covers the page moves the bar instead of shrinking the screen: again once it has moved.
  useEffect(caretAboveBar, [block, bottom]);
  if (!block) return null;
  // The bar's buttons keep the keyboard: pressing one never takes the focus from the block.
  const keep = (e: React.PointerEvent) => e.preventDefault();
  // The block the caret is in turns into a heading, a list or a to-do (and back), whatever its kind or the caret's place.
  // The caret stays where it was in the block's text (the editor keeps it by block and place).
  const turn = (kind: TextKind) => {
    const at = caretInText();
    if (at) turnBlock(at.id, kind);
  };
  // A new block after this one (Enter at its end), with the block menu open in it.
  const add = () => void addFromBar();
  return (
    <div
      ref={setTextBar}
      className="m-keybar"
      style={{ bottom }}
      role="toolbar"
      aria-label={t("kb.label")}
    >
      <button type="button" onPointerDown={keep} onClick={add} aria-label={t("kb.block")}>
        <Plus size={20} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => turn("h1")}
        aria-label={t("kb.heading")}
      >
        <Heading1 size={20} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => turn("bullet")}
        aria-label={t("kb.list")}
      >
        <List size={20} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => turn("todo")}
        aria-label={t("kb.todo")}
      >
        <CheckSquare size={20} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => undoPage()}
        aria-label={t("kb.undo")}
      >
        <Undo2 size={20} strokeWidth={1.8} />
      </button>
      <span className="spacer" />
      <button
        type="button"
        className="done"
        onPointerDown={keep}
        onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
      >
        {t("kb.done")}
      </button>
    </div>
  );
}
