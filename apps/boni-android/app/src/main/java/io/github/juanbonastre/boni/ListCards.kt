package io.github.juanbonastre.boni

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.security.MessageDigest
import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject

/**
 * The cards of a view of his own on the widget of a list (ListWidget, docs/vistas.md §8), apart from Android so that it
 * is tested. The app's page draws them off screen (OwnShot.tsx, WidgetRenderer) from the list kept for the widget, and
 * says where each is: here is when a picture is due, what is kept of it, and which cards fit.
 */
object CardRules {
    /** What the cards leave at each side of the widget: with half of the gap around each one, the 12 dp of the app. */
    const val SIDE_DP = 8
    /** Half of the gap between two cards, in the page's px (`.picture-cards`, styles.css). */
    private const val HALF_GAP = 4.0
    /** Lower than this a widget has no room for a card. */
    private const val LEAST_DP = 48

    /** What could not be drawn whole is not tried again before this: each round, and not at each change that is heard. */
    private const val WAIT_MS = 25 * 60_000L

    /**
     * What a picture is of: other cards, another day for its calculations, another look or another size is another picture.
     * `cards`: of what is drawn; the server's own mark changes with anything of the collection.
     */
    data class Of(val account: String, val target: String, val cards: String, val day: String, val look: String, val width: Int, val height: Int)

    /** A card in the picture, in its px, with half of the gap around it; `said`: its row as a line, for a screen reader. */
    data class Card(val id: String, val said: String, val x: Int, val y: Int, val w: Int, val h: Int)

    /**
     * What is kept beside a picture. `at` and `total`: of the list it was drawn from. `whole`: no image nor calculation is
     * missing. No card: the page does not know how to draw that view, and its lines are shown.
     */
    data class Drawn(val of: Of, val at: Long, val total: Int, val whole: Boolean, val cards: List<Card>)

    /** The picture that the list kept asks for, in a widget of `width` × `height` dp; null when it is one of lines, or has no row. */
    fun wanted(kept: String?, account: String, v: ListRules.View, day: LocalDate, look: String, width: Int, height: Int, density: Float): Of? {
        val list = ListRules.list(kept, account) ?: return null
        val own = list.optJSONObject("own") ?: return null
        val rows = list.optJSONArray("rows")?.takeIf { it.length() > 0 } ?: return null
        // The line that says how many more there are always has its place.
        val room = height - WidgetCard.HEAD_DP - TodayRules.MORE_DP
        if (room < LEAST_DP) return null
        fun px(dp: Int) = (dp * density).toInt()
        return Of(account, v.target, print("$own$rows"), "$day", look, px(width - 2 * SIDE_DP), px(room))
    }

