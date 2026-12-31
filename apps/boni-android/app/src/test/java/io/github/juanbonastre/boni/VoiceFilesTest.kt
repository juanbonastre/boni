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

    @Test
    fun readsTheSoundAsThePageWritesIt() {
        // 0, 32767 and -32768, the low byte first.
        val pcm = byteArrayOf(0, 0, -1, 127, 0, -128)
        assertArrayEquals(floatArrayOf(0f, 32767 / 32768f, -1f), Voice.samples(pcm), 0f)
        assertArrayEquals(byteArrayOf(0, 0, -1, 127, 1, -128), Speech.bytes(floatArrayOf(0f, 1.5f, -1f)))
    }
}
