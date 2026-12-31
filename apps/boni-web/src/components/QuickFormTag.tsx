// «Formulario rápido» on a collection's page (D-177): puts it in the «+», with its name there and what it asks for.
import type { DataType } from "../core/agent.ts";
import { setQuick, useStore } from "../store.ts";
import { MenuRow, MenuSep, PopButton } from "./Popover.tsx";

export function QuickFormTag({ type }: { type: DataType }) {
  const t = useStore((s) => s.t);
  const quick = type.quick;
  if (!quick) return null;
  const { asks = [], may = [] } = quick;
  const rename = (name: string) => {
    const label = name.trim();
    if (label !== quick.name) void setQuick(type, { label });
  };
  return (
    <PopButton
      className={`role-pill${quick.on ? " on" : ""}`}
      title={t("quick.title")}
      align="start"
      width={280}
      label={<span>{t("quick.title")}</span>}
    >
      {() => (
        <div className="menu-list scroll" role="menu">
          <p className="protect-help quick-help">{t("quick.help")}</p>
          <MenuRow
            label={t("quick.on")}
            on={quick.on}
            apart
            boniAction="schema.set_quick"
            onClick={() => void setQuick(type, { on: !quick.on })}
          />
          {quick.on && (
            <>
              <input
                className="menu-input"
                // Another name came from elsewhere, or his own was taken back: that one.
                key={quick.name}
                defaultValue={quick.name}
                aria-label={t("quick.name")}
                title={t("quick.name")}
                maxLength={60}
                onBlur={(e) => rename(e.currentTarget.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              <MenuSep />
              {quick.may ? (
                <>
                  <p className="menu-head">{t("quick.asks")}</p>
                  {may.map((id) => {
                    const on = asks.includes(id);
                    const next = on ? asks.filter((x) => x !== id) : [...asks, id];
                    return (
                      <MenuRow
                        key={id}
                        label={type.fields.find((f) => f.id === id)?.name ?? id}
                        on={on}
                        apart
                        // A form asks for something.
                        disabled={on && asks.length === 1}
                        boniAction="schema.set_quick"
                        onClick={() =>
                          void setQuick(type, { skip: may.filter((x) => !next.includes(x)) })
                        }
                      />
                    );
                  })}
                </>
              ) : (
                <p className="protect-help quick-help">{t("quick.money")}</p>
              )}
            </>
          )}
        </div>
      )}
    </PopButton>
  );
}
