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

        /** Not again by itself: the window says so, with a button to open it (Stopped.kt; task 291). */
        STOP,
    }

    /** Made again this many times within [SPAN_MS] in front of who looks at it, once more would only blink. */
    const val TRIES = 3
    const val SPAN_MS = 120_000L

    /** [made]: when the window was made again in sight, on the same clock as [now]. */
    fun gone(visible: Boolean, made: List<Long>, now: Long): Then = when {
        !visible -> Then.ON_RETURN
        made.count { now - it in 0 until SPAN_MS } >= TRIES -> Then.STOP
        else -> Then.NOW
    }
}
