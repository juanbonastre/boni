/**
 * Ajustes › Tus datos › «Disponible sin conexión» (docs/datos.md §11.2): whether this device keeps a copy of the
 * collections to open and search them without network, of when it is and what it takes, and which it keeps.
 */
import { useEffect, useId, useSyncExternalStore } from "react";
import { whenWords } from "../automations/runWords.ts";
import { deviceZone } from "../core/clock.ts";
import { localeOf } from "../core/format.ts";
import { loadDataTypes, offlineCopy, useStore } from "../store.ts";
import { Disclosure } from "./Disclosure.tsx";
import { ThingIcon } from "./ThingIcon.tsx";

const MB = 1024 ** 2;

export function OfflineSettings() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const types = useStore((s) => s.dataTypes);
  const c = useSyncExternalStore(offlineCopy.subscribe, offlineCopy.get);
  const ids = useId();
  useEffect(() => {
    void offlineCopy.look();
    if (!types) void loadDataTypes();
  }, []);
  if (!c.able) return null;
  const { state } = c;
  const size = (bytes: number) =>
    bytes >= MB / 10
      ? `${new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 }).format(bytes / MB)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const name = (type: string) => types?.find((x) => x.id === type)?.name ?? "";
  const kept = Object.entries(state?.types ?? {});
  const total = kept.reduce((n, [, k]) => n + k.bytes, 0);
  const said =
    state?.at && kept.length
      ? t("offline.updated", {
          when: whenWords(t, lang, deviceZone(), state.at, Date.now()),
          size: size(total),
        })
      : null;
  const why =
    c.ended === "full"
      ? t("offline.full")
      : c.ended === "old"
        ? t("offline.old")
        : c.ended === "failed"
          ? t("offline.failed")
          : null;
  const status = !c.on
    ? t("offline.off")
    : c.shared
      ? t("offline.shared")
      : c.part
        ? t("offline.saving", { done: c.part.done, total: c.part.total })
        : why && said
          ? `${why} · ${said.charAt(0).toLowerCase()}${said.slice(1)}`
          : why || said || t("offline.first");
  const over = new Set(offlineCopy.leftOut(name));
  // The ones of his that this device may keep: Boni's own records and his pages (always kept) are not a choice.
  const list = (types ?? [])
    .filter((x) => !x.system && (!state?.since || state.scope[x.id]))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("offline.title")}</span>
          <span className="muted small">{t("offline.help")}</span>
          <span className={c.on && why ? "small offline-why" : "muted small"} role="status">
            {status}
          </span>
        </div>
        <div className="setting-control with-gap">
          {c.on && why && c.ended !== "old" && (
            <button type="button" className="btn small" onClick={() => offlineCopy.again()}>
              {t("load.again")}
            </button>
          )}
          <input
            type="checkbox"
            className="switch"
            aria-label={t("offline.title")}
            checked={c.on}
            onChange={(e) => void offlineCopy.switchOn(e.target.checked)}
          />
        </div>
      </div>
      {c.on && !c.shared && list.length > 0 && (
        <Disclosure
          title={t("offline.which")}
          summary={t("offline.count", {
            n: list.filter((x) => !offlineCopy.isOut(x.id) && !over.has(x.id)).length,
            total: list.length,
          })}
        >
          <ul className="offline-list">
            {list.map((x) => {
              const here = state?.types[x.id];
              const bytes = here?.whole ? here.bytes : state?.sizes[x.id]?.bytes;
              const out = offlineCopy.isOut(x.id);
              const note =
                !out && over.has(x.id)
                  ? t("offline.over")
                  : !out && state?.since && !here?.whole
                    ? t("offline.waiting")
                    : "";
              return (
                <li key={x.id}>
                  <label htmlFor={`${ids}${x.id}`}>
                    <input
                      id={`${ids}${x.id}`}
                      type="checkbox"
                      checked={!out}
                      onChange={(e) => void offlineCopy.keepType(x.id, e.target.checked)}
                    />
                    <ThingIcon of={x} size={15} none={null} />
                    <span className="offline-name">{x.name}</span>
                    <span className="muted small">
                      {[note, bytes ? size(bytes) : ""].filter(Boolean).join(" · ")}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Disclosure>
      )}
    </>
  );
}
