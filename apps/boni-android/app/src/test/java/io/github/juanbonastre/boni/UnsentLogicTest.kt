package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What was typed and kept unsent, as the app keeps and sends it (task 109): the same cases as the desktop's
 * (apps/boni-desktop/unsent.test.cjs), and the worker's resend with the app closed.
 */
class UnsentLogicTest {
    private val ID = "e_01kaaaaaaaaaaaaaaaaaaaaaaa"
    private val REAL = "e_01kbbbbbbbbbbbbbbbbbbbbbbb"

    private fun page(id: String, at: Long, title: String) = JSONObject()
        .put("path", "api/pages/$id").put("at", at).put("id", id).put("kind", "page")
        .put("patch", JSONObject().put("title", title))

    /** A page's write with the server's copy it was made on and the marks of its saves in flight (task 209). */
    private fun based(id: String, at: Long, title: String, version: Int, vararg sent: String) = page(id, at, title)
        .put("base", JSONObject().put("version", version).put("title", "").put("icon", "").put("spec", JSONObject()))
        .put("sent", JSONArray(sent.toList()))

    private fun row(id: String, at: Long, values: JSONObject, body: String? = null) = JSONObject()
        .put("path", "api/data/rows/$id").put("at", at).put("id", id).put("kind", "row").put("values", values)
        .also { if (body != null) it.put("body", body) }

    private fun newPage(id: String, at: Long) = JSONObject()
        .put("path", "api/pages#$id").put("at", at).put("id", id).put("kind", "new-page").put("parent", JSONObject.NULL)

    private fun pageAnswer(id: String) = """{"page":{"id":"$id","title":""}}"""

    /** The same lists, entry by entry, whatever the order of their keys (org.json's on the JVM keeps none). */
    private fun assertSameList(expected: List<JSONObject>, actual: List<JSONObject>) {
        assertEquals(expected.map { it.toString() }.toString(), expected.size, actual.size)
        expected.indices.forEach { assertTrue("$it: ${actual[it]}", expected[it].similar(actual[it])) }
    }

    private fun assertBody(expected: String, actual: JSONObject?) = assertTrue("$actual", JSONObject(expected).similar(actual))

    /** A server that answers each request as `answer` says, recording what it was sent. */
    private class Server(val answer: (UnsentLogic.Request) -> HttpAnswer?) {
        val sent = mutableListOf<UnsentLogic.Request>()
        fun send(r: UnsentLogic.Request): HttpAnswer? {
            sent.add(r)
            return answer(r)
        }
    }

    private fun ok(r: UnsentLogic.Request) =
        if (r.method == "POST") HttpAnswer(201, pageAnswer(r.body!!.getString("id"))) else HttpAnswer(200, "{}")

    @Test
    fun onlyAPagesOrARowsWriteIsKeptUntilAnswered() {
        val book = UnsentLogic.Book { 10 }
        val t = book.sending("PUT", "api/pages/p1", JSONObject().put("title", "Uno"))!!
        assertEquals("api/pages/p1", t.path)
        assertEquals(listOf("patch.title"), t.fields)
        assertEquals(10L, t.at)
        assertTrue(book.sending("PUT", "api/data/rows/r1", null) != null)
        assertNull(book.sending("GET", "api/pages/p1", null))
        assertNull(book.sending("PUT", "api/data/rows/r1/type", null))
        assertNull(book.sending("POST", "api/pages", null)) // a create from elsewhere, with no id of its own
        assertEquals(ID, book.sending("POST", "api/pages", JSONObject().put("id", ID).put("title", ""))!!.made)
    }

    @Test
    fun anAnswerTakesOutOnlyTheFieldsItsRequestCarriedAndOnlyWhatWasTypedBeforeItLeft() {
        var now = 50L
        val book = UnsentLogic.Book { now }
        val values = JSONObject().put("amount", 5).put("note", "Ejemplo")
        val list = listOf(row("r1", 40, values, "Texto"), page("p1", 60, "Plan"))
        // Another part of the app wrote the row's amount only (D-68): its note and text stay.
        val t = book.sending("PUT", "api/data/rows/r1", JSONObject().put("values", JSONObject().put("amount", 5)))
        assertTrue(book.answered(t, true, "{}"))
        val left = book.left(list)
        assertEquals(2, left.size)
        assertEquals(listOf("values.note", "body"), UnsentLogic.fieldsOf(left[0]))
        // The page's title typed after its request left (60 > 55) stays: the server has the earlier one.
        now = 55
        assertTrue(book.answered(book.sending("PUT", "api/pages/p1", JSONObject().put("title", "Pl")), true, "{}"))
        assertSame(list[1], book.left(list)[1])
        // A request that did not reach the server takes nothing out.
        now = 70
        assertFalse(book.answered(book.sending("PUT", "api/pages/p1", JSONObject().put("title", "Plan")), false, ""))
        assertEquals(2, book.left(list).size)
    }

