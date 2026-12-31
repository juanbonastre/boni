package io.github.juanbonastre.boni

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a place of his begins and ends by the phone's fixes (docs/situaciones.md §4, D-179), without a phone. */
class PlacesTest {
    private val office = PlaceRules.Place(40.0, -3.0)
    private val t0 = 1_800_000_000_000L
    private val min = 60_000L

    /** A fix that many metres north of it. */
    private fun fix(at: Long, metres: Double, accuracy: Float? = 20f) =
        RecorderLogic.Fix(at, office.lat + metres / 111_195.0, office.lon, accuracy)

    /** What the server is told after each fix (minute, metres, accuracy), and how he stands at the end. */
    private fun told(vararg fixes: Triple<Int, Double, Float?>, was: PlaceRules.Stand? = null): Pair<List<PlaceRules.Told?>, PlaceRules.Stand?> {
        var stand = was
        return fixes.map { (m, metres, accuracy) ->
            val after = PlaceRules.after(stand, office, fix(t0 + m * min, metres, accuracy), t0 + m * min)
            stand = PlaceRules.readStands(PlaceRules.writeStands(mapOf("g" to (after?.stand ?: stand ?: return@map null))))["g"]
            after?.told
        } to stand
    }
    private fun said(state: String, m: Int, still: Boolean = false) = PlaceRules.Told(state, t0 + m * min, still)

    @Test
    fun `D-179 he arrives with the first fix there, and leaves when two in a row see him out, at the first of them`() {
        val (all, stand) = told(
            Triple(0, 5_000.0, 20f), Triple(5, 60.0, 20f), Triple(10, 90.0, 20f),
            Triple(15, 900.0, 20f), Triple(16, 1_500.0, 20f), Triple(20, 3_000.0, 20f), Triple(25, 10.0, 20f),
        )
        assertEquals(listOf(said("ended", 0, true), said("began", 5), null, null, said("ended", 15), null, said("began", 25)), all)
        assertEquals(PlaceRules.Stand(true, t0 + 25 * min, t0 + 25 * min), stand)
    }

    @Test
    fun `D-179 a jump of the phone's, a fix that may be wrong or an older one end nothing`() {
        val there = PlaceRules.Stand(true, t0, t0)
        val (jump, _) = told(Triple(5, 4_000.0, 30f), Triple(6, 20.0, 30f), Triple(10, 4_000.0, 30f), Triple(15, 20.0, 30f), was = there)
        assertEquals(listOf(null, null, null, null), jump)
        // Too rough, or no further out than it may be wrong by.
        val (rough, _) = told(Triple(5, 4_000.0, 1_500f), Triple(6, 4_000.0, 900f), Triple(7, 300.0, 180f), Triple(8, 300.0, 180f), was = there)
        assertEquals(listOf(null, null, null, null), rough)
        assertNull(PlaceRules.after(there, office, fix(t0 - 1, 4_000.0), t0 + min))
        assertNull(PlaceRules.after(there, office, fix(t0, 4_000.0), t0 + min))
        assertNull(PlaceRules.after(there, office, fix(t0 + 60 * min, 4_000.0), t0 + min))
    }

    @Test
    fun `D-179 chosen while he is there he has not arrived, and with no fix for an hour nobody knows when he did`() {
        assertEquals(listOf(said("began", 0, true)), told(Triple(0, 10.0, null)).first)
        val out = PlaceRules.Stand(false, t0, t0)
        assertEquals(listOf(said("began", 61, true)), told(Triple(61, 10.0, 20f), was = out).first)
        assertEquals(listOf(said("began", 59)), told(Triple(59, 10.0, 20f), was = out).first)
        // He slept there with the phone still: as he goes out it has ended, however long ago the last fix was.
        val slept = PlaceRules.Stand(true, t0, t0)
        assertEquals(listOf(null, said("ended", 540)), told(Triple(540, 900.0, 20f), Triple(545, 5_000.0, 20f), was = slept).first)
    }

    @Test
    fun `D-179 every three hours it repeats how it is, since it began`() {
        val fixes = (0..400 step 5).map { Triple(it, 10.0, 20f as Float?) }.toTypedArray()
        val (all, _) = told(*fixes)
        assertEquals(listOf(0, 180, 360), fixes.indices.filter { all[it] != null }.map { fixes[it].first })
        assertTrue(all.filterNotNull().all { it == said("began", 0, true) })
    }

    @Test
    fun `D-179 far from all of them the phone is asked less often, and what is kept is read back whole`() {
        val places = mapOf("g_1" to office, "g_2" to PlaceRules.Place(41.0, -3.0))
        assertEquals(RecorderLogic.EVERY_MS, PlaceRules.every(places.values, 40.2, -3.0))
        assertEquals(PlaceRules.FAR_EVERY_MS, PlaceRules.every(places.values, 40.5, -3.0))
        assertEquals(places, PlaceRules.readPlaces(PlaceRules.writePlaces(places)))
        assertEquals(emptyMap<String, PlaceRules.Place>(), PlaceRules.readPlaces("{rota"))
        assertEquals(emptyMap<String, PlaceRules.Stand>(), PlaceRules.readStands(null))
        // Across the line of dates it is near all the same.
        assertTrue(PlaceRules.metres(PlaceRules.Place(0.0, 179.9999), 0.0, -179.9999) < 50)
    }

    @Test
    fun `D-179 seen with the clock ahead, a place is looked at again once it is put right`() {
        val ahead = PlaceRules.Stand(true, t0 + 300 * min, t0 + 300 * min)
        val (all, stand) = told(Triple(1, 4_000.0, 20f), Triple(6, 10.0, 20f), was = ahead)
        assertEquals(listOf(said("ended", 1, true), said("began", 6)), all)
        assertEquals(true, stand?.inside)
    }
}
