import type { TransportAnswer } from "./core/api.ts";
import type { UploadAnswer } from "./core/uploads.ts";
import type {
  BluetoothDevice,
  BluetoothSigns,
  CallsPhone,
  CallTrial,
  ChosenFile,
  ClientSettings,
  Downloaded,
  Host,
  LoginAnswer,
  PhoneNoticesState,
  PlacesState,
  RecorderState,
  ShellEvent,
  VoiceFiles,
  VoiceGot,
  VoiceModel,
  WakeState,
} from "./host.ts";

/**
 * The Android app's side of the page (`window.boniAndroid`, apps/android/AndroidBridge.kt), as Boni Calendar's.
 * A call starts work on the phone and returns at once; when the answer is ready the app calls
 * `window.__boniReply(id)` and the page fetches it with `take(id)` (a JSON text, so large answers are never pasted
 * into JavaScript). Every answer is `{ ok: true, value }` or `{ ok: false, code, message }`.
 *
 * The app owns what the desktop shell owns: the login (the token is kept encrypted by the Android Keystore and
 * never reaches the page), every request to the server (it has no CORS), the live changes while the app is open,
 * the minute ticks, the small files (offline queue, last answers) and the settings. It sends events with
 * `window.__boniEvent(json)`, and asks `window.__boniBack()` what Back should close. A file attached to the
 * conversation is chosen with the phone's own picker and sent by the app (`chooseFiles`, task 114): the page gets a
 * key, a name and a size, and how much has gone as `upload` events.
 */
export interface AndroidNative {
  call(id: string, method: string, args: string): void;
  take(id: string): string;
  /** Writes `unsent.json` before it returns (task 106); an app built before it has none. */
  keepUnsent?(text: string): void;
  /** Changes `made-offline.json` before it returns: its list as it stays, or "" when it could not be written. */
  changeMade?(ops: string): string;
  /** Whether this app can turn speech into words (D-124); one built before it has no such method. */
  hasVoice?(): boolean;
  hasSpeech?(): boolean;
  hasWake?(): boolean;
  hasCalls?(): boolean;
  hasCallTrials?(): boolean;
  /** Whether he can choose what hears him and what speaks (D-187). */
  hasVoiceModels?(): boolean;
  hasSigns?(): boolean;
  hasPlaces?(): boolean;
}

type Answer = { ok: true; value: unknown } | { ok: false; code: string; message: string };

