/**
 * What keeps a wide or long table usable where it is (task 219): its head stays at the top of the page while its rows go
 * by, its sideways bar at the bottom of the window however many rows are left below, and a shade on its right edge while
 * columns are cut there (task 242). The table's own scroll
 * sideways is the box's (`wrap`); the page's, up and down, is whatever scrolls around it.
 */
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/** What scrolls the page up and down around `el`. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

/** The head drawn again over the table while its own is off the screen; a screen reader has the table's. */
export function StickyHead({
  wrap,
  width,
  children,
}: {
  wrap: RefObject<HTMLElement | null>;
  width: number;
  children: () => ReactNode;
}) {
  const [stuck, setStuck] = useState(false);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrap.current;
    const page = el && scrollerOf(el);
    if (!el || !page) return;
    const look = () => {
      const top = page.getBoundingClientRect().top;
      const r = el.getBoundingClientRect();
      setStuck(r.top < top && r.bottom > top + 80);
    };
    look();
    page.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      page.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  }, [wrap]);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!stuck || !el) return;
    const follow = () => {
      if (inner.current) inner.current.scrollLeft = el.scrollLeft;
    };
    follow();
    el.addEventListener("scroll", follow, { passive: true });
    return () => el.removeEventListener("scroll", follow);
  }, [stuck, wrap]);
  // For the pointer alone: the table's own head, under it, has the keyboard and the screen reader.
  useLayoutEffect(() => {
    for (const el of inner.current?.querySelectorAll<HTMLElement>("button, input") ?? [])
      el.tabIndex = -1;
  });
  return (
    <div className="db-stick" aria-hidden="true">
      {stuck && (
        <div className="db-stick-in" ref={inner}>
          <div style={{ width, minWidth: "100%" }}>{children()}</div>
        </div>
      )}
    </div>
  );
}

/** The table's sideways bar, at the window's bottom while the table's own end is below it. */
export function SideScroll({
  wrap,
  width,
}: {
  wrap: RefObject<HTMLElement | null>;
  width: number;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setWide(el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wrap, width]);
  useEffect(() => {
    const el = wrap.current;
    const b = bar.current;
    if (!wide || !el || !b) return;
    const toBar = () => {
      if (Math.abs(b.scrollLeft - el.scrollLeft) > 1) b.scrollLeft = el.scrollLeft;
    };
    const toTable = () => {
      if (Math.abs(b.scrollLeft - el.scrollLeft) > 1) el.scrollLeft = b.scrollLeft;
    };
    toBar();
    el.addEventListener("scroll", toBar, { passive: true });
    b.addEventListener("scroll", toTable, { passive: true });
    return () => {
      el.removeEventListener("scroll", toBar);
      b.removeEventListener("scroll", toTable);
    };
  }, [wide, wrap]);
  if (!wide) return null;
  return (
    <div className="db-side-scroll" ref={bar} aria-hidden="true" tabIndex={-1}>
      <div style={{ width }} />
    </div>
  );
}

/** Over the table's right edge while there is more of it that way: the shade says that what is cut goes on. */
export function MoreRight({ wrap, width }: { wrap: RefObject<HTMLElement | null>; width: number }) {
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const look = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    look();
    el.addEventListener("scroll", look, { passive: true });
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", look);
      ro.disconnect();
    };
  }, [wrap, width]);
  return more ? <div className="db-more-right" aria-hidden="true" /> : null;
}