    @Test
    fun theListComesBackAsTheSameObjectsWhenNothingWasAnswered() {
        val book = UnsentLogic.Book { 10 }
        val list = listOf(newPage(ID, 1), page(ID, 2, "Plan"), row("r1", 3, JSONObject().put("a", 1)))
        val left = book.left(list)
        assertTrue(UnsentLogic.same(list, left))
        book.answered(book.sending("PUT", "api/data/rows/r1", JSONObject().put("values", JSONObject().put("a", 1))), true, "{}")
        assertFalse(UnsentLogic.same(list, book.left(list)))
    }

    @Test
    fun aPageMadeHereIsKeptUntilAnAnswerWithThePage() {
        val book = UnsentLogic.Book { 50 }
        val list = listOf(newPage(ID, 40), page(ID, 45, "Plan"))
        val create = JSONObject().put("id", ID).put("title", "").put("parent", JSONObject.NULL)
        // No answer, or one without the page (the session gone, too many requests): it stays.
        assertFalse(book.answered(book.sending("POST", "api/pages", create), false, ""))
        assertFalse(book.answered(book.sending("POST", "api/pages", create), true, """{"error":"unauthorized"}"""))
        assertSameList(list, book.left(list))
        // The server made it: what was typed in it is left, to it.
        assertTrue(book.answered(book.sending("POST", "api/pages", create), true, pageAnswer(ID)))
        assertTrue(book.isMade(ID))
        assertSameList(listOf(page(ID, 45, "Plan")), book.left(list))
        // A list kept before the page saw the answer does not bring the create back.
        assertSameList(listOf(page(ID, 60, "Plan de ejemplo")), book.left(listOf(newPage(ID, 40), page(ID, 60, "Plan de ejemplo"))))
    }

    @Test
    fun aServerBeforeTask109GaveThePageAnIdOfItsOwnAndWhatWasTypedInItMovesThere() {
        val book = UnsentLogic.Book { 50 }
        book.answered(book.sending("POST", "api/pages", JSONObject().put("id", ID).put("title", "")), true, pageAnswer(REAL))
        val left = book.left(listOf(newPage(ID, 40), page(ID, 45, "Plan"), page(REAL, 30, "Pl")))
        assertEquals(1, left.size)
        assertEquals("api/pages/$REAL", left[0].getString("path"))
        assertEquals(REAL, left[0].getString("id"))
        assertEquals("Plan", left[0].getJSONObject("patch").getString("title")) // the later write wins
    }

    @Test
    fun theWorkerSendsThePagesMadeHereFirstThenWhatWasTyped() {
        val book = UnsentLogic.Book { 100 }
        val list = listOf(row("r1", 1, JSONObject().put("a", 1), "Texto"), page(ID, 2, "Plan"), newPage(ID, 3))
        val server = Server(::ok)
        var answers = 0
        val out = UnsentLogic.flush(list, book, { false }, server::send) { answers++ }
        assertEquals(UnsentLogic.Flushed(3, false), out)
        assertEquals(3, answers)
        assertEquals(listOf("POST api/pages", "PUT api/data/rows/r1", "PUT api/pages/$ID"), server.sent.map { "${it.method} ${it.path}" })
        assertBody("""{"id":"$ID","title":"","parent":null}""", server.sent[0].body)
        assertBody("""{"values":{"a":1},"body":"Texto"}""", server.sent[1].body)
        assertBody("""{"title":"Plan"}""", server.sent[2].body)
        assertEquals(0, book.left(list).size)
    }

