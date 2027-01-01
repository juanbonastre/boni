/**
 * «Consultar una web» in the step's view (docs/internet.md §4): its address, with the day put in it and never an
 * expression; his permission for that address, given only on a personal device (IN-07); «Una fila por cada…», from the
 * lists its last test found; and what it asked and what came back (IN-12). The logic is `automations/web.ts`'s. Nothing a
 * site wrote is painted as a link or as anything but text (IN-09).
 */
import {
  addressFault,
  composeAddress,
  keyOf,
  type ParamValue,
  requiredOf,
  type Step,
  WEB_DAY_FORMS,
  WEB_DAYS,
  WEB_LIMITS,
  WEB_PARAMS,
  type WebDay,
  type WebDayForm,
  webAllowed,
  webDay,
  webHost,
  webParts,
} from "@boni/automations";
import type { WebKeyInfo } from "@boni/entities";
import { X } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { StepTest } from "../automations/client.ts";
import { listName } from "../automations/listName.ts";
import { loadPageLinks } from "../automations/pagePress.ts";
import {
  listWords,
  partsOf,
  type SlotAt,
  type Slots,
  slotsOf,
  withDay,
  withDayAs,
  withoutDay,
} from "../automations/web.ts";
import { amountOf, said } from "../automations/words.ts";
import { today } from "../core/clock.ts";
import type { T } from "../i18n.ts";
import { agentApi, useStore } from "../store.ts";

/** Each time a text of the address is entered: a run of typing in it is one step of Deshacer (AU-68). */
let entered = 0;

/** «Dirección» (IN-02, IN-03): the text as he pastes it, and each day apart, with how it is today under them. */
export function WebAddress({
  t,
  value,
  set,
  label,
  marked,
  locale,
  typing,
}: {
  t: T;
  value: ParamValue | undefined;
  set: (value: ParamValue, typing?: string) => void;
  label: string;
  marked: boolean;
  locale: string;
  typing: (path: string, n: number) => string;
}) {
  const slots = slotsOf(value);
  const [writing, setWriting] = useState(false);
  const run = useRef(0);
  const at = useRef<SlotAt | null>(null);
  const save = (next: Slots, as?: string) => set(partsOf(next) as ParamValue, as);
  const parts = webParts(value ?? []);
  const fault = addressFault(parts);
  // What is wrong is said once he has left it: an address half written is always wrong.
  const wrong = fault && fault !== "none" && !writing ? fault : null;
  const now = today();
  const where = (text: number, el: HTMLInputElement) => {
    at.current = {
      text,
      from: el.selectionStart ?? el.value.length,
      to: el.selectionEnd ?? el.value.length,
    };
  };
  return (
    <div className="auto-web-address">
      {slots.texts.map((text, i) => {
        const day = slots.days[i];
        return (
          <Fragment key={i}>
            <input
              className="input auto-input"
              type="text"
              inputMode="url"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-label={i ? t("auto.web.after", { n: i + 1 }) : label}
              aria-invalid={marked || !!wrong || undefined}
              placeholder={i ? undefined : "https://"}
              maxLength={WEB_LIMITS.address}
              value={text}
              onFocus={() => {
                run.current = ++entered;
                setWriting(true);
              }}
              onBlur={() => setWriting(false)}
              onSelect={(e) => where(i, e.currentTarget)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onChange={(e) => {
                where(i, e.currentTarget);
                save(
                  { ...slots, texts: slots.texts.map((x, j) => (j === i ? e.target.value : x)) },
                  typing(`${WEB_PARAMS.address}.${i}`, run.current),
                );
              }}
            />
            {day && (
              <div className="auto-web-day">
                <select
                  className="input"
                  aria-label={t("auto.web.day")}
                  value={day.day}
                  onChange={(e) => save(withDayAs(slots, i, { day: e.target.value as WebDay }))}
                >
                  {WEB_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {t(`auto.web.day.${d}`)}
                    </option>
                  ))}
                </select>
                <span className="auto-web-form">
                  <select
                    className="input"
                    aria-label={t("auto.web.as")}
                    value={day.as}
                    onChange={(e) =>
                      save(withDayAs(slots, i, { as: e.target.value as WebDayForm }))
                    }
                  >
                    {WEB_DAY_FORMS.map((f) => (
                      <option key={f} value={f}>
                        {webDay(now, day.day, f)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="icon-btn"
                    data-boni-action="automations.edit"
                    aria-label={t("auto.web.dayOff")}
                    title={t("auto.web.dayOff")}
                    onClick={() => {
                      at.current = null;
                      save(withoutDay(slots, i));
                    }}
                  >
                    <X size={14} strokeWidth={1.8} />
                  </button>
                </span>
              </div>
            )}
          </Fragment>
        );
      })}
      <button
        type="button"
        className="btn ghost small auto-web-put"
        data-boni-action="automations.edit"
        // The caret stays where the day goes.
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => {
          const last = slots.texts.length - 1;
          const end = slots.texts[last]?.length ?? 0;
          const had = at.current;
          const place = had && had.text <= last ? had : { text: last, from: end, to: end };
          at.current = null;
          save(withDay(slots, place));
        }}
      >
        {t("auto.web.putDay")}
      </button>
      {wrong && (
        <p className="auto-param-lost" role="status">
          {said(t, "problem", { code: "web.address", detail: { why: wrong } }, locale)}
        </p>
      )}
      {parts && !fault && slots.days.length > 0 && (
        <p className="auto-param-cost">
          {t("auto.web.now", { address: composeAddress(parts, now) })}
        </p>
      )}
    </div>
  );
}

/**
 * «Permiso» (IN-07): off until he turns it on, for the address as it is now. One that may not be asked, or a device that
 * is not his own, cannot turn it on; turning it off is always his.
 */
export function WebPermission({ t, step, set }: { t: T; step: Step; set: (on: boolean) => void }) {
  const own = useStore((s) => s.pageLinks?.knows.includes("web-allow") === true);
  useEffect(() => {
    void loadPageLinks();
  }, []);
  const on = webAllowed(step);
  const able = !addressFault(webParts(step.params[WEB_PARAMS.address] ?? []));
  return (
    <>
      <label className="auto-web-allow">
        <input
          type="checkbox"
          className="auto-toggle"
          checked={on}
          disabled={!on && (!own || !able)}
          onChange={(e) => set(e.target.checked)}
        />
        <span>{t("auto.web.allow")}</span>
      </label>
      {!on && able && (
        <p className="auto-param-cost">
          {t(own ? "auto.web.noKeys" : "mail.error.personal-device-only")}
        </p>
      )}
    </>
  );
}

/** «Clave» (IN-30, IN-35): one he has of the address's site, by its name; the step keeps which, never the key. */
export function WebKeyChoice({
  t,
  step,
  set,
  label,
}: {
  t: T;
  step: Step;
  set: (key: string | null) => void;
  label: string;
}) {
  const [keys, setKeys] = useState<readonly WebKeyInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    agentApi.webs().then(
      (w) => live && setKeys(w.kept?.keys ?? []),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const now = keyOf(step) ?? "";
  const site = webHost(webParts(step.params[WEB_PARAMS.address] ?? []));
  const own = (keys ?? []).filter((k) => k.site === site);
  const lost = keys?.find((k) => k.id === now);
  return (
    <>
      <select
        className="input"
        aria-label={label}
        value={now}
        disabled={!now && !own.length}
        onChange={(e) => set(e.target.value || null)}
      >
        <option value="">{t("auto.web.key.none")}</option>
        {now && !own.some((k) => k.id === now) && (
          <option value={now}>{keys ? (lost?.name ?? t("auto.web.key.gone")) : "…"}</option>
        )}
        {own.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}
          </option>
        ))}
      </select>
      {keys && !own.length && !now && <p className="auto-param-cost">{t("auto.web.key.add")}</p>}
      {lost && site && lost.site !== site && (
        <p className="auto-param-lost" role="status">
          {t("auto.problem.web.key.site", { host: lost.site })}
        </p>
      )}
    </>
  );
}

