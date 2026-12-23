// The theme this page had last time, set before anything is painted: with the light theme it started dark. What the
// app is drawn over (page.css) takes it from here too.
(() => {
  let theme = "dark";
  try {
    theme = JSON.parse(localStorage.getItem("boni-calendar:settings") ?? "{}").theme ?? "dark";
  } catch {
    // Without storage, or with something else in it: the default.
  }
  const light =
    theme === "light" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
})();
