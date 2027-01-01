/**
 * A link to a page outside Boni: the one way a screen draws one. It opens by the host (the system's browser, the phone's,
 * a new tab), because the windows of the desktop app open nothing by themselves: a plain link does nothing there (D-35).
 */
import { ExternalLink } from "lucide-react";
import { openUrl } from "../host.ts";
import { toast, useStore } from "../store.ts";

export function OutLink({ to, children }: { to: string; children: string }) {
  const t = useStore((s) => s.t);
  return (
    <a
      href={to}
      rel="noreferrer"
      onClick={(e) => {
        e.preventDefault();
        openUrl(to).then(
          (how) => how === "error" && toast(t("row.linkFailed")),
          () => toast(t("row.linkFailed")),
        );
      }}
    >
      {children}
      <ExternalLink size={11} strokeWidth={1.8} aria-hidden="true" />
    </a>
  );
}
