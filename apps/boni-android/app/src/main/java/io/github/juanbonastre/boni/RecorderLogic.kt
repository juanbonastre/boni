package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.math.RoundingMode

/**
 * The rules of what this phone records of where it is (docs/datos.md §6.5; Recorder does it): which fix is kept, how it
 * is written until it reaches the server, and what each answer of the server's does. No Android here: unit-tested.
 */
object RecorderLogic {
    /** The series on the server (`KNOWN` in apps/server/src/observations/service.ts), and its route. */
    const val SERIES = "location"
    const val CLAIM_PATH = "api/observations"
    const val SERIES_PATH = "$CLAIM_PATH/$SERIES"
    const val ROWS_PATH = "$SERIES_PATH/rows"

    /** A fix is asked for this often; the system may give them further apart with the app closed. */
    const val EVERY_MS = 5 * 60_000L

    /** Closer than this to the last one kept, a fix says nothing new. */
    private const val LEAST_MS = 2 * 60_000L

    /** 2025: Boni recorded nothing before, so a fix of before is of a phone whose clock went back to its first day. */
    private const val FIRST_MS = 1_735_689_600_000L

    /** With none kept for this long, the job asks for one itself. */
    const val STALE_MS = 10 * 60_000L

    /** As many rows as the server takes in one call, and as many as wait here: over two months of them. */
    const val BATCH = 1000
    const val MOST = 20_000

    /** A server that does not know the series for this long will not: a copy put back from before it, another server. */
    const val UNKNOWN_MS = 24 * 3_600_000L

    data class Fix(val at: Long, val lat: Double, val lon: Double, val accuracy: Float?)

    /**
     * Whether anything is recorded: turned on, with the phone letting Boni know exactly where it is (the system goes on
     * handing over about where it is after he takes the exact place away), and with its session open.
     */
    fun records(on: Boolean, allowed: String, closed: Boolean): Boolean = on && allowed != "no" && !closed

    /**
     * Whether `fix` is kept after one of `last` (0: none yet). One of before it is not, nor one of before it was turned on
     * at `since`: the phone may hand over the last place it knew.
     */
    fun keeps(last: Long, fix: Fix, now: Long, since: Long): Boolean =
        fix.lat in -90.0..90.0 && fix.lon in -180.0..180.0 &&
            (fix.lat != 0.0 || fix.lon != 0.0) &&
            fix.at <= now + LEAST_MS && fix.at >= FIRST_MS &&
            // Turned on with the clock ahead, that instant says nothing.
            (fix.at >= since || since > now + LEAST_MS) &&
            // A last one ahead of the clock (it was put back since) holds nothing up.
            (fix.at - last >= LEAST_MS || last > now + LEAST_MS)

    /** A row as the server takes it, in one line: a metre is five decimals of a degree. */
    fun line(fix: Fix): String {
        val values = JSONObject().put("lat", round(fix.lat, 5)).put("lon", round(fix.lon, 5))
        fix.accuracy?.takeIf { it.isFinite() && it >= 0 }?.let { values.put("accuracy", round(it.toDouble(), 0)) }
        return JSONObject().put("at", fix.at).put("n", 0).put("values", values).toString()
    }

    private fun round(v: Double, places: Int): Double = BigDecimal(v).setScale(places, RoundingMode.HALF_UP).toDouble()

    /** The rows of a file's text that are whole: the last line may be cut by a phone that went off. */
    fun lines(text: String): List<String> = text.lineSequence().filter { it.isNotBlank() && whole(it) }.toList()

    private fun whole(line: String) = try {
        JSONObject(line).has("values")
    } catch (e: Exception) {
        false
    }

    fun body(lines: List<String>): String =
        JSONObject().put("rows", JSONArray(lines.map { JSONObject(it) })).toString()

    private fun at(line: String) = JSONObject(line).optLong("at", Long.MAX_VALUE)

    /** The rows to send, by their instant (a clock put right leaves them out of order), without the oldest of too many. */
    fun waiting(lines: List<String>): List<String> = lines.sortedBy(::at).takeLast(MOST)

    /**
     * Of the rows the server says are still to come, those this phone's clock says so of too: they were seen with it
     * ahead, and go. By one of the two alone nothing goes: it may be the one that is wrong.
     */
    fun wrong(early: List<String>, now: Long): List<String> = early.filter { at(it) > now + LEAST_MS }

    /**
     * The name the server still knows this phone by, to be told of its new one: `waiting` when it was not told of the
     * last change yet. Null: there is nothing to tell.
     */
    fun claimed(waiting: String?, before: String, after: String): String? =
        (waiting ?: before).takeIf { it != after && it.isNotEmpty() }

    /** What an answer does. */
    enum class Next {
        /** They are there: these go from the phone. */
        SENT,
        /** The server cannot take so many, or one of them: fewer at a time, and one alone that it refuses goes. */
        FEWER,
        /** One of them is of an instant still to come for the server: those of before go, and it waits. */
        EARLY,
        /** Not now (no network, a server on its way): all of it waits. */
        LATER,
        /** Its session was closed from elsewhere: all of it waits for the next login, and nothing more is recorded. */
        CLOSED,
        /** It does not know the series: it waits, but not for ever (`UNKNOWN_MS`). */
        UNKNOWN,
        /** Turned off from another device, or another phone records now: this one stops and keeps nothing. */
        OFF,
    }

    /** `status` null: the server was not reached. */
    fun next(status: Int?): Next = when (status) {
        200 -> Next.SENT
        400, 413 -> Next.FEWER
        401 -> Next.CLOSED
        425 -> Next.EARLY
        404 -> Next.UNKNOWN
        409 -> Next.OFF
        else -> Next.LATER
    }

    /** Whether an `OFF` stops it, turned on at `since`: the first job may run before the server is told of this phone. */
    fun stops(since: Long, now: Long): Boolean = now - since > LEAST_MS || now < since

    data class Sent(val left: List<String>, val end: Next)

    /**
     * Sends `lines` oldest first, at most `calls` requests; `gone(n)` after each answer that lets the first n go, so
     * what was taken is off the phone even if it is stopped half way (sent twice, the server has it once).
     */
    fun send(lines: List<String>, calls: Int = 40, gone: (Int) -> Unit = {}, post: (List<String>) -> Int?): Sent {
        var left = lines
        var size = BATCH
        repeat(calls) {
            if (left.isEmpty()) return Sent(left, Next.SENT)
            val some = left.take(size)
            when (val next = next(post(some))) {
                Next.SENT -> {
                    left = left.drop(some.size)
                    gone(some.size)
                    size = minOf(BATCH, size * 2)
                }
                Next.FEWER -> if (some.size > 1) size = some.size / 2 else {
                    left = left.drop(1)
                    gone(1)
                }
                // In order, all that is left is of later still.
                Next.EARLY -> if (some.size > 1) size = some.size / 2 else return Sent(left, next)
                else -> return Sent(left, next)
            }
        }
        return Sent(left, if (left.isEmpty()) Next.SENT else Next.LATER)
    }

    /** What the page is told of the phone's permission (`RecorderState` in host.ts): about where it is makes no stay. */
    fun allowed(fine: Boolean, background: Boolean): String = if (!fine) "no" else if (background) "always" else "in-use"
}
