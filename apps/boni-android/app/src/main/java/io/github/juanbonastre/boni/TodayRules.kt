package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * What the widget of the day shows (TodayWidget, task 325), apart from Android so that it is tested: the last list the
 * server said, kept with whose it is, of which day and when, the ticks made on it since, and which lines fit.
 */
object TodayRules {
    /** One of the store's files (`FILES.today` on the computer): it goes with its account (A-61). */
    const val FILE = "today.json"

    /** The ticks made on the widget that the server has not taken: of whose they are, they wait for that account. */
    const val TICKS_FILE = "today-ticks.json"

    /** One left undone stays in its list at least this long once ticked, to be unticked if it was a slip. */
    const val HELD_MS = 5 * 60_000L

    /** What a press on a box asks: `done`, what the box is to be. `time` and `day`: of a series kept in one record. */
    data class Tick(val id: String, val field: String, val done: Boolean, val time: String? = null, val day: String? = null) {
        /** The same task whatever is asked of it. */
        val key get() = "$id ${time ?: field}"
    }

    /**
     * One line of the lists; `tick` null: an event, or a task that cannot be ticked alone. `over`: done, or an event that
     * has begun, the first to go when not all fit. `external`: of an external calendar, it opens in Boni Calendar (task 386);
     * `calendar`, that calendar's name. `time`: of an event that repeats in one record, which day of it this is.
     */
    data class Line(
        val id: String, val title: String, val whenIs: String, val done: Boolean, val tick: Tick?, val over: Boolean = false,
        val external: Boolean = false, val calendar: String = "", val time: String? = null,
    )

    /**
     * What is put one under another. `More`: how many did not fit, of today and of those left undone, and the external
     * calendars whose events have not come.
     */
    sealed class Row(val dp: Int) {
        data class Task(val line: Line) : Row(LINE_DP)
        /** «Sin hacer de días anteriores». */
        data object Left : Row(LEFT_DP)
        data object Nothing : Row(LINE_DP)
        data class More(val today: Int, val left: Int, val missing: List<String> = emptyList()) : Row(MORE_DP)
    }

    const val LINE_DP = 44
    const val LEFT_DP = 30
    const val MORE_DP = 34

    private val HOUR = Regex("^\\d\\d:\\d\\d$")
    private val DAY = Regex("^\\d{4}-\\d\\d-\\d\\d$")
    private const val MAX_EVENT_ID = 1000
    private val ID = Regex("^[A-Za-z0-9_-]{1,100}$")

    private fun parsed(text: String?): JSONObject? = try {
        text?.let(::JSONObject)
    } catch (e: Exception) {
        null
    }

    private fun JSONObject.str(key: String): String? = (opt(key) as? String)?.ifEmpty { null }
    private fun list(from: JSONObject?, key: String): List<JSONObject> {
        val a = from?.optJSONArray(key) ?: return emptyList()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { x ->
            x.str("id")?.let { if (isExternal(x)) it.startsWith("ext:") && it.length <= MAX_EVENT_ID else ID.matches(it) } == true
        }
    }

    /** An event of an external calendar: its id is Boni Calendar's, with what its calendar calls it in it. */
    private fun isExternal(x: JSONObject) = x.optBoolean("external")

    /**
     * The server's `answer`, asked for on `day` by `account`, as it is kept; null when it says nothing of that day (it
     * was asked before midnight, or is no list). `before`, what was kept: what was ticked there a moment ago stays.
     */
    fun keep(account: String, day: LocalDate, zone: ZoneId, at: Long, answer: String, before: String?): String? {
        val got = parsed(answer) ?: return null
        if (got.optJSONArray("items") == null) return null
        // An account with no calendar has no day: nothing is on it.
        if ((got.str("day") ?: "$day") != "$day") return null
        val left = got.optJSONObject("left") ?: JSONObject()
        val there = (list(got, "items") + list(left, "items")).mapNotNull { it.str("id") }.toSet()
        val was = of(before, account, day, zone)?.optJSONObject("today")
        val held = list(was?.optJSONObject("left"), "items").filter { recent(it, at) && it.str("id") !in there }
        val now = list(was, "items").filter { recent(it, at) }.associateBy { it.str("id") to it.str("time") }
        list(got, "items").forEach { x -> now[x.str("id") to x.str("time")]?.let { x.put("held", it.optLong("held")) } }
        val items = JSONArray()
        // In its place among the rest: the latest day first.
        (list(left, "items") + held).sortedByDescending { it.str("day") }.forEach { items.put(it) }
        left.put("items", items).put("total", left.optInt("total", items.length() - held.size) + held.size)
        return JSONObject().put("account", account).put("day", "$day").put("zone", zone.id).put("at", at)
            .put("today", got.put("left", left)).toString()
    }