    @Test
    fun whatWasTypedInAPageTheServerHasNotMadeWaitsForIt() {
        val book = UnsentLogic.Book { 100 }
        val list = listOf(newPage(ID, 1), page(ID, 2, "Plan"), page("p2", 3, "Otra"))
        // The create fails (the server restarting): the page's write waits; another page's goes.
        val server = Server { r -> if (r.method == "POST") HttpAnswer(503, "") else ok(r) }
        val out = UnsentLogic.flush(list, book, { false }, server::send)
        assertEquals(UnsentLogic.Flushed(1, true), out)
        assertEquals(listOf("POST api/pages", "PUT api/pages/p2"), server.sent.map { "${it.method} ${it.path}" })
        assertSameList(list.take(2), book.left(list))
        // Refused (a bad id): it is not made and stays, for the page to say so; what was typed in it waits too.
        val refused = Server { r -> if (r.method == "POST") HttpAnswer(400, """{"error":"bad id"}""") else ok(r) }
        assertEquals(UnsentLogic.Flushed(1, false), UnsentLogic.flush(book.left(list), book, { false }, refused::send))
        assertEquals(1, refused.sent.size)
        assertSameList(list.take(2), book.left(list))
    }

    @Test
    fun noConnectionOrASessionGoneStopsItAllAndKeepsIt() {
        for (answer in listOf<HttpAnswer?>(null, HttpAnswer(401, """{"error":"unauthorized"}"""))) {
            val book = UnsentLogic.Book { 100 }
            val list = listOf(page("p1", 1, "Uno"), page("p2", 2, "Dos"))
            val server = Server { answer }
            assertEquals(UnsentLogic.Flushed(0, true), UnsentLogic.flush(list, book, { false }, server::send))
            assertEquals(1, server.sent.size)
            assertSameList(list, book.left(list))
        }
    }

    @Test
    fun aFailingServerATimeoutOrTooManyRequestsKeepThatOneAndTheOthersGo() {
        for (status in listOf(500, 503, 403, 408, 429)) {
            val book = UnsentLogic.Book { 100 }
            val list = listOf(page("p1", 1, "Uno"), page("p2", 2, "Dos"))
            val server = Server { r -> if (r.path == "api/pages/p1") HttpAnswer(status, "") else ok(r) }
            assertEquals(UnsentLogic.Flushed(1, true), UnsentLogic.flush(list, book, { false }, server::send))
            assertSameList(list.take(1), book.left(list))
        }
    }

    @Test
    fun aRefusedWriteWaitsForThePageWhichSaysIt() {
        // Task 211: nothing typed goes without a word (a note deleted elsewhere, one bad value among several); the
        // others go, and no later run is asked for it.
        for (status in listOf(400, 404, 409, 410)) {
            val book = UnsentLogic.Book { 100 }
            val list = listOf(page("p1", 1, "Uno"), page("p2", 2, "Dos"))
            val server = Server { r -> if (r.path == "api/pages/p1") HttpAnswer(status, "{}") else ok(r) }
            assertEquals(UnsentLogic.Flushed(1, false), UnsentLogic.flush(list, book, { false }, server::send))
            assertSameList(list.take(1), book.left(list))
        }
    }

    @Test
    fun onlyAnAnswerThatTookAWriteTakesItOut() {
        assertTrue(listOf(200, 201, 204).all { UnsentLogic.taken(it) })
        assertFalse(listOf(400, 401, 403, 404, 408, 409, 410, 429, 500, 503).any { UnsentLogic.taken(it) })
        assertEquals(listOf(401, 403, 408, 429, 500), listOf(400, 401, 403, 404, 408, 409, 410, 429, 500).filter { UnsentLogic.later(it) })
    }

    @Test
    fun problem411TheChangeOfALongNoteCarriesItsText() {
        val body = JSONObject("""{"values":{"a":"1"},"bodyPart":{"of":"marca","at":5,"cut":0,"put":" largo"}}""")
        assertEquals(listOf("values.a", "body"), UnsentLogic.carriedBy("api/data/rows/r1", body))
    }

    @Test
    fun problem22TwoWritesOfARowKeepWhatEachFieldHadFirst() {
        val first = row("r1", 10, JSONObject().put("a", "B").put("b", "1")).put("was", JSONObject("""{"a":["A"],"b":["0"]}"""))
        val second = row("r1", 20, JSONObject().put("a", "C")).put("was", JSONObject("""{"a":["B"]}"""))
        val both = UnsentLogic.joined(first, second)
        assertBody("""{"a":["A","B"],"b":["0"]}""", both.getJSONObject("was"))
        // One written over anything stays so.
        val third = UnsentLogic.joined(both, row("r1", 30, JSONObject().put("a", "D")))
        assertBody("""{"b":["0"]}""", third.getJSONObject("was"))
    }

