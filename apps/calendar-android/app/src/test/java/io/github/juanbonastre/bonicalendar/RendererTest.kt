package io.github.juanbonastre.bonicalendar

import org.junit.Assert.assertEquals
import org.junit.Test

/** The window is made again when Android ends the page's process, and not for ever (Renderer.kt). */
class RendererTest {
    @Test
    fun aWindowInSightIsMadeAgainAtOnce() {
        assertEquals(Renderer.Then.NOW, Renderer.gone(broke = false, visible = true, since = null))
        assertEquals(Renderer.Then.NOW, Renderer.gone(broke = true, visible = true, since = null))
        assertEquals(Renderer.Then.NOW, Renderer.gone(broke = true, visible = true, since = Renderer.AGAIN_MS))
        // Its memory taken twice in a row is not the page's fault.
        assertEquals(Renderer.Then.NOW, Renderer.gone(broke = false, visible = true, since = 0))
    }

    @Test
    fun aHiddenOneWaitsToBeLookedAt() {
        assertEquals(Renderer.Then.ON_RETURN, Renderer.gone(broke = false, visible = false, since = null))
        assertEquals(Renderer.Then.ON_RETURN, Renderer.gone(broke = true, visible = false, since = 0))
    }

    @Test
    fun aPageThatBreaksEachTimeItOpensIsLeftToClose() {
        assertEquals(Renderer.Then.CLOSE, Renderer.gone(broke = true, visible = true, since = Renderer.AGAIN_MS - 1))
    }
}
