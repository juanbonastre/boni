// The event fields' length limit (task 209): a title, a place or a text property longer than MAX_TEXT warns and is
// never committed.
import { MAX_TEXT } from "@boni/entities";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getHost } from "../host.ts";
import { formatNumber, t } from "../i18n.ts";
import { PropEditor } from "./EventDetail.tsx";
import { DraftInput } from "./fields.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Sets the field's text the way typing or pasting does, so React's onChange sees it. */
function enter(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function leave(input: HTMLInputElement) {
  act(() => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

const warning = () => host.querySelector('[role="alert"]');

// The two fields EventDetail limits, with the props it gives them.
const fields = [
  { name: "title", props: { className: "title-input", placeholder: "Título" } },
  { name: "place", props: { placeholder: "Vacío" } },
];

describe.each(fields)("DraftInput as the event's $name", ({ props }) => {
  it("warns of the limit and commits nothing past MAX_TEXT", () => {
    const onCommit = vi.fn();
    act(() => root.render(<DraftInput {...props} value="" limit={MAX_TEXT} onCommit={onCommit} />));
    const input = host.querySelector("input") as HTMLInputElement;
    expect(warning()).toBeNull();

    enter(input, "a".repeat(MAX_TEXT + 1));
    expect(warning()?.textContent).toBe(t("field.maxLength", { n: formatNumber(MAX_TEXT) }));
    expect(input.getAttribute("aria-invalid")).toBe("true");
    leave(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits a text of exactly MAX_TEXT with no warning, and the warning goes once back under", () => {
    const onCommit = vi.fn();
    act(() => root.render(<DraftInput {...props} value="" limit={MAX_TEXT} onCommit={onCommit} />));
    const input = host.querySelector("input") as HTMLInputElement;

    enter(input, "b".repeat(MAX_TEXT + 5));
    expect(warning()).not.toBeNull();
    enter(input, "b".repeat(MAX_TEXT));
    expect(warning()).toBeNull();
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    leave(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("b".repeat(MAX_TEXT), false);
  });
});

describe("a draft being typed", () => {
  const show = (value: string, onCommit: (v: string) => void = () => {}) => {
    act(() => root.render(<DraftInput value={value} limit={MAX_TEXT} onCommit={onCommit} />));
    return host.querySelector("input") as HTMLInputElement;
  };

  it("Esc over the limit keeps the text, its warning and the focus", () => {
    const input = show("Reunión");
    act(() => input.focus());
    const long = "a".repeat(MAX_TEXT + 1);
    enter(input, long);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(input.value).toBe(long);
    expect(warning()).not.toBeNull();
    expect(document.activeElement).toBe(input);
    // Left, and changed on another device meanwhile: still there to be shortened.
    leave(input);
    show("Reunión (cambiada en el móvil)");
    expect(input.value).toBe(long);
  });

  it("over the limit when its session ends, what fits is saved (A-61, task 328)", async () => {
    const onCommit = vi.fn();
    const input = show("Reunión", onCommit);
    act(() => input.focus());
    enter(input, "a".repeat(MAX_TEXT + 1));
    // Also gone on to another field.
    act(() => input.blur());
    expect(onCommit).not.toHaveBeenCalled();
    const { useApp } = await import("../store.ts");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    getHost().storage.set("boni-calendar:server-token", "token-de-ejemplo");
    useApp.getState().set({
      settings: {
        ...useApp.getState().settings,
        server: { url: "https://boni.example.test", user: "ana" },
      },
    });
    await act(() => useApp.getState().loadServer());
    vi.unstubAllGlobals();
    expect(useApp.getState().remote.status).toBe("login");
    expect(onCommit.mock.calls).toEqual([["a".repeat(MAX_TEXT), false]]);
  });

  it("stays when the value changes elsewhere; a field nobody is typing in shows the new value", () => {
    const input = show("Reunión");
    show("Reunión (cambiada en el móvil)");
    expect(input.value).toBe("Reunión (cambiada en el móvil)");
    enter(input, "Reunión de área");
    show("Otra vez cambiada");
    expect(input.value).toBe("Reunión de área");
  });

  it("once saved, shows what the value becomes: the server's own form of it, or what it was when it is refused", () => {
    const onCommit = vi.fn();
    const input = show("Reunión", onCommit);
    enter(input, " Reunión de área ");
    leave(input);
    expect(onCommit).toHaveBeenCalledWith(" Reunión de área ", false);
    show(" Reunión de área ", onCommit);
    show("Reunión de área", onCommit);
    expect(input.value).toBe("Reunión de área");
    enter(input, "Otro título");
    leave(input);
    show("Reunión de área (del móvil)", onCommit);
    expect(input.value).toBe("Reunión de área (del móvil)");
  });
});

describe("an event's free properties", () => {
  it("a text property warns of the limit and commits nothing past MAX_TEXT", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <PropEditor
          def={{ id: "notas", name: "Notas", type: "text" }}
          value=""
          onChange={onChange}
        />,
      ),
    );
    const input = host.querySelector("input") as HTMLInputElement;
    enter(input, "c".repeat(MAX_TEXT + 1));
    expect(warning()?.textContent).toBe(t("field.maxLength", { n: formatNumber(MAX_TEXT) }));
    leave(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("an address has no such limit (the server's address fields take any length)", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <PropEditor
          def={{ id: "enlace", name: "Enlace", type: "url" }}
          value=""
          onChange={onChange}
        />,
      ),
    );
    const input = host.querySelector("input") as HTMLInputElement;
    const long = `https://example.com/${"d".repeat(MAX_TEXT)}`;
    enter(input, long);
    expect(warning()).toBeNull();
    leave(input);
    expect(onChange).toHaveBeenCalledWith(long, false);
  });
});
