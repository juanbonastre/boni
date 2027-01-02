package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.math.RoundingMode
import java.net.URLEncoder
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Currency
import java.util.Locale

/**
 * What the widget of a saved view shows (ListWidget, task 364), apart from Android so that it is tested: the first rows
 * the server says of it (apps/server/src/viewFirst.ts), kept with whose they are and when it said them, each line as the
 * app writes it (core/recordLine.ts, core/cellText.ts), and which lines fit.
 */
object ListRules {
    /** A view he saved, and its collection. */
    data class View(val type: String, val view: String) {
        /** The screen that opens it (`navigate` in store.ts), and what a widget keeps of its choice. */
        val target get() = "view:$type:$view"

        /** One of the store's files, with the name it has on the computer (`viewFile`, core/viewWidget.ts). */
        val file get() = "view-$type.$view.json"
    }

    private val TARGET = Regex("^view:([A-Za-z0-9_-]{1,80}):(v_[a-z0-9]{1,24})$")
    private val ID = Regex("^[A-Za-z0-9_-]{1,100}$")

    fun viewOf(target: String?): View? = target?.let(TARGET::matchEntire)?.destructured?.let { (type, view) -> View(type, view) }

    /** A file with rows of an account: it goes with it (A-61). */
    fun isFile(name: String) = name.startsWith("view-")

    /** What the server is asked, saying that a widget asks (D-199); `mark`: of the list kept, for it to say only that nothing of it changed. */
    fun path(v: View, zone: ZoneId, mark: String?): String =
        "api/data/types/${v.type}/views/${v.view}?tz=${URLEncoder.encode(zone.id, "UTF-8")}&widget=1" +
            (mark?.let { "&had=${URLEncoder.encode(it, "UTF-8")}" } ?: "")

    /** Why there is no list of now: it was not reached, it failed, the view was deleted, or this phone may not see it. */
    enum class Missed { OFFLINE, FAILED, GONE, CLOSED }

    /** What an answer that is no list says (null: the server was not reached); null for one that may be. */
    fun missed(answer: HttpAnswer?): Missed? = when {
        answer == null -> Missed.OFFLINE
        answer.status == 200 -> null
        // Refused, whatever the reason: nothing of it stays.
        answer.status == 403 -> Missed.CLOSED
        // Not a server of before, which knows nothing of such lists.
        answer.status == 404 && parsed(answer.body)?.optString("error") == "view-gone" -> Missed.GONE
        else -> Missed.FAILED
    }

    private fun parsed(text: String?): JSONObject? = try {
        text?.let(::JSONObject)
    } catch (e: Exception) {
        null
    }

