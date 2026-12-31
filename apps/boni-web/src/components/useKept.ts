// A few settings the account's server keeps (Ajustes › Avisos): shown changed at once, and as the server has them after.
import { useRef } from "react";
import { failedOf } from "../core/notLoaded.ts";
import { toast, useStore } from "../store.ts";
import { whyNotLoaded } from "./LoadFailed.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

/**
 * `ask`, without a change, says what the server has; with one, keeps it and says the same. `value` is null from a server
 * that does not know it. `refused` puts words to a refusal of its own; any other failure is said as what it was.
 */
export function useKept<V, C>(
  ask: (change?: C) => Promise<V>,
  refused: (e: unknown) => string | null = () => null,
) {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(ask()));
  /** What the server has, and how many changes are on their way: only the last answer is shown. */
  const has = useRef<V | null>(null);
  const asked = useRef(0);
  if (asked.current === 0) has.current = value ?? null;
  /** `now`: how it is shown until the server answers. */
  const change = async (what: C, now: V) => {
    const mine = ++asked.current;
    setValue(now);
    try {
      has.current = await ask(what);
      if (mine === asked.current) setValue(has.current);
    } catch (e) {
      const why = failedOf(e);
      toast(refused(e) ?? (why.why === "error" ? t("decisions.failed") : whyNotLoaded(t, why)));
      if (mine !== asked.current) return;
      setValue(has.current);
      // One whose answer was lost may have been kept: the server is asked what it has.
      const kept = await ask().catch(() => null);
      if (!kept || mine !== asked.current) return;
      has.current = kept;
      setValue(kept);
    }
  };
  return { value, failed, again, change };
}
