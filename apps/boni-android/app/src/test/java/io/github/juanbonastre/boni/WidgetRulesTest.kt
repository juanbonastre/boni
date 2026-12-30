package io.github.juanbonastre.boni

import io.github.juanbonastre.boni.WidgetRules.Shows
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Locale

/** What a home-screen widget shows after each try at drawing it (task 317). */
class WidgetRulesTest {
    private val account = "https://boni.example.ts.net ejemplo"
    private val t = WidgetRules.Try(7, account, "monthly-spending")
    private val madrid = ZoneId.of("Europe/Madrid")
    private fun at(day: Int, hour: Int, minute: Int) =
        LocalDateTime.of(2026, 12, day, hour, minute).atZone(madrid).toInstant().toEpochMilli()

    @Test
    fun aPictureWithNumbersTakesThePlaceOfTheLastOne() {
        assertEquals(Shows.NEW, WidgetRules.after(t, account, t.chartId, 6, of = 20, had = 10))
        assertEquals(Shows.NEW, WidgetRules.after(t, account, t.chartId, 0, of = 20, had = null))
    }

    @Test
    fun aFailedDrawingLeavesTheLastGoodPicture() {
        assertEquals(Shows.LAST, WidgetRules.after(t, account, t.chartId, 6, of = null, had = 10))
        assertEquals(Shows.TEXT, WidgetRules.after(t, account, t.chartId, 0, of = null, had = null))
    }

    @Test
    fun nothingIsDrawnOnceItsAccountHasLeft() {
        assertEquals(Shows.NOTHING, WidgetRules.after(t, null, t.chartId, 0, of = 20, had = null))
        assertEquals(Shows.NOTHING, WidgetRules.after(t, "$account.2", t.chartId, 0, of = 20, had = null))
    }

    @Test
    fun aDrawingOfAnotherChartOrOlderThanTheOneShownIsLeft() {
        assertEquals(Shows.NOTHING, WidgetRules.after(t, account, "eating-out", 0, of = 20, had = null))
        assertEquals(Shows.NOTHING, WidgetRules.after(t, account, t.chartId, 8, of = 20, had = 30))
    }

    @Test
    fun aKeptPictureSaysItsHourWhenItIsNotOfToday() {
        val es = Locale.forLanguageTag("es")
        assertNull(WidgetRules.since(at(24, 0, 1), at(24, 23, 59), madrid, es))
        assertEquals("24 dic, 18:30", WidgetRules.since(at(24, 18, 30), at(25, 0, 1), madrid, es))
        assertEquals("24 Dec, 18:30", WidgetRules.since(at(24, 18, 30), at(25, 9, 0), madrid, Locale.UK))
    }

    @Test
    fun whatWasTypedAndWaitsIsNotAFigure() {
        assertTrue(WidgetRules.figures("charts.json"))
        assertTrue(WidgetRules.figures("chart-monthly-spending--comida.json"))
        assertTrue(WidgetRules.figures(TodayRules.FILE))
        assertTrue(WidgetRules.figures(ListRules.View("t_pago", "v_proximos").file))
        for (kept in listOf(Shell.QUEUE_FILE, Shell.UNSENT_FILE, TodayRules.TICKS_FILE, "pages.json")) assertFalse(WidgetRules.figures(kept))
    }
}
