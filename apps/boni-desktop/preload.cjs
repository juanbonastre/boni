// The bridge between a page and the main process (`window.boniDesktop`, see apps/web/src/host.ts).
const { contextBridge, ipcRenderer, webUtils } = require("electron");

let uploads = 0;

contextBridge.exposeInMainWorld("boniDesktop", {
  request: (method, path, body) => ipcRenderer.invoke("api:request", method, path, body),
  storeRead: (name) => ipcRenderer.invoke("store:read", name),
  storeWrite: (name, text) => ipcRenderer.invoke("store:write", name, text),
  storeNames: () => ipcRenderer.invoke("store:names"),
  storeRemove: (name) => ipcRenderer.invoke("store:remove", name),
  // The files of the page's databases: emptied, they still have what was in them (docs/datos.md DT-44).
  dropDatabases: () => ipcRenderer.invoke("store:drop-databases"),
  // Synchronous: done before the window goes on closing (task 100).
  keepUnsent: (text) => ipcRenderer.sendSync("unsent:keep", text),
  // The same, for what was made and deleted without network: its list as it stays.
  changeMade: (ops) => ipcRenderer.sendSync("made:change", ops),
  // The page opened unseen to bring the copy up to date has ended (docs/datos.md DT-51).
  copied: (ended) => ipcRenderer.send("shell:copied", ended),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  login: (form) => ipcRenderer.invoke("account:login", form),
  logout: () => ipcRenderer.invoke("account:logout"),
  suggestedDevice: () => ipcRenderer.invoke("account:suggested-device"),
  setSettings: (patch) => ipcRenderer.invoke("settings:set", patch),
  onEvent: (cb) => {
    const listener = (_e, event) => cb(event);
    ipcRenderer.on("boni:event", listener);
    return () => ipcRenderer.removeListener("boni:event", listener);
  },
  setWidgets: (widgets) => ipcRenderer.send("shell:set-widgets", widgets),
  broadcastRefresh: () => ipcRenderer.send("shell:broadcast-refresh"),
  openMain: (screen) => ipcRenderer.send("shell:open-main", screen),
  setLabels: (labels) => ipcRenderer.send("shell:labels", labels),
  widgetDragStart: (kind) => ipcRenderer.send("widget:drag-start", kind),
  widgetDragMove: () => ipcRenderer.send("widget:drag-move"),
  widgetDragEnd: () => ipcRenderer.send("widget:drag-end"),
  widgetHide: () => ipcRenderer.send("widget:hide"),
  openFile: (sha, name) => ipcRenderer.invoke("file:open", sha, name),
  openUrl: (url) => ipcRenderer.invoke("url:open", url),
  openCalendar: (event) => ipcRenderer.invoke("calendar:open", event),
  // A file the user dropped (A-24): its place on disk is read here, never from the page; the main process sends it.
  uploadFile: async (file, onProgress, place, name) => {
    const at = webUtils.getPathForFile(file);
    if (!at) return { error: "unreadable" };
    const id = `u${++uploads}`;
    const listener = (_e, of, sent, size) => {
      if (of === id) onProgress(sent, size);
    };
    ipcRenderer.on("file:upload-progress", listener);
    try {
      return await ipcRenderer.invoke("file:upload", id, at, name ?? file.name, place);
    } finally {
      ipcRenderer.removeListener("file:upload-progress", listener);
    }
  },
  peekHide: () => ipcRenderer.send("shell:peek-hide"),
  openPeek: (screen) => ipcRenderer.send("shell:open-peek", screen),
  // A page or a collection in a window of its own (task 170).
  openWindow: (screen) => ipcRenderer.send("shell:open-window", screen),
  closeWindow: () => ipcRenderer.send("shell:window-close"),
  windowShows: (screen) => ipcRenderer.send("shell:window-shows", screen),
  everyUnsent: () => ipcRenderer.invoke("unsent:every"),
  tookUnsent: (done) => ipcRenderer.send("unsent:took", done),
  pageReady: () => ipcRenderer.send("shell:page-ready"),
  takeLaunch: () => ipcRenderer.invoke("shell:take-launch"),
  // The desktop apps' versions here and their update (A-52): the page only names two versions.
  appsInstalled: () => ipcRenderer.invoke("apps:installed"),
  appsUpdate: (wanted) => ipcRenderer.invoke("apps:update", wanted),
  appsState: () => ipcRenderer.invoke("apps:state"),
  appsRestart: () => ipcRenderer.invoke("apps:restart"),
  // Dictation (D-124): how much of its download has come arrives as "voice" events; `pcm` is an ArrayBuffer.
  voiceState: () => ipcRenderer.invoke("voice:state"),
  voiceGet: (id) => ipcRenderer.invoke("voice:get", id),
  voiceCancel: (id) => ipcRenderer.send("voice:cancel", id),
  voiceWarm: (lang) => ipcRenderer.send("voice:warm", lang),
  voiceRecognise: (pcm, lang) => ipcRenderer.invoke("voice:recognise", pcm, lang),
  // Which of them he has here and which hears him, and the same of Boni's voices (D-187).
  voiceModels: () => ipcRenderer.invoke("voice:models"),
  useVoice: (id) => ipcRenderer.invoke("voice:use", id),
  removeVoice: (id) => ipcRenderer.invoke("voice:remove", id),
  speaker: () => ipcRenderer.invoke("speech:speaker"),
  useSpeaker: (speaker) => ipcRenderer.invoke("speech:use", speaker),
  // Boni's voice: the same, as "speech" events; a sentence comes back as its sound, `{ pcm, rate }`.
  speechState: () => ipcRenderer.invoke("speech:state"),
  speechGet: () => ipcRenderer.invoke("speech:get"),
  speechCancel: () => ipcRenderer.send("speech:cancel"),
  speechWarm: () => ipcRenderer.send("speech:warm"),
  speechSpeak: (text, lang, speaker) => ipcRenderer.invoke("speech:speak", text, lang, speaker),
});
