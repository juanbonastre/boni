/**
 * A file as the answer to a question (docs/conversacion.md §3.4; docs/automatizaciones.md AU-222): the button that
 * chooses one, or the place to drop it, with how much of it has gone. The same on the conversation's card, on the
 * Bandeja's and in «Ejecuciones»: `answer` is given its row of «Archivos» once it has gone up.
 */
import { type ReactNode, useState } from "react";
import { percent } from "../core/uploads.ts";
import {
  canDrop,
  chooseOne,
  hostPicks,
  type Outgoing,
  outgoing,
  uploadToAnswer,
  useStore,
} from "../store.ts";
import { FileButton } from "./FileButton.tsx";

export function AskFile({
  question,
  busy,
  answer,
  boniAction,
  children,
}: {
  /** Which question it answers: the same file given to it again is the same one (task 315). */
  question: string;
  busy: boolean;
  answer: (row: string) => Promise<unknown>;
  boniAction?: string;
  /** What else the question offers, beside the button. */
  children?: ReactNode;
}) {
  const t = useStore((s) => s.t);
  const [up, setUp] = useState<{ sent: number; size: number } | null>(null);
  const [word, setWord] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const drops = canDrop();
  const picks = hostPicks();
  const send = async (f: Outgoing | null) => {
    if (!f || busy || up) return;
    setWord(null);
    setUp({ sent: 0, size: f.size });
    const r = await uploadToAnswer(question, f, (sent) => setUp({ sent, size: f.size }));
    if ("row" in r) await answer(r.row);
    else setWord(t(`drop.state.${r.failed}`));
    setUp(null);
  };
  if (!drops && !picks)
    return (
      <>
        <p className="muted small">{t("ask.noFile")}</p>
        {children && <div className="ask-options">{children}</div>}
      </>
    );
  const going = up
    ? `${t("drop.uploading")} ${percent({ key: "", name: "", state: "uploading", ...up })} %`
    : null;
  return (
    <fieldset
      className={`ask-file${over ? " over" : ""}`}
      onDragOver={(e) => {
        if (!drops || !e.dataTransfer.types.includes("Files")) return;
        // Its own drop: the file is the answer, not a chip for the bar.
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!drops) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) void send(outgoing(f));
      }}
    >
      <div className="ask-options">
        {picks ? (
          <button
            type="button"
            className="pill"
            disabled={busy || !!up}
            data-boni-action={boniAction}
            onClick={() => void chooseOne().then(send)}
          >
            {t("ask.file")}
          </button>
        ) : (
          <FileButton
            className="pill"
            disabled={busy || !!up}
            boniAction={boniAction}
            onFile={(f) => void send(outgoing(f))}
          >
            {t("ask.file")}
          </FileButton>
        )}
        {children}
      </div>
      {(going || drops) && <span className="muted small">{going ?? t("ask.fileDrop")}</span>}
      {word && <span className="turn-state">{word}</span>}
    </fieldset>
  );
}
