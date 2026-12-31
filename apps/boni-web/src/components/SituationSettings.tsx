/**
 * Ajustes › «Situaciones» (docs/situaciones.md §4, D-127, D-179): what he does, by the name he gives it («En el coche»),
 * and what tells Boni that it begins and ends: its signs (SituationForm.tsx), or his own hand, which wins over them
 * («Empezar», «Acabar», «No es así»). Which Bluetooth device it is stays on that phone (`host.signs`), and so does where
 * the phone is (`host.places`); the server has the name, whether it goes on, and since when. Below, «Sitios».
 */
import { useEffect, useRef, useState } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import { ApiError } from "../core/api.ts";
import { nextAt } from "../core/clock.ts";
import { localeOf, moment } from "../core/format.ts";
import { failedOf } from "../core/notLoaded.ts";
import type {
  NamedPlace,
  SituationSent,
  SituationSign,
  Situations,
  SituationView,
} from "../core/situations.ts";
import { type BluetoothSigns, host, type PlacesState } from "../host.ts";
import type { T } from "../i18n.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed, whyNotLoaded } from "./LoadFailed.tsx";
import { type OnPhone, SituationForm, useCalendarNames } from "./SituationForm.tsx";
import { PlaceList } from "./SituationPlaces.tsx";
import { Sure } from "./Sure.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

const REFUSED = ["taken", "full", "personal-device-only"] as const;

