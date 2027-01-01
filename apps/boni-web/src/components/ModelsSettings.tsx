import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ModelsList, ModelsView as View } from "../core/agent.ts";
import { localeOf, money } from "../core/format.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { phoneLayout } from "../host.ts";
import { agentApi, errorText, reloadModelChoices, toast, useStore } from "../store.ts";
import { ChatGptSettings } from "./ChatGptSettings.tsx";
import { Kpi } from "./Dash.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { AccountRows, AddPanel, Budget, Connections, ModelPanel, ModelRows } from "./Models.tsx";
import { PlanSettings } from "./PlanSettings.tsx";
import { Switch } from "./Switch.tsx";

/**
 * Ajustes → Modelos (docs/automatizaciones.md §5.16, AU-232): one list of loaded models with their tags, no uses;
 * «De la cuenta» above it, a row per kind of call; under it the month's spending, the budget and the keys. A click
 * opens a model in the list's place; «Añadir modelo» opens the finder. Every change needs a personal device
 * (AU-243): on a shared one, and on the phone, the page is read.
 */
export function ModelsSettings() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  // The budget, the keys and the month's total (the view of before); the list, its tags and «De la cuenta».
  const [view, setView] = useState<View | null>(null);
  const [list, setList] = useState<ModelsList | null>(null);
  const [error, setError] = useState<NotLoaded | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ model: string } | "add" | null>(null);
  const [keys, setKeys] = useState(false);
  const [turning, setTurning] = useState(false);
  // Counts what this page changed: an answer asked for before a change says what was, and is not painted over it.
  const changes = useRef(0);
  const reads = useRef({ asked: 0, shown: 0 });
  const load = async () => {
    const asked = changes.current;
    const read = ++reads.current.asked;
    try {
      const [v, l] = await Promise.all([
        agentApi.models(),
        agentApi.modelsList().catch((e: unknown) => {
          setListError(errorText(t, e));
          return null;
        }),
      ]);
      if (asked !== changes.current || read < reads.current.shown) return;
      reads.current.shown = read;
      setView(v);
      if (l) setListError(null);
      // Without the list (it could not be read) the page still has the budget and the keys, and changes nothing else;
      // one it had already is kept.
      setList(
        (had) =>
          l ?? had ?? { models: [], tags: [], account: [], evaluating: null, personal: false },
      );
      setError(null);
    } catch (e) {
      setError(failedOf(e));
    }
  };
  useEffect(() => {
    void load();
    // Left open, it does not go on saying what it said: what the calls cost meanwhile, and what another device changed,
    // are read again as he comes back to it and every half a minute while it is in sight.
    const look = () => void (document.visibilityState === "visible" && load());
    const id = setInterval(look, 30_000);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  // What the chat's chip and a step's «Modelo» offer is read again when what they offer changes here (a model added,
  // removed, tagged or evaluated, a row «De la cuenta») and when «Modelos» closes; never on the evaluation's polling
  // alone, which gives the same list every few seconds.
  const offered = list
    ? JSON.stringify([
        list.models.map((m) => [m.id, m.kinds, m.tags.map((g) => g.id), m.key, m.evaluation]),
        list.tags.map((g) => [g.id, g.name]),
        list.account.map((r) => [r.kind, r.value, r.answers]),
      ])
    : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (offered === null) return;
    if (seen.current !== null && seen.current !== offered) void reloadModelChoices();
    seen.current = offered;
  }, [offered]);
  useEffect(() => () => void reloadModelChoices(), []);
  // While an evaluation runs, look again every few seconds.
  useEffect(() => {
    if (!list?.evaluating) return;
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [list?.evaluating]);
  const changedList = (l: ModelsList) => {
    changes.current++;
    setList(l);
  };
  const changedView = (v: View) => {
    changes.current++;
    setView(v);
  };
  const stale = () => void load();
  const looks = async (on: boolean) => {
    setTurning(true);
    try {
      const v = await agentApi.setChatLooks(on);
      if (v) changedView(v);
    } catch (e) {
      toast(errorText(t, e));
    } finally {
      setTurning(false);
    }
  };
  const eur = (x: number) => money(x, { locale: localeOf(lang) });
  const title = <h3>{t("settings.section.models")}</h3>;
  if (!view || !list)
    return (
      <div className="models-settings">
        <div className="models-head">{title}</div>
        {error && !view && !list ? (
          <LoadFailed failed={error} again={load} />
        ) : (
          <p className="muted">{t("chart.loading")}</p>
        )}
      </div>
    );
  const readOnly = phoneLayout() || !list.personal;
  // A change of the keys changes which models have theirs: the list is asked again.
  const keysChanged = (v: View) => {
    changedView(v);
    const asked = changes.current;
    void agentApi
      .modelsList()
      .then((l) => l && asked === changes.current && setList(l))
      .catch(() => undefined);
  };
  if (open === "add")
    return (
      <AddPanel
        t={t}
        view={view}
        onClose={() => setOpen(null)}
        onAdded={(l, c) => {
          changedList(l);
          const added = l.models.find(
            (m) => m.connection === c.connection && m.model === c.model && m.zdr === c.zdr,
          );
          setOpen(added ? { model: added.id } : null);
        }}
      />
    );
  const opened = open ? list.models.find((m) => m.id === open.model) : undefined;
  if (opened)
    return (
      <ModelPanel
        t={t}
        model={opened}
        list={list}
        eur={eur}
        readOnly={readOnly}
        onClose={() => setOpen(null)}
        onList={changedList}
        onStale={stale}
      />
    );
  const { spending, budget } = view;
  // Calls whose price nobody said (one given up on, a provider that does not say it): never shown as free.
  const unpriced = spending.rows.reduce((n, r) => n + r.unpriced, 0);
  // What searching the internet cost is in the month's total, and said apart: no model of the list did it (D-121).
  const searched = spending.rows.reduce((n, r) => n + (r.role === "searcher" ? r.eur : 0), 0);
  return (
    <div className="models-settings">
      <div className="models-head">
        {title}
        {readOnly ? (
          <span className="muted small">{t("models.readOnly")}</span>
        ) : (
          <button type="button" className="btn" onClick={() => setOpen("add")}>
            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
            {t("models.add")}
          </button>
        )}
      </div>
      <section className="settings-group" aria-label={t("models.account")}>
        <h4>{t("models.account")}</h4>
        <AccountRows t={t} list={list} readOnly={readOnly} onList={changedList} onStale={stale} />
      </section>
      {view.looks !== null && (
        <section className="settings-group" aria-label={t("models.chat")} aria-busy={turning}>
          <h4>{t("models.chat")}</h4>
          <Switch
            name={t("models.looks")}
            help={t("models.looks.help")}
            on={view.looks}
            disabled={readOnly || turning}
            turn={(on) => void looks(on)}
          />
        </section>
      )}
      <section className="settings-group">
        {listError && <p className="form-error">{listError}</p>}
        <ModelRows
          t={t}
          list={list}
          eur={eur}
          readOnly={readOnly}
          onOpen={(id) => setOpen({ model: id })}
          onList={changedList}
          onStale={stale}
        />
      </section>
      {view.plan && <PlanSettings readOnly={readOnly} />}
      {view.chatgpt && <ChatGptSettings readOnly={readOnly} />}
      <Kpi
        label={t("models.kpi.spend")}
        value={eur(spending.eur)}
        note={[
          ...(budget.monthlyEur > 0
            ? [t("models.kpi.of", { budget: eur(budget.monthlyEur) })]
            : []),
          ...(searched > 0 ? [t("models.kpi.search", { cost: eur(searched) })] : []),
          ...(unpriced > 0 ? [t("models.kpi.unpriced", { n: unpriced })] : []),
        ].join(" · ")}
        meter={{
          share: budget.monthlyEur > 0 ? spending.eur / budget.monthlyEur : 0,
          state: view.over
            ? "over"
            : // Without a budget (0) there is no warning to pass.
              budget.monthlyEur > 0 && spending.eur >= budget.monthlyEur * budget.warnAt
              ? "warn"
              : "ok",
        }}
      />
      <Budget t={t} view={view} eur={eur} readOnly={readOnly} onChanged={changedView} />
      <Connections
        t={t}
        view={view}
        tags={list.tags}
        open={keys}
        readOnly={readOnly}
        onToggle={() => setKeys(!keys)}
        onChanged={keysChanged}
      />
    </div>
  );
}
