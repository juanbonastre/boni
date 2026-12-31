package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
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
        override fun say(text: String) { said.add(text) }
        override fun listen(waitMs: Long): CallTalk.Words {
            clock += each
            return CallTalk.Words(his.removeFirstOrNull().orEmpty(), locked)
        }
        override fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): CallTalk.Sent {
            // Nothing is said to be saved before the server has it.
            assertFalse(said.last() == "Guardado.")
            sent.add("${q.step} $answer $locked")
            return CallTalk.Sent(how, next.removeFirstOrNull().orEmpty())
        }
        override fun later(at: String): Boolean {
            put = at
            return true
        }
        override fun now() = clock
        fun talk(vararg q: JSONObject, language: String = "es", trial: Boolean = false, test: CallTest) =
            CallTalk(CallRules.asked(test.given(*q).put("language", language))!!.copy(trial = trial), this).run()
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
    fun `what is not said aloud is left out of it`() {
        assertEquals("Lo de hoy, ¿lo apunto?", CallWords.of("es").plain("Lo de «hoy», **¿lo apunto?**"))
    }
}
