/**
 * Whether Boni may interrupt him, as Ajustes shows it (docs/situaciones.md §5, D-171): in «Avisos», his word for now («No
 * me interrumpas», «Ahora sí») and «Lo que no sonó», with why; and in each situation, what sounds while it lasts. The
 * server decides; in «Privacidad», whether the chat knows what he is doing (D-180). Nothing of this is shown with one that has no situations, nor on a device that is not his alone.
 */
import { useEffect, useRef, useState } from "react";
import {
  type Intention,
  type IntentionChange,
  type MissedNotice,
  WHILE_CALLS,
  WHILE_NOTICES,
} from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { localeOf, moment } from "../core/format.ts";
import type { SituationView } from "../core/situations.ts";
import type { T } from "../i18n.ts";
import { agentApi, navigate, openSettings, useStore } from "../store.ts";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Switch } from "./Switch.tsx";
import { UntilForm } from "./UntilForm.tsx";
import { useKept } from "./useKept.ts";

const refused = (e: unknown, code: string) => e instanceof ApiError && e.code === code;

/**
 * As the server has it, and a change of one thing of it; null, there is nothing to show here. Read again when he comes
 * back to Boni, where what did not sound may be more, or another device have changed it; `before`, as that is about to be.
 */
export function useIntention(before: () => void = () => {}) {
  const t = useStore((s) => s.t);
  const kept = useKept<Intention | null, IntentionChange>(
    (change) =>
      agentApi.intention(change).catch((e) => {
        if (!change && refused(e, "personal-device-only")) return null;
        throw e;
      }),
    (e) => (e instanceof ApiError && e.status === 404 ? t("situations.gone") : null),
  );
  const read = useRef(() => {});
  read.current = () => {
    before();
    void kept.again();
  };
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && read.current();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  return { ...kept, read };
}

/** How many of what did not sound are shown before he asks for the rest. */
const SHOWN = 10;

/** At the top of Ajustes › Avisos. */
export function InterruptSettings() {
  const here = useStore((s) => s.pageLinks?.knows.includes("situations") === true);
  return here ? <Interrupt /> : null;
}

function Interrupt() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const clear = useRef<HTMLButtonElement>(null);
  const { value, failed, again, change, read } = useIntention(() => {
    // It may end the word whose button he is on: the one that takes its place takes the focus, and otherwise none does.
    const on = clear.current !== null && document.activeElement === clear.current;
    setBack(on ? (value?.now?.mode ?? null) : null);
  });
  const [asking, setAsking] = useState<"quiet" | "open" | null>(null);
  /** What he said or took back last, or the form he left: the focus goes to the button in its place, refused too. */
  const [back, setBack] = useState<"quiet" | "open" | null>(null);
  const [all, setAll] = useState(false);
  const until = value?.now?.until ?? null;
  useEffect(() => {
    if (!until) return;
    // His word is seen to end at its hour, also when this device's clock goes before the server's.
    const look = () => {
      if (document.visibilityState === "visible") read.current();
      timer = setTimeout(look, 30_000);
    };
    let timer = setTimeout(look, Math.max(until - Date.now(), 0) + 1000);
    return () => clearTimeout(timer);
  }, [until, read]);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return null;
  const { now, missed } = value;
  const at = (ms: number) => moment(ms, localeOf(lang));
  const say = (next: Intention["now"]) => {
    setAsking(null);
    setBack((next ?? now)?.mode ?? null);
    void change({ now: next }, { ...value, now: next });
  };
  const shown = all ? missed : missed.slice(0, SHOWN);
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("interrupt.title")}</span>
          <span className="muted small" role="status">
            {now ? t(`interrupt.is.${now.mode}`, { until: at(now.until) }) : t("interrupt.help")}
          </span>
        </div>
        {!asking && (
          <div className="setting-control with-gap">
            {now ? (
              <button
                ref={clear}
                type="button"
                className="btn"
                // biome-ignore lint/a11y/noAutofocus: in the place of the form that he sent
                autoFocus={back !== null}
                onClick={() => say(null)}
              >
                {t("interrupt.clear")}
              </button>
            ) : (
              (["quiet", "open"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="btn"
                  // biome-ignore lint/a11y/noAutofocus: back from what it opened
                  autoFocus={back === mode}
                  onClick={() => setAsking(mode)}
                >
                  {t(`interrupt.${mode}`)}
                </button>
              ))
            )}
          </div>
        )}
      </div>
      {asking && (
        <UntilForm
          of={["hour", "at"]}
          label={t(`interrupt.until.${asking}`)}
          go={t(`interrupt.${asking}`)}
          busy={false}
          begin={(end) => end && say({ mode: asking, until: end })}
          close={() => {
            setBack(asking);
            setAsking(null);
          }}
        />
      )}
      <section className="missed" aria-label={t("missed.title")}>
        <h4>{t("missed.title")}</h4>
        <p className="muted small setting-note">
          {t(missed.length ? "missed.help" : "missed.none")}
        </p>
        {shown.map((m) => (
          <Missed key={m.id} m={m} at={at} />
        ))}
        {shown.length < missed.length && (
          <button type="button" className="btn" onClick={() => setAll(true)}>
            {t("missed.all", { n: missed.length })}
          </button>
        )}
      </section>
    </>
  );
}

