import { useEffect, useLayoutEffect } from "react";
import { useStore } from "./store.ts";

/** The setting as `public/theme-first.js` reads it before the first paint, in any host (they keep it elsewhere). */
const FIRST = "boni:theme";

/**
 * Applies the theme (system, dark or light) to the page; dark is Boni's default, as in Boni Calendar. `fixed`: for this
 * page alone, whatever he chose (a picture that goes into something already light or dark).
 */
export function useTheme(fixed?: "light" | "dark") {
  const chosen = useStore((s) => s.settings.theme);
  const theme = fixed ?? chosen;
  const lang = useStore((s) => s.settings.language);
  useLayoutEffect(() => {
    try {
      if (!fixed) localStorage.setItem(FIRST, theme);
    } catch {
      // No storage: the next start begins dark.
    }
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const light = theme === "light" || (theme === "system" && Boolean(media?.matches));
      document.documentElement.dataset.theme = light ? "light" : "dark";
    };
    apply();
    media?.addEventListener("change", apply);
    return () => media?.removeEventListener("change", apply);
  }, [theme, fixed]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}
