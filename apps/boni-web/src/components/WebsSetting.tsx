/**
 * Ajustes › Privacidad: «Las automatizaciones pueden consultar webs» (docs/internet.md IN-13), the account's: off, none
 * asks anything from that moment, not even one that was waiting to try again. Under it, the sites each one may ask.
 */
import { useState } from "react";
import { ApiError } from "../core/api.ts";
import { agentApi, openSettings, showAutomation, toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

export function WebsSetting() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.webs()));
  const [busy, setBusy] = useState(false);
  if (failed) return <LoadFailed failed={failed} again={again} said />;
  if (!value) return null;
  const change = async (on: boolean) => {
    setBusy(true);
    try {
      setValue(await agentApi.webs(on));
    } catch (e) {
      toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
      // One whose answer was lost may have been kept: the server says what it has.
      void again();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="webs-setting">
      <div className="setting">
        <div className="setting-label">
          <span>{t("webs.on")}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("webs.on")}
            checked={value.on}
            disabled={busy}
            onChange={(e) => void change(e.target.checked)}
          />
        </div>
      </div>
      {value.askers.length > 0 && (
        <ul className="webs-askers" aria-label={t("webs.sites")}>
          {value.askers.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  openSettings(false);
                  showAutomation(a.id);
                }}
              >
                {a.name}
              </button>
              <span className="muted small">{a.hosts.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