    private fun recent(x: JSONObject, now: Long) = x.optLong("held").let { it != 0L && now - it in 0..HELD_MS }

    /** What was kept, if it is of this account and this day, its hours in this zone. */
    private fun of(kept: String?, account: String?, day: LocalDate, zone: ZoneId): JSONObject? = parsed(kept)?.takeIf {
        account != null && it.str("account") == account && it.str("day") == "$day" && it.str("zone") == zone.id
    }

    /** When what is kept was said by the server; null when there is nothing of that day. */
    fun since(kept: String?, account: String?, day: LocalDate, zone: ZoneId): Long? = of(kept, account, day, zone)?.optLong("at")

    /** What is kept, with a box as it was just left. */
    fun ticked(kept: String?, t: Tick, now: Long): String? {
        val k = parsed(kept) ?: return null
        val today = k.optJSONObject("today")
        val same = { x: JSONObject -> x.str("id") == t.id && x.str("time") == t.time }
        val hold = { x: JSONObject -> if (t.done) x.put("held", now) else x.remove("held") }
        list(today, "items").filter(same).forEach { hold(it.put("done", t.done)) }
        list(today?.optJSONObject("left"), "items").filter(same).forEach { hold(it) }
        return k.toString()
    }

    // ---------- the ticks that wait ----------
    // In the shape of the app's own list (core/unsent.ts), of which they are no part: that one is its page's, which
    // writes it whole and would take them out.

    private fun keyOf(w: JSONObject) =
        if (w.optString("kind") == "time") "${w.optString("id")} ${w.optString("time")}"
        else "${w.optString("id")} ${w.optJSONObject("values")?.keys()?.asSequence()?.firstOrNull() ?: ""}"

    /** Every tick kept that is well formed, whoever made it. */
    fun ticks(text: String?): List<JSONObject> = UnsentLogic.parse(text)

    /** Those of `account`. */
    fun ticksOf(text: String?, account: String?) = ticks(text).filter { account != null && it.str("by") == account }

    /** The list with `t` in it, in place of what was asked of that task before; the same press twice is one. */
    fun withTick(text: String?, t: Tick, account: String, now: Long, zone: String): List<JSONObject> {
        val list = ticks(text)
        val there = list.firstOrNull { it.str("by") == account && keyOf(it) == t.key }
        if (there != null && doneOf(there) == t.done) return list
        val rest = list.filter { it !== there }
        // One time of a series is asked for alone (leftUndone.ts), and there is no asking for it back: it is left out.
        if (t.time != null && !t.done) return rest
        val w = JSONObject().put("id", t.id).put("at", now).put("by", account)
        if (t.time != null) {
            w.put("kind", "time").put("path", "api/data/today?tz=${URLEncoder.encode(zone, "UTF-8")}")
                .put("time", t.time).put("day", t.day)
        } else {
            // As a box of the app's: over the other value or none, so a newer change elsewhere is not written over.
            val was = if (t.done) JSONArray().put(false).put(JSONObject.NULL) else JSONArray().put(true)
            w.put("kind", "row").put("path", "api/data/rows/${t.id}")
                .put("values", JSONObject().put(t.field, t.done)).put("was", JSONObject().put(t.field, was))
                // Its name, and those of the presses it takes the place of, which may be on their way (D-119).
                .put("ids", JSONObject().put(t.field, namesOf(there, t.field, "tick:${t.id}@$now")))
        }
        return rest + w
    }

    /** `name`, and then those `w` had for `field`, a hundred at most. */
    private fun namesOf(w: JSONObject?, field: String, name: String): JSONArray {
        val had = w?.optJSONObject("ids")?.optJSONArray(field) ?: JSONArray()
        return JSONArray((listOf(name) + (0 until had.length()).map { had.getString(it) }).take(100))
    }

    /** The list without `w`, unless what is asked of that task changed since it left. */
    fun without(text: String?, w: JSONObject): List<JSONObject> =
        ticks(text).filter { !(it.str("by") == w.str("by") && keyOf(it) == keyOf(w) && it.optLong("at") == w.optLong("at")) }

    private fun doneOf(w: JSONObject): Boolean =
        w.optString("kind") == "time" || w.optJSONObject("values")?.let { v -> v.keys().asSequence().firstOrNull()?.let(v::optBoolean) } == true

