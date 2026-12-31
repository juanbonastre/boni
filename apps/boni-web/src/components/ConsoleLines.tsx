/** What a code step wrote in its console. */
import type { ConsoleLine } from "@boni/automations";
import type { T } from "../i18n.ts";

/**
 * The lines of a «Consola», each with the line of the code that wrote it and its row, and how many were left out:
 * under a step's output (AU-33) and in the «Registro» tree (AU-101). The code's own text, painted as plain text.
 */
export function ConsoleLines({
  t,
  lines,
  dropped,
  locale,
}: {
  t: T;
  lines: readonly ConsoleLine[];
  dropped: number;
  locale: string;
}) {
  return (
    <ol className="auto-console-lines">
      {lines.map((l, i) => (
        <li key={i} className={`auto-console-line ${l.level}`}>
          <span className="auto-console-text">{l.text}</span>
          <span className="auto-console-where">
            {l.line !== undefined && t("auto.console.line", { line: l.line })}
            {l.row !== undefined && ` · ${t("auto.console.row", { row: l.row + 1 })}`}
          </span>
        </li>
      ))}
      {dropped > 0 && (
        <li className="auto-console-more">
          {t("auto.console.more", { n: dropped.toLocaleString(locale) })}
        </li>
      )}
    </ol>
  );
}
