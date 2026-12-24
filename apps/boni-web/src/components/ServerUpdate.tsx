/**
 * «Servidor» in Ajustes (A-51): the version running, the newest published one, and installing it with the owner's
 * one-time code; then how it goes, also across the minute in which the server does not answer. What installs it is
 * outside the server (apps/server/updater): this only asks and shows what that piece says.
 */
import { useEffect, useRef, useState } from "react";
import type { ServerUpdateView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import type { T } from "../i18n.ts";
import { agentApi, errorText, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { ServerMeasures } from "./ServerMeasures.tsx";
import { Disclosure, Loading } from "./SettingsModal.tsx";

const OFTEN = 3000;
const PHASES = ["code", "checking", "downloading", "building", "copying", "starting", "undoing"];
/** Why an update did not go through, when there is something the owner can do or know about it. */
const REASONS = [
  "not-the-release",
  "ci-running",
  "ci-red",
  "no-github",
  "bad-source",
  "no-room",
  "build",
  "did-not-start",
  "did-not-answer",
  "cut",
  "docker",
  "busy",
  "too-many-codes",
];
const ERRORS = ["update-off", "update-running", "update-nobody", "update-code", "update-changed"];

interface Asked {
  id?: string;
  after?: number | null;
  lost?: number | null;
  at: number;
}
const pending = (a: Asked, v: ServerUpdateView): boolean => {
  const ms = Date.now() - a.at;
  if (a.id) return v.run?.id !== a.id && ms < 60_000;
  if (a.lost !== undefined) return (v.run?.startedAt ?? null) === a.lost && ms < 20_000;
  return v.lookedAt === a.after && ms < 60_000;
};

const why = (t: T, reason: string | null) =>
  t(`server.reason.${reason && REASONS.includes(reason) ? reason : "other"}`);

export function ServerUpdate() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [view, setView] = useState<ServerUpdateView | null>(null);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** What was asked here and is not in the server's answer yet: the id of an update, the last look before it, or, for
   * an update whose request got no answer, when the one before began. */
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The refused code's update, once he types another: what was said of it goes. */
  const [seen, setSeen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const live = useRef(true);

  const read = async () => {
    try {
      const v = await agentApi.serverUpdate();
      if (!live.current) return;
      setView(v);
      setFailed(null);
      if (v.run && v.run.outcome === null) setError(null);
      setAsked((a) => (a && pending(a, v) ? a : null));
    } catch (e) {
      if (!live.current) return;
      // A server from before this: it is updated by hand, as always.
      if (e instanceof ApiError && e.status === 404) setView({ on: false } as ServerUpdateView);
      else setFailed(failedOf(e));
    }
  };
  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
    };
  }, []);

  const run = view?.run ?? null;
  const going = Boolean(run && run.outcome === null) || Boolean(asked?.id);
  const watching = going || Boolean(asked);
  useEffect(() => {
    if (!watching) return;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(() => void read().finally(() => live.current && next()), OFTEN);
    };
    next();
    return () => window.clearTimeout(timer);
  }, [watching]);

  if (!view) return failed ? <LoadFailed failed={failed} again={read} /> : <Loading />;
  const measures = view.measures && <ServerMeasures />;
  if (!view.on)
    return (
      <>
        <p className="muted small setting-note">{t("server.off")}</p>
        {measures}
      </>
    );

  const say = (e: unknown) =>
    setError(
      e instanceof ApiError && ERRORS.includes(e.code)
        ? t(`server.error.${e.code}`)
        : errorText(t, e),
    );
  const look = async () => {
    setError(null);
    setAsked({ after: view.lookedAt, at: Date.now() });
    try {
      await agentApi.lookServerUpdate();
    } catch (e) {
      setAsked(null);
      say(e);
    }
  };
  const release = view.release;
  const install = async () => {
    if (!release || sending) return;
    if (!/^\d{6}$/.test(code)) return setError(t("server.error.update-code"));
    setError(null);
    setSending(true);
    try {
      const id = await agentApi.installServer(release.version, release.commit, code);
      setAsked({ id, at: Date.now() });
    } catch (e) {
      say(e);
      // No answer is not a no: it may have begun all the same, so the server is asked until it answers.
      if (!(e instanceof ApiError)) setAsked({ lost: run?.startedAt ?? null, at: Date.now() });
      // What is published may have changed under him: the new one is shown, and he decides again.
      void read();
    } finally {
      // A code is good once, also when it was refused.
      setCode("");
      setSending(false);
    }
  };
  const date = (ms: number) =>
    new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(ms);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(`${iso}T00:00:00Z`));
  const versions = run && { version: run.version, previous: run.previous };
  const ended =
    run?.outcome && versions && !going
      ? t(
          `server.outcome.${
            ["installed", "nothing-changed", "rolled-back", "refused"].includes(run.outcome)
              ? run.outcome
              : "broken"
          }`,
          { ...versions, when: date(run.endedAt ?? run.startedAt), why: why(t, run.reason) },
        )
      : null;
  const phase = asked?.id && run?.id !== asked.id ? "code" : (run?.phase ?? "");

  const refused = run?.outcome === "refused";
  const said = error ?? (refused && run.id !== seen ? ended : null);
  const wrong = said && (
    <p className="small setting-note bad" role="alert">
      {said}
    </p>
  );

  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("server.current", { version: view.current ?? "" })}</span>
          <span className="muted small">
            {view.lookError
              ? t("server.lookFailed")
              : !release && view.lookedAt
                ? t("server.newest", { when: date(view.lookedAt) })
                : null}
          </span>
        </div>
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            aria-disabled={watching}
            onClick={() => !watching && void look()}
          >
            {asked?.after !== undefined ? t("server.looking") : t("server.look")}
          </button>
        </div>
      </div>
      {going ? (
        <div className="setting stacked" role="status" aria-busy="true">
          <div className="setting-label">
            <span>
              {phase === "undoing"
                ? t("server.undoing", { previous: run?.previous ?? "" })
                : t("server.updating", { version: run?.version || (release?.version ?? "") })}
            </span>
            <span className="muted small">
              {failed ? t("server.away") : PHASES.includes(phase) ? t(`server.phase.${phase}`) : ""}
            </span>
          </div>
        </div>
      ) : (
        <>
          {ended && !refused && (
            <p
              className={`small setting-note server-ended${run?.outcome === "installed" ? " muted" : " bad"}`}
              role="status"
            >
              {ended}
            </p>
          )}
          {release && (
            <>
              <div className="setting">
                <div className="setting-label">
                  <span>{t("server.release", { version: release.version })}</span>
                  <span className="muted small">
                    {release.ci === "green"
                      ? t("server.releaseHelp", { date: day(release.date) })
                      : t(`server.wait.${release.ci}`)}
                  </span>
                </div>
                {release.ci === "green" && (
                  <form
                    className="setting-control with-gap"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void install();
                    }}
                  >
                    <input
                      className="input server-code"
                      aria-label={t("server.code")}
                      placeholder={t("server.code")}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      value={code}
                      // Authenticator apps show and copy it as «123 456».
                      onChange={(e) => {
                        setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                        setError(null);
                        setSeen(run?.id ?? null);
                      }}
                    />
                    <button type="submit" className="btn primary" aria-disabled={sending}>
                      {t("server.install")}
                    </button>
                  </form>
                )}
              </div>
              {wrong}
              {release.needs && (
                <Disclosure title={t("server.needs")}>
                  <p className="small server-needs">{release.needs}</p>
                </Disclosure>
              )}
            </>
          )}
        </>
      )}
      {!release && wrong}
      {measures}
    </>
  );
}
