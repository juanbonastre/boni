/** Dictating in Boni's bar (docs/conversacion.md §3.7, D-124): its microphone, and the line over the box while the
 * recogniser has to be downloaded or something is missing. Only where the host turns speech into words. */
import { Mic, Square, X } from "lucide-react";
import { useEffect } from "react";
import { clockOf } from "../core/voice.ts";
import { host } from "../host.ts";
import { sayInDraft, useStore } from "../store.ts";
import {
  againVoice,
  awayVoice,
  dictationOf,
  getVoice,
  leaveVoice,
  startVoice,
  stopVoice,
  useVoice,
  wordsMissing,
} from "../voice.ts";

/** The box keeps the focus, and the phone its keyboard, as with the bar's other buttons. */
const keepFocus = (e: React.PointerEvent) => e.preventDefault();

/** Whether what he says is being written in the bar of the open conversation. */
export function useDictating() {
  const place = useStore((s) => s.conversationId);
  return useVoice((s) => dictationOf(s, place)) !== "off";
}

/** The button: it opens the microphone, and closes it; meanwhile, how long it has been and how loud he is heard. */
export function Microphone() {
  const t = useStore((s) => s.t);
  const place = useStore((s) => s.conversationId);
  const phase = useVoice((s) => dictationOf(s, place));
  const level = useVoice((s) => s.level);
  const since = useVoice((s) => s.since);
  // Another conversation's bar is another box; the one he was writing in, just made, is the same.
  useEffect(() => {
    if (useVoice.getState().place !== place) awayVoice();
  }, [place]);
  useEffect(() => awayVoice, []);
  if (!host.voice) return null;
  const start = () => {
    const { user } = useStore.getState().settings;
    void startVoice(place, (to, said) => {
      // Signed out while the last words came: they are nobody else's.
      if (useStore.getState().settings.user === user) sayInDraft(to, said);
    });
  };
  if (phase === "ending")
    return (
      <span className="chat-mic-time" role="status">
        {t("voice.ending")}
      </span>
    );
  const on = phase !== "off";
  const name = t(on ? "voice.stop" : "voice.start");
  return (
    <>
      {phase === "listening" && (
        <span className="chat-mic-time">{clockOf(Date.now() - since)}</span>
      )}
      <button
        type="button"
        className={`icon-btn chat-mic${on ? " on" : ""}`}
        style={on ? ({ "--heard": level.toFixed(2) } as React.CSSProperties) : undefined}
        onPointerDown={keepFocus}
        onClick={on ? stopVoice : start}
        aria-pressed={on}
        title={name}
        aria-label={name}
      >
        {on ? (
          <Square size={12} strokeWidth={2.4} fill="currentColor" />
        ) : (
          <Mic size={16} strokeWidth={1.8} />
        )}
      </button>
    </>
  );
}

/** Over the box, in one line: the download, how it goes, or what is missing and its way out. */
export function DictationLine() {
  const t = useStore((s) => s.t);
  const place = useStore((s) => s.conversationId);
  const { phase, problem: other, bytes, percent } = useVoice();
  const missing = useVoice((s) => wordsMissing(s, place));
  const offered = !missing && (phase === "offer" || phase === "getting");
  const problem = missing ? "words" : other;
  if (!offered && !problem) return null;
  return (
    <div className="chat-about chat-voice">
      <span className="chat-chip-text">
        {offered && t("voice.size", { size: Math.round(bytes / 1e6) })}
        {offered && problem && " · "}
        {problem && <span role="alert">{t(`voice.problem.${problem}`)}</span>}
      </span>
      {offered && phase === "getting" && (
        <span
          className="chat-chip-word"
          role="progressbar"
          aria-label={t("voice.get")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          {percent === 100 ? t("voice.preparing") : `${percent} %`}
        </span>
      )}
      {offered && phase === "offer" && (
        <button type="button" className="link-btn" onClick={() => void getVoice()}>
          {t(problem ? "load.again" : "voice.get")}
        </button>
      )}
      {missing && (
        <button type="button" className="link-btn" onClick={againVoice}>
          {t("load.again")}
        </button>
      )}
      {problem === "denied" && host.recorder && (
        <button type="button" className="link-btn" onClick={() => host.recorder?.openPermissions()}>
          {t("voice.permission")}
        </button>
      )}
      <button
        type="button"
        className="chat-chip-x"
        onPointerDown={keepFocus}
        onClick={() => leaveVoice(place)}
        title={t("voice.close")}
        aria-label={t("voice.close")}
      >
        <X size={12} strokeWidth={2} />
      </button>
    </div>
  );
}
