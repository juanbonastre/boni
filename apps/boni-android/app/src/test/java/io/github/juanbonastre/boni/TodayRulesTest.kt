package io.github.juanbonastre.boni

import io.github.juanbonastre.boni.TodayRules.Row
import io.github.juanbonastre.boni.TodayRules.Tick
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Locale

/** What the widget of the day shows, and what becomes of its ticks (task 325). */
class TodayRulesTest {
    private val account = "https://boni.example.ts.net ejemplo"
    private val es = Locale.forLanguageTag("es")
    private val zone = ZoneId.of("Europe/Madrid")
    private val day = LocalDate.of(2026, 12, 26)
    private val now = LocalDateTime.of(2026, 12, 26, 18, 40).atZone(zone).toInstant().toEpochMilli()

    private fun item(id: String, start: String? = null, done: Boolean = false, field: String? = "f_done", time: String? = null) =
        JSONObject().put("id", id).put("title", "Cosa $id").put("start", start ?: JSONObject.NULL).put("done", done)
            .put("doneField", field ?: JSONObject.NULL).put("time", time ?: JSONObject.NULL).put("day", time ?: JSONObject.NULL)

    private fun undone(id: String, on: String, time: String? = null) =
        JSONObject().put("id", id).put("title", "Cosa $id").put("day", on).put("time", time ?: JSONObject.NULL).put("doneField", "f_done")

    private fun answer(items: List<JSONObject>, left: List<JSONObject> = emptyList(), leftTotal: Int = left.size, on: String = "2026-12-26") =
        JSONObject().put("day", on).put("items", JSONArray(items)).put("total", items.size)
            .put("left", JSONObject().put("items", JSONArray(left)).put("total", leftTotal)).toString()

    private fun kept(items: List<JSONObject>, left: List<JSONObject> = emptyList(), total: Int = left.size) =
        TodayRules.keep(account, day, zone, now, answer(items, left, total), null)!!

    private fun lists(kept: String?, mine: List<JSONObject> = emptyList(), app: Map<String, Boolean> = emptyMap(), at: Long = now) =
        TodayRules.lists(kept, account, day, zone, at, es, TodayRules.boxes(mine), app)

    private val tick = Tick("e_1", "f_done", true)
    private fun ticked(t: Tick = tick, text: String? = null, at: Long = now) = TodayRules.withTick(text, t, account, at, "Europe/Madrid")

    @Test
    fun theDaysLinesAndWhatWasLeftUndone() {
        val l = lists(kept(listOf(item("e_1", "17:30"), item("e_2", "20:00", field = null)), listOf(undone("e_3", "2026-12-23"))))!!
        assertEquals(listOf("17:30", "20:00"), l.today.map { it.whenIs })
        assertEquals(tick, l.today[0].tick)
        assertNull(l.today[1].tick) // an event
        assertEquals("23 dic", l.left[0].whenIs)
        assertEquals(1, l.leftTotal)
    }

    /** Task 386: its id is Boni Calendar's, with what its own calendar calls it, and it has nothing to tick. */
    @Test
    fun anEventOfAnExternalCalendarIsALineThatOpensInTheCalendar() {
        val id = "ext:ext-ocio:concierto@example.com~20813"
        val outside = item(id, "20:00", field = "f_done").put("external", true).put("type", "").put("task", false).put("collection", "Conciertos")
        val bad = listOf(item("ext:sin-decirlo"), item("e_9").put("external", true), item("ext:" + "x".repeat(1000)).put("external", true))
        val l = lists(kept(listOf(item("e_1", "17:30"), outside) + bad))!!
        assertEquals(listOf("e_1", id), l.today.map { it.id })
        assertEquals(listOf(false, true), l.today.map { it.external })
        // Whose it is; of his own records, which show no collection here, nothing.
        assertEquals(listOf("", "Conciertos"), l.today.map { it.calendar })
        assertNull(l.today[1].tick)
        assertEquals("20:00", l.today[1].whenIs)
        // Begun, its line goes first when not all fit, as any event's.
        assertTrue(lists(kept(listOf(item(id, "10:00").put("external", true).put("task", false))))!!.today[0].over)
    }

    @Test
    fun aCalendarWhoseEventsHaveNotComeIsSaidUnderTheLines() {
        val said = JSONObject(answer(listOf(item("e_1"), item("e_2")))).put("missing", JSONArray(listOf("Conciertos"))).toString()
        val l = lists(TodayRules.keep(account, day, zone, now, said, null))!!
        val last = Row.More(0, 0, listOf("Conciertos"))
        assertEquals(listOf("Task", "Task", "More"), TodayRules.rows(l, 200).map { it::class.simpleName })
        assertEquals(last, TodayRules.rows(l, 122).last())
        // With no room for it, a line leaves and is counted there.
        assertEquals(Row.More(1, 0, listOf("Conciertos")), TodayRules.rows(l, 100).last())
        assertEquals(emptyList<String>(), lists(kept(listOf(item("e_1"))))!!.missing)
    }

