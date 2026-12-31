package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What was made and deleted without network, as the phone's app keeps it and sends it with the app closed: the same
 * cases as the desktop's (apps/boni-desktop/made.test.cjs), and the worker's sending (docs/datos.md DT-47 to DT-49).
 */
class MadeLogicTest {
    private val by = "ejemplo"
    private val none = emptyList<JSONObject>()

    private fun json(text: String) = JSONObject(text)
    private fun op(what: String, id: String, more: String = "{}") = json(more).put("do", what).put("by", by).put("id", id)
    private fun new(id: String, at: Long = 10, title: String = "Uno") =
        op("new", id, """{"type":"libro","values":{"titulo":"$title"},"body":"","at":$at}""")
    private fun drop(id: String, own: String = "[4]") =
        op("drop", id, """{"type":"libro","title":"Uno","seen":5,"mark":"m/","own":$own,"entry":"$id@20","at":20}""")
    private fun after(list: List<JSONObject>, vararg ops: JSONObject) = ops.fold(list) { l, o -> MadeLogic.with(l, o) }
    private fun kinds(list: List<JSONObject>) = list.map { it.getString("kind") }

    /** The list on the disk, and a server that answers as `answer` says, with what it was sent. */
    private inner class Phone(var list: List<JSONObject>, val answer: (UnsentLogic.Request) -> HttpAnswer?) {
        val book = UnsentLogic.Book { 100 }
        val sent = mutableListOf<UnsentLogic.Request>()
        fun flush(kind: String, ready: (String) -> Boolean = { true }) = MadeLogic.flush(
            kind, by, book, { list }, { list = MadeLogic.with(list, it) }, { false },
            { r ->
                sent.add(r)
                answer(r)?.also { a -> if (a.status == 200) MadeLogic.withSent(list, by, r, a.body)?.let { list = it } }
            },
            ready,
        )
    }

    @Test
    fun aRowMadeHereIsOneEntryWithAllOfItUntilTheServerHasItSo() {
        var list = after(none, new("e_1"), op("edit", "e_1", """{"values":{"autor":"Ana"},"body":"Texto","at":10}"""))
        assertTrue(
            json("""{"kind":"new-row","by":"$by","id":"e_1","type":"libro","values":{"titulo":"Uno","autor":"Ana"},"body":"Texto","at":11}""")
                .similar(list.single()),
        )
        // Another account's is not this one's to change.
        list = after(list, op("edit", "e_1", """{"values":{"x":1},"at":30}""").put("by", "segunda"))
        assertFalse(list.single().getJSONObject("values").has("x"))
        // Sent, and written again before its answer: it stays, to be sent again; then it leaves.
        list = after(list, op("try", "e_1"), op("edit", "e_1", """{"values":{"titulo":"Dos"},"at":30}"""), op("made", "e_1", """{"at":11}"""))
        assertEquals(30, list.single().getLong("at"))
        assertTrue(list.single().getBoolean("tried"))
        assertEquals(none, after(list, op("made", "e_1", """{"at":30}""")))
    }

    @Test
    fun deletingARowMadeHereLeavesNothingToSendOrADeletionOnceItWasSent() {
        assertEquals(none, after(none, new("e_1"), drop("e_1")))
        val row = after(none, new("e_1"), op("try", "e_1"))
        val gone = after(row, drop("e_1"), op("own", "e_1", """{"own":[7,4]}""")).single()
        assertEquals("drop-row", gone.getString("kind"))
        assertEquals("[4,7]", gone.getJSONArray("own").toString())
        assertTrue(row.single().similar(gone.getJSONObject("row")))
        assertTrue(row.single().similar(after(listOf(gone), op("undrop", "e_1")).single()))
        assertEquals(none, after(after(none, drop("e_2")), op("undrop", "e_2")))
    }

