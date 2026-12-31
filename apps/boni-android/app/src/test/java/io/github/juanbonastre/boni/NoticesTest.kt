package io.github.juanbonastre.boni

import com.google.crypto.tink.apps.fixed_webpush.WebPushHybridDecrypt
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64

/** Boni's notices by UnifiedPush (task 62, A-17): what shows, and that the phone opens what the server seals. */
class NoticesTest {
    private val b64 = Base64.getUrlDecoder()
    private fun bytes(s: String) = s.toByteArray(Charsets.UTF_8)

    /**
     * The server's `encrypt` (apps/server/src/webpush.test.ts, NOTICE_SEALED) with RFC 8291's example keys and salt,
     * opened here with the very decryption the UnifiedPush connector runs on the phone (Tink's fixed web push).
     */
    @Test
    fun opensWhatTheServerSealsWithTheConnectorsDecryption() {
        val decrypt = WebPushHybridDecrypt.Builder()
            .withAuthSecret(b64.decode("BTBZMqHH6r4Tts7J_aSIgg"))
            .withRecipientPublicKey(
                b64.decode("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
            )
            .withRecipientPrivateKey(b64.decode("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"))
            .build()
        val notice = NoticeRules.parse(decrypt.decrypt(b64.decode(SEALED), null), true)
        assertEquals(
            Notice("n-ejemplo", "Resumen de hoy: 3 tareas, la primera «Revisar el informe»", 1793862000000L),
            notice,
        )
    }

    @Test
    fun onlyAnOpenedNoticeWithATextShows() {
        val json = "{\"kind\":\"notice\",\"id\":\"n1\",\"text\":\"Sacar la basura\",\"at\":5}"
        assertEquals(Notice("n1", "Sacar la basura", 5L), NoticeRules.parse(bytes(json), true))
        // In the clear, or sealed for another device: the connector could not open it.
        assertNull(NoticeRules.parse(bytes(json), false))
        assertNull(NoticeRules.parse(bytes("reminders"), true))
        assertNull(NoticeRules.parse(bytes("{\"kind\":\"other\",\"text\":\"x\"}"), true))
        assertNull(NoticeRules.parse(bytes("{\"kind\":\"notice\",\"text\":\"  \"}"), true))
    }

    @Test
    fun theTextIsPlainAndCutAsTheServerCutsIt() {
        val long = "x".repeat(600)
        val n = NoticeRules.parse(bytes("{\"kind\":\"notice\",\"text\":\"$long\"}"), true)
        assertEquals(500, n?.text?.length)
        // Without an id, the text names it (one notification per notice).
        assertEquals(n?.text, n?.id)
        val ctl = NoticeRules.parse(bytes("{\"kind\":\"notice\",\"id\":\"a\",\"text\":\"una\\u0007 línea\\notra\"}"), true)
        assertEquals("una línea\notra", ctl?.text)
    }

    @Test
    fun registersForNoticesOnlyWithTheDevicesKeys() {
        val body = NoticeRules.registration("https://ntfy.example.com/upBoni?up=1", "BCVx", "BTBZ")
        assertEquals("notices", body?.getString("for"))
        assertEquals("https://ntfy.example.com/upBoni?up=1", body?.getString("endpoint"))
        assertEquals("BCVx", body?.getJSONObject("keys")?.getString("p256dh"))
        assertEquals("BTBZ", body?.getJSONObject("keys")?.getString("auth"))
        // It shows the ones without sound as such: only then does the server send them here (D-171).
        assertEquals(true, body?.getBoolean("silent"))
        assertNull(NoticeRules.registration("https://ntfy.example.com/upBoni?up=1", null, null))
        assertNull(NoticeRules.registration("", "BCVx", "BTBZ"))
    }

    // ---------- the run it opens and the question it answers (AU-102, AU-247; task 148) ----------
    private val about = "\"about\":{\"automation\":\"a_1\",\"run\":\"r_1\"}"
    private fun notice(more: String) =
        NoticeRules.parse(bytes("{\"kind\":\"notice\",\"id\":\"n1\",\"text\":\"¿Sigo?\",\"at\":5$more}"), true)
    private fun asking(ask: String) = notice(",$about,\"ask\":{$ask}")

    @Test
    fun aNoticeOfARunOpensItAndOneOfAServerFromBeforeOpensBoni() {
        assertEquals(About("a_1", "r_1"), notice(",$about")?.about)
        // Server 0.8.133 and before: the text alone.
        assertEquals(Notice("n1", "¿Sigo?", 5L, null, null), notice(""))
        // Ids that are not a server's open nothing of it, and answer nothing.
        val odd = notice(",\"about\":{\"automation\":\"../x\",\"run\":\"r_1\"},\"ask\":{\"step\":\"s_1\",\"i\":0}")
        assertEquals(Notice("n1", "¿Sigo?", 5L, null, null), odd)
    }

    /** What was left undone (task 331): as the server's `Push.notice` says it. */
    @Test
    fun theNoticeOfWhatWasLeftUndoneOpensToday() {
        val left = notice(",\"opens\":\"today\"")
        assertEquals("today", left?.screen)
        assertTrue(Launcher.opens(left?.screen!!))
        assertEquals(left, NoticeRules.parse(bytes(NoticeRules.json(left)), true))
        assertEquals("run:a_1:r_1", notice(",$about")?.screen)
        assertNull(notice(",\"opens\":\"settings\"")?.screen)
        assertNull(notice("")?.screen)
    }

    /** Whether Boni may interrupt him (D-171): what waited opens «Lo que no sonó», and one without sound says so. */
    @Test
    fun aNoticeWithoutSoundIsOneOnlyWhenTheServerSaysIt() {
        val waited = notice(",\"opens\":\"settings:notices\"")!!
        assertEquals("settings:notices", waited.screen)
        assertTrue(Launcher.opens(waited.screen!!))
        assertFalse(Launcher.valid(waited.screen!!))
        assertFalse(waited.silent)
        val silent = notice(",$about,\"silent\":true")!!
        assertTrue(silent.silent)
        assertEquals(silent, NoticeRules.parse(bytes(NoticeRules.json(silent)), true))
        assertFalse(notice(",\"silent\":\"true\"")!!.silent)
    }

    @Test
    fun aQuestionHasButtonsOnlyWhenTheySayWhatTheyAnswer() {
        assertEquals(
            Ask("s_1", 0, null, "Revisar facturas", false),
            asking("\"step\":\"s_1\",\"i\":0,\"from\":\"Revisar facturas\"")?.ask,
        )
        val one = asking("\"step\":\"s_1\",\"i\":0,\"from\":\"\",\"options\":[\"Casa\",\"Trabajo\"],\"outside\":true")
        assertEquals(Ask("s_1", 0, listOf("Casa", "Trabajo"), "", true), one?.ask)
        for (bad in listOf(
            "\"i\":0",
            "\"step\":\"s_1\"",
            "\"step\":\"s_1\",\"i\":0,\"options\":[]",
            "\"step\":\"s_1\",\"i\":0,\"options\":\"Casa\"",
            "\"step\":\"s_1\",\"i\":0,\"options\":[\"1\",\"2\",\"3\",\"4\"]",
            "\"step\":\"s_1\",\"i\":0,\"options\":[\"Casa\",\" \"]",
        )) {
            assertNull(bad, asking(bad)?.ask)
            // It still shows, and opens its run.
            assertEquals(About("a_1", "r_1"), asking(bad)?.about)
        }
        // The buttons carry the notice whole.
        assertEquals(one, NoticeRules.parse(bytes(NoticeRules.json(one!!)), true))
    }

    /** The body and the path the server's test posts (apps/server/src/reminders.test.ts, AU-247). */
    @Test
    fun aButtonAnswersItsQuestion() {
        val yesNo = Ask("s_1", 0, null, "", false)
        assertEquals(listOf("Sí", "No"), NoticeRules.labels(yesNo, "Sí", "No"))
        fun sent(ask: Ask, choice: Int) = NoticeRules.answerBody(ask, choice)?.toString()?.let { JSONObject(it) }
        assertEquals(true, sent(yesNo, 0)?.getJSONObject("answer")?.getBoolean("yes"))
        assertEquals(false, sent(yesNo, 1)?.getJSONObject("answer")?.getBoolean("yes"))
        val one = Ask("s_1", 0, listOf("Casa", "Trabajo"), "", false)
        assertEquals(listOf("Casa", "Trabajo"), NoticeRules.labels(one, "Sí", "No"))
        val body = sent(one, 1)
        assertEquals("s_1", body?.getString("step"))
        assertEquals(0, body?.getInt("i"))
        assertEquals(1, body?.getJSONObject("answer")?.getInt("choice"))
        assertNull(NoticeRules.answerBody(one, 2))
        assertNull(NoticeRules.answerBody(yesNo, -1))
        val path = NoticeRules.answerPath(About("a_1", "r_1"))
        assertEquals("api/agent/automations/a_1/runs/r_1/answer", path)
        assertTrue(Paths.apiRequest("POST", path))
    }

    @Test
    fun aLockedPhoneAnswersNothing() {
        // Before Android 12 the app looks; from it the system asks to unlock before the touch counts.
        assertFalse(NoticeRules.unlocked(30, locked = true))
        assertTrue(NoticeRules.unlocked(30, locked = false))
        assertTrue(NoticeRules.unlocked(31, locked = true))
    }

    @Test
    fun whatTheServerSaysOfAnAnswer() {
        fun said(status: Int, body: String) =
            NoticeRules.outcome(JSONObject().put("ok", true).put("status", status).put("body", body))
        assertEquals(NoticeRules.Outcome.SENT, said(200, "{\"run\":\"r_1\"}"))
        assertEquals(NoticeRules.Outcome.GONE, said(200, "{\"gone\":true,\"cancelled\":true}"))
        assertEquals(NoticeRules.Outcome.PERSONAL_ONLY, said(403, "{\"error\":\"personal-device-only\"}"))
        assertEquals(NoticeRules.Outcome.SIGNED_OUT, said(401, "{}"))
        assertEquals(NoticeRules.Outcome.UNREACHED, said(503, "nada"))
        assertEquals(NoticeRules.Outcome.REFUSED, said(400, "{\"error\":\"bad-answer\"}"))
        // Its automation deleted: nothing is left to answer or to open.
        assertEquals(NoticeRules.Outcome.GONE, said(404, "{\"error\":\"not-found\"}"))
        assertEquals(NoticeRules.Outcome.REFUSED, said(404, "{\"detail\":\"Not Found\"}"))
        // Only a server not reached gives the buttons back.
        assertEquals(listOf(NoticeRules.Outcome.UNREACHED), NoticeRules.Outcome.values().filter { it.again })
        // Some other page's answer is not an answer taken.
        assertEquals(NoticeRules.Outcome.REFUSED, said(200, "<html></html>"))
        assertEquals(
            NoticeRules.Outcome.UNREACHED,
            NoticeRules.outcome(JSONObject().put("ok", false).put("offline", true)),
        )
        assertEquals(
            NoticeRules.Outcome.SIGNED_OUT,
            NoticeRules.outcome(JSONObject().put("ok", false).put("offline", false).put("notConfigured", true)),
        )
    }

    /** A-61: an answer that did not go because nobody is in says that, in place of the question. */
    @Test
    fun withNobodyInANoticeSaysNothingOfTheAccount() {
        val asked = Notice(
            "n1",
            "¿Apunto 12,50 € de ejemplo?",
            5,
            About("a_1", "r_1"),
            Ask("p1", 0, null, "Gastos de ejemplo", false),
        )
        val left = NoticeRules.bare(asked, "Sin enviar")
        assertEquals(NoticeRules.Said.BARE, NoticeRules.said("casa ana", null))
        assertEquals(NoticeRules.Said.WHOLE, NoticeRules.said("casa ana", "casa ana"))
        assertEquals(NoticeRules.Said.NOTHING, NoticeRules.said("casa ana", "casa bea"))
        assertEquals(NoticeRules.Said.NOTHING, NoticeRules.said(null, "casa bea"))
        // In the place of the one there was, and with nothing to press nor to open.
        assertEquals(Notice("n1", "Sin enviar", 0), left)
    }

    /** What the notice says of an answer, in the phone's language; and nobody else's app can press its buttons. */
    @Test
    fun theNoticeSpeaksBothLanguagesAndOnlyItsOwnButtonsAnswer() {
        fun said(folder: String) =
            Regex("<string name=\"((?:answer|notice)_\\w+)\">([^<]+)</string>")
                .findAll(File("src/main/res/$folder/strings.xml").readText())
                .associate { it.groupValues[1] to it.groupValues[2] }
        val es = said("values")
        val en = said("values-en")
        assertEquals(es.keys, en.keys)
        assertEquals(listOf("Sí", "No"), listOf(es["answer_yes"], es["answer_no"]))
        assertEquals(listOf("Yes", "No"), listOf(en["answer_yes"], en["answer_no"]))
        assertEquals("Boni does not answer: tap your answer again", en["answer_unreached"])
        // The answer's place, in both.
        for (key in listOf("answer_sending", "answer_sent")) for (all in listOf(es, en)) assertTrue(key, "%1\$s" in all[key]!!)
        val receiver = Regex("<receiver[^>]*\\.AnswerReceiver\"[^>]*>").find(File("src/main/AndroidManifest.xml").readText())
        assertTrue("exported=\"false\"" in receiver!!.value)
    }

    private companion object {
        const val SEALED =
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_" +
                "e3dBcDLa4LAPSvPoQuUAdsSftsfkPSMfI9nIZjKr8RLaTHCwmGHqYDEPAywzajV4XT-EdoQ28k_E1pouMezvpuXT1n8pDE7jOZqcmRD0IXCcHw2kT" +
                "obsFu9cQPgB0UdpzqUtj2ThrsnwfY5FqxlGiMX52mM1PG4CMxwG8831MaCK6sScffcsN_0zx"
    }
}