    @Test
    fun neverAnotherDaysListNorAnotherAccounts() {
        val k = kept(listOf(item("e_1")))
        assertNull(TodayRules.lists(k, account, day.plusDays(1), zone, now, es))
        assertNull(TodayRules.lists(k, "$account.2", day, zone, now, es))
        assertNull(TodayRules.lists(k, null, day, zone, now, es))
        assertNull(TodayRules.since(k, account, day.plusDays(1), zone))
        assertEquals(now, TodayRules.since(k, account, day, zone))
        // Nor one with the hours of the zone it was asked for in.
        assertNull(TodayRules.lists(k, account, day, ZoneId.of("America/New_York"), now, es))
        // Asked for before midnight, answered after it.
        assertNull(TodayRules.keep(account, day.plusDays(1), zone, now, answer(emptyList()), k))
    }

    @Test
    fun whatIsNoListIsNotKept() {
        for (t in listOf("", "<html>", "[]", "{}", """{"day":"2026-12-26","items":3}""")) assertNull(t, TodayRules.keep(account, day, zone, now, t, null))
        for (t in listOf(null, "", "{", """{"account":"$account","day":"2026-12-26"}""")) assertNull(t, lists(t))
        // An account with no calendar has a day with nothing in it.
        val none = TodayRules.keep(account, day, zone, now, """{"day":null,"items":[],"total":0}""", null)
        assertEquals(listOf(Row.Nothing), TodayRules.rows(lists(none)!!, 200))
    }

    @Test
    fun aPressIsShownAtOnceAndTheSameTwiceIsOne() {
        val k = kept(listOf(item("e_1")), listOf(undone("e_3", "2026-12-23")))
        val once = ticked()
        assertEquals(1, once.size)
        assertEquals(UnsentLogic.text(once), UnsentLogic.text(ticked(text = UnsentLogic.text(once), at = now + 5)))
        val l = lists(k, once)!!
        assertTrue(l.today[0].done)
        assertEquals(tick.copy(done = false), l.today[0].tick)
        // Unticked before it was sent: what is asked now takes its place.
        val back = ticked(tick.copy(done = false), UnsentLogic.text(once), now + 9)
        assertEquals(1, back.size)
        assertFalse(lists(k, back)!!.today[0].done)
        // One left undone stays, struck, to be unticked.
        assertTrue(lists(k, ticked(Tick("e_3", "f_done", true)))!!.left[0].done)
    }

    @Test
    fun aTickLeavesTheListOnlyWithTheAnswerToIt() {
        val first = ticked().single()
        val text = UnsentLogic.text(listOf(first))
        assertEquals(0, TodayRules.without(text, first).size)
        // Pressed again while it was on its way: the new one is still to be sent.
        val then = UnsentLogic.text(ticked(tick.copy(done = false), text, now + 1))
        assertEquals(1, TodayRules.without(then, first).size)
        // Another account's stays with it.
        assertEquals(0, TodayRules.ticksOf(text, "$account.2").size)
        assertEquals(0, TodayRules.ticksOf(text, null).size)
        assertEquals(2, TodayRules.withTick(text, tick, "$account.2", now, "UTC").size)
    }

    @Test
    fun whatTheServerIsAsked() {
        val w = ticked().single()
        val r = TodayRules.requestOf(w, offers = true)!!
        assertEquals("PUT api/data/rows/e_1", "${r.method} ${r.path}")
        // Over the other value or none, and with the same name each time it is sent.
        assertEquals("""{"f_done":[false,null]}""", r.body!!.getJSONObject("was").toString())
        assertEquals("e_1@$now", r.body!!.getString("entry"))
        assertFalse(TodayRules.requestOf(w, offers = false)!!.body!!.has("offer"))
        // Its own name first, then that of the press it takes the place of (D-119).
        val back = ticked(tick.copy(done = false), UnsentLogic.text(listOf(w)), now + 1).single()
        assertEquals("""{"f_done":["tick:e_1@${now + 1}","tick:e_1@$now"]}""", TodayRules.requestOf(back, true)!!.body!!.getJSONObject("ids").toString())
        val one = TodayRules.requestOf(ticked(Tick("e_5", "f_done", true, "2026-12-26", "2026-12-27")).single(), true)!!
        assertEquals("POST api/data/today?tz=Europe%2FMadrid", "${one.method} ${one.path}")
        assertEquals("2026-12-26 2026-12-27 done", one.body!!.run { "${get("time")} ${get("day")} ${get("to")}" })
        for (x in listOf(r, one)) assertTrue(x.path, Paths.apiRequest(x.method, x.path))
    }

