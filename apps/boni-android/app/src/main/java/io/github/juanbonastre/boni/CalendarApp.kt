package io.github.juanbonastre.boni

import android.content.Intent

/** Boni Calendar's app, where an event of an external calendar opens (task 386): it is no record of Boni's. */
object CalendarApp {
    /**
     * Its window on the event it knows by `id`. As the phone's own launcher asks for it: since Android 13 an app gets from
     * another only what one of its filters takes, and that one it has always had. Like its reminders, over the window it has.
     */
    fun event(id: String): Intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        .setClassName(OwnPushRules.CALENDAR, "${OwnPushRules.CALENDAR}.MainActivity")
        .putExtra("openEvent", id)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
}
