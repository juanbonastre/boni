package io.github.juanbonastre.bonicalendar

import org.junit.Assert.assertEquals
import org.junit.Test

/** The window is made again when Android ends the page's process, and not for ever (Renderer.kt). */
class RendererTest {
    private val now = 10 * Renderer.SPAN_MS

    @Test
    fun aWindowInSightIsMadeAgainAtOnce() {
        assertEquals(Renderer.Then.NOW, Renderer.gone(visible = true, made = emptyList(), now = now))
        assertEquals(Renderer.Then.NOW, Renderer.gone(visible = true, made = listOf(now - 2, now - 1), now = now))
    }

    @Test
    fun aHiddenOneWaitsToBeLookedAt() {
        assertEquals(Renderer.Then.ON_RETURN, Renderer.gone(visible = false, made = emptyList(), now = now))
        assertEquals(Renderer.Then.ON_RETURN, Renderer.gone(visible = false, made = listOf(now, now, now), now = now))
    }

    @Test
    fun onceItKeepsEndingItStops() {
        assertEquals(Renderer.Then.STOP, Renderer.gone(visible = true, made = listOf(now - 9, now - 5, now), now = now))
    }

    @Test
    fun oldTimesDoNotCount() {
        val old = now - Renderer.SPAN_MS
        assertEquals(Renderer.Then.NOW, Renderer.gone(visible = true, made = listOf(old, now - 1, now), now = now))
        // The clock starts again with the phone.
        assertEquals(Renderer.Then.NOW, Renderer.gone(visible = true, made = listOf(now + 1, now + 2, now + 3), now = now))
    }
}
