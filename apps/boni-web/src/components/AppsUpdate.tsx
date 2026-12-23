/**
 * «Las apps de este ordenador» in Ajustes › Escritorio (A-52): Boni's and Boni Calendar's versions here, and updating both
 * to the ones that go with the server, with the system's password once. The shell does it (boni-desktop's update.cjs)
 * and says how it goes to every window, so it can be left and come back to; the store starts Boni again.
 */
import { useEffect, useState } from "react";
import { type AppVersions, newerApps } from "../core/agent.ts";
import { host } from "../host.ts";
import { agentApi, appsRow, useStore } from "../store.ts";

const NAMES = { boni: "Boni", calendar: "Boni Calendar" } as const;
type Installed = { boni: string | null; calendar: string | null };

export function AppsUpdate() {
  const t = useStore((s) => s.t);
  const now = useStore((s) => s.apps);
  const apps = host.desktop?.apps;
  const [here, setHere] = useState<Installed | null>(null);
  const [wanted, setWanted] = useState<AppVersions | null>(null);
  const phase = now?.phase ?? null;

  useEffect(() => {
    appsRow.shown = true;
    return () => {
      appsRow.shown = false;
    };
  }, []);
  // As it opens, and as an update begins and ends.
  const going = phase !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `going` says when to read again
  useEffect(() => {
    void apps?.installed().then(setHere, () => undefined);
    void agentApi.serverUpdate().then(
      (v) => setWanted(v.desktop),
      () => setWanted(null),
    );
  }, [going, apps]);

  if (!apps || !here || (!here.boni && !here.calendar)) return null;
  const list = (v: Partial<Record<keyof Installed, string | null>>) =>
    (["boni", "calendar"] as const)
      .filter((a) => v[a])
      .map((a) => (v[a] === "0.0.0" ? t("apps.broken", { app: NAMES[a] }) : `${NAMES[a]} ${v[a]}`))
      .join(" · ");
  const news = newerApps(here, wanted);
  const behind = Object.keys(news).length > 0;
  const installed = phase === "restart";

  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{behind ? t("apps.new", { list: list(news) }) : t("apps.title")}</span>
          <span className="muted small" role="status">
            {phase
              ? t(`apps.phase.${phase}`, { n: now?.percent ?? 0 })
              : behind
                ? t("apps.help", { list: list(here) })
                : `${list(here)}${wanted ? ` · ${t("apps.current")}` : ""}`}
          </span>
        </div>
        {(behind || installed) && (
          <div className="setting-control">
            <button
              type="button"
              className="btn primary"
              aria-disabled={phase !== null && !installed}
              onClick={() => {
                if (installed) apps.restart();
                else if (wanted && !phase) void apps.update(wanted);
              }}
            >
              {t(installed ? "apps.restart" : "server.install")}
            </button>
          </div>
        )}
      </div>
      {now?.error && (
        <p className="small setting-note bad" role="alert">
          {t(`apps.error.${now.error}`)}
        </p>
      )}
    </>
  );
}
