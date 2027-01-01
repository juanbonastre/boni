/**
 * «Conexión nueva» (docs/internet.md §12.1): one form that fills as he goes. The address and its key, «Consultar», what
 * came, where each datum goes, what tells a row from another and how often; «Crear» makes the table and the automation.
 * What it holds and what it asks are automations/connecting.ts's. Nothing a site wrote is painted but as text (A-01).
 */
import { addressFault, type Cell, type ParamValue, type WebPart, webHost } from "@boni/automations";
import { MAX_NAME, type WebKeyInfo } from "@boni/entities";
import { ChevronLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ask,
  askedAs,
  type Connecting,
  cancel,
  chooseList,
  connectingNow,
  keyChosen,
  make,
  nameOf,
  type Stop,
  saveIn,
  targets,
  useConnecting,
  write,
} from "../automations/connecting.ts";
import {
  said as asColumn,
  type Datum,
  dataIn,
  type ConnectionForm as Form,
  goesTo,
  idOf,
  isMoment,
  KINDS,
  type Kind,
  lacks,
  lostColumn,
  MAX_DATA,
  mayTell,
  misfit,
  NEW_KEY,
  repeats,
  rowsOr,
  type Target,
  tableName,
  takes,
  valueAt,
} from "../automations/connection.ts";
import { listName } from "../automations/listName.ts";
import { ruleWords, said } from "../automations/words.ts";
import { ApiError } from "../core/api.ts";
import { localeOf } from "../core/format.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import type { T } from "../i18n.ts";
import { loadDataTypes, openCollection, openSettings, toast, useStore } from "../store.ts";
import { touchError } from "./AutomationRuns.tsx";
import { WebAddress } from "./AutomationWeb.tsx";
import { keyLacks, keyRefused, WebKeyFields } from "./WebKeyFields.tsx";

/** How many of the rows that came are shown. */
const SHOWN = 3;

export function ConnectionForm({
  keys,
  keysNow,
  on,
  close,
}: {
  keys: readonly WebKeyInfo[];
  keysNow: (keys: WebKeyInfo[]) => void;
  /** «Las automatizaciones pueden consultar webs». */
  on: boolean;
  /** Back to the list; `again`, something of it has changed. */
  close: (again: boolean) => void;
}) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language));
  const types = useStore((s) => s.dataTypes);
  const busy = useConnecting((h) => h.busy);
  useConnecting((h) => h.now);
  useEffect(() => {
    void loadDataTypes();
  }, []);
  useEffect(() => {
    // Esc leaves the form, not Ajustes, also while what he pressed has no focus.
    const out = (e: KeyboardEvent) => {
      const at = e.target as Node;
      if (e.key !== "Escape" || at === asker.current || !at.contains(asker.current)) return;
      e.preventDefault();
      close(false);
    };
    window.addEventListener("keydown", out, true);
    return () => window.removeEventListener("keydown", out, true);
  }, []);
  const c = connectingNow();
  useAskBeforeLeaving(!!c?.form.fresh.key || !!c?.answer);
  const [leaving, setLeaving] = useState(false);
  /** While it asks nothing can be touched, and what had the focus loses it: it goes back to the button. */
  const asker = useRef<HTMLButtonElement>(null);
  const asking = async () => {
    await ask(keys, keysNow);
    requestAnimationFrame(() => {
      if (document.activeElement?.contains(asker.current))
        asker.current?.focus({ preventScroll: true });
    });
  };
  if (!c) return null;
  const { form, answer, stop } = c;
  const host = webHost(form.address);
  const key = keyChosen(form, keys);
  const his = targets(types);
  const into = form.into ? (his.find((x) => x.id === form.into) ?? null) : null;
  // With another address or another key, what came is the answer of another question.
  const old = answer !== null && c.of !== askedAs(form, keys);
  const { rows, fault } = rowsOr(answer, form.list);
  const ready = answer && !old && !fault;
  const mayAsk =
    !addressFault(form.address) && (key !== NEW_KEY || keyLacks(form.fresh, false) === null);
  const leave = async () => {
    setLeaving(true);
    try {
      await cancel();
      close(true);
    } catch (e) {
      toast(touchError(t, e));
      setLeaving(false);
    }
  };
  const create = async () => {
    const made = await make(keys, keysNow);
    if (!made) return;
    close(true);
    toast(t(on ? "connections.made" : "connections.made.off"), {
      label: t("connections.made.table"),
      run: () => {
        openSettings(false);
        openCollection(made.id);
      },
    });
  };
  return (
    <form
      className="connection-form"
      onSubmit={(e) => e.preventDefault()}
      // Esc leaves the form, not Ajustes; what is written waits.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        close(false);
      }}
    >
      <header className="models-head">
        <button
          type="button"
          className="icon-btn models-back"
          onClick={() => close(false)}
          title={t("models.back")}
          aria-label={t("models.back")}
        >
          <ChevronLeft size={16} strokeWidth={1.8} />
        </button>
        <h4>{t("connections.new")}</h4>
      </header>
      <fieldset className="connection-fields" disabled={busy !== null || leaving}>
        <label>
          <span>{t("connections.name")}</span>
          <input
            className="input"
            aria-label={t("connections.name")}
            value={form.name}
            maxLength={MAX_NAME}
            placeholder={t("connections.name.hint")}
            // biome-ignore lint/a11y/noAutofocus: it takes the place of the button he pressed
            autoFocus={!form.name}
            onChange={(e) => write((f) => ({ ...f, name: e.target.value }))}
          />
        </label>
        <div className="connection-field">
          <span>{t("connections.address")}</span>
          <WebAddress
            t={t}
            value={form.address as ParamValue}
            set={(v) => write((f) => ({ ...f, address: v as WebPart[] }))}
            label={t("connections.address")}
            marked={false}
            locale={locale}
            typing={(path) => path}
          />
          {!host && <p className="muted small">{t("connections.address.help")}</p>}
        </div>
        <KeyChoice form={form} keys={keys} site={host} chosen={key} />
        <div className="connection-ask">
          <button
            type="button"
            className={ready ? "btn" : "btn primary"}
            data-boni-action="automations.test"
            disabled={!mayAsk}
            ref={asker}
            onClick={() => void asking()}
          >
            {t(
              busy === "asking"
                ? "connections.asking"
                : answer
                  ? "connections.askAgain"
                  : "connections.ask",
            )}
          </button>
          {host && !answer && <p className="muted small">{t("connections.sees", { host })}</p>}
        </div>
        <div role="status">
          {stop && <Stopped stop={stop} into={into} locale={locale} />}
          {old && !stop && <p className="muted small">{t("connections.changed")}</p>}
        </div>
        {answer && !old && (
          <Came
            c={c}
            rows={rows}
            into={into}
            his={his}
            fault={fault?.web ?? null}
            locale={locale}
          />
        )}
        {ready && <Often form={form} host={host ?? ""} table={into?.name ?? tableName(form)} />}
      </fieldset>
      <div className="connection-foot">
        {answer && !stop && <Lacks form={form} rows={ready ? rows : null} into={into} />}
        <button
          type="button"
          className="btn"
          data-boni-action="automations.delete"
          disabled={busy !== null || leaving}
          onClick={() => void leave()}
        >
          {t("connections.cancel")}
        </button>
        <button
          type="button"
          className="btn primary"
          data-boni-action="automations.publish"
          disabled={busy !== null || leaving || lacks(form, ready ? rows : null, into) !== null}
          onClick={() => void create()}
        >
          {t(busy === "making" ? "connections.making" : "connections.make")}
        </button>
      </div>
    </form>
  );
}

