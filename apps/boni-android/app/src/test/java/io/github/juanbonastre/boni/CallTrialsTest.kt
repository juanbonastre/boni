package io.github.juanbonastre.boni

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The test calls that the phone keeps (D-186): what there is of each, for how long, and that nothing stays once it goes. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class CallTrialsTest {
    @get:Rule val folder = TemporaryFolder()
    private var now = 1_800_000_000_000L
    private val dir get() = File(folder.root, "trials")
    private val trials by lazy { CallTrials(dir) { now } }

    private fun one(id: String, seconds: Int = 1) {
        val t = trials.begin(id)
        t.add("says", "text" to "Hola, soy Boni.")
        repeat(seconds * 50) { t.heard(ShortArray(320) { i -> (i * 10).toShort() }, 320) }
        t.read(ByteArray(3_200) { 1 }, lead = true, text = "Sí.", tookMs = 120)
        trials.keep(id, t, JSONObject().put("ears", "de-ejemplo"))
    }

    @Test
    fun `D-186 a try is kept with its sound and with what went on in it, each dated by the sound`() {
        one("a", seconds = 2)
        val log = trials.all().single()
        assertEquals("a", log.getString("id"))
        assertEquals("de-ejemplo", log.getString("ears"))
        assertEquals(2_000, log.getLong("ms"))
        val read = log.getJSONArray("events").getJSONObject(1)
        assertEquals("read", read.getString("what"))
        assertEquals("Sí.", read.getString("text"))
        assertEquals(2_000, read.getLong("at"))
        assertEquals(100, read.getLong("ms"))
        val wav = trials.sound("a")!!
        assertEquals(44 + 2 * Cutter.RATE * 2, wav.size)
        val head = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals("RIFF", String(wav, 0, 4))
        assertEquals(wav.size - 8, head.getInt(4))
        assertEquals(Cutter.RATE, head.getInt(24))
        assertEquals(wav.size - 44, head.getInt(40))
        assertEquals(10, head.getShort(46).toInt())
    }

    @Test
    fun `D-186 after a week it is gone, sound and all, and of many only the last stay`() {
        one("a")
        now += CallTrials.KEPT_MS - 1
        one("b")
        assertEquals(listOf("b", "a"), trials.all().map { it.getString("id") })
        now += 1
        assertEquals(listOf("b"), trials.all().map { it.getString("id") })
        assertNull(trials.sound("a"))
        assertFalse(File(dir, "a").exists())
        for (i in 1..CallTrials.MOST + 3) {
            now += 1_000
            one("n$i")
        }
        assertEquals(CallTrials.MOST, trials.all().size)
        assertEquals(CallTrials.MOST, dir.listFiles()!!.size)
    }

    @Test
    fun `D-186 his mark stays with it, and one or all are deleted at once`() {
        for (id in listOf("a", "b", "c")) one(id)
        assertTrue(trials.mark("a", "good"))
        assertTrue(trials.mark("b", "bad"))
        assertTrue(trials.mark("b", null))
        assertFalse(trials.mark("a", "otra"))
        assertFalse(trials.mark("x", "good"))
        val marks = trials.all().associate { it.getString("id") to it.optString("mark") }
        assertEquals(mapOf("a" to "good", "b" to "", "c" to ""), marks)
        trials.remove("../trials")
        trials.remove("a")
        assertEquals(setOf("b", "c"), trials.all().map { it.getString("id") }.toSet())
        assertNull(trials.sound("a"))
        trials.remove(null)
        assertArrayEquals(emptyArray(), dir.list())
    }

    @Test
    fun `D-186 one cut short is not kept, one that goes on is not taken for it, and with the account all of it goes`() {
        trials.begin("cut").heard(ShortArray(320), 320)
        val t = trials.begin("on")
        assertEquals(emptyList<String>(), trials.all().map { it.getString("id") })
        assertEquals(listOf("on"), dir.list()!!.toList())
        one("a")
        assertFalse(File(dir, "on").exists())
        trials.forget()
        t.heard(ShortArray(320), 320)
        trials.keep("on", t, JSONObject())
        assertFalse(dir.exists() && dir.list()!!.isNotEmpty())
    }

    @Test
    fun `D-186 no more than three minutes of sound are kept`() {
        one("a", seconds = 200)
        assertEquals(180_000, trials.all().single().getLong("ms"))
        assertEquals(44 + 180 * Cutter.RATE * 2, trials.sound("a")!!.size)
        // What went on after them is still told.
        assertEquals("read", trials.all().single().getJSONArray("events").getJSONObject(1).getString("what"))
    }

    @Test
    fun `D-186 a log too long loses its levels first, and then what came last`() {
        fun log(id: String, times: Int): JSONObject {
            val t = trials.begin(id)
            repeat(times) { i -> t.add("heard", "text" to "a".repeat(200), "n" to i, "levels" to "9".repeat(600)) }
            trials.keep(id, t, JSONObject())
            val log = trials.all().first { it.getString("id") == id }
            assertTrue(CallTrials.said(listOf(log)).toString().length < 40_000)
            return log
        }
        assertTrue(log("a", 20).getJSONArray("events").getJSONObject(0).has("levels"))
        val less = log("b", 100).getJSONArray("events")
        assertEquals(100, less.length())
        assertFalse(less.getJSONObject(0).has("levels"))
        val least = log("c", 300).getJSONArray("events")
        assertTrue("${least.length()}", least.length() in 100..250)
        assertEquals(0, least.getJSONObject(0).getInt("n"))
    }

    @Test
    fun `D-186 with no room to write, the call hears nothing of it`() {
        // Where its folder should be there is a file.
        dir.mkdirs()
        File(dir, "a").writeText("")
        val t = CallTrace(File(dir, "a"), now)
        t.heard(ShortArray(320), 320)
        t.add("says", "text" to "Hola.")
        t.close("a", JSONObject())
        assertEquals(0, trials.all().size)
    }

    @Test
    fun `D-186 it says with what it was heard and spoken, each wait of his, and his mark when he said it first`() {
        val asked = CallAsked("a", "", 0, "es", emptyList(), "", emptyList(), trial = true)
        val call = LiveCall(asked, "cuenta").apply {
            replies.add(LiveCall.Reply(500, 300, 100))
            mark = 2
            why = CallWhy.NOISE
        }
        assertEquals("until he chooses", Speech.FIRST, Speech.get(RuntimeEnvironment.getApplication()).speaker)
        Speech.get(RuntimeEnvironment.getApplication()).speaker = 6
        val about = CallTrials.about(RuntimeEnvironment.getApplication(), call)
        assertEquals(6, about.getInt("speaker"))
        assertEquals(listOf(VoiceModel.ULTRA.name, VoiceModel.SUPERTONIC.name), listOf("ears", "voice").map(about::getString))
        assertEquals(listOf("es", "noise", "bad"), listOf("language", "why", "mark").map(about::getString))
        assertEquals(300, about.getJSONArray("replies").getJSONObject(0).getInt("read"))
    }

    @Test
    fun `D-186 what is deleted with no network is given again until the server has it`() {
        for (id in listOf("a", "b")) one(id)
        trials.remove("a")
        assertEquals("offline", trials.give { _, _ -> JSONObject().put("ok", false).put("offline", true) })
        var given = ""
        assertEquals("", trials.give { _, body -> given = body; answer(200) })
        assertEquals(listOf("b"), JSONObject(given).getJSONArray("trials").let { all -> List(all.length()) { all.getJSONObject(it).getString("id") } })
        assertFalse(trials.none())
        trials.remove(null)
        assertTrue(trials.none())
        // One that goes on is something to look after, as it may be cut short.
        trials.begin("c")
        assertFalse(trials.none())
    }

    private fun answer(status: Int) = JSONObject().put("ok", true).put("status", status).put("body", "{\"ok\":true}")

    @Test
    fun `D-186 the sound of one goes only when he sends that one, after its log, and is then told as sent`() {
        for (id in listOf("a", "b")) one(id)
        val asked = mutableListOf<Pair<String, String>>()
        assertEquals("", trials.send("a") { path, body -> asked.add(path to body); answer(200) })
        assertEquals(listOf("api/data/calls/trials", "api/data/calls/trials/a/sound"), asked.map { it.first })
        assertFalse(asked[0].second.contains("RIFF") || asked[0].second.contains("\"sound\""))
        val sent = java.util.Base64.getDecoder().decode(JSONObject(asked[1].second).getString("sound"))
        assertArrayEquals(trials.sound("a"), sent)
        assertEquals(mapOf("a" to true, "b" to false), trials.all().associate { it.getString("id") to it.optBoolean("sent") })
    }

    @Test
    fun `D-186 what does not reach the server is not told as sent, and says why`() {
        one("a")
        assertEquals("gone", trials.send("x") { _, _ -> error("nothing to ask") })
        assertEquals("offline", trials.send("a") { _, _ -> JSONObject().put("ok", false).put("offline", true) })
        assertEquals("offline", trials.send("a") { _, _ -> answer(503) })
        // A server from before has no such route.
        assertEquals("refused", trials.send("a") { _, _ -> answer(404) })
        // Deleted on the phone as it went.
        assertEquals("gone", trials.send("a") { _, _ -> trials.remove("a"); answer(200) })
        assertEquals(0, trials.all().size)
    }

    @Test
    fun `D-186 three minutes of silence, sent, are no more than what the server takes`() {
        val t = trials.begin("a")
        repeat(180 * 50) { t.heard(ShortArray(320) { -1 }, 320) }
        trials.keep("a", t, JSONObject())
        var most = 0
        assertEquals("", trials.send("a") { _, body -> most = maxOf(most, body.length); answer(200) })
        assertTrue("$most", most in 7_000_000..7_990_000)
    }
}