/** «Una fila por cada…» (IN-09): the lists of its last answer, by where each is, how many it had and its fields. */
export function WebListChoice({
  t,
  value,
  test,
  set,
  label,
  locale,
}: {
  t: T;
  value: ParamValue | undefined;
  test: StepTest | undefined;
  set: (path: string | null) => void;
  label: string;
  locale: string;
}) {
  const lists = test?.web?.lists ?? [];
  const now = typeof value === "string" ? value : "";
  return (
    <select
      className="input"
      aria-label={label}
      value={now}
      onChange={(e) => set(e.target.value || null)}
    >
      <option value="">{t("auto.web.oneRow")}</option>
      {now && !lists.some((l) => l.path === now) && <option value={now}>{listName(t, now)}</option>}
      {lists.map((l) => (
        <option key={l.path} value={l.path}>
          {listWords(t, l, locale)}
        </option>
      ))}
    </select>
  );
}

/** The fields of the list it takes its rows from, by its last test; none when it is not known. */
export const listFields = (step: Step, test: StepTest | undefined): string[] =>
  test?.web?.lists?.find((l) => l.path === step.params[WEB_PARAMS.list])?.fields ?? [];

/** «Campos necesarios» (IN-09): which of them every row must bring. */
export function WebRequired({
  value,
  fields,
  set,
  label,
}: {
  value: ParamValue | undefined;
  fields: readonly string[];
  set: (value: ParamValue) => void;
  label: string;
}) {
  const chosen = requiredOf(value);
  const all = [...new Set([...fields, ...chosen])];
  return (
    <fieldset className="auto-many" aria-label={label}>
      {all.map((f) => (
        <label key={f} className="auto-many-item">
          <input
            type="checkbox"
            checked={chosen.includes(f)}
            onChange={(e) =>
              set(
                all
                  .filter((x) => (x === f ? e.target.checked : chosen.includes(x)))
                  .map((field) => ({ field })),
              )
            }
          />
          <span>{f}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** What it asked and what came back (IN-12), over its rows: in a test and in a run. */
export function WebOut({ test, locale }: { test: StepTest | undefined; locale: string }) {
  const t = useStore((s) => s.t);
  const web = test?.web;
  if (!web?.asked) return null;
  const n = (x: number) => x.toLocaleString(locale);
  const line = [
    ...(web.status === undefined ? [] : [t("auto.web.status", { status: String(web.status) })]),
    ...(web.bytes === undefined ? [] : [amountOf("memoryBytes", web.bytes, locale)]),
    ...(web.page ? [t(`auto.web.page.${web.page}`)] : []),
    ...(web.rows === undefined || web.page ? [] : [t("auto.rows", { n: n(web.rows) })]),
    ...(web.tries > 1 ? [t("auto.web.tries", { n: n(web.tries) })] : []),
  ].join(" · ");
  return (
    <section className="auto-did" aria-label={t("auto.web.asked")}>
      <h4 className="auto-did-title">{t("auto.web.asked")}</h4>
      <p className="auto-web-asked">{web.asked}</p>
      {line && <p className="auto-did-head">{line}</p>}
    </section>
  );
}
