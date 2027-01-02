package io.github.juanbonastre.boni

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LauncherTest {
    @Test
    fun onlyShortcutsChartsAndTheConversationCanBeTargets() {
        assertTrue(Launcher.valid("shortcut:cafe-2"))
        assertTrue(Launcher.valid("chart:monthly-spending"))
        // Boni's circle and its home-screen widget (task 115).
        assertTrue(Launcher.valid("chat"))
        assertFalse(Launcher.valid("chat:x"))
        assertFalse(Launcher.valid("settings"))
        assertFalse(Launcher.valid("chart:../x"))
        assertFalse(Launcher.valid("shortcut:"))
    }

    @Test
    fun aNoticeOpensItsRunWhichIsNeverALaunchersEntry() {
        val run = About("a_01jx8p3k5m", "7a2cb856-3581").screen
        assertEquals("run:a_01jx8p3k5m:7a2cb856-3581", run)
        assertTrue(Launcher.opens(run))
        assertFalse(Launcher.valid(run))
        assertTrue(Launcher.opens("chart:monthly-spending"))
        assertTrue(Launcher.opens("today")) // the notice of what was left undone's
        assertTrue(Launcher.opens("today:widget")) // the widget of the day's
        assertTrue(Launcher.opens("view:t_pago:v_proximos")) // the widget of a view's
        assertFalse(Launcher.valid("view:t_pago:v_proximos")) // no launcher's entry is one
        assertFalse(Launcher.valid("today"))
        assertFalse(Launcher.valid("today:widget"))
        assertFalse(Launcher.opens("run:a_1"))
        assertFalse(Launcher.opens("run:<b>x</b>:r_1"))
        assertFalse(Launcher.opens("settings"))
    }

    @Test
    fun anOldIntentGivenAgainOpensNothing() {
        val tap = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        assertTrue(Launcher.fresh(false, tap))
        // The window made again by Android, and the app opened from the recent apps.
        assertFalse(Launcher.fresh(true, tap))
        assertFalse(Launcher.fresh(false, tap or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
    }

    @Test
    fun idsRoundTrip() {
        assertEquals("boni:chart:eating-out", Launcher.idOf("chart:eating-out"))
        assertEquals("chart:eating-out", Launcher.targetOf("boni:chart:eating-out"))
        assertNull(Launcher.targetOf("other:chart:eating-out"))
    }

    @Test
    fun theIconsLetter() {
        assertEquals("C", Launcher.initial("café"))
        assertEquals("1", Launcher.initial("  1,60 € café"))
        assertEquals("B", Launcher.initial("·"))
    }
}
