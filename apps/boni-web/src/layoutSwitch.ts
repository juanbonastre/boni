/**
 * Which layout is on, the computer's or the phone's (App.tsx, MobileApp.tsx), and the change from one to the other: the
 * same place opens in it, with the text and the caret where they were (task 217, problem 68).
 */
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { caretInText } from "./components/TextRun.tsx";
import { placeIn } from "./core/otherLayout.ts";
import { PHONE_QUERY, phoneLayout } from "./host.ts";
import { leaveTyping, setPageFocus, sideWhole, useStore, type View } from "./store.ts";

/** Puts the caret back in the field that had it, drawn again by the other layout. */
type Again = () => void;

/** Where the caret is: in a page's text, by its block, or in a field, which shows the same text in the other layout. */
function caretNow(): Again | null {
  const text = caretInText();
  if (text) return () => setPageFocus({ block: text.id, at: text.at });
  const el = document.activeElement;
  if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) return null;
  const { tagName, className, value, selectionStart, selectionEnd } = el;
  return () => {
    const same = [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(tagName)];
    const field = same.find((x) => x.className === className && x.value === value);
    field?.focus();
    if (selectionStart !== null) field?.setSelectionRange(selectionStart, selectionEnd);
  };
}

export function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(phoneLayout);
  const again = useRef<Again | null>(null);
  /** The screen under Boni's window, when its conversation is what the phone goes on with. */
  const under = useRef<View | null>(null);
  useLayoutEffect(() => {
    const m = window.matchMedia?.(PHONE_QUERY);
    if (!m) return;
    const change = () => {
      const inWindow = !!document.activeElement?.closest(".boni-window");
      again.current = caretNow();
      // What a cell or a name holds is saved as he leaves it: here its field goes without a word.
      leaveTyping();
      // The row beside its table takes the whole of a phone's screen (task 231).
      const whole = m.matches && !inWindow ? sideWhole() : null;
      const { tab, view } = { ...useStore.getState(), ...whole };
      let next = placeIn(m.matches, { tab, view });
      if (m.matches) {
        under.current = inWindow ? view : null;
        if (inWindow) next = placeIn(true, { tab, view: { kind: "chat" } });
      } else if (under.current && tab === "boni") next = { tab, view: under.current };
      // At once: no key is typed between the two.
      flushSync(() => {
        useStore.setState({ ...whole, ...next });
        setPhone(m.matches);
      });
    };
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, []);
  useLayoutEffect(() => {
    again.current?.();
    again.current = null;
  }, [phone]);
  return phone;
}
