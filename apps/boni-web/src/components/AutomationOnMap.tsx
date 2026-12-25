/**
 * A run of an automation on Boni's map, in words (docs/sistema.md §4.4, task 300): its card over the map (what started it,
 * how it ended, what it did and what became of what it asked, with each step under «Detalles») and, in the panel of the
 * box chosen, what came of that box in it. The words are «Ejecuciones»' own (automations/runWords.ts), the rows are asked
 * a page at a time and every name and value is painted as plain text (A-01).
 */
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { automationsClient, type RunCount, type RunSummary } from "../automations/client.ts";
import { stepFailure } from "../automations/failure.ts";
import { saidNames } from "../automations/lost.ts";
import { type RunOnMap, tellsIn, type Way } from "../automations/onMap.ts";
import { conditionFieldsOf, fieldsOut } from "../automations/panel.ts";
import { treeLines } from "../automations/runs.ts";
import {
  bad,
  didWords,
  failureWords,
  fullWhen,
  howWords,
  whoWords,
} from "../automations/runWords.ts";
import { choiceNames, fieldNames, KEY, localeOf, said, stepIn } from "../automations/words.ts";
import type { MapNode, Origin } from "../core/agent.ts";
import { deviceZone } from "../core/clock.ts";
import { agentApi, openProposal, showAutomation, useStore } from "../store.ts";
import { useCollectionNames } from "./AutomationCanvas.tsx";
import { TestRows } from "./AutomationRows.tsx";
import { LogTree } from "./AutomationTest.tsx";

const client = automationsClient(agentApi);

/** What both say things with: the app's words, the names of the collections and of the run's steps. */
function useSay(run: RunOnMap) {
  const t = useStore((s) => s.t);
  const lang: "en" | "es" = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const types = useStore((s) => s.dataTypes);
  const zone = useMemo(deviceZone, []);
  const collections = useCollectionNames();
  const doc = run.automation;
  return {
    t,
    lang,
    types,
    zone,
    doc,
    named: (key: string) => collections[key],
    collectionName: (key: string) => collections[key] ?? t("auto.run.did.gone"),
    stepName: (id: string) =>
      doc?.steps.some((s) => s.id === id) ? stepIn(t, doc, id) : undefined,
  };
}

/** Its card over the map; asked from a record («¿De dónde viene?»), with that record and its «Aceptar». */
export function AutomationWay({
  run,
  story,
  name,
  when,
  onStep,
  onHide,
}: {
  run: RunOnMap;
  story: { title: string; origin: Origin } | null;
  name: string;
  when: (ms: number) => string;
  /** A step of «Detalles» pressed: chosen on the map. */
  onStep: (step: string) => void;
  onHide: () => void;
}) {
  const { t, lang, types, zone, doc, named, collectionName, stepName } = useSay(run);
  const [more, setMore] = useState(false);
  const r = run.run;
  const from = story?.origin.input;
  const proposal = story?.origin.proposal ?? null;
  const why = failureWords(t, lang, r, saidNames(types));
  const did = didWords(t, lang, r, named);
  const how = howWords(t, lang, r, stepName, zone);
  const title = story ? t("origin.title", { title: story.title || "…" }) : null;
  const lines = [
    ...(from ? [t("way.from", { title: from.title || "…", collection: from.collection })] : []),
    t("way.run", { name, when: fullWhen(lang, zone, r.started ?? r.at) }),
    whoWords(t, r),
    ...(bad(r) ? [] : [how]),
    ...(did ? [did] : []),
    ...(proposal?.title ? [t("way.proposedThis", { title: proposal.title })] : []),
    // Of what it asked, what became of it: when he said yes to this record, that says it.
    ...(proposal?.decided != null
      ? [
          t(proposal.alone ? "origin.alone" : "origin.accepted", {
            when: when(proposal.decided),
          }),
        ]
      : run.proposal
        ? [t(`auto.run.proposal.${run.proposal.status}`)]
        : []),
    ...(tellsIn(run).length ? [t("way.told")] : []),
    ...(r.undone !== null ? [t("auto.run.undone", { when: when(r.undone) })] : []),
  ];
  return (
    <section className="mp-way" aria-label={title ?? t("map.run")}>
      <div className="mp-way-head">
        <h4>{title ?? t("way.title")}</h4>
        <button
          type="button"
          className="icon-btn tiny"
          aria-label={t("way.hide")}
          title={t("way.hide")}
          onClick={onHide}
        >
          <X size={13} strokeWidth={1.8} />
        </button>
      </div>
      <ol>
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
        {bad(r) && <li className="mp-way-stop">{why ? `${how}. ${why}` : how}</li>}
      </ol>
      {more && doc && (
        <div className="mp-way-more">
          <LogTree
            lines={treeLines(doc, run.steps)}
            collectionName={collectionName}
            onStep={onStep}
          />
        </div>
      )}
      <div className="mp-way-tools">
        {doc && Object.keys(run.steps).length > 0 && (
          <button
            type="button"
            className="link-btn small"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
          >
            {more ? t("way.less") : t("way.details")}
          </button>
        )}
        <button
          type="button"
          className="link-btn small"
          onClick={() => showAutomation(r.automation, { run: r.id })}
        >
          {t("map.openRun")}
        </button>
      </div>
    </section>
  );
}

