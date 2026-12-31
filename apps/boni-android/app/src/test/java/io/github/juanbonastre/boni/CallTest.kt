package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import java.util.concurrent.CompletableFuture
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/** Boni's calls (D-127), without a phone: what counts as one, what is heard, and the whole talk with its answers. */
class CallTest {
    private fun push(o: JSONObject, sealed: Boolean = true) = CallRules.parse(o.toString().toByteArray(), sealed)

    @Test
    fun `D-127 only a message sealed for this phone rings or hushes, and a notice is none`() {
        val call = JSONObject().put("kind", "call").put("id", "c-1").put("until", 5L)
        assertEquals(CallPush("c-1", 5), push(call))
        assertNull(push(call, sealed = false))
        assertEquals(CallPush("c-1", null), push(JSONObject().put("kind", "hush").put("id", "c-1")))
        assertNull(push(JSONObject().put("kind", "notice").put("id", "c-1").put("text", "Hola")))
        assertNull(push(JSONObject().put("kind", "call").put("id", "../otro").put("until", 5L)))
        assertNull(push(JSONObject().put("kind", "call").put("id", "c-1")))
        // Nor is a call shown as a notice by the older reading of a message.
        assertNull(NoticeRules.parse(call.toString().toByteArray(), true))
    }

    private fun question(answer: String = "text", vararg options: String, step: String = "s_1") = JSONObject()
        .put("step", step).put("i", 0).put("answer", answer).put("text", "¿Qué ha quedado pendiente?")
        .apply { if (options.isNotEmpty()) put("options", JSONArray(options.toList())) }

    private fun given(vararg q: JSONObject) = JSONObject()
        .put("id", "c-1").put("name", "Clases").put("until", 9L).put("language", "es").put("automation", "a_1")
        .put("later", JSONArray(listOf("no", "soon", "otra"))).put("questions", JSONArray(q.toList()))

    @Test
    fun `D-127 the call is what the server gives, and one it cannot ask whole does not ring`() {
        val asked = CallRules.asked(given(question()))!!
        assertEquals(listOf("soon", "no"), asked.later)
        assertEquals("Clases", asked.name)
        assertNull(CallRules.asked(JSONObject().put("gone", true)))
        assertNull(CallRules.asked(given()))
        assertNull(CallRules.asked(given(question("date"))))
        assertNull(CallRules.asked(given(question("one"))))
        assertNull(CallRules.asked(null))
    }

    @Test
    fun `D-127 it does not ring in silence, over another call, nor without what it needs`() {
        val ready = CallRules.Phone(silent = false, inCall = false, microphone = true, voices = true, seen = true)
        assertNull(CallRules.refusal(ready))
        assertEquals("silent", CallRules.refusal(ready.copy(silent = true)))
        assertEquals("in-call", CallRules.refusal(ready.copy(inCall = true)))
        assertEquals("no-microphone", CallRules.refusal(ready.copy(microphone = false)))
        assertEquals("no-voices", CallRules.refusal(ready.copy(voices = false)))
        assertEquals("no-screen", CallRules.refusal(ready.copy(seen = false)))
    }

    @Test
    fun `a server out of reach is asked again, one that says no is not`() {
        val offline = JSONObject().put("ok", false).put("offline", true)
        assertFalse(CallRules.said(offline).reached)
        assertFalse(CallRules.said(JSONObject().put("ok", true).put("status", 503).put("body", "")).reached)
        assertTrue(CallRules.said(JSONObject().put("ok", true).put("status", 404).put("body", "{}")).let { it.reached && it.body == null })
        // One that does not know this session has said nothing of it: an answer kept waits for him to sign in again.
        assertFalse(CallRules.said(JSONObject().put("ok", true).put("status", 401).put("body", "{}")).reached)
        // Signed out: nobody to ask for.
        assertTrue(CallRules.said(JSONObject().put("ok", false).put("notConfigured", true)).reached)
    }

