// Links into Boni from other apps (`boni://`, registered by the .deb and at start): Boni Calendar's "Abrir en Boni"
// opens a record by its id (`boni://note?id=<id>[&peek=1]`; notes have no paths), `boni://peek?hide=1` puts the peek
// away (Boni Calendar sends it on a click in the calendar), and `boni://proposal?id=<id>[&peek=1]` opens a proposal of
// the inbox (one drawn in Boni Calendar, to accept or reject). Only those shapes are taken, each id a plain one:
// nothing else in a link reaches the page.
function screenOfUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return null;
  }
  if (u.protocol === "boni:" && u.hostname === "peek" && u.searchParams.get("hide") === "1")
    return { hidePeek: true };
  if (u.protocol !== "boni:" || (u.hostname !== "proposal" && u.hostname !== "note")) return null;
  const id = u.searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
  // peek=1: in the small window that stays until Esc, its close button or a click in Boni Calendar.
  return { screen: `${u.hostname}:${id}`, peek: u.searchParams.get("peek") === "1" };
}

/**
 * What the page may open in the peek window (task 30: a mail from the conversation, in a window of its own): a note
 * or a proposal by a plain id, the same shapes a link may name; anything else is refused.
 */
const peekScreen = (screen) =>
  typeof screen === "string" && /^(note|proposal):[A-Za-z0-9_-]{1,100}$/.test(screen)
    ? screen
    : null;

/** What may open in a window of its own (task 170): a page or a collection by a plain id; anything else is refused. */
const windowScreen = (screen) =>
  typeof screen === "string" && /^(page|collection):[A-Za-z0-9_-]{1,100}$/.test(screen)
    ? screen
    : null;

/** The first `boni://` link among a process's arguments (a start or a second start). */
const linkIn = (argv) => (argv ?? []).find((a) => typeof a === "string" && a.startsWith("boni://"));

/** An outside address the page may ask to open in the system's browser (task 55): http(s) only, not too long. */
const outsideLink = (url) => {
  if (typeof url !== "string" || url.length > 2000 || /\s/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

/** The id in Boni Calendar of an event of an external calendar (task 386), part of which its calendar wrote. */
const calendarEvent = (id) =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: it goes as a program's argument
  typeof id === "string" && /^ext:[^\u0000-\u001f\u007f]{1,1000}$/.test(id);

module.exports = { calendarEvent, linkIn, outsideLink, peekScreen, screenOfUrl, windowScreen };
