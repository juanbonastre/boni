package io.github.juanbonastre.bonicalendar

/**
 * What to do when Android ends the process that draws the page (MainActivity.kt), apart from the window so that it can
 * be tested. It ends it to take its memory back, often with the app hidden, or because it broke; an app that says
 * nothing is closed with it (task 286).
 */
object Renderer {
    enum class Then {
        /** The window is made again at once: someone is looking at it. */
        NOW,

        /** When it is looked at again: made while hidden, it would take back the memory Android has just asked for. */
        ON_RETURN,

        /** The app is left to close, as Android does by itself: the page breaks each time it opens. */
        CLOSE,
    }

    /** A page that breaks again this soon after it was made again breaks because of what it opens. */
    const val AGAIN_MS = 10_000L

    /** [since]: how long ago the window was last made again for this, null if never. */
    fun gone(broke: Boolean, visible: Boolean, since: Long?): Then = when {
        !visible -> Then.ON_RETURN
        broke && since != null && since < AGAIN_MS -> Then.CLOSE
        else -> Then.NOW
    }
}
