/**
 * «Medidas» under «Servidor» in Ajustes (A-56): what failed (A-53), what was slow these days, what takes the space and which engine the
 * conversation's turns run on, measured when it is opened. The names of slow work are routes and functions of the
 * server's code, shown as they are but for the few a person knows by another name.
 */
import { useEffect, useRef, useState } from "react";
import { secsWords } from "../automations/words.ts";
import type { ServerMeasuresView, SlowLine } from "../core/agent.ts";
import { day, localeOf, moment } from "../core/format.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { agentApi, useStore } from "../store.ts";
import { BarList, bytes } from "./Dash.tsx";
import { Disclosure, Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";

/** What a person calls the work the server names in its code. */
const WORDS: Record<string, string> = {
  commit: "commit",
  "the daily copy": "copy",
  "wal checkpoint": "checkpoint",
  "GET /api/export": "export",
  unknown: "unknown",
};
/** The lines of space shown; the rest are added up in «Otras». */
const TOP = 8;
/** The failures shown at first, the newest: two weeks of something that comes and goes may be a hundred. */
const NEWEST = 6;

/** The days' lines as one per name: how often in all, the worst time and the last. The worst first. */
export function slowInAll(days: SlowLine[][]): SlowLine[] {
  const by = new Map<string, SlowLine>();
  for (const s of days.flat()) {
    const was = by.get(s.name);
    by.set(s.name, {
      name: s.name,
      count: s.count + (was?.count ?? 0),
      max: Math.max(s.max, was?.max ?? 0),
      last: Math.max(s.last, was?.last ?? 0),
    });
  }
  return [...by.values()].sort((a, b) => b.max - a.max);
}

export function ServerMeasures() {
  const t = useStore((s) => s.t);
  return (
    <Disclosure title={t("measures.title")}>
      <Measures />
    </Disclosure>
  );
}

function Measures() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [view, setView] = useState<ServerMeasuresView | null>(null);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const live = useRef(true);
  const read = async () => {
    try {
      const v = await agentApi.serverMeasures();
      if (live.current) setView(v);
    } catch (e) {
      if (live.current) setFailed(failedOf(e));
    }
  };
  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
    };
  }, []);
  if (!view) return failed ? <LoadFailed failed={failed} again={read} /> : <Loading />;

  const { size, turns, slow } = view;
  const space = [
    ...size.collections.map((c) => ({ key: `c:${c.name}`, label: c.name, n: c.bytes + c.history })),
    { key: "files", label: t("cols.kpi.files"), n: size.files.bytes },
    { key: "calls", label: t("cols.kpi.modelTexts"), n: size.calls.bytes },
    { key: "audit", label: t("measures.audit"), n: size.audit.bytes },
    { key: "runs", label: t("measures.runs"), n: size.runs.bytes },
    { key: "rest", label: t("measures.rest"), n: size.rest },
  ]
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n);
  const others = space.slice(TOP).reduce((n, r) => n + r.n, 0);
  const engines = [
    { key: "new", label: t("measures.engine.new"), values: [turns.onNew] },
    ...Object.entries(turns.before)
      .sort((a, b) => b[1] - a[1])
      .map(([why, n]) => ({
        key: why,
        label: t("measures.engine.before", { why }),
        values: [n],
      })),
    { key: "buttons", label: t("measures.engine.buttons"), values: [turns.buttons] },
  ];
  const nf = new Intl.NumberFormat(localeOf(lang));
  return (
    <div className="measures">
      {view.failures && <Failures failures={view.failures} />}
      {slow && (
        <section>
          <h4>{t("measures.slow")}</h4>
          <SlowLines
            title={t("measures.held")}
            lines={slowInAll(slow.days.map((d) => d.held))}
            none={t("measures.held.none", { when: moment(slow.since, localeOf(lang)) })}
          />
          <SlowLines
            title={t("measures.work")}
            lines={slowInAll(slow.days.map((d) => d.work))}
            none={t("measures.work.none", { when: moment(slow.since, localeOf(lang)) })}
          />
        </section>
      )}
      {view.copies !== undefined && <Copies copies={view.copies ?? []} />}
      <section>
        <h4>{t("measures.space", { size: bytes(size.total, lang) })}</h4>
        <BarList
          rows={[
            ...space.slice(0, TOP).map((r) => ({ key: r.key, label: r.label, values: [r.n] })),
            ...(others ? [{ key: "others", label: t("measures.others"), values: [others] }] : []),
          ]}
          series={[{ name: t("cols.kpi.storage"), color: "var(--c1)" }]}
          format={(n) => bytes(n, lang)}
        />
      </section>
      <section>
        <h4>{t("measures.turns", { n: turns.days })}</h4>
        <BarList
          rows={turns.turns ? engines : []}
          series={[{ name: t("measures.turns", { n: turns.days }), color: "var(--c2)" }]}
          format={(n) => nf.format(n)}
          empty={t("measures.turns.none")}
        />
      </section>
    </div>
  );
}

