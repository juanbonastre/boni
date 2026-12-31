/**
 * «Paquetes» (docs/automatizaciones.md AU-145; docs/sistema.md §4.5): from the automations list's «⋯». Its list has what
 * comes with Boni or was proposed (Extensions.tsx) and the packages installed, each with what it brought and «Quitar».
 * «Crear paquete» makes a file of the automations, pages and views he chooses, saying before it is kept what it takes and what
 * stays behind; «Instalar paquete» reads one and says all it will do before anything is done. On the phone, only the
 * list, with the switches (AU-74). Every name and text of a package is painted as plain text (A-01).
 */

import { PACKAGE_LIMITS } from "@boni/automations";
import { SYS } from "@boni/views";
import { useEffect, useRef, useState } from "react";
import { isRefused } from "../automations/client.ts";
import { loadFunctions, readPackages, withoutThem } from "../automations/library.ts";
import {
  fileName,
  type InstalledPackage,
  type LeftBehind,
  leftWords,
  type PackageChosen,
  type PackageList,
  type PackageMade,
  type PackagePlan,
  packageRefused,
  packagesClient,
  problemWords,
  removedWords,
} from "../automations/packages.ts";
import { abilityLine } from "../automations/publishing.ts";
import { DO, KEY, localeOf } from "../automations/words.ts";
import { moment } from "../core/format.ts";
import { keepBlob, phoneLayout } from "../host.ts";
import type { T } from "../i18n.ts";
import { loadOwnViews } from "../ownViews.ts";
import {
  agentApi,
  askYourViews,
  loadDataTypes,
  loadPages,
  loadRows,
  openCollection,
  openPage,
  showAutomation,
  toast,
  useStore,
} from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { touchError } from "./AutomationRuns.tsx";
import { Loading } from "./Disclosure.tsx";
import { Extensions } from "./Extensions.tsx";
import { FileButton } from "./FileButton.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { PlanViews } from "./PackageViews.tsx";
import { useRead } from "./useRead.ts";

const client = packagesClient(agentApi);
const KIND = ".json,application/json";
/** What an install, «Quitar» or «Deshacer» changed, read again where it shows. */
const readAll = () =>
  Promise.all([
    readPackages(),
    loadRows(SYS.automations.id),
    loadDataTypes(),
    loadPages(),
    loadFunctions(),
    loadOwnViews(),
  ])
    .then(([list]) => list)
    .catch(() => null);

