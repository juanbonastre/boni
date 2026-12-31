/**
 * «Compartir» of a collection (docs/datos.md §12.3, D-139): who of this server sees it, what they may do and which of its
 * columns they get. Nothing is given by itself: the text is off until it is ticked, a column made later is not theirs, and
 * what leads to something else of the owner (links to other collections, files) never can be.
 */
import { UserRound } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { DataField } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { type OwnShare, SHARE_LEVELS, type ShareLevel, TEXT } from "../core/shared.ts";
import {
  agentApi,
  askShare,
  errorText,
  loadDataTypes,
  memoriesKey,
  sharesNow,
  toast,
  toastUndo,
  useStore,
} from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";

/** What leads out of the collection stays with its owner (`canShow`, packages/store/src/access.ts). */
const canShow = (f: DataField) => f.type !== "relation" && f.type !== "file" && !f.relation;

interface Draft {
  account: number | null;
  level: ShareLevel;
  fields: string[];
  /** What it was chosen over (`OwnShare.key`); null: not shared with them. */
  was: string | null;
}
const NO_SHARES: OwnShare[] = [];

/** Whom a collection is shared with, by name. */
export const useSharedWith = (type: string) =>
  useStore((s) =>
    s.shares?.of === memoriesKey(s)
      ? s.shares.shares
          .filter((x) => x.type === type)
          .map((x) => x.name)
          .join(", ")
      : "",
  );

