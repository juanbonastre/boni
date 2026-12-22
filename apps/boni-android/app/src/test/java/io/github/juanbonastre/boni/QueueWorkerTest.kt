package io.github.juanbonastre.boni

import androidx.work.NetworkType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The jobs the queue worker asks for (task 121): their shape, built without a phone. */
class QueueWorkerTest {
    @Test
    fun asTheAppHidesTheJobIsExpeditedAndWaitsItselfForWhatThePageKeepsJustAfter() {
        // Once, a delayed job was there and the system had not run it three minutes after the kill.
        val r = QueueWorker.request(QueueWorker.HIDDEN_MS, expedite = true, now = 1_000).workSpec
        assertTrue(r.expedited)
        assertEquals(0L, r.initialDelay)
        assertEquals(2_500L, r.input.getLong(QueueWorker.NOT_BEFORE, 0))
        assertEquals(NetworkType.CONNECTED, r.constraints.requiredNetworkType)
        assertFalse(r.input.getBoolean(QueueWorker.PERIODIC, false))
    }

    @Test
    fun aJobForLaterIsDelayedByWorkManagerNotExpedited() {
        // A capture held for its Undo goes when its time comes.
        val r = QueueWorker.request(60_000).workSpec
        assertFalse(r.expedited)
        assertEquals(60_500L, r.initialDelay)
        assertEquals(NetworkType.CONNECTED, r.constraints.requiredNetworkType)
    }

    @Test
    fun theRunAfterOneThatSentNothingIsDelayedAndCountsTheRounds() {
        // Task 121's phone run: asked for by the run itself, not left to WorkManager's retry.
        val first = QueueWorker.againRequest(0).workSpec
        assertFalse(first.expedited)
        assertEquals(30_000L, first.initialDelay)
        assertEquals(1, first.input.getInt(QueueWorker.ROUND, 0))
        assertEquals(NetworkType.CONNECTED, first.constraints.requiredNetworkType)
        assertEquals(60_000L, QueueWorker.againRequest(1).workSpec.initialDelay)
    }

    @Test
    fun theBackstopRunsEveryFifteenMinutesWithTheNetworkAndKeepsItsPeriod() {
        val r = QueueWorker.backstopRequest().workSpec
        assertTrue(r.isPeriodic)
        assertEquals(15 * 60_000L, r.intervalDuration)
        assertEquals(NetworkType.CONNECTED, r.constraints.requiredNetworkType)
        assertTrue(r.input.getBoolean(QueueWorker.PERIODIC, false))
    }

    @Test
    fun aPagesSaveTheServerRefusedDoesNotKeepTheBackstopAndAnythingElseDoes() {
        // Task 209: it waits, kept, for the app to merge it; sent every 15 minutes it would be refused every time.
        val stale = """{"path":"api/pages/p1","at":1,"id":"p1","kind":"page","patch":{"title":"Uno"},"base":{"version":3}}"""
        val note = """{"path":"api/data/rows/r1","at":1,"id":"r1","kind":"row","values":{"a":1}}"""
        val book = UnsentLogic.Book { 10 }
        assertFalse(QueueWorker.idle(book, "[$stale]", null))
        val out = UnsentLogic.flush(UnsentLogic.parse("[$stale]"), book, { false }, { HttpAnswer(409, """{"error":"stale"}""") })
        assertFalse(out.retry) // nor a run of its own later
        assertTrue(QueueWorker.idle(book, "[$stale]", null))
        assertTrue(QueueWorker.idle(book, null, null))
        // Nor what is in the trash (task 211).
        assertTrue(QueueWorker.idle(UnsentLogic.Book { 10 }, """[{"path":"api/pages/p2","at":1,"id":"p2","kind":"page","patch":{},"gone":true}]""", null))
        // Another write kept, the same one changed since, or a capture waiting: the backstop stays.
        assertFalse(QueueWorker.idle(book, "[$stale,$note]", null))
        assertFalse(QueueWorker.idle(book, "[${stale.replace("\"at\":1", "\"at\":2")}]", null))
        assertFalse(QueueWorker.idle(book, "[$stale]", """[{"id":"a","tries":0}]"""))
    }
}