    /** What the server is asked for `w`: twice, it is the same as once. `offers`: see `UnsentLogic.requestOf`. */
    fun requestOf(w: JSONObject, offers: Boolean): UnsentLogic.Request? =
        if (w.optString("kind") != "time") UnsentLogic.requestOf(w, offers)
        else JSONObject().put("id", w.optString("id")).put("day", w.optString("day")).put("time", w.optString("time")).put("to", "done")
            .let { UnsentLogic.Request("POST", w.optString("path"), it) }

    /**
     * Sends `list`, one after another; `answered` runs for each that is over, with whether the server took it. One it refuses
     * is over too: the task is not as it was on the widget (ticked elsewhere, deleted), which then shows how it is. With no
     * answer, or a session gone, the rest wait. True when some are left to try again.
     */
    fun flush(
        list: List<JSONObject>, offers: Boolean, stopped: () -> Boolean, send: (UnsentLogic.Request) -> HttpAnswer?,
        answered: (JSONObject, Boolean) -> Unit,
    ): Boolean {
        var left = false
        for (w in list) {
            if (stopped()) return true
            val r = requestOf(w, offers)?.takeIf { Paths.apiRequest(it.method, it.path) }
            val status = if (r == null) 400 else send(r)?.status ?: return true
            if (status == 401) return true
            if (UnsentLogic.later(status)) left = true else answered(w, UnsentLogic.taken(status))
        }
        return left
    }

    /** What `w` left ticked or not, for the list kept. */
    fun tickOf(w: JSONObject): Tick {
        val field = w.optJSONObject("values")?.keys()?.asSequence()?.firstOrNull() ?: ""
        return Tick(w.optString("id"), field, doneOf(w), w.str("time"), w.str("day"))
    }

    /** The boxes as those ticks leave them, by `Tick.key`. */
    fun boxes(ticks: List<JSONObject>): Map<String, Boolean> = ticks.associate { keyOf(it) to doneOf(it) }

    /** A press on a box, as the address of its intent: each one its own. `who`: whose list it was drawn in. */
    fun link(t: Tick, who: String): String {
        val parts = listOf("id" to t.id, "field" to t.field, "done" to "${t.done}", "time" to t.time, "day" to t.day, "who" to who)
        return "boni-today://tick?" + parts.filter { it.second != null }
            .joinToString("&") { (k, v) -> "$k=${URLEncoder.encode(v, "UTF-8")}" }
    }

    /** What that address asks; null when it is none, or of another account's list. */
    fun pressed(link: String?, who: String?): Tick? {
        val query = link?.removePrefix("boni-today://tick?")?.takeIf { it != link } ?: return null
        val q = query.split("&").associate { it.substringBefore("=") to URLDecoder.decode(it.substringAfter("=", ""), "UTF-8") }
        if (who == null || q["who"] != who) return null
        val id = q["id"]?.takeIf(ID::matches) ?: return null
        return Tick(id, q["field"]?.ifEmpty { null } ?: return null, q["done"] == "true", q["time"], q["day"])
    }

    // ---------- what is shown ----------
    /** The boxes as the app's list of what waits (`UnsentLogic`) leaves them, by `Tick.key`. */
    fun waiting(unsent: List<JSONObject>): Map<String, Boolean> = unsent
        .filter { it.optString("kind") == "row" && !it.optBoolean("gone") }
        .flatMap { w ->
            val values = w.optJSONObject("values") ?: return@flatMap emptyList()
            values.keys().asSequence().filter { values.opt(it) is Boolean }.map { "${w.optString("id")} $it" to values.getBoolean(it) }.toList()
        }.toMap()

    /** The day's lines and those left undone, with how many there are of each, also those the server leaves out. */
    data class Lists(
        val today: List<Line>, val total: Int, val left: List<Line>, val leftTotal: Int, val missing: List<String> = emptyList(),
    )