/** Sound as the bridge takes it, which only passes text: its 16-bit samples, the low byte first. */
function base64(pcm: Int16Array<ArrayBuffer>): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
/** And back: a sentence's sound, as the bridge gives it. */
function sound(text: string): Int16Array<ArrayBuffer> {
  const all = atob(text);
  const bytes = new Uint8Array(all.length);
  for (let i = 0; i < all.length; i++) bytes[i] = all.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** What comes before the samples in a WAV, in bytes. */
const WAV_HEAD = 44;

export function androidHost(native: AndroidNative): Host {
  let seq = 0;
  const pending = new Map<string, (a: Answer) => void>();
  const listeners = new Set<(e: ShellEvent) => void>();
  // How much of each file being sent has gone, by its key (the app's `upload` events).
  const sending = new Map<string, (sent: number) => void>();
  const w = window as unknown as Record<string, unknown>;
  w.__boniReply = (id: string) => {
    const done = pending.get(id);
    if (!done) return;
    pending.delete(id);
    let answer: Answer;
    try {
      answer = JSON.parse(native.take(id)) as Answer;
    } catch (e) {
      answer = { ok: false, code: "bad-answer", message: String(e) };
    }
    done(answer);
  };
  // Says whether the page was listening yet: a tap that comes before (the app keeps it) is asked for by `takeLaunch`.
  w.__boniEvent = (json: string): boolean => {
    let e: ShellEvent;
    try {
      e = JSON.parse(json) as ShellEvent;
    } catch {
      return false;
    }
    if (e.type === "upload") sending.get(e.key)?.(e.sent);
    else for (const l of listeners) l(e);
    return listeners.size > 0;
  };
  const call = <T>(method: string, ...args: unknown[]): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = `a${++seq}`;
      pending.set(id, (a) => (a.ok ? resolve(a.value as T) : reject(new Error(a.message))));
      native.call(id, method, JSON.stringify(args));
    });

  const bring = async (
    type: "voice" | "speech",
    progress: (have: number, bytes: number) => void,
    ...which: string[]
  ) => {
    const heard = (e: ShellEvent) => {
      if (e.type === type) progress(e.have, e.bytes);
    };
    listeners.add(heard);
    try {
      return await call<VoiceGot>(`${type}Get`, ...which);
    } finally {
      listeners.delete(heard);
    }
  };
  const downloaded = (type: "voice" | "speech"): Downloaded => ({
    state: () => call<VoiceFiles>(`${type}State`),
    get: (progress) => bring(type, progress),
    cancel: () => void call(`${type}Cancel`).catch(() => undefined),
    warm: () => void call(`${type}Warm`).catch(() => undefined),
  });
  return {
    transport: {
      async request(method, path, body): Promise<TransportAnswer> {
        try {
          return await call<TransportAnswer>(
            "request",
            method,
            path,
            body === undefined ? null : JSON.stringify(body),
          );
        } catch (e) {
          return { ok: false, offline: true, message: (e as Error).message };
        }
      },
    },
    // What was typed and has no answer yet, on the phone before the page goes on: the system may end a hidden app.
    ...(native.keepUnsent ? { keepUnsent: (text: string) => native.keepUnsent?.(text) } : {}),
    ...(native.changeMade
      ? {
          changeMade: (ops) => {
            const list = native.changeMade?.(JSON.stringify(ops));
            return list ? JSON.parse(list) : null;
          },
        }
      : {}),
    store: {
      read: (name) => call<string | null>("storeRead", name),
      write: (name, text) => call<null>("storeWrite", name, text).then(() => undefined),
      remove: (name) => call<null>("storeRemove", name).then(() => undefined),
      names: () => call<string[]>("storeNames"),
    },
    copied: (ended) => void call("copied", ended).catch(() => undefined),
    dropDatabases: () => call<null>("dropDatabases").then(() => undefined),
    getSettings: () => call<ClientSettings>("getSettings"),
    setSettings: (patch) => call<ClientSettings>("setSettings", JSON.stringify(patch)),
    async login(form) {
      try {
        return await call<LoginAnswer>("login", JSON.stringify(form));
      } catch {
        return { ok: false, code: "server" };
      }
    },
    logout: () => call<ClientSettings>("logout"),
    suggestedDevice: () => call<string>("suggestedDevice"),
    // «Adjuntar» in the conversation: the phone's picker; each file goes from the phone, one after another, with
    // its key (the page never has the file). A cancelled picker is none.
    async chooseFiles(): Promise<readonly ChosenFile[]> {
      const chosen = await call<{ key: string; name: string; size: number }[]>("chooseFiles").catch(
        () => [],
      );
      return chosen.map((c) => ({
        name: c.name,
        size: c.size,
        async send(progress, place, name) {
          sending.set(c.key, (sent) => progress(sent, c.size));
          try {
            // The name only when it is not the file's own.
            const as = name && name !== c.name ? [place ?? "", name] : place ? [place] : [];
            return await call<UploadAnswer>("uploadFile", c.key, ...as);
          } catch {
            return { error: "offline" as const };
          } finally {
            sending.delete(c.key);
          }
        },
      }));
    },
    // An outside address (a mail in its webmail, task 55): the phone's browser.
    openUrl: (url) =>
      call<null>("openUrl", url)
        .then(() => "opened" as const)
        .catch(() => "error" as const),
    // «Hoy» and «Buscar»'s events of an external calendar (task 386): the other app, on that event.
    openCalendar: (event) =>
      call<boolean>("openCalendar", event)
        .then((there) => (there ? ("opened" as const) : ("none" as const)))
        .catch(() => "error" as const),
    shareText: (text) =>
      call<null>("shareText", text)
        .then(() => "shown" as const)
        .catch(() => "error" as const),
    onEvent(cb) {
      listeners.add(cb);
      // The live connection may have come up before the page listened: start from the app's current settings.
      void call<ClientSettings>("getSettings")
        .then((settings) => cb({ type: "settings", settings }))
        .catch(() => undefined);
      return () => listeners.delete(cb);
    },
    desktop: null,
    phone: {
      pin: (entry) => call<boolean>("pin", JSON.stringify(entry)).catch(() => false),
      setTargets: (entries, menu) =>
        void call("setTargets", JSON.stringify(entries), menu).catch(() => undefined),
      takeLaunch: () => call<string | null>("takeLaunch").catch(() => null),
      pictureReady: (of, drawn) =>
        void call("pictureReady", of, drawn ? JSON.stringify(drawn) : null).catch(() => undefined),
    },
    live: true,
    ...(native.hasVoice?.()
      ? {
          voice: {
            ...downloaded("voice"),
            warm: (lang) => void call("voiceWarm", lang).catch(() => undefined),
            recognise: (pcm, lang) => call<string>("voiceRecognise", base64(pcm), lang),
            // An app from before does not know it, and has nothing else that listens.
            microphone: (open) => call("voiceMicrophone", open).catch(() => null),
            ...(native.hasVoiceModels?.()
              ? {
                  models: {
                    all: () => call<VoiceModel[]>("voiceModels"),
                    get: (id, progress) => bring("voice", progress, id),
                    cancel: (id) => void call("voiceCancel", id).catch(() => undefined),
                    use: (id) => call<boolean>("useVoice", id),
                    remove: (id) => call<boolean>("removeVoice", id),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(native.hasWake?.()
      ? {
          wake: {
            state: () => call<WakeState>("wake"),
            set: (on) => call<WakeState>("setWake", on),
            choose: () => void call("wakeChoose").catch(() => undefined),
            waits: () => call<boolean>("wakeWaits").catch(() => false),
            take: async () => {
              const said = await call<string | null>("wakeTake").catch(() => null);
              return said === null ? null : sound(said);
            },
          },
        }
      : {}),
    ...(native.hasCalls?.()
      ? {
          calls: {
            state: () => call<CallsPhone>("calls"),
            ready: () => call<CallsPhone>("readyCalls"),
            openScreen: () => void call("callsScreen").catch(() => undefined),
            try: (language) => call<string>("tryCall", language),
            ...(native.hasCallTrials?.()
              ? {
                  trials: {
                    all: async () => (await call<{ trials: CallTrial[] }>("callTrials")).trials,
                    mark: (id, mark) => call("markCallTrial", id, mark),
                    remove: (id) => call("removeCallTrial", id),
                    sound: async (id) => {
                      const wav = await call<string | null>("callTrialSound", id);
                      return wav === null ? null : sound(wav).subarray(WAV_HEAD / 2);
                    },
                    send: (id) => call<string>("sendCallTrial", id),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(native.hasSigns?.()
      ? {
          signs: {
            state: () => call<BluetoothSigns>("signs"),
            paired: (sign) =>
              call<BluetoothSigns & { paired: BluetoothDevice[] }>("pairedDevices", sign ?? ""),
            choose: (sign, ids) => call<BluetoothSigns>("setSign", sign, JSON.stringify(ids)),
          },
        }
      : {}),
    ...(native.hasPlaces?.()
      ? {
          places: {
            state: () => call<PlacesState>("places"),
            ready: () => call<PlacesState>("readyPlaces"),
            here: () =>
              call<{ lat: number; lon: number; accuracy: number | null } | null>("placeHere"),
            watch: (sign, at) =>
              call<PlacesState>("setPlace", sign, at?.lat ?? null, at?.lon ?? null),
          },
        }
      : {}),
    ...(native.hasSpeech?.()
      ? {
          speech: {
            ...downloaded("speech"),
            async speak(text, lang, speaker) {
              const which = speaker === undefined ? [] : [speaker];
              const said = await call<{ pcm: string; rate: number }>(
                "speechSpeak",
                text,
                lang,
                ...which,
              );
              return { pcm: sound(said.pcm), rate: said.rate };
            },
            ...(native.hasVoiceModels?.()
              ? {
                  speakers: {
                    state: () => call<{ used: number; of: number }>("speaker"),
                    use: (n) => call("useSpeaker", n),
                  },
                }
              : {}),
          },
        }
      : {}),
    recorder: {
      state: () => call<RecorderState>("recorder"),
      set: (on) => call<RecorderState>("setRecorder", on),
      openPermissions: () => void call("openPermissions").catch(() => undefined),
    },
    notices: {
      state: () => call<PhoneNoticesState | null>("notices"),
      ask: () => call<PhoneNoticesState | null>("askNotices"),
      set: (own) => call<PhoneNoticesState | null>("setNotices", own),
      openBattery: () => void call("openBattery").catch(() => undefined),
      openSeen: () => void call("openNotices").catch(() => undefined),
    },
  };
}
