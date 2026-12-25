package io.github.juanbonastre.boni

import androidx.work.NetworkType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The job a touched button of a question's notice asks for (AU-247, task 148): its shape, built without a phone. */
class AnswerWorkerTest {
    @Test
    fun anAnswerGoesAtOnceAndWithoutANetworkItSaysSoInsteadOfWaiting() {
        val notice = Notice("n1", "¿Sigo?", 5L, About("a_1", "r_1"), Ask("s_1", 0, null, "Revisar facturas", false))
        val r = AnswerWorker.request(notice, 1, "https://boni.example.ts.net ejemplo").workSpec
        assertTrue(r.expedited)
        assertEquals(0L, r.initialDelay)
        // Kept until there is a network, it would go when he may have answered elsewhere.
        assertEquals(NetworkType.NOT_REQUIRED, r.constraints.requiredNetworkType)
        // It carries the notice whole, to say on it how it went, and which button.
        val json = r.input.getString(AnswerReceiver.NOTICE) ?: ""
        assertEquals(notice, NoticeRules.parse(json.toByteArray(Charsets.UTF_8), true))
        assertEquals(1, r.input.getInt(AnswerReceiver.CHOICE, -1))
        assertEquals("https://boni.example.ts.net ejemplo", r.input.getString(AnswerWorker.ACCOUNT))
    }
}
