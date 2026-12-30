import { MessageCircle, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { loadPageChat, sendInPageChat, showAutomation, useStore } from "../store.ts";
import { OverLimit, overMessage } from "./OverLimit.tsx";

/**
 * A page's chat (docs/sistema.md §4.6 point 6, D-61): the «Chat» block. Its welcome and its buttons are its flow's
 * «Chat» trigger; what is written here (or a button's text) opens a conversation in its mode in Boni's window, over
 * the page (on the phone, in «Boni»), where it goes on. What it may do is its «Agente» step's, which its panel changes (`PageChatSettings`);
 * the server reads both again on every message. Every word of it is painted as plain text.
 */
export function PageChatBlock({ flow }: { flow: string }) {
  const t = useStore((s) => s.t);
  const chat = useStore((s) => s.pageChats[flow]);
  const busy = useStore((s) => s.chatBusy);
  const [text, setText] = useState("");
  useEffect(() => {
    if (chat === undefined) void loadPageChat(flow);
  }, [flow]);
  if (chat === null)
    return (
      <div className="pchat pchat-gone" role="note">
        {t("pagechat.gone")}
      </div>
    );
  const send = (words: string) => {
    if (!words.trim() || busy || overMessage(words)) return;
    const typed = text;
    setText("");
    // Not sent, what was typed comes back, unless something else is being written by then.
    void sendInPageChat(flow, words).then((sent) => {
      if (!sent) setText((now) => now || typed);
    });
  };
  return (
    <section className="pchat" data-boni-action="pages.figures" aria-label={t("pagechat.title")}>
      <header className="pchat-head">
        <MessageCircle size={16} strokeWidth={1.8} aria-hidden />
        <span>{t("pagechat.title")}</span>
        {chat && !chat.enabled && <span className="muted small">{t("pagechat.off")}</span>}
      </header>
      <p className="pchat-welcome">{chat?.welcome || t("pagechat.welcome")}</p>
      {!!chat?.buttons.length && (
        <div className="pchat-buttons">
          {chat.buttons.map((b, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: two buttons may have the same label
              key={i}
              type="button"
              className="btn"
              disabled={busy || !chat.enabled}
              title={b.text}
              onClick={() => send(b.text)}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}
      <form
        className="pchat-bar"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          className="input"
          value={text}
          aria-invalid={overMessage(text) || undefined}
          placeholder={t("pagechat.placeholder")}
          aria-label={t("pagechat.placeholder")}
          disabled={!!chat && !chat.enabled}
          onChange={(e) => setText(e.target.value)}
        />
        <OverLimit text={text} />
        <button
          type="submit"
          className="icon-btn"
          aria-label={t("pagechat.send")}
          disabled={busy || !text.trim() || overMessage(text) || (!!chat && !chat.enabled)}
        >
          <Send size={16} strokeWidth={1.8} />
        </button>
      </form>
    </section>
  );
}

/**
 * The chat's settings in its block's panel: it is an automation (AU-137), so what it says, its versions, its runs and
 * what it may do are changed in its editor.
 */
export function PageChatSettings({ flow }: { flow: string }) {
  const t = useStore((s) => s.t);
  const chat = useStore((s) => s.pageChats[flow]);
  // Read again each time it opens, for the block to say what it says now.
  useEffect(() => {
    void loadPageChat(flow);
  }, [flow]);
  if (chat === null) return <p className="muted">{t("pagechat.gone")}</p>;
  if (!chat) return <p className="muted">{t("pagechat.loading")}</p>;
  return (
    <div className="pchat-settings">
      <p className="muted">{t("pagechat.isAutomation")}</p>
      <button type="button" className="btn" onClick={() => showAutomation(flow)}>
        {t("pagechat.openAutomation")}
      </button>
    </div>
  );
}
