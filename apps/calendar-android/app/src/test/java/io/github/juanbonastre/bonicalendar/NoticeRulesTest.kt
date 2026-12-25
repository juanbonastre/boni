package io.github.juanbonastre.bonicalendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The reminders of a phone that was off, dozing or without a connection (task 278, D-97). */
class NoticeRulesTest {
    private val minute = 60_000L
    private val at = 1_000 * minute
    private val until = at + 70 * minute

    private fun arms(now: Long, had: Boolean = true, shown: Boolean = false) =
        NoticeRules.arms(at, until, now, had, shown)

    @Test
    fun oneStillToComeIsSet() {
        assertTrue(arms(at - minute, had = false))
        assertTrue(arms(at, had = false))
    }

    @Test
    fun oneThatPassedWhileThePhoneWasOffIsShownUntilItsEventEnds() {
        assertTrue(arms(at + 1))
        assertTrue(arms(at + 69 * minute))
        assertFalse(arms(until))
    }

    @Test
    fun neitherTwiceNorOneItNeverHad() {
        assertFalse(arms(at - minute, shown = true))
        assertFalse(arms(at + minute, shown = true))
        assertFalse(arms(at + 2 * minute, had = false))
        assertTrue(arms(at + minute / 2, had = false))
    }

    @Test
    fun oneThatCameAfterItsHourIsNotKeptAsHad() {
        assertFalse(NoticeRules.keeps(at, at + 2 * minute, had = false))
        assertTrue(NoticeRules.keeps(at, at + 2 * minute, had = true))
        assertTrue(NoticeRules.keeps(at, at - minute, had = false))
    }

    @Test
    fun ofSeveralThatPassedForOneEventOnlyTheLastIsShown() {
        val late = listOf(
            Triple("a1", "junta", at - 60 * minute),
            Triple("a2", "junta", at),
            Triple("b1", "clase", at - 5 * minute),
        )
        assertEquals(setOf("a1"), NoticeRules.needless(late))
        assertEquals(emptySet<String>(), NoticeRules.needless(emptyList()))
    }

    /** A-61: signed out, or another account in; not another language, which is the same session. */
    @Test
    fun theRemindersLeaveWithTheirSession() {
        val ana = "https://boni.example.ts.net" to "token-de-ana"
        assertTrue(NoticeRules.leaves(ana, null))
        assertTrue(NoticeRules.leaves(ana, "https://boni.example.ts.net" to "token-de-bea"))
        assertFalse(NoticeRules.leaves(ana, ana))
        // No server from before: what the phone has is the page's own.
        assertFalse(NoticeRules.leaves(null, null))
        assertFalse(NoticeRules.leaves(null, ana))
    }

    @Test
    fun theServerIsAskedAgainSoonAndLessAndLess() {
        assertEquals(
            listOf(5L, 10L, 20L, 40L, 60L, null),
            (1..6).map { NoticeRules.retryIn(it)?.div(minute) },
        )
    }
}
