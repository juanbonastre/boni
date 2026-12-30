// The external calendars of an account whose session is over are neither seen nor changed (A-61, task 328).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished } from "vitest";
import { setLocale } from "../i18n.ts";
import { useApp } from "../store.ts";
import { ExternalSettings } from "./ExternalSettings.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("A-61 · while its account is out Settings says they come back with it, with no name nor button; the device's own are there", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(() => {
    act(() => root.unmount());
    host.remove();
    setLocale("es");
  });
  const s = useApp.getState();
  const cal = {
    id: "ext-k3v9q2m1",
    name: "Trabajo de ejemplo",
    url: "https://calendar.example.com/basic.ics",
    color: "#3b82f6",
  };
  const shows = (heldAccount: string, locale: "es" | "en" = "es") => {
    setLocale(locale);
    act(() =>
      s.set({
        source: "server",
        heldOut: true,
        heldAccount,
        settings: { ...s.settings, locale, externals: [cal] },
      }),
    );
    return host.textContent;
  };
  act(() => root.render(<ExternalSettings />));
  expect(shows("https://boni.example.test|ana")).toBe(
    "Los de tu cuenta vuelven cuando inicies sesión otra vez.",
  );
  expect(host.querySelector("button")).toBeNull();
  expect(shows("https://boni.example.test|ana", "en")).toBe(
    "Your account's calendars come back when you sign in again.",
  );
  expect(shows("")).toContain(cal.name);
});
