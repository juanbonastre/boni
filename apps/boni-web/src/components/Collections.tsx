import type { DatabaseView } from "@boni/views";
import { Lightbulb } from "lucide-react";
import { useEffect, useState } from "react";
import type { AuditSummary, Storage } from "../core/audit.ts";
import {
  agentApi,
  loadDataTypes,
  loadShares,
  openCollection,
  showAudit,
  useStore,
  useViews,
} from "../store.ts";
import { BarList, bytes, Kpi } from "./Dash.tsx";
import { DatabaseBlock, SystemPill } from "./DatabaseBlock.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Part } from "./Part.tsx";
import { ProtectionMenu } from "./Protection.tsx";
import { QuickFormTag } from "./QuickFormTag.tsx";
import { RolesTags } from "./Roles.tsx";
import { SharedWithPill } from "./ShareDialog.tsx";
import { ThingIcon } from "./ThingIcon.tsx";
import { LargeHeading } from "./titleInView.tsx";

/** One collection on a page of its own: its name, its protection (unlocked only here), what it can do and its rows. */
export function CollectionView() {
  const t = useStore((s) => s.t);
  const id = useStore((s) => (s.view.kind === "collection" ? s.view.type : ""));
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === id));
  const mother = useStore((s) => s.dataTypes?.find((x) => x.id === type?.parent));
  // Its saved views as tabs (task 69), the one open on this device.
  const views = useViews(id, DEFAULT_VIEW);
  useEffect(() => {
    void loadDataTypes();
    void loadShares();
  }, [id]);
  const failed = useStore((s) => (s.dataTypes ? null : s.notLoaded.types));
  if (!type && failed)
    return (
      <div className="content page-doc">
        <LoadFailed failed={failed} again={loadDataTypes} className="doc" />
      </div>
    );
  if (!type)
    return (
      <div className="content">
        <div
          className="page-loading"
          role="status"
          aria-busy="true"
          aria-label={t("chart.loading")}
        />
      </div>
    );
  return (
    <div className="content page-doc full is-collection">
      <div className="doc">
        {/* Its mother, where it is in the tree (a collection at the root has none). */}
        <div className="row-kind">{mother?.name ?? ""}</div>
        <LargeHeading>
          <ThingIcon of={type} size={26} none={null} />
          {type.name}
        </LargeHeading>
        <div className="col-protect">
          <span className="muted small">{t("col.ai")}</span>
          {type.system ? <SystemPill /> : <ProtectionMenu type={type} canUnlock />}
          {type.zone && <span className="muted small">· {t(`db.zone.${type.zone}`)}</span>}
          {!type.system && <SharedWithPill type={type.id} />}
          {!type.system && <RolesTags type={type} mother={mother} />}
          <QuickFormTag type={type} />
        </div>
        {/* Of its own for each collection: what was searched or chosen in one is not of the next (task 245). */}
        <Part key={type.id}>
          <DatabaseBlock
            source={type.id}
            view={views.view}
            named={false}
            onView={views.onView}
            views={views.control}
          />
        </Part>
      </div>
    </div>
  );
}

const DEFAULT_VIEW: DatabaseView = { layout: "table" };

/**
 * How the collections are used and what they take (decided 2026-10-24): the records, the storage and its parts, size
 * and use per collection (what was read and changed in 30 days), and Boni's advice when something grows (nothing is
 * deleted by itself). A collection's bars open its audit.
 */