/** The run's line with what it did in one collection alone. */
function inOne(r: RunSummary, key: string | null): RunSummary | null {
  const its = (c: RunCount) => c.collection === key;
  const writes = r.line?.writes.filter(its) ?? [];
  const asked = r.line?.asked.filter(its) ?? [];
  return writes.length || asked.length ? { ...r, line: { writes, asked, outside: false } } : null;
}

/** What came of the chosen box in the run: a step's rows, what a collection got, where its proposal is. */
export function AutomationHere({
  run,
  way,
  node,
  step,
}: {
  run: RunOnMap;
  way: Way;
  node: MapNode;
  /** A step of the automation, when one was chosen. */
  step: string | null;
}) {
  const { t, lang, types, zone, doc, named, collectionName, stepName } = useSay(run);
  const r = run.run;
  let body: React.ReactNode = null;
  if (node.id === run.owner && step) {
    const s = run.steps[step];
    const given = doc?.steps.find((x) => x.id === step);
    const failure = s?.state === "failed" ? stepFailure(s.error) : null;
    const fields =
      doc && given
        ? fieldsOut(doc, step, (key) => {
            const d = types?.find((x) => x.key === key);
            return d && conditionFieldsOf(d);
          })
        : [];
    const outs = Object.entries(s?.out ?? {}).filter(([, n]) => n > 0);
    body =
      s && doc ? (
        <>
          <LogTree lines={treeLines(doc, { [step]: s })} collectionName={collectionName} />
          {failure && (
            <p className="mp-out-line">
              {said(t, "failure", failure as never, localeOf(lang), saidNames(types))}
            </p>
          )}
          {outs.map(([name, n]) => (
            <div key={`${r.id}:${step}:${name}`} className="mp-out-rows">
              {outs.length > 1 && <span className="muted small">{t(KEY.output(name))}</span>}
              <TestRows
                t={t}
                ask={(offset) =>
                  client.runRows(r.automation, r.id, { step, side: "out", name, offset })
                }
                total={n}
                show="table"
                names={fieldNames(t, fields)}
                choices={choiceNames(fields)}
              />
            </div>
          ))}
        </>
      ) : (
        <p className="mp-out-line">
          {t(Object.keys(run.steps).length ? "run.node.never" : "auto.run.summaryOnly")}
        </p>
      );
  } else if (node.id === run.owner)
    body = <p className="mp-out-line">{howWords(t, lang, r, stepName, zone)}</p>;
  else if (node.id === "boni:inbox" && run.proposal && way.nodes.has(node.id)) {
    const { id, status } = run.proposal;
    body = (
      <p className="mp-out-line">
        {t(`auto.run.proposal.${status}`)}
        {status === "pending" && (
          <>
            {" · "}
            <button type="button" className="link-btn" onClick={() => void openProposal(id)}>
              {t("auto.run.proposal.open")}
            </button>
          </>
        )}
      </p>
    );
  } else if (node.kind === "collection") {
    const here = inOne(r, node.key);
    const did = here && didWords(t, lang, here, named);
    if (did) body = <p className="mp-out-line">{did}</p>;
  }
  // What started it says how, unless it also got something.
  if (!body && way.from.at(-1) === node.id) body = <p className="mp-out-line">{whoWords(t, r)}</p>;
  if (!body) return null;
  return (
    <section className="mp-here" aria-label={t("run.out.here")}>
      <h4>{t("run.out.here")}</h4>
      {body}
    </section>
  );
}
