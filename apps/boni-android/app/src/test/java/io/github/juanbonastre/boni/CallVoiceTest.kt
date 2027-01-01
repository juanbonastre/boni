package io.github.juanbonastre.boni

import android.app.Application
import android.media.AudioTrack
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowAudioRecord
import org.robolectric.shadows.ShadowAudioTrack
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.PI
import kotlin.math.sin

/**
 * A call's ears and mouth (`CallVoice`, D-127), with a microphone, a loudspeaker and a recogniser stood in for. What sounds
 * and what is heard go by one clock, the sound that the microphone has given: on a slow machine both are slow.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "es", shadows = [CallVoiceTest.Mouth::class])
class CallVoiceTest {
    /** It sounds as the microphone hears. */
    @Implements(AudioTrack::class)
    class Mouth : ShadowAudioTrack() {
        private var since = 0L
        private var written = 0
        @Implementation override fun play() { since = heard.get() }
        @Implementation fun pause() { left.add(written / 2 - getPlaybackHeadPosition()) }
        @Implementation fun release() = Unit
        @Implementation fun setVolume(v: Float): Int { volumes.add(v); return 0 }
        @Implementation fun getBufferSizeInFrames() = Cutter.RATE / 4
        @Implementation override fun getPlaybackHeadPosition() =
            minOf(written / 2, (heard.get() - since).toInt())
        @Implementation override fun native_write_byte(a: ByteArray, from: Int, n: Int, format: Int, blocking: Boolean): Int {
            written += n
            return n
        }
    }

    companion object {
        /** The samples that the microphone has given; and, of each sentence, those that were not heard when it ended. */
        val heard = AtomicLong()
        val left: MutableList<Int> = java.util.Collections.synchronizedList(ArrayList())
        val volumes: MutableList<Float> = java.util.Collections.synchronizedList(ArrayList())
    }

    private val app get() = RuntimeEnvironment.getApplication()
    private val asked = CallAsked("c-1", "", 0, "es", CallRules.LATER, "a_1", listOf(CallQuestion("s_1", 0, "yesNo", "¿Riego?", emptyList())))
    private fun ms() = heard.get() * 1000 / Cutter.RATE

    /** When he talks, on `ms`. */
    @Volatile private var talks = LongRange.EMPTY
    private fun tone(i: Int, loud: Double) = (sin(2 * PI * 220 * i / Cutter.RATE) * loud * 32767).toInt().toShort()

    /** Each sentence lasts as long as its letters, 50 ms each. */
    private fun said(text: String) = Speech.Said(
        Speech.bytes(FloatArray(text.length * Cutter.RATE / 20) { tone(it, 0.2) / 32768f }), Cutter.RATE,
    )
    private val call = LiveCall(asked, "cuenta").apply {
        at = LiveCall.At.TALKING
        sound.wants(CallSound.LOUD, CallSound.LOUD, near = false, waited = true)
        speech = CallSpeech("es") { s, _ -> said(s) }
    }
    private val voice = CallVoice(app, call) { _, _ -> "Sí." }
    private val asking = CallTalk.Asking("¿Riego?", listOf("Sí", "No"), answers = { Heard.meant(it) != null })

    @Before
    fun opens() {
        heard.set(0)
        left.clear()
        volumes.clear()
        ShadowAudioRecord.setSource(object : ShadowAudioRecord.AudioRecordSource {
            override fun readInShortArray(to: ShortArray, from: Int, n: Int, blocking: Boolean): Int {
                Thread.sleep(n * 1000L / Cutter.RATE)
                val loud = if (ms() in talks) 0.1 else 0.0005
                for (i in 0 until n) to[from + i] = tone(i, loud)
                heard.addAndGet(n.toLong())
                return n
            }
        })
    }

    @After
    fun closes() {
        voice.close()
        ShadowAudioRecord.clearSource()
    }

    @Test
    fun `D-127 an answer over its question stops it, and its voice goes down before`() {
        voice.say("Hola, soy Boni.", his = false)
        val long = "¿Riego las plantas de ejemplo que hay en la terraza de la casa de ejemplo?"
        val from = ms()
        talks = from + 600..from + 1_100
        val w = voice.listen(CallTalk.WAIT_MS, CallTalk.SHORT_MS, asking, long)
        assertEquals("Sí.", w.text)
        // Whole, the question alone lasts almost four seconds: it was cut with more than one of them to go.
        assertTrue("${left.last()}", left.last() > Cutter.RATE)
        assertEquals(CallVoice.LOW, volumes.first())
        assertEquals("Sí.", call.past!!.answer)
        // What he waited for goes in three parts, and a plain answer is waited for half a second.
        voice.say("Vale.")
        val r = call.replies.single()
        assertTrue("${r.rest}", r.rest in 400..600)
        assertTrue("${r.read} ${r.voice}", r.read in 0..400 && r.voice in 0..600)
    }

    @Test
    fun `D-127 the microphone is open between turns, what comes before the question is nobody's, and it closes with the call`() {
        talks = ms()..ms() + 500
        voice.say("Hola, soy Boni.", his = false)
        // It hears while Boni speaks, before it has asked anything.
        assertTrue("${ms()}", ms() > 200)
        // He said something before he was asked: it answers nothing.
        assertEquals("", voice.listen(300, CallTalk.SHORT_MS, asking, "¿Sí?").text)
        // As the question ends, his first word is already heard.
        talks = ms() + 350..ms() + 700
        assertEquals("Sí.", voice.listen(CallTalk.WAIT_MS, CallTalk.SHORT_MS, asking, "¿Riego?").text)
        voice.close()
        val mic = Thread.getAllStackTraces().keys.filter { it.name == "call-mic" }
        mic.forEach { it.join(10_000) }
        assertTrue(mic.none { it.isAlive })
    }

    @Test
    fun `D-186 of a try, and of no other, what is heard and said and what it took is written down`() {
        voice.say("Hola.")
        assertEquals(null, call.trace)
        val dir = java.nio.file.Files.createTempDirectory("try").toFile()
        val trials = CallTrials(dir)
        val tried = LiveCall(asked.copy(trial = true), "cuenta").apply {
            at = LiveCall.At.TALKING
            sound.wants(CallSound.LOUD, CallSound.LOUD, near = false, waited = true)
            speech = CallSpeech("es") { s, _ -> said(s) }
            trace = trials.begin("t-1")
        }
        val own = CallVoice(app, tried) { _, _ -> "Sí." }
        talks = ms() + 1_200..ms() + 1_600
        assertEquals("Sí.", own.listen(CallTalk.WAIT_MS, CallTalk.SHORT_MS, asking, "¿Riego?").text)
        own.close()
        trials.keep("t-1", tried.trace!!, org.json.JSONObject())
        val log = trials.all().single()
        val events = log.getJSONArray("events").let { a -> List(a.length()) { a.getJSONObject(it) } }
        assertEquals("¿Riego?", events.first { it.getString("what") == "says" }.getString("text"))
        assertTrue(events.any { it.getString("what") == "sounds" && it.getLong("ms") == 350L })
        assertTrue(events.any { it.getString("what") == "read" && it.getString("text") == "Sí." && it.getLong("ms") > 300 })
        val heard = events.last { it.getString("what") == "heard" }
        assertEquals("Sí.", heard.getString("text"))
        assertTrue(heard.getString("levels").matches(Regex("(\\d+/\\d+ ?)+")))
        // What was read is in the sound, as it was given: it can be read again later.
        val read = events.first { it.getString("what") == "read" }
        val wav = trials.sound("t-1")!!
        val size = (read.getLong("ms") * Cutter.RATE / 1000 * 2).toInt()
        assertTrue((44..wav.size - size step 640).any { from ->
            java.util.zip.CRC32().apply { update(wav, from, size) }.value == read.getLong("crc")
        })
        dir.deleteRecursively()
    }
}
