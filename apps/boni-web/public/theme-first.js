// The theme the page had last time (theme.ts keeps it), set before anything is painted: with the light theme Boni was
// dark for a moment on each start.
(() => {
  let theme = "dark";
  try {
    theme =
      localStorage.getItem("boni:theme") ??
      JSON.parse(localStorage.getItem("boni:settings") ?? "{}").theme ??
      "dark";
  } catch {
    // Without storage, or with something else in it: the default.
  }
  const light =
    theme === "light" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
})();
