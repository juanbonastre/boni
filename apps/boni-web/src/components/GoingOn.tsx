/**
 * In «Hoy» and the phone's Inicio, what he is doing by Boni's account (docs/situaciones.md §4.2, D-180): a line for each
 * situation of his that goes on, with «No es así», or «Acabar» when he began it himself. With none it draws nothing, nor
 * with a server that has no situations, nor on a device that is not his alone.
 */
import { MapPin } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import { ApiError } from "../core/api.ts";
import { localeOf, moment } from "../core/format.ts";
import type { SituationView } from "../core/situations.ts";
import { agentApi, errorText, toast, useStore } from "../store.ts";

/** How often it is looked at again, only for who has situations and with Boni in front: nothing tells that one changed. */
const AGAIN_MS = 60_000;

export function GoingOn() {
  const asks = useStore((s) => s.pageLinks === null);
  const here = useStore((s) => s.pageLinks?.knows.includes("situations") === true);
  const server = useStore((s) => s.settings.serverUrl);
  const user = useStore((s) => s.settings.user);
  useEffect(() => {
    if (asks) void loadPageLinks();
  }, [asks]);
  return here ? <Going key={`${server} ${user}`} /> : null;
}

function Going() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [all, setAll] = useState<SituationView[]>([]);
  const [busy, setBusy] = useState(false);
  /** A look that was asked before he said something is old by the time it comes. */
  const said = useRef(0);
  const look = useCallback(() => {
    const mine = said.current;
    void agentApi.situations().then(
      (s) => mine === said.current && setAll(s),
      // Not reached, or not his alone: a line that may be of before is worse than none.
      () => mine === said.current && setAll([]),
    );
  }, []);
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && look();
    look();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [look]);
  const some = all.length > 0;
  useEffect(() => {
    if (!some) return;
    const timer = setInterval(() => document.visibilityState === "visible" && look(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [some, look]);
  const going = all.filter((s) => s.on === true);
  if (!going.length) return null;
  const end = async (s: SituationView, at: HTMLElement) => {
    // Its line goes, with the button he is on: the focus stays in the screen, where it was.
    const screen = at.closest<HTMLElement>("[tabindex='-1']");
    said.current++;
    setBusy(true);
    try {
      setAll((await agentApi.changeSituation(s.id, { now: { on: false } })).situations);
      screen?.focus({ preventScroll: true });
    } catch (e) {
      // Ended or deleted meanwhile from another device: shown as they are now.
      if (e instanceof ApiError && e.status === 404) look();
      toast(errorText(t, e));
    } finally {
      said.current++;
      setBusy(false);
    }
  };
  return (
    <ul className="going-on" aria-label={t("situations.going.title")}>
      {going.map((s) => (
        <li key={s.id}>
          <MapPin size={18} strokeWidth={1.8} aria-hidden="true" />
          <span className="going-what">
            <span>{t("situations.going", { name: s.name })}</span>
            {s.since !== null && (
              <span className="muted small">
                {t("situations.going.since", { when: moment(s.since, localeOf(lang)) })}
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={(e) => void end(s, e.currentTarget)}
          >
            {t(s.by === "hand" ? "situations.end" : "situations.notSo")}
          </button>
        </li>
      ))}
    </ul>
  );
}
