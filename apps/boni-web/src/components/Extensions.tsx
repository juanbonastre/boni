/**
 * The packages of before, called extensions inside (docs/sistema.md §4.5, docs/extensiones.md): what comes with Boni or was
 * proposed through its MCP, each with its switch, what it uses and its versions. The first part of «Paquetes»
 * (AutomationPackages.tsx), which was Ajustes → Extensiones until task 89.
 */
import { useState } from "react";
import type { ProposalView } from "../core/agent.ts";
import { localeOf, moment } from "../core/format.ts";
import { agentApi, changeExtension, decideExtension, useStore } from "../store.ts";
import { whoName } from "./Dash.tsx";
import { Disclosure, Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { offIsNull, useRead } from "./useRead.ts";

/**
 * A version of an extension proposed through Boni's MCP, as the card the owner activates it from (docs/extensiones.md §11,
 * E3): what it asks for beyond the active version (in the account's names), what it reads that is private, its
 * tests, a dry run on his data, its code (folded) and Activar / Rechazar. Only a device of his gets here.
 */
function ProposalCard({
  p,
  onDecide,
}: {
  p: ProposalView;
  onDecide: (action: "activate" | "reject") => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const when = moment(p.at, localeOf(lang));
  const list = (xs: string[]) => xs.join(", ");
  const quoted = (xs: string[]) => xs.map((x) => `«${x}»`).join(", ");
  const other = (code: string) => {
    const [kind, rest = ""] = code.split(":");
    const s = t(`extp.other.${kind}`, { what: rest });
    return s === `extp.other.${kind}` ? code : s;
  };
  const asks = [
    ...(p.more.code.length ? [t("extp.ask.code", { list: quoted(p.more.code) })] : []),
    ...p.more.reads.map((g) => t("extp.ask.reads", { name: g.collection, list: list(g.fields) })),
    ...p.more.writes.map((g) => t("extp.ask.writes", { name: g.collection, list: list(g.fields) })),
    ...p.more.creates.map((c) => t("extp.ask.creates", { name: c })),
    ...p.more.updates.map((c) => t("extp.ask.updates", { name: c })),
    ...(p.more.asks ? [t("extp.ask.asks")] : []),
    ...p.more.other.map(other),
  ];
  const passing = p.tests.filter((x) => x.ok).length;
  const short = (h: string) => `${h.slice(0, 4)}…${h.slice(-3)}`;
  return (
    <section className="ext-proposal" aria-label={`${t("extp.label")}: ${p.name}`}>
      <header className="ext-proposal-head">
        <span className="ext-proposal-pill">{t("extp.pill")}</span>
        <h3>{p.name}</h3>
        <span className="muted small">
          {p.active === null
            ? t("extp.byNew", { who: whoName(t, p.by), when })
            : t("extp.by", { who: whoName(t, p.by), when, v: p.version, active: p.active })}
        </span>
      </header>
      {p.description && <p className="ext-proposal-what">{p.description}</p>}
      <h4 className="ext-proposal-h">
        {p.active === null ? t("extp.moreTitleNew") : t("extp.moreTitle", { v: p.active })}
      </h4>
      {asks.length ? (
        <ul className="ext-proposal-asks">
          {asks.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : (
        <p className="small">{t("extp.nothingMore")}</p>
      )}
      {p.privateReads.length ? (
        <p className="ext-proposal-private is-warn">
          {t("extp.privateReads", { list: list(p.privateReads) })}
        </p>
      ) : (
        <p className="ext-proposal-private">
          <span aria-hidden="true">✓</span> {t("extp.private")}
        </p>
      )}
      <h4 className="ext-proposal-h">{t("extp.testsTitle", { ok: passing, n: p.tests.length })}</h4>
      <ul className="ext-proposal-tests">
        {p.tests.map((x) => (
          <li key={`${x.function}:${x.name}`}>
            <span className={x.ok ? "ok" : "ko"} aria-hidden="true">
              {x.ok ? "✓" : "✗"}
            </span>{" "}
            {x.name}
            {!x.ok && x.message ? <span className="muted"> · {x.message}</span> : null}
          </li>
        ))}
      </ul>
      <h4 className="ext-proposal-h">{t("extp.dryTitle")}</h4>
      <ul className="ext-proposal-tests">
        {p.dryRuns.map((d) => (
          <li key={d.function}>
            «{d.function}»:{" "}
            {d.ok
              ? [
                  ...Object.entries(d.creates).map(([c, n]) =>
                    t("extp.dry.creates", { n, name: c }),
                  ),
                  ...(d.updates ? [t("extp.dry.updates", { n: d.updates })] : []),
                  ...(d.asks.length ? [t("extp.dry.asks", { n: d.asks.length })] : []),
                ].join(", ") || t("extp.dry.nothing")
              : t("extp.dry.failed", { why: d.message })}
          </li>
        ))}
      </ul>
      <p className="muted small">{t("extp.dryNote")}</p>
      <Disclosure
        title={t("extp.codeTitle")}
        summary={t(p.functions.length === 1 ? "extp.codeSummaryOne" : "extp.codeSummary", {
          n: p.functions.length,
          hash: p.functions.map((f) => short(f.hash)).join(" · "),
        })}
      >
        {p.functions.map((f) => (
          <div key={f.name}>
            <p className="small muted">
              «{f.name}» · sha256 {f.hash}
            </p>
            <pre className="ext-proposal-code">{f.code}</pre>
          </div>
        ))}
      </Disclosure>
      <div className="ext-proposal-actions">
        <button
          type="button"
          className="btn primary"
          disabled={passing !== p.tests.length}
          onClick={() => onDecide("activate")}
        >
          {t("extp.activate", { v: p.version })}
        </button>
        <button type="button" className="btn ghost" onClick={() => onDecide("reject")}>
          {t("extp.reject")}
        </button>
      </div>
      <p className="muted small">{t("extp.personalOnly")}</p>
    </section>
  );
}

/**
 * "Extensiones" (docs/extensiones.md 3): what Boni has installed, each with what it does in one line, a
 * switch, and what it uses behind a disclosure (sources, what it reads, whether it proposes, its daily
 * budget). The owner's choice only: the agent has no tool for it.
 */
export function Extensions() {
  const t = useStore((s) => s.t);
  const [waiting, setWaiting] = useState<ProposalView[]>([]);
  const {
    value: list,
    setValue: setList,
    failed,
    again,
  } = useRead(async () => {
    const [ext, props] = await Promise.all([
      offIsNull(agentApi.extensions()),
      // The versions proposed through the MCP (E3): none when the server says no.
      agentApi.extensionProposals().catch(() => []),
    ]);
    setWaiting(props);
    return ext;
  });
  const decide = async (id: string, action: "activate" | "reject" | "revert") => {
    if (await decideExtension(id, action)) await again();
  };
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (list === undefined) return <Loading />;
  if (list === null) return <p className="muted small setting-note">{t("ai.off")}</p>;
  // A catalogue piece by its name in the user's language; one an extension defined, by its id.
  const named = (key: string, fallback: string) => {
    const s = t(key);
    return s === key ? fallback : s;
  };
  // One that comes with Boni says its name and what it does in the app's language; one that was changed, its own words.
  const own = (x: (typeof list)[number], what: "name" | "description") =>
    x.preset ? named(`ext.${x.id}.${what}`, x[what]) : x[what];
  const nameOf = (x: (typeof list)[number]) => own(x, "name");
  const toggle = async (id: string, on: boolean) => {
    const before = list;
    setList(list.map((x) => (x.id === id ? { ...x, enabled: on } : x)));
    if (!(await changeExtension(id, on))) setList(before);
  };
  return (
    <>
      {waiting.map((p) => (
        <ProposalCard key={p.id} p={p} onDecide={(action) => void decide(p.id, action)} />
      ))}
      {list.map((x) => (
        <div key={x.id} className="extension">
          <div className="setting">
            <div className="setting-label">
              <span className="ext-name">{nameOf(x)}</span>
              <span className="muted small">{own(x, "description")}</span>
            </div>
            <div className="setting-control">
              <input
                type="checkbox"
                className="switch"
                aria-label={nameOf(x)}
                data-boni-action="extensions.enable"
                checked={x.enabled}
                onChange={(e) => void toggle(x.id, e.target.checked)}
              />
            </div>
          </div>
          <Disclosure
            title={t("ext.uses")}
            summary={
              x.preset ? t("ext.preset", { v: x.preset }) : t("ext.changed", { v: x.version })
            }
          >
            <ul className="notes-list small muted">
              {x.sources.length > 0 && (
                <li>
                  {t("ext.sources", {
                    list: x.sources.map((c) => named(`ext.connector.${c}`, c)).join(", "),
                  })}
                </li>
              )}
              <li>{t("ext.reads", { list: x.reads.join(", ") })}</li>
              {x.modules.length > 0 && (
                <li>
                  {t("ext.modules", {
                    list: x.modules.map((m) => named(`ext.module.${m}`, m)).join(", "),
                  })}
                </li>
              )}
              <li>{x.proposes ? t("ext.proposes") : t("ext.noProposes")}</li>
              {x.readersPerDay !== null && <li>{t("ext.budget", { n: x.readersPerDay })}</li>}
            </ul>
          </Disclosure>
          {x.previous !== null && (
            <button
              type="button"
              className="btn ghost small ext-back"
              onClick={() => void decide(x.id, "revert")}
            >
              {t("extp.back", { v: x.previous })}
            </button>
          )}
        </div>
      ))}
    </>
  );
}
