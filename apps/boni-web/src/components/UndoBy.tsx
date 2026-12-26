/**
 * «Deshacer lo que hizo…» of «Auditoría» (docs/datos.md DT-17): whose changes and since when, what taking them back
 * would do, and doing it. What someone changed after stays as it is and is listed, before and after. Done, it can be
 * taken back from the same window.
 */
import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../core/api.ts";
import type { AuditActor, UndoneBy } from "../core/audit.ts";
import { deviceZone, fromLocalInput, localInput } from "../core/clock.ts";
import { SINCE, type SinceKey, sinceOf } from "../core/undoSince.ts";
import type { T } from "../i18n.ts";
import { agentApi, errorText, rowsChanged, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { whoName } from "./Dash.tsx";

/** Why it was not done, in words. */
function problem(t: T, e: unknown): string {
  if (e instanceof ApiError && e.code === "too-many") {
    const max = (e.body as { max?: unknown } | null)?.max;
    return t("audit.by.tooMany", { max: typeof max === "number" ? max : 2000 });
  }
  if (e instanceof ApiError && e.status === 409) return t("log.cannotUndo");
  return errorText(t, e);
}

const localOf = (at: number, zone: string) => localInput(new Date(at).toISOString(), zone);
/** Null while what is written is no moment. */
function instantOf(said: string, zone: string): number | null {
  const at = Date.parse(fromLocalInput(said, zone) ?? "");
  return Number.isFinite(at) ? at : null;
}

export function UndoByDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const t = useStore((s) => s.t);
  const zone = deviceZone();
  const [opened] = useState(() => Date.now());
  const [key, setKey] = useState<SinceKey>("yesterday");
  const [own, setOwn] = useState(() => localOf(sinceOf("today", opened, zone) ?? opened, zone));
  const [listed, setListed] = useState<{ since: number; list: AuditActor[] } | null>(null);
  const [who, setWho] = useState("");
  const [would, setWould] = useState<UndoneBy | null>(null);
  const [done, setDone] = useState<UndoneBy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const since = useMemo(
    () => (key === "other" ? instantOf(own, zone) : sinceOf(key, opened, zone)),
    [key, own, zone, opened],
  );
  // Who did something since another moment is not who did since this one: nothing is asked with it.
  const actors = listed !== null && listed.since === since ? listed.list : null;
  useEffect(() => {
    let live = true;
    setError(null);
    if (since === null) return;
    agentApi
      .undoByActors(since)
      .then((list) => live && setListed({ since, list }))
      .catch((e) => live && setError(problem(t, e)));
    return () => {
      live = false;
    };
  }, [since]);
  // One who did nothing since then is not chosen any more.
  const chosen = actors?.some((a) => a.who === who) ? who : "";
  useEffect(() => {
    let live = true;
    setWould(null);
    if (!chosen || since === null) return;
    setError(null);
    agentApi
      .undoBy(chosen, since, true)
      .then((r) => live && setWould(r))
      .catch((e) => live && setError(problem(t, e)));
    return () => {
      live = false;
    };
  }, [chosen, since]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
      rowsChanged();
      onDone();
    } catch (e) {
      setError(problem(t, e));
    } finally {
      setBusy(false);
    }
  };
  const undo = () =>
    run(async () => {
      if (chosen && since !== null) setDone(await agentApi.undoBy(chosen, since, false));
    });
  const back = () =>
    run(async () => {
      if (done?.run) await agentApi.undoByBack(done.run);
      onClose();
    });
  const title = t("audit.by.title");
  const nothing = would !== null && would.changes === 0;
  return (
    <Modal label={title} title={title} onClose={onClose} className="undo-by">
      <div className="modal-body">
        {done ? (
          <>
            <p role="status">{said(t, "done", done)}</p>
            <KeptList t={t} r={done} />
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">{t("audit.by.since")}</span>
              <select
                className="input"
                data-first
                value={key}
                disabled={busy}
                onChange={(e) => setKey(e.target.value as SinceKey)}
              >
                {SINCE.map((k) => (
                  <option key={k} value={k}>
                    {t(`audit.by.since.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            {key === "other" && (
              <label className="field">
                <span className="field-label">{t("audit.by.when")}</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={own}
                  max={localOf(opened, zone)}
                  disabled={busy}
                  onChange={(e) => setOwn(e.target.value)}
                />
              </label>
            )}
            <label className="field">
              <span className="field-label">{t("audit.by.who")}</span>
              <select
                className="input"
                value={chosen}
                disabled={busy || !actors?.length}
                onChange={(e) => setWho(e.target.value)}
              >
                <option value="">
                  {t(actors && !actors.length ? "audit.by.nobody" : "audit.by.choose")}
                </option>
                {(actors ?? []).map((a) => (
                  <option key={a.who} value={a.who}>
                    {`${whoName(t, a.who, a.name)} · ${changes(t, a.changes)}`}
                  </option>
                ))}
              </select>
            </label>
            {chosen && !would && !error && (
              <p className="muted" role="status">
                {t("audit.by.looking")}
              </p>
            )}
            {would && (
              <div role="status">
                <p>{nothing ? t("audit.by.nothing") : said(t, "would", would)}</p>
                <KeptList t={t} r={would} />
              </div>
            )}
          </>
        )}
        {error && (
          <p className="decide-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="modal-actions">
        {done ? (
          <>
            {done.run && done.changes > 0 && (
              <button type="button" className="btn" disabled={busy} onClick={() => void back()}>
                {t("toast.undo")}
              </button>
            )}
            <button type="button" className="btn primary" data-first onClick={onClose}>
              {t("models.close")}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              {t("editor.cancel")}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy || !would || nothing}
              aria-busy={busy}
              onClick={() => void undo()}
            >
              {t(busy ? "audit.by.doing" : "audit.by.do")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

const changes = (t: T, n: number) =>
  t(n === 1 ? "audit.by.changes.one" : "audit.by.changes", { n });
const said = (t: T, how: "would" | "done", r: UndoneBy) =>
  t(`audit.by.${how}`, {
    changes: changes(t, r.changes),
    records: t(r.records === 1 ? "audit.records.one" : "audit.records", { n: r.records }),
  });

/** What stays as it is, since someone changed it after: its record, what of it, and who. */
function KeptList({ t, r }: { t: T; r: UndoneBy }) {
  if (!r.kept.length) return null;
  return (
    <>
      <p>{t(r.keptAll === 1 ? "audit.by.kept.one" : "audit.by.kept", { n: r.keptAll })}</p>
      <ul className="undo-by-kept">
        {r.kept.map((k) => (
          <li key={`${k.target}:${k.field}`}>
            {[
              r.names.titles[k.target] || r.names.types[k.type] || t("audit.oneRecord"),
              k.field === "$body" ? t("audit.theText") : k.field && r.names.fields[k.field],
            ]
              .filter(Boolean)
              .join(" · ")}
            {k.by && <span className="muted"> · {whoName(t, k.by, k.name)}</span>}
          </li>
        ))}
        {r.keptAll > r.kept.length && (
          <li className="muted">{t("audit.andMore", { n: r.keptAll - r.kept.length })}</li>
        )}
      </ul>
    </>
  );
}