    @Test
    fun task368EachFieldKeepsTheNamesOfItsWritesTheLastFirst() {
        val first = row("e_1", 10, JSONObject().put("a", "B").put("b", "1")).put("ids", JSONObject("""{"a":["x"],"b":["x"]}"""))
        // `c` was answered: it is not in it any more, and neither are its names.
        val second = row("e_1", 20, JSONObject().put("a", "C")).put("ids", JSONObject("""{"a":["y","x"],"c":["w"]}"""))
        val both = UnsentLogic.joined(first, second)
        assertBody("""{"a":["y","x"],"b":["x"]}""", both.getJSONObject("ids"))
        for (offers in listOf(true, false))
            assertBody("""{"a":["y","x"],"b":["x"]}""", UnsentLogic.requestOf(both, offers)!!.body!!.getJSONObject("ids"))
    }

    @Test
    fun task245ANotesTextGoesWithWhatItWasMadeOn() {
        fun text(at: Long, body: String, made: String?) = row("r1", at, JSONObject()).put("body", body)
            .also { if (made != null) it.put("bodyMade", JSONObject(made)) }
        val both = UnsentLogic.joined(
            text(10, "Uno", """{"base":"Cero","was":["m0"]}"""),
            text(20, "Dos", """{"base":"Uno","was":["m0","m1"]}"""),
        )
        assertBody("""{"base":"Cero","was":["m0","m1"]}""", both.getJSONObject("bodyMade"))
        assertBody("""{"values":{},"body":"Dos","bodyWas":["m0","m1"]}""", UnsentLogic.requestOf(both)!!.body)
        // One written over anything stays so, and it goes with its text.
        assertFalse(UnsentLogic.joined(both, text(30, "Tres", null)).has("bodyMade"))
        val left = UnsentLogic.without(both.put("values", JSONObject().put("a", "1")), listOf("body"))!!
        assertFalse(left.has("body") || left.has("bodyMade"))
    }

    @Test
    fun problem10TheLaterWriteSaysWhetherItIsInTheTrash() {
        val gone = page("p1", 10, "Uno").put("gone", true)
        assertFalse(UnsentLogic.joined(gone, page("p1", 20, "Dos")).has("gone"))
        assertTrue(UnsentLogic.joined(page("p1", 5, "Un"), gone).getBoolean("gone"))
    }

    @Test
    fun whatAnotherAccountTypedIsNotSentAsThisOnes() {
        val list = listOf(page("p1", 1, "Uno").put("by", "ejemplo.uno"), page("p2", 2, "Dos").put("by", "ejemplo.dos"), page("p3", 3, "Tres"))
        assertSameList(listOf(list[0], list[2]), UnsentLogic.ofAccount(list, "ejemplo.uno"))
    }

    @Test
    fun theWorkerStopsWhenThePageIsBack() {
        val book = UnsentLogic.Book { 100 }
        val list = listOf(page("p1", 1, "Uno"), page("p2", 2, "Dos"))
        val server = Server(::ok)
        var back = false
        val out = UnsentLogic.flush(list, book, { back }, { r -> server.send(r).also { back = true } })
        assertEquals(UnsentLogic.Flushed(1, true), out)
        assertEquals(1, server.sent.size)
        assertSameList(list.drop(1), book.left(list))
    }

    @Test
    fun whatThePageHadInFlightAndWasAnsweredIsNotSentAgain() {
        var now = 100L
        val book = UnsentLogic.Book { now }
        // The app hid with the page's write in flight; its answer came once the list was kept.
        val list = listOf(page("p1", 50, "Uno"), page("p2", 60, "Dos"))
        val t = book.sending("PUT", "api/pages/p1", JSONObject().put("title", "Uno"))
        book.answered(t, true, "{}")
        now = 200
        val server = Server(::ok)
        assertEquals(UnsentLogic.Flushed(1, false), UnsentLogic.flush(list, book, { false }, server::send))
        assertEquals(listOf("api/pages/p2"), server.sent.map { it.path })
    }