    private fun JSONObject.str(key: String): String? = (opt(key) as? String)?.ifEmpty { null }
    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }

    // ---------- what is kept ----------
    private fun of(kept: String?, account: String?): JSONObject? =
        parsed(kept)?.takeIf { account != null && it.str("account") == account && it.optJSONObject("list") != null }

    /** The list kept of `account`, as the server said it. */
    fun list(kept: String?, account: String): JSONObject? = of(kept, account)?.getJSONObject("list")

    fun mark(kept: String?, account: String): String? = of(kept, account)?.getJSONObject("list")?.str("mark")

    /** The server's `answer` to `account` as it is kept; null when it is no list. `before`: what was kept, which it may say is the same. */
    fun keep(account: String, at: Long, answer: String, before: String?): String? {
        val got = parsed(answer) ?: return null
        val list = if (got.opt("same") == true) of(before, account)?.getJSONObject("list") else got
        if (list?.optJSONArray("rows") == null || list.str("mark") == null) return null
        return JSONObject().put("account", account).put("at", at).put("list", list).toString()
    }

    /**
     * Of a view that is gone, its names and none of its rows. With no `mark`: made again as it was, nothing of it has
     * changed, and its rows have to come.
     */
    fun gone(account: String, before: String?): String? {
        val was = of(before, account)?.getJSONObject("list") ?: return null
        val names = JSONObject().put("name", was.opt("name")).put("collection", was.opt("collection"))
        return JSONObject().put("account", account).put("list", names).toString()
    }

    /** What stays of a list after an answer: its file (null: none) and why it is not of now (null: it is). */
    data class Settled(val file: String?, val missed: Missed?)

    /** `answer` (null: the server was not reached), asked for at `at` by `account`; `before` and `was`: how it stood. */
    fun settle(account: String, at: Long, answer: HttpAnswer?, before: String?, was: Missed?): Settled {
        val missed = missed(answer)
        return when (missed) {
            null -> keep(account, at, answer!!.body, before)?.let { Settled(it, null) } ?: Settled(before, Missed.FAILED)
            Missed.GONE -> Settled(gone(account, before), missed)
            Missed.CLOSED -> Settled(null, missed)
            // A view that was gone, or closed to this phone, is so until the server says another thing.
            Missed.OFFLINE, Missed.FAILED -> Settled(before, was?.takeIf { it == Missed.GONE || it == Missed.CLOSED } ?: missed)
        }
    }

    // ---------- what is shown ----------
    /** The app's words for what has no name of its own, in its language. `layouts`: a view is called so until it is given a name. */
    class Words(
        val locale: Locale, val yes: String, val no: String, val noValue: (String) -> String, val aRecord: String,
        val untitled: String, val layouts: Set<String>,
    )

    /** `right`: its amount, or a word of it when it has neither amount nor day. */
    data class Line(val id: String, val title: String, val right: String, val day: String, val done: Boolean)

    sealed class Row(val dp: Int) {
        data class Item(val line: Line) : Row(TodayRules.LINE_DP)
        /** The name of a group, over its rows. */
        data class Group(val name: String) : Row(TodayRules.LEFT_DP)
        data object Nothing : Row(TodayRules.LINE_DP)
        data class More(val n: Int) : Row(TodayRules.MORE_DP)
    }

    /** `under`: the collection, or the view's name when it says nothing by itself. `rows`: null, of one that is gone. */
    data class Shown(val name: String, val under: String, val rows: List<Row>?, val total: Int, val at: Long)

    /** What is kept as lines, for `account`; null when there is nothing of it. */
    fun shown(kept: String?, account: String?, zone: ZoneId, today: LocalDate, w: Words): Shown? {
        val k = of(kept, account) ?: return null
        val list = k.getJSONObject("list")
        val (view, collection) = (list.str("name") ?: "") to (list.str("collection") ?: "")
        val (name, under) = if (view.isEmpty() || view in w.layouts) collection to view else view to collection
        val items = list.optJSONArray("rows")?.objects()?.filter { it.str("id")?.let(ID::matches) == true }
        val by = list.optJSONObject("by")
        val files = list.opt("files") == true
        val rows = items?.flatMapIndexed { i, x ->
            val key = x.optJSONObject("group")?.opt("key") as? String
            val before = items.getOrNull(i - 1)?.optJSONObject("group")?.opt("key") as? String
            val head = if (by != null && key != null && (i == 0 || key != before)) {
                listOf(Row.Group(groupText(by, key, x.getJSONObject("group").opt("name") as? String, zone, w)))
            } else {
                emptyList()
            }
            head + Row.Item(line(x, files, zone, today, w))
        }
        return Shown(name, under, rows, maxOf(list.optInt("total"), items?.map { it.str("id") }?.toSet()?.size ?: 0), k.optLong("at"))
    }

    private fun line(x: JSONObject, files: Boolean, zone: ZoneId, today: LocalDate, w: Words): Line {
        val says = x.optJSONObject("says")
        val amount = says?.optJSONObject("amount")?.let { a ->
            (a.opt("amount") as? Number)?.let { money(it, a.str("currency") ?: "EUR", w.locale) }
        } ?: ""
        val words = says?.str("words") ?: ""
        val day = TodayRules.dayText(civilDay(says?.str("date"), zone), today, w.locale)
        val named = (x.str("title") ?: "").let { if (files) revealed(it) else it }
        // A name that is only a code gives way to its amount and its words.
        val coded = isCode(named) && (amount + words).isNotEmpty()
        val title = if (coded) listOf(amount, words).filter { it.isNotEmpty() }.joinToString(" · ") else named
        return Line(
            x.str("id")!!, cut(title).ifEmpty { w.untitled },
            if (coded) "" else amount.ifEmpty { if (day.isEmpty()) words else "" }, day, x.opt("done") == true,
        )
    }

    /** What the launcher is given is limited: no name needs more. */
    private fun cut(s: String) = if (s.length > 120) "${s.take(119)}…" else s

    private val CODES = listOf(
        Regex("^\\d+([-_./]\\d+){3,}$"),
        Regex("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", RegexOption.IGNORE_CASE),
        Regex("^(?=.*\\d)[0-9A-HJKMNP-TV-Z]{26}$", RegexOption.IGNORE_CASE),
    )

    /** `isCodeTitle` (packages/views/src/recordSays.ts). */
    private fun isCode(title: String) = title.trim().let { t -> CODES.any { it.matches(t) } }

    /**
     * A file's name with what does not show or turns its text round written out (`fileName`): «informe⟦U+202E⟧fdp.exe»
     * never reads as a .pdf. What joins an emoji to its other half is no trick.
     */
    private fun revealed(name: String): String = buildString {
        name.forEachIndexed { i, ch ->
            val emoji = (ch == '\u200D' || ch == '\uFE0F') &&
                name.getOrNull(i - 1)?.let { it.isLowSurrogate() || it == '\uFE0F' || it in '\u2190'..'\u2BFF' } == true
            if (!emoji && HIDDEN.any { ch.code in it }) append("⟦U+%04X⟧".format(ch.code)) else append(ch)
        }
    }

    /** `reveal` (core/agent.ts). */
    private val HIDDEN = listOf(
        0xAD..0xAD, 0x34F..0x34F, 0x61C..0x61C, 0x115F..0x1160, 0x17B4..0x17B5, 0x180B..0x180E, 0x200B..0x200F, 0x202A..0x202E,
        0x2060..0x206F, 0x3164..0x3164, 0xFE00..0xFE0F, 0xFEFF..0xFEFF,
    )

    /** The civil day of a date, or of an instant on this phone's clock. */
    private fun civilDay(v: String?, zone: ZoneId): String? = try {
        if (v == null || v.length <= 10) v else "${OffsetDateTime.parse(v).atZoneSameInstant(zone).toLocalDate()}"
    } catch (e: Exception) {
        null
    }

    private const val NBSP = "\u00A0"

    /** An amount as the app writes it (`moneyText`): «−1.106,46 €», «−€1,106.46»; always grouped, with a real minus sign. */
    fun money(amount: Number, currency: String, locale: Locale): String {
        val c = try {
            Currency.getInstance(currency)
        } catch (e: IllegalArgumentException) {
            null
        }
        val n = BigDecimal("$amount").setScale(c?.defaultFractionDigits?.takeIf { it >= 0 } ?: 2, RoundingMode.HALF_UP)
        val english = locale.language == "en"
        val (whole, cents) = n.abs().toPlainString().split(".").let { it[0] to it.getOrNull(1) }
        val grouped = whole.reversed().chunked(3).joinToString(if (english) "," else ".").reversed()
        val number = grouped + (cents?.let { (if (english) "." else ",") + it } ?: "")
        val sign = if (n.signum() < 0) "−" else ""
        val symbol = c?.getSymbol(if (english) Locale.UK else Locale("es", "ES")) ?: return sign + number
        if (!english) return "$sign$number$NBSP$symbol"
        return "$sign$symbol${if (symbol.last().isLetter()) NBSP else ""}$number"
    }

    /** What the rows of a group have in common, in words (`groupText`): `by`, the column; `name`, an option's or a record's. */
    private fun groupText(by: JSONObject, key: String, name: String?, zone: ZoneId, w: Words): String {
        val type = by.optString("type")
        return when {
            type == "checkbox" -> if (key == "true") w.yes else w.no
            key.isEmpty() -> w.noValue(by.optString("name"))
            type == "relation" -> name?.ifEmpty { w.untitled } ?: w.aRecord
            !name.isNullOrEmpty() -> name
            type == "date" || type == "datetime" -> period(key, w.locale)
            type == "duration" -> key.toIntOrNull()?.let(::duration) ?: key
            type == "number" || type == "money" -> if (w.locale.language == "en") key else key.replace(".", ",")
            else -> key
        }
    }

    /** Minutes as a cell writes them: «45min», «1h», «1h 15min». */
    private fun duration(min: Int) = listOfNotNull(
        "${min / 60}h".takeIf { min >= 60 }, "${min % 60}min".takeIf { min % 60 != 0 || min < 60 },
    ).joinToString(" ")

    /** A day, a week («from/to») or a month: «19 dic 2026», «14–20 dic 2026», «Diciembre de 2026». */
    private fun period(key: String, locale: Locale): String = try {
        fun say(pattern: String, d: LocalDate) = DateTimeFormatter.ofPattern(pattern, locale).format(d).replace(".", "")
        val parts = key.split("/")
        if (parts.size == 2) {
            val (from, to) = parts.map(LocalDate::parse)
            when {
                from.year != to.year -> "${say("d MMM yyyy", from)} – ${say("d MMM yyyy", to)}"
                from.month != to.month -> "${say("d MMM", from)} – ${say("d MMM yyyy", to)}"
                else -> "${from.dayOfMonth}–${say("d MMM yyyy", to)}"
            }
        } else if (key.length == 7) {
            say(if (locale.language == "es") "MMMM 'de' yyyy" else "MMMM yyyy", LocalDate.parse("$key-01"))
                .replaceFirstChar { it.titlecase(locale) }
        } else {
            say("d MMM yyyy", LocalDate.parse(key))
        }
    } catch (e: Exception) {
        key
    }

    /** The rows that fit in `dp`, in their order; when not all do, the last says how many more there are. A group's name never ends them. */
    fun rows(s: Shown, dp: Int): List<Row> {
        val all = s.rows.orEmpty().ifEmpty { listOf(Row.Nothing) }
        fun ids(rows: List<Row>) = rows.filterIsInstance<Row.Item>().map { it.line.id }.toSet().size
        if (s.total <= ids(all) && all.sumOf { it.dp } <= dp) return all
        var room = dp - TodayRules.MORE_DP
        // Too small for one row: that one, and its group's name only where there is room for both.
        val from = if (all[0] is Row.Group && all[0].dp + all[1].dp > room) all.drop(1) else all
        val least = from.indexOfFirst { it !is Row.Group } + 1
        val fit = from.withIndex().takeWhile { (i, r) ->
            room -= r.dp
            room >= 0 || i < least
        }.map { it.value }.dropLastWhile { it is Row.Group }
        val more = s.total - ids(fit)
        // One that is in several groups may be left out only of the last ones: there is no other to count.
        return if (more > 0) fit + Row.More(more) else fit
    }

    /** What is said in place of the rows. */
    enum class Instead { SIGNED_OUT, PICK, GONE, CLOSED, LOADING, OFFLINE, FAILED }

    /** Null: its rows are there to be shown. `updating`: it was just asked for by hand. */
    fun instead(signedIn: Boolean, chosen: Boolean, s: Shown?, missed: Missed?, updating: Boolean): Instead? = when {
        !signedIn -> Instead.SIGNED_OUT
        !chosen -> Instead.PICK
        missed == Missed.GONE -> Instead.GONE
        missed == Missed.CLOSED -> Instead.CLOSED
        s?.rows != null -> null
        updating || missed == null -> Instead.LOADING
        missed == Missed.OFFLINE -> Instead.OFFLINE
        else -> Instead.FAILED
    }

    // ---------- which to choose ----------
    /** The views he saved that are a list of rows, as «Pagos · Lo que vence», from what the server says of his collections. */
    fun offered(types: String?): List<Pair<View, String>> = parsed(types)?.optJSONArray("types")?.objects().orEmpty()
        .filter { it.opt("system") != true }
        .flatMap { t ->
            t.optJSONObject("rowUi")?.optJSONArray("views")?.objects().orEmpty()
                .filter { it.optString("layout") !in setOf("calendar", "diagram") }
                .mapNotNull { v -> viewOf("view:${t.optString("id")}:${v.optString("id")}")?.let { it to "${t.optString("name")} · ${v.optString("name")}" } }
        }
}
