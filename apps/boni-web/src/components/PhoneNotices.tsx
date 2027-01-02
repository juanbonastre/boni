/**
 * Ajustes › Avisos, on the phone: whether Boni receives its notices by itself, with its own connection to the notices
 * server, or another app of the phone brings them (D-114). It says how the connection is and asks for the phone's battery
 * saving to leave it alone. Nothing while the server does not give what the connection needs.
 */
import { useEffect, useRef, useState } from "react";
import { localeOf, moment } from "../core/format.ts";
import { host, type PhoneNoticesState } from "../host.ts";
import { toast, useStore } from "../store.ts";

/** How often the phone is asked while its own connection is on; it costs no network. */
const ASK_AGAIN_MS = 3000;

export function PhoneNotices() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [now, setNow] = useState<PhoneNoticesState | null>(null);
  const [busy, setBusy] = useState(false);
  // An answer from before a change says how it was: only what was asked after the last one is shown.
  const changes = useRef(0);
  const watched = !!now?.offered && now.own;
  useEffect(() => {
    let live = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      const mine = changes.current;
      void host.notices?.state().then(
        (s) => live && mine === changes.current && setNow(s),
        () => undefined,
      );
    };
    read();
    // Again on coming back from the phone's question, and while there is a connection that may come and go.
    document.addEventListener("visibilitychange", read);
    const timer = watched ? setInterval(read, ASK_AGAIN_MS) : undefined;
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
      clearInterval(timer);
    };
  }, [watched]);
  // As it opens, and on coming back to it: the server may give by now what the phone knew nothing of.
  useEffect(() => {
    let live = true;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      const mine = changes.current;
      void host.notices?.ask().then(
        (s) => live && mine === changes.current && setNow(s),
        () => undefined,
      );
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);
  if (!now?.offered) return null;
  const turn = async (own: boolean) => {
    changes.current++;
    setBusy(true);
    try {
      const after = await host.notices?.set(own);
      if (after) setNow(after);
    } catch {
      toast(t("phoneNotices.failed"));
    } finally {
      changes.current++;
      setBusy(false);
    }
  };
  const how = () => {
    if (!now.own) return t(now.otherApp ? "phoneNotices.off.other" : "phoneNotices.off.none");
    if (now.state === "up") return t("phoneNotices.up");
    if (now.state === "refused") return t("phoneNotices.refused");
    return now.since
      ? t("phoneNotices.down", { when: moment(now.since, localeOf(lang)) })
      : t("phoneNotices.connecting");
  };
  // The connection's mark, only while it is Boni's: with the words, never in their place.
  const mark = !now.own
    ? ""
    : now.state === "up"
      ? " up"
      : now.state === "refused" || now.since
        ? " bad"
        : " waiting";
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("phoneNotices.title")}</span>
          <span className="muted small">{t("phoneNotices.help")}</span>
          <span className={`phone-notices-state${mark}`} role="status">
            {how()}
          </span>
          {!!now.last && (
            <span className="muted small">
              {t("phoneNotices.last", { when: moment(now.last, localeOf(lang)) })}
            </span>
          )}
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("phoneNotices.title")}
            checked={now.own}
            disabled={busy}
            onChange={(e) => void turn(e.target.checked)}
          />
        </div>
      </div>
      {(now.seen === "no" || now.seen === "muted") && (
        <div className="setting">
          <div className="setting-label">
            <span className={now.seen === "no" ? "phone-notices-hidden" : undefined}>
              {t(now.seen === "no" ? "phoneNotices.hidden" : "phoneNotices.muted")}
            </span>
            {now.seen === "no" && (
              <span className="muted small">{t("phoneNotices.hidden.help")}</span>
            )}
          </div>
          <div className="setting-control">
            <button type="button" className="btn" onClick={() => host.notices?.openSeen()}>
              {t("phoneNotices.allow")}
            </button>
          </div>
        </div>
      )}
      {now.own && !now.unlimited && (
        <div className="setting">
          <div className="setting-label">
            <span>{t("phoneNotices.battery")}</span>
            <span className="muted small">{t("phoneNotices.battery.help")}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn" onClick={() => host.notices?.openBattery()}>
              {t("phoneNotices.allow")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
