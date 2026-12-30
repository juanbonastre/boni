// The notice under the top bar when the server is slow, or a request was cut at its limit (task 175, core/slow.ts, docs/design-guide.md «Waiting»).
import { Hourglass, TimerOff, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { dismissCut, useSlow } from "../core/slow.ts";
import { isOffline, useStore } from "../store.ts";

/**
 * Drawn on the page's body, fixed under the top bar: inside it the notice could not rise over a dialog (`.main` is a
 * container, its own stacking context) and its «×» would sit under the dialog's scrim.
 */
const Layer = ({ phone, children }: { phone: boolean; children: ReactNode }) =>
  createPortal(
    <div className={`slow-notice-wrap${phone ? " phone" : ""}`}>{children}</div>,
    document.body,
  );

export function SlowNotice({ phone = false }: { phone?: boolean }) {
  const t = useStore((s) => s.t);
  const slow = useSlow();
  // Out of reach is not slow, and the bar says it already (task 353).
  const offline = useStore(isOffline);
  const { since, cut } = offline ? { since: null, cut: null } : slow;
  const [now, setNow] = useState(() => Date.now());
  // The seconds keep counting: a notice that stands still reads as frozen (Apple HIG, «Progress indicators»).
  useEffect(() => {
    if (since === null) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [since]);
  if (cut !== null)
    return (
      <Layer phone={phone}>
        <div className="slow-notice cut" role="alert" data-testid="slow-notice">
          <TimerOff size={15} strokeWidth={1.8} aria-hidden="true" />
          <span className="slow-text">
            <span className="slow-title">{t("slow.cut")}</span>
            <span className="slow-detail">{t("slow.cutDetail", { n: cut })}</span>
          </span>
          <button
            type="button"
            className="icon-btn slow-close"
            onClick={dismissCut}
            title={t("slow.close")}
            aria-label={t("slow.close")}
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      </Layer>
    );
  if (since === null) return null;
  const seconds = Math.max(1, Math.floor((now - since) / 1000));
  return (
    <Layer phone={phone}>
      <div className="slow-notice" role="status" data-testid="slow-notice">
        <Hourglass size={15} strokeWidth={1.8} aria-hidden="true" />
        <span className="slow-text">
          <span className="slow-title">
            {t("slow.title")}
            {/* Counted for the eye; a reader of the screen hears the notice once, not every second. */}
            <span className="slow-seconds" aria-hidden="true">
              {" · "}
              {t("slow.seconds", { n: seconds })}
            </span>
          </span>
          <span className="slow-detail">{t("slow.usable")}</span>
        </span>
      </div>
    </Layer>
  );
}