function Missed({ m, at }: { m: MissedNotice; at: (ms: number) => string }) {
  const t = useStore((s) => s.t);
  const { about } = m;
  return (
    <div className="setting">
      <div className="setting-label">
        <span>
          {m.what === "notice"
            ? m.text
            : m.text
              ? t("missed.call", { name: m.text })
              : t("missed.call.plain")}
        </span>
        <span className="muted small">{missedWords(t, m, at)}</span>
      </div>
      {about && (
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            onClick={() => navigate(`run:${about.automation}:${about.run}`)}
          >
            {t("missed.see")}
          </button>
        </div>
      )}
    </div>
  );
}

const WHY = [
  ...(["now", "hours", "event", "off", "unreached", "late", "over", "outside"] as const),
  ...(["another", "gap", "day", "silent", "in-call", "no-microphone", "no-voices"] as const),
  ...(["no-screen", "many"] as const),
] as const;
const LEFT = ["came", "silent", "notice", "moot", "no"] as const;
/** When, why it did not sound, and what became of it. One of a server that knows more than this app says only the rest. */
function missedWords(t: T, m: MissedNotice, at: (ms: number) => string): string {
  const { why } = m;
  const code = WHY.find((x) => x === why?.by);
  const because = !why
    ? t("missed.why.forgotten")
    : why.by === "situation"
      ? t("missed.why.situation", { name: why.name })
      : code
        ? t(`missed.why.${code}`)
        : "";
  const left =
    m.what === "call" && m.how === "later"
      ? t("missed.how.willCall")
      : m.until
        ? t(m.what === "call" ? "missed.how.noticeWaits" : "missed.how.waits", {
            until: at(m.until),
          })
        : t(`missed.how.${LEFT.find((x) => x === m.how) ?? "no"}`);
  return [`${at(m.at)}.`, because, left].filter(Boolean).join(" ");
}

/** «Mientras dura»: what sounds while this situation goes on, under it in Ajustes › Situaciones. */
export function WhileItLasts(p: { of: SituationView; intention: ReturnType<typeof useIntention> }) {
  const t = useStore((s) => s.t);
  const { value, failed, again, change } = p.intention;
  const { id, name } = p.of;
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (!value) return null;
  const rule = value.rules[id] ?? {};
  const row = <K extends "calls" | "notices">(
    key: K,
    of: readonly NonNullable<(typeof rule)[K]>[],
  ) => (
    <label className="while-row">
      <span>{t(`while.${key}`)}</span>
      <select
        className="input auto-width"
        aria-label={t(`while.${key}.of`, { name })}
        value={rule[key] ?? ""}
        onChange={(e) => {
          const set = of.find((x) => x === e.target.value) ?? null;
          const { [key]: _, ...rest } = rule;
          const is = set ? { ...rest, [key]: set } : rest;
          const what = { situation: id, rule: { [key]: set } } as IntentionChange;
          void change(what, { ...value, rules: { ...value.rules, [id]: is } });
        }}
      >
        <option value="">{t("while.always")}</option>
        {of.map((x) => (
          <option key={x} value={x}>
            {t(`while.${key}.${x}`)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="while">
      <span className="muted small">{t("while.title")}</span>
      <div className="while-rows">
        {row("calls", WHILE_CALLS)}
        {row("notices", WHILE_NOTICES)}
      </div>
      {(rule.calls || rule.notices) && (
        <button type="button" className="link-btn" onClick={() => openSettings(true, "notices")}>
          {t("while.see")}
        </button>
      )}
    </div>
  );
}

/** In Ajustes › Privacidad: whether the model of the chat is told what he is doing, closed until he opens it. */
export function ChatKnows() {
  const here = useStore((s) => s.pageLinks?.knows.includes("situations") === true);
  return here ? <ChatKnowsSwitch /> : null;
}
function ChatKnowsSwitch() {
  const t = useStore((s) => s.t);
  const { value, failed, again, change } = useIntention();
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (!value) return null;
  return (
    <div className="access">
      <Switch
        name={t("situations.chat")}
        help={t("situations.chat.help")}
        on={value.chat}
        disabled={false}
        turn={(chat) => void change({ chat }, { ...value, chat })}
      />
    </div>
  );
}
