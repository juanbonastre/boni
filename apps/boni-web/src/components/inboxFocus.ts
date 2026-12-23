/**
 * Where the keyboard is in the Bandeja once a card is decided (task 225, problem 356): on the card that took its place,
 * the last one, or the words of an empty list; on the card «Deshacer» brought back. While the server answers, its
 * buttons are off and the card itself keeps it. A focus that is somewhere else is never taken.
 */
import { type FocusEvent, type RefObject, useEffect, useRef } from "react";
import { useStore } from "../store.ts";

const cardsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(".inbox-card")];
const nowhere = () => !document.activeElement || document.activeElement === document.body;

/** A card is no control: it takes the focus only from here, and says its title. */
function focusOn(el: HTMLElement) {
  el.tabIndex = -1;
  const title = el.querySelector("h3")?.textContent;
  if (title) el.setAttribute("aria-label", title);
  el.focus();
}
const focusAt = (list: HTMLElement, at: number) => {
  const cards = cardsOf(list);
  const next = cards[Math.min(at, cards.length - 1)];
  if (next) focusOn(next);
  else list.querySelector<HTMLElement>(".inbox-empty")?.focus();
};

/** The list's handlers: `list` holds the cards, and may take the focus itself (the panel). */
export function useCardFocus(list: RefObject<HTMLElement | null>) {
  const had = useRef<{ card: Element; at: number } | null>(null);
  useEffect(() => {
    const [box, h] = [list.current, had.current];
    if (!box || !h) return;
    const here = h.card.isConnected;
    if (here) h.at = cardsOf(box).indexOf(h.card as HTMLElement);
    const lost = () => nowhere() || (!here && document.activeElement === box);
    if (!lost()) return;
    // A frame later: a card's value left with a key takes the focus back itself (DatabaseBlock `backToValue`).
    const frame = requestAnimationFrame(() => {
      if (!lost()) return;
      if (h.card.isConnected) focusOn(h.card as HTMLElement);
      else focusAt(box, h.at);
    });
    return () => cancelAnimationFrame(frame);
  });
  const to = useStore((s) => s.cardFocus);
  useEffect(() => {
    if (!to) return;
    const frame = requestAnimationFrame(() => {
      const box = list.current;
      if (!box) return;
      useStore.setState({ cardFocus: null });
      if (!nowhere() && !box.contains(document.activeElement)) return;
      const card = to.id && cardsOf(box).find((c) => c.dataset.boniRef?.includes(`"${to.id}"`));
      if (card) focusOn(card);
      else focusAt(box, to.at);
    });
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return {
    onFocus: (e: FocusEvent) => {
      const card = e.target.closest(".inbox-card");
      had.current =
        card && list.current
          ? { card, at: cardsOf(list.current).indexOf(card as HTMLElement) }
          : null;
    },
    onBlur: (e: FocusEvent) => {
      // A button waiting for the server is disabled, and a window left keeps its place: what they had is still theirs.
      if (e.relatedTarget || (e.target as HTMLButtonElement).disabled) return;
      if (e.target.isConnected && document.activeElement !== e.target) had.current = null;
    },
  };
}
