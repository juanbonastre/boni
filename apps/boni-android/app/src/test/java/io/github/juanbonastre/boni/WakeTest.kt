package io.github.juanbonastre.boni

import android.service.voice.VoiceInteractionSession
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** «Oye Boni» (docs/conversacion.md §3.7, D-124): what is heard before the phrase goes nowhere, and what wakes it. */
class WakeTest {
    private val main = File("src/main/java/io/github/juanbonastre/boni")

    @Test
    fun `D-124 · what listens has no network, no file and no words, and gives the page nothing from before the phrase`() {
        val listens = listOf("WakeDetector.kt", "Wake.kt", "WakeService.kt", "BoniAssistant.kt")
        val out = Regex("java\\.net|java\\.io|okhttp|Http\\b|Shell\\b|Voice\\.get|FileOutput|openFile|filesDir|cacheDir|Log\\.\\w\\([^)]*samples")
        for (name in listens) {
            // Of the shell, only whether somebody is signed in.
            val code = File(main, name).readText().replace(Regex("/\\*[\\s\\S]*?\\*/|//.*"), "")
                .replace("Shell.get(context).inAccount() != null", "")
            assertNull("$name: ${out.find(code)?.value}", out.find(code))
        }
        // The microphone's sound is read in one place, and given to two: the detector, and what is said after the phrase.
        val service = File(main, "WakeService.kt").readText()
        assertEquals(
            listOf("read(samples", "after(samples", "hears(samples", "fill(0)"),
            Regex("(\\w+)\\(samples|samples\\.(fill\\(0\\))").findAll(service).map { m ->
                m.groupValues[2].ifEmpty { "${m.groupValues[1]}(samples" }
            }.toList(),
        )
        val said = Said()
        assertFalse(said.add(shortArrayOf(7, 7), 2, 0))
        assertNull(said.take(0))
    }

    @Test
    fun `D-124 · another app that asks for the phone's assistant does not open Boni, and its owner's gesture does`() {
        val others = listOf(
            VoiceInteractionSession.SHOW_SOURCE_APPLICATION,
            VoiceInteractionSession.SHOW_SOURCE_ACTIVITY or VoiceInteractionSession.SHOW_WITH_ASSIST,
            VoiceInteractionSession.SHOW_SOURCE_NOTIFICATION,
        )
        assertTrue(others.all(::ofAnother))
        assertFalse(ofAnother(VoiceInteractionSession.SHOW_SOURCE_ASSIST_GESTURE or VoiceInteractionSession.SHOW_WITH_ASSIST))
        assertFalse(ofAnother(0))
        // The phrase is never told by what a session brings.
        assertFalse(File(main, "BoniAssistant.kt").readText().contains(Regex("args\\??\\.")))
    }

    @Test
    fun `D-124 · only what follows the phrase is kept, some seconds, for whoever asks first`() {
        val said = Said()
        assertFalse(said.waits(900))
        said.begin(1_000)
        assertTrue(said.waits(1_050))
        assertTrue(said.add(shortArrayOf(1, 2, 3), 2, 1_100))
        assertTrue(said.add(shortArrayOf(4), 1, 1_200))
        assertArrayEquals(shortArrayOf(1, 2, 4), said.take(1_300))
        assertNull(said.take(1_300))
        assertFalse(said.add(shortArrayOf(5), 1, 1_400))
        // Nobody came: the phone was not unlocked, or Boni did not open.
        said.begin(2_000)
        assertFalse(said.add(shortArrayOf(6), 1, 2_001 + Said.SECONDS * 1000L))
        assertNull(said.take(2_001))
        said.begin(3_000)
        assertNull(said.take(3_001 + Said.SECONDS * 1000L))
        // Never more than its room.
        said.begin(4_000)
        val much = ShortArray(WakeDetector.RATE * Said.SECONDS)
        said.add(much, much.size, 4_001)
        said.add(much, much.size, 4_002)
        assertEquals(much.size, said.take(4_003)?.size)
    }

    @Test
    fun `it wakes for Oye Boni, once each, and not for what sounds like it`() {
        val detector = WakeDetector(File("src/main/res/raw/wake.bin").readBytes())
        val said = File("src/test/resources/wake.wav").readBytes()
        val samples = ShortArray((said.size - 44) / 2)
        ByteBuffer.wrap(said, 44, samples.size * 2).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples)
        val woke = mutableListOf<Double>()
        for (from in 0 until samples.size - STEP step STEP) {
            if (!detector.hears(samples.copyOfRange(from, from + STEP))) continue
            woke += from / WakeDetector.RATE.toDouble()
            detector.forget()
        }
        // Invented voices: «Oye Boni», a woman's and a man's; then «Oye, bonito día», «Oye, ¿y eso?» and «El boniato está bueno».
        assertEquals("$woke", 2, woke.size)
        assertTrue("$woke", woke[0] in 1.0..2.5 && woke[1] in 4.0..5.5)
    }

    private companion object {
        /** A tenth of a second, as the service reads it. */
        const val STEP = WakeDetector.RATE / 10
    }
}
