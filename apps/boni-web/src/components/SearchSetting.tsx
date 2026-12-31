/**
 * Ajustes › Privacidad: «Salir a internet desde el chat» (docs/internet.md IN-32 and IN-33, D-121, D-154), the account's: off,
 * Boni neither searches nor reads a page. Under it, who sees what of each (searching needs a key of OpenRouter; reading
 * does not), and what the day's took and cost.
 */
import { useState } from "react";
import { ApiError } from "../core/api.ts";
import { localeOf, money } from "../core/format.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

export function SearchSetting() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.search()));
  const [busy, setBusy] = useState(false);
  if (failed) return <LoadFailed failed={failed} again={again} said />;
  if (!value) return null;
  const change = async (on: boolean) => {
    setBusy(true);
    try {
      setValue(await agentApi.search(on));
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
          <span>{t("search.on")}</span>
          <span className="muted small">{t(value.key ? "search.where" : "search.noKey")}</span>
          {value.key && value.today > 0 && (
            <span className="muted small">
              {t("search.today", {
                n: value.today,
                max: value.max,
                cost: money(value.eur, { locale: localeOf(lang) }),
              })}
            </span>
          )}
          {value.pages && <span className="muted small">{t("search.pages")}</span>}
          {value.pages && value.pages.today > 0 && (
            <span className="muted small">{t("search.pagesToday", { ...value.pages })}</span>
          )}
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("search.on")}
            checked={value.on}
            disabled={busy}
            onChange={(e) => void change(e.target.checked)}
          />
        </div>
      </div>
    </div>
  );
}
