package io.github.juanbonastre.boni

import androidx.work.NetworkType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When the phone's copy is brought up to date with Boni closed (docs/datos.md DT-51). */
class CopyWorkerTest {
    private val me = "https://boni.example.com ejemplo"

    @Test
    fun itRunsAFewTimesADayOnANetworkThatCostsNothingAndWithTheBatteryNotLow() {
        val r = CopyWorker.request().workSpec
        assertTrue(r.isPeriodic)
        assertEquals(6 * 3_600_000L, r.intervalDuration)
        assertEquals(NetworkType.UNMETERED, r.constraints.requiredNetworkType)
        assertTrue(r.constraints.requiresBatteryNotLow())
    }

    @Test
    fun itOpensNothingWithTheAppInFrontNobodyInOrTheCopySwitchedOff() {
        assertTrue(CopyRules.may(false, me, null))
        assertTrue(CopyRules.may(false, me, """{"on":true,"out":["x"]}"""))
        assertTrue(CopyRules.may(false, me, "{"))
        assertFalse(CopyRules.may(true, me, null))
        assertFalse(CopyRules.may(false, null, null))
        assertFalse(CopyRules.may(false, me, """{"on":false,"out":[]}"""))
    }

    @Test
    fun itGivesWayToTheAppAndEndsWithTheAccountOrItsTime() {
        assertFalse(CopyRules.stops(false, false, me, me, 60_000))
        assertTrue(CopyRules.stops(true, false, me, me, 0))
        assertTrue(CopyRules.stops(false, true, me, me, 0))
        assertTrue(CopyRules.stops(false, false, me, null, 0))
        assertTrue(CopyRules.stops(false, false, me, "https://boni.example.com otra", 0))
        // Before the ten minutes at which the system ends it.
        assertTrue(CopyRules.stops(false, false, me, me, CopyRules.LIMIT_MS))
        assertTrue(CopyRules.LIMIT_MS < 10 * 60_000)
    }
}
