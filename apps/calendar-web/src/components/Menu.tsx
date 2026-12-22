import { type ReactNode, useEffect, useRef } from "react";
import { eventTarget } from "../host.ts";
import { useLayer } from "./useDialog.ts";
import { useMenuKeys } from "./useMenuKeys.ts";
import { useMenuPlace } from "./useMenuPlace.ts";

/** Minimal popup menu: closes on outside click and on Escape, and goes with the keyboard (`useMenuKeys`). */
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
  useLayer(open, onClose);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const target = eventTarget(e);
      if (ref.current && !(target && ref.current.contains(target))) onClose();
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, [open, onClose]);
  useMenuPlace(ref, open);
  const onKeyDown = useMenuKeys(ref, open, onClose);
  if (!open) return null;
  return (
    <div ref={ref} className={`menu ${className}`} role="menu" onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}
