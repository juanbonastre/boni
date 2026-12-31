/** Dictating in Boni's bar (docs/conversacion.md §3.7, D-124): its microphone, and the line over the box while the
 * recogniser has to be downloaded or something is missing. Only where the host turns speech into words. */
import { AudioLines, Mic, Square, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { clockOf } from "../core/voice.ts";
import { host } from "../host.ts";
import { type ChatEntry, sayInDraft, useStore } from "../store.ts";
import { hush, sayAnswer, startTalk, useTalk, woken } from "../talk.ts";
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

/** The phone opened Boni because it heard «Oye Boni», or by its own way to the assistant: they talk. */
export function useWoken() {
  useEffect(() => {
    if (!host.wake) return;
    void woken();
    return host.onEvent((e) => {
      if (e.type === "navigate" && e.screen === "chat") void woken();
    });
  }, []);
}

/** «Hablar», where the send button is while the box is empty: he talks and Boni answers aloud, until he ends it. */
export function TalkButton() {
  const t = useStore((s) => s.t);
  return (
    <button
      type="button"
      className="chat-send"
      onPointerDown={keepFocus}
      onClick={() => startTalk(useStore.getState().conversationId)}
      title={t("talk.start")}
      aria-label={t("talk.start")}
    >
      <AudioLines size={16} strokeWidth={2} />
    </button>
  );
}

/** While they talk: whose turn it is, said to who does not see it too; and over Boni's voice, «Callar». */
function TalkLine() {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  const opening = useVoice((s) => s.phase === "opening");
  const { speaking, mute } = useTalk();
  const now = opening ? "opening" : speaking ? "speaking" : busy ? "thinking" : "listening";
  return (
    <div className="chat-about chat-voice">
      <span className="chat-chip-text" role="status">
        {t(`talk.${now}`)}
        {mute && ` · ${t("talk.mute")}`}
      </span>
      {speaking && (
        <button type="button" className="link-btn" onPointerDown={keepFocus} onClick={hush}>
          {t("talk.hush")}
        </button>
      )}
    </div>
  );
}

/** What of an answer is read: its words and figures, a question with its options, and what went wrong. */
const READ =
  ".reply-text, .reply-caption, .reply-figure, .reply-section li, .ask-prompt, .ask-options [data-option], .ask-box, " +
  ".confirm-card h3, .turn-error, .turn-stopped";
/** Of a list, the first ones: it is on the screen. */
const ITEMS = 5;
function readOf(answer: HTMLElement, touch: string): string[] {
  let items = 0;
  const texts = [...answer.querySelectorAll<HTMLElement>(READ)]
    .filter((x) => x.tagName !== "LI" || ++items <= ITEMS)
    .map((x) => x.innerText);
  return answer.querySelector(".confirm-card") ? [...texts, touch] : texts;
}

/** Reads the answer it stands in aloud once it is there: what the screen shows of it, and nothing else. */
export function Aloud({ entry }: { entry: ChatEntry }) {
  const here = useRef<HTMLSpanElement>(null);
  const t = useStore((s) => s.t);
  const on = useTalk((s) => s.on);
  useEffect(() => {
    if (!on) return;
    const answer = here.current?.parentElement;
    if (answer) sayAnswer(entry, () => readOf(answer, t("talk.touch")));
  }, [on, entry]);
  return <span ref={here} hidden />;
}

/** The button: it opens the microphone, and closes it; meanwhile, how long it has been and how loud he is heard. */
export function Microphone() {
  const t = useStore((s) => s.t);
  const place = useStore((s) => s.conversationId);
  const phase = useVoice((s) => dictationOf(s, place));
  const level = useVoice((s) => s.level);
  const since = useVoice((s) => s.since);
  const talk = useVoice((s) => s.talk);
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
      if (said && useStore.getState().settings.user === user) sayInDraft(to, said);
    });
  };
  if (phase === "ending")
    return (
      <span className="chat-mic-time" role="status">
        {t("voice.ending")}
      </span>
    );
  const on = phase !== "off";
  const name = t(!on ? "voice.start" : talk ? "talk.end" : "voice.stop");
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
  const { phase, problem: other, bytes, percent, talk } = useVoice();
  const missing = useVoice((s) => wordsMissing(s, place));
  const offered = !missing && (phase === "offer" || phase === "getting");
  const problem = missing ? "words" : other;
  const talking = useTalk((s) => s.on);
  if (talking && dictationOf(useVoice.getState(), place) !== "off" && !missing) return <TalkLine />;
  if (!offered && !problem) return null;
  return (
    <div className="chat-about chat-voice">
      <span className="chat-chip-text">
        {offered && t(talk ? "talk.size" : "voice.size", { size: Math.round(bytes / 1e6) })}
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
