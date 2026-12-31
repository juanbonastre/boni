package io.github.juanbonastre.boni

import android.app.Application
import android.app.KeyguardManager
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The screen of a call (D-127) as Android 15 draws it with no phone (Robolectric): what can be read on it, and when. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "es-w320dp-h480dp")
class CallScreenTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val asked = CallAsked(
        "c-1", "Cierre de ejemplo", 0, "es", CallRules.LATER, "a_1",
        listOf(CallQuestion("s_1", 0, "yesNo", "¿Riego las plantas de ejemplo?", emptyList())),
    )

    private fun texts(v: View): List<String> = when (v) {
        is TextView -> listOf(v.text.toString())
        is ViewGroup -> (0 until v.childCount).flatMap { texts(v.getChildAt(it)) }
        else -> emptyList()
    }

    private fun seen(call: LiveCall): List<String> {
        Calls.live = call
        val window = Robolectric.buildActivity(CallActivity::class.java).setup()
        return texts(window.get().window.decorView).also { window.pause().stop().destroy() }
    }

    private fun talking(text: String, his: Boolean) = LiveCall(asked, "cuenta").apply {
        at = LiveCall.At.TALKING
        does = LiveCall.Does.SPEAKS
        words = LiveCall.Words(text, his)
    }

    @After
    fun over() {
        Calls.live = null
    }

    @Test
    fun whatBoniSaysIsReadAndALockedPhoneShowsNothingOfHis() {
        assertTrue("¿Riego las plantas de ejemplo?" in seen(talking("¿Riego las plantas de ejemplo?", his = true)))
        shadowOf(app.getSystemService(KeyguardManager::class.java)).setKeyguardLocked(true)
        val locked = seen(talking("¿Riego las plantas de ejemplo?", his = true))
        assertFalse(locked.any { "plantas" in it })
        assertTrue("Boni habla" in locked && "Colgar" in locked)
        assertTrue("Hola, soy Boni." in seen(talking("Hola, soy Boni.", his = false)))
    }

    @Test
    fun whateverKeepsItFromGoingOnIsSaidAtTheEnd() {
        val said = CallWhy.entries.map { why ->
            val call = talking("Has dicho: sí.", his = true).apply {
                at = LiveCall.At.OVER
                talked = true
                this.why = why
            }
            val seen = seen(call)
            assertTrue("$why", "Llamada terminada" in seen && Calls.said(app, why) in seen && "Seguir en Boni" in seen)
            assertFalse(seen.any { "Has dicho" in it })
            Calls.said(app, why)
        }
        assertEquals(CallWhy.entries.size, said.toSet().size)
    }

    @Test
    @Config(qualifiers = "en-w320dp-h480dp")
    fun inEnglishItIsSaidInEnglish() {
        val call = talking("", his = false).apply {
            at = LiveCall.At.OVER
            why = CallWhy.NOISE
        }
        assertTrue("It is very noisy and Boni did not hear you well." in seen(call))
    }
}
