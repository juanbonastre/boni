/**
 * The captures the server refused once they reached it (a project or a column that went while they waited): each with
 * why, and «Corregir» (its form, filled in), «Reintentar» and «Descartar» (with «Deshacer»). Under a page, on the
 * phone's Inicio and, wherever the user is, behind «1 sin enviar» of the top bar (task 244).
 */
import type { QueuedAction } from "../core/queue.ts";
import { NO_WORDS, refusedWhy } from "../core/queue.ts";
import { formOf } from "../core/shortcuts.ts";
import {
  CAPTURE_SCREEN,
  captureWords,
  correctRejected,
  dismissRejected,
  retryRejected,
  useStore,
} from "../store.ts";
import { PopButton } from "./Popover.tsx";

export function RejectedList({ done }: { done?: () => void }) {
  const t = useStore((s) => s.t);
  const rejected = useStore((s) => s.rejected);
  const form = useStore((s) => formOf(s.screens[CAPTURE_SCREEN]));
  const label = (id: string) => form?.fields.find((f) => f.id === id)?.label;
  const act = (run: (i: QueuedAction) => unknown, item: QueuedAction) => () => {
    done?.();
    void run(item);
  };
  const why = (item: QueuedAction) => {
    const said = refusedWhy(item, label);
    return said === NO_WORDS ? t("error.refused") : said;
  };
  return rejected.map((item) => (
    <div key={item.request.client_id} className="rejected-item">
      <div className="rejected-text">
        <strong>{captureWords(item) || t("capture.title")}</strong>
        <span>{why(item)}</span>
      </div>
      <div className="rejected-actions">
        <button type="button" className="btn small" onClick={act(correctRejected, item)}>
          {t("queue.correct")}
        </button>
        <button type="button" className="btn ghost small" onClick={act(retryRejected, item)}>
          {t("load.again")}
        </button>
        <button
          type="button"
          className="btn ghost small"
          onClick={act((i) => dismissRejected(i.request.client_id), item)}
        >
          {t("queue.dismiss")}
        </button>
      </div>
    </div>
  ));
}

/** «1 sin enviar» of the top bar: what waits and what was refused; with some refused, pressed it lists those. */
export function Unsent({ className }: { className: string }) {
  const t = useStore((s) => s.t);
  const pending = useStore((s) => s.pending);
  const refused = useStore((s) => s.rejected.length > 0);
  if (!pending) return null;
  const said = t("top.pending", { n: pending });
  if (!refused) return <span className={className}>{said}</span>;
  return (
    <PopButton
      className={`${className} refused`}
      title={t("queue.rejected")}
      name={`${said}. ${t("queue.rejected")}`}
      width={320}
      sheet="fit"
      label={said}
    >
      {(close) => (
        <div className="menu-list scroll">
          <RejectedList done={close} />
        </div>
      )}
    </PopButton>
  );
}
