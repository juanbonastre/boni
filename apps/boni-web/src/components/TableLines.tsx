/**
 * A table's lines (its rows, its groups' heads) in blocks, of which only those near the screen are in the page (problem
 * 96: with 900 rows on it, sorting, searching or saving a cell stopped for a second or more). A block away from the
 * screen is one empty line as tall as it was, so the scroll does not move. A short table is whole, as it always was.
 */
import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from "react";

export interface TableLine {
  key: string;
  /** The row it is, if it is one. */
  id?: string;
  render: () => ReactNode;
}

/** Up to this many lines, the table is whole in the page. */
export const WHOLE = 150;
/** Lines in a block. */
export const BLOCK = 25;
/** How far from the screen a block is already there, in px: a key or a quick scroll finds it made. */
const NEAR = 900;
/** A line's usual height, for a block never seen. */
const LINE = 37;

const scrollerOf = (el: Element): Element | null => {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const over = getComputedStyle(at).overflowY;
    if ((over === "auto" || over === "scroll") && at.scrollHeight > at.clientHeight + 1) return at;
  }
  return null;
};

export function TableLines({
  lines,
  span,
  keep,
}: {
  lines: TableLine[];
  /** The table's columns, for the empty line. */
  span: number;
  /** A line that has to be there though it is far (the row whose title is being written, the one just come back to). */
  keep: string | null;
}) {
  if (lines.length <= WHOLE) return <tbody>{lines.map(line)}</tbody>;
  const blocks: TableLine[][] = [];
  for (let i = 0; i < lines.length; i += BLOCK) blocks.push(lines.slice(i, i + BLOCK));
  return blocks.map((b, i) => (
    <Block
      key={i}
      lines={b}
      span={span}
      first={i === 0}
      kept={keep !== null && b.some((l) => l.id === keep)}
    />
  ));
}

const line = (l: TableLine) => <Fragment key={l.key}>{l.render()}</Fragment>;

function Block({
  lines,
  span,
  first,
  kept,
}: {
  lines: TableLine[];
  span: number;
  first: boolean;
  kept: boolean;
}) {
  const [near, setNear] = useState(first || kept);
  const ref = useRef<HTMLTableSectionElement>(null);
  /** How tall it was, and with how many lines. */
  const tall = useRef<{ px: number; n: number } | null>(null);
  // Once it is no longer asked for, it stays until it is seen to be far.
  useLayoutEffect(() => {
    if (kept) setNear(true);
  }, [kept]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = new IntersectionObserver(
      (seen) => {
        const now = !!seen.at(-1)?.isIntersecting;
        // What is being written or has the focus in it stays, however far it is scrolled away.
        if (!now && el.contains(document.activeElement)) return;
        if (!now) tall.current = { px: el.getBoundingClientRect().height, n: el.rows.length };
        setNear(now);
      },
      { root: scrollerOf(el), rootMargin: `${NEAR}px 0px` },
    );
    look.observe(el);
    return () => look.disconnect();
  }, []);
  if (near || kept) return <tbody ref={ref}>{lines.map(line)}</tbody>;
  const each = tall.current ? tall.current.px / Math.max(1, tall.current.n) : LINE;
  return (
    <tbody ref={ref} className="db-lines-away" aria-hidden="true">
      <tr style={{ height: Math.round(each * lines.length) }}>
        <td colSpan={span} />
      </tr>
    </tbody>
  );
}
