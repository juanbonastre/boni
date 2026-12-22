import { type ReactNode, useEffect, useRef } from "react";
import { eventTarget, onKeys } from "../host.ts";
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
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const target = eventTarget(e);
      if (ref.current && !(target && ref.current.contains(target))) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", down, true);
    const offKeys = onKeys(key, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      offKeys();
    };
  }, [open, onClose]);
  useMenuPlace(ref, open);
  if (!open) return null;
  return (
    <div ref={ref} className={`menu ${className}`} role="menu">
      {children}
    </div>
  );
}
