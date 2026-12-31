/**
 * What Boni Calendar's page may ask of the desktop shell, and nothing else: downloads, notifications, the desktop's
 * settings, the benchmark's results and where an event's note opens (`boniNotes`).
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hostBridge", {
  saveBench: (json) => ipcRenderer.send("save-bench", json),
});

// Downloads for external calendars (done by the main process).
contextBridge.exposeInMainWorld("boniNet", {
  fetchText: (url) => ipcRenderer.invoke("net:fetch-text", url),
});

// Reminders as system notifications (the main process keeps the timers): a new list replaces the last.
contextBridge.exposeInMainWorld("boniNotify", {
  schedule: (list) => ipcRenderer.send("notify:schedule", list),
  clear: () => ipcRenderer.send("notify:clear"),
  onOpen: (cb) => {
    ipcRenderer.on("notify:open", (_e, eventId) => cb(String(eventId)));
    // The one Boni asked for (`--event=`): the main process holds it until the page takes it, which may still be starting.
    const take = async () => {
      const eventId = await ipcRenderer.invoke("events:take");
      if (eventId) cb(eventId);
    };
    ipcRenderer.on("events:asked", take);
    void take();
  },
});

// Running in the background (Settings → Desktop): keep running in the tray, start with the session.
contextBridge.exposeInMainWorld("boniDesktop", {
  getPrefs: () => ipcRenderer.invoke("desktop:get-prefs"),
  setPrefs: (patch) => ipcRenderer.invoke("desktop:set-prefs", patch),
  setLabels: (labels) => ipcRenderer.send("desktop:labels", labels),
});

// An event's outside links (a video call): opened by the system's browser, by the main process (only http(s)).
contextBridge.exposeInMainWorld("boniLinks", {
  open: (url) => ipcRenderer.invoke("links:open", url),
});

// Where an event's note opens: Boni's desktop app, or the calendar's own peek (`server`: the address of the server the
// calendar uses, which has Boni's page). Every call resolves to { ok: true, value } or
// { ok: false, code, message }.
contextBridge.exposeInMainWorld("boniNotes", {
  openNote: (path, opts) =>
    ipcRenderer.invoke("notes:open-note", path, opts?.peek === true, opts?.server),
  openProposal: (id, server) => ipcRenderer.invoke("notes:open-proposal", id, server),
  signedOut: (server) => ipcRenderer.invoke("notes:signed-out", server),
  noteApp: "boni",
});
