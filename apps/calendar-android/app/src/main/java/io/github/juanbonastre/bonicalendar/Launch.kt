package io.github.juanbonastre.bonicalendar

import android.content.Intent

/** What the intent a window starts with means (MainActivity.kt), apart from the window so that it can be tested. */
object Launch {
    /**
     * Whether it was asked for now. Android gives an old one again when it makes the window another time (the app ended in
     * the background, a new text size or language) and when it is opened from the recent apps: the event of a notice
     * already seen would open again (task 273; Boni's `Launcher.fresh`).
     */
    fun fresh(restored: Boolean, flags: Int): Boolean =
        !restored && flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0
}