export function SituationSettings() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.situations()));
  const [places, setPlaces] = useState<NamedPlace[] | null>(null);
  const [phone, setPhone] = useState<Phone>({ bluetooth: null, places: null });
  const calendars = useCalendarNames(!!value?.some((s) => s.signs.some((x) => x.kind === "event")));
  /** The one being written: an id, or "" for a new one. */
  const [open, setOpen] = useState<string | null>(null);
  /** The one whose form closed last: the focus goes back to what opened it. */
  const [last, setLast] = useState<string | null>(null);
  /** What was changed from here, counted as it is asked and as it is done: a read from before that is old. */
  const changes = useRef(0);
  /** What goes on may have changed meanwhile; what was seen stays if this does not get there. */
  const look = () => {
    const mine = changes.current;
    void agentApi.situations().then(
      (s) => mine === changes.current && setValue(s),
      () => undefined,
    );
  };
  const lookPlaces = () => void agentApi.places().then(setPlaces, () => undefined);
  const close = () => {
    setLast(open);
    setOpen(null);
  };
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front: the permission or the Bluetooth may have changed meanwhile.
    const read = (e?: Event) => {
      if (document.visibilityState !== "visible") return;
      if (e) look();
      void host.signs?.state().then(
        (bluetooth) => live && setPhone((p) => ({ ...p, bluetooth })),
        () => undefined,
      );
      void host.places?.state().then(
        (at) => live && setPhone((p) => ({ ...p, places: at })),
        () => undefined,
      );
    };
    read();
    lookPlaces();
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  useEffect(() => {
    // One that ends at its hour is seen to end.
    const left = Math.min(...(value ?? []).map((s) => (s.on && s.until) || Infinity)) - Date.now();
    if (left <= 0 || left > 2 ** 31 - 2000) return;
    const timer = setTimeout(look, left + 2000);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    // A place that this phone was to look at and does not (it was signed out since): from now on it does.
    const { places: at } = host;
    const looked = phone.places?.signs;
    // While one is being written, the phone is told as it is saved.
    if (!at || !looked || open !== null) return;
    const lost = (value ?? []).flatMap((s) =>
      s.signs.flatMap((x) =>
        x.kind === "place" && x.here && x.place && !looked.includes(x.id)
          ? [{ id: x.id, place: x.place }]
          : [],
      ),
    );
    if (!lost.length) return;
    void Promise.all(lost.map((x) => at.watch(x.id, x.place))).then(
      (all) => {
        const now = all.at(-1);
        // Refused, it would be asked again for ever.
        if (now && lost.every((x) => now.signs.includes(x.id)))
          setPhone((p) => ({ ...p, places: now }));
      },
      () => undefined,
    );
  }, [value, phone.places, open]);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return null;

  /** Shown as the server has them after; what it refuses is said, and null given. */
  const ask = async (asked: Promise<Situations>) => {
    changes.current++;
    try {
      const got = await asked;
      setValue(got.situations);
      void loadPageLinks();
      return got;
    } catch (e) {
      // Deleted meanwhile from another device: shown as they are now.
      const lost = e instanceof ApiError && e.status === 404;
      if (lost) void again();
      const known = e instanceof ApiError && REFUSED.find((c) => c === e.code);
      const why = failedOf(e);
      toast(
        known || lost
          ? t(`situations.${known || "gone"}`)
          : why.why === "error"
            ? t("decisions.failed")
            : whyNotLoaded(t, why),
      );
      return null;
    } finally {
      changes.current++;
    }
  };
  /** What this phone does for its signs is told to it only once the server has them; each is where it was sent. */
  const save = async (of: SituationView | null, what: SituationSent, onPhone: OnPhone[]) => {
    const got = await ask(of ? agentApi.changeSituation(of.id, what) : agentApi.addSituation(what));
    const s = got?.situations.find((x) => x.id === (of?.id ?? got.made));
    if (!s) return;
    const left = (of?.signs ?? []).filter((x) => !s.signs.some((y) => y.id === x.id));
    if (!(await tellPhone(s.signs, onPhone, left))) toast(t("decisions.failed"));
    // Whether a place is used by one of them has changed.
    lookPlaces();
    close();
  };
  /** False: the phone did not take something of it. */
  const tellPhone = async (signs: SituationSign[], onPhone: OnPhone[], left: SituationSign[]) => {
    try {
      let { bluetooth, places: at } = phone;
      for (const [i, x] of signs.entries()) {
        const { devices, place } = onPhone[i] ?? {};
        if (devices && host.signs) bluetooth = await host.signs.choose(x.id, devices);
        if (place && host.places) {
          // Android asks him now, if it has not yet.
          await host.places.ready();
          at = await host.places.watch(x.id, place);
        }
      }
      for (const x of left) {
        if (x.kind === "bluetooth" && x.here && host.signs)
          bluetooth = await host.signs.choose(x.id, []);
        if (x.kind === "place" && x.here && host.places) at = await host.places.watch(x.id, null);
      }
      setPhone({ bluetooth, places: at });
      return true;
    } catch {
      return false;
    }
  };
  const remove = async (s: SituationView) => {
    if (!(await ask(agentApi.removeSituation(s.id)))) return;
    lookPlaces();
    await tellPhone([], [], s.signs);
  };
  const form = (of: SituationView | null) => (
    <SituationForm
      key={of?.id ?? ""}
      of={of}
      places={places ?? []}
      setPlaces={setPlaces}
      save={(what, onPhone) => save(of, what, onPhone)}
      close={close}
    />
  );
  return (
    <>
      <p className="muted small setting-note">{t("situations.help")}</p>
      {value.map((s) =>
        open === s.id ? (
          form(s)
        ) : (
          <Situation
            key={s.id}
            s={s}
            phone={phone}
            calendars={calendars}
            back={last === s.id}
            change={() => setOpen(s.id)}
            say={async (now) => !!(await ask(agentApi.changeSituation(s.id, { now })))}
            remove={() => remove(s)}
          />
        ),
      )}
      {open === "" ? (
        form(null)
      ) : (
        <button
          type="button"
          className="btn situation-new"
          // biome-ignore lint/a11y/noAutofocus: back from its own form
          autoFocus={last === ""}
          onClick={() => setOpen("")}
        >
          {t("situations.new")}
        </button>
      )}
      {places && <PlaceList places={places} set={setPlaces} again={lookPlaces} forgotten={look} />}
    </>
  );
}

/** How this phone stands with what it notices; null, on a computer or not known yet. */
interface Phone {
  bluetooth: BluetoothSigns | null;
  places: PlacesState | null;
}

