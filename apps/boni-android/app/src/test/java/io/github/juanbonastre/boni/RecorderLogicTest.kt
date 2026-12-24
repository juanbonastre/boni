package io.github.juanbonastre.boni

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the phone keeps of where it is, and how it reaches the server (docs/datos.md §6.5, DT-23). */
class RecorderLogicTest {
    private val now = 1_766_500_000_000L
    private val minute = 60_000L
    private fun fix(at: Long, lat: Double = 40.4, lon: Double = -3.7, accuracy: Float? = 12.4f) =
        RecorderLogic.Fix(at, lat, lon, accuracy)
    private fun rows(n: Int) = (1..n).map { RecorderLogic.line(fix(now + it * minute)) }

    @Test
    fun keepsOneEveryFewMinutesAndNoneThatIsNoPlace() {
        assertTrue(RecorderLogic.keeps(0, fix(now), now))
        assertFalse(RecorderLogic.keeps(now - minute, fix(now), now))
        assertTrue(RecorderLogic.keeps(now - 5 * minute, fix(now), now))
        // Older than the last one: already told, or late.
        assertFalse(RecorderLogic.keeps(now, fix(now - 10 * minute), now))
        assertFalse(RecorderLogic.keeps(0, fix(now, 0.0, 0.0), now))
        assertFalse(RecorderLogic.keeps(0, fix(now, Double.NaN), now))
        assertFalse(RecorderLogic.keeps(0, fix(now, 91.0), now))
        assertFalse(RecorderLogic.keeps(0, fix(now + 60 * minute), now))
        // The clock was ahead and is right again: it goes on.
        assertTrue(RecorderLogic.keeps(now + 600 * minute, fix(now), now))
    }

    @Test
    fun writesWhatTheServerTakesAndReadsOnlyWholeLines() {
        val line = RecorderLogic.line(fix(now, 40.123456789, -3.000004))
        val row = JSONObject(line)
        assertEquals(now, row.getLong("at"))
        assertEquals(0, row.getInt("n"))
        assertEquals(40.12346, row.getJSONObject("values").getDouble("lat"), 0.0)
        assertEquals(-3.0, row.getJSONObject("values").getDouble("lon"), 0.0)
        assertEquals(12.0, row.getJSONObject("values").getDouble("accuracy"), 0.0)
        assertFalse(JSONObject(RecorderLogic.line(fix(now, accuracy = null))).getJSONObject("values").has("accuracy"))
        assertEquals(listOf(line, line), RecorderLogic.lines("\n$line\n{\"at\":17665\n\n$line"))
        assertEquals(2, JSONObject(RecorderLogic.body(listOf(line, line))).getJSONArray("rows").length())
    }

    @Test
    fun sendsAllOfItInPartsAndLetsGoOnlyWhatWasTaken() {
        val sent = mutableListOf<Int>()
        var gone = 0
        val all = RecorderLogic.send(rows(2500), gone = { gone += it }) { sent += it.size; 200 }
        assertEquals(listOf(1000, 1000, 500), sent)
        assertEquals(2500, gone)
        assertEquals(RecorderLogic.Sent(emptyList(), RecorderLogic.Next.SENT), all)

        // The network goes after the first part: the rest waits, in its order.
        var calls = 0
        val cut = RecorderLogic.send(rows(2500)) { if (calls++ == 0) 200 else null }
        assertEquals(rows(2500).drop(1000), cut.left)
        assertEquals(RecorderLogic.Next.LATER, cut.end)
    }

    @Test
    fun oneRowTheServerRefusesDoesNotHoldTheRest() {
        val list = rows(300)
        val bad = list[137]
        val taken = mutableListOf<String>()
        val r = RecorderLogic.send(list) { some ->
            if (bad in some) 400 else { taken += some; 200 }
        }
        assertEquals(RecorderLogic.Sent(emptyList(), RecorderLogic.Next.SENT), r)
        assertEquals(list - bad, taken)
    }

    @Test
    fun whatEachAnswerDoes() {
        val one = rows(1)
        assertEquals(RecorderLogic.Next.OFF, RecorderLogic.send(one) { 409 }.end)
        assertEquals(RecorderLogic.Next.UNKNOWN, RecorderLogic.send(one) { 404 }.end)
        for (s in listOf(401, 403, 429, 500, 502, 503, null)) {
            assertEquals(RecorderLogic.Sent(one, RecorderLogic.Next.LATER), RecorderLogic.send(one) { s })
        }
        // It never asks for ever in one turn.
        var calls = 0
        RecorderLogic.send(rows(5000), calls = 3) { calls++; 200 }
        assertEquals(3, calls)
        // Turned on this moment, the server may still have it off, or as another phone's.
        assertFalse(RecorderLogic.stops(now, now + 20_000))
        assertTrue(RecorderLogic.stops(now, now + 10 * minute))
    }

    @Test
    fun aRowOfAnInstantToComeNeverHoldsTheRest() {
        val ahead = RecorderLogic.line(fix(now + 600 * minute))
        assertEquals(rows(1), RecorderLogic.sendable(listOf(ahead) + rows(1), now + minute))
        assertEquals(rows(20_000), RecorderLogic.sendable(rows(20_000), now + 20_000 * minute))
    }

    @Test
    fun aNewNameIsToldOnceAndFromTheOneTheServerKnows() {
        assertEquals("movil", RecorderLogic.claimed(null, "movil", "movil-2"))
        assertEquals(null, RecorderLogic.claimed(null, "movil", "movil"))
        // Two logins with no network between them: the server still has the first name.
        assertEquals("movil", RecorderLogic.claimed("movil", "movil-2", "movil-3"))
        assertEquals(null, RecorderLogic.claimed("movil", "movil-2", "movil"))
    }

    @Test
    fun saysWhatThePhoneAllows() {
        assertEquals("always", RecorderLogic.allowed(fine = true, background = true))
        assertEquals("in-use", RecorderLogic.allowed(fine = true, background = false))
        assertEquals("no", RecorderLogic.allowed(fine = false, background = true))
    }
}