/** What failed of what Boni does alone (A-53): what, when it began and when it was back, and why. */
function Failures({ failures }: { failures: NonNullable<ServerMeasuresView["failures"]> }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [all, setAll] = useState(false);
  const at = (ms: number) => moment(ms, localeOf(lang));
  const { list } = failures;
  return (
    <section data-boni-action="server.failures">
      <h4>{t("measures.failures")}</h4>
      {!list.length && (
        <p className="muted small">{t("measures.failures.none", { when: at(failures.since) })}</p>
      )}
      {list.length > 0 && (
        <ul className="measures-failures">
          {(all ? list : list.slice(0, NEWEST)).map((f, i) => (
            <li key={`${i} ${f.since}`}>
              <span>{f.what}</span>
              <span className={f.state === "failing" ? "small measures-bad" : "muted small"}>
                {f.until !== null
                  ? t("measures.failures.works", { from: at(f.since), to: at(f.until) })
                  : t(`measures.failures.${f.state}`, { from: at(f.since) })}
              </span>
              <span className="muted small">{f.why}</span>
            </li>
          ))}
        </ul>
      )}
      {!all && list.length > NEWEST && (
        <button type="button" className="link-btn" onClick={() => setAll(true)}>
          {t("measures.failures.more")}
        </button>
      )}
    </section>
  );
}

/** Whether the copies would come back (A-58): those that would, in one line; one line for each that would not. */
function Copies({ copies }: { copies: NonNullable<ServerMeasuresView["copies"]> }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const whole = copies.filter((c) => c.state === "whole");
  const bad = copies.filter((c) => c.state === "damaged" || c.state === "incomplete");
  const left = copies.filter((c) => c.state === null).length;
  return (
    <section>
      <h4>{t("measures.copies", { n: copies.length })}</h4>
      {!copies.length && <p className="muted small">{t("measures.copies.none")}</p>}
      {bad.length > 0 && (
        <ul className="measures-slow">
          {bad.map((c) => (
            <li key={`${c.day}${c.before}`}>
              <span>{day(c.day, localeOf(lang))}</span>
              <span className="small measures-bad">
                {c.state === "damaged"
                  ? t("measures.copies.damaged")
                  : t(c.lost === 1 ? "measures.copies.lost.one" : "measures.copies.lost", {
                      n: c.lost,
                    })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {whole[0] && (
        <p className="muted small">
          {t("measures.copies.whole", { n: whole.length, day: day(whole[0].day, localeOf(lang)) })}
        </p>
      )}
      {left > 0 && <p className="muted small">{t("measures.copies.left", { n: left })}</p>}
    </section>
  );
}

function SlowLines({ title, lines, none }: { title: string; lines: SlowLine[]; none: string }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  if (!lines.length) return <p className="muted small">{none}</p>;
  return (
    <>
      <p className="muted small">{title}</p>
      <ul className="measures-slow">
        {lines.map((l) => (
          <li key={l.name}>
            {WORDS[l.name] ? (
              <span>{t(`measures.name.${WORDS[l.name]}`)}</span>
            ) : (
              <code>{l.name}</code>
            )}
            <span className="muted small">
              {t(l.count === 1 ? "measures.line.one" : "measures.line", {
                n: l.count,
                max: secsWords(t, lang, l.max),
                when: moment(l.last, localeOf(lang)),
              })}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