    @Test
    fun problem10And22WhatCannotBeWrittenAsItIsWaitsForThePage() {
        // Task 211: one known to be in the trash is not sent; a 410 and a 409 leave what was typed kept.
        val book = UnsentLogic.Book { 100 }
        val was = JSONObject("""{"nota":["A"]}""")
        val list = listOf(
            page("p1", 50, "Uno").put("gone", true),
            page("p2", 50, "Dos"),
            row("r1", 50, JSONObject().put("nota", "B")).put("was", was),
        )
        val server = Server { r -> HttpAnswer(if (r.path == "api/pages/p2") 410 else 409, "{}") }
        assertEquals(UnsentLogic.Flushed(0, false), UnsentLogic.flush(list, book, { false }, server::send))
        assertEquals(listOf("api/pages/p2", "api/data/rows/r1"), server.sent.map { it.path })
        assertBody("""{"values":{"nota":"B"},"was":{"nota":["A"]}}""", server.sent[1].body)
        assertSameList(list, book.left(list))
    }

    @Test
    fun withTheAppHiddenAWriteAsksForAJobBehindTheOneThereNeverInItsPlace() {
        // On a phone, a job asked for in place of the one onStop left, as the app was ended, left none.
        assertEquals(UnsentLogic.Ask.BEHIND, UnsentLogic.ask(foreground = false, due = true))
        assertEquals(UnsentLogic.Ask.IN_PLACE, UnsentLogic.ask(foreground = true, due = true))
        assertEquals(UnsentLogic.Ask.NONE, UnsentLogic.ask(foreground = false, due = false))
        assertEquals(UnsentLogic.Ask.NONE, UnsentLogic.ask(foreground = true, due = false))
    }

    @Test
    fun onlyAKeptWritesShapeIsSent() {
        assertNull(UnsentLogic.requestOf(JSONObject().put("path", "api/pages/p1").put("id", "p1").put("kind", "page")))
        assertNull(UnsentLogic.requestOf(page("p1", 1, "Uno").put("path", "api/settings")))
        assertNull(UnsentLogic.requestOf(page("p1", 1, "Uno").put("kind", "other")))
        assertNull(UnsentLogic.requestOf(newPage(ID, 1).put("parent", 5)))
        assertBody("""{"id":"$ID","title":"","parent":"p0"}""", UnsentLogic.requestOf(newPage(ID, 1).put("parent", "p0"))!!.body)
        assertEquals(emptyList<JSONObject>(), UnsentLogic.parse("no es una lista"))
        assertEquals(1, UnsentLogic.parse("""[{"path":"api/pages/p1"},{"no":"path"},3]""").size)
    }

    @Test
    fun theJobMadeAsTheAppHidesWaitsForWhatThePageKeepsJustAfterButNeverLong() {
        // Task 121: an expedited job cannot be delayed, so it waits itself until the moment it was given.
        assertEquals(1_500L, UnsentLogic.waitFor(notBefore = 2_500, now = 1_000, max = 1_500))
        assertEquals(500L, UnsentLogic.waitFor(notBefore = 2_500, now = 2_000, max = 1_500))
        assertEquals(0L, UnsentLogic.waitFor(notBefore = 0, now = 2_000, max = 1_500))
        // A clock moved back does not hold it.
        assertEquals(1_500L, UnsentLogic.waitFor(notBefore = 1_000_000, now = 2_000, max = 1_500))
    }

    @Test
    fun aRunThatReachedNoServerTriesAgainSoonAFewTimesThenLeavesItToTheBackoff() {
        // Task 121: once, a job's next try came minutes after the server was back; a few in the same run go first.
        assertEquals(listOf(3_000L, 6_000L, 12_000L, null), (0..3).map { UnsentLogic.againIn(it, stopped = false) })
        assertNull(UnsentLogic.againIn(0, stopped = true))
    }

    @Test
    fun theRunAfterOneThatSentNothingComesSoonThenLessOftenNeverPastTenMinutes() {
        // Task 121's phone run: the retry WorkManager keeps was lost to a kill as the run ended; the run asks itself.
        assertEquals(
            listOf(30_000L, 60_000L, 120_000L, 240_000L, 480_000L, 600_000L, 600_000L),
            listOf(0, 1, 2, 3, 4, 5, 40).map { UnsentLogic.laterIn(it) },
        )
        assertEquals(30_000L, UnsentLogic.laterIn(-1))
    }

