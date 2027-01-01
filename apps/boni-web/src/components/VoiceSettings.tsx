/**
 * Ajustes › Voz (docs/conversacion.md §3.7, D-187): which model hears him on this device and in which of Boni's voices
 * it answers, of those that are free and work here. Each comes when he asks for it and says what it weighs; a voice can be
 * heard before it is chosen. Dictating, talking with Boni and its calls all go by it. There with no network too.
 */
import { Play, Square, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { earsAbout, earsTitle } from "../core/voiceModels.ts";
import {
  host,
  type SpeechHost,
  type VoiceFiles,
  type VoiceGot,
  type VoiceModel,
  type VoiceModels,
} from "../host.ts";
import { toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { usePlayer } from "./usePlayer.ts";
import { useRead } from "./useRead.ts";

/** Boni's voices come together, in one download. */
const VOICES = "voices";

/** One that comes, and how much of it has. */
interface Coming {
  id: string;
  percent: number;
}
interface Bringing {
  /** The one that was asked for here: one at a time. */
  mine: Coming | null;
  /** The one that the app says is coming, in each list: the box where he writes asked for it, or another window. */
  seen: { ears: Coming | null; voices: Coming | null };
  /** Why the last one did not come. */
  failed: { id: string; why: Exclude<VoiceGot, "ready" | "cancelled"> } | null;
}
/** It goes on with Ajustes closed, and is found so when it is opened again. */
const useBringing = create<Bringing>(() => ({
  mine: null,
  seen: { ears: null, voices: null },
  failed: null,
}));
const comingOf = (s: Bringing) => s.mine ?? s.seen.ears ?? s.seen.voices;
const percentOf = (have: number, bytes: number) =>
  Math.min(100, Math.floor((have / Math.max(bytes, 1)) * 100));
const seenOf = (id: string, it: VoiceFiles | undefined): Coming | null =>
  it?.coming ? { id, percent: percentOf(it.have, it.bytes) } : null;

type Get = (progress: (have: number, bytes: number) => void) => Promise<VoiceGot>;
async function bring(id: string, get: Get) {
  const set = useBringing.setState;
  if (comingOf(useBringing.getState())) return;
  set({ mine: { id, percent: 0 }, failed: null });
  const got = await get((have, bytes) =>
    set({ mine: { id, percent: percentOf(have, bytes) } }),
  ).catch((): VoiceGot => "error");
  set({ mine: null, failed: got === "ready" || got === "cancelled" ? null : { id, why: got } });
}

/** What the device has, read again as a download ends, as he comes back to Boni, and each second while one comes. */
function useDevice<V>(
  read: () => Promise<V>,
  list: keyof Bringing["seen"],
  seen: (v: V) => Coming | null,
) {
  const of = useRead(read);
  const { value } = of;
  const bringing = useBringing((s) => s.mine?.id);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) void of.again();
    first.current = false;
  }, [bringing]);
  useEffect(() => {
    const look = () => void (document.visibilityState === "visible" && of.again());
    document.addEventListener("visibilitychange", look);
    // Of two windows side by side, neither was ever hidden.
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);
  const tell = (it: Coming | null) =>
    useBringing.setState((s) => ({ seen: { ...s.seen, [list]: it } }));
  useEffect(() => {
    const now = value === undefined ? null : seen(value);
    tell(now);
    if (!now) return;
    const timer = setTimeout(() => void of.again(), 1000);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => () => tell(null), []);
  return of;
}

/** A control that goes takes the focus with it: it is given to the list's name, not lost. */
function useFocusKept(title: RefObject<HTMLElement | null>, when: unknown) {
  const first = useRef(true);
  useEffect(() => {
    const on = document.activeElement;
    // On nothing, or on the window it is in, which takes what nobody has.
    if (!first.current && on?.contains(title.current)) title.current?.focus();
    first.current = false;
  }, [when]);
}

export function VoiceSettings() {
  const { voice, speech } = host;
  return (
    <>
      {voice?.models && <Ears models={voice.models} />}
      {speech?.speakers && <Voices speech={speech} speakers={speech.speakers} />}
    </>
  );
}

/** «Descargar», and while it comes how much has and «Parar»: the same button, which keeps the focus. */
function Download(p: { id: string; name: string; get: Get; cancel: () => void }) {
  const t = useStore((s) => s.t);
  const coming = useBringing(comingOf);
  const mine = coming?.id === p.id;
  const percent = coming?.percent ?? 0;
  const word = t(mine ? "voices.stop" : "voice.get");
  return (
    <>
      {mine && (
        <span
          role="progressbar"
          aria-label={`${t("voice.get")}: ${p.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          {percent === 100 ? t("voice.preparing") : `${percent} %`}
        </span>
      )}
      <button
        type="button"
        className="btn small"
        aria-label={`${word}: ${p.name}`}
        disabled={coming !== null && !mine}
        onClick={() => (mine ? p.cancel() : void bring(p.id, p.get))}
      >
        {word}
      </button>
    </>
  );
}

function Failed({ id }: { id: string }) {
  const t = useStore((s) => s.t);
  const failed = useBringing((s) => s.failed);
  if (failed?.id !== id) return null;
  return (
    <span className="small voice-failed" role="alert">
      {t(`voice.problem.${failed.why}`)}
    </span>
  );
}

const mb = (bytes: number) => Math.round(bytes / 1e6);

function Ears({ models }: { models: VoiceModels }) {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useDevice(models.all, "ears", (all) => {
    const it = all.find((m) => m.coming);
    return seenOf(it?.id ?? "", it);
  });
  const title = useRef<HTMLHeadingElement>(null);
  const [gone, setGone] = useState(0);
  const coming = useBringing((s) => comingOf(s) !== null);
  useFocusKept(title, `${gone} ${coming}`);
  const change = async (what: Promise<boolean>) => {
    if (!(await what.catch(() => false))) toast(t("decisions.failed"));
    await again();
  };
  return (
    <section className="devices voice-choice" aria-labelledby="voice-ears">
      <h4 id="voice-ears" ref={title} tabIndex={-1}>
        {t("voices.ears")}
      </h4>
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : (
        <div role="radiogroup" aria-labelledby="voice-ears">
          {value?.map((m) => (
            <Ear
              key={m.id}
              m={m}
              get={(progress) => models.get(m.id, progress)}
              cancel={() => models.cancel(m.id)}
              use={() => {
                setValue((all) => all?.map((x) => ({ ...x, used: x.id === m.id })));
                void change(models.use(m.id));
              }}
              remove={async () => {
                await change(models.remove(m.id));
                setGone((n) => n + 1);
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Ear(p: {
  m: VoiceModel;
  get: Get;
  cancel: () => void;
  use: () => void;
  remove: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const [asked, setAsked] = useState(false);
  const coming = useBringing((s) => comingOf(s)?.id === p.m.id);
  const { m } = p;
  const name = earsTitle(m.id);
  const about = earsAbout(m.id);
  return (
    <div className="setting">
      <label className="voice-pick">
        <input
          type="radio"
          name="voice-ears"
          checked={m.used && m.ready}
          disabled={!m.ready}
          onChange={p.use}
        />
        <span className="setting-label">
          <span>{name}</span>
          <span className="muted small">
            {[about && t(`voices.about.${about}`), t("voices.size", { size: mb(m.bytes) })]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <Failed id={m.id} />
        </span>
      </label>
      <div className="setting-control with-gap">
        {!m.ready && <Download id={m.id} name={name} get={p.get} cancel={p.cancel} />}
        {/* What takes room and is not in use: one here, or half of one. */}
        {!(m.used && m.ready) && m.have > 0 && !coming && (
          <Sure
            asked={asked}
            setAsked={setAsked}
            label={t("voices.remove")}
            sure={t("voices.sure")}
            icon={<Trash2 size={16} />}
            of={name}
            onSure={p.remove}
          />
        )}
      </div>
    </div>
  );
}

function Voices({
  speech,
  speakers,
}: {
  speech: SpeechHost;
  speakers: NonNullable<SpeechHost["speakers"]>;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { value, setValue, failed, again } = useDevice(
    async (): Promise<{ pack: VoiceFiles; used: number; of: number }> => {
      const [pack, its] = await Promise.all([speech.state(), speakers.state()]);
      return { pack, ...its };
    },
    "voices",
    (v) => seenOf(VOICES, v.pack),
  );
  const { playing, coming, play, stop } = usePlayer<number>();
  const title = useRef<HTMLHeadingElement>(null);
  useFocusKept(title, value?.pack.ready);
  const use = async (used: number) => {
    setValue((v) => v && { ...v, used });
    await speakers.use(used).catch(() => toast(t("decisions.failed")));
    await again();
  };
  const hear = async (n: number) => {
    const how = await play(n, () =>
      speech.speak(t("voices.sample"), lang === "en" ? "en" : "es", n),
    );
    if (how === "none") toast(t("voices.mute"));
  };
  return (
    <section className="devices voice-choice" aria-labelledby="voice-voices">
      <h4 id="voice-voices" ref={title} tabIndex={-1}>
        {t("voices.voices")}
      </h4>
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : !value ? null : !value.pack.ready ? (
        <div className="setting">
          <div className="setting-label">
            <span>{t("voices.all", { n: value.of })}</span>
            <span className="muted small">{t("voices.size", { size: mb(value.pack.bytes) })}</span>
            <Failed id={VOICES} />
          </div>
          <div className="setting-control with-gap">
            <Download
              id={VOICES}
              name={t("voices.voices")}
              get={(progress) => speech.get(progress)}
              cancel={() => speech.cancel()}
            />
          </div>
        </div>
      ) : (
        <div role="radiogroup" aria-labelledby="voice-voices">
          {Array.from({ length: value.of }, (_, n) => {
            const name = t("voices.voice", { n: n + 1 });
            const on = playing === n;
            const word = t(
              !on ? "calls.trials.play" : coming ? "voice.preparing" : "calls.trials.stop",
            );
            return (
              <div key={name} className="setting">
                <label className="voice-pick">
                  <input
                    type="radio"
                    name="voice-voices"
                    checked={value.used === n}
                    onChange={() => void use(n)}
                  />
                  <span>{name}</span>
                </label>
                <button
                  type="button"
                  className="icon-btn"
                  aria-busy={on && coming}
                  title={word}
                  aria-label={`${word}: ${name}`}
                  onClick={() => (on ? stop() : void hear(n))}
                >
                  {on ? <Square size={14} /> : <Play size={16} />}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
