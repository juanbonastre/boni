/**
 * Ajustes → Modelos › «Tu plan de Claude» (docs/suscripciones.md, D-126): whether the chat may answer with the plan the
 * owner pays, through Claude Code on their server. Off until they turn it on, and on only while it is signed in there.
 * Shown only to that account on a personal device; what it spends and what Anthropic may do with it is said beside it.
 * Once on, whether it looks at his data before it answers (D-191), which starts off.
 */
import { useState } from "react";
import type { ClaudePlan } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { agentApi, errorText, reloadModelChoices, toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { OutLink } from "./OutLink.tsx";
import { Switch } from "./Switch.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

/** Where Anthropic keeps the choice of using what it receives to train (its own page). */
const PRIVACY = "https://claude.ai/settings/data-privacy-controls";
const STATES = ["ready", "signed-out", "unavailable"];

export function PlanSettings({ readOnly }: { readOnly: boolean }) {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.claudePlan()));
  const [busy, setBusy] = useState(false);
  if (value === null) return null;
  const ask = async (get: () => Promise<ClaudePlan | null>) => {
    if (busy) return;
    setBusy(true);
    try {
      const v = await get();
      if (v) setValue(v);
    } catch (e) {
      const why =
        e instanceof ApiError && e.code.startsWith("plan-")
          ? t(`models.plan.no.${e.code.slice("plan-".length)}`)
          : errorText(t, e);
      toast(why);
      // What it says of itself now, so the line under the switch and the notice agree.
      const v = await agentApi.claudePlan().catch(() => null);
      if (v) setValue(v);
    } finally {
      setBusy(false);
    }
    void reloadModelChoices();
  };
  const state = value && (STATES.includes(value.state) ? value.state : "failed");
  return (
    <section className="settings-group" aria-label={t("models.plan")} aria-busy={busy}>
      <h4>{t("models.plan")}</h4>
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : (
        <>
          <div className="setting">
            <div className="setting-label">
              <span>{t("models.plan.switch")}</span>
              <span className="muted small">{t("models.plan.help")}</span>
              <span className="muted small">
                {t("models.plan.data")} <OutLink to={PRIVACY}>{t("models.plan.dataLink")}</OutLink>
              </span>
              <span className="small" role="status">
                {state
                  ? t(`models.plan.${state}`, { version: value.version })
                  : t("models.plan.asking")}
              </span>
            </div>
            <div className="setting-control with-gap">
              {state && state !== "ready" && (
                <button
                  type="button"
                  className="btn small"
                  aria-disabled={busy}
                  onClick={() => void ask(() => agentApi.claudePlan())}
                >
                  {t("models.plan.look")}
                </button>
              )}
              <input
                type="checkbox"
                className="switch"
                aria-label={t("models.plan.switch")}
                checked={value?.on ?? false}
                // Off can always be; on, once the server says it is signed in (and it asks again as it does it).
                disabled={readOnly || !value || (!value.on && state !== "ready")}
                onChange={(e) => {
                  const on = e.target.checked;
                  void ask(() => agentApi.setClaudePlan(on));
                }}
              />
            </div>
          </div>
          {value?.on && value.looks !== null && (
            <Switch
              name={t("models.plan.looks")}
              help={t("models.plan.looks.help")}
              on={value.looks}
              disabled={readOnly}
              turn={(on) => void ask(() => agentApi.setClaudePlanLooks(on))}
            />
          )}
        </>
      )}
    </section>
  );
}
