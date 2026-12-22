import { type ReactNode, useEffect, useRef } from "react";
import { eventTarget, focusedInApp } from "../host.ts";
import { useLayer } from "./useDialog.ts";
import { useMenuPlace } from "./useMenuPlace.ts";

/** Minimal popup menu: closes on outside click and on Escape. */
export function Menu({
  open,
  onClose,
  className = "",
  children,
}: {
  open: boolean;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement | null>(null);
  useLayer(open, () => {
    onClose();
    if (from.current?.isConnected) from.current.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!open) return;
    from.current = focusedInApp();
    const down = (e: MouseEvent) => {
      const target = eventTarget(e);
      if (ref.current && !(target && ref.current.contains(target))) onClose();
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, [open, onClose]);
  useMenuPlace(ref, open);
  if (!open) return null;
  return (
    <div ref={ref} className={`menu ${className}`} role="menu">
      {children}
    </div>
  );
}
