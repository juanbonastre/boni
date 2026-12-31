import { kindOf } from "@boni/views";
import { Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { OfflineError } from "../core/api.ts";
import { edited, editingOf, madeOf } from "../core/chartBuilder.ts";
import { chartProblems, firstProblem } from "../core/chartProblems.ts";
import type { ChartSpec, Screen } from "../core/contract.ts";
import { refusedFields } from "../core/queue.ts";
import {
  catalogFor,
  closePanel,
  deleteChart,
  errorText,
  loadCatalog,
  loadDataTypes,
  markPanelEdited,
  optionList,
  preview,
  saveChart,
  sayCaptured,
  setEditDraft,
  setEditPreview,
  submit,
  toast,
  useCatalogOf,
  useEditing,
  useStore,
} from "../store.ts";
import { BlockPanel } from "./BlockPanel.tsx";
import { kindName } from "./blockNaming.ts";
import { EditorForm } from "./editorFields.tsx";
import { FormView } from "./FormView.tsx";
import { OpeningPanel } from "./PageEventPanel.tsx";
import { Part } from "./Part.tsx";
import { RowPanel } from "./RowPanel.tsx";
import { RowSide } from "./RowSide.tsx";
import { RowsOfPanel } from "./RowsPanel.tsx";

/**
 * The right side panel (Boni Calendar's side panel): what is being captured or edited, next to the charts, which
 * stay in view. Esc or the close button closes it. A row opened from a table has its own (RowSide.tsx).
 */
export function SidePanel() {
  const t = useStore((s) => s.t);
  const panel = useStore((s) => s.panel);
  const screens = useStore((s) => s.screens);
  const rowType = useStore((s) =>
    s.panel?.kind === "row"
      ? s.dataTypes?.find((x) => x.id === (s.panel as { type: string }).type)
      : undefined,
  );
  const page = useEditing();
  const beside = useStore((s) => s.side !== null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      // Esc closes the panel when it is the top thing (the settings modal goes first)
      if (e.key === "Escape" && !e.defaultPrevented && st.panel && !st.settingsOpen) {
        e.preventDefault();
        closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!panel) return null;
  if (beside) return <RowSide />;
  const block =
    panel.kind === "block" ? page?.spec.blocks.find((b) => b.id === panel.id) : undefined;
  const blockTitle = block ? kindName(t, kindOf(block.type), block.type) : t("block.menuTitle");
  const screen = panel.kind === "screen" ? screens[panel.id] : null;
  const title =
    panel.kind === "edit"
      ? panel.isNew
        ? t("charts.newTitle")
        : t("charts.editTitle")
      : panel.kind === "block"
        ? blockTitle
        : panel.kind === "opening"
          ? t("page.start.open")
          : panel.kind === "rows" || panel.kind === "chartRows"
            ? t("rows.title")
            : panel.kind === "row"
              ? (rowType?.name ?? "")
              : (screen?.title ?? t("chart.loading"));
  return (
    <aside className="side-panel panel-enter" aria-label={title}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={closePanel}
          title={t("settings.close")}
          aria-label={t("settings.close")}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </div>
      <Part on={panel}>
        {panel.kind === "edit" ? (
          <EditorPanel key={panel.spec.id || "new"} initial={panel.spec} isNew={panel.isNew} />
        ) : panel.kind === "block" ? (
          <BlockPanel key={panel.id} id={panel.id} />
        ) : panel.kind === "opening" ? (
          <OpeningPanel />
        ) : panel.kind === "row" ? (
          <RowPanel key={panel.id} type={panel.type} id={panel.id} />
        ) : panel.kind === "rows" || panel.kind === "chartRows" ? (
          <RowsOfPanel panel={panel} />
        ) : screen ? (
          <ScreenPanel screen={screen} />
        ) : (
          <p className="muted panel-body">{t("chart.loading")}</p>
        )}
      </Part>
    </aside>
  );
}

/** A server screen in the panel: its form (the capture). */
function ScreenPanel({ screen }: { screen: Screen }) {
  const t = useStore((s) => s.t);
  // A button or shortcut that opens the form with data fills it in (as on the phone).
  const filled = useStore((s) => (s.panel?.kind === "screen" ? s.panel : null));
  return (
    <div className="panel-body">
      {screen.components.map((c, i) => {
        if (c.type === "form") {
          return (
            <FormView
              // Opened again with other data (another day of the calendar), it is another form.
              key={`${c.id}:${filled?.shortcut ?? filled?.again?.request.client_id ?? JSON.stringify(filled?.values ?? "")}`}
              form={c}
              {...(filled?.values ? { initial: filled.values } : {})}
              problems={filled?.again && refusedFields(filled.again)}
              loadOptions={optionList}
              onSubmit={async (values) => {
                const r = await submit(c, values, filled?.again);
                if (r.kind === "done" || r.kind === "queued") {
                  sayCaptured(r);
                  // Whatever took its place while it was sent stays.
                  if (useStore.getState().panel === filled) closePanel();
                  return {};
                }
                if (r.kind === "invalid") {
                  return Object.keys(r.fieldErrors).length ? r.fieldErrors : { _: r.message };
                }
                return { _: r.message };
              }}
            />
          );
        }
        if (c.type === "text") return <p key={i}>{c.text}</p>;
        if (c.type === "unknown") {
          return (
            <p key={i} className="muted small">
              {t("home.updateApp", { type: c.original })}
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}

/**
 * The chart editor: every option of the definition. The card of the chart (a new card for a new chart) shows the
 * preview computed by the server as the options change; nothing is saved until "Save".
 */
export function EditorPanel({ initial, isNew }: { initial: ChartSpec; isNew: boolean }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const [draft, setDraft] = useState(() => editingOf(initial));
  const { spec } = draft;
  const catalog = useCatalogOf(spec);
  const [saving, setSaving] = useState(false);
  const problems = chartProblems(t, spec);
  const wrong = firstProblem(problems);

  useEffect(() => {
    loadCatalog()
      .then((c) => (c.any && !types ? loadDataTypes() : null))
      .catch(() => undefined);
  }, []);
  // The card shows the draft's title and colour at once, and the preview once the definition settles (typing a
  // title must not send a request per key).
  useEffect(() => {
    setEditDraft(spec);
    if (spec !== initial) markPanelEdited();
  }, [spec]);
  useEffect(() => {
    let live = true;
    const id = isNew ? "" : spec.id;
    // Said by its field, and in the chart's place: the last numbers would be those of other settings.
    if (wrong) {
      setEditPreview({
        id,
        state: { data: null, loading: false, offline: false, error: wrong },
      });
      return;
    }
    const timer = setTimeout(() => {
      const current = useStore.getState().editPreview;
      const loading = {
        data: current?.id === id ? current.state.data : null,
        loading: true,
        offline: false,
        error: null,
      };
      setEditPreview({ id, state: loading });
      preview(spec)
        .then((data) => {
          if (live)
            setEditPreview({ id, state: { data, loading: false, offline: false, error: null } });
        })
        .catch((e) => {
          if (live) {
            setEditPreview({
              id,
              state: {
                data: null,
                loading: false,
                offline: e instanceof OfflineError,
                error: errorText(t, e),
              },
            });
          }
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [spec]);

  const save = async () => {
    setSaving(true);
    try {
      await saveChart(spec);
      toast(t("charts.saved"));
      closePanel();
    } catch (e) {
      toast(errorText(t, e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="panel-body editor-form">
        {catalog ? (
          <Part on={spec}>
            <EditorForm
              spec={spec}
              cat={catalog}
              problems={problems}
              edit={(fn) => setDraft((d) => edited(d, fn, catalogFor(d.spec)))}
              choose={(collection) => {
                const next = catalogFor({ collection });
                if (next) setDraft((d) => editingOf(madeOf(d.spec, collection, next)));
              }}
            />
          </Part>
        ) : (
          <p className="muted">{t("editor.loading")}</p>
        )}
      </div>
      <div className="panel-foot">
        <button
          type="button"
          className="btn primary"
          disabled={saving || wrong !== null}
          onClick={() => void save()}
        >
          {isNew ? t("editor.create") : t("editor.save")}
        </button>
        <button type="button" className="btn ghost" onClick={closePanel}>
          {t("editor.cancel")}
        </button>
        <span className="spacer" />
        {!isNew && (
          <button
            type="button"
            className="btn ghost danger"
            onClick={() => {
              closePanel();
              deleteChart(spec.id);
            }}
          >
            <Trash2 size={14} strokeWidth={1.8} />
            {t("editor.delete")}
          </button>
        )}
      </div>
    </>
  );
}
