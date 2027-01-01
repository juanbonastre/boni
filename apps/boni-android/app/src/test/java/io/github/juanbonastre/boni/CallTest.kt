package io.github.juanbonastre.boni

import java.io.File
import java.util.Collections
import java.util.Random
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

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
        val l = Listening(CallTalk.WAIT_MS, longest, read = { CompletableFuture.completedFuture(if (given >= at) said else "") })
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
            assertTrue("$seed: $ms", ms in 7_000..14_000)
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

    @Test
    fun `D-127 a yes and a no are understood as people say them, and what is neither is not`() {
        for (s in listOf("Sí, me viene bien.", "Hola Boni, sí, dime", "Claro que sí", "Pues sí", "Dale.", "Ahora sí", "Cuando quieras", "No hay problema", "Buenas tardes, dime", "Perfecto"))
            assertEquals(s, true, Heard.goodMoment(s))
        for (s in listOf("No, ahora no", "Mejor luego", "Ahora mismo no puedo", "Estoy conduciendo", "Sí, pero luego")) assertEquals(s, false, Heard.goodMoment(s))
        for (s in listOf("¿Quién es?", "Depende", "")) assertNull(s, Heard.goodMoment(s))
        for (s in listOf("Sí, ya la he sacado", "See.", "Sid.", "Bueno, creo que sí")) assertEquals(s, true, Heard.meant(s))
        for (s in listOf("No, todavía no", "Pues aún no", "Qué va")) assertEquals(s, false, Heard.meant(s))
        for (s in listOf("Sí, pero mañana", "No hay problema", "No sé", "Puede", "No, digo sí", "La basura")) assertNull(s, Heard.meant(s))
    }

    @Test
    fun `D-127 an answer over Boni's question stops it, and its own voice come back does not`() {
        val asking = CallTalk.Asking("¿Riego?", answers = { Heard.meant(it) != null })
        assertTrue(asking.cuts("Sí.", "¿Riego las plantas de ejemplo?"))
        assertTrue(asking.cuts("espera un momento", "¿Riego las plantas de ejemplo?"))
        assertFalse(asking.cuts("mm", "¿Riego las plantas de ejemplo?"))
        assertFalse(asking.cuts("las plantas", "¿Riego las plantas de ejemplo?"))
        assertTrue(asking.echoes("las plantas de", "¿Riego las plantas de ejemplo?"))
        // «Di sí o no»: his own «sí» is waited with until the end, and then it is his.
        assertFalse(asking.cuts("Sí", "Dime sí o no.") || asking.echoes("Sí", "Dime sí o no."))
        // Boni's own question is no answer to it, though it reads as one; and what he says after it is.
        val good = CallTalk.Asking("¿Te viene bien ahora?", answers = { Heard.goodMoment(it) != null })
        assertTrue(good.echoes("Te viene bien ahora", "¿Te viene bien ahora?"))
        assertEquals("No, luego.", Heard.without("viene bien ahora? No, luego.", "¿Te viene bien ahora?"))
        assertEquals("Ahora sí.", Heard.without("Ahora sí.", "¿Te viene bien ahora?"))
        assertEquals("", Heard.without("bien ahora", "¿Te viene bien ahora?"))
        // There was no time for Boni to say so much: he repeats the last of the options.
        assertEquals("La semana que viene.", Heard.without("La semana que viene.", "Puedes decir: hoy, o la semana que viene.", most = 1))
    }

    @Test
    fun `D-127 what counts as his voice is learnt from the noise and from how much of Boni's comes back`() {
        val quiet = Around()
        repeat(100) { quiet.over(0.0, 0.001) }
        assertTrue(quiet.over(0.0, 0.001) < 0.004)
        // Boni's voice at 0.1 comes back at 0.005: his, at 0.03, is told from it.
        repeat(100) { quiet.over(0.1, 0.005) }
        assertTrue(quiet.over(0.1, 0.005) in 0.006..0.02)
        // Nor does what he says over it pass for more of it.
        repeat(60) { quiet.over(0.1, 0.07, his = true) }
        assertTrue(quiet.over(0.1, 0.07, his = true) < 0.02)
        val street = Around()
        repeat(100) { street.over(0.0, if (it % 2 == 0) 0.008 else 0.012) }
        assertTrue(street.over(0.0, 0.01) in 0.012..0.03)
        // «¿Diga?», said as he takes it, is not the noise of the place.
        val taken = Around()
        repeat(100) { taken.over(0.0, if (it in 20..50) 0.05 else 0.0008) }
        assertTrue(taken.over(0.0, 0.0008) < 0.01)
        // While he talks, his own voice is not taken for the noise of the place.
        repeat(100) { street.over(0.0, if (it % 4 == 0) 0.01 else 0.05, his = true) }
        assertTrue(street.over(0.0, 0.05, his = true) < 0.03)
    }

    @Test
    fun `D-127 words that are an answer end his turn soon, the others when he rests, and what was read is not read again`() {
        fun took(said: String): Pair<Long, Int> {
            var reads = 0
            val l = Listening(CallTalk.WAIT_MS, CallTalk.SHORT_MS, { if (Heard.meant(it) != null) 500 else Heard.rest(it) }, {
                reads++
                CompletableFuture.completedFuture(said)
            })
            val sound = tone(1_000, 0.001) + tone(300, 0.2) + tone(9_000, 0.001)
            for (i in sound.indices step 320) if (l.push(sound.copyOfRange(i, minOf(i + 320, sound.size)), minOf(320, sound.size - i))) break
            assertEquals(said, l.text { it.get() })
            return l.ms - 1_300 to reads
        }
        took("Sí.").let { (ms, reads) -> assertTrue("$ms", ms in 480..560); assertEquals(1, reads) }
        took("Suena bien.").let { (ms, reads) -> assertTrue("$ms", ms in 1_280..1_360); assertEquals(1, reads) }
        // Something was said and no words came of it: he is not left waiting.
        took("").let { (ms, _) -> assertTrue("$ms", ms in 1_900..2_100) }
    }

    @Test
    fun `D-127 what he says as Boni ends its question is his answer, and his time begins when it ends`() {
        val l = Listening(CallTalk.WAIT_MS, CallTalk.SHORT_MS, read = { CompletableFuture.completedFuture("Sí.") })
        val feed = { x: ShortArray -> (x.indices step 320).map { l.push(x.copyOfRange(it, minOf(it + 320, x.size)), minOf(320, x.size - it)) }.any { it } }
        feed(tone(12_000, 0.001) + tone(300, 0.2))
        l.yours()
        assertEquals(0, l.ms)
        assertTrue(feed(tone(2_000, 0.001)))
        assertEquals("Sí.", l.text { it.get() })
        // In a noise, a long question before it takes nothing from his time.
        var reads = true
        val noise = Listening(CallTalk.WAIT_MS, CallTalk.SHORT_MS, read = { if (reads) CompletableFuture.completedFuture("") else CompletableFuture() })
        val push = { x: ShortArray -> (x.indices step 320).map { noise.push(x.copyOfRange(it, minOf(it + 320, x.size)), minOf(320, x.size - it)) } }
        push(street(9_500))
        // One reading is still on its way as his time begins.
        reads = false
        push(street(1_000))
        noise.yours()
        assertFalse(push(street(6_000)).any { it })
        // Its own voice is let go, and he is waited for as if nothing had been heard.
        l.forget()
        l.yours()
        assertFalse(feed(tone(6_500, 0.001)))
        assertTrue(feed(tone(1_000, 0.001)))
        assertEquals("", l.text { it.get() })
    }

    @Test
    fun `D-127 the phrase that tells the recogniser the language is left out, and so is the silence around a sentence`() {
        val tokens = arrayOf(" Hola", ".", " S", "í", ".")
        assertEquals("Sí.", VoiceLead.after(tokens, floatArrayOf(.1f, .5f, .8f, .9f, 1.3f), .6f))
        assertEquals("", VoiceLead.after(tokens.copyOf(1).requireNoNulls(), floatArrayOf(.1f), .6f))
        // Its own word, dated after its end, is no word of his.
        assertEquals("", VoiceLead.after(tokens.copyOf(2).requireNoNulls(), floatArrayOf(.65f, .9f), .6f))
        assertEquals("Sí.", VoiceLead.after(tokens, floatArrayOf(.65f, .9f, 1f, 1.1f, 1.4f), .6f))
        // His own stop is not taken for the phrase's.
        assertEquals("Sí.", VoiceLead.after(tokens, floatArrayOf(.1f, .5f, .8f, .9f, 1f), .6f))
        assertEquals(Voice.RATE, VoiceLead.of(Speech.Said(ByteArray(44_100 * 2), 44_100)).size)
        val pcm = ByteArray(Voice.RATE * 4)
        for (i in Voice.RATE until Voice.RATE + 1_600) pcm[i * 2 + 1] = 40
        val kept = CallSpeech.trimmed(Speech.Said(pcm, Voice.RATE)).pcm.size / 2
        assertTrue("$kept", kept in 1_600 + Voice.RATE / 5..1_600 + Voice.RATE / 3)
        assertEquals(pcm.size, CallSpeech.trimmed(Speech.Said(ByteArray(pcm.size), Voice.RATE)).pcm.size)
    }

    @Test
    fun `D-127 where a reading takes long, he is read less often as he speaks`() {
        /** Each reading takes `ms` of what is listened to. */
        fun reads(ms: Long, slow: Long): Pair<Int, Long> {
            var reads = 0
            var now = 0L
            val l = Listening(CallTalk.WAIT_MS, CallTalk.SHORT_MS, Heard::rest, {
                reads++
                val at = now + ms
                object : CompletableFuture<String>() {
                    override fun isDone() = now >= at
                    override fun get() = "Me viene muy bien"
                }
            }).apply { tookMs = slow }
            val sound = tone(3_000, 0.2) + tone(9_000, 0.001)
            for (i in sound.indices step 320) {
                now = i / 16L
                if (l.push(sound.copyOfRange(i, minOf(i + 320, sound.size)), minOf(320, sound.size - i))) break
            }
            return reads to l.tookMs
        }
        val (fast, took) = reads(100, 0)
        assertTrue("$fast", fast >= 4)
        assertTrue("$took", took in 80..140)
        assertTrue("${reads(900, 900)}", reads(900, 900).first <= 2)
    }

    @Test
    fun `D-127 while he is understood only what is asked for now is made, and the rest goes on after`() {
        val made = Collections.synchronizedList(ArrayList<String>())
        val speech = CallSpeech("es") { s, _ -> made.add(s); Speech.Said(ByteArray(2), Voice.RATE) }
        speech.of("Uno.").get(5, TimeUnit.SECONDS)
        speech.hold(true)
        speech.soon(listOf("Dos. Tres."))
        speech.of("Cuatro.").get(5, TimeUnit.SECONDS)
        // What Boni would say to him does not wait, also when it waited before.
        speech.guess("Tres.")
        speech.of("Tres.").get(5, TimeUnit.SECONDS)
        assertFalse("Dos." in made)
        speech.hold(false)
        speech.of("Dos.", later = true).get(5, TimeUnit.SECONDS)
        assertEquals(made.size, made.toSet().size)
        speech.close()
    }

    @Test
    fun `D-127 what Boni says in every call is made once and kept, and nothing of his is`() {
        val at = File.createTempFile("call", ".pcm").also(File::delete)
        var makes = 0
        fun said(to: File?) = Speech.kept(to) { makes++; Speech.Said(byteArrayOf(1, 2, 3, 4), 44_100) }
        repeat(2) { said(at).let { assertEquals(44_100, it.rate); assertEquals(listOf<Byte>(1, 2, 3, 4), it.pcm.toList()) } }
        assertEquals(1, makes)
        // Cut short, it is made again.
        at.writeBytes(at.readBytes().copyOf(10))
        said(at)
        said(null)
        assertEquals(3, makes)
        at.delete()
        for (en in listOf("es", "en")) {
            val w = CallWords.of(en)
            assertTrue(w.always.containsAll(w.usual))
            for (his in listOf(w.isIt("El martes"), w.understood("El rojo"))) assertFalse(w.always.containsAll(CallWords.pieces(his)))
            val asked = CallAsked("c", "", 0, en, CallRules.LATER, "a", listOf(CallQuestion("s", 0, "yesNo", "¿Riego?", emptyList())))
            assertEquals(setOf("¿Riego?"), w.all(asked).flatMap(CallWords::pieces).toSet() - w.always)
        }
    }

    @Test
    fun `D-124 a short piece is heard after the phrase, and a noise with no words after it has none`() {
        val lead = FloatArray(100)
        val asked = ArrayList<Boolean>()
        /** A piece with that much voice in it, and half a second of nothing at each side. */
        fun piece(ms: Int) = Speech.bytes(FloatArray(Voice.RATE * (ms + 1_000) / 1000) { if (it / 16 in 500 until 500 + ms) 0.2f else 0f })
        fun read(ms: Int, with: FloatArray?, alone: String = "Yeah.", after: () -> String) =
            VoiceLead.read(Voice.samples(piece(ms)), with) { _, phrase ->
                asked.add(phrase != null)
                if (phrase != null) after() else alone
            }
        assertEquals("Sí.", read(400, lead) { "Sí." })
        // A breath alone is «Yeah», which would be a yes; a sentence of his is not lost.
        assertEquals("", read(400, lead) { "" })
        assertEquals("Con predominancia.", read(400, lead, "Con predominancia.") { "" })
        assertEquals("Yeah.", read(400, lead) { error("ended") })
        assertEquals(listOf(true, true, false, true, false, true, false), asked)
        asked.clear()
        // What is long tells its language by itself, and is read once; if it is no more than a noise, as what is short.
        assertEquals("Me viene muy bien.", read(1_200, lead, "Me viene muy bien.") { "no" })
        assertEquals("", read(1_200, lead, "Thank you.") { "" })
        assertEquals("Sí, sí, sí.", read(1_200, lead, "See see see.") { "Sí, sí, sí." })
        // So is what it took for English; and if nothing comes out after the phrase, that is what there is.
        assertEquals("Sí, me viene bien.", read(1_200, lead, "Say it mean every year.") { "Sí, me viene bien." })
        assertEquals("Say it mean every year.", read(1_200, lead, "Say it mean every year.") { "" })
        assertEquals("Yeah.", read(400, null) { "no" })
        assertEquals(listOf(false, false, true, false, true, false, true, false, true, false), asked)
        // In a call in English its words are as sure.
        assertEquals("I already took it.", VoiceLead.read(Voice.samples(piece(1_200)), lead, english = true) { _, phrase -> if (phrase == null) "I already took it." else "it" })
        // A whole sentence of another language is that one's.
        assertTrue(VoiceLead.sure("Please remind me tomorrow morning about those keys"))
        for (no in listOf("", "Mm-hmm.", "Yeah, okay, thank you.", "Oh no.", "All right.", "Thank you very much.")) assertFalse(no, VoiceLead.said(no))
        for (his in listOf("No lo sé.", "Mañana.", "Ya te digo", "No sé.", "Sí, vale.")) assertTrue(his, VoiceLead.said(his))
        // A voice with nothing around it is made as loud as the others, with a faint noise where there was none.
        val even = VoiceLead.even(Voice.samples(piece(400)))
        assertTrue(even.take(100).any { it != 0f } && even.take(100).all { kotlin.math.abs(it) < 0.02f })
        assertEquals(0.5f, even.max(), 0.02f)
        // With no phrase it is heard as it came, and so only when that gives nothing.
        val loud = ArrayList<Float>()
        assertEquals("Con predominancia.", VoiceLead.read(Voice.samples(piece(400)), null) { x, _ -> loud.add(x.max()); if (loud.size == 1) "" else "Con predominancia." })
        assertEquals(0.2f, loud[0], 0.01f)
        assertEquals(0.5f, loud[1], 0.02f)
        // His own signs stay, and what could not be written goes.
        val from = floatArrayOf(1f, 2f, 3f)
        assertEquals("", VoiceLead.after(arrayOf("▁Hola", ","), floatArrayOf(.6f, .9f), .5f))
        assertEquals("-3 grados", VoiceLead.after(arrayOf("?", "▁-3", "▁grados"), from, .5f))
        assertEquals("Pan", VoiceLead.after(arrayOf("?", "▁<unk>", "▁Pan"), from, .5f))
        assertEquals("", VoiceLead.after(arrayOf("?", "<unk>", "."), from, .5f))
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
        override fun listen(waitMs: Long, longestMs: Long, asking: CallTalk.Asking, saying: String): CallTalk.Words {
            if (saying.isNotEmpty()) say(saying, asking.his)
            clock += each
            // After «Has dicho: sí» he says nothing, but for what begins with «~».
            if (waitMs == CallTalk.CORRECTS_MS) {
                val over = if (his.firstOrNull()?.startsWith("~") == true) his.removeFirst().drop(1) else ""
                return CallTalk.Words(if (over == "?") "" else over, locked, unclear = over == "?")
            }
            longest.add(longestMs)
            asked.add(asking)
            val said = his.removeFirstOrNull().orEmpty()
            // One that is only «?» is something said that was not understood.
            if (said == "?") return CallTalk.Words("", locked, unclear = true)
            if (said.startsWith("#")) asking.pick(said.drop(1).toInt() - 1)
            val shown = touch && asking.names.isNotEmpty()
            val deaf = flat || (asked.size >= flatFrom && said.isEmpty())
            // One that begins with «+» is said as soon as Boni begins: he had not finished.
            return CallTalk.Words(if (asking.picked < 0) said.trimStart('+') else "", locked, noisy, deaf, asking.picked, shown, said.startsWith("+"))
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
                "Hola, soy Boni. Tengo una pregunta para ti.",
                "¿Te viene bien ahora?",
                "¿Qué ha quedado pendiente?",
                "He entendido: Corregir los ejercicios. Corrígeme y lo cambio.",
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
        for (s in listOf("No, no es eso", "No, el martes", "eso no", "Sí, pero el martes", "El martes", "Sí, el martes", "Vale, el martes", "he dicho que no")) {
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
    fun `D-127 what he goes on saying as it is read back is joined to it`() {
        val l = Line("sí", "Comprar pan", "+y leche", "+y huevos", "sí")
        assertEquals(CallTalk.End.DONE, l.talk(question(), test = this))
        assertEquals(listOf("s_1 {\"text\":\"Comprar pan y leche y huevos\"} false"), l.sent)
        assertTrue("He entendido: Comprar pan y leche y huevos. Corrígeme y lo cambio." in l.said)
        val not = Line("sí", "Comprar pan", "+y no olvides la leche", "sí")
        not.talk(question(), test = this)
        assertEquals(listOf("s_1 {\"text\":\"Comprar pan y no olvides la leche\"} false"), not.sent)
        // Asked twice already, his correction goes with it instead of being lost.
        val late = Line("sí", "El lunes", "no", "El martes", "Sí, el miércoles", "")
        late.talk(question(), test = this)
        assertEquals(listOf("s_1 {\"text\":\"El martes Sí, el miércoles\"} false"), late.sent)
        val no = Line("sí", "El lunes", "+no", "El martes", "")
        no.talk(question(), test = this)
        assertEquals(listOf("s_1 {\"text\":\"El martes\"} false"), no.sent)
    }

    @Test
    fun `D-127 a yes said in other words is read back first, and a no to that asks again`() {
        val l = Line("sí", "pues ya está, la saqué", "")
        l.talk(question("yesNo"), test = this)
        assertTrue("He entendido: sí. Corrígeme y lo cambio." in l.said)
        assertEquals(listOf("s_1 {\"yes\":true} false"), l.sent)
        val no = Line("sí", "sí, ya la saqué", "no", "no")
        no.talk(question("yesNo"), test = this)
        assertEquals(listOf("s_1 {\"yes\":false} false"), no.sent)
        // However he says that it is not that, and when what he said was not understood: silence is a yes, that is not.
        for (s in listOf("todavía no", "he dicho que no", "aún no", "qué va", "el martes")) {
            val late = Line("sí", "sí, ya la saqué", s, "no")
            late.talk(question("yesNo"), test = this)
            assertEquals(s, listOf("s_1 {\"yes\":false} false"), late.sent)
        }
        val lost = Line("sí", "sí, ya la saqué", "?", "?", "no")
        lost.talk(question("yesNo"), test = this)
        assertTrue("¿Es correcto?" in lost.said)
        assertEquals(listOf("s_1 {\"yes\":false} false"), lost.sent)
        val never = Line("sí", "sí, ya la saqué", "no", "sí, ya la saqué", "no")
        assertEquals(CallTalk.End.LEFT, never.talk(question("yesNo"), test = this))
        assertTrue(never.sent.isEmpty())
    }

    @Test
    fun `D-127 a plain answer can be corrected as it is told back, and is sent only then`() {
        val l = Line("sí", "sí", "~pero mañana", "no")
        l.talk(question("yesNo"), test = this)
        assertEquals(listOf("s_1 {\"yes\":false} false"), l.sent)
        val same = Line("sí", "no", "~no")
        same.talk(question("yesNo"), test = this)
        assertEquals(listOf("s_1 {\"yes\":false} false"), same.sent)
        // What is not understood is asked about, and what only agrees with it changes nothing.
        val lost = Line("sí", "sí", "~?", "no", "no")
        lost.talk(question("yesNo"), test = this)
        assertTrue("¿Es correcto?" in lost.said)
        assertEquals(listOf("s_1 {\"yes\":false} false"), lost.sent)
        for (s in listOf("gracias", "sí, ya la he sacado", "Sí, es correcto", "bueno")) {
            val good = Line("sí", "sí", "~$s", "no")
            good.talk(question("yesNo"), test = this)
            assertEquals(s, listOf("s_1 {\"yes\":true} false"), good.sent)
            assertFalse("¿Es correcto?" in good.said)
        }
        val cough = Line("sí", "sí", "~?", "")
        cough.talk(question("yesNo"), test = this)
        assertEquals(listOf("s_1 {\"yes\":true} false"), cough.sent)
        val one = Line("sí", "pagar", "~no, mejor esperar", "esperar")
        one.talk(question("one", "Pagar", "Esperar"), test = this)
        assertEquals(listOf("s_1 {\"choice\":1} false"), one.sent)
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
        assertEquals(4, mute.said.size)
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
    fun `D-127 it lasts ten minutes at most, and a try says that it is kept for a week`() {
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
        assertTrue(t.said.contains("This is how it sounds. I keep this test for a week, to see how it went."))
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
        // What he can do is said before it is asked again: the answers are on the screen from then on.
        assertEquals(
            listOf("¿Te viene bien ahora?", "Hay ruido y no te oigo bien. Dilo más cerca o tócalo en la pantalla.", "¿Te viene bien ahora?"),
            noise.said.subList(1, 4),
        )
        assertEquals(listOf(null, CallWhy.NOISE), noise.asked.map { it.trouble })
        val deaf = Line("", "#1", "", "#2").apply { flat = true; touch = true }
        assertEquals(CallTalk.End.DONE, deaf.talk(question("yesNo"), test = this))
        assertEquals(2, deaf.said.count { it.endsWith("Toca tu respuesta en la pantalla.") })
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
        assertEquals(0.0, Loudness.at(pcm, 0, 100), 0.0)
        assertTrue(Loudness.seen(Loudness.at(pcm, 100, 100)) > 0.9f)
        assertEquals(0.0, Loudness.at(pcm, 250, 100), 0.0)
    }

    @Test
    fun `D-127 what a locked phone does not show is all that is asked and all that he said`() {
        val l = Line("sí", "la segunda", "no", "Nada", "")
        l.next.add(CallRules.questions(JSONArray(listOf(question("yesNo", step = "s_2"), question(step = "s_3"))))!!)
        l.next.add(CallRules.questions(JSONArray(listOf(question(step = "s_3"))))!!)
        l.talk(question("one", "Pagar", "Esperar"), test = this)
        val open = l.said - l.hidden.toSet()
        assertEquals(setOf("Hola, soy Boni. Tengo una pregunta para ti.", "¿Te viene bien ahora?", "Guardado.", "Eso es todo. Hasta luego."), open.toSet())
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