    private fun print(text: String) =
        MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).take(16).joinToString("") { "%02x".format(it) }

    /** A try at a picture: of what, when, and whether the server was there then. */
    data class Try(val of: Of, val at: Long, val reached: Boolean)

    /** Whether it is too soon to try again what `last` did not get whole; not once the server is back, nor asked for by hand. */
    fun waits(last: Try?, want: Of, now: Long, reached: Boolean, anew: Boolean): Boolean =
        last != null && !anew && last.of == want && now - last.at in 0 until WAIT_MS && (last.reached || !reached)

    /**
     * Whether to draw again. `reached`: the server answered; without it, what the picture lacks would not come either.
     * `anew`: asked for by hand, for what the list does not tell (a cover changed in another record).
     */
    fun due(had: Drawn?, want: Of, reached: Boolean, anew: Boolean): Boolean {
        val same = had != null && had.of.copy(day = want.day) == want
        return !same || (reached && (had!!.of.day != want.day || !had.whole || anew))
    }

    /** Whether a new picture is worth less than the one there is: the same list, and something is missing in the new one alone. */
    fun staysOver(had: Drawn?, new: Drawn): Boolean =
        had != null && had.whole && !new.whole && had.of.copy(day = new.of.day) == new.of

    /** Whether the picture there is still tells the truth when none could be drawn: of the same list and the same day. */
    fun stands(had: Drawn?, want: Of): Boolean = had != null && had.of.cards == want.cards && had.of.day == want.day

    /** What the page said of its picture (`DrawnCards`, host.ts); null when it is not of the list kept, whose mark is `mark`. `said`: each row's. */
    fun drawn(of: Of, mark: String?, at: Long, total: Int, answer: String?, density: Float, said: (String) -> String?): Drawn? = try {
        val a = JSONObject(answer!!)
        val all = a.getJSONArray("cards").let { l -> (0 until l.length()).map(l::getJSONObject) }.mapNotNull { c ->
            fun px(n: Double) = Math.round(n * density).toInt()
            val (x, y) = c.getDouble("x") - HALF_GAP to c.getDouble("y") - HALF_GAP
            val (left, top) = px(x).coerceAtLeast(0) to px(y).coerceAtLeast(0)
            val right = px(x + c.getDouble("w") + 2 * HALF_GAP).coerceAtMost(of.width)
            val bottom = px(y + c.getDouble("h") + 2 * HALF_GAP)
            said(c.getString("id"))?.let { Card(c.getString("id"), it, left, top, right - left, bottom - top) }
        }.filter { it.w > 0 && it.h > 0 }
        // The first ones are there although they are longer than the widget, cut at its foot; the others, whole or not at all.
        val first = all.firstOrNull()?.y
        val cards = all.groupBy { it.y }.entries.sortedBy { it.key }
            .takeWhile { (y, row) -> y == first || row.all { it.y + it.h <= of.height } }
            .flatMap { it.value }.map { it.copy(h = minOf(it.h, of.height - it.y)) }
        if (a.getString("mark") != mark) null else Drawn(of, at, total, a.getBoolean("whole"), cards)
    } catch (e: Exception) {
        null
    }

    /** The cards that fit in `width` × `height`, in rows, and how many of the list are not among them. */
    data class Fit(val rows: List<List<Card>>, val left: Int)

    /** Null when not one fits: the lines do better. `more`: the height of the line that says how many are left. */
    fun fit(cards: List<Card>, total: Int, width: Int, height: Int, more: Int): Fit? {
        val wide = cards.maxOfOrNull { it.w } ?: return null
        // The cards were drawn for a width: in a wider one (the phone on its side) more go in each row.
        val each = (width + 2) / wide
        if (each == 0) return null
        val rows = cards.chunked(each)
        fun high(n: Int) = rows.take(n).sumOf { row -> row.maxOf { it.h } }
        val n = if (cards.size >= total && high(rows.size) <= height) rows.size else {
            rows.indices.lastOrNull { high(it + 1) <= height - more }?.plus(1) ?: return null
        }
        return rows.take(n).let { Fit(it, maxOf(0, total - it.sumOf { row -> row.size })) }
    }

    fun text(d: Drawn): String = JSONObject()
        .put("account", d.of.account).put("target", d.of.target).put("of", d.of.cards).put("day", d.of.day).put("look", d.of.look)
        .put("width", d.of.width).put("height", d.of.height).put("at", d.at).put("total", d.total).put("whole", d.whole)
        .put("cards", JSONArray(d.cards.map { JSONArray(listOf(it.id, it.said, it.x, it.y, it.w, it.h)) })).toString()

    fun parse(text: String): Drawn = JSONObject(text).run {
        val of = Of(
            getString("account"), getString("target"), getString("of"), getString("day"), getString("look"), getInt("width"), getInt("height"),
        )
        val cards = getJSONArray("cards").let { l -> (0 until l.length()).map(l::getJSONArray) }
            .map { Card(it.getString(0), it.getString(1), it.getInt(2), it.getInt(3), it.getInt(4), it.getInt(5)) }
        Drawn(of, getLong("at"), getInt("total"), getBoolean("whole"), cards)
    }
}

/**
 * The pictures of the cards, one file for each widget in the app's own folder, so that they are there after a restart.
 * They show what an account has: ListWidget takes them away with it (A-61), and with the view.
 */
internal object CardPictures {
    private fun folder(context: Context) = File(context.noBackupFilesDir, "list-cards")
    private fun file(context: Context, id: Int) = File(folder(context), "$id")

    /** The picture as it is written; null when there is no room for it. */
    fun bytes(picture: Bitmap): ByteArray? = try {
        ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    } catch (e: OutOfMemoryError) {
        null
    }

    /** All of it or nothing: a file half written is never read. */
    fun write(context: Context, id: Int, drawn: CardRules.Drawn, picture: ByteArray): Boolean = try {
        folder(context).mkdirs()
        val half = File(folder(context), "$id.half")
        DataOutputStream(half.outputStream()).use {
            val text = CardRules.text(drawn).toByteArray()
            it.writeInt(text.size)
            it.write(text)
            it.write(picture)
        }
        half.renameTo(file(context, id))
    } catch (e: Exception) {
        false
    }

    private fun <T> open(context: Context, id: Int, read: (CardRules.Drawn, DataInputStream) -> T): T? = try {
        DataInputStream(file(context, id).inputStream().buffered()).use {
            val text = ByteArray(it.readInt()).also(it::readFully)
            read(CardRules.parse(String(text)), it)
        }
    } catch (e: Exception) {
        null
    }

    fun read(context: Context, id: Int): CardRules.Drawn? = open(context, id) { d, _ -> d }

    fun picture(context: Context, id: Int): Bitmap? = try {
        // Of the screen as it is now: its size could be another one since.
        open(context, id) { _, rest -> BitmapFactory.decodeStream(rest) }?.apply { density = context.resources.displayMetrics.densityDpi }
    } catch (e: OutOfMemoryError) {
        null
    }

    fun remove(context: Context, id: Int) {
        file(context, id).delete()
    }

    fun clear(context: Context) {
        folder(context).deleteRecursively()
    }
}
