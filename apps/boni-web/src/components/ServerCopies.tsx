/**
 * «Copias del servidor en este equipo» under «Tus datos» in Ajustes (task 359, D-115): the switch, when they were last
 * brought up to date with what they take, or why they were not, and their folder. The desktop app does the work
 * (boni-desktop's mirror.cjs). And the folder of a copy on this computer, which the daily one has too.
 */
import { useEffect, useState } from "react";
import { day, localeOf, moment } from "../core/format.ts";
import { saveSettings, useStore } from "../store.ts";
import { bytes } from "./Dash.tsx";
import { Disclosure } from "./Disclosure.tsx";

/** What passes by itself, or is nobody's fault here: said without alarm. */
const CALM = new Set([
  "offline",
  "changed",
  "not-ready",
  "metered",
  "busy",
  "old-server",
  "none",
  "not-mounted",
]);

export function ServerCopies() {
  const t = useStore((s) => s.t);
  const m = useStore((s) => s.settings.mirror);
  const lang = useStore((s) => s.settings.language);
  if (!m) return null;
  const last =
    m.last && m.day
      ? t("mirror.last", {
          when: moment(m.last, localeOf(lang)),
          day: day(m.day, localeOf(lang)),
          size: bytes(m.bytes, lang),
        })
      : null;
  const status = m.running
    ? m.done
      ? t("mirror.bringing", { done: bytes(m.done, lang), total: bytes(m.total, lang) })
      : t("mirror.looking")
    : m.error
      ? [t(`mirror.error.${m.error}`), last].filter(Boolean).join(" · ")
      : (last ?? t("mirror.none"));
  const bad = m.error && !m.running && !CALM.has(m.error);
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("mirror.on")}</span>
          <span className="muted small">{t("mirror.help", { keep: m.keep })}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("mirror.on")}
            checked={m.on}
            onChange={(e) => void saveSettings({ mirrorOn: e.target.checked })}
          />
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">
          <span>{t("mirror.state")}</span>
          <span className={`small mirror-status${bad ? " bad" : " muted"}`} role="status">
            {status}
          </span>
          {m.held > 0 && (
            <span className="muted small">
              {t(m.held === 1 ? "mirror.held.one" : "mirror.held.other", { n: m.held })}
            </span>
          )}
        </div>
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            disabled={m.running || !m.on}
            onClick={() => void saveSettings({ mirrorNow: true })}
          >
            {t("mirror.now")}
          </button>
        </div>
      </div>
      <CopyFolder
        id="mirror-dir"
        title={t("mirror.dir")}
        help={t("mirror.dirHelp")}
        dir={m.dir}
        choose={(mirrorDir) => void saveSettings({ mirrorDir })}
      />
    </>
  );
}

/** The folder of a copy on this computer: rarely changed, so folded, with its path in sight. */
export function CopyFolder({
  id,
  title,
  help,
  dir,
  choose,
}: {
  id: string;
  title: string;
  help: string;
  dir: string;
  choose: (dir: string) => void;
}) {
  const [typed, setTyped] = useState(dir);
  useEffect(() => setTyped(dir), [dir]);
  const commit = () => {
    if (typed.trim() && typed.trim() !== dir) choose(typed.trim());
  };
  return (
    <Disclosure title={title} summary={dir}>
      <div className="setting">
        <div className="setting-label">
          <label htmlFor={id}>{title}</label>
          <span className="muted small">{help}</span>
        </div>
        <div className="setting-control">
          <input
            id={id}
            className="input"
            value={typed}
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
        </div>
      </div>
    </Disclosure>
  );
}
