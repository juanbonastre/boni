// The sample tables a person may start from (D-181): offered where he has none yet, and always in «Mis datos» and «Crear».
import { sameName } from "@boni/entities";
import { BookOpen, Database, ListChecks, type LucideIcon, Plus, Receipt } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { SampleTable } from "../core/agent.ts";
import { addSampleTable, agentApi, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

const ICONS: Readonly<Record<string, LucideIcon>> = {
  tasks: ListChecks,
  expenses: Receipt,
  books: BookOpen,
};

/** Whether he has no table of his own yet; false until it is known. */
export const useNoTables = () =>
  useStore((s) => !!s.dataTypes && s.dataTypes.every((d) => d.system));

/** The ones there are, each with the columns it brings: a touch adds it and opens it. */
function Samples({ mobile, added }: { mobile: boolean; added?: () => void }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const { value, failed, again } = useRead(() => beforeIsNull(agentApi.samples()));
  // One at a time: touched again while the server answers, it asks for no other. Not disabled, which would lose the focus.
  const [adding, setAdding] = useState("");
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return null;
  // A server from before them.
  if (!value?.length) return <p className="samples-hint">{t("samples.none")}</p>;
  const row = (s: SampleTable): ReactNode => {
    const Icon = ICONS[s.id] ?? Database;
    const have = types?.some((d) => !d.system && sameName(d.name, s.name));
    return (
      <button
        type="button"
        className={mobile ? "m-item-main row" : "sample-card"}
        data-boni-action="schema.create_type"
        disabled={have}
        aria-busy={adding === s.id}
        onClick={async () => {
          if (adding) return;
          setAdding(s.id);
          const made = await addSampleTable(s);
          setAdding("");
          if (made) added?.();
        }}
      >
        <span className={mobile ? "m-item-icon" : "sample-icon"}>
          <Icon size={mobile ? 20 : 16} strokeWidth={1.8} aria-hidden />
        </span>
        <span className="m-item-text">
          <span className="m-item-title">{s.name}</span>
          <span className="m-item-sub">{have ? t("samples.have") : s.columns.join(" · ")}</span>
        </span>
        {mobile && !have && <Plus size={18} strokeWidth={1.8} className="m-chev" aria-hidden />}
      </button>
    );
  };
  return (
    <>
      <ul className={mobile ? "m-group" : "samples"}>
        {value.map((s) => (
          <li key={s.id} className={mobile ? "m-item" : undefined}>
            {row(s)}
          </li>
        ))}
      </ul>
      <p className="samples-hint">{t("samples.hint")}</p>
    </>
  );
}

/** On the phone's «Inicio» and «Páginas», while he has no table. */
export function PhoneSamples() {
  const t = useStore((s) => s.t);
  if (!useNoTables()) return null;
  return (
    <section>
      <h2 className="m-label">{t("samples.title")}</h2>
      <Samples mobile />
    </section>
  );
}

/** The step of «Crear». */
export const SamplesStep = ({ close }: { close: () => void }) => <Samples mobile added={close} />;

/** In «Mis datos»: open while he has no table; then, behind its button. */
export function MyDataSamples() {
  const t = useStore((s) => s.t);
  const none = useNoTables();
  const known = useStore((s) => s.dataTypes !== null);
  const [open, setOpen] = useState(false);
  if (!known) return null;
  if (!none && !open)
    return (
      <button type="button" className="btn small samples-more" onClick={() => setOpen(true)}>
        <Plus size={14} strokeWidth={1.8} aria-hidden />
        {t("samples.add")}
      </button>
    );
  return (
    <section className="samples-place">
      <h2 className="dash-h2">{t(none ? "samples.title" : "samples.titleMore")}</h2>
      <Samples mobile={false} />
    </section>
  );
}
