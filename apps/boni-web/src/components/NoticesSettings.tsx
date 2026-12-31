/**
 * Ajustes › Avisos. On a phone, first who brings them (PhoneNotices.tsx, D-114). Then «Avisarme de lo que quedó sin hacer» (task 331), the account's, whatever the device: a switch and an
 * hour. The server tells (leftNotice.ts), and says here when the next one is.
 */
import { useRef } from "react";
import type { LeftNotice } from "../core/agent.ts";
import { deviceZone } from "../core/clock.ts";
import { localeOf, moment } from "../core/format.ts";
import { failedOf } from "../core/notLoaded.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed, whyNotLoaded } from "./LoadFailed.tsx";
import { PhoneNotices } from "./PhoneNotices.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

/** Every half hour of the day; one in between, set elsewhere, is listed as it is. */
const HOURS = Array.from(
  { length: 48 },
  (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

export function NoticesSettings() {
  return (
    <>
      <PhoneNotices />
      <LeftNoticeSettings />
    </>
  );
}

function LeftNoticeSettings() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.leftNotice()));
  /** What the server has, and how many changes are on their way: only the last answer is shown. */
  const has = useRef<LeftNotice | null>(null);
  const asked = useRef(0);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return <p className="muted small setting-note">{t("offline.old")}</p>;
  if (asked.current === 0) has.current = value;
  const change = async (what: { on: boolean } | { at: string }) => {
    const mine = ++asked.current;
    // When the next one is, the server says: until then, nothing.
    setValue({ ...value, ...what, next: 0 });
    try {
      has.current = await agentApi.leftNotice(what);
      if (mine === asked.current) setValue(has.current);
    } catch (e) {
      const why = failedOf(e);
      toast(why.why === "error" ? t("decisions.failed") : whyNotLoaded(t, why));
      if (mine !== asked.current) return;
      setValue(has.current);
      // One whose answer was lost may have been kept: the server is asked what it has.
      const now = await agentApi.leftNotice().catch(() => null);
      if (!now || mine !== asked.current) return;
      has.current = now;
      setValue(now);
    }
  };
  const elsewhere = value.zone && value.zone !== deviceZone();
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("leftNotice.title")}</span>
          <span className="muted small">{t("leftNotice.help")}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("leftNotice.title")}
            checked={value.on}
            onChange={(e) => void change({ on: e.target.checked })}
          />
        </div>
      </div>
      {value.on && (
        <div className="setting">
          <div className="setting-label">
            <span>{t("leftNotice.at")}</span>
            <span className="muted small" role="status">
              {value.next
                ? t("leftNotice.next", { when: moment(value.next, localeOf(lang)) })
                : "\u00a0"}
            </span>
            {elsewhere && (
              <span className="muted small">{t("leftNotice.zone", { zone: value.zone })}</span>
            )}
          </div>
          <div className="setting-control">
            <select
              className="input auto-width"
              aria-label={t("leftNotice.at")}
              value={value.at}
              onChange={(e) => void change({ at: e.target.value })}
            >
              {[...new Set([...HOURS, value.at])].sort().map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </>
  );
}
