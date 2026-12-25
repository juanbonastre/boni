/**
 * What waits to be sent to the server (docs/datos.md §11.2, DT-49): the bar's «Sin conexión · 3 cambios por enviar» and
 * the list it opens, each page or row with what changed in it, and why the server did not take one it refused.
 */
import { Copy, WifiOff, X } from "lucide-react";
import { useState } from "react";
import type { DataType } from "../core/agent.ts";
import type { Refused } from "../core/made.ts";
import { stuckIn, typedIn, type Waiting, waitingIn } from "../core/waits.ts";
import type { T } from "../i18n.ts";
import {
  discardWaiting,
  isOffline,
  restoreWaiting,
  type State,
  useStore,
  waitingTitle,
} from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { PopButton } from "./Popover.tsx";
import { copyWritten } from "./StaleNotice.tsx";
import { Sure } from "./Sure.tsx";

/** Why the server did not take something of a row, in words. */
export function refusedText(t: T, why: Refused): string {
  if (why.code === "collection-deleted" || why.collection)
    return t("waits.why.collection", { name: why.collection ?? "" });
  if (why.code === "deleted") return t("db.rowGone");
  if (why.code === "purged") return t("db.rowGoneForGood");
  return t("waits.why.other");
}

const PAGE_PARTS = { title: "waits.name", icon: "waits.icon", spec: "waits.content" } as const;
const fieldsOf = (types: readonly DataType[] | null) => types?.flatMap((d) => d.fields) ?? [];

/** What changed in it: made, deleted, or its columns by their names. */
function whatIn(t: T, types: readonly DataType[] | null, w: Waiting): string {
  if (w.drop) return t("waits.deleted");
  if (w.made) {
    const name = types?.find((d) => d.id === w.made?.type)?.name;
    return name ? t("waits.newIn", { name }) : t("waits.new");
  }
  if (w.kind === "page")
    return (
      Object.keys(w.page?.patch ?? {})
        .map((k) => t(PAGE_PARTS[k as keyof typeof PAGE_PARTS]))
        .join(", ") || t("waits.newPage")
    );
  const names = Object.keys(w.row?.values ?? {}).flatMap(
    (id) => fieldsOf(types).find((f) => f.id === id)?.name ?? [],
  );
  return [...names, ...(w.row?.body !== undefined ? [t("waits.text")] : [])].join(", ");
}

/** Something in the trash is in its way: back from there, it goes. */
const restores = (w: Waiting) =>
  w.gone === "trash" || (!!w.made && ["collection-deleted", "deleted"].includes(w.why?.code ?? ""));

function Item({ w }: { w: Waiting }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const [asked, setAsked] = useState(false);
  const title = waitingTitle(w) || t("page.untitled");
  const why = w.why
    ? refusedText(t, w.why)
    : w.gone &&
      t(
        w.kind === "page"
          ? w.gone === "purged"
            ? "page.goneForGood"
            : "page.gone"
          : w.gone === "purged"
            ? "db.rowGoneForGood"
            : "db.rowGone",
      );
  const written = typedIn(w);
  const some = Object.keys(written.values).length > 0 || !!written.body;
  return (
    <li className="waits-item">
      <span className="waits-said">
        <strong>{title}</strong>
        <span className="muted small">{whatIn(t, types, w)}</span>
        {why && <span className="small waits-why">{why}</span>}
      </span>
      {!asked && restores(w) && (
        <button type="button" className="btn small" onClick={() => void restoreWaiting(w)}>
          {t("page.restore")}
        </button>
      )}
      {some && !asked && (
        <button
          type="button"
          className="icon-btn"
          title={t("stale.copy")}
          aria-label={t("waits.copyOf", { title })}
          onClick={() => void copyWritten(written)}
        >
          <Copy size={14} strokeWidth={1.8} />
        </button>
      )}
      <Sure
        asked={asked}
        setAsked={setAsked}
        sure={t(w.drop ? "waits.keepSure" : "stale.dropSure")}
        label={t(w.drop ? "waits.keepOf" : "waits.discardOf", { title })}
        icon={<X size={14} strokeWidth={1.8} />}
        onSure={() => discardWaiting(w)}
      />
    </li>
  );
}

const countText = (t: T, n: number) => (n === 1 ? t("waits.n.one") : t("waits.n", { n }));

const stuck = (s: State) => stuckIn(s.waits, s.waitsOld);
/** Whether the bar has something of this to say. */
export const barSays = (s: State) => isOffline(s) || waitingIn(stuck(s)).length > 0;

/**
 * «Sin conexión», and with something waiting, how much: pressed, it lists it. A sheet on the phone. With the server
 * there, only what does not go by itself: what it refused, or does not know how to take.
 */
export function OfflineBar({ className, size }: { className: string; size: number }) {
  const t = useStore((s) => s.t);
  const waits = useStore((s) => s.waits);
  const offline = useStore(isOffline);
  const old = useStore((s) => s.waitsOld);
  const list = waitingIn(offline ? waits : stuckIn(waits, old));
  if (!offline && !list.length) return null;
  const icon = offline && <WifiOff size={size} strokeWidth={1.8} aria-hidden="true" />;
  if (!list.length)
    return (
      <span className={className} title={t("top.offlineHelp")}>
        {icon}
        {t("top.offline")}
      </span>
    );
  const said = countText(t, list.length);
  return (
    <PopButton
      className={`${className} waits-button`}
      title={t("waits.title")}
      name={offline ? `${t("top.offline")}. ${said}` : said}
      width={360}
      sheet
      label={
        <>
          {icon}
          {offline && <span className="waits-word">{t("top.offline")} ·</span>}
          {said}
        </>
      }
    >
      {() => (
        <ul className="waits-list scroll">
          {list.map((w) => (
            <Item key={w.id} w={w} />
          ))}
        </ul>
      )}
    </PopButton>
  );
}

/** «Cerrar sesión» with changes the server does not have (DT-50): they wait for him on this device. */
export function LeavingDialog() {
  const t = useStore((s) => s.t);
  const leaving = useStore((s) => s.leaving);
  if (!leaving) return null;
  const { n, answer } = leaving;
  const title = n === 1 ? t("waits.left.one") : t("waits.left", { n });
  return (
    <Modal label={title} title={title} onClose={() => answer(false)}>
      <div className="modal-body">
        <p>{t("waits.leftHelp")}</p>
        <div className="modal-actions">
          <button type="button" className="btn" data-first onClick={() => answer(false)}>
            {t("editor.cancel")}
          </button>
          <button type="button" className="btn danger" onClick={() => answer(true)}>
            {t("account.logout")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