    @Test
    fun whatTheWorkerSentWaitsForThePageToPutItOverItsCopy() {
        // DT-45: without this, a note typed as the app closed shows as it was, without network.
        val r = UnsentLogic.Request("PUT", "api/data/rows/r1", json("""{"values":{"a":1}}"""))
        assertNull(MadeLogic.withSent(none, by, r, """{"ok":true}"""))
        assertNull(MadeLogic.withSent(none, by, r, "<html>"))
        var list = MadeLogic.withSent(none, by, r, """{"ok":true,"seq":7}""")!!
        assertTrue(
            json("""{"kind":"sent","by":"$by","method":"PUT","path":"api/data/rows/r1","body":{"values":{"a":1}},"answer":{"ok":true,"seq":7}}""")
                .similar(list.single()),
        )
        for (i in 8..260) list = MadeLogic.withSent(list, by, r, """{"seq":$i}""")!!
        assertEquals(200, list.size)
        assertEquals(260, list.last().getJSONObject("answer").getInt("seq"))
        // What another version keeps in that file is not this one's to take out, nor what waits to be sent.
        val mixed = MadeLogic.withSent(listOf(json("""{"kind":"otra","id":"n1"}""")) + after(none, new("e_1")), by, r, """{"seq":1}""")!!
        assertEquals(listOf("otra", "new-row"), kinds(after(mixed, json("""{"do":"forget"}"""))))
        val took = json("""{"do":"took","sent":[{"path":"api/data/rows/r1","seq":1}]}""")
        assertEquals(listOf("otra", "new-row"), kinds(after(mixed, took)))
        // A deletion of that row knows that the change was this phone's.
        val dropped = MadeLogic.withSent(after(none, drop("r1", "[]")), by, r, """{"seq":9,"own":[8,9]}""")!!
        assertEquals("[8,9]", dropped[0].getJSONArray("own").toString())
        assertEquals(none, MadeLogic.parse("""[{"kind":"sent","body":{"tit"""))
    }

    @Test
    fun withTheAppClosedARowMadeHereIsSentWithItsIdAndLeavesWhenTheServerHasIt() {
        var list = after(none, new("e_2", title = "Dos"), new("e_1"))
        list = after(list, op("edit", "e_1", """{"values":{},"body":"Texto","at":12}"""))
        val phone = Phone(list) { HttpAnswer(200, """{"row":{"id":"x"},"own":[3],"seq":3}""") }
        assertEquals(MadeLogic.Flushed(2, false), phone.flush("new-row"))
        assertEquals(listOf("api/data/types/libro/rows"), phone.sent.map { it.path }.distinct())
        assertTrue(json("""{"id":"e_1","copy":"e_1","values":{"titulo":"Uno"},"body":"Texto","ids":["e_1@${phone.sent[0].body!!.getJSONArray("ids").getString(0).substringAfter("@")}"]}""").similar(phone.sent[0].body))
        // The page has them to put over its copy.
        assertEquals(listOf("sent", "sent"), kinds(phone.list))
    }

    @Test
    fun withNoAnswerItStaysAsSentAndWhatIsRefusedOrHalfTakenIsThePages() {
        val waits = after(none, new("e_1"), new("e_2"), new("e_3"))
        val out = Phone(waits) { null }
        assertEquals(MadeLogic.Flushed(0, retry = true, out = true), out.flush("new-row"))
        assertEquals(1, out.sent.size)
        assertEquals(3, out.list.size)
        assertTrue(out.list[0].getBoolean("tried"))
        val some = Phone(waits) { r ->
            when (r.body!!.getString("id")) {
                "e_1" -> HttpAnswer(410, """{"error":"collection-deleted"}""")
                "e_2" -> HttpAnswer(503, "")
                else -> HttpAnswer(200, """{"row":{},"not":{"fields":["autor"],"name":"Libros"},"seq":4}""")
            }
        }
        assertEquals(MadeLogic.Flushed(0, retry = true), some.flush("new-row"))
        // Sent again only what the server could not take then: the rest is refused as it is.
        some.sent.clear()
        some.flush("new-row")
        assertEquals(listOf("e_2"), some.sent.map { it.body!!.getString("id") })
        assertEquals(3, MadeLogic.waiting(some.list, by).size)
    }

    @Test
    fun aDeletionSaysUntilWhereThePhoneHadEverythingAndGoesOnce() {
        val phone = Phone(after(none, drop("e_1", "[4,7]"), drop("e_2"))) { HttpAnswer(200, """{"asked":true,"seq":9}""") }
        assertEquals(MadeLogic.Flushed(1, false), phone.flush("drop-row") { it != "e_2" })
        val r = phone.sent.single()
        assertEquals("DELETE", r.method)
        assertEquals("api/data/rows/e_1?seen=5&mark=m%2F&entry=e_1%4020&own=4%2C7", r.path)
        assertNull(r.body)
        assertTrue(Paths.apiRequest(r.method, r.path))
        assertEquals(listOf("e_2"), MadeLogic.waiting(phone.list, by).map { it.getString("id") })
    }

