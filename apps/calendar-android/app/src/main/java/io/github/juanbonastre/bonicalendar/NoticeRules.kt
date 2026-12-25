package io.github.juanbonastre.bonicalendar

/** When a reminder is still set or shown, and when the server is asked again: rules alone, tried without a phone. */
object NoticeRules {
    private const val MINUTE = 60_000L
    private const val TRIES = 5

    /**
     * Whether a notice is set as an alarm: one still to come; or one whose time passed while the phone was off or
     * dozing, if the phone already had it and its event has not ended (task 278, D-97). One it never had is past: an
     * event written after its reminder's hour asks for none (a minute late it still shows: the list takes a while to come).
     */
    fun arms(at: Long, until: Long, now: Long, had: Boolean, shown: Boolean): Boolean =
        !shown && (at >= now - MINUTE || (had && now < until))

    /**
     * Of the notices whose time passed (id, event, time), those a later one of the same event makes needless: several
     * at once would say the same.
     */
    fun needless(late: List<Triple<String, String, Long>>): Set<String> {
        val last = late.groupBy { it.second }.mapValues { (_, l) -> l.maxBy { it.third }.first }
        return late.filter { last[it.second] != it.first }.map { it.first }.toSet()
    }

    /** Whether a notice of a new list is one the phone has from now on: it came in time, or it had it already. */
    fun keeps(at: Long, now: Long, had: Boolean): Boolean = had || at >= now - MINUTE

    /**
     * Whether what the phone has of the server's leaves it as the page says another way to reach it: with no session, or
     * with another one, whoever's it is. Another language or time zone is the same session.
     */
    fun leaves(before: Pair<String, String>?, now: Pair<String, String>?): Boolean = before != null && before != now

    /** How long until the server is asked again after `failed` tries in a row, or null: the usual look is near. */
    fun retryIn(failed: Int): Long? =
        if (failed in 1..TRIES) minOf(60 * MINUTE, 5 * MINUTE shl (failed - 1)) else null
}
