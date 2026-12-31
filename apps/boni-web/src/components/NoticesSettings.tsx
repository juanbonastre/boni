/**
 * Ajustes › Avisos. First whether Boni may interrupt him and what did not sound (Intention.tsx, D-171). On a phone, who brings them (PhoneNotices.tsx, D-114). Then «Avisarme de lo que quedó sin hacer» (task 331), the account's, whatever the device: a switch and an
 * hour. The server tells (leftNotice.ts), and says here when the next one is. Last, «Llamadas» (CallSettings.tsx, D-127).
 */
import type { LeftNotice, LeftNoticeChange } from "../core/agent.ts";
import { deviceZone } from "../core/clock.ts";
import { localeOf, moment } from "../core/format.ts";
import { agentApi, useStore } from "../store.ts";
import { CallSettings } from "./CallSettings.tsx";
import { Loading } from "./Disclosure.tsx";
import { InterruptSettings } from "./Intention.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { PhoneNotices } from "./PhoneNotices.tsx";
import { useKept } from "./useKept.ts";

/** Every half hour of the day; one in between, set elsewhere, is listed as it is. */
const HOURS = Array.from(
  { length: 48 },
  (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

export function NoticesSettings() {
  return (
    <>
      <InterruptSettings />
      <PhoneNotices />
      <LeftNoticeSettings />
      <CallSettings />
    </>
  );
}

function LeftNoticeSettings() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { value, failed, again, change } = useKept<LeftNotice, LeftNoticeChange>(
    agentApi.leftNotice,
  );
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return <p className="muted small setting-note">{t("offline.old")}</p>;
  // When the next one is, the server says: until then, nothing.
  const set = (what: LeftNoticeChange) => void change(what, { ...value, ...what, next: 0 });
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
            onChange={(e) => set({ on: e.target.checked })}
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
              onChange={(e) => set({ at: e.target.value })}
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