    /**
     * What is kept as lines, for `account` on `day`; null when there is nothing of it. `mine`: the widget's own ticks that
     * wait (`boxes`). `app`: the app's (`waiting`), whose boxes are only shown: two lists asking for one box would leave
     * it as the last of them to arrive.
     */
    fun lists(
        kept: String?, account: String?, day: LocalDate, zone: ZoneId, now: Long, locale: Locale,
        mine: Map<String, Boolean> = emptyMap(), app: Map<String, Boolean> = emptyMap(),
    ): Lists? {
        val today = of(kept, account, day, zone)?.optJSONObject("today") ?: return null
        val hour = hour(now, zone)
        fun line(x: JSONObject, whenIs: String, done: Boolean): Line {
            val time = x.str("time")?.takeIf(DAY::matches)
            // A server from before says nothing of `time`, nor whether this is one time of many: a tick would mark them all.
            val field = x.str("doneField")?.takeIf { x.has("time") && !isExternal(x) }
            val tick = field?.let { Tick(x.str("id")!!, it, false, time, x.str("day")) }
            val asked = tick?.let { mine[it.key] }
            val theirs = tick?.let { app[it.key] }
            val on = asked ?: theirs ?: done
            // One time of a series, once the server has it, is ticked and no more: it is taken back in Boni.
            val free = asked != null || (theirs == null && (time == null || !on))
            // What was just pressed is not over: it may be unticked.
            val over = if (on) asked == null && !recent(x, now) else x.opt("task") == false && whenIs.matches(HOUR) && whenIs <= hour
            return Line(x.str("id")!!, x.str("title") ?: "", whenIs, on, tick?.copy(done = !on)?.takeIf { free }, over, isExternal(x), if (isExternal(x)) x.str("collection") ?: "" else "", time)
        }
        val items = list(today, "items").map { line(it, it.str("start")?.takeIf(HOUR::matches) ?: "", it.optBoolean("done")) }
        val left = today.optJSONObject("left")
        val gone = list(left, "items").filter { it.optLong("held") != 0L && !recent(it, now) }
        val undone = (list(left, "items") - gone.toSet()).map { line(it, dayText(it.str("day"), day, locale), recent(it, now)) }
        return Lists(
            items, maxOf(today.optInt("total"), items.size),
            undone, maxOf((left?.optInt("total") ?: 0) - gone.size, undone.size), names(today.optJSONArray("missing")),
        )
    }

    private fun names(a: JSONArray?): List<String> = (0 until (a?.length() ?: 0)).mapNotNull { a?.opt(it) as? String }.filter { it.isNotEmpty() }

    /** «23 dic», with its year when it is not this one. */
    fun dayText(day: String?, today: LocalDate, locale: Locale): String {
        val d = try {
            LocalDate.parse(day ?: return "")
        } catch (e: Exception) {
            return ""
        }
        val pattern = if (d.year == today.year) "d MMM" else "d MMM yyyy"
        return DateTimeFormatter.ofPattern(pattern, locale).format(d).replace(".", "")
    }

    /** «Sábado, 26 de diciembre»; `short`, in a narrow widget: «Sáb, 26 dic». */
    fun heading(day: LocalDate, locale: Locale, short: Boolean): String {
        val spanish = locale.language == "es"
        val pattern = if (short) "EEE, d MMM" else if (spanish) "EEEE, d 'de' MMMM" else "EEEE, d MMMM"
        return DateTimeFormatter.ofPattern(pattern, locale).format(day).replace(".", "").replaceFirstChar { it.titlecase(locale) }
    }

    /** The hour the list is of, «18:40». */
    fun hour(at: Long, zone: ZoneId): String =
        DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT).format(Instant.ofEpochMilli(at).atZone(zone))

    /** The start of the day after `day`, when another list is due. */
    fun midnight(day: LocalDate, zone: ZoneId): Long = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()

    /**
     * The rows that fit in `dp`. When not all do, or a calendar has not come, the last says it: how many more there are, and what was left undone keeps
     * room for its heading and its latest one: a long day must not hide it. Of the day, what is over gives its line first.
     */
    fun rows(l: Lists, dp: Int): List<Row> {
        val today = l.today.map { Row.Task(it) }.ifEmpty { listOf(Row.Nothing) }
        val left = l.left.map { Row.Task(it) }
        val whole = today + (if (left.isEmpty()) emptyList() else listOf(Row.Left) + left)
        val all = l.total == l.today.size && l.leftTotal == left.size
        if (all && l.missing.isEmpty() && whole.sumOf { it.dp } <= dp) return whole
        val room = dp - MORE_DP
        if (all && whole.sumOf { it.dp } <= room) return whole + Row.More(0, 0, l.missing)
        val kept = if (left.isEmpty()) 0 else LEFT_DP + LINE_DP
        // Too small for both: the day's.
        val fit = maxOf((room - kept) / LINE_DP, 1)
        val ofToday = l.today.withIndex().sortedBy { it.value.over }.take(fit).sortedBy { it.index }.map { Row.Task(it.value) }
            .ifEmpty { today }
        val rest = room - ofToday.size * LINE_DP - LEFT_DP
        val ofLeft = left.take(maxOf(rest / LINE_DP, 0))
        val more = Row.More(l.total - l.today.size + today.size - ofToday.size, l.leftTotal - ofLeft.size, l.missing)
        val shown = ofToday + (if (ofLeft.isEmpty()) emptyList() else listOf(Row.Left) + ofLeft)
        return if (more.today + more.left == 0 && more.missing.isEmpty()) shown else shown + more
    }
}