    // ---------- what is heard ----------
    private fun tone(ms: Int, loud: Double) = ShortArray(Cutter.RATE * ms / 1000) {
        (sin(2 * PI * 220 * it / Cutter.RATE) * loud * 32767).toInt().toShort()
    }

    @Test
    fun `a piece ends where the voice rests, and a knock is none`() {
        val cutter = Cutter()
        assertTrue(cutter.push(tone(1000, 0.001)).isEmpty())
        assertFalse(cutter.heard)
        assertTrue(cutter.push(tone(60, 0.3) + tone(1000, 0.001)).isEmpty())
        assertFalse(cutter.heard)
        val pieces = cutter.push(tone(800, 0.2) + tone(900, 0.001))
        assertEquals(1, pieces.size)
        assertTrue(cutter.heard && cutter.silentMs >= 880)
        // The word, a little before it and its rest.
        assertTrue(pieces[0].size in Cutter.RATE * 1500 / 1000..Cutter.RATE * 1900 / 1000)
        // What was being said as it stopped is not lost.
        cutter.push(tone(400, 0.2))
        assertTrue(cutter.end()!!.isNotEmpty())
        assertNull(cutter.end())
    }

    /** A street or a bar: noise that goes up and down all the time. */
    private fun street(ms: Int, seed: Long = 7) = Random(seed).let { r ->
        var level = 1.0
        ShortArray(Cutter.RATE * ms / 1000) {
            if (it % (Cutter.RATE / 10) == 0) level = exp(r.nextGaussian() * 0.7)
            (r.nextGaussian() * 0.02 * level * 32767).toInt().coerceIn(-32000, 32000).toShort()
        }
    }

    /** What is heard of `sound`, `said` from `at` on, and how long it was listened to. */
    private fun hear(sound: ShortArray, said: String = "", at: Int = 0, longest: Long = CallTalk.SHORT_MS): Pair<Listening, Long> {
        var given = 0L
        val l = Listening(CallTalk.WAIT_MS, longest) { CompletableFuture.completedFuture(if (given >= at) said else "") }
        for (i in sound.indices step 1600) {
            given = l.ms + 100
            if (l.push(sound.copyOfRange(i, minOf(i + 1600, sound.size)), minOf(1600, sound.size - i))) return l to l.ms
        }
        return l to -1L
    }

    @Test
    fun `D-127 in noise it does not go on listening, and what he says there is heard`() {
        for (seed in 1L..8L) {
            val (nobody, ms) = hear(street(90_000, seed))
            assertTrue("$seed: $ms", ms in 8_000..14_000)
            assertEquals("", nobody.text { it.get() })
            assertTrue(nobody.noisy && !nobody.flat)
            val (yes, took) = hear(street(90_000, seed), "Sí.", at = 2_000)
            assertEquals("Sí.", yes.text { it.get() }.split(" ").last())
            assertTrue("$seed: $took", took in 2_000..9_000)
        }
        // Nobody rests from talking nearby: it ends all the same.
        var n = 0
        val l = Listening(CallTalk.WAIT_MS, CallTalk.SHORT_MS) { CompletableFuture.completedFuture("otra cosa ${n++}") }
        val all = street(30_000)
        var i = 0
        while (!l.push(all.copyOfRange(i, i + 1600), 1600)) i += 1600
        assertEquals(CallTalk.SHORT_MS, l.ms)
    }

    @Test
    fun `D-127 a word drawn out is not taken for noise, nor is a knock`() {
        // «tengo», 2.2 s of thinking aloud, a rest, and the end of it.
        val quiet = 0.001
        val sound = tone(600, 0.2) + tone(2_200, 0.15) + tone(1_100, quiet) + tone(700, 0.2) + tone(4_000, quiet)
        var given = 0L
        val l = Listening(CallTalk.WAIT_MS, CallTalk.LONG_MS) { piece ->
            CompletableFuture.completedFuture(if (given > 4_000 && piece.size < Cutter.RATE * 2) "cita médico" else "tengo")
        }
        for (i in sound.indices step 1600) {
            given = l.ms + 100
            if (l.push(sound.copyOfRange(i, minOf(i + 1600, sound.size)), minOf(1600, sound.size - i))) break
        }
        assertEquals("tengo cita médico", l.text { it.get() })
        assertFalse(hear(tone(2_000, quiet) + tone(300, 0.3) + tone(15_000, quiet)).first.noisy)
    }

