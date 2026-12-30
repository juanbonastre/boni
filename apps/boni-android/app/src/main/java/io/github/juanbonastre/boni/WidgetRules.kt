package io.github.juanbonastre.boni

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * What a home-screen widget is left with after a try at drawing it (ChartWidget, WidgetWorker), apart from Android so
 * that it is tested: a picture with numbers takes the place of the last one, and nothing else does.
 */
object WidgetRules {
    /** One try: which it was, of all since the app started, and whose chart it drew. */
    data class Try(val number: Long, val account: String, val chartId: String)

    enum class Shows {
        /** The picture just drawn. */
        NEW,
        /** The one it had, with since when its numbers are. */
        LAST,
        /** A text: there is no picture worth showing. */
        TEXT,
        /** As it is: this try came late, for another account, another chart or after a newer picture. */
        NOTHING,
    }

    /**
     * `account` (null: nobody is in) and `chartId`: whose the widget is now; `shown`: the try its picture is of; `of`:
     * when the numbers drawn are from (null: there is no picture, or it has none); `had`: those of the picture it has.
     */
    fun after(t: Try, account: String?, chartId: String?, shown: Long, of: Long?, had: Long?): Shows = when {
        account != t.account || chartId != t.chartId || t.number < shown -> Shows.NOTHING
        of != null -> Shows.NEW
        had != null -> Shows.LAST
        else -> Shows.TEXT
    }

    /** When the numbers of a kept picture are from, «24 dic, 18:30»; null when they are of today. */
    fun since(of: Long, now: Long, zone: ZoneId, locale: Locale): String? {
        val at = Instant.ofEpochMilli(of).atZone(zone)
        if (at.toLocalDate() == Instant.ofEpochMilli(now).atZone(zone).toLocalDate()) return null
        return DateTimeFormatter.ofPattern("d MMM, HH:mm", locale).format(at).replace(".", "")
    }

    /** The files of the store with an account's figures, its day or a list of it: they go when its session is over with the app closed. */
    fun figures(file: String): Boolean =
        file == "charts.json" || file.startsWith("chart-") || file == TodayRules.FILE || ListRules.isFile(file)
}