export function PackagesScreen({ onClose }: { onClose: () => void }) {
  const t = useStore((s) => s.t);
  const phone = phoneLayout();
  /** `null` in it: a server of before them. */
  const { value, failed, again } = useRead<PackageList | null>(() =>
    readPackages().catch((e) => {
      if (withoutThem(e)) return null;
      throw e;
    }),
  );
  const [making, setMaking] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  // Read by «Deshacer» too, whose notice outlives this window.
  const installed = useStore((s) => s.packages);

  const choose = async (f: File) => {
    // Four bytes at most a character: a file over that is not read at all.
    if (f.size > PACKAGE_LIMITS.chars * 4)
      return toast(problemWords(t, { why: "over", limit: "chars", max: PACKAGE_LIMITS.chars }));
    const text = await f.text().catch(() => null);
    if (text === null) return toast(t("auto.pack.unread"));
    setFile(text);
  };
  const remove = async (p: InstalledPackage) => {
    const r = await client.remove(p.id).catch((e) => void toast(touchError(t, e)));
    if (!r) return;
    if (isRefused(r)) return toast(packageRefused(t, r));
    toast(removedWords(t, p, r.stays), {
      label: t(DO.undo),
      boniAction: "automations.package",
      run: () => void restore(t, p.id),
    });
    await readAll();
  };
  const leave = (go: () => unknown) => {
    onClose();
    go();
  };

  const mine = installed ?? value?.packages ?? [];
  if (making && value)
    return <CreateScreen t={t} offer={value.offer} onClose={() => setMaking(false)} />;
  if (file !== null)
    return (
      <InstallScreen
        t={t}
        text={file}
        onOther={(f) => void choose(f)}
        onClose={() => setFile(null)}
        onInstalled={() => {
          setFile(null);
          void readAll();
        }}
      />
    );
  return (
    <Modal
      label={t("auto.pack.title")}
      title={t("auto.pack.title")}
      onClose={onClose}
      className="auto-packs"
    >
      <div className="modal-body">
        {!phone && value && (
          <div className="auto-packs-do">
            <FileButton
              className="btn"
              accept={KIND}
              boniAction="automations.package"
              onFile={(f) => void choose(f)}
            >
              {t("auto.pack.install")}
            </FileButton>
            <button
              type="button"
              className="btn"
              data-boni-action="automations.package"
              onClick={() => setMaking(true)}
            >
              {t("auto.pack.create")}
            </button>
          </div>
        )}
        {failed ? (
          <LoadFailed failed={failed} again={again} />
        ) : value === undefined ? (
          <Loading />
        ) : value === null ? (
          <p className="muted small setting-note">{t("auto.pack.newer.server")}</p>
        ) : (
          mine.length > 0 && (
            <>
              <h4>{t("auto.pack.mineTitle")}</h4>
              {mine.map((p) => (
                <Installed
                  key={p.id}
                  t={t}
                  p={p}
                  onRemove={phone ? undefined : () => remove(p)}
                  leave={leave}
                />
              ))}
            </>
          )
        )}
        <h4>{t("auto.pack.boniTitle")}</h4>
        <Extensions />
      </div>
    </Modal>
  );
}

/** «Deshacer» of «Quitar»: what was on comes back off (AU-191), which is said. */
async function restore(t: T, id: string) {
  const r = await client.restore(id).catch((e) => void toast(touchError(t, e)));
  if (r && isRefused(r)) toast(packageRefused(t, r));
  else if (r?.automations.some((a) => a.state === "off"))
    toast(t("auto.pack.backOff", { name: r.name }));
  await readAll();
}

/** A package installed: its name, when, and each thing it brought that is still here, which opens it. */
function Installed({
  t,
  p,
  onRemove,
  leave,
}: {
  t: T;
  p: InstalledPackage;
  onRemove: (() => Promise<unknown>) | undefined;
  leave: (go: () => unknown) => void;
}) {
  const lang = useStore((s) => s.settings.language);
  const [busy, setBusy] = useState(false);
  const link = (key: string, name: string, go: () => unknown, after = "") => (
    <li key={key}>
      <button type="button" className="link-btn" onClick={() => leave(go)}>
        {name}
      </button>
      {after && <span className="muted"> · {after}</span>}
    </li>
  );
  const parts: [key: string, items: React.ReactNode[]][] = [
    [
      "automations",
      p.automations.map((a) =>
        link(a.id, a.name, () => showAutomation(a.id), t(`auto.pack.state.${a.state}`)),
      ),
    ],
    ["pages", p.pages.map((x) => link(x.id, named(x), () => openPage(x.id)))],
    ["views", (p.views ?? []).map((v) => link(v.id, v.name, () => askYourViews(v.id)))],
    ["collections", p.collections.map((c) => link(c.id, c.name, () => openCollection(c.id)))],
    ["functions", p.functions.map((f) => <li key={f}>{f}</li>)],
    ["templates", p.templates.map((x) => <li key={x.doc.id}>{x.doc.name}</li>)],
  ];
  return (
    <section className="auto-pack" aria-label={p.name}>
      <header className="auto-pack-head">
        <h3>{p.name}</h3>
        <span className="muted small">
          {t("auto.pack.when", {
            when: moment(p.installed, localeOf(lang === "en" ? "en" : "es")),
          })}
        </span>
        {onRemove && (
          <button
            type="button"
            className="btn small"
            data-boni-action="automations.package"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onRemove().finally(() => setBusy(false));
            }}
          >
            {t(DO.removeOption)}
          </button>
        )}
      </header>
      {p.about && <p className="muted small">{p.about}</p>}
      <Parts t={t} parts={parts} />
    </section>
  );
}

