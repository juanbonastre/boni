/**
 * The parts of Boni whose use is counted (task 445, D-199; docs/servidor.md, «Qué partes se usan»): a closed list of
 * Boni's own words. The app says how many times a day each was used and the server keeps nothing that is not here, so no
 * name, title nor text of the person's can be in a count. The chat, its actions and the automations are not here: the
 * server already keeps each of their runs, and counts those.
 */
export const USE_PARTS = [
  // The app opened or back on the screen, by where it runs.
  "app.phone",
  "app.desktop",
  "app.browser",
  // What fills the screen.
  "screen.home",
  "screen.today",
  "screen.page",
  "screen.collection",
  "screen.row",
  "screen.all_pages",
  "screen.chart",
  "screen.chat",
  "screen.inbox",
  "screen.proposal",
  "screen.log",
  "screen.memory",
  "screen.automations",
  "screen.automation",
  "screen.map",
  "screen.shared",
  // What opens over it.
  "over.boni",
  "over.capture",
  "over.chart_editor",
  "over.settings",
  "over.search",
  "over.trash",
  "over.own_views",
  "over.share",
  "over.free_time",
  "shortcut",
  // The voice: what is dictated, talked with Boni, begun by «Oye Boni», and a call of Boni's that was answered.
  "voice.dictation",
  "voice.talk",
  "voice.wake",
  "voice.call",
  // A widget that is there that day, looked at or not (`DAILY_PARTS`), and the app opened from one.
  "widget.desktop",
  "widget.phone",
  "widget.open",
  // Without the server: a screen opened, and something written.
  "offline.read",
  "offline.write",
  // A collection of this account that another one it is shared with opened that day.
  "share.guest",
  // A change made in Boni Calendar.
  "calendar.change",
] as const;
export type UsePart = (typeof USE_PARTS)[number];
const KNOWN: ReadonlySet<string> = new Set(USE_PARTS);
export const isUsePart = (v: string): v is UsePart => KNOWN.has(v);

/** What happens by itself, without anyone touching it: it was there that day or not, and how often says nothing. */
export const DAILY_PARTS: ReadonlySet<UsePart> = new Set<UsePart>([
  "widget.desktop",
  "widget.phone",
  "share.guest",
]);

/** How many days back an app may say what it counted: a phone without network for longer loses the oldest. */
export const USE_DAYS_LATE = 30;
/** The most of one part in one sending and day: more is no person's doing. */
export const USE_MOST = 1000;

/** What an app counted and the server has not: the times of each part by the device's civil day («2027-01-02»). */
export type UseCounts = Readonly<Record<string, Readonly<Partial<Record<UsePart, number>>>>>;