    /** One sending with a server that answers `status` (null: not reached, or its answer lost); what is left after it. */
    private fun sent(text: String, vararg status: Int?, seen: MutableList<String> = mutableListOf()): Pair<String, Boolean> {
        var now = text
        val answers = status.iterator()
        val left = TodayRules.flush(TodayRules.ticksOf(text, account), true, { false }, { r ->
            seen += r.body.toString()
            answers.next()?.let { HttpAnswer(it, "") }
        }) { w, _ -> now = UnsentLogic.text(TodayRules.without(now, w)) }
        return now to left
    }

    @Test
    fun aTickIsNeitherLostNorSentAsAnother() {
        val two = UnsentLogic.text(ticked(Tick("e_2", "f_done", true), UnsentLogic.text(ticked()), now + 1))
        // No network, a session over, a server failing: both are still there.
        assertEquals(two to true, sent(two, null))
        assertEquals(two to true, sent(two, 401))
        assertEquals(two to true, sent(two, 503, 429))
        // The answer was lost: it goes again as the same write, which the server knows by its name.
        val seen = mutableListOf<String>()
        val once = sent(two, 200, null, seen = seen)
        assertTrue(once.second)
        assertEquals(1, TodayRules.ticks(once.first).size)
        assertEquals("[]" to false, sent(once.first, 200, seen = seen))
        assertEquals(seen[1], seen[2])
        // Refused: how it is there is what counts, and it does not go for ever.
        for (no in listOf(400, 404, 409, 410)) assertEquals("[]" to false, sent(UnsentLogic.text(ticked()), no))
        assertTrue(TodayRules.flush(ticked(), true, { true }, { null }) { _, _ -> })
    }

    @Test
    fun oneTimeOfASeriesIsTakenBackOnlyBeforeItIsSent() {
        val t = Tick("e_5", "f_done", true, "2026-12-26", "2026-12-26")
        val k = kept(listOf(item("e_5", time = "2026-12-26")))
        assertEquals(t, lists(k)!!.today[0].tick)
        // Its line opens it on that day (task 406); of one that is alone there is no day to say.
        assertEquals("2026-12-26", lists(k)!!.today[0].time)
        assertNull(lists(kept(listOf(item("e_1"))))!!.today[0].time)
        val w = ticked(t)
        val back = lists(k, w)!!.today[0].tick!!
        assertFalse(back.done)
        assertEquals(0, ticked(back, UnsentLogic.text(w)).size)
        val sent = lists(TodayRules.ticked(k, TodayRules.tickOf(w.single()), now))!!.today[0]
        assertTrue(sent.done)
        assertNull(sent.tick)
    }

    @Test
    fun aBoxTheAppHasStillToSendIsShownAndNotAskedForHere() {
        val app = TodayRules.waiting(UnsentLogic.parse("""[{"path":"api/data/rows/e_1","kind":"row","id":"e_1","at":1,"values":{"f_done":true,"x":"y"}}]"""))
        val x = lists(kept(listOf(item("e_1"))), app = app)!!.today[0]
        assertTrue(x.done)
        assertNull(x.tick)
    }

    @Test
    fun oneLeftUndoneStaysAWhileOnceTicked() {
        val k = kept(emptyList(), listOf(undone("e_3", "2026-12-23"), undone("e_4", "2026-12-20")))
        val sent = TodayRules.ticked(k, Tick("e_3", "f_done", true), now)
        // The server does not say it any more, and it is still in its place.
        val after = TodayRules.keep(account, day, zone, now + 1, answer(emptyList(), listOf(undone("e_4", "2026-12-20"))), sent)
        val l = lists(after, at = now + 1)!!
        assertEquals(listOf("e_3", "e_4"), l.left.map { it.id })
        assertEquals(2, l.leftTotal)
        assertTrue(l.left[0].done)
        assertFalse(l.left[0].tick!!.done)
        val late = now + TodayRules.HELD_MS + 1
        assertEquals(listOf("e_4") to 1, lists(after, at = late)!!.run { left.map { it.id } to leftTotal })
        val later = TodayRules.keep(account, day, zone, late, answer(emptyList(), listOf(undone("e_4", "2026-12-20"))), after)
        assertFalse(later!!.contains("e_3"))
        // Unticked, and the server says it again: once.
        val back = TodayRules.ticked(after, Tick("e_3", "f_done", false), now + 2)
        assertFalse(lists(back, at = now + 2)!!.left[0].done)
        val again = TodayRules.keep(account, day, zone, now + 3, answer(emptyList(), listOf(undone("e_3", "2026-12-23"))), back)
        assertEquals(1, lists(again, at = now + 3)!!.left.size)
    }