const named = (p: { title: string; icon: string }) => [p.icon, p.title].filter(Boolean).join(" ");

/** Each kind of thing with its list; the ones with nothing are not there. */
function Parts({ t, parts }: { t: T; parts: [key: string, items: React.ReactNode[]][] }) {
  return (
    <dl className="auto-pack-parts">
      {parts.map(
        ([key, items]) =>
          items.length > 0 && (
            <div key={key}>
              <dt>{t(`auto.pack.part.${key}`)}</dt>
              <dd>
                <ul>{items}</ul>
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

// ---------------------------------------------------------------- «Crear paquete»

/** Its name, what goes in it, and then what the file takes and what stays behind, before «Guardar archivo». */
function CreateScreen({
  t,
  offer,
  onClose,
}: {
  t: T;
  offer: PackageList["offer"];
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  /** Each automation chosen, by id: true when it goes as a template. */
  const [autos, setAutos] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [pages, setPages] = useState<ReadonlySet<string>>(new Set());
  const [views, setViews] = useState<ReadonlySet<string>>(new Set());
  const [made, setMade] = useState<PackageMade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const missing = !name.trim()
    ? t("auto.pack.noName")
    : !autos.size && !pages.size && !views.size
      ? t("auto.pack.nothing")
      : null;
  const make = async () => {
    setAsked(true);
    if (missing) return;
    const chosen: PackageChosen = {
      name: name.trim(),
      about: about.trim(),
      automations: [...autos].map(([id, template]) => (template ? { id, template } : { id })),
      pages: [...pages],
      ...(views.size ? { views: [...views] } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      const r = await client.file(chosen);
      if (isRefused(r)) setError(packageRefused(t, r));
      else setMade(r);
    } catch (e) {
      setError(touchError(t, e));
    } finally {
      setBusy(false);
    }
  };
  const say = (x: LeftBehind) => leftWords(t, x);
  if (made)
    return (
      <Modal
        label={t("auto.pack.create")}
        title={t("auto.pack.holds", { name: name.trim() })}
        onClose={onClose}
        className="auto-packs"
      >
        <div className="modal-body">
          <Parts
            t={t}
            parts={(
              ["automations", "templates", "pages", "views", "collections", "functions"] as const
            ).map((k) => [k, (made.holds[k] ?? []).map((x, i) => <li key={`${i}:${x}`}>{x}</li>)])}
          />
          <Said title={t("auto.pack.left")} lines={made.left.filter((x) => !goes(x)).map(say)} />
          <Said title={t("auto.pack.changes")} lines={made.left.filter(goes).map(say)} />
          <p className="auto-pack-note">{t("auto.pack.travels")}</p>
        </div>
        <Foot>
          <button type="button" className="btn ghost" onClick={() => setMade(null)}>
            {t("auto.pack.back")}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              keepBlob(new Blob([made.text], { type: "application/json" }), fileName(name));
              onClose();
            }}
          >
            {t("auto.pack.save")}
          </button>
        </Foot>
      </Modal>
    );
  return (
    <Modal
      label={t("auto.pack.create")}
      title={t("auto.pack.create")}
      onClose={onClose}
      className="auto-packs"
    >
      <div className="modal-body auto-pack-form">
        <label className="auto-pack-field">
          <span>{t("auto.pack.name")}</span>
          <input
            className="input"
            value={name}
            maxLength={PACKAGE_LIMITS.name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="auto-pack-field">
          <span>{t("auto.pack.about")}</span>
          <textarea
            className="input"
            rows={2}
            value={about}
            maxLength={PACKAGE_LIMITS.about}
            onChange={(e) => setAbout(e.target.value)}
          />
        </label>
        <Choices
          title={t("auto.pack.part.automations")}
          none={t("auto.pack.noAutomations")}
          items={offer.automations}
          has={(id) => autos.has(id)}
          onChange={(id, on) => {
            const next = new Map(autos);
            if (on) next.set(id, false);
            else next.delete(id);
            setAutos(next);
          }}
          beside={(x) =>
            autos.has(x.id) && (
              <label className="auto-pack-template">
                <input
                  type="checkbox"
                  aria-label={`${t("auto.pack.asTemplate")}: ${x.name}`}
                  checked={autos.get(x.id) === true}
                  onChange={(e) => setAutos(new Map(autos).set(x.id, e.target.checked))}
                />
                {t("auto.pack.asTemplate")}
              </label>
            )
          }
        />
        {offer.pages.length > 0 && (
          <Choices
            title={t("auto.pack.part.pages")}
            items={offer.pages.map((p) => ({ id: p.id, name: named(p) }))}
            has={(id) => pages.has(id)}
            onChange={(id, on) => {
              const next = new Set(pages);
              if (on) next.add(id);
              else next.delete(id);
              setPages(next);
            }}
          />
        )}
        {(offer.views?.length ?? 0) > 0 && (
          <Choices
            title={t("auto.pack.part.views")}
            items={offer.views ?? []}
            has={(id) => views.has(id)}
            onChange={(id, on) => {
              const next = new Set(views);
              if (on) next.add(id);
              else next.delete(id);
              setViews(next);
            }}
          />
        )}
      </div>
      <Foot error={error ?? (asked ? missing : null)}>
        <button type="button" className="btn ghost" onClick={onClose}>
          {t("flows.cancel")}
        </button>
        <button
          type="button"
          className="btn primary"
          data-boni-action="automations.package"
          disabled={busy}
          onClick={() => void make()}
        >
          {t("auto.pack.next")}
        </button>
      </Foot>
    </Modal>
  );
}

/** What is in the file, though not as it was here. */
const goes = (x: LeftBehind) => x.what === "inside" || x.what === "template";
const Said = ({ title, lines }: { title: string; lines: string[] }) =>
  lines.length > 0 && (
    <>
      <h4>{title}</h4>
      <ul className="auto-pack-left">
        {lines.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </>
  );

/** A list to choose from: each by its name, with what goes beside one. */
function Choices({
  title,
  none,
  items,
  has,
  onChange,
  beside,
}: {
  title: string;
  none?: string;
  items: { id: string; name: string }[];
  has: (id: string) => boolean;
  onChange: (id: string, on: boolean) => void;
  beside?: (x: { id: string; name: string }) => React.ReactNode;
}) {
  return (
    <fieldset className="auto-pack-choices">
      <legend>{title}</legend>
      {!items.length && <p className="muted small">{none}</p>}
      <ul>
        {items.map((x) => (
          <li key={x.id}>
            <label title={x.name}>
              <input
                type="checkbox"
                checked={has(x.id)}
                onChange={(e) => onChange(x.id, e.target.checked)}
              />
              <span>{x.name}</span>
            </label>
            {beside?.(x)}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

const Foot = ({ error, children }: { error?: string | null; children: React.ReactNode }) => (
  <div className="auto-pack-foot">
    <p className="form-error" role="alert">
      {error}
    </p>
    {children}
  </div>
);

// ---------------------------------------------------------------- «Instalar paquete»

function InstallScreen({
  t,
  text,
  onOther,
  onClose,
  onInstalled,
}: {
  t: T;
  text: string;
  /** Another file, when this one is none he can install. */
  onOther: (f: File) => void;
  onClose: () => void;
  onInstalled: () => void;
}) {
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const locale = localeOf(lang);
  const [plan, setPlan] = useState<PackagePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The server did not answer: asking again may do. A file it refused is refused again. */
  const [unanswered, setUnanswered] = useState(false);
  /** The collections of the package he wants new although his would do. */
  const [fresh, setFresh] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(true);
  // Only the last look asked for is shown.
  const looks = useRef(0);
  const look = async (choose: readonly string[], why: string | null = null) => {
    const mine = ++looks.current;
    setBusy(true);
    setUnanswered(false);
    setFresh(choose);
    try {
      const r = await client.preview(text, choose);
      if (mine !== looks.current) return;
      if (isRefused(r)) setError(packageRefused(t, r));
      else {
        setPlan(r);
        setError(why);
      }
    } catch (e) {
      if (mine === looks.current) {
        setError(touchError(t, e));
        setUnanswered(true);
      }
    } finally {
      if (mine === looks.current) setBusy(false);
    }
  };
  useEffect(() => {
    setPlan(null);
    setError(null);
    void look([]);
    return () => {
      looks.current++;
    };
  }, [text]);
  const install = async (p: PackagePlan) => {
    setBusy(true);
    setError(null);
    try {
      const r = await client.install(text, fresh, p.seen);
      if (isRefused(r)) {
        // His data changed since, or an answer was lost and it is installed already: he looks again before saying yes.
        if (r.refused === "stale") return void look(fresh, packageRefused(t, r));
        setError(packageRefused(t, r));
        return setBusy(false);
      }
      toast(t("auto.pack.installed", { name: r.name }), {
        label: t(DO.undo),
        boniAction: "automations.package",
        run: () => void undoInstall(t, r),
      });
      onInstalled();
    } catch (e) {
      setError(touchError(t, e));
      setBusy(false);
    }
  };
  const title = plan ? t("auto.pack.installing", { name: plan.name }) : t("auto.pack.installTitle");
  return (
    <Modal label={title} title={title} onClose={onClose} className="auto-packs">
      <div className="modal-body" aria-busy={busy}>
        {!plan && !error && <Loading />}
        {plan && (
          <>
            {plan.about && <p>{plan.about}</p>}
            {plan.before !== null && (
              <p className="auto-pack-note is-warn">
                {t("auto.pack.before", { when: moment(plan.before, locale) })}
              </p>
            )}
            <PlanAutomations
              t={t}
              list={plan.automations.filter((a) => !a.template)}
              title={t("auto.pack.part.automations")}
              note={t("auto.pack.unpublished")}
              locale={locale}
            />
            <PlanAutomations
              t={t}
              list={plan.automations.filter((a) => a.template)}
              title={t("auto.pack.part.templates")}
              note={t("auto.pack.templatesNote")}
              locale={locale}
            />
            {plan.collections.length > 0 && (
              <>
                <h4>{t("auto.pack.part.collections")}</h4>
                <ul className="auto-pack-plan">
                  {plan.collections.map((c) => (
                    <PlanCollection
                      key={c.id}
                      t={t}
                      c={c}
                      busy={busy}
                      onUse={(use) =>
                        void look(
                          use === "new" ? [...fresh, c.id] : fresh.filter((id) => id !== c.id),
                        )
                      }
                    />
                  ))}
                </ul>
              </>
            )}
            {plan.pages.length > 0 && (
              <>
                <h4>{t("auto.pack.part.pages")}</h4>
                <ul className="auto-pack-plan">
                  {plan.pages.map((p, i) => (
                    <li key={`${i}:${p.title}`}>
                      <span>{named(p)}</span>
                      {p.can?.map((c) => (
                        <span key={`${c.collection}:${c.action}`} className="muted small">
                          {t("auto.pack.button", {
                            does: t(`auto.can.${c.action}`, { collection: c.name }),
                          })}
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <PlanViews views={plan.views ?? []} />
            {plan.functions.length > 0 && (
              <>
                <h4>{t("auto.pack.part.functions")}</h4>
                <ul className="auto-pack-plan">
                  {plan.functions.map((f) => (
                    <li key={f.name}>
                      <span>{f.name}</span>
                      {(f.same || f.as !== f.name) && (
                        <span className="muted small">
                          {f.same ? t("auto.pack.fn.same") : t("auto.pack.fn.as", { name: f.as })}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
      <Foot error={error}>
        <button type="button" className="btn ghost" onClick={onClose}>
          {t("flows.cancel")}
        </button>
        {plan ? (
          <button
            type="button"
            className="btn primary"
            data-boni-action="automations.package"
            disabled={busy}
            onClick={() => void install(plan)}
          >
            {t("auto.pack.do")}
          </button>
        ) : (
          error &&
          (unanswered ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setError(null);
                void look([]);
              }}
            >
              {t("load.again")}
            </button>
          ) : (
            <FileButton className="btn" accept={KIND} onFile={onOther}>
              {t("auto.pack.other")}
            </FileButton>
          ))
        )}
      </Foot>
    </Modal>
  );
}

/** Its automations, which arrive unpublished, or its templates: each with what starts it and what it could do. */
function PlanAutomations({
  t,
  list,
  title,
  note,
  locale,
}: {
  t: T;
  list: PackagePlan["automations"];
  title: string;
  note?: string;
  locale: string;
}) {
  if (!list.length) return null;
  return (
    <>
      <h4>{title}</h4>
      {note && <p className="muted small">{note}</p>}
      <ul className="auto-pack-plan">
        {list.map((a, i) => (
          <li key={`${i}:${a.name}`}>
            <span>{a.name}</span>
            <span className="muted small">
              {[a.trigger ? t(KEY.step(a.trigger)) : null, t("auto.pack.steps", { n: a.steps })]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {a.can.map(({ name, ...can }) => {
              const said = abilityLine(t, { ...can, steps: [] }, () => name, undefined, locale);
              return (
                <span key={said} className="muted small">
                  {said}
                </span>
              );
            })}
            {a.boni && <span className="muted small">{t("auto.pack.boniAction")}</span>}
            {a.replies && <span className="muted small">{t("auto.pack.replies")}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** A collection: his, a new one, or his choice between both; and why his is not used when it has its name. */
function PlanCollection({
  t,
  c,
  busy,
  onUse,
}: {
  t: T;
  c: PackagePlan["collections"][number];
  busy: boolean;
  onUse: (use: "mine" | "new") => void;
}) {
  return (
    <li>
      <span className="auto-pack-collection">
        <span>{c.name}</span>
        {c.mine && (
          <fieldset className="segmented small" aria-label={c.name}>
            {(["mine", "new"] as const).map((use) => (
              <button
                key={use}
                type="button"
                className={c.use === use ? "on" : ""}
                aria-pressed={c.use === use}
                disabled={busy}
                onClick={() => c.use !== use && onUse(use)}
              >
                {t(`auto.pack.use.${use}`)}
              </button>
            ))}
          </fieldset>
        )}
      </span>
      {c.use === "mine" ? (
        <span className="muted small">{t("auto.pack.mine")}</span>
      ) : (
        <>
          <span className="muted small">
            {c.as === c.name ? t("auto.pack.new") : t("auto.pack.newAs", { name: c.as })}
            {c.lacks && ` ${t("auto.pack.lacks", { list: c.lacks.join(", ") })}`}
          </span>
          <span className="muted small">
            {t("auto.pack.columns", { list: c.columns.join(", ") })}
          </span>
        </>
      )}
    </li>
  );
}

/** «Deshacer» of «Instalar»: the same as «Quitar», and what stays is said. */
async function undoInstall(t: T, p: InstalledPackage) {
  const r = await client.remove(p.id).catch((e) => void toast(touchError(t, e)));
  if (!r) return;
  if (isRefused(r)) return toast(packageRefused(t, r));
  if (r.stays.length) toast(removedWords(t, p, r.stays));
  await readAll();
}