    @Test
    fun thePagesSaveNamesTheVersionItWasMadeOnAndTheListIsLeftAsItWas() {
        // Without it the server writes it over what another device changed meanwhile (task 209).
        val w = based("p1", 1, "Uno", 3, "title:1a2b3c")
        val r = UnsentLogic.requestOf(w)!!
        assertEquals("PUT api/pages/p1", "${r.method} ${r.path}")
        assertBody("""{"title":"Uno","base":3}""", r.body)
        assertSameList(listOf(based("p1", 1, "Uno", 3, "title:1a2b3c")), listOf(w))
        // Kept before task 209, or with a base that says no version: it goes without one, as before.
        assertBody("""{"title":"Uno"}""", UnsentLogic.requestOf(page("p1", 1, "Uno"))!!.body)
        assertBody("""{"title":"Uno"}""", UnsentLogic.requestOf(page("p1", 1, "Uno").put("base", JSONObject()))!!.body)
        assertBody("""{"title":"Uno"}""", UnsentLogic.requestOf(page("p1", 1, "Uno").put("base", JSONObject().put("version", "3")))!!.body)
    }

    @Test
    fun aPagesSaveTheServerRefusesStaysKeptWholeWithNoLaterTryAndTheOthersGo() {
        for (status in listOf(409, 400, 413)) {
            val book = UnsentLogic.Book { 100 }
            val list = listOf(based("p1", 1, "Uno", 3, "title:1a2b3c"), page("p2", 2, "Dos"), row("r1", 3, JSONObject().put("a", 1)))
            val server = Server { r -> if (r.path == "api/pages/p1") HttpAnswer(status, """{"error":"stale"}""") else ok(r) }
            // No later try: the run ends as one that sent everything, with no run of its own after it (`laterIn`).
            assertEquals("$status", UnsentLogic.Flushed(2, false), UnsentLogic.flush(list, book, { false }, server::send))
            assertEquals(listOf("api/pages/p1", "api/pages/p2", "api/data/rows/r1"), server.sent.map { it.path })
            // Its text, its base and its marks, for the app to merge it with when it opens.
            assertSameList(list.take(1), book.left(list))
        }
    }

    @Test
    fun aRefusedSaveIsNotSentAgainUntilItChanges() {
        val book = UnsentLogic.Book { 100 }
        val server = Server { HttpAnswer(409, """{"error":"stale"}""") }
        val stale = based("p1", 1, "Uno", 3)
        repeat(3) { assertEquals(UnsentLogic.Flushed(0, false), UnsentLogic.flush(listOf(stale), book, { false }, server::send)) }
        assertEquals(1, server.sent.size)
        assertTrue(book.isRefused(stale))
        // Typed in again, or merged by the page on the version there is now: another save.
        assertFalse(book.isRefused(based("p1", 2, "Uno y", 3)))
        assertFalse(book.isRefused(based("p1", 1, "Uno", 4)))
        assertFalse(book.isRefused(based("p2", 1, "Uno", 3)))
        val merged = Server(::ok)
        assertEquals(UnsentLogic.Flushed(1, false), UnsentLogic.flush(listOf(based("p1", 1, "Uno", 4)), book, { false }, merged::send))
        assertBody("""{"title":"Uno","base":4}""", merged.sent.single().body)
    }

    @Test
    fun aNotesWriteTheServerRefusesWaitsForThePageToo() {
        val book = UnsentLogic.Book { 100 }
        val list = listOf(row("r1", 1, JSONObject().put("a", 1)))
        assertEquals(UnsentLogic.Flushed(0, false), UnsentLogic.flush(list, book, { false }, Server { HttpAnswer(400, "") }::send))
        assertSameList(list, book.left(list))
        assertTrue(book.isRefused(list[0]))
    }

