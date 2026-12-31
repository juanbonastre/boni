/**
 * One of his situations being written (Ajustes › «Situaciones», docs/situaciones.md §4, D-179): its name and its signs,
 * none, one or some, and with some, whether one is enough. What a phone notices (a Bluetooth device, a place) is added on
 * that phone; an event of a calendar and the hours, anywhere; any of them is taken away anywhere.
 */
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deviceZone } from "../core/clock.ts";
import {
  EVENT_LASTS,
  type EventSign,
  type HoursSign,
  type NamedPlace,
  type SignSent,
  type SituationSent,
  type SituationSign,
  type SituationView,
} from "../core/situations.ts";
import { type BluetoothDevice, type BluetoothSigns, host } from "../host.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { NewPlace } from "./SituationPlaces.tsx";
import { useRead } from "./useRead.ts";

const NAME_MOST = 60;
const TITLE_MOST = 100;
const CALENDARS_MOST = 50;
const SIGNS_MOST = 5;
const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
type Kind = "bluetooth" | "place" | "event" | "hours";

/** A sign as it is being written: `was`, the one that is there already, kept as it is unless it is changed. */
type Draft = { key: string; was?: SituationSign } & (
  | {
      kind: "bluetooth";
      /** This phone's: only here are its devices chosen. */
      here: boolean;
      /** Those chosen, by the ids of the list that was looked at last; null, not looked at. */
      chosen: string[] | null;
    }
  | { kind: "place"; place: string }
  | EventSign
  | HoursSign
  | { kind: "other" }
);

/** What is left to do on this phone once the server has the signs, each by its place among them. */
export interface OnPhone {
  devices?: string[];
  place?: NamedPlace;
}

const draftOf = (was: SituationSign): Draft => {
  const is = { key: was.id, was };
  switch (was.kind) {
    case "bluetooth":
      return { ...is, kind: was.kind, here: was.here, chosen: null };
    case "place":
      return { ...is, kind: was.kind, place: was.place?.id ?? "" };
    case "event":
      return {
        ...is,
        kind: was.kind,
        calendars: was.calendars,
        title: was.title,
        lasts: was.lasts,
      };
    case "hours":
      return { ...is, kind: was.kind, days: was.days, from: was.from, to: was.to };
    default:
      return { ...is, kind: "other" };
  }
};
const born = (kind: Kind, key: string): Draft => {
  if (kind === "bluetooth") return { key, kind, here: true, chosen: null };
  if (kind === "place") return { key, kind, place: "" };
  if (kind === "event") return { key, kind, calendars: [], title: "", lasts: "timed" };
  return { key, kind, days: DAYS.slice(0, 5), from: "09:00", to: "14:00" };
};
const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));
/** Whether it says still what the server has: sent by its id alone, it goes on as it was. */
function unchanged(d: Draft): boolean {
  const w = d.was;
  if (!w) return false;
  if (d.kind === "event" && w.kind === "event")
    return (
      same(d.calendars, w.calendars) && d.title.trim() === w.title.trim() && d.lasts === w.lasts
    );
  if (d.kind === "hours" && w.kind === "hours")
    return same(d.days, w.days) && d.from === w.from && d.to === w.to;
  return true;
}
function sentOf(d: Draft): SignSent {
  if (d.was && unchanged(d)) return { id: d.was.id };
  if (d.kind === "event") {
    const title = d.title.trim();
    return { kind: d.kind, calendars: d.calendars, lasts: d.lasts, ...(title ? { title } : {}) };
  }
  if (d.kind === "hours") return { kind: d.kind, days: d.days, from: d.from, to: d.to };
  if (d.kind === "place") return { kind: d.kind, place: d.place };
  return { kind: "bluetooth" };
}
function whole(d: Draft): boolean {
  if (d.kind === "bluetooth") return d.chosen ? d.chosen.length > 0 : !!d.was;
  if (d.kind === "place") return !!d.was || !!d.place;
  if (d.kind === "event") return d.calendars.length > 0;
  return d.kind !== "hours" || (d.days.length > 0 && !!d.from && !!d.to);
}