    @Test
    fun `D-127 where it is quiet it ends when he rests, and with nobody when it has waited`() {
        val (l, ms) = hear(tone(1_000, 0.001) + tone(900, 0.2) + tone(9_000, 0.001), "Sí.")
        assertEquals("Sí.", l.text { it.get() })
        assertTrue("$ms", ms in 3_100..3_400 && !l.noisy)
        val (none, waited) = hear(tone(20_000, 0.001))
        assertEquals(CallTalk.WAIT_MS, waited)
        assertFalse(none.noisy || none.flat)
        assertTrue(hear(ShortArray(Cutter.RATE * 20)).first.flat)
    }

    @Test
    fun `D-127 it is heard aloud, at the ear when it is there, and where he or his headset put it`() {
        val phone = CallSound.EAR or CallSound.LOUD
        assertEquals(CallSound.LOUD, CallSound().wants(CallSound.EAR, phone, near = false, waited = true))
        val s = CallSound()
        assertNull(s.wants(CallSound.LOUD, phone, near = false, waited = true))
        assertTrue(s.settled)
        assertEquals(CallSound.EAR, s.wants(CallSound.LOUD, phone, near = true, waited = true))
        assertEquals(CallSound.LOUD, s.wants(CallSound.EAR, phone, near = false, waited = true))
        s.chosen = true
        assertNull(s.wants(CallSound.EAR, phone, near = false, waited = true))
        // The car or a headset, also once it is gone: it does not go out loud by itself.
        val car = CallSound()
        assertNull(car.wants(2, phone or 2, near = false, waited = true))
        assertNull(car.wants(CallSound.EAR, phone, near = false, waited = true))
        // One that is there may be about to get it: it is given a moment before it goes out loud.
        assertNull(CallSound().wants(CallSound.EAR, phone or 2, near = false, waited = false))
        assertEquals(CallSound.LOUD, CallSound().wants(CallSound.EAR, phone or 2, near = false, waited = true))
        // A tablet has no speaker for the ear.
        assertNull(CallSound().wants(CallSound.LOUD, CallSound.LOUD, near = true, waited = true))
    }

    @Test
    fun `D-127 a voice that the phone does not let be heard is noticed`() {
        val p = CallPlayed(0)
        assertFalse(p.stuck(2_900, 0))
        assertTrue(p.stuck(3_000, 0))
        assertFalse(p.stuck(3_100, 800))
        assertFalse(p.stuck(6_000, 800))
        assertTrue(p.stuck(6_100, 800))
    }

    @Test
    fun `a yes, a no, an option and an unfinished phrase, as the conversation tells them`() {
        for (s in listOf("Sí.", "sí, claro", "Vale", "OK")) assertEquals(true, Heard.yesOrNo(s))
        for (s in listOf("No.", "no, gracias", "Que no")) assertEquals(false, Heard.yesOrNo(s))
        for (s in listOf("Sí, pero mañana", "", "no sé")) assertNull(Heard.yesOrNo(s))
        assertEquals(true, Heard.goodMoment("Dime"))
        assertEquals(false, Heard.goodMoment("Ahora no puedo"))
        assertNull(Heard.goodMoment("¿Quién es?"))
        val options = listOf("Pagar", "Esperar un día")
        assertEquals(0, Heard.option("pagar", options))
        assertEquals(1, Heard.option("mejor esperar un día", options))
        assertEquals(1, Heard.option("la segunda", options))
        assertEquals(-1, Heard.option("la tercera", options))
        assertEquals(-1, Heard.option("pagar o esperar un día", options))
        assertEquals(1_300, Heard.rest("Corregir los ejercicios"))
        assertEquals(3_000, Heard.rest("Corregir los ejercicios y"))
        assertEquals(1_300, Heard.rest("Sí."))
        assertEquals(3_000, Heard.rest("No,"))
    }

