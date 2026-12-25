package io.github.juanbonastre.bonicalendar

import android.content.Intent
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** An old intent given again opens nothing (Launch.kt). */
class LaunchTest {
    @Test
    fun onlyATapOfNowOpensItsEvent() {
        val tap = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        assertTrue(Launch.fresh(false, tap))
        assertFalse(Launch.fresh(true, tap))
        assertFalse(Launch.fresh(false, tap or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
    }
}