export function CollectionsUsage() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [st, setSt] = useState<Storage | null>(null);
  const [sum, setSum] = useState<AuditSummary | null>(null);
  useEffect(() => {
    agentApi
      .storage()
      .then(setSt)
      .catch(() => setSt(null));
    const to = Date.now();
    agentApi
      .auditSummary(to - 30 * 86_400_000, to)
      .then(setSum)
      .catch(() => setSum(null));
  }, []);
  if (!st) return null;
  const nf = new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES");
  const rows = st.types.reduce((n, x) => n + x.rows, 0);
  const history = st.types.reduce((n, x) => n + x.history, 0);
  const use = new Map<string, { name: string; reads: number; writes: number }>();
  for (const r of sum?.byType ?? []) {
    const x = use.get(r.type) ?? { name: r.name, reads: 0, writes: 0 };
    x.reads += r.reads;
    x.writes += r.writes;
    use.set(r.type, x);
  }
  return (
    <div className="cols-usage">
      <div className="kpis">
        <Kpi label={t("cols.kpi.rows")} value={nf.format(rows)} />
        <Kpi label={t("cols.kpi.storage")} value={bytes(st.total, lang)} />
        <Kpi label={t("cols.kpi.files")} value={bytes(st.files.bytes, lang)} />
        <Kpi label={t("cols.kpi.history")} value={bytes(history, lang)} />
        <Kpi label={t("cols.kpi.modelTexts")} value={bytes(st.modelCalls.bytes, lang)} />
      </div>
      {st.advice.map((a) => (
        <p key={`${a.code}${a.type ?? ""}`} className="cols-advice">
          <Lightbulb size={14} strokeWidth={1.8} aria-hidden="true" />
          {t(`cols.advice.${a.code}`, {
            size: bytes(a.bytes, lang),
            name: st.types.find((x) => x.type === a.type)?.name ?? "",
          })}
        </p>
      ))}
      <div className="dash-grid">
        {/* The store by part above its collections, in one column: «Uso» keeps the other. */}
        <section className="dash-col dash-stack">
          <div className="dash-col" data-testid="storage-parts">
            <h2 className="dash-h2">{t("cols.parts")}</h2>
            {/* Its rows add up to «Almacenamiento» (docs/datos.md DT-06). */}
            <BarList
              rows={[
                {
                  key: "data",
                  label: t("cols.data"),
                  values: [st.types.reduce((n, x) => n + x.bytes, 0)],
                },
                { key: "history", label: t("cols.kpi.history"), values: [history] },
                { key: "files", label: t("cols.kpi.files"), values: [st.files.bytes] },
                {
                  key: "modelTexts",
                  label: t("cols.kpi.modelTexts"),
                  values: [st.modelCalls.bytes],
                },
                ...(st.observations
                  ? [
                      {
                        key: "observations",
                        label: t("obs.title"),
                        values: [st.observations],
                      },
                    ]
                  : []),
                { key: "audit", label: t("cols.audit"), values: [st.audit.bytes] },
                { key: "other", label: t("cols.other"), values: [st.other] },
              ]}
              series={[{ name: t("cols.kpi.storage"), color: "var(--c1)" }]}
              format={(n) => bytes(n, lang)}
            />
          </div>
          <div className="dash-col">
            <h2 className="dash-h2">{t("cols.size")}</h2>
            <BarList
              rows={[...st.types]
                .sort((a, b) => b.bytes + b.history - (a.bytes + a.history))
                .slice(0, 10)
                .map((x) => ({ key: x.type, label: x.name, values: [x.bytes, x.history] }))}
              series={[
                { name: t("cols.data"), color: "var(--c1)" },
                { name: t("cols.kpi.history"), color: "var(--c7)" },
              ]}
              format={(n) => bytes(n, lang)}
              onSelect={(type) => openCollection(type)}
            />
          </div>
        </section>
        <section className="dash-col">
          <h2 className="dash-h2">{t("cols.use")}</h2>
          <BarList
            rows={[...use.entries()]
              .sort((a, b) => b[1].reads + b[1].writes - (a[1].reads + a[1].writes))
              .slice(0, 10)
              .map(([type, x]) => ({ key: type, label: x.name, values: [x.reads, x.writes] }))}
            series={[
              { name: t("activity.reads"), color: "var(--c1)" },
              { name: t("activity.writes"), color: "var(--c2)" },
            ]}
            format={(n) => nf.format(n)}
            onSelect={(type) => showAudit({ type })}
            empty={t("activity.empty")}
          />
        </section>
      </div>
    </div>
  );
}
