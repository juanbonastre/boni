package io.github.juanbonastre.boni

import android.app.Application
import android.app.KeyguardManager
import android.content.Intent
import android.os.Looper
import android.os.SystemClock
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
import org.robolectric.annotation.GraphicsMode
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** The screen of a call (D-127) as Android 15 draws it with no phone (Robolectric): what can be read on it, and when. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "es-w320dp-h480dp")
class CallScreenTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val asked = CallAsked(
        "c-1", "Cierre de ejemplo", 0, "es", CallRules.LATER, "a_1",
        listOf(CallQuestion("s_1", 0, "yesNo", "¿Riego las plantas de ejemplo?", emptyList())),
    )

    /** What is written in it: what is empty or hidden is not there. */
    private fun views(v: View): List<TextView> = when {
        v.visibility != View.VISIBLE -> emptyList()
        v is TextView -> listOf(v)
        v is ViewGroup -> (0 until v.childCount).flatMap { views(v.getChildAt(it)) }
        else -> emptyList()
    }

    private fun <T> open(call: LiveCall, look: (View) -> T): T {
        Calls.live = call
        val window = Robolectric.buildActivity(CallActivity::class.java).setup()
        return look(window.get().window.decorView).also { window.pause().stop().destroy() }
    }

    private fun seen(call: LiveCall): List<String> = open(call) { v -> views(v).map { it.text.toString() } }

    private fun listening(asking: CallTalk.Asking) = talking("", his = false).apply {
        does = LiveCall.Does.LISTENS
        this.asking = asking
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
    fun whileHeIsListenedToTheAnswersAreTouchedAndTheTouchCounts() {
        val yesNo = CallTalk.Asking("¿Riego las plantas de ejemplo?", listOf("Sí", "No"), his = true)
        open(listening(yesNo)) { v ->
            val all = views(v)
            // The second of two touches on the answer before is not for this one.
            all.single { it.text.toString() == "No" }.performClick()
            assertEquals(-1, yesNo.picked)
            assertTrue(all.map { it.text.toString() }.containsAll(listOf("Te escucho", "¿Riego las plantas de ejemplo?", "Altavoz", "Colgar")))
            SystemClock.sleep(600)
            all.single { it.text.toString() == "No" }.performClick()
        }
        assertEquals(1, yesNo.picked)
        // Drawn again for the same question, the button under his finger is the same one.
        val again = CallTalk.Asking("¿Cuál?", listOf("Una de ejemplo", "Otra de ejemplo", "Ninguna"))
        open(listening(again)) { v ->
            val before = views(v).filter { it.text.toString() in again.names }
            Calls.changed!!.invoke()
            assertEquals(3, before.size)
            assertEquals(before, views(v).filter { it.text.toString() in again.names })
        }
        // While Boni speaks there is nothing to answer yet.
        assertFalse("Sí" in seen(talking("Hola, soy Boni.", his = false)))
    }

    private fun wave(v: View): CallWave? = v as? CallWave ?: (v as? ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { wave(g.getChildAt(it)) } }

    private fun press(v: View, name: String) {
        // The name under a round button is touched with it.
        val b = views(v).single { it.text.toString() == name }
        (if (b.isClickable) b else b.parent as View).performClick()
    }

    @Test
    fun theVoiceIsBonisOrHisAndMovesWithIt() {
        val call = talking("Hola, soy Boni.", his = false)
        open(call) { v ->
            assertEquals(CallWave.Looks.BONI, wave(v)!!.looks)
            call.does = LiveCall.Does.LISTENS
            call.loud = 0.7f
            Calls.changed!!.invoke()
            assertEquals(CallWave.Looks.HIS, wave(v)!!.looks)
            assertEquals(0.7f, wave(v)!!.loud())
        }
        // As it rings nobody talks yet.
        assertFalse(open(LiveCall(asked, "cuenta")) { wave(it)!!.isShown })
    }

    @Test
    @Config(qualifiers = "es-w390dp-h800dp")
    fun whatItHearsHimSayIsReadAsHeSaysItAndStaysWithItsQuestion() {
        val call = listening(CallTalk.Asking("¿Riego las plantas de ejemplo?", listOf("Sí", "No"), his = true)).apply { heard = "pues creo que" }
        assertTrue("pues creo que" in seen(call))
        call.past = LiveCall.Past("¿Te viene bien ahora?", "Sí, dime")
        assertTrue(seen(call).containsAll(listOf("¿Te viene bien ahora?", "Sí, dime")))
        shadowOf(app.getSystemService(KeyguardManager::class.java)).setKeyguardLocked(true)
        assertFalse(seen(call).any { "pues" in it || "plantas" in it || "dime" in it })
    }

    @Test
    fun twoQuickTouchesOnTakingItDoNotHangItUp() {
        val call = LiveCall(asked, "cuenta")
        open(call) { v ->
            assertTrue(views(v).map { it.text.toString() }.containsAll(listOf("Boni te llama", "Cierre de ejemplo", "Ahora no", "Contestar")))
            call.at = LiveCall.At.TALKING
            Calls.changed!!.invoke()
            press(v, "Colgar")
            assertFalse(call.ended)
            SystemClock.sleep(600)
            press(v, "Colgar")
            assertTrue(call.ended)
        }
    }

    @Test
    fun aPressOnHangingUpIsNotLostWhenThePhoneChangesWhereItIsHeard() {
        val call = talking("Hola, soy Boni.", his = false)
        open(call) { v ->
            val before = views(v).filter { it.text.toString() in listOf("Altavoz", "Colgar") }
            call.speaker = true
            Calls.changed!!.invoke()
            assertEquals(before, views(v).filter { it.text.toString() in listOf("Altavoz", "Colgar") })
            val info = (before[0].parent as View).createAccessibilityNodeInfo()
            assertTrue(info.isCheckable && info.isChecked)
        }
    }

    @Test
    fun turnedHalfwayTheQuestionIsStillThereAndItsAnswersCount() {
        val asking = CallTalk.Asking("¿Te viene bien ahora?", listOf("Sí", "No"))
        Calls.live = listening(asking)
        val window = Robolectric.buildActivity(CallActivity::class.java).setup()
        fun beside() = window.get().window.decorView.let { v ->
            val at = IntArray(2).also { wave(v)!!.getLocationOnScreen(it) }
            val words = IntArray(2).also { a -> views(v).single { it.text.toString() == asking.text }.getLocationOnScreen(a) }
            words[0] >= at[0] + wave(v)!!.width
        }
        assertFalse(beside())
        RuntimeEnvironment.setQualifiers("w480dp-h320dp-land")
        window.configurationChange()
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(beside())
        SystemClock.sleep(600)
        press(window.get().window.decorView, "Sí")
        assertEquals(0, asking.picked)
        window.pause().stop().destroy()
    }

    @Test
    fun unlockedWithItInFrontHisQuestionIsRead() {
        val lock = shadowOf(app.getSystemService(KeyguardManager::class.java))
        lock.setKeyguardLocked(true)
        open(listening(CallTalk.Asking("¿Riego las plantas de ejemplo?", listOf("Sí", "No"), his = true))) { v ->
            assertFalse(views(v).any { "plantas" in it.text })
            lock.setKeyguardLocked(false)
            app.sendBroadcast(Intent(Intent.ACTION_USER_PRESENT))
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue(views(v).any { "plantas" in it.text })
        }
    }

    /** `CallVoice` with the phone's microphone stood in for, which gives nothing but silence. */
    private fun hears(asking: CallTalk.Asking, wait: Long = 60_000, then: (LiveCall) -> Unit): Result<CallTalk.Words> {
        val call = talking("", his = false)
        val voice = CallVoice(app, call)
        val got = Executors.newSingleThreadExecutor().submit<Result<CallTalk.Words>> { runCatching { voice.listen(wait, wait, asking) } }
        while (call.asking == null && !got.isDone) Thread.sleep(5)
        then(call)
        return got.get(10, TimeUnit.SECONDS).also { voice.close() }
    }

    @Test
    fun aTouchEndsTheListeningAndKeepsWhetherThePhoneWasLocked() {
        val lock = shadowOf(app.getSystemService(KeyguardManager::class.java))
        for (locked in listOf(true, false)) {
            lock.setKeyguardLocked(locked)
            val asking = CallTalk.Asking("¿Riego?", listOf("Sí", "No"), his = true)
            val words = hears(asking) { asking.pick(1) }.getOrThrow()
            assertEquals(1, words.picked)
            assertEquals(locked, words.locked)
        }
    }

    @Test
    fun hungUpWhileHeIsListenedToItEnds() {
        val e = hears(CallTalk.Asking("¿Riego?", listOf("Sí", "No"))) { it.ended = true }.exceptionOrNull()
        assertTrue("$e", e is CallTalk.Ended)
    }

    @Test
    fun aLockedPhoneShowsNeitherTheQuestionNorHisOptions() {
        shadowOf(app.getSystemService(KeyguardManager::class.java)).setKeyguardLocked(true)
        val one = seen(listening(CallTalk.Asking("¿Qué riego?", listOf("Las de ejemplo", "Ninguna"), his = true, hisNames = true)))
        assertFalse(one.any { "riego" in it || "ejemplo" in it && it != asked.name || it == "Ninguna" })
        val yesNo = seen(listening(CallTalk.Asking("¿Las riego?", listOf("Sí", "No"), his = true, trouble = CallWhy.NOISE)))
        assertFalse(yesNo.any { "riego" in it })
        assertTrue(yesNo.containsAll(listOf("Hay mucho ruido", "No te oigo bien. Dilo más cerca o tócalo aquí.", "Sí", "No")))
    }

    @Test
    fun whatWentWrongIsReadWithTheQuestionUnderIt() {
        fun of(why: CallWhy, vararg names: String) = seen(listening(CallTalk.Asking("¿Te viene bien ahora?", names.toList(), trouble = why)))
        for (why in listOf(CallWhy.NOISE, CallWhy.NOT_UNDERSTOOD, CallWhy.NO_MICROPHONE)) {
            val touch = of(why, "Sí", "No")
            assertTrue("$why", "¿Te viene bien ahora?" in touch && touch.any { "aquí" in it } && "Te escucho" !in touch)
            assertFalse("$why", of(why).any { "aquí" in it })
        }
    }

    @Test
    @Config(qualifiers = "es-w640dp-h320dp-land")
    @GraphicsMode(GraphicsMode.Mode.NATIVE) // Its letters measured as a phone's are.
    fun onItsSideTheAnswersAndTheButtonsAreInSight() {
        open(listening(CallTalk.Asking("¿Te viene bien ahora?", listOf("Sí", "No"), trouble = CallWhy.NOISE))) { v ->
            for (name in listOf("Sí", "No", "Altavoz", "Colgar")) {
                val b = views(v).single { it.text.toString() == name }
                val seen = android.graphics.Rect()
                assertTrue(name, b.getGlobalVisibleRect(seen) && seen.height() == b.height)
            }
        }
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
    fun atTheEndOfATryItSaysHowLongHeWaited() {
        fun end(trial: Boolean) = seen(LiveCall(asked.copy(trial = trial), "cuenta").apply {
            at = LiveCall.At.OVER
            talked = true
            replies.addAll(listOf(LiveCall.Reply(540, 140, 40), LiveCall.Reply(540, 340, 240)))
        })
        assertTrue(end(trial = true).any { it.replace(',', '.').let { s -> listOf("en 0.8 s", "0.5 en esperar", "0.2 en entenderte", "0.1 en preparar").all(s::contains) } })
        assertFalse(end(trial = false).any { "de media" in it })
    }

    @Test
    fun atTheEndOfAKeptTryHeSaysHowItWent() {
        fun over(kept: Boolean) = LiveCall(asked.copy(trial = true), "cuenta").apply {
            at = LiveCall.At.OVER
            talked = true
            if (kept) trace = CallTrace(app.cacheDir, 0)
        }
        assertFalse("¿Cómo ha ido?" in seen(over(kept = false)))
        val call = over(kept = true)
        open(call) { v ->
            assertTrue(views(v).map { it.text.toString() }.containsAll(listOf("¿Cómo ha ido?", "Bien", "Regular", "Mal")))
            SystemClock.sleep(1_000)
            press(v, "Regular")
            assertEquals(listOf("Regular"), views(v).filter { it.isSelected }.map { it.text.toString() })
        }
        assertEquals("fair", CallTrials.MARKS[call.mark])
        // Its screen made again, it is still said.
        open(call) { v -> assertEquals(listOf("Regular"), views(v).filter { it.isSelected }.map { it.text.toString() }) }
    }

    @Test
    @Config(qualifiers = "en-w320dp-h480dp")
    fun inEnglishItIsSaidInEnglish() {
        val call = talking("", his = false).apply {
            at = LiveCall.At.OVER
            why = CallWhy.NOISE
        }
        assertTrue("It is very noisy and Boni did not hear you well." in seen(call))
        val asking = CallTalk.Asking("Is now a good time?", listOf("Yes", "No"), trouble = CallWhy.NOISE)
        assertTrue(seen(listening(asking)).containsAll(listOf("It is very noisy", "I cannot hear you well. Say it closer, or touch it here.", "Speaker", "Yes")))
        val tried = LiveCall(asked.copy(trial = true), "cuenta").apply {
            at = LiveCall.At.OVER
            trace = CallTrace(app.cacheDir, 0)
        }
        assertTrue(seen(tried).containsAll(listOf("How did it go?", "Well", "So-so", "Badly")))
    }
}