    @Test
    fun whatAPagesWriteWasMadeOnAndItsMarksTravelWithItAsInThePage() {
        // core/unsent.ts `merged`: the earlier's stay unless the later says its own.
        val old = based("p1", 1, "Uno", 3, "title:1a2b3c")
        val kept = UnsentLogic.joined(old, JSONObject(page("p1", 2, "Dos").toString()))
        assertSameList(listOf(based("p1", 2, "Dos", 3, "title:1a2b3c")), listOf(kept))
        assertSameList(listOf(based("p1", 2, "Dos", 4)), listOf(UnsentLogic.joined(old, based("p1", 2, "Dos", 4))))
        // An answer for one of its fields leaves the rest on the same base; the last field takes them with it.
        val two = based("p1", 1, "Uno", 3, "title:1a2b3c").also { it.getJSONObject("patch").put("icon", "🌱") }
        val rest = UnsentLogic.without(two, listOf("patch.icon"))!!
        assertSameList(listOf(old), listOf(rest))
        assertNull(UnsentLogic.without(rest, listOf("patch.title")))
        // A page made here that a server before task 109 gave another id: joined there, on that one's base.
        val book = UnsentLogic.Book { 50 }
        book.answered(book.sending("POST", "api/pages", JSONObject().put("id", ID).put("title", "")), true, pageAnswer(REAL))
        assertSameList(
            listOf(based(REAL, 45, "Plan", 3, "title:1a2b3c")),
            book.left(listOf(based(REAL, 30, "Pl", 3, "title:1a2b3c"), page(ID, 45, "Plan"))),
        )
    }

    private val R1 = "e_01kccccccccccccccccccccccc"

    @Test
    fun whatIsKeptOfARowGoesToBeJoinedWithWhatItIsNow() {
        // docs/datos.md DT-48: it did not arrive as it was written, so what clashes waits in the Bandeja.
        val w = row(R1, 7, JSONObject().put("a", "1")).put("was", JSONObject().put("a", JSONArray(listOf("0"))))
        assertBody("""{"values":{"a":"1"},"was":{"a":["0"]},"offer":true,"entry":"$R1@7"}""", UnsentLogic.requestOf(w, true)!!.body)
        w.put("entry", "$R1@3")
        assertEquals("$R1@3", UnsentLogic.requestOf(w, true)!!.body!!.getString("entry"))
        // A server that does not know how, or a row that stands for something else: as always.
        assertFalse(UnsentLogic.requestOf(w)!!.body!!.has("offer"))
        assertFalse(UnsentLogic.requestOf(row("sys_a", 7, JSONObject().put("a", "1")), true)!!.body!!.has("offer"))
        // Written again, it is still the same one to the server.
        assertEquals("$R1@3", UnsentLogic.joined(w, row(R1, 9, JSONObject().put("a", "2")).put("entry", "$R1@9")).getString("entry"))
        // Each column goes as it was seen the last time it was written in.
        w.put("seen", JSONObject().put("a", "t~4"))
        val more = row(R1, 9, JSONObject().put("b", "2")).put("seen", JSONObject().put("b", "t~7"))
        val both = UnsentLogic.joined(w, more)
        assertEquals("""{"a":"t~4","b":"t~7"}""", UnsentLogic.requestOf(both, true)!!.body!!.getJSONObject("seen").toString())
        assertFalse(UnsentLogic.joined(w, row(R1, 10, JSONObject().put("a", "3"))).has("seen"))
    }

    @Test
    fun whatAnAnswerSaysDidNotGoInStaysKeptForThePage() {
        val book = UnsentLogic.Book { 100 }
        val list = listOf(row(R1, 7, JSONObject().put("a", "1").put("b", "2"), "Texto"))
        val said = """{"row":{},"not":{"fields":["b"],"name":"Evento"},"text":{"now":"Otro"},"seq":5}"""
        val server = Server { HttpAnswer(200, said) }
        assertEquals(
            UnsentLogic.Flushed(1, false),
            UnsentLogic.flush(list, book, { false }, server::send, offers = true),
        )
        val left = book.left(list)
        assertSameList(listOf(row(R1, 7, JSONObject().put("b", "2"), "Texto")), left)
        // This process does not send it again: the page joins the text and says the rest.
        UnsentLogic.flush(left, book, { false }, server::send, offers = true)
        assertEquals(1, server.sent.size)
        // The same answer to the page's own request.
        val other = UnsentLogic.Book { 100 }
        val ticket = other.sending("PUT", "api/data/rows/$R1", UnsentLogic.requestOf(list[0], true)!!.body)
        assertTrue(other.answered(ticket, true, said))
        assertEquals(listOf("values.b", "body"), UnsentLogic.fieldsOf(other.left(list)[0]))
    }
}
