/**
 * Under «Probar una llamada» (docs/llamadas.md §13, D-186): the calls he tried that this phone keeps for a week, to hear
 * each again, say how it went, send its sound to be looked at, and delete it before its time.
 */
import { Play, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { localeOf, moment, number } from "../core/format.ts";
import { CALL_MARKS, type CallMark, type CallTrial, type CallTrialsHost } from "../host.ts";
import { toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { useRead } from "./useRead.ts";

const RATE = 16_000;
/** Why one was not sent, as the phone says it. */
const NOT_SENT: Partial<Record<string, string>> = {
  offline: "error.offline",
  gone: "calls.trials.noSound",
};

/** Plays one at a time; what plays stops as the list goes. */
function usePlayer(of: CallTrialsHost) {
  const t = useStore((s) => s.t);
  const [playing, setPlaying] = useState<string | null>(null);
  const out = useRef<AudioContext | null>(null);
  const stop = () => {
    void out.current?.close().catch(() => undefined);
    out.current = null;
    setPlaying(null);
  };
  useEffect(
    () => () => {
      void out.current?.close().catch(() => undefined);
      out.current = null;
    },
    [],
  );
  const play = async (id: string) => {
    stop();
    // Made in the press itself: later the browser would not let it sound.
    const mine = new AudioContext();
    out.current = mine;
    setPlaying(id);
    const pcm = await of.sound(id).catch(() => null);
    // Another one, or none, was asked for while it came.
    if (out.current !== mine) return;
    if (!pcm?.length) {
      stop();
      return toast(t("calls.trials.noSound"));
    }
    const buffer = mine.createBuffer(1, pcm.length, RATE);
    buffer.getChannelData(0).set(Float32Array.from(pcm, (v) => v / 32768));
    const from = mine.createBufferSource();
    from.buffer = buffer;
    from.connect(mine.destination);
    from.onended = () => out.current === mine && stop();
    from.start();
  };
  return { playing, play, stop };
}

export function CallTrialList({ of }: { of: CallTrialsHost }) {
  const t = useStore((s) => s.t);
  const { value, failed, again } = useRead(of.all);
  const { playing, play, stop } = usePlayer(of);
  const title = useRef<HTMLHeadingElement>(null);
  const [asked, setAsked] = useState(false);
  /** A row that goes takes the focus with it: it is given to the list's name, not lost. */
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (gone) title.current?.focus();
  }, [gone]);
  useEffect(() => {
    // He comes back from a call he tried: it is here now, with his mark.
    const read = () => void (document.visibilityState === "visible" && again());
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, []);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (!value || (!value.length && !gone)) return null;
  /** Does it, and shows what the phone has after, done or not; whether it was. */
  const change = async (what: () => Promise<unknown>) => {
    const done = await what().then(
      // The phone answers `false` for a mark it could not write.
      (r) => r !== false,
      () => false,
    );
    if (!done) toast(t("decisions.failed"));
    await again();
    return done;
  };
  const remove = async (id: string | null) => {
    if (id === null || id === playing) stop();
    if (await change(() => of.remove(id))) setGone((n) => n + 1);
  };
  const send = (id: string) =>
    change(async () => {
      const why = await of.send(id);
      const said = NOT_SENT[why] ?? "calls.trials.notSent";
      toast(t(why === "" ? "calls.trials.sentNow" : said));
    });
  return (
    <section className="devices call-trials" aria-labelledby="call-trials-title">
      <h4 id="call-trials-title" ref={title} tabIndex={-1}>
        {t("calls.trials")}
      </h4>
      <p className="muted small">{t(value.length ? "calls.trials.help" : "calls.trials.none")}</p>
      <ul>
        {value.map((trial) => (
          <Trial
            key={trial.id}
            trial={trial}
            playing={playing === trial.id}
            play={() => (playing === trial.id ? stop() : void play(trial.id))}
            mark={(mark) => void change(() => of.mark(trial.id, mark))}
            send={() => send(trial.id)}
            remove={() => remove(trial.id)}
          />
        ))}
      </ul>
      {value.length > 1 && (
        <Sure
          asked={asked}
          setAsked={setAsked}
          label={t("calls.trials.removeAll")}
          sure={t("calls.trials.sureAll")}
          onSure={() => remove(null)}
        />
      )}
    </section>
  );
}

function Trial(p: {
  trial: CallTrial;
  playing: boolean;
  play: () => void;
  mark: (mark: CallMark | null) => void;
  send: () => Promise<unknown>;
  remove: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language));
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const { trial } = p;
  const when = moment(trial.began, locale);
  const heard = (trial.events ?? []).flatMap((e) => (e.what === "heard" && e.text ? [e.text] : []));
  const waits = (trial.replies ?? []).map((r) => r.rest + r.read + r.voice);
  const wait = waits.reduce((sum, ms) => sum + ms, 0) / Math.max(1, waits.length);
  const name = (what: string) => `${what}: ${when}`;
  return (
    <li className="call-trial">
      <div className="call-trial-when">
        <span>{when}</span>
        <Sure
          asked={asked}
          setAsked={setAsked}
          label={t("calls.trials.remove")}
          sure={t("calls.trials.sure")}
          icon={<Trash2 size={16} />}
          of={when}
          onSure={p.remove}
        />
      </div>
      <span className="muted small">
        {[
          t("calls.trials.lasts", { n: Math.round(trial.ms / 1000) }),
          waits.length > 0 && t("calls.trials.wait", { n: number(wait / 1000, 1, locale) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="small call-trial-heard">
        {heard.length
          ? t("calls.trials.heard", {
              text: heard.map((text) => t("calls.trials.said", { text })).join(" "),
            })
          : t("calls.trials.heardNothing")}
      </span>
      <div className="call-trial-does">
        <fieldset className="segmented" aria-label={name(t("calls.trials.how"))}>
          {CALL_MARKS.map((m) => (
            <button
              key={m}
              type="button"
              className={trial.mark === m ? "on" : ""}
              aria-pressed={trial.mark === m}
              onClick={() => p.mark(trial.mark === m ? null : m)}
            >
              {t(`calls.trials.mark.${m}`)}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className="icon-btn"
          title={t(p.playing ? "calls.trials.stop" : "calls.trials.play")}
          aria-label={name(t(p.playing ? "calls.trials.stop" : "calls.trials.play"))}
          onClick={p.play}
        >
          {p.playing ? <Square size={16} /> : <Play size={16} />}
        </button>
        {trial.sent ? (
          <span className="muted small">{t("calls.trials.sent")}</span>
        ) : (
          <button
            type="button"
            className="btn ghost small"
            aria-label={name(t("calls.trials.send"))}
            aria-busy={sending}
            onClick={() => {
              if (sending) return;
              setSending(true);
              void p.send().finally(() => setSending(false));
            }}
          >
            {t("calls.trials.send")}
          </button>
        )}
      </div>
    </li>
  );
}
