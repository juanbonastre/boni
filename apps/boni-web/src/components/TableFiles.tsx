import { X } from "lucide-react";
import { useState } from "react";
import { fileName } from "../core/fileName.ts";
import { percent, uploadsIn } from "../core/uploads.ts";
import { addFilesTo, canDrop, forgetAdded, outgoing, takesFiles, useStore } from "../store.ts";

/**
 * Files added to a collection that keeps them as rows (task 213): the handlers of its table for files dropped on it,
 * and the lines of those going up or that could not go in, between its head and its rows.
 */
export function useFileDrop(type: string) {
  const [over, setOver] = useState(false);
  const takes = (e: React.DragEvent) =>
    e.dataTransfer.types.includes("Files") && canDrop() && takesFiles(type);
  return {
    over,
    on: {
      onDragOver: (e: React.DragEvent) => {
        if (!takes(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        if (!e.dataTransfer.files.length || !takes(e)) return;
        e.preventDefault();
        // The table takes them, not the page it is on (it would keep them as blocks of its own).
        e.stopPropagation();
        void addFilesTo(
          type,
          [...e.dataTransfer.files].flatMap((f) => outgoing(f) ?? []),
        );
      },
    },
  };
}

export function TableFiles({ type }: { type: string }) {
  const t = useStore((s) => s.t);
  const list = useStore((s) => uploadsIn(s.tableUploads, type));
  if (!list.length) return null;
  return (
    <ul className="db-uploads" aria-label={t("drop.list")}>
      {list.map((u) => (
        <li key={u.key} className={`db-upload ${u.state}`} aria-busy={u.state === "uploading"}>
          <span className="db-upload-name" title={fileName(u.name)}>
            {fileName(u.name)}
          </span>
          {u.state === "uploading" ? (
            <>
              <span className="db-upload-word">{percent(u)} %</span>
              <span
                className="chat-chip-bar"
                role="progressbar"
                aria-label={fileName(u.name)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent(u)}
                style={{ width: `${percent(u)}%` }}
              />
            </>
          ) : (
            <>
              <span className="db-upload-word" role="alert">
                {t(`drop.why.${u.why ?? "refused"}`)}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => forgetAdded(type, u.key)}
                title={t("point.remove")}
                aria-label={`${t("point.remove")}: ${fileName(u.name)}`}
              >
                <X size={14} strokeWidth={1.8} />
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