    @Test
    fun aRowMadeSentWrittenInAndDeletedGoesWithWhatWasWritten() {
        val list = after(none, new("e_1"), op("try", "e_1"), op("edit", "e_1", """{"values":{"titulo":"Dos"},"at":30}"""), drop("e_1"))
        val phone = Phone(list) { r -> HttpAnswer(200, if (r.method == "POST") """{"row":{},"own":[8],"seq":8}""" else """{"seq":9}""") }
        assertEquals(MadeLogic.Flushed(1, false), phone.flush("drop-row"))
        assertEquals(listOf("POST", "DELETE"), phone.sent.map { it.method })
        assertEquals("Dos", phone.sent[0].body!!.getJSONObject("values").getString("titulo"))
        assertTrue(phone.sent[1].path.endsWith("&own=4%2C8"))
    }

    @Test
    fun aRowRemembersEachVersionSentWithNoAnswerAndTheyGoWithTheNext() {
        var list = after(none, new("e_1"), op("try", "e_1"), op("try", "e_1"), op("edit", "e_1", """{"values":{"titulo":"Dos"},"at":30}"""))
        val phone = Phone(list) { null }
        phone.flush("new-row")
        assertEquals("""[{"values":{"titulo":"Uno"},"body":""}]""", phone.sent.single().body!!.getJSONArray("sent").toString())
        fun versions(l: List<JSONObject>) = l.single().getJSONArray("sent").let { a -> (0 until a.length()).map { a.getJSONObject(it).getLong("at") } }
        assertEquals(listOf(10L, 30L), versions(phone.list))
        list = after(phone.list, op("edit", "e_1", """{"values":{"titulo":"Tres"},"at":40}"""), op("made", "e_1", """{"at":30}"""))
        assertEquals(listOf(30L), versions(list))
        // Answered as it was first: what went after that may be there too, and is still this phone's.
        assertEquals(listOf(10L, 30L), versions(after(phone.list, op("edit", "e_1", """{"values":{"titulo":"Tres"},"at":40}"""), op("made", "e_1", """{"at":10}"""))))
    }

    @Test
    fun aServerOfBeforeRefusesARowThatComesWithItsIdInsteadOfMakingOneOfItsOwn() {
        val r = MadeLogic.requestOf(after(none, new("e_1")).single())!!
        assertEquals("e_1", r.body!!.getString("copy"))
    }

    @Test
    fun whatDidNotGoInOfARowThatWasDeletedIsThePages() {
        val list = after(none, new("e_1"), op("try", "e_1"), op("edit", "e_1", """{"values":{},"body":"De aquí","at":30}"""), drop("e_1"))
        for (answer in listOf(HttpAnswer(200, """{"row":{},"text":{"now":"Otro"},"seq":8}"""), HttpAnswer(409, """{"error":"taken"}"""))) {
            val phone = Phone(list) { answer }
            assertEquals(MadeLogic.Flushed(0, false), phone.flush("drop-row"))
            assertEquals(listOf("POST"), phone.sent.map { it.method })
            assertEquals(listOf("drop-row"), kinds(phone.list).filter { it != "sent" })
        }
    }

    @Test
    fun whatAServerCanDoIsAskedBeforeAnythingGoes() {
        assertEquals(setOf("id", "seen"), MadeLogic.canOf(HttpAnswer(200, """{"can":["id","seen"]}""")))
        assertEquals(emptySet<String>(), MadeLogic.canOf(HttpAnswer(404, """{"error":"not-found"}""")))
        assertEquals(emptySet<String>(), MadeLogic.canOf(HttpAnswer(403, """{"error":"no-calendar"}""")))
        for (no in listOf(null, HttpAnswer(401, "{}"), HttpAnswer(502, ""))) assertNull(MadeLogic.canOf(no))
        assertTrue(Paths.apiRequest("GET", "api/data/copy?can=1"))
    }

    @Test
    fun theWorkerHasNothingLeftOnceWhatWaitsIsThePagesToSay() {
        val book = UnsentLogic.Book { 100 }
        val list = after(none, new("e_1"))
        assertFalse(QueueWorker.idle(book, null, null, MadeLogic.text(list)))
        val said = after(list, op("why", "e_1").put("why", json("""{"code":"x"}""")))
        assertTrue(QueueWorker.idle(book, null, null, MadeLogic.text(said)))
        assertTrue(MadeLogic.waiting(said, by).isEmpty())
        // Written in again, it goes again.
        assertEquals(1, MadeLogic.waiting(after(said, op("edit", "e_1", """{"values":{},"at":30}""")), by).size)
    }
}
