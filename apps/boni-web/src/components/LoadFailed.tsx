/**
 * What stands in the place of something that could not be read from the server (task 220): why, «Reintentar», and by
 * itself again as soon as the server is there. It stays until what it asks for comes, so the focus on its button does too.
 */
import { useEffect, useRef, useState } from "react";
import type { NotLoaded } from "../core/notLoaded.ts";
import type { T } from "../i18n.ts";
import { useStore } from "../store.ts";

export const whyNotLoaded = (t: T, f: NotLoaded): string =>
  f.why === "offline"
    ? t("error.offline")
    : f.why === "not-here"
      ? t("offline.notHere")
      : f.why === "slow"
        ? t("error.timeout", { n: f.n })
        : t("load.error");

export function LoadFailed({
  failed,
  again,
  said = false,
  className = "",
}: {
  failed: NotLoaded;
  /** Asks for it again; its end is waited for, so two presses ask once. */
  again: () => unknown;
  /** Another part of the same screen says it when there is no connection: then this one only waits for it to be back. */
  said?: boolean;
  className?: string;
}) {
  const t = useStore((s) => s.t);
  const back = useStore((s) => s.back);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await again();
    } finally {
      setBusy(false);
    }
  };
  const seen = useRef(back);
  useEffect(() => {
    if (seen.current === back) return;
    seen.current = back;
    void ask();
  }, [back]);
  if (said && failed.why === "offline") return null;
  return (
    <div className={`load-failed ${className}`.trim()} role="status" aria-busy={busy}>
      <span>{whyNotLoaded(t, failed)}</span>
      <button type="button" className="btn small" aria-disabled={busy} onClick={() => void ask()}>
        {t("load.again")}
      </button>
    </div>
  );
}
