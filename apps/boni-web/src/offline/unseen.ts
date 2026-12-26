/**
 * The page the installed apps open without showing it, only to bring this device's copy up to date (docs/datos.md
 * DT-51): the phone a few times a day with Boni closed, the desktop with only its tray. It has no screen and no store:
 * what is typed and waits to be sent is not its business.
 */
import type { ClientSettings, Host } from "../host.ts";
import { OfflineCopy, whoseCopy } from "./device.ts";
import type { Tables } from "./tables.ts";

/** One pass, and the app is told how it ended: it closes the page. */
export async function copyUnseen(host: Host, tables?: Tables): Promise<string> {
  let settings: ClientSettings | null = null;
  const ended = await (async () => {
    settings = await host.getSettings();
    host.onEvent((e) => {
      // The account left meanwhile: nothing more is asked or put away.
      if (e.type === "settings") settings = e.settings;
    });
    const copy = new OfflineCopy({
      transport: host.transport,
      whose: () => settings && whoseCopy(settings),
      user: () => settings?.user ?? "",
      read: (name) => host.store.read(name),
      // His choices are the windows' to change.
      write: async () => undefined,
      wipe: async () => host.dropDatabases?.(),
      waiting: () => [],
      change: (ops) => host.changeMade?.(ops) ?? null,
      own: () => undefined,
      seen: () => true,
      upToDate: () => undefined,
      ...(tables ? { tables } : {}),
    });
    return (await copy.once()) ?? "none";
  })().catch(() => "failed");
  host.copied?.(ended);
  return ended;
}
