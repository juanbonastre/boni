/**
 * A record of a collection someone shared, with a control for each column (docs/datos.md §12.3): what is written is kept
 * apart (core/shared.ts) until it is saved or thrown away, so closing the form, an answer that never comes or a change
 * of someone else's loses nothing of it. Only what was touched is sent, with what it was, and who shares it decides
 * when this account only proposes.
 */
import { textMark } from "@boni/views";
import { useCallback, useEffect, useId, useState } from "react";
import type { DataField, DataValue } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { cellText, problemText, readCell } from "../core/cellInput.ts";
import { localeOf } from "../core/format.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import {
  newDraft,
  parseSharedRow,
  type SharedCollection,
  type SharedDraft,
  type SharedRow,
  setSharedDraft,
  sharedDraft,
  TEXT,
  useSharedDraft,
} from "../core/shared.ts";
import { agentApi, toast, toastUndo, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { refusedShared, saidAdded, saidValue } from "./sharedWords.ts";

/** The kinds written in an input of one line; what is in none of these lists is only read here. */
const LINE: Record<string, string> = {
  text: "text",
  number: "text",
  money: "text",
  duration: "text",
  url: "url",
  email: "email",
  phone: "tel",
  date: "date",
  time: "time",
  datetime: "datetime-local",
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function SharedRowForm({
  c,
  row,
  isNew,
  draft: key,
  put,
  drop,
  again,
  onClose,
}: {
  c: SharedCollection;
  /** As the list has it; null: a new one, or one that is not there any more. */
  row: SharedRow | null;
  isNew: boolean;
  draft: string;
  put: (row: SharedRow) => void;
  drop: (id: string) => void;
  again: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  const draft = useSharedDraft(key);
  /** The record whole, with its text; asked again when the list says it changed. */
  const [whole, setWhole] = useState<SharedRow | null>(c.text ? null : row);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  /** Of one with no amount yet, where it has a sign: earned, not spent. Kept with what is written, once something is. */
  const [earned, setEarned] = useState(!!draft?.earned);
  const id = useId();
  // What was written before the level went down is still there to be read, and thrown away by hand.
  const may = c.level !== "read" || !!draft;
  const rowId = row?.id;
  const values = JSON.stringify(row?.values);
  const read = useCallback(async () => {
    if (!rowId) return;
    try {
      const got = await agentApi.sharedRow(c, rowId);
      if (got) setWhole(got);
      setFailed(null);
    } catch (e) {
      setFailed(failedOf(e));
    }
  }, [rowId, c.owner.id, c.id]);
  useEffect(() => {
    if (c.text) void read();
    else if (row) setWhole(row);
  }, [read, values, c.text]);

  const from = draft?.from ?? whole;
  /** Whether it was spent or earned is asked: of one with no amount as it was begun, whatever someone put in it since. */
  const asks =
    !!c.signed &&
    (isNew || draft?.earned !== undefined || (!!from && (from.values[c.signed] ?? null) === null));
  /** Writes in what is being written; put back as it was, it is not a change any more. */
  const change = (to: (d: SharedDraft) => SharedDraft) => {
    if (busy) return;
    const first = { ...newDraft(c, isNew ? null : whole), ...(asks ? { earned } : {}) };
    setSharedDraft(key, to(sharedDraft(key) ?? first));
    setError(null);
  };
  const type = (f: DataField, v: string | string[] | boolean) => {
    setWrong(({ [f.id]: _, ...rest }) => rest);
    const { [f.id]: _, ...rest } = sharedDraft(key)?.typed ?? {};
    const as = from?.values[f.id] ?? null;
    const before =
      typeof v === "boolean" ? as === true : Array.isArray(v) ? (as ?? []) : cellText(f, as, lang);
    change((d) => ({ ...d, typed: same(v, before) ? rest : { ...rest, [f.id]: v } }));
  };
  /** What is chosen gives an amount its sign, not how it was typed: one with none was kept as earned (D-144). */
  const signed = (v: DataValue): DataValue =>
    typeof v === "number" ? (earned ? Math.abs(v) : -Math.abs(v)) : v;
  const save = async () => {
    if (busy) return;
    if (!draft) return onClose();
    const to: Record<string, DataValue> = {};
    const bad: Record<string, string> = {};
    for (const f of c.fields) {
      const v = draft.typed[f.id];
      if (v === undefined) continue;
      if (typeof v !== "string") {
        to[f.id] = v;
        continue;
      }
      const as = from?.values[f.id] ?? null;
      if (f.type === "select") to[f.id] = v || null;
      else {
        const got = readCell(f, v, { lang, was: as });
        if (got.ok) to[f.id] = asks && f.id === c.signed ? signed(got.value) : got.value;
        else bad[f.id] = problemText(t, got.problem, f, lang);
      }
    }
    setWrong(bad);
    const first = Object.keys(bad)[0];
    if (first) return document.getElementById(`${id}-${first}`)?.focus();
    const { body } = draft;
    setBusy(true);
    setError(null);
    try {
      if (isNew) {
        const made = await agentApi.addSharedRow(c, {
          id: draft.id,
          values: to,
          ...(body ? { body } : {}),
        });
        setSharedDraft(key, null);
        if (made) put(made);
        saidAdded(c, made, drop);
      } else if (from) {
        const was = Object.fromEntries(
          // What this writes too: the first answer may have been the one that was lost.
          Object.entries(to).map(([f, v]) => [f, [from.values[f] ?? null, v]]),
        );
        const text =
          body === undefined ? {} : { body, bodyWas: [from.bodyMark ?? "", textMark(body)] };
        const now = await agentApi.saveSharedRow(c, from.id, { values: to, was, ...text });
        setSharedDraft(key, null);
        if (now) put(now);
        saidSaved(from, now, to, body);
      }
      onClose();
    } catch (e) {
      refused(e);
    } finally {
      setBusy(false);
    }
  };
  /** «Guardado», with its way back while it is still what this left. */
  const saidSaved = (
    had: SharedRow,
    now: SharedRow | null,
    to: Record<string, DataValue>,
    body: string | undefined,
  ) => {
    if (!now) return toast(t("shared.proposed", { name: c.owner.name }));
    const back = async () => {
      try {
        const undone = await agentApi.saveSharedRow(c, had.id, {
          values: Object.fromEntries(Object.keys(to).map((f) => [f, had.values[f] ?? null])),
          was: Object.fromEntries(Object.keys(to).map((f) => [f, [now.values[f] ?? null]])),
          ...(body === undefined ? {} : { body: had.body ?? "", bodyWas: [now.bodyMark ?? ""] }),
        });
        if (undone) put(undone);
        toast(t("audit.undone"));
      } catch (e) {
        const since = e instanceof ApiError && e.status === 409;
        toast(since ? t("log.cannotUndo") : refusedShared(t, e, c));
      }
    };
    toastUndo(t("shared.saved"), back);
  };
  /** Someone else changed it meanwhile: what is written stays, over what there is now, and saving again puts it. */
  const refused = (e: unknown) => {
    setError(refusedShared(t, e, c));
    if (!(e instanceof ApiError)) return;
    const said = e.body as Record<string, unknown> | null;
    const had = sharedDraft(key);
    if (e.status === 409 && had?.from) {
      if (e.code === "text-changed" && typeof said?.text === "string") {
        const now = { ...had.from, body: said.text, bodyMark: textMark(said.text) };
        setSharedDraft(key, { ...had, from: now, changed: [...new Set([...had.changed, TEXT])] });
      } else if (e.code === "changed") {
        const now = parseSharedRow(said?.row);
        const fields = Array.isArray(said?.fields) ? (said.fields as string[]) : [];
        // Its text is compared on its own: taken from here, a change of it would pass unseen.
        const { body, bodyMark } = had.from;
        // An amount somebody else put meanwhile, over none typed here, has its sign: nothing to ask of it any more.
        const { earned: _, ...rest } = had;
        const theirs = !!c.signed && had.typed[c.signed] === undefined;
        if (now)
          setSharedDraft(key, {
            ...(theirs && (now.values[c.signed as string] ?? null) !== null ? rest : had),
            from: { ...now, ...(body === undefined ? {} : { body, bodyMark }) },
            changed: [...new Set([...had.changed, ...fields])],
          });
      }
    }
    void again();
  };
  const remove = async () => {
    if (busy || !from) return;
    setBusy(true);
    setError(null);
    try {
      const gone = await agentApi.deleteSharedRow(c, from.id);
      setSharedDraft(key, null);
      if (gone) drop(from.id);
      if (!gone) toast(t("shared.proposed", { name: c.owner.name }));
      else
        toastUndo(t("shared.deleted"), () =>
          agentApi
            .restoreSharedRow(c, from.id)
            .then((r) => r && put(r))
            .catch((e) => toast(refusedShared(t, e, c))),
        );
      onClose();
    } catch (e) {
      refused(e);
    } finally {
      setBusy(false);
    }
  };
  const titleField = c.fields.find((f) => f.id === c.title);
  const name =
    (titleField && saidValue(titleField, whole?.values[c.title], locale)) ||
    (isNew ? t("shared.new") : t("page.untitled"));
  /** Under a control: what is wrong with it, or what someone else left in it. */
  const under = (f: { id: string }, now: string) =>
    wrong[f.id] ? (
      <span className="field-error" role="alert">
        {wrong[f.id]}
      </span>
    ) : draft?.changed.includes(f.id) ? (
      <span className="shared-now">
        {now ? t("shared.now", { value: now }) : t("shared.nowEmpty")}
      </span>
    ) : null;
  const control = (f: DataField) => {
    const v = from?.values[f.id] ?? null;
    const typed = draft?.typed[f.id];
    const at = `${id}-${f.id}`;
    const said = saidValue(f, v, locale);
    if (f.type === "checkbox")
      return (
        <div className="field" key={f.id}>
          <label className="shared-check">
            <input
              id={at}
              type="checkbox"
              className="blk-check"
              checked={typeof typed === "boolean" ? typed : v === true}
              disabled={!may}
              onChange={(e) => type(f, e.target.checked)}
            />
            <span>{f.name}</span>
          </label>
          {draft?.changed.includes(f.id) && (
            <span className="shared-now">{t(v === true ? "shared.nowOn" : "shared.nowOff")}</span>
          )}
        </div>
      );
    const kind = LINE[f.type];
    const known = kind || ["longtext", "select", "multiselect"].includes(f.type);
    if (!may || !known)
      return (
        <div className="field" key={f.id}>
          <span className="field-label">{f.name}</span>
          <span className="shared-read">{said || t("db.emptyWord")}</span>
        </div>
      );
    if (f.type === "multiselect") {
      const on = Array.isArray(typed) ? typed : Array.isArray(v) ? v : [];
      return (
        <fieldset className="field shared-choices" key={f.id}>
          <legend className="field-label">{f.name}</legend>
          <div className="choices">
            {(f.options ?? []).map((o) => (
              <button
                key={o.id}
                type="button"
                className={`choice${on.includes(o.id) ? " on" : ""}`}
                aria-pressed={on.includes(o.id)}
                onClick={() =>
                  type(f, on.includes(o.id) ? on.filter((x) => x !== o.id) : [...on, o.id])
                }
              >
                {o.name}
              </button>
            ))}
          </div>
          {under(f, said)}
        </fieldset>
      );
    }
    const text = typeof typed === "string" ? typed : cellText(f, v, lang);
    const props = {
      id: at,
      value: text,
      "aria-invalid": !!wrong[f.id],
      onChange: (e: { target: { value: string } }) => type(f, e.target.value),
    };
    return (
      <label className="field" key={f.id} htmlFor={at}>
        <span className="field-label">{f.name}</span>
        {f.type === "select" ? (
          <select className="input" {...props}>
            <option value="">{t("db.emptyWord")}</option>
            {(f.options ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : f.type === "longtext" ? (
          <textarea className="input area" {...props} />
        ) : (
          <input
            type={kind}
            className={`input${f.type === "date" || f.type === "datetime" ? " date" : ""}`}
            {...props}
          />
        )}
        {under(f, said)}
      </label>
    );
  };
  const text = draft?.body ?? from?.body ?? "";
  const ready = isNew || !!from;
  const gone = !isNew && !row;
  return (
    <Modal label={name} title={name} onClose={onClose} className="shared">
      <form
        className="modal-body"
        id={id}
        aria-busy={busy}
        // The kinds are read here, in the language's own way, and said in words.
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {failed && !whole && <LoadFailed failed={failed} again={read} />}
        {!ready && !failed && <Loading />}
        {ready && (
          <>
            {gone && (
              <p className="shared-now" role="status">
                {t("shared.goneRow")}
              </p>
            )}
            {asks && may && (
              <fieldset className="field shared-choices" aria-label={t("shared.kind")}>
                <div className="choices">
                  {[false, true].map((is) => (
                    <button
                      key={String(is)}
                      type="button"
                      className={`choice${earned === is ? " on" : ""}`}
                      aria-pressed={earned === is}
                      onClick={() => {
                        if (busy) return;
                        setEarned(is);
                        if (draft) change((d) => ({ ...d, earned: is }));
                      }}
                    >
                      {t(is ? "shared.earned" : "shared.spent")}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {c.fields.map(control)}
            {c.text &&
              (may ? (
                <label className="field" htmlFor={`${id}-text`}>
                  <span className="field-label">{t("access.parts.text")}</span>
                  <textarea
                    id={`${id}-text`}
                    className="input area shared-text"
                    value={text}
                    onChange={(e) => {
                      const body = e.target.value;
                      change(({ body: _, ...d }) =>
                        body === (from?.body ?? "") ? d : { ...d, body },
                      );
                    }}
                  />
                  {under({ id: TEXT }, from?.body ?? "")}
                </label>
              ) : (
                text && (
                  <div className="field">
                    <span className="field-label">{t("access.parts.text")}</span>
                    <p className="shared-read">{text}</p>
                  </div>
                )
              ))}
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
      {may && (
        <div className="modal-actions">
          {!isNew && !gone && (
            <button
              type="button"
              className="btn shared-delete"
              aria-disabled={busy || !ready}
              onClick={() => void remove()}
            >
              {t(c.level === "write" ? "db.delete" : "shared.proposeDelete")}
            </button>
          )}
          {draft && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (busy) return;
                setSharedDraft(key, null);
                setWrong({});
                setError(null);
                if (gone || isNew) onClose();
              }}
            >
              {t("mobile.discard")}
            </button>
          )}
          {!gone && (
            <button
              type="submit"
              form={id}
              className="btn primary"
              aria-disabled={busy || !ready || !draft}
            >
              {t(
                c.level === "propose" ? "shared.proposeDo" : isNew ? "shared.addDo" : "editor.save",
              )}
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
