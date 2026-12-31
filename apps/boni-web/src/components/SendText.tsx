/**
 * The buttons of a text he sends himself to somebody (docs/datos.md DT-55): «Copiar» and, where the device has its own way
 * to hand a text to another app (Android), «Compartir». Boni sends nothing.
 */
import { Copy, Share2 } from "lucide-react";
import { copyText } from "../core/copyText.ts";
import { host } from "../host.ts";
import { toast, useStore } from "../store.ts";

export function SendText({ text, small = false }: { text: string; small?: boolean }) {
  const t = useStore((s) => s.t);
  const { shareText } = host;
  const look = `btn${small ? " small" : ""}`;
  const copy = async () => toast(t((await copyText(text)) ? "log.copied" : "send.notCopied"));
  const share = async () => {
    if ((await shareText?.(text)) === "error") toast(t("send.notShared"));
  };
  return (
    <>
      <button type="button" className={look} disabled={!text} onClick={() => void copy()}>
        <Copy size={14} strokeWidth={1.8} />
        <span className="btn-text">{t("send.copy")}</span>
      </button>
      {shareText && (
        <button type="button" className={look} disabled={!text} onClick={() => void share()}>
          <Share2 size={14} strokeWidth={1.8} />
          <span className="btn-text">{t("send.share")}</span>
        </button>
      )}
    </>
  );
}
