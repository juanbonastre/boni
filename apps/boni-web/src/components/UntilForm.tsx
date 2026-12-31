/** Until when something that he begins with his hand lasts (a situation, «No me interrumpas»): asked before it begins. */
import { useState } from "react";
import { nextAt } from "../core/clock.ts";
import { useStore } from "../store.ts";

export type Until = "open" | "hour" | "at";

/** `of`: what it may be, the first chosen as it opens; `begin` gets the instant, or null for `open`. */
export function UntilForm(p: {
  of: readonly Until[];
  label: string;
  /** What its button says. */
  go: string;
  busy: boolean;
  begin: (until: number | null) => void;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [until, setUntil] = useState<Until>(p.of[0] ?? "hour");
  const [time, setTime] = useState("");
  const ready = !p.busy && (until !== "at" || !!time);
  return (
    <form
      className="situation-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        p.begin(
          until === "open" ? null : until === "hour" ? Date.now() + 60 * 60_000 : nextAt(time),
        );
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        p.close();
      }}
    >
      <label>
        <span>{p.label}</span>
        <select
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened it gives its place to it
          autoFocus
          value={until}
          onChange={(e) => setUntil(p.of.find((x) => x === e.target.value) ?? until)}
        >
          {p.of.map((x) => (
            <option key={x} value={x}>
              {t(`situations.start.${x}`)}
            </option>
          ))}
        </select>
      </label>
      {until === "at" && (
        <label>
          <span>{t("situations.start.time")}</span>
          <input
            type="time"
            className="input"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      )}
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button type="submit" className="btn primary" disabled={!ready}>
          {p.go}
        </button>
      </div>
    </form>
  );
}