    @Test
    fun aPressIsReadFromItsOwnAddress() {
        val t = Tick("e_5", "f_ñ&=", true, "2026-12-26", "2026-12-27")
        assertEquals(t, TodayRules.pressed(TodayRules.link(t, account), account))
        assertEquals(tick, TodayRules.pressed(TodayRules.link(tick, account), account))
        assertNotEquals(TodayRules.link(tick, account), TodayRules.link(tick.copy(done = false), account))
        // Drawn for one account and pressed in another, or in none.
        assertNull(TodayRules.pressed(TodayRules.link(tick, account), "$account.2"))
        assertNull(TodayRules.pressed(TodayRules.link(tick, account), null))
        for (x in listOf(null, "", "boni://note?id=e_1", "boni-today://tick?id=../e_1&field=f&who=$account")) assertNull(x, TodayRules.pressed(x, account))
    }

    @Test
    fun theRowsThatFitAndHowManyDoNot() {
        val many = lists(kept((1..9).map { item("e_$it") }, (20..23).map { undone("e_$it", "2026-12-20") }, total = 30))!!
        for (dp in 60..900 step 7) {
            val rows = TodayRules.rows(many, dp)
            assertTrue("$dp", rows.sumOf { it.dp } <= maxOf(dp, TodayRules.LINE_DP + TodayRules.MORE_DP))
            val shown = rows.count { it is Row.Task }
            assertEquals("$dp", 39, shown + (rows.last() as Row.More).run { today + left })
        }
        // A long day leaves room for what was left undone.
        val rows = TodayRules.rows(many, 250)
        assertEquals("Task Task Task Left Task More", rows.joinToString(" ") { it::class.simpleName!! })
        val few = lists(kept(listOf(item("e_1")), listOf(undone("e_3", "2026-12-23"))))!!
        assertEquals("Task Left Task", TodayRules.rows(few, 118).joinToString(" ") { it::class.simpleName!! })
        // Nothing for today: it says so, and it is no thing to count.
        val none = lists(kept(emptyList(), listOf(undone("e_3", "2026-12-23"), undone("e_4", "2026-12-23"))))!!
        assertEquals(Row.More(0, 1), TodayRules.rows(none, 155).last())
    }

    @Test
    fun whatIsOverGivesItsLineFirst() {
        fun event(id: String, start: String) = item(id, start, field = null).put("task", false)
        val items = listOf(event("e_1", "10:00"), item("e_2", "17:30").put("task", true), event("e_3", "20:00"), item("e_4", done = true))
        val k = kept(items)
        fun shown(l: TodayRules.Lists, dp: Int) = TodayRules.rows(l, dp).filterIsInstance<Row.Task>().map { it.line.id }
        assertEquals(listOf("e_1", "e_2", "e_3", "e_4"), shown(lists(k)!!, 180))
        // A task whose hour has gone is still to be done.
        assertEquals(listOf("e_2", "e_3"), shown(lists(k)!!, 125))
        assertEquals(Row.More(2, 0), TodayRules.rows(lists(k)!!, 125).last())
        // Just ticked it keeps its line, waiting and once the server has it, for a while.
        val t = Tick("e_2", "f_done", true)
        assertEquals(listOf("e_2", "e_3"), shown(lists(k, ticked(t))!!, 125))
        val sent = TodayRules.keep(account, day, zone, now + 1, answer(items.map { JSONObject(it.toString()).apply { if (get("id") == "e_2") put("done", true) } }), TodayRules.ticked(k, t, now))
        assertEquals(listOf("e_2", "e_3"), shown(lists(sent, at = now + 2)!!, 125))
        assertEquals(listOf("e_1", "e_3"), shown(lists(sent, at = now + TodayRules.HELD_MS + 2)!!, 125))
    }

    @Test
    fun aServerFromBeforeShowsTheDayWithNoBoxes() {
        val old = item("e_1", "17:30").apply { remove("time"); remove("day") }
        val x = lists(TodayRules.keep(account, day, zone, now, """{"day":"2026-12-26","items":[$old],"total":1}""", null))!!
        assertEquals(1, x.today.size)
        assertNull(x.today[0].tick)
        assertEquals(0, x.leftTotal)
    }

    @Test
    fun theDayAndTheHour() {
        assertEquals("Sábado, 26 de diciembre", TodayRules.heading(day, es, short = false))
        assertEquals("Sáb, 26 dic", TodayRules.heading(day, es, short = true))
        assertEquals("Saturday, 26 December", TodayRules.heading(day, Locale.ENGLISH, short = false))
        assertEquals("18:40", TodayRules.hour(now, zone))
        assertEquals("3 ene 2025", TodayRules.dayText("2025-01-03", day, es))
        assertEquals("", TodayRules.dayText("nada", day, es))
        assertEquals(LocalDateTime.of(2026, 12, 27, 0, 0).atZone(zone).toInstant().toEpochMilli(), TodayRules.midnight(day, zone))
    }
}
