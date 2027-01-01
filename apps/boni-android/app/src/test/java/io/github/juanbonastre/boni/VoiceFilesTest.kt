package io.github.juanbonastre.boni

import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorOutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import kotlin.concurrent.thread

/** The dictation's recogniser coming to the phone (D-124), as boni-desktop's voice.test.cjs. */
class VoiceFilesTest {
    @get:Rule val folder = TemporaryFolder()

    private val contents = mapOf("encoder.int8.onnx" to "invented", "tokens.txt" to "abc")
    private val pack = packed(contents + ("../outside.txt" to "no") + ("README.md" to "not used"))
    private val model = VoiceModel(
        "invented",
        "https://example.com/invented.tar.bz2",
        pack.size.toLong(),
        MessageDigest.getInstance("SHA-256").digest(pack).joinToString("") { "%02x".format(it) },
        contents.mapValues { it.value.length.toLong() },
    )
    private val asked = mutableListOf<Long>()

    private fun packed(files: Map<String, String>): ByteArray {
        val out = ByteArrayOutputStream()
        TarArchiveOutputStream(BZip2CompressorOutputStream(out)).use { tar ->
            for ((name, text) in files) {
                tar.putArchiveEntry(TarArchiveEntry("invented/$name").apply { size = text.length.toLong() })
                tar.write(text.toByteArray())
                tar.closeArchiveEntry()
            }
        }
        return out.toByteArray()
    }

