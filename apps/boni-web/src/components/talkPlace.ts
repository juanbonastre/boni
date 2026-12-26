/**
 * Takes a conversation to the message a search found (D-93): the line a third down the screen, its block lit for a
 * moment as what Boni lights is (docs/design-guide.md, «Resaltar»).
 */

/** What of a turn is lit when it holds the line: his message, or a block of the answer. */
const BLOCKS = ".turn-request, .chat-chip, .turn-answer li, .turn-answer tr, .turn-answer > *";

interface Place {
  range: Range;
  block: Element;
}
/** Where `words` are in a turn, and the block they are in; null when they are not written so. */
function wordsIn(turn: Element, words: string, mine: boolean): Place | null {
  let other: Place | null = null;
  const all = document.createTreeWalker(turn, NodeFilter.SHOW_TEXT);
  for (let n = all.nextNode(); n; n = all.nextNode()) {
    const at = (n.nodeValue ?? "").indexOf(words);
    const block = at < 0 ? null : n.parentElement?.closest(BLOCKS);
    if (!block) continue;
    const range = document.createRange();
    range.setStart(n, at);
    range.setEnd(n, at + 1);
    // The same words may be in his message and in the answer: the one that was found.
    if (!block.closest(".turn-answer") === mine) return { range, block };
    other ??= { range, block };
  }
  return other;
}

export function showPlace(
  thread: Element,
  turn: Element,
  { words, mine }: { words: readonly string[]; mine: boolean },
): void {
  let said: Place | null = null;
  for (const w of words) said ??= wordsIn(turn, w, mine);
  const box = (said?.range ?? turn).getBoundingClientRect();
  const { top, height } = thread.getBoundingClientRect();
  thread.scrollTop += box.top - top - (said ? height / 3 : 16);
  const lit = said?.block ?? turn;
  lit.setAttribute("data-boni-lit", "");
  lit.addEventListener("animationend", () => lit.removeAttribute("data-boni-lit"), { once: true });
}
