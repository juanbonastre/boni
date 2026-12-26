/**
 * When Boni, with only its tray, brings this computer's copy up to date (docs/datos.md DT-51): something changed on the
 * server since the last time, and not more often than `EVERY_MS`. How it is done is main.cjs's: the app's page, unseen.
 */

/** Between one time and the next: a computer closed loses at most this of what changed elsewhere. */
const EVERY_MS = 15 * 60_000;
/** After one that will be the same for a while: a server from before the copy, no room here, a shared computer. */
const LATER_MS = 60 * 60_000;
const LATER = new Set(["old", "full", "out"]);
/** The page has this long; what it had put away by then stays, and the next time goes on from there. */
const LIMIT_MS = 5 * 60_000;

function createCopying({ start, stop, now = Date.now, log = () => {} }) {
  /** Something may have changed since the copy was last whole: at the start nobody knows. */
  let dirty = true;
  /** When the last one ended, and how long the next one waits from there. */
  let last = null;
  let since = null;

  const end = (how) => {
    since = null;
    last = { at: now(), wait: LATER.has(how) ? LATER_MS : EVERY_MS };
    if (how !== "done") dirty = true;
    log(`the copy with no window: ${how}`);
    stop();
  };
  return {
    /** The server says that something changed, or is there again. */
    changed() {
      dirty = true;
    },
    /** Asked every minute. `can`: there is an account, the server is there and no window that does it itself. */
    look(can) {
      if (since !== null) {
        // The clock may have been put back meanwhile: as if its time was over.
        if (Math.abs(now() - since) >= LIMIT_MS) end("cut");
        return;
      }
      if (!can || !dirty || (last && Math.abs(now() - last.at) < last.wait)) return;
      dirty = false;
      since = now();
      start();
    },
    /** The page says how it ended. */
    ended(how) {
      if (since !== null) end(how);
    },
    /** The account leaves, or its copy: whatever it was doing does nothing more. */
    drop() {
      if (since !== null) end("dropped");
      // Whoever comes in next has nothing here.
      last = null;
      dirty = true;
    },
    get running() {
      return since !== null;
    },
  };
}

module.exports = { createCopying, EVERY_MS, LATER_MS, LIMIT_MS };
