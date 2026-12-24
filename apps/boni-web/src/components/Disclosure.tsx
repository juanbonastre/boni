// What the sections of Ajustes and «Paquetes» share: a group that opens and closes, and the room of what is still coming.
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useStore } from "../store.ts";

/**
 * A group that opens and closes (a disclosure): its title and a one-line summary of what is inside, so
 * the section shows the common things first and the rest one click away.
 */
export function Disclosure({
  title,
  label,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  /** Its name for a screen reader, where several have the same title. */
  label?: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`disclosure${open ? " open" : ""}`}>
      <button
        type="button"
        className="disclosure-head"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight className="disclosure-chevron" size={14} strokeWidth={2} />
        <span className="disclosure-title">{title}</span>
        {summary && <span className="muted small disclosure-summary">{summary}</span>}
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
}

/** A section still coming from the server keeps its room with the pulsing placeholder (docs/design-guide.md «Waiting»). */
export function Loading() {
  const t = useStore((s) => s.t);
  return (
    <div
      className="page-loading short"
      role="status"
      aria-busy="true"
      aria-label={t("chart.loading")}
    />
  );
}