function Situation(p: {
  s: SituationView;
  phone: Phone;
  calendars: Record<string, string> | null;
  /** Its form has just closed. */
  back: boolean;
  change: () => void;
  /** Whether the server took it. */
  say: (now: { on: boolean; until?: number }) => Promise<boolean>;
  remove: () => Promise<void>;
}) {
  const { s, phone } = p;
  const t = useStore((x) => x.t);
  const lang = useStore((x) => x.settings.language);
  const [asked, setAsked] = useState(false);
  const [starting, setStarting] = useState(false);
  /** Its beginning was left or told: the focus goes back to its button. */
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const signs = s.signs.map((x) => ({
    id: x.id,
    on: x.on,
    is: signWords(t, x, phone, p.calendars),
    lacks: signLacks(t, x, phone),
  }));
  /** With one sign alone, what stops it from being told is all there is to say of how it goes. */
  const lost = signs.length === 1 && !!signs[0]?.lacks && s.by !== "hand";
  /** What the phone does not let Boni see. */
  const denied = s.signs.some(
    (x) =>
      (x.kind === "bluetooth" && x.here && phone.bluetooth?.allowed === false) ||
      (x.kind === "place" && x.here && !!phone.places && phone.places.allowed !== "always"),
  );
  const at = (ms: number) => moment(ms, localeOf(lang));
  const now = nowWords(t, s, at);
  const say = async (what: { on: boolean; until?: number }) => {
    setBusy(true);
    const done = await p.say(what);
    setBusy(false);
    if (!done) return;
    setStarting(false);
    setTold(true);
  };
  return (
    <section className="situation" aria-label={s.name}>
      <div className="setting">
        <div className="setting-label">
          <span>{s.name}</span>
          {!signs.length && <span className="muted small">{t("situations.byHand")}</span>}
          {signs.length > 1 && (
            <span className="muted small">
              {t(s.every ? "situations.needs.every" : "situations.needs.any")}
            </span>
          )}
          {signs.map((x) => (
            <span key={x.id} className={x.lacks ? "small bank-ends" : "muted small"}>
              {[
                x.is,
                x.lacks ??
                  (signs.length > 1 &&
                    t(
                      x.on === null
                        ? "situations.sign.unknown"
                        : x.on
                          ? "situations.sign.on"
                          : "situations.sign.off",
                    )),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ))}
          {!lost && (
            <span className="muted small" role="status">
              {now}
            </span>
          )}
          {s.restless && (
            <span className="small bank-ends" role="status">
              {t("situations.restless")}
            </span>
          )}
          {s.starts.length > 0 && (
            <span className="muted small" role={asked ? "status" : undefined}>
              {t(asked ? "situations.starts.lost" : "situations.starts.these", {
                names: s.starts.map((x) => `«${x}»`).join(", "),
              })}
            </span>
          )}
        </div>
        <div className="setting-control with-gap">
          {denied && (
            <button type="button" className="btn" onClick={() => host.recorder?.openPermissions()}>
              {t("phoneNotices.allow")}
            </button>
          )}
          {!starting && (
            <button
              // Another button once it goes on: what was pressed twice does not end what it began.
              key={s.on ? "end" : "start"}
              type="button"
              className="btn"
              // biome-ignore lint/a11y/noAutofocus: back from what it opened
              autoFocus={told}
              // Once: later, he may be writing elsewhere as it changes.
              onFocus={() => setTold(false)}
              disabled={busy}
              onClick={() => (s.on ? void say({ on: false }) : setStarting(true))}
            >
              {t(
                !s.on
                  ? "situations.start"
                  : s.by === "sign"
                    ? "situations.notSo"
                    : "situations.end",
              )}
            </button>
          )}
          <button
            type="button"
            className="btn"
            // biome-ignore lint/a11y/noAutofocus: back from its own form
            autoFocus={p.back}
            onClick={p.change}
          >
            {t("situations.change")}
          </button>
          <Sure
            asked={asked}
            setAsked={setAsked}
            label={t("situations.remove")}
            sure={t("situations.remove.sure")}
            of={s.name}
            onSure={p.remove}
          />
        </div>
      </div>
      {starting && (
        <Start
          busy={busy}
          begin={(until) => void say({ on: true, ...(until ? { until } : {}) })}
          close={() => {
            setStarting(false);
            setTold(true);
          }}
        />
      )}
    </section>
  );
}

/** What a sign is, in words. */
function signWords(
  t: T,
  x: SituationSign,
  phone: Phone,
  calendars: Record<string, string> | null,
): string {
  if (x.kind === "bluetooth") {
    if (!x.here) return t("situations.told", { device: x.device });
    const names = phone.bluetooth?.names[x.id];
    return names?.length ? t("situations.joins", { names: names.join(", ") }) : "";
  }
  if (x.kind === "place") {
    const name = x.place?.name ?? t("places.forgotten");
    return x.here
      ? t("situations.at", { name })
      : `${t("situations.at.other", { name })} · ${t("situations.told", { device: x.device })}`;
  }
  if (x.kind === "event") {
    const names = x.calendars.map((c) =>
      calendars ? (calendars[c] ?? t("situations.event.goneCalendar")) : "…",
    );
    const said = t(`situations.event.${x.lasts}`, { names: names.join(", ") });
    return x.title ? `${said}, ${t("situations.event.with", { title: x.title })}` : said;
  }
  if (x.kind === "hours")
    return t("situations.hours", {
      days: x.days.map((d) => t(`auto.choice.situation.days.${d}`).toLowerCase()).join(", "),
      from: x.from,
      to: x.to,
    });
  return t("situations.kind.other");
}

/** What stops a sign from being told, first of all; null, nothing that is known. */
function signLacks(t: T, x: SituationSign, phone: Phone): string | null {
  if (x.kind !== "bluetooth" && x.kind !== "place") return null;
  if (!x.here) return x.reached ? null : t("situations.unreached", { device: x.device });
  if (x.kind === "bluetooth") {
    if (!phone.bluetooth) return null;
    if (!phone.bluetooth.allowed) return t("situations.denied");
    return phone.bluetooth.names[x.id]?.length ? null : t("situations.noDevice");
  }
  if (!x.place) return t("places.forgotten.help");
  const allowed = phone.places?.allowed ?? "always";
  return allowed === "always" ? null : t(`places.phone.${allowed}`);
}

/** Whether it goes on, since when, and who says so. */
function nowWords(t: T, s: SituationView, at: (ms: number) => string): string {
  if (s.on === null) return t("situations.unknown");
  const bluetooth = s.signs.length === 1 && s.signs[0]?.kind === "bluetooth";
  if (s.waits) return t(bluetooth ? "situations.off.waits" : "situations.off.waits.signs");
  if (s.since === null) return t(s.on ? "situations.on.plain" : "situations.off.plain");
  const when = at(s.since);
  if (!s.on) return t("situations.off", { when });
  if (s.by !== "hand") return t(bluetooth ? "situations.on" : "situations.on.signs", { when });
  return s.until === null
    ? t("situations.on.hand", { when })
    : t("situations.on.until", { when, until: at(s.until) });
}

const UNTIL = ["open", "hour", "at"] as const;
/** «Empezar»: until when, before it begins. */
function Start(p: { busy: boolean; begin: (until: number | null) => void; close: () => void }) {
  const t = useStore((s) => s.t);
  const [until, setUntil] = useState<(typeof UNTIL)[number]>("open");
  const [time, setTime] = useState("");
  return (
    <form
      className="situation-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (p.busy || (until === "at" && !time)) return;
        p.begin(
          until === "open" ? null : until === "hour" ? Date.now() + 60 * 60_000 : nextAt(time),
        );
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        p.close();
      }}
    >
      <label>
        <span>{t("situations.start.until")}</span>
        <select
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened it gives its place to it
          autoFocus
          value={until}
          onChange={(e) => setUntil(UNTIL.find((x) => x === e.target.value) ?? "open")}
        >
          {UNTIL.map((x) => (
            <option key={x} value={x}>
              {t(`situations.start.${x}`)}
            </option>
          ))}
        </select>
      </label>
      {until === "at" && (
        <label>
          <span>{t("situations.start.time")}</span>
          <input
            type="time"
            className="input"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      )}
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button
          type="submit"
          className="btn primary"
          disabled={p.busy || (until === "at" && !time)}
        >
          {t("situations.start")}
        </button>
      </div>
    </form>
  );
}
