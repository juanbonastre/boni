// A setting that is on or off: its name, a line of what it is, and its switch at the right (Ajustes).
export function Switch(p: {
  name: string;
  help: string;
  on: boolean;
  disabled: boolean;
  turn: (on: boolean) => void;
}) {
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{p.name}</span>
        <span className="muted small">{p.help}</span>
      </div>
      <div className="setting-control">
        <input
          type="checkbox"
          className="switch"
          aria-label={p.name}
          checked={p.on}
          disabled={p.disabled}
          onChange={(e) => p.turn(e.target.checked)}
        />
      </div>
    </div>
  );
}
