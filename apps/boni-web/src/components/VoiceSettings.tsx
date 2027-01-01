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

interface Bringing {
  /** The one that is coming: one at a time. */
  id: string | null;
  percent: number;
  /** Why the last one did not come. */
  failed: { id: string; why: Exclude<VoiceGot, "ready" | "cancelled"> } | null;
}
/** It goes on with Ajustes closed, and is found so when it is opened again. */
const useBringing = create<Bringing>(() => ({ id: null, percent: 0, failed: null }));

type Get = (progress: (have: number, bytes: number) => void) => Promise<VoiceGot>;
async function bring(id: string, get: Get) {
  const set = useBringing.setState;
  if (useBringing.getState().id !== null) return;
  set({ id, percent: 0, failed: null });
  const got = await get((have, bytes) =>
    set({ percent: Math.min(100, Math.floor((have / Math.max(bytes, 1)) * 100)) }),
  ).catch((): VoiceGot => "error");
  set({ id: null, failed: got === "ready" || got === "cancelled" ? null : { id, why: got } });
}

/** What the device has, read again as a download ends and as he comes back to Boni. */
function useDevice<V>(read: () => Promise<V>) {
  const of = useRead(read);
  const bringing = useBringing((s) => s.id);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) void of.again();
    first.current = false;
  }, [bringing]);
  useEffect(() => {
    const look = () => void (document.visibilityState === "visible" && of.again());
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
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
      {voice?.models && <Ears models={voice.models} cancel={() => voice.cancel()} />}
      {speech?.speakers && <Voices speech={speech} speakers={speech.speakers} />}
    </>
  );
}

/** «Descargar», and while it comes how much has and «Parar»: the same button, which keeps the focus. */
function Download(p: { id: string; name: string; get: Get; cancel: () => void }) {
  const t = useStore((s) => s.t);
  const { id, percent } = useBringing();
  const mine = id === p.id;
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
        disabled={id !== null && !mine}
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

function Ears({ models, cancel }: { models: VoiceModels; cancel: () => void }) {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useDevice(models.all);
  const title = useRef<HTMLHeadingElement>(null);
  const [gone, setGone] = useState(0);
  const bringing = useBringing((s) => s.id);
  useFocusKept(title, `${gone} ${bringing === null}`);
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
              cancel={cancel}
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
  const coming = useBringing((s) => s.id === p.m.id);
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
        {!m.used && m.have > 0 && !coming && (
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