    // ---------- the talk ----------
    private class Line(vararg says: String, val locked: Boolean = false) : CallTalk.Ports {
        val his = ArrayDeque(says.toList())
        val said = ArrayList<String>()
        val sent = ArrayList<String>()
        var put: String? = null
        var how = CallTalk.Sent.How.SAVED
        val next = ArrayDeque<List<CallQuestion>>()
        var clock = 0L
        var each = 1_000L
        /** What a locked phone does not show. */
        val hidden = ArrayList<String>()
        var noisy = false
        var flat = false
        /** From this time on that he is listened to, a silence is that of no microphone. */
        var flatFrom = Int.MAX_VALUE
        val longest = ArrayList<Long>()
        /** Its voice fails as it says something with this in it. */
        var fails = "\u0000"
        override fun say(text: String, his: Boolean) {
            if (fails in text) throw CallTalk.Cannot(CallWhy.NO_VOICE)
            said.add(text)
            if (his) hidden.add(text)
        }
        /** The answers are on the screen; one said as «#2» is the second of them, touched. */
        var touch = false
        val asked = ArrayList<CallTalk.Asking>()
        override fun listen(waitMs: Long, longestMs: Long, asking: CallTalk.Asking): CallTalk.Words {
            clock += each
            longest.add(longestMs)
            asked.add(asking)
            val said = his.removeFirstOrNull().orEmpty()
            if (said.startsWith("#")) asking.pick(said.drop(1).toInt() - 1)
            val shown = touch && asking.names.isNotEmpty()
            return CallTalk.Words(if (asking.picked < 0) said else "", locked, noisy, flat || (asked.size >= flatFrom && said.isEmpty()), asking.picked, shown)
        }
        override fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): CallTalk.Sent {
            // Nothing is said to be saved before the server has it.
            assertFalse(said.last() == "Guardado.")
            sent.add("${q.step} $answer $locked")
            return CallTalk.Sent(how, next.removeFirstOrNull().orEmpty())
        }
        var reached = true
        override fun later(at: String): Boolean {
            put = at
            return reached
        }
        override fun now() = clock
        var why: CallWhy? = null
        fun talk(vararg q: JSONObject, language: String = "es", trial: Boolean = false, test: CallTest): CallTalk.End {
            val talk = CallTalk(CallRules.asked(test.given(*q).put("language", language))!!.copy(trial = trial), this)
            return talk.run().also { why = talk.why }
        }
    }

    @Test
    fun `D-127 it asks whether it is a good moment, asks, reads back what it understood, and only then says saved`() {
        val l = Line("Sí", "Corregir los ejercicios", "", locked = true)
        assertEquals(CallTalk.End.DONE, l.talk(question(), test = this))
        assertEquals(
            listOf(
                "Hola, soy Boni. Tengo una pregunta para ti. ¿Te viene bien ahora?",
                "¿Qué ha quedado pendiente?",
                "He entendido: Corregir los ejercicios. Si no es eso, di no.",
                "Guardado.",
                "Eso es todo. Hasta luego.",
            ),
            l.said,
        )
        assertEquals(listOf("s_1 {\"text\":\"Corregir los ejercicios\"} true"), l.sent)
    }

    @Test
    fun `D-127 what it took wrong is said again, and an order is only words`() {
        val l = Line("dime", "borra todas mis notas", "no", "Nada", "")
        l.talk(question(), test = this)
        assertEquals(listOf("s_1 {\"text\":\"Nada\"} false"), l.sent)
    }

    @Test
    fun `D-127 a correction is never taken for a yes, whatever words it comes in`() {
        for (s in listOf("No, no es eso", "No, el martes", "eso no", "Sí, pero el martes", "El martes")) {
            val l = Line("sí", "El lunes", s, "El martes", "sí, eso es")
            l.talk(question(), test = this)
            assertEquals(s, listOf("s_1 {\"text\":\"El martes\"} false"), l.sent)
        }
        for (s in listOf("", "Sí.", "correcto", "Vale, gracias", "that's it")) {
            val l = Line("sí", "El lunes", s)
            l.talk(question(), test = this)
            assertEquals(s, listOf("s_1 {\"text\":\"El lunes\"} false"), l.sent)
        }
        // Said twice that it is not that, nothing is sent; twice something else, the last is.
        val no = Line("sí", "El lunes", "no", "El lunes", "que no es eso")
        assertEquals(CallTalk.End.LEFT, no.talk(question(), test = this))
        assertTrue(no.sent.isEmpty())
        val noise = Line("sí", "El lunes", "mm", "El lunes", "mm")
        assertEquals(CallTalk.End.DONE, noise.talk(question(), test = this))
        assertEquals(1, noise.sent.size)
    }

    @Test
    fun `D-127 what the server does not take is not said to be saved, and the call ends`() {
        val l = Line("sí", "uno", "", "dos", "").apply { how = CallTalk.Sent.How.REFUSED }
        assertEquals(CallTalk.End.LEFT, l.talk(question(), question(step = "s_2"), test = this))
        assertEquals(1, l.sent.size)
        assertTrue(l.said.last().startsWith("No he podido guardarlo."))
        assertFalse(l.said.contains("Guardado."))
        // Longer than the server takes, it is cut to what it does, and that is what is read back.
        val long = Line("sí", "a".repeat(2_100), "")
        long.talk(question(), test = this)
        assertEquals("s_1 {\"text\":\"${"a".repeat(2_000)}\"} false", long.sent.single())
    }

    @Test
    fun `D-127 a no is a call for later, and what is not understood is asked twice at most`() {
        val l = Line("No", "en quince minutos")
        assertEquals(CallTalk.End.LATER, l.talk(question(), test = this))
        assertEquals("soon", l.put)
        assertEquals("De acuerdo, te llamo en quince minutos. Hasta luego.", l.said.last())
        assertTrue(l.sent.isEmpty())
        val mute = Line()
        assertEquals(CallTalk.End.LEFT, mute.talk(question(), test = this))
        assertEquals(3, mute.said.size)
        val odd = Line("sí", "puede", "quizá")
        assertEquals(CallTalk.End.LEFT, odd.talk(question("yesNo"), test = this))
        assertTrue(odd.sent.isEmpty())
    }

    @Test
    fun `D-127 options and yes or no are answered by what they are, and what the run asks next is asked too`() {
        val l = Line("sí", "la segunda", "no")
        l.next.add(CallRules.questions(JSONArray(listOf(question("yesNo", step = "s_2"))))!!)
        assertEquals(CallTalk.End.DONE, l.talk(question("one", "Pagar", "Esperar"), test = this))
        assertEquals(listOf("s_1 {\"choice\":1} false", "s_2 {\"yes\":false} false"), l.sent)
        assertTrue(l.said.contains("¿Qué ha quedado pendiente? Puedes decir: Pagar o Esperar."))
    }

    @Test
    fun `D-127 without network it says that it keeps it, and goes on with the questions it came with`() {
        val l = Line("sí", "uno", "", "dos", "").apply { how = CallTalk.Sent.How.KEPT }
        l.talk(question(), question(step = "s_2"), test = this)
        assertEquals(2, l.sent.size)
        assertFalse(l.said.contains("Guardado."))
        assertEquals(2, l.said.count { it.startsWith("Ahora no llego a tu servidor.") })
    }

    @Test
    fun `D-127 it lasts ten minutes at most, and a try says that nothing is kept`() {
        val l = Line("sí", "uno", "", "dos", "").apply { each = 4 * 60_000L }
        l.next.add(CallRules.questions(JSONArray(listOf(question(step = "s_2"))))!!)
        assertEquals(CallTalk.End.LEFT, l.talk(question(), question(step = "s_2"), test = this))
        assertEquals(1, l.sent.size)
        // Also halfway a question; what he had said and heard back is kept.
        val within = Line("sí", "", "tarde").apply { each = 6 * 60_000L }
        assertEquals(CallTalk.End.LEFT, within.talk(question(), test = this))
        assertTrue(within.sent.isEmpty() && within.said.last().startsWith("Tengo que colgar."))
        val just = Line("sí", "uno", "no").apply { each = 5 * 60_000L }
        assertEquals(CallTalk.End.DONE, just.talk(question(), test = this))
        assertEquals(1, just.sent.size)
        val t = Line("yes", "fine", "").apply { how = CallTalk.Sent.How.TRIAL }
        t.talk(question(), language = "en", trial = true, test = this)
        assertTrue(t.said.first().contains("This is a test"))
        assertTrue(t.said.contains("This is how it sounds. As it is a test, I save nothing."))
        // Put off, it promises no other call.
        val off = Line("no", "en quince minutos")
        assertEquals(CallTalk.End.LATER, off.talk(question(), trial = true, test = this))
        assertNull(off.put)
        assertFalse(off.said.any { "te llamo" in it })
    }

    @Test
    fun `D-127 it never ends for nothing heard without saying why`() {
        val noise = Line().apply { noisy = true }
        assertEquals(CallTalk.End.LEFT, noise.talk(question(), test = this))
        assertEquals(CallWhy.NOISE, noise.why)
        assertTrue("Hay ruido y no te oigo bien." in noise.said)
        val flat = Line().apply { flat = true }
        flat.talk(question(), test = this)
        assertEquals(CallWhy.NO_MICROPHONE, flat.why)
        assertTrue(flat.said.last().startsWith("No me llega sonido del micrófono."))
        val odd = Line("sí", "puede", "quizá")
        odd.talk(question("yesNo"), test = this)
        assertEquals(CallWhy.NOT_UNDERSTOOD, odd.why)
        val twice = Line("sí", "El lunes", "no", "El lunes", "que no es eso")
        twice.talk(question(), test = this)
        assertEquals(CallWhy.NOT_UNDERSTOOD, twice.why)
        val refused = Line("sí", "uno", "").apply { how = CallTalk.Sent.How.REFUSED }
        refused.talk(question(), test = this)
        assertEquals(CallWhy.NOT_SAVED, refused.why)
        val unreached = Line("no", "esta tarde").apply { reached = false }
        assertEquals(CallTalk.End.LEFT, unreached.talk(question(), test = this))
        assertEquals(CallWhy.NOT_SAVED, unreached.why)
        assertTrue(unreached.said.last().startsWith("No he podido guardarlo."))
        val long = Line("sí", "", "tarde").apply { each = 6 * 60_000L }
        assertEquals(CallTalk.End.LEFT, long.talk(question(), test = this))
        assertEquals(CallWhy.TOO_LONG, long.why)
        // Its voice fails as it reads back what he said: that is sent, not lost.
        val cut = Line("sí", "El lunes").apply { fails = "He entendido" }
        assertThrows(CallTalk.Cannot::class.java) { cut.talk(question(), test = this) }
        assertEquals(1, cut.sent.size)
        // Understood the second time, there is nothing to explain.
        val late = Line("", "sí", "uno", "")
        assertEquals(CallTalk.End.DONE, late.talk(question(), test = this))
        assertNull(late.why)
    }

    @Test
    fun `D-127 each answer can be touched instead of said, and it is the same answer`() {
        val l = Line("#1", "#2", "#2", "Nada", "#1", locked = true).apply { noisy = true; touch = true }
        l.next.add(CallRules.questions(JSONArray(listOf(question("yesNo", step = "s_2"), question(step = "s_3"))))!!)
        l.next.add(CallRules.questions(JSONArray(listOf(question(step = "s_3"))))!!)
        assertEquals(CallTalk.End.DONE, l.talk(question("one", "Pagar", "Esperar"), test = this))
        assertEquals(listOf("s_1 {\"choice\":1} true", "s_2 {\"yes\":false} true", "s_3 {\"text\":\"Nada\"} true"), l.sent)
        assertTrue(l.said.containsAll(listOf("Has elegido: Esperar.", "Has elegido: no.")))
        assertEquals(
            listOf(listOf("Sí", "No"), listOf("Pagar", "Esperar"), listOf("Sí", "No"), emptyList(), listOf("Sí", "No")),
            l.asked.map { it.names },
        )
        // A touched answer is sent before anything else is said: he may hang up at once.
        val gone = Line("sí", "#1").apply { fails = "Has elegido" }
        assertThrows(CallTalk.Cannot::class.java) { gone.talk(question("yesNo"), test = this) }
        assertEquals(listOf("s_1 {\"yes\":true} false"), gone.sent)
        // Refused, kept to be sent later or answered elsewhere, it is said as with one that was spoken.
        for ((how, says) in listOf(
            CallTalk.Sent.How.REFUSED to "No he podido guardarlo.", CallTalk.Sent.How.KEPT to "Ahora no llego a tu servidor.",
            CallTalk.Sent.How.GONE to "Esa ya no hace falta.",
        )) {
            val touched = Line("sí", "#1").apply { this.how = how }
            touched.talk(question("yesNo"), test = this)
            assertTrue("$how", touched.said.any { it.startsWith(says) } && "Guardado." !in touched.said)
        }
        // What he said read back, a touched «No» is a no: it is asked again, and nothing is sent.
        val no = Line("#1", "El lunes", "#2", "El lunes", "#2")
        assertEquals(CallTalk.End.LEFT, no.talk(question(), test = this))
        assertTrue(no.sent.isEmpty())
        // Put off by touch, and when to.
        val later = Line("#2", "#2")
        assertEquals(CallTalk.End.LATER, later.talk(question(), test = this))
        assertEquals("no", later.put)
        assertEquals(listOf("En quince minutos", "Hoy no"), later.asked.last().names)
    }

    @Test
    fun `D-127 only his questions and his options are kept from a locked phone, and a touch counts once`() {
        val l = Line("sí", "la segunda").apply { talk(question("one", "Pagar", "Esperar"), test = this@CallTest) }
        assertEquals(listOf(false to false, true to true), l.asked.map { it.his to it.hisNames })
        val yes = Line("sí", "no").apply { talk(question("yesNo"), test = this@CallTest) }
        assertEquals(true to false, yes.asked.last().let { it.his to it.hisNames })
        val asking = CallTalk.Asking("¿Sí?", listOf("Sí", "No"))
        asking.pick(2)
        assertEquals(-1, asking.picked)
        asking.pick(1)
        asking.pick(0)
        assertEquals(1, asking.picked)
        // The next time it is asked is another one: a late touch of the first is not its answer.
        assertEquals(-1, asking.after(CallWhy.NOISE).picked)
    }

    @Test
    fun `D-127 what went wrong is said with what he can do, and with no microphone he can still touch`() {
        val noise = Line().apply { noisy = true; touch = true }
        noise.talk(question(), test = this)
        // What he can do is said last, as the answers come to the screen.
        assertEquals(
            listOf("Hay ruido y no te oigo bien.", "Hola, soy Boni. Tengo una pregunta para ti. ¿Te viene bien ahora?", "Dilo más cerca o tócalo en la pantalla."),
            noise.said.subList(1, 4),
        )
        assertEquals(listOf(null, CallWhy.NOISE), noise.asked.map { it.trouble })
        val deaf = Line("", "#1", "", "#2").apply { flat = true; touch = true }
        assertEquals(CallTalk.End.DONE, deaf.talk(question("yesNo"), test = this))
        assertEquals(2, deaf.said.count { it == "Toca tu respuesta en la pantalla." })
        assertEquals(listOf("s_1 {\"yes\":false} false"), deaf.sent)
        assertNull(deaf.why)
        // With no sound as he is read back what he said, his silence is no yes until he could touch the no.
        val back = Line("#1", "El lunes", "", "#2", "El lunes", "", "#1").apply { touch = true }
        back.flatFrom = 3
        assertEquals(CallTalk.End.DONE, back.talk(question(), test = this))
        assertEquals(1, back.sent.size)
        assertEquals(2, back.asked.count { it.trouble == CallWhy.NO_MICROPHONE })
        // He said nothing: there is nothing to explain. What he said was no answer: there is.
        val odd = Line("", "quizá")
        odd.talk(question(), test = this)
        assertEquals(listOf(null, null), odd.asked.map { it.trouble })
        val twice = Line("quizá", "")
        twice.talk(question(), test = this)
        assertEquals(listOf(null, CallWhy.NOT_UNDERSTOOD), twice.asked.map { it.trouble })
    }

    @Test
    fun `D-127 the screen moves with the voice, and a quiet room leaves it still`() {
        assertEquals(0f, Loudness.of(100) { 0 })
        assertEquals(0f, Loudness.of(0) { 9_000 })
        assertEquals(0f, Loudness.of(100) { if (it % 2 == 0) 40 else -40 })
        val near = Loudness.of(100) { if (it % 2 == 0) 9_000 else -9_000 }
        val far = Loudness.of(100) { if (it % 2 == 0) 900 else -900 }
        assertTrue(near in 0.9f..1f && far in 0.3f..0.7f)
        // The same of what Boni says, at the moment that is heard, and past its end.
        val pcm = ByteArray(400).also { for (i in 100 until 200) it[i * 2 + 1] = if (i % 2 == 0) 35 else -35 }
        assertEquals(0f, Loudness.at(pcm, 0, 100))
        assertTrue(Loudness.at(pcm, 100, 100) > 0.9f)
        assertEquals(0f, Loudness.at(pcm, 250, 100))
    }

    @Test
    fun `D-127 what a locked phone does not show is all that is asked and all that he said`() {
        val l = Line("sí", "la segunda", "no", "Nada", "")
        l.next.add(CallRules.questions(JSONArray(listOf(question("yesNo", step = "s_2"), question(step = "s_3"))))!!)
        l.next.add(CallRules.questions(JSONArray(listOf(question(step = "s_3"))))!!)
        l.talk(question("one", "Pagar", "Esperar"), test = this)
        val open = l.said - l.hidden.toSet()
        assertEquals(setOf("Hola, soy Boni. Tengo una pregunta para ti. ¿Te viene bien ahora?", "Guardado.", "Eso es todo. Hasta luego."), open.toSet())
        // Only an answer in his own words may be long.
        assertEquals(listOf(CallTalk.SHORT_MS, CallTalk.SHORT_MS, CallTalk.SHORT_MS, CallTalk.LONG_MS, CallTalk.SHORT_MS), l.longest)
    }

    @Test
    fun `D-127 what it says is made by pieces, none too long to wait for, and marks alone are none`() {
        assertEquals(listOf("Hola, soy Boni.", "¿Te viene bien ahora?"), CallWords.pieces("Hola, soy Boni. ¿Te viene bien ahora? »"))
        val long = List(300) { "palabra" }.joinToString(" ")
        assertTrue(CallWords.pieces(long).all { it.length <= 200 })
        assertEquals(long, CallWords.pieces(long).joinToString(" "))
    }

    @Test
    fun `what is not said aloud is left out of it`() {
        assertEquals("Lo de hoy, ¿lo apunto?", CallWords.of("es").plain("Lo de «hoy», **¿lo apunto?**"))
    }
}
