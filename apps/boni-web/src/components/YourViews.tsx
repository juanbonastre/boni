/**
 * «Tus vistas» (docs/vistas.md §3): the views he built by talking to Boni, over any screen. Each is drawn with real rows
 * and says where it is used and the drawings it had, which it can go back to; here it gets another name or goes to the
 * Papelera. On the phone, first the list and then the view.
 */
import { fillSlots } from "@boni/views";
import { useEffect, useRef, useState } from "react";
import type { OwnView, OwnViewDetail, OwnViewUse } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { useBackLayer } from "../core/back.ts";
import { moment } from "../core/format.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { phoneLayout } from "../host.ts";
import {
  changeOwn,
  loadOwnViews,
  openUse,
  ownColumnsOf,
  removeOwn,
  useOwnViews,
} from "../ownViews.ts";
import { agentApi, askYourViews, loadDataTypes, loadTableRows, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { RenameInput } from "./CollectionTree.tsx";
import { OwnCards } from "./DatabaseBlock.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { CalcsCode } from "./OwnView.tsx";
import { BackRow } from "./Popover.tsx";

/** How many rows show how it draws. */
const SHOWN = 3;

/** `at`: the view it opens on, or "" for its list. */
export function YourViews({ at }: { at: string }) {
  const t = useStore((s) => s.t);
  const phone = phoneLayout();
  const { list, missed } = useOwnViews();
  const types = useStore((s) => s.dataTypes);
  const [chosen, setChosen] = useState(at);
  /** The one looked at was taken away elsewhere. */
  const [lost, setLost] = useState(false);
  /** The one his hand takes away here, which is not lost. */
  const leaving = useRef("");
  const choose = (id: string) => {
    leaving.current = "";
    setLost(false);
    setChosen(id);
  };
  useEffect(() => choose(at), [at]);
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, [types]);
  const open = list?.find((v) => v.id === chosen);
  // On the computer there is always one beside the list, and it stays that one however the list changes.
  const missing = !!list && !open;
  const first = phone ? "" : (list?.[0]?.id ?? "");
  useEffect(() => {
    if (!missing) return;
    if (chosen && chosen !== leaving.current) setLost(true);
    setChosen(first);
  }, [missing, chosen, first]);
  const back = phone && !!open;
  useBackLayer(back);
  const close = () => (back ? choose("") : askYourViews(null));
  return (
    <Modal label={t("views.yours")} title={t("views.yours")} onClose={close} className="your-views">
      {!list ? (
        <div className="modal-body">
          {missed ? (
            <LoadFailed failed={{ why: "error" }} again={() => loadOwnViews()} />
          ) : (
            <p className="db-loading">{t("chart.loading")}</p>
          )}
        </div>
      ) : !list.length ? (
        <div className="modal-body">
          {lost && <p role="status">{t("views.lost")}</p>}
          <p className="db-hint">{t("views.none")}</p>
        </div>
      ) : (
        <div className="yv">
          {!back && (
            <nav className="yv-list" aria-label={t("views.yours")}>
              {lost && <p role="status">{t("views.lost")}</p>}
              {list.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={v.id === open?.id ? "on" : ""}
                  aria-current={v.id === open?.id}
                  onClick={() => choose(v.id)}
                >
                  <span>{v.name}</span>
                  <small>{usedWords(t, v.uses ?? 0)}</small>
                </button>
              ))}
            </nav>
          )}
          {open && (
            <section className="yv-one" aria-label={open.name}>
              {back && (
                <BackRow
                  label={t("views.all")}
                  back={t("db.opt.back")}
                  onClick={() => choose("")}
                />
              )}
              <One
                key={open.id}
                v={open}
                onLeave={() => {
                  leaving.current = open.id;
                }}
              />
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
const usedWords = (t: ReturnType<typeof useStore.getState>["t"], n: number) =>
  t(n === 0 ? "views.unused" : n === 1 ? "views.used.one" : "views.used", { n });

/** One of them: its drawing, its places, its versions, its name and the way to the Papelera. */
function One({ v, onLeave }: { v: OwnView; onLeave: () => void }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const tick = useStore((s) => s.refreshTick);
  const [d, setD] = useState<OwnViewDetail | null>(null);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  /** The version looked at; null, the one of now. */
  const [seq, setSeq] = useState<number | null>(null);
  const [asked, setAsked] = useState(false);
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const asking = useRef(0);
  const ask = async () => {
    const n = ++asking.current;
    try {
      const got = await agentApi.ownViewDetail(v.id);
      if (n !== asking.current) return;
      setD(got);
      setFailed(null);
    } catch (e) {
      if (n !== asking.current) return;
      // Taken away meanwhile: the list without it.
      if (e instanceof ApiError && e.status === 404) return void loadOwnViews();
      setFailed(failedOf(e));
    }
  };
  // Again when it changes, here or elsewhere, and with the rest of his data: its places are other tables' and pages'.
  useEffect(() => {
    void ask();
    return () => void asking.current++;
  }, [v.version, v.uses, tick]);
  const act = async (what: () => Promise<string | null>) => {
    if (busy) return false;
    setBusy(true);
    const said = await what();
    setWhy(said);
    setBusy(false);
    setAsked(false);
    return said === null;
  };
  const past = d?.versions.find((x) => x.seq === seq);
  const spec = past ? past.spec : v.spec;
  // The first place whose collection is there; with none, the one it was made for.
  const use = d?.uses.find((u) => types?.some((x) => x.id === u.type));
  const type = types?.find((x) => x.id === (use?.type ?? d?.madeFor));
  const slots =
    use?.slots ?? (type && spec ? fillSlots(spec.slots, ownColumnsOf(type, types)) : {});
  const uses = d?.view.uses ?? v.uses ?? 0;
  return (
    <>
      <div className="yv-head">
        {naming ? (
          <RenameInput
            name={v.name}
            label={t("db.view.name")}
            max={60}
            onDone={(name) => {
              setNaming(false);
              if (name && name !== v.name) void act(() => changeOwn(v, { name }));
            }}
          />
        ) : (
          <h3>{v.name}</h3>
        )}
        {!naming && v.spec && (
          <button type="button" className="btn ghost small" onClick={() => setNaming(true)}>
            {t("db.view.rename")}
          </button>
        )}
      </div>
      {d?.from && <p className="muted small">{t("views.from", { name: d.from })}</p>}
      {why && (
        <p className="draft-why" role="alert">
          {why}
        </p>
      )}
      {!spec ? (
        <p className="db-hint">{t("views.newer")}</p>
      ) : type ? (
        <Sample type={type.id} spec={spec} slots={slots} />
      ) : (
        d && (
          <p className="db-hint">
            {t("views.noPlace", { slots: spec.slots.map((s) => s.name).join(", ") || "—" })}
          </p>
        )
      )}
      {spec && <CalcsCode spec={spec} />}
      {past && past !== d?.versions[0] && (
        <div className="yv-back">
          <p>{t("views.looking", { when: moment(past.at) })}</p>
          <button
            type="button"
            className="btn small primary"
            disabled={busy || !past.spec || !v.spec}
            onClick={() => {
              const { spec: was } = past;
              if (was) void act(() => changeOwn(v, { spec: was })).then((ok) => ok && setSeq(null));
            }}
          >
            {t("views.goBack")}
          </button>
          <button type="button" className="btn small" onClick={() => setSeq(null)}>
            {t("views.lookNow")}
          </button>
        </div>
      )}
      {failed ? (
        <LoadFailed failed={failed} again={ask} />
      ) : !d ? (
        <p className="db-loading">{t("chart.loading")}</p>
      ) : (
        <>
          <h4>{t("views.where")}</h4>
          {d.uses.length ? (
            <ul className="yv-rows">
              {d.uses.map((u) => (
                <li key={u.tab ? `${u.type}/${u.tab.id}` : `${u.page?.id}/${u.page?.block}`}>
                  <Place u={u} name={types?.find((x) => x.id === u.type)?.name ?? ""} />
                </li>
              ))}
              {uses > d.uses.length && (
                <li className="muted small">{t("views.more", { n: uses - d.uses.length })}</li>
              )}
            </ul>
          ) : (
            <p className="muted small">{t("views.unusedHint")}</p>
          )}
          <h4>{t("views.versions")}</h4>
          <ul className="yv-rows">
            {d.versions.map((x, i) => (
              <li key={x.seq}>
                <button
                  type="button"
                  aria-current={seq === null ? i === 0 : x.seq === seq}
                  onClick={() => setSeq(i ? x.seq : null)}
                >
                  <span>{i ? moment(x.at) : t("views.now")}</span>
                  <small>{changedWords(t, d.versions, i)}</small>
                </button>
              </li>
            ))}
            {d.older > 0 && <li className="muted small">{t("views.more", { n: d.older })}</li>}
          </ul>
        </>
      )}
      <div className="yv-foot">
        {asked ? (
          <>
            <p role="alert">
              {t(uses === 0 ? "views.sure" : uses === 1 ? "views.sure.one" : "views.sure.n", {
                n: uses,
              })}
            </p>
            <button
              type="button"
              className="btn small danger"
              disabled={busy}
              onClick={() => {
                onLeave();
                void act(() => removeOwn(v));
              }}
            >
              {t("views.toTrash")}
            </button>
            <button type="button" className="btn small" onClick={() => setAsked(false)}>
              {t("editor.cancel")}
            </button>
          </>
        ) : (
          // Once it is known where it is used: the question says it.
          <button
            type="button"
            className="btn small ghost"
            disabled={!d}
            onClick={() => setAsked(true)}
          >
            {t("views.remove")}
          </button>
        )}
      </div>
    </>
  );
}

/** What a version changed of the one before it. */
function changedWords(
  t: ReturnType<typeof useStore.getState>["t"],
  versions: OwnViewDetail["versions"],
  i: number,
): string {
  const [now, was] = [versions[i], versions[i + 1]];
  if (!now) return "";
  if (!was) return t("views.first");
  const renamed = now.name !== was.name;
  const drawn = JSON.stringify(now.spec) !== JSON.stringify(was.spec);
  return [
    ...(renamed ? [t("views.renamed", { name: now.name })] : []),
    ...(drawn ? [t("views.redrawn")] : []),
  ].join(" · ");
}

/** A place that uses it, opened with a press. */
function Place({ u, name }: { u: OwnViewUse; name: string }) {
  const t = useStore((s) => s.t);
  return (
    <button
      type="button"
      onClick={() => {
        askYourViews(null);
        openUse(u);
      }}
    >
      <span>{u.page ? u.page.title || t("page.untitled") : name}</span>
      <small>
        {u.page ? t("views.inPage", { type: name }) : t("views.inTab", { name: u.tab?.name ?? "" })}
      </small>
    </button>
  );
}

/** Its first rows, asked for as a page's table asks for them. */
function Sample({
  type: id,
  spec,
  slots,
}: Pick<Parameters<typeof OwnCards>[0], "spec" | "slots"> & { type: string }) {
  const t = useStore((s) => s.t);
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === id));
  const key = `yours/${id}`;
  const got = useStore((s) => s.tables[key]);
  const failed = useStore((s) => s.notLoaded[`table:${key}`]);
  const ask = (again = false) => loadTableRows(key, id, undefined, [], again);
  useEffect(() => void ask(), [key]);
  if (!type) return null;
  return (
    <div className="yv-sample">
      {got?.got ? (
        <OwnCards
          type={type}
          rows={got.rows.slice(0, SHOWN)}
          spec={spec}
          slots={slots}
          titles={got.titles}
          inside
        />
      ) : failed ? (
        <LoadFailed failed={failed} again={() => ask(true)} />
      ) : (
        <div className="db-loading">{t("chart.loading")}</div>
      )}
    </div>
  );
}
