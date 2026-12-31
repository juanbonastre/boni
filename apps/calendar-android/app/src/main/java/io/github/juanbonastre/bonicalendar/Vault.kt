package io.github.juanbonastre.bonicalendar

/** Where one text is kept, or none. */
interface Shelf {
    fun get(): String?

    /** Whether it is on the disk when this returns. */
    fun put(text: String?): Boolean
}

/** How a text is sealed (KeystoreSeal.kt). */
interface Seal {
    fun close(text: String): String

    /** Throws `KeyLost` when it can never be opened again, and anything else when it could not be now. */
    fun open(sealed: String): String

    /** Another key: what the one before sealed is lost. */
    fun renew()
}

class KeyLost : Exception("the key that opens it is gone")

/**
 * One text that opens the server, kept on the phone only sealed (D-147). `clear` is where a version of the app from
 * before kept it as it is: it is sealed from there the first time it is read, and leaves that place only once what was
 * sealed is on the disk and opens again, so an update signs nobody out.
 */
class Vault(
    private val shelf: Shelf,
    private val seal: Seal,
    private val clear: Shelf? = null,
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
    private val pause: (Long) -> Unit = { Thread.sleep(it) },
    private val say: (String) -> Unit = {},
) {
    private var held: String? = null

    /** When what is held could not be sealed: it is tried again after a while, or null. */
    private var failedAt: Long? = null

    /** What is on the disk could not be opened in all its tries: from then on each read tries once, without waiting. */
    private var gaveUp = false

    /** Whether something is kept, though it may not open now. */
    @Synchronized
    fun has(): Boolean = held != null || shelf.get() != null || clear?.get() != null

    @Synchronized
    fun read(): String? {
        held?.let {
            if (now() - (failedAt ?: return it) >= AGAIN) keep(it, 1)
            return it
        }
        held = shelf.get()?.let { open(it) }
        val before = clear?.get() ?: return held
        if (held != null) clear.put(null) else keep(before, PAUSES.size)
        return held
    }

    /** Keeps `text` in place of what there was. False: not on the disk yet, and it lasts while the app is running. */
    @Synchronized
    fun write(text: String): Boolean {
        // The page says it again each time it opens.
        if (read() == text) return failedAt == null
        return keep(text, PAUSES.size)
    }

    /** Takes a text kept unsealed elsewhere. False: whoever has it goes on keeping it. */
    @Synchronized
    fun move(text: String): Boolean {
        if (!sealed(text, PAUSES.size)) return false
        held = text
        failedAt = null
        return true
    }

    @Synchronized
    fun forget() {
        held = null
        failedAt = null
        if (shelf.get() != null) shelf.put(null)
        if (clear?.get() != null) clear.put(null)
    }

    private fun keep(text: String, tries: Int): Boolean {
        val kept = sealed(text, tries)
        held = text
        failedAt = if (kept) null else now()
        // Never the text of before. This one stays unsealed only where a version from before already had it.
        if (!kept) shelf.put(null)
        val before = clear?.get()
        if (before != null && (kept || before != text)) clear.put(null)
        return kept
    }

    private fun sealed(text: String, tries: Int): Boolean {
        for (n in 0 until tries) {
            pause(PAUSES[n])
            try {
                // A key that no longer works would refuse every session from now on, and what it sealed is being replaced.
                if (n > 0 && n == tries - 1) seal.renew()
                val out = seal.close(text)
                if (seal.open(out) != text) continue
                val before = shelf.get()
                if (shelf.put(out)) return true
                // A full disk: the preferences hold it all the same until the app ends, as if it were kept.
                shelf.put(before)
                say("not written")
                return false
            } catch (e: Exception) {
                say("not sealed: $e")
            }
        }
        return false
    }

    /** The phone's key store fails now and then for a moment: only a key that is gone loses what it sealed. */
    private fun open(sealed: String): String? {
        for (wait in if (gaveUp) PAUSES.take(1) else PAUSES) {
            pause(wait)
            try {
                return seal.open(sealed).also { gaveUp = false }
            } catch (e: KeyLost) {
                say("lost: $e")
                shelf.put(null)
                return null
            } catch (e: Exception) {
                say("not opened: $e")
            }
        }
        gaveUp = true
        return null
    }

    companion object {
        /** Before each try: about a second and a half in all, which a window can wait. */
        val PAUSES = listOf(0L, 100L, 200L, 400L, 800L)
        const val AGAIN = 30_000L
    }
}
