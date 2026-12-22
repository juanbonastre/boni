/** The lines of Settings and of a calendar's properties: a name, its hint and its control, which a screen reader calls by that name. */
import { type ComponentProps, createContext, type ReactNode, useContext, useId } from "react";

/** The id of the name of the line a control is in. */
const LineName = createContext<string | undefined>(undefined);
const useLineName = () => ({ "aria-labelledby": useContext(LineName) });

export function Setting({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="setting">
      <div className="setting-label">
        <span id={id}>{label}</span>
        {hint && <small className="muted">{hint}</small>}
      </div>
      <div className="setting-control">
        <LineName value={id}>{children}</LineName>
      </div>
    </div>
  );
}

export const SettingInput = (p: ComponentProps<"input">) => <input {...useLineName()} {...p} />;
export const SettingSelect = (p: ComponentProps<"select">) => <select {...useLineName()} {...p} />;

export function Segmented<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { v: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <div className="segmented" role="radiogroup" {...useLineName()}>
      {options.map((o) => (
        <label key={String(o.v)} className={o.v === value ? "on" : ""}>
          <input type="radio" name={name} checked={o.v === value} onChange={() => onChange(o.v)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}