export function SituationForm(p: {
  of: SituationView | null;
  places: NamedPlace[];
  setPlaces: (places: NamedPlace[]) => void;
  save: (what: SituationSent, phone: OnPhone[]) => Promise<void>;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [name, setName] = useState(p.of?.name ?? "");
  const [signs, setSigns] = useState<Draft[]>(() => (p.of?.signs ?? []).map(draftOf));
  const [every, setEvery] = useState(p.of?.every ?? false);
  const [busy, setBusy] = useState(false);
  const made = useRef(0);
  const add = useRef<HTMLSelectElement | null>(null);
  const kinds: Kind[] = [
    // One of this phone's is enough: it is of as many devices as he chooses.
    ...(host.signs && !signs.some((d) => d.kind === "bluetooth" && d.here)
      ? (["bluetooth"] as const)
      : []),
    ...(host.places ? (["place"] as const) : []),
    "event",
    "hours",
  ];
  const ready = !!name.trim() && !busy && signs.every(whole);
  const put = (key: string, next: Draft) =>
    setSigns((all) => all.map((d) => (d.key === key ? next : d)));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    await p.save(
      { name: name.trim(), signs: signs.map(sentOf), every: every && signs.length > 1 },
      signs.map((d) => {
        if (d.kind === "bluetooth" && d.chosen) return { devices: d.chosen };
        const place = d.kind === "place" && !d.was && p.places.find((x) => x.id === d.place);
        return place ? { place } : {};
      }),
    );
    setBusy(false);
  };
  return (
    <form
      className="situation-form"
      onSubmit={(e) => void submit(e)}
      // Esc leaves the form, as «Cancelar»; the next one closes Ajustes.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        p.close();
      }}
    >
      <label>
        <span>{t("situations.name")}</span>
        <input
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened the form gives its place to it
          autoFocus
          value={name}
          maxLength={NAME_MOST}
          placeholder={t("situations.name.example")}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {!signs.length && <p className="muted small">{t("situations.byHand.help")}</p>}
      {signs.map((d) => (
        <fieldset key={d.key} className="situation-sign">
          <legend className="sr-only">{t(`situations.kind.${d.kind}`)}</legend>
          <div className="situation-sign-head">
            <span>{t(`situations.kind.${d.kind}`)}</span>
            <button
              type="button"
              className="icon-btn"
              aria-label={t("situations.sign.remove", { sign: t(`situations.kind.${d.kind}`) })}
              title={t("situations.sign.remove", { sign: t(`situations.kind.${d.kind}`) })}
              onClick={() => {
                setSigns((all) => all.filter((x) => x.key !== d.key));
                add.current?.focus();
              }}
            >
              <X size={16} />
            </button>
          </div>
          {d.kind === "bluetooth" && (
            <Devices d={d} set={(chosen) => put(d.key, { ...d, chosen })} />
          )}
          {d.kind === "place" && (
            <PlaceOf
              d={d}
              places={p.places}
              setPlaces={p.setPlaces}
              set={(place) => put(d.key, { ...d, place })}
            />
          )}
          {d.kind === "event" && <EventOf d={d} set={(x) => put(d.key, { ...d, ...x })} />}
          {d.kind === "hours" && <HoursOf d={d} set={(x) => put(d.key, { ...d, ...x })} />}
        </fieldset>
      ))}
      {signs.length > 1 && (
        <label>
          <span>{t("situations.needs")}</span>
          <select
            className="input"
            value={every ? "every" : "any"}
            onChange={(e) => setEvery(e.target.value === "every")}
          >
            <option value="any">{t("situations.needs.any")}</option>
            <option value="every">{t("situations.needs.every")}</option>
          </select>
        </label>
      )}
      {signs.length < SIGNS_MOST && (
        <label>
          <span>{t(signs.length ? "situations.sign.more" : "situations.sign.add")}</span>
          <select
            ref={add}
            className="input"
            value=""
            onChange={(e) => {
              const kind = kinds.find((k) => k === e.target.value);
              if (kind) setSigns((all) => [...all, born(kind, `n${++made.current}`)]);
            }}
          >
            <option value="">{t("situations.sign.choose")}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {t(`situations.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!host.signs && <p className="muted small">{t("situations.phone.help")}</p>}
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button type="submit" className="btn primary" disabled={!ready}>
          {t(p.of ? "situations.save" : "situations.create")}
        </button>
      </div>
    </form>
  );
}

/** The paired devices whose joining begins it: looked at only when he asks, which is when Android asks him. */
function Devices(p: {
  d: Extract<Draft, { kind: "bluetooth" }>;
  set: (chosen: string[] | null) => void;
}) {
  const t = useStore((s) => s.t);
  const [list, setList] = useState<(BluetoothSigns & { paired: BluetoothDevice[] }) | null>(null);
  const { was } = p.d;
  if (!p.d.here)
    return (
      <p className="muted small">
        {t("situations.told", { device: was && "device" in was ? was.device : "" })}
      </p>
    );
  const look = async () => {
    const got = await host.signs?.paired(was?.id ?? null).catch(() => null);
    if (!got) return toast(t("decisions.failed"));
    setList(got);
    const seen = got.allowed && got.on && got.paired.length > 0;
    p.set(seen ? got.paired.filter((d) => d.mine).map((d) => d.id) : null);
  };
  const lacks =
    list &&
    (!list.allowed
      ? "situations.denied"
      : !list.on
        ? "situations.dark"
        : !list.paired.length
          ? "situations.none"
          : null);
  if (!list || lacks || !p.d.chosen)
    return (
      <>
        <p className="muted small" role={lacks ? "status" : undefined}>
          {t(lacks ?? "situations.sign.help")}
        </p>
        {lacks === "situations.denied" && (
          <button type="button" className="btn" onClick={() => host.recorder?.openPermissions()}>
            {t("phoneNotices.allow")}
          </button>
        )}
        <button type="button" className="btn" onClick={() => void look()}>
          {t(lacks ? "situations.again" : "situations.choose")}
        </button>
      </>
    );
  const { chosen } = p.d;
  return list.paired.map((d) => (
    <Tick
      key={d.id}
      name={d.name}
      on={chosen.includes(d.id)}
      set={(on) => p.set(on ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))}
    />
  ));
}

function PlaceOf(p: {
  d: Extract<Draft, { kind: "place" }>;
  places: NamedPlace[];
  setPlaces: (places: NamedPlace[]) => void;
  set: (place: string) => void;
}) {
  const t = useStore((s) => s.t);
  const { was } = p.d;
  // One that is there already stays of its place: another is another sign.
  if (was?.kind === "place")
    return (
      <p className="muted small">
        {`${was.place?.name ?? t("places.forgotten")} · ${t("situations.told", { device: was.device })}`}
      </p>
    );
  return (
    <>
      {p.places.length > 0 && (
        <select
          className="input"
          aria-label={t("places.which")}
          value={p.d.place}
          onChange={(e) => p.set(e.target.value)}
        >
          {!p.d.place && <option value="">{t("places.which")}</option>}
          {p.places.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      )}
      <p className="muted small">{t("places.sign.help")}</p>
      <NewPlace
        made={(all) => {
          p.setPlaces(all.places);
          if (all.made) p.set(all.made);
        }}
      />
    </>
  );
}

function EventOf(p: {
  d: Extract<Draft, { kind: "event" }>;
  set: (change: Partial<EventSign>) => void;
}) {
  const t = useStore((s) => s.t);
  const { d } = p;
  const { value, failed, again } = useRead(() => agentApi.calendars(deviceZone()));
  // One he has no more is still ticked, for him to take it off.
  const gone = d.calendars.filter((id) => value && !value.some((c) => c.id === id));
  const tick = (id: string, name: string) => (
    <Tick
      key={id}
      name={name}
      on={d.calendars.includes(id)}
      disabled={d.calendars.length >= CALENDARS_MOST && !d.calendars.includes(id)}
      set={(on) =>
        p.set({ calendars: on ? [...d.calendars, id] : d.calendars.filter((x) => x !== id) })
      }
    />
  );
  return (
    <>
      {!value && (
        <p className="muted small" role="status">
          {t(failed ? "situations.event.unread" : "obs.cut.counting")}
        </p>
      )}
      {failed && !value && (
        <button type="button" className="btn" onClick={() => void again()}>
          {t("situations.again")}
        </button>
      )}
      {value?.map((c) => tick(c.id, c.name))}
      {gone.map((id) => tick(id, t("situations.event.goneCalendar")))}
      {value?.length === 0 && <p className="muted small">{t("situations.event.none")}</p>}
      <label>
        <span>{t("situations.event.title")}</span>
        <input
          className="input"
          value={d.title}
          maxLength={TITLE_MOST}
          placeholder={t("situations.event.title.any")}
          onChange={(e) => p.set({ title: e.target.value })}
        />
      </label>
      <label>
        <span>{t("situations.event.lasts")}</span>
        <select
          className="input"
          value={d.lasts}
          onChange={(e) =>
            p.set({ lasts: EVENT_LASTS.find((x) => x === e.target.value) ?? "both" })
          }
        >
          {EVENT_LASTS.map((x) => (
            <option key={x} value={x}>
              {t(`situations.event.lasts.${x}`)}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">{t("situations.event.noCall")}</p>
    </>
  );
}

function HoursOf(p: {
  d: Extract<Draft, { kind: "hours" }>;
  set: (change: Partial<HoursSign>) => void;
}) {
  const t = useStore((s) => s.t);
  const { d } = p;
  const time = (k: "from" | "to") => (
    <label>
      <span>{t(`situations.hours.${k}`)}</span>
      <input
        type="time"
        className="input"
        value={d[k]}
        onChange={(e) => p.set({ [k]: e.target.value })}
      />
    </label>
  );
  return (
    <>
      <fieldset className="choices" aria-label={t("free.weekdays")}>
        {DAYS.map((day) => {
          const on = d.days.includes(day);
          const said = t(`auto.choice.situation.days.${day}`);
          return (
            <button
              key={day}
              type="button"
              className={`choice${on ? " on" : ""}`}
              aria-pressed={on}
              aria-label={said}
              onClick={() =>
                p.set({ days: DAYS.filter((x) => (x === day ? !on : d.days.includes(x))) })
              }
            >
              {said.slice(0, 3)}
            </button>
          );
        })}
      </fieldset>
      <div className="situation-hours">
        {time("from")}
        {time("to")}
      </div>
      {!!d.from && !!d.to && d.to <= d.from && (
        <p className="muted small">{t("situations.hours.next")}</p>
      )}
    </>
  );
}

function Tick(p: { name: string; on: boolean; disabled?: boolean; set: (on: boolean) => void }) {
  return (
    <label className="situation-device">
      <input
        type="checkbox"
        checked={p.on}
        disabled={p.disabled}
        onChange={(e) => p.set(e.target.checked)}
      />
      <span>{p.name}</span>
    </label>
  );
}

/** The calendars by their names, read once for the signs that look at them; null while they are not known. */
export function useCalendarNames(wanted: boolean): Record<string, string> | null {
  const [names, setNames] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!wanted || names) return;
    let live = true;
    void agentApi.calendars(deviceZone()).then(
      (all) => live && setNames(Object.fromEntries(all.map((c) => [c.id, c.name]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return names;
}
