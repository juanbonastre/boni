/**
 * «Lo que Boni recoge solo» (Ajustes → Privacidad, docs/datos.md §6.5): each series with how much of it there is, on or
 * off, who sees it and how long its points are kept, and deleting a stretch, which waits thirty days in the trash. Only a
 * phone records where he is: it is turned on there, and turned off from anywhere.
 */
import { useEffect, useState } from "react";
import type { AccessLevel, Reached } from "../core/agent.ts";
import { deviceZone, fromLocalInput, localInput } from "../core/clock.ts";
import { localeOf, moment } from "../core/format.ts";
import {
  daysLeft,
  keepChoices,
  parseRecorded,
  type Recorded,
  type RecordedSeries,
  readLater,
  withSeries,
} from "../core/observations.ts";
import { host, type RecorderState } from "../host.ts";
import { agentApi, errorText, toast, useStore } from "../store.ts";
import { AccessList } from "./AccessList.tsx";
import { bytes } from "./Dash.tsx";
import { Disclosure } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

const EMPTY: Recorded = parseRecorded(null);
/** The series of the phone's places: the only one there is a recorder of. */
const LOCATION = "location";
const HOUR = 3_600_000;

export function RecordedSection({
  access,
  limit,
  reread,
}: {
  access: ReadonlyMap<string, Reached[]> | null;
  limit: (id: string, actor: string, level: AccessLevel | null) => void;
  /** What the assistants reach follows what the models see of a series. */
  reread: () => void;
}) {
  const t = useStore((s) => s.t);
  const here = useStore((s) => s.settings.device);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.recorded()));
  const [phone, setPhone] = useState<RecorderState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front: from the phone's permissions, or stopped meanwhile by another device.
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void agentApi.recorded().then(
        (r) => live && setValue(r),
        () => undefined,
      );
    };
    const readPhone = () => {
      if (document.visibilityState === "visible")
        void host.recorder?.state().then(
          (s) => live && setPhone(s),
          () => undefined,
        );
    };
    const both = () => {
      read();
      readPhone();
    };
    readPhone();
    document.addEventListener("visibilitychange", both);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", both);
    };
  }, []);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  // A server from before this has nothing to say of it.
  if (!value) return null;
  const put = (s: RecordedSeries) => setValue((r) => withSeries(r ?? EMPTY, s));
  /** Does it and shows the series as it is left; why not, said. */
  const change = async (f: () => Promise<RecordedSeries>): Promise<boolean> => {
    setBusy(true);
    try {
      put(await f());
      return true;
    } catch (e) {
      toast(readLater(e) ? t("obs.later") : errorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const turn = async (id: string, on: boolean) => {
    if (!on) {
      // The phone that records stops first, also with no network: the server is told next, or it is said that it was not.
      if (phone?.on) setPhone((await host.recorder?.set(false).catch(() => null)) ?? phone);
      await change(() => agentApi.setSeries(id, { on: false }));
      return;
    }
    const now = await host.recorder?.set(true).catch(() => null);
    if (!now) return;
    setPhone(now);
    if (now.allowed === "no") return;
    if (!(await change(() => agentApi.recordHere(id))))
      setPhone((await host.recorder?.set(false).catch(() => null)) ?? now);
  };
  const { series, known } = value;
  const canStart = !!host.recorder && known.includes(LOCATION);
  const missing = canStart && !series.some((s) => s.id === LOCATION);
  /** The server has it on and this phone, the one that did it, does not (its session was closed with no network). */
  const stopped = (s: RecordedSeries) =>
    s.on && canStart && s.id === LOCATION && s.device === here && phone?.on === false;
  const on = series.filter((s) => s.on && !stopped(s));
  return (
    <Disclosure
      title={t("obs.title")}
      summary={on.length ? on.map((s) => nameOf(t, s)).join(", ") : t("obs.none")}
      defaultOpen={missing}
    >
      {series.map((s) => (
        <Series
          key={s.id}
          s={s}
          busy={busy}
          canStart={canStart && s.id === LOCATION}
          stopped={stopped(s)}
          elsewhere={s.device !== here}
          turn={(to) => void turn(s.id, to)}
          change={change}
          actors={access?.get(`series:${s.id}`) ?? []}
          limit={(actor, level) => limit(`series:${s.id}`, actor, level)}
          reread={reread}
        />
      ))}
      {missing && (
        <Switch
          name={t("obs.series.location")}
          help={t("obs.location.help")}
          on={false}
          disabled={busy}
          turn={(to) => void turn(LOCATION, to)}
        />
      )}
      {!series.length && !canStart && <p className="muted small setting-note">{t("obs.start")}</p>}
      {phone && phone.allowed !== "always" && (phone.on || phone.allowed === "no") && (
        <div className="setting">
          <div className="setting-label">
            <span role="status">{t(`obs.phone.${phone.allowed}`)}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn" onClick={() => host.recorder?.openPermissions()}>
              {t("obs.phone.open")}
            </button>
          </div>
        </div>
      )}
    </Disclosure>
  );
}

const nameOf = (t: (k: string) => string, s: RecordedSeries) =>
  s.id === LOCATION ? t("obs.series.location") : s.name;

/** A thing this device does by itself, on or off, with what it is. */
export function Switch(p: {
  name: string;
  help: string;
  on: boolean;
  disabled: boolean;
  turn: (on: boolean) => void;
}) {
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{p.name}</span>
        <span className="muted small">{p.help}</span>
      </div>
      <div className="setting-control">
        <input
          type="checkbox"
          className="switch"
          aria-label={p.name}
          checked={p.on}
          disabled={p.disabled}
          onChange={(e) => p.turn(e.target.checked)}
        />
      </div>
    </div>
  );
}

function Series({
  s,
  busy,
  canStart,
  stopped,
  elsewhere,
  turn,
  change,
  actors,
  limit,
  reread,
}: {
  s: RecordedSeries;
  busy: boolean;
  /** Whether this device can record it. */
  canStart: boolean;
  /** It is this device's to record, and it no longer does. */
  stopped: boolean;
  /** Another device's. */
  elsewhere: boolean;
  turn: (on: boolean) => void;
  change: (f: () => Promise<RecordedSeries>) => Promise<boolean>;
  actors: readonly Reached[];
  limit: (actor: string, level: AccessLevel | null) => void;
  reread: () => void;
}) {
  const t = useStore((x) => x.t);
  const lang = useStore((x) => x.settings.language);
  const locale = localeOf(lang);
  const name = nameOf(t, s);
  const nf = new Intl.NumberFormat(locale);
  /** Keeping less deletes points for good: asked before it is done. */
  const [keep, setKeep] = useState<number | null>(null);
  const less = keep !== null && (s.keepMonths === null || keep < s.keepMonths);
  const [asked, setAsked] = useState(false);
  const keepLess = async () => {
    if (await change(() => agentApi.setSeries(s.id, { keepMonths: keep }))) setKeep(null);
  };
  const state = stopped
    ? t("obs.stopped")
    : s.on
      ? t("obs.by", { device: s.device })
      : t(canStart ? "obs.off" : "obs.offHere");
  const span =
    s.first === null
      ? ""
      : ` · ${t("obs.since", { when: moment(s.first, locale) })}${
          s.last === null ? "" : ` · ${t("obs.last", { when: moment(s.last, locale) })}`
        }`;
  return (
    <div className="access">
      <Switch
        name={name}
        help={`${state} · ${t("obs.rows", { n: nf.format(s.rows) })}, ${bytes(s.bytes, lang)}${span}`}
        on={s.on && !stopped}
        disabled={busy || (!s.on && !canStart)}
        turn={turn}
      />
      {canStart && s.on && elsewhere && (
        <div className="setting">
          <div className="setting-control">
            <button type="button" className="btn" disabled={busy} onClick={() => turn(true)}>
              {t("obs.here")}
            </button>
          </div>
        </div>
      )}
      <div className="setting">
        <div className="setting-label">
          <span>{t("obs.ai")}</span>
          <span className="muted small">{t(`obs.ai.${s.seen ? "visible" : "restricted"}`)}</span>
        </div>
        <div className="setting-control">
          <select
            className="input auto-width"
            aria-label={`${t("obs.ai")}: ${name}`}
            value={s.seen ? "visible" : "restricted"}
            disabled={busy}
            onChange={(e) =>
              void change(() =>
                agentApi.setSeries(s.id, {
                  ai: e.target.value === "visible" ? "visible" : "restricted",
                }),
              ).then((ok) => ok && reread())
            }
          >
            <option value="visible">{t("ai.level.visible")}</option>
            <option value="restricted">{t("ai.level.restricted")}</option>
          </select>
        </div>
      </div>
      <AccessList
        collection={name}
        seen={s.seen ? "visible" : "restricted"}
        actors={actors}
        choose={limit}
      />
      <div className="setting">
        <div className="setting-label">
          <span>{t("obs.keep")}</span>
          <span className="muted small">{t(less ? "obs.keep.less" : "obs.keep.help")}</span>
        </div>
        <div className="setting-control">
          <select
            className="input auto-width"
            aria-label={`${t("obs.keep")}: ${name}`}
            value={keep ?? s.keepMonths ?? ""}
            disabled={busy}
            onChange={(e) => {
              const to = e.target.value ? Number(e.target.value) : null;
              setAsked(false);
              if (to === s.keepMonths) return setKeep(null);
              if (to !== null && (s.keepMonths === null || to < s.keepMonths)) return setKeep(to);
              setKeep(null);
              void change(() => agentApi.setSeries(s.id, { keepMonths: to }));
            }}
          >
            <option value="">{t("obs.keep.all")}</option>
            {keepChoices(s.keepMonths)
              .toReversed()
              .map((n) => (
                <option key={n} value={n}>
                  {t("obs.keep.months", { n })}
                </option>
              ))}
          </select>
          {less && (
            <Sure
              asked={asked}
              setAsked={setAsked}
              label={t("obs.keep.do")}
              sure={t("trash.purgeSure")}
              onSure={keepLess}
            />
          )}
        </div>
      </div>
      <CutStretch s={s} name={name} busy={busy} change={change} />
      {s.trash.length > 0 && <Deleted s={s} name={name} busy={busy} change={change} />}
    </div>
  );
}

const said = (from: number, to: number, locale: string) =>
  `${moment(from, locale)} – ${moment(to, locale)}`;

function CutStretch({
  s,
  name,
  busy,
  change,
}: {
  s: RecordedSeries;
  name: string;
  busy: boolean;
  change: (f: () => Promise<RecordedSeries>) => Promise<boolean>;
}) {
  const t = useStore((x) => x.t);
  const zone = deviceZone();
  const local = (at: number) => localInput(new Date(at).toISOString(), zone);
  const [ends, setEnds] = useState(() => {
    const now = Date.now();
    return { from: local(now - HOUR), to: local(now) };
  });
  const [from, to] = [ends.from, ends.to].map((x) => Date.parse(fromLocalInput(x, zone) ?? ""));
  const span =
    from !== undefined && to !== undefined && from >= 0 && from < to ? { from, to } : null;
  const [found, setFound] = useState<{
    key: string;
    n: number | null;
    /** The named places with a stay in it; null, a server that does not ask of them. */
    places: { id: string; name: string }[] | null;
  } | null>(null);
  /** Those he ticked of them, to be forgotten with it. */
  const [forget, setForget] = useState<string[]>([]);
  const key = span ? `${span.from}-${span.to}-${s.rows}` : "";
  useEffect(() => {
    if (!span) return;
    let live = true;
    // A date is typed a digit at a time: only what it ends in is asked.
    const wait = setTimeout(() => {
      agentApi.recordedIn(s.id, span.from, span.to).then(
        ({ rows, places }) => {
          if (!live) return;
          setFound({ key, n: rows, places });
          setForget([]);
        },
        () => live && setFound({ key, n: null, places: null }),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [key]);
  const n = found?.key === key ? found.n : undefined;
  const places = found?.key === key && n ? found.places : null;
  const cut = async () => {
    if (!span) return;
    if (
      !(await change(() =>
        agentApi.cutSeries(s.id, span.from, span.to, places ? forget : undefined),
      ))
    )
      return;
    toast(t("obs.cut.done"), {
      label: t("toast.undo"),
      run: () =>
        void change(async () => {
          // The newest of that stretch: the one just made. Gone from the trash, it is said and the series shown as it is.
          const now = (await agentApi.recorded()).series.find((x) => x.id === s.id);
          const last = now?.trash.find((c) => c.from === span.from);
          if (last) return agentApi.restoreCut(last.id);
          toast(t("memory.gone"));
          return now ?? s;
        }),
    });
  };
  const field = (k: "from" | "to") => (
    <label className="field">
      <span className="field-label">{t(`obs.cut.${k}`)}</span>
      <input
        type="datetime-local"
        className="input"
        value={ends[k]}
        disabled={busy}
        onChange={(e) => setEnds({ ...ends, [k]: e.target.value })}
      />
    </label>
  );
  return (
    <Disclosure title={t("obs.cut")} label={`${t("obs.cut")}: ${name}`}>
      <p className="muted small setting-note">{t("obs.cut.help")}</p>
      <div className="obs-cut">
        {field("from")}
        {field("to")}
        <button
          type="button"
          className="btn"
          // What could not be counted can be deleted all the same.
          disabled={busy || !span || n === undefined || n === 0}
          onClick={() => void cut()}
        >
          {t("obs.cut.do")}
        </button>
      </div>
      <p className="muted small setting-note" role="status">
        {!span
          ? t("obs.cut.order")
          : n === undefined
            ? t("obs.cut.counting")
            : n === null
              ? t("obs.cut.uncounted")
              : t(n ? "obs.cut.found" : "obs.cut.nothing", { n })}
      </p>
      {!!places?.length && (
        <fieldset className="obs-cut-places" disabled={busy}>
          <legend className="muted small">{t("obs.cut.places")}</legend>
          {places.map((p) => (
            <label key={p.id} className="situation-device">
              <input
                type="checkbox"
                checked={forget.includes(p.id)}
                onChange={(e) =>
                  setForget(e.target.checked ? [...forget, p.id] : forget.filter((x) => x !== p.id))
                }
              />
              <span>{p.name}</span>
            </label>
          ))}
        </fieldset>
      )}
    </Disclosure>
  );
}

function Deleted({
  s,
  name,
  busy,
  change,
}: {
  s: RecordedSeries;
  name: string;
  busy: boolean;
  change: (f: () => Promise<RecordedSeries>) => Promise<boolean>;
}) {
  const t = useStore((x) => x.t);
  const locale = localeOf(useStore((x) => x.settings.language));
  const [asked, setAsked] = useState<number | null>(null);
  return (
    <Disclosure
      title={t("obs.trash")}
      label={`${t("obs.trash")}: ${name}`}
      summary={String(s.trash.length)}
    >
      {s.trash.map((c) => (
        <div className="setting" key={c.id}>
          <div className="setting-label">
            <span>{said(c.from, c.to, locale)}</span>
            <span className="muted small">{t("obs.trash.left", { n: daysLeft(c.left) })}</span>
          </div>
          <div className="setting-control">
            <button
              type="button"
              className="btn ghost small"
              disabled={busy}
              onClick={() => void change(() => agentApi.restoreCut(c.id))}
            >
              {t("obs.trash.restore")}
            </button>
            <Sure
              asked={asked === c.id}
              setAsked={(on) => setAsked(on ? c.id : null)}
              label={t("trash.purge")}
              sure={t("trash.purgeSure")}
              onSure={async () => void (await change(() => agentApi.purgeCut(c.id)))}
            />
          </div>
        </div>
      ))}
    </Disclosure>
  );
}