/** What is left before «Crear», in words: never only a button that does not answer. */
function Lacks({
  form,
  rows,
  into,
}: {
  form: Form;
  rows: Record<string, Cell>[] | null;
  into: Target | null;
}) {
  const t = useStore((s) => s.t);
  const left = lacks(form, rows, into);
  if (!left) return null;
  const lost = lostColumn(form, into);
  return (
    <p className="muted small connection-left" role="status">
      {t(
        `connections.lacks.${left}`,
        left === "misfit" && rows
          ? (misfit(form, rows, into) ?? {})
          : left === "column" && lost
            ? { name: nameOf(lost) }
            : {},
      )}
    </p>
  );
}

/** Why it stopped, in words. */
function Stopped({ stop, into, locale }: { stop: Stop; into: Target | null; locale: string }) {
  const t = useStore((s) => s.t);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    said.current?.scrollIntoView({ block: "nearest" });
  }, [stop]);
  return (
    <p ref={said} className="form-error">
      {stopWords(t, stop, into, locale)}
    </p>
  );
}
function stopWords(t: T, stop: Stop, into: Target | null, locale: string): string {
  if (stop.kind === "web") return said(t, "failure", stop, locale);
  if (stop.kind === "problem")
    return t("connections.error.openIt", {
      why: said(t, "problem", stop.problem as never, locale, {
        field: (k: string) => into?.fields.find((f) => f.key === k)?.name,
      } as never),
    });
  if (stop.kind === "words") return t(stop.key, stop.with ?? {});
  const known = stop.error instanceof ApiError ? keyRefused(stop.error.code) : null;
  return known ? t(known) : touchError(t, stop.error);
}