    /** A connection that gives `bytes` and then is cut, or ends. */
    private fun body(bytes: ByteArray, cut: Boolean) = object : InputStream() {
        var at = 0
        override fun read(): Int = throw UnsupportedOperationException()
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (at == bytes.size) return if (cut) throw IOException("reset") else -1
            val n = minOf(len, bytes.size - at, 20)
            bytes.copyInto(b, off, at, at + n)
            at += n
            return n
        }
    }

    private fun files(free: Long = Long.MAX_VALUE, open: (Long) -> VoiceFiles.Answer) =
        VoiceFiles(File(folder.root, "voice"), model, { _, from -> asked += from; open(from) }) { free }

    private fun rest(from: Long, upTo: Int = pack.size) =
        VoiceFiles.Answer(body(pack.copyOfRange(from.toInt(), upTo), cut = upTo < pack.size), rest = true)

    @Test
    fun comesOnceAndOnlyWhatIsUsed() {
        val f = files { rest(it) }
        assertFalse(f.ready())
        val seen = mutableListOf<Long>()
        assertEquals("ready", f.get { seen += it })
        assertEquals(model.bytes, seen.last())
        assertTrue(f.ready())
        assertEquals("invented", File(f.path("encoder.int8.onnx")).readText())
        assertEquals("ready", f.get {})
        assertEquals(listOf(0L), asked)
        val names = folder.root.walk().filter { it.isFile }.map { it.name }.toSet()
        assertEquals(contents.keys, names)
    }

    @Test
    fun goesOnFromWhereItWasCutOrStopped() {
        var upTo = 40
        val f = files { rest(it, upTo) }
        assertEquals("offline", f.get {})
        assertEquals(40L, f.have())
        upTo = pack.size
        assertEquals("cancelled", f.get { f.cancel() })
        val then = f.have()
        assertEquals("ready", f.get {})
        assertEquals(listOf(0L, 40L, then), asked)
    }

    @Test
    fun takesTheWholeFileFromAServerThatGivesNoRest() {
        var whole = false
        val f = files { if (whole) VoiceFiles.Answer(body(pack, false), rest = false) else rest(it, 40) }
        f.get {}
        whole = true
        assertEquals("ready", f.get {})
    }

    @Test
    fun throwsAwayWhatIsNotTheRecogniser() {
        val f = files { VoiceFiles.Answer(body(ByteArray(pack.size), false), rest = true) }
        assertEquals("error", f.get {})
        assertEquals(0L, f.have())
        val longer = files { VoiceFiles.Answer(body(pack + pack, false), rest = true) }
        assertEquals("error", longer.get {})
        assertFalse(longer.ready())
    }

    @Test
    fun saysThatItDoesNotFitOrThatThereIsNoNetwork() {
        assertEquals("space", files(free = 1000) { rest(it) }.get {})
        assertEquals(emptyList<Long>(), asked)
        assertEquals("offline", files { throw IOException("net") }.get {})
    }

    private val second = VoiceModel("second", "https://example.com/second.tar.bz2", model.bytes, model.sha256, model.files)
    private fun set(vararg models: VoiceModel, open: (String, Long) -> VoiceFiles.Answer = { _, from -> rest(from) }) =
        VoiceSet(File(folder.root, "voice"), models.toList(), { url, from -> open(url, from) }) { Long.MAX_VALUE }

    private fun VoiceSet.names() = all().filter { it.ready() }.map { it.model.name }

    @Test
    fun `D-187 one he asks for is the one in use once it is here, and the other stays until he takes it away`() {
        val s = set(model, second)
        assertEquals("the first, for who has none", "invented", s.used().model.name)
        // What the phone had from before he could choose goes on being it.
        assertEquals("ready", set(second).get(null) { _, _ -> })
        assertEquals("second", s.used().model.name)
        val during = mutableSetOf<String>()
        assertEquals("ready", s.get("invented") { _, bytes -> during += s.used().model.name; assertEquals(model.bytes, bytes) })
        assertEquals("while it comes, the one he had", setOf("second"), during)
        assertEquals("invented", s.used().model.name)
        assertEquals(listOf("invented", "second"), s.names())
        // As the phone is started again.
        assertEquals("invented", set(model, second).used().model.name)
        assertFalse("the one in use", s.remove("invented"))
        assertTrue(s.choose("second"))
        assertTrue(s.remove("invented"))
        assertEquals(listOf("second"), s.names())
        assertEquals("second", s.used().model.name)
        assertEquals(contents.keys + "chosen", folder.root.walk().filter { it.isFile }.map { it.name }.toSet())
    }

    @Test
    fun `D-187 one that is not here, or does not come, changes nothing`() {
        var cut = false
        val s = set(model, second) { _, from -> if (cut) rest(from, 40) else rest(from) }
        assertEquals("ready", s.get("second") { _, _ -> })
        assertFalse(s.choose("invented"))
        assertFalse(s.choose("../second"))
        assertEquals("error", s.get("another") { _, _ -> })
        assertFalse(s.remove("another"))
        cut = true
        assertEquals("offline", s.get("invented") { _, _ -> })
        assertEquals("second", s.used().model.name)
        // What had come of it can go too.
        assertTrue(s.remove("invented"))
        assertEquals(0L, s.all().first().have())
        cut = false
        assertEquals("cancelled", s.get("invented") { _, _ -> s.cancel() })
        assertEquals("second", s.used().model.name)
        // One that he no longer can choose, as an app from after had it: the phone has another.
        File(folder.root, "voice/chosen").writeText("from-after")
        assertEquals("second", s.used().model.name)
    }

    @Test
    fun `D-187 half of one is nobody's choice, and it can go`() {
        val s = set(model, second)
        val during = mutableSetOf<List<Any>>()
        assertEquals(
            "cancelled",
            s.get("second") { _, _ ->
                during.add(listOf(s.used().model.name, s.comes(s.used()), s.remove("second")))
                // Another's name stops nothing.
                s.cancel("invented")
                s.cancel("second")
            },
        )
        assertEquals("with none here, the one that comes", setOf(listOf<Any>("second", true, false)), during)
        assertEquals("the first, for who has none whole", "invented", s.used().model.name)
        assertTrue(s.all()[1].have() > 0)
        assertTrue(s.remove("second"))
        assertEquals(0L, s.all()[1].have())
    }

    @Test
    fun `D-187 one that waits for another is stopped by its name, and the other goes on`() {
        val from = mutableListOf<String>()
        val s = set(model, second) { url, at -> from += url; rest(at) }
        var second: String? = null
        var waits: Thread? = null
        val got = s.get("invented") { _, _ ->
            if (waits != null) return@get
            val it = thread { second = s.get("second") { _, _ -> } }
            waits = it
            while (it.state != Thread.State.BLOCKED) Thread.sleep(1)
            s.cancel("second")
        }
        waits?.join()
        assertEquals(listOf("ready", "cancelled"), listOf(got, second))
        assertEquals(listOf("invented"), s.names())
        assertEquals("never asked for", listOf(model.url), from)
    }

    @Test
    fun `D-187 only one of many languages hears a phrase first`() {
        assertEquals(listOf(true, true, false), VoiceModel.EARS.map { it.nemo })
        assertEquals(VoiceModel.EARS.size, VoiceModel.EARS.map { it.sha256 }.toSet().size)
    }

    @Test
    fun readsTheSoundAsThePageWritesIt() {
        // 0, 32767 and -32768, the low byte first.
        val pcm = byteArrayOf(0, 0, -1, 127, 0, -128)
        assertArrayEquals(floatArrayOf(0f, 32767 / 32768f, -1f), Voice.samples(pcm), 0f)
        assertArrayEquals(byteArrayOf(0, 0, -1, 127, 1, -128), Speech.bytes(floatArrayOf(0f, 1.5f, -1f)))
    }
}
