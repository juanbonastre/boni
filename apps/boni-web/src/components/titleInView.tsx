/**
 * Whether the screen's own large title is in view (task 225, problem 340): the top bar then leaves its name out, so it
 * is written once, and says it as soon as that one is scrolled away.
 */
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { create } from "zustand";

const useSeen = create<{ title: Element | null }>(() => ({ title: null }));
export const useTitleInView = () => useSeen((s) => s.title !== null);

/** The title in `ref`, watched while it is on the screen; `own` false: it is not the screen's (the row in the panel). */
export function useLargeTitle(ref: RefObject<HTMLElement | null>, own = true) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !own) return;
    const seen = (yes: boolean) => {
      if (yes) useSeen.setState({ title: el });
      else if (useSeen.getState().title === el) useSeen.setState({ title: null });
    };
    // A screen opens at its top; the observer says otherwise a frame later.
    seen(true);
    const o = new IntersectionObserver((all) => seen(all.at(-1)?.isIntersecting ?? false));
    o.observe(el);
    return () => {
      o.disconnect();
      seen(false);
    };
  }, []);
}

/** A collection's or a dashboard's large title. */
export function LargeHeading({
  className = "cols-title",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLargeTitle(ref);
  return (
    <h1 ref={ref} className={className}>
      {children}
    </h1>
  );
}