export function ShareDialog({ type }: { type: string }) {
  const t = useStore((s) => s.t);
  const of = useStore(memoriesKey);
  const def = useStore((s) => s.dataTypes)?.find((d) => d.id === type);
  const inside = useStore((s) => s.dataTypes)?.some((d) => d.parent === type) ?? false;
  const all = useStore((s) => (s.shares?.of === of ? s.shares : null));
  const [failed, setFailed] = useState<NotLoaded | "old" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const load = async () => {
    try {
      sharesNow(of, await agentApi.shares());
      setFailed(null);
    } catch (e) {
      setFailed(e instanceof ApiError && e.status === 404 ? "old" : failedOf(e));
    }
  };
  useEffect(() => {
    void load();
    void loadDataTypes();
  }, [of]);
  const close = () => askShare(null);
  const name = def?.name ?? "";
  const mine = all?.shares.filter((s) => s.type === type) ?? NO_SHARES;
  const others = all?.people.filter((p) => !mine.some((s) => s.account === p.id)) ?? [];
  const fields = def?.fields.filter(canShow) ?? [];
  const never = def?.fields.filter((f) => !canShow(f)).map((f) => f.name) ?? [];
  const person = (account: number | null) =>
    [...others, ...mine.map((s) => ({ id: s.account, name: s.name }))].find((p) => p.id === account)
      ?.name ?? "";
  /** A new one starts with the least: to see it, its columns and not the text. */
  const fresh = (): Draft => ({
    account: others.length === 1 ? (others[0]?.id ?? null) : null,
    level: "read",
    fields: fields.map((f) => f.id),
    was: null,
  });
  const said = (e: unknown) => {
    if (!(e instanceof ApiError) || e.status === 401) return errorText(t, e);
    if (e.code === "personal-device-only") return t("mail.error.personal-device-only");
    // Something of it changed elsewhere: what there is comes with it.
    void load();
    void loadDataTypes();
    if (e.code !== "changed") return t("shared.failed");
    // Chosen over what is not so any more: chosen again, over what there is now.
    setDraft(null);
    return t("shared.elsewhere");
  };
  const put = async (to: Draft, done: string) => {
    if (busy || to.account === null) return false;
    setBusy(true);
    setError(null);
    try {
      sharesNow(
        of,
        await agentApi.setShare(type, to.account, {
          ...{ level: to.level, fields: to.fields, was: to.was },
        }),
      );
      toast(done);
      setDraft(null);
      return true;
    } catch (e) {
      setError(said(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stop = async (s: OwnShare) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      sharesNow(of, await agentApi.setShare(type, s.account, null));
      if (draft?.account === s.account) setDraft(null);
      toastUndo(t("shared.stopped", { name: s.name }), () =>
        agentApi
          .setShare(type, s.account, { level: s.level, fields: s.fields, was: null })
          .then((now) => sharesNow(of, now))
          .catch((e) => toast(said(e))),
      );
    } catch (e) {
      setError(said(e));
    } finally {
      setBusy(false);
    }
  };
  const editing = draft && mine.some((s) => s.account === draft.account);
  const shown = draft ?? (all && !mine.length && others.length ? fresh() : null);
  const change = (to: Partial<Draft>) => {
    if (shown && !busy) setDraft({ ...shown, ...to });
  };
  const ticks = (s: OwnShare) => {
    const n = fields.filter((f) => s.fields.includes(f.id)).length;
    const columns = n === 1 ? t("shared.column") : t("shared.columns", { n });
    return s.fields.includes(TEXT) ? t("shared.andText", { columns }) : columns;
  };
  const box = (field: string, label: string, locked = false) => (
    <label key={field} className="shared-check">
      <input
        type="checkbox"
        className="blk-check"
        checked={locked || !!shown?.fields.includes(field)}
        disabled={locked}
        onChange={(e) =>
          shown &&
          change({
            fields: e.target.checked
              ? [...shown.fields, field]
              : shown.fields.filter((x) => x !== field),
          })
        }
      />
      <span>{label}</span>
    </label>
  );
  return (
    <Modal
      label={t("shared.title", { name })}
      title={t("shared.title", { name })}
      onClose={close}
      className="share"
    >
      <div className="modal-body share-body" aria-busy={busy}>
        {failed === "old" ? (
          <p>{t("error.serverOld")}</p>
        ) : !all || !def ? (
          failed ? (
            <LoadFailed failed={failed} again={load} />
          ) : (
            <Loading />
          )
        ) : (
          <>
            {mine.length > 0 && (
              <ul className="share-people">
                {mine.map((s) => (
                  <li key={s.account}>
                    <span className="share-who">
                      <b>{s.name}</b>
                      <span className="muted small">
                        {t(`shared.level.${s.level}`)} · {ticks(s)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn small"
                      aria-label={t("shared.changeOf", { name: s.name })}
                      onClick={() =>
                        !busy &&
                        setDraft({
                          ...{ account: s.account, level: s.level, was: s.key },
                          fields: [...s.fields],
                        })
                      }
                    >
                      {t("shared.change")}
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      aria-label={t("shared.stopOf", { name: s.name })}
                      aria-disabled={busy}
                      onClick={() => void stop(s)}
                    >
                      {t("shared.stop")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!shown && others.length > 0 && (
              <button type="button" className="btn share-more" onClick={() => setDraft(fresh())}>
                {t("shared.withMore")}
              </button>
            )}
            {!mine.length && !others.length && (
              <p>{t(all.keeps ? "shared.nobody" : "shared.notKeeper")}</p>
            )}
            {shown && (
              <form
                id={id}
                className="share-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const who = person(shown.account);
                  void put(shown, t(editing ? "shared.saved" : "shared.done", { name: who }));
                }}
              >
                {editing ? (
                  <p>{t("shared.editing", { name: person(shown.account) })}</p>
                ) : (
                  <label className="field">
                    <span className="field-label">{t("shared.with")}</span>
                    <select
                      className="input"
                      value={shown.account ?? ""}
                      onChange={(e) => change({ account: Number(e.target.value) || null })}
                    >
                      <option value="">{t("shared.choose")}</option>
                      {others.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="field">
                  <span className="field-label">{t("shared.can")}</span>
                  <fieldset className="segmented" aria-label={t("shared.can")}>
                    {SHARE_LEVELS.map((l) => (
                      <button
                        key={l}
                        type="button"
                        className={shown.level === l ? "on" : ""}
                        aria-pressed={shown.level === l}
                        onClick={() => change({ level: l })}
                      >
                        {t(`shared.level.${l}`)}
                      </button>
                    ))}
                  </fieldset>
                  <span className="field-help">{t(`shared.levelHelp.${shown.level}`)}</span>
                </div>
                <fieldset className="field shared-choices">
                  <legend className="field-label">{t("shared.sees")}</legend>
                  {/* Without its name a record is nothing to show. */}
                  {fields.map((f) => box(f.id, f.name, f.id === def.titleField))}
                  {box(TEXT, t("access.parts.text"))}
                </fieldset>
                <ul className="share-notes">
                  {never.length > 0 && <li>{t("shared.never", { names: never.join(", ") })}</li>}
                  <li>{t("shared.later")}</li>
                  {shown.fields.includes(TEXT) && <li>{t("shared.textNote")}</li>}
                  {inside && <li>{t("shared.inside")}</li>}
                </ul>
              </form>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
      {shown && def && all && (
        <div className="modal-actions">
          {(mine.length > 0 || editing) && (
            <button type="button" className="btn" onClick={() => !busy && setDraft(null)}>
              {t("flows.cancel")}
            </button>
          )}
          <button
            type="submit"
            form={id}
            className="btn primary"
            aria-disabled={busy || shown.account === null}
          >
            {t(editing ? "editor.save" : "shared.share")}
          </button>
        </div>
      )}
    </Modal>
  );
}

/** Beside a collection's name, only while it is shared: with whom, and the way to it. */
export function SharedWithPill({ type }: { type: string }) {
  const t = useStore((s) => s.t);
  const names = useSharedWith(type);
  if (!names) return null;
  return (
    <button type="button" className="shared-pill" onClick={() => askShare(type)}>
      <UserRound size={13} strokeWidth={1.8} aria-hidden="true" />
      {t("shared.withPill", { names })}
    </button>
  );
}