/** «Clave»: none, one he has of that site, or a new one (IN-30). */
function KeyChoice({
  form,
  keys,
  site,
  chosen,
}: {
  form: Form;
  keys: readonly WebKeyInfo[];
  site: string | null;
  chosen: string;
}) {
  const t = useStore((s) => s.t);
  const own = keys.filter((k) => k.site === site);
  return (
    <>
      <label>
        <span>{t("connections.key")}</span>
        <select
          className="input"
          aria-label={t("connections.key")}
          value={chosen}
          disabled={!site && !chosen}
          onChange={(e) => write((f) => ({ ...f, key: e.target.value }))}
        >
          <option value="">{t("connections.key.none")}</option>
          {own.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
          <option value={NEW_KEY}>{t("connections.key.new")}</option>
        </select>
        {!site && <span className="muted small">{t("connections.key.noSite")}</span>}
      </label>
      {chosen === NEW_KEY && (
        <div className="connection-key">
          <WebKeyFields
            value={form.fresh}
            set={(fresh) => write((f) => ({ ...f, fresh }))}
            site={site}
          />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- what came, and where it goes

const show = (t: T, v: Cell | undefined, locale: string): string =>
  v === undefined || v === null
    ? ""
    : typeof v === "boolean"
      ? t(v ? "connections.data.yes" : "connections.data.not")
      : typeof v === "number"
        ? v.toLocaleString(locale, { maximumFractionDigits: 10 })
        : typeof v === "object"
          ? JSON.stringify(v)
          : String(v);

function Came({
  c,
  rows,
  into,
  his,
  fault,
  locale,
}: {
  c: Connecting;
  rows: Record<string, Cell>[];
  into: Target | null;
  his: readonly Target[];
  fault: { code: string; detail?: unknown } | null;
  locale: string;
}) {
  const t = useStore((s) => s.t);
  const { form, answer } = c;
  const lists = answer?.lists ?? [];
  const n = rows.length;
  const may = mayTell(form, rows, into);
  const { lists: held, more } = useMemo(() => dataIn(rows), [answer, form.list]);
  return (
    <>
      {fault ? (
        <p className="form-error" role="status">
          {said(t, "failure", fault as never, locale)}
        </p>
      ) : (
        <p role="status" className="connection-came">
          {t(n === 1 ? "connections.came.one" : "connections.came", {
            n: n.toLocaleString(locale),
          })}
          {n > 1 && <span className="muted small">{t("connections.pages")}</span>}
        </p>
      )}
      {lists.length > 0 && (
        <label>
          <span>{t("connections.list")}</span>
          <select
            className="input"
            aria-label={t("connections.list")}
            value={form.list ?? ""}
            onChange={(e) => chooseList(e.target.value || null)}
          >
            {lists.map((l) => (
              <option key={l.path} value={l.path}>
                {t("connections.list.item", {
                  name: listName(t, l.path),
                  n: l.n.toLocaleString(locale),
                })}
              </option>
            ))}
            <option value="">{t("connections.list.whole")}</option>
          </select>
        </label>
      )}
      {!fault && (
        <>
          <label>
            <span>{t("connections.into")}</span>
            <select className="input" value={form.into} onChange={(e) => saveIn(e.target.value)}>
              <option value="">{t("connections.into.new")}</option>
              {form.into && !into && <option value={form.into}>…</option>}
              {his.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {!form.into && (
            <label>
              <span>{t("connections.table")}</span>
              <input
                className="input"
                aria-label={t("connections.table")}
                value={form.table}
                maxLength={MAX_NAME}
                placeholder={form.name.trim()}
                onChange={(e) => write((f) => ({ ...f, table: e.target.value }))}
              />
            </label>
          )}
          <div className="connection-field">
            <span id="connection-data">{t("connections.data")}</span>
            <ul className="connection-data" aria-labelledby="connection-data">
              {form.data.map((d) => (
                <OneDatum key={idOf(d)} d={d} rows={rows} into={into} locale={locale} />
              ))}
            </ul>
            {held > 0 && (
              <p className="muted small">
                {t(held === 1 ? "connections.data.lists.one" : "connections.data.lists", {
                  n: held,
                })}
              </p>
            )}
            {more && <p className="muted small">{t("connections.data.more", { max: MAX_DATA })}</p>}
          </div>
          <fieldset className="connection-by">
            <legend>{t("connections.by")}</legend>
            <p className="muted small">{t("connections.by.help")}</p>
            {may.map((d) => (
              <label key={idOf(d)} className="auto-many-item">
                <input
                  type="checkbox"
                  checked={form.by.includes(idOf(d))}
                  onChange={(e) =>
                    write((f) => ({
                      ...f,
                      by: e.target.checked ? [...f.by, idOf(d)] : f.by.filter((x) => x !== idOf(d)),
                    }))
                  }
                />
                <span>{goesTo(d, into)?.name}</span>
              </label>
            ))}
            {form.by.length > 0 && !form.by.includes("[]") && repeats(rows, form.by, form.data) && (
              <p className="form-error" role="status">
                {t("connections.by.repeats")}
              </p>
            )}
          </fieldset>
        </>
      )}
    </>
  );
}

/** One datum: its name in the answer, what its first rows bring as its column would have it, and where it goes. */
function OneDatum({
  d,
  rows,
  into,
  locale,
}: {
  d: Datum;
  rows: readonly Record<string, Cell>[];
  into: Target | null;
  locale: string;
}) {
  const t = useStore((s) => s.t);
  const name = nameOf(d);
  const to = goesTo(d, into);
  const set = (change: Partial<Datum>) =>
    write((f) => ({
      ...f,
      data: f.data.map((x) => (idOf(x) === idOf(d) ? { ...x, ...change } : x)),
      // What is saved no more tells nothing apart.
      by: change.keep === false || change.field === "" ? f.by.filter((x) => x !== idOf(d)) : f.by,
    }));
  const first = rows.slice(0, SHOWN).map((r) => {
    const v = valueAt(r, d.path);
    const kept = to ? asColumn(v, to.type) : v;
    return { text: show(t, kept === undefined ? v : kept, locale), bad: kept === undefined };
  });
  return (
    <li className={to ? "" : "off"}>
      <div className="connection-datum">
        {into ? (
          <span>{name}</span>
        ) : (
          <label className="auto-many-item">
            <input
              type="checkbox"
              checked={d.keep}
              aria-label={t("connections.data.keep", { name })}
              onChange={(e) => set({ keep: e.target.checked })}
            />
            <span>{name}</span>
          </label>
        )}
        {!isMoment(d) && (
          <span className="muted small connection-sample">
            {first
              .filter((x) => x.text)
              .map((x, i) => (
                <span key={i} className={x.bad ? "connection-bad" : ""}>
                  {x.bad ? `${x.text} (${t("connections.data.bad")})` : x.text}
                </span>
              ))}
          </span>
        )}
      </div>
      {into ? (
        <select
          className="input"
          aria-label={t("connections.data.column", { name })}
          value={d.field}
          onChange={(e) => set({ field: e.target.value })}
        >
          <option value="">{t("connections.data.no")}</option>
          {d.field && !to && <option value={d.field}>{t("connections.data.lost")}</option>}
          {takes(into).map((f) => (
            <option key={f.key} value={f.key}>
              {f.name}
            </option>
          ))}
        </select>
      ) : (
        d.keep && (
          <div className="connection-column">
            <input
              className="input"
              aria-label={t("connections.data.column", { name })}
              value={d.name}
              maxLength={MAX_NAME}
              onChange={(e) => set({ name: e.target.value })}
            />
            {!isMoment(d) && (
              <select
                className="input"
                aria-label={t("connections.data.kind", { name })}
                value={d.kind}
                onChange={(e) => set({ kind: e.target.value as Kind })}
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`db.col.kinds.${k}`)}
                  </option>
                ))}
              </select>
            )}
          </div>
        )
      )}
    </li>
  );
}

/** «Cada cuánto», and what it will do, in a sentence. */
function Often({ form, host, table }: { form: Form; host: string; table: string }) {
  const t = useStore((s) => s.t);
  const when = ruleWords(t, { every: form.every, at: form.at, day: form.day });
  return (
    <>
      <div className="connection-field">
        <span>{t("connections.every")}</span>
        <div className="connection-often">
          <fieldset className="segmented" aria-label={t("connections.every")}>
            {(["hour", "day", "week"] as const).map((e) => (
              <button
                key={e}
                type="button"
                aria-pressed={form.every === e}
                className={form.every === e ? "on" : ""}
                // Every hour it is on the hour: its time is not asked for.
                onClick={() =>
                  write((f) => ({ ...f, every: e, ...(e === "hour" ? { at: "07:00" } : {}) }))
                }
              >
                {t(`auto.choice.schedule.every.${e}`)}
              </button>
            ))}
          </fieldset>
          {form.every === "week" && (
            <select
              className="input auto-width"
              aria-label={t("auto.param.schedule.day")}
              value={form.day}
              onChange={(e) => write((f) => ({ ...f, day: e.target.value as Form["day"] }))}
            >
              {DAYS.map((d, i) => (
                <option key={d} value={d}>
                  {t(`flows.day.${(i + 1) % 7}`)}
                </option>
              ))}
            </select>
          )}
          {form.every !== "hour" && (
            <input
              className="input auto-width"
              type="time"
              aria-label={t("connections.at")}
              value={form.at}
              onChange={(e) => write((f) => ({ ...f, at: e.target.value }))}
            />
          )}
        </div>
      </div>
      <p className="connection-says">
        {t("connections.says", {
          host,
          table,
          when: when.charAt(0).toLowerCase() + when.slice(1),
        })}
      </p>
    </>
  );
}
const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
