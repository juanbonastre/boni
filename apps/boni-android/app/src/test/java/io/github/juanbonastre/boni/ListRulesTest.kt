package io.github.juanbonastre.boni

import io.github.juanbonastre.boni.ListRules.Instead
import io.github.juanbonastre.boni.ListRules.Missed
import io.github.juanbonastre.boni.ListRules.Row
import io.github.juanbonastre.boni.ListRules.View
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Locale

/** What the widget of a saved view shows and keeps (task 364). */
class ListRulesTest {
    private val account = "https://boni.example.ts.net ejemplo"
    private val zone = ZoneId.of("Europe/Madrid")
    private val today = LocalDate.of(2026, 12, 30)
    private val now = LocalDateTime.of(2026, 12, 30, 18, 40).atZone(zone).toInstant().toEpochMilli()
    private val v = View("t_pago", "v_proximos")
    private val es = words("es", setOf("Tabla", "Tablero", "Lista", "Galería"))
    private val en = words("en", setOf("Table", "Board", "List", "Gallery"))

    private fun words(language: String, layouts: Set<String>) = ListRules.Words(
        Locale.forLanguageTag(language), "Sí", "No", { "Sin $it" }, "un registro", "Sin título", layouts,
    )

    private fun says(amount: Number? = null, date: String? = null, words: String? = null) = JSONObject()
        .put("amount", amount?.let { JSONObject().put("amount", it).put("currency", "EUR") }).put("date", date).put("words", words)

    private fun row(id: String, title: String = "Cosa $id", says: JSONObject = JSONObject(), group: Pair<String, String?>? = null) =
        JSONObject().put("id", id).put("title", title).put("says", says)
            .put("group", group?.let { (key, name) -> JSONObject().put("key", key).put("name", name) })

    private fun answer(vararg rows: JSONObject, total: Int = rows.size, by: Pair<String, String>? = null, name: String = "Próximos", files: Boolean = false) =
        JSONObject().put("mark", "41.abc").put("name", name).put("collection", "Pagos").put("rows", JSONArray(rows.toList())).put("total", total)
            .put("by", by?.let { JSONObject().put("name", it.first).put("type", it.second) }).put("files", files).toString()

    private fun shown(answer: String, w: ListRules.Words = es) =
        ListRules.shown(ListRules.keep(account, now, answer, null), account, zone, today, w)!!

    private fun line(says: JSONObject, title: String = "Alquiler", w: ListRules.Words = es, files: Boolean = false) =
        (shown(answer(row("e_1", title, says), files = files), w).rows!!.single() as Row.Item).line

    private fun heads(type: String, vararg groups: Pair<String, String?>, w: ListRules.Words = es) =
        shown(answer(*groups.mapIndexed { i, g -> row("e_$i", group = g) }.toTypedArray(), by = "Forma" to type), w)
            .rows!!.filterIsInstance<Row.Group>().map { it.name }

    @Test
    fun whichViewIsKeptAndAskedFor() {
        assertEquals("view:t_pago:v_proximos", v.target)
        assertEquals(v, ListRules.viewOf(v.target))
        for (bad in listOf(null, "", "view:t_pago", "view:t_pago:proximos", "view:../x:v_a", "view:t:v_a:v_b", "chart:v_a")) assertNull(bad, ListRules.viewOf(bad))
        assertEquals("api/data/types/t_pago/views/v_proximos?tz=Europe%2FMadrid&widget=1", ListRules.path(v, zone, null))
        val asked = ListRules.path(v, zone, "41.ab_-c")
        assertEquals("api/data/types/t_pago/views/v_proximos?tz=Europe%2FMadrid&widget=1&had=41.ab_-c", asked)
        assertTrue(Paths.apiRequest("GET", asked))
        assertTrue(Paths.storeName(v.file))
        assertTrue(ListRules.isFile(v.file))
        assertFalse(ListRules.isFile(TodayRules.FILE))
    }

    @Test
    fun aLineSaysItsAmountAndItsDay() {
        val l = line(says(-1106.456, "2027-01-04", "Casa"))
        assertEquals(listOf("Alquiler", "−1.106,46\u00A0€", "4 ene 2027"), listOf(l.title, l.right, l.day))
        assertEquals("28 dic", line(says(date = "2026-12-28")).day)
        // An instant is of the day it has on this phone's clock.
        assertEquals("31 dic", line(says(date = "2026-12-30T23:30:00Z")).day)
        for (at in listOf("2026-12-30T23:30Z", "2026-12-31T01:30:00+02:00", "2026-12-30T23:30:00.250Z")) assertEquals(at, "31 dic", line(says(date = at)).day)
        // A word of it only with neither.
        assertEquals("Casa", line(says(words = "Casa")).right)
        assertEquals("", line(says(date = "2026-12-28", words = "Casa")).right)
        assertEquals("Sin título", line(says(), title = "").title)
        assertEquals("", line(says(date = "no day")).day)
    }

    @Test
    fun aNameThatIsACodeGivesWayToWhatItSays() {
        val l = line(says(-2.4, "2026-12-28", "Bebida"), title = "2026-12-28-62-662")
        assertEquals(listOf("−2,40\u00A0€ · Bebida", "", "28 dic"), listOf(l.title, l.right, l.day))
        assertEquals("2026-12-28", line(says(5), title = "2026-12-28").title)
        assertEquals("informe⟦U+202E⟧fdp.exe", line(says(), title = "informe\u202Efdp.exe", files = true).title)
        assertEquals("a⟦U+200B⟧b.pdf", line(says(), title = "a\u200Bb.pdf", files = true).title)
        val family = "\uD83D\uDC69\u200D\uD83D\uDC67 y \u2764\uFE0F.jpg"
        assertEquals(family, line(says(), title = family, files = true).title)
    }

    @Test
    fun moneyIsWrittenAsTheAppDoes() {
        val (spanish, english) = es.locale to en.locale
        assertEquals("1.234.567,00\u00A0€", ListRules.money(1234567, "EUR", spanish))
        assertEquals("−€106.46", ListRules.money(-106.46, "EUR", english))
        assertEquals("€1,234.50", ListRules.money(1234.5, "EUR", english))
        assertEquals("¥1,500", ListRules.money(1500, "JPY", english).replace("JP", ""))
        assertEquals("0,00\u00A0€", ListRules.money(-0.001, "EUR", spanish))
        assertEquals("12,00", ListRules.money(12, "??", spanish))
    }

    @Test
    fun theNameOfTheViewOrItsCollectionsWhenItSaysNothing() {
        assertEquals("Próximos" to "Pagos", shown(answer()).let { it.name to it.under })
        assertEquals("Pagos" to "Tabla", shown(answer(name = "Tabla")).let { it.name to it.under })
        assertEquals("Table" to "Pagos", shown(answer(name = "Table")).let { it.name to it.under })
        assertEquals("Pagos" to "Table", shown(answer(name = "Table"), en).let { it.name to it.under })
    }

    @Test
    fun eachGroupHasItsNameOverItsRows() {
        val s = shown(answer(row("e_1", group = "o_a" to "Fijo"), row("e_2", group = "o_a" to "Fijo"), row("e_3", group = "" to null), by = "Forma" to "select"))
        assertEquals(listOf("Fijo", "e_1", "e_2", "Sin Forma", "e_3"), s.rows!!.map { (it as? Row.Group)?.name ?: (it as Row.Item).line.id })
        assertEquals(listOf("Sí", "No"), heads("checkbox", "true" to null, "false" to null))
        assertEquals(listOf("Ana", "Sin título", "un registro"), heads("relation", "e_a" to "Ana", "e_b" to "", "e_c" to null))
        assertEquals(
            listOf("19 dic 2026", "14–20 dic 2026", "30 nov – 6 dic 2026", "28 dic 2026 – 3 ene 2027", "Diciembre de 2026"),
            heads("date", "2026-12-19" to null, "2026-12-14/2026-12-20" to null, "2026-11-30/2026-12-06" to null, "2026-12-28/2027-01-03" to null, "2026-12" to null),
        )
        assertEquals(listOf("December 2026"), heads("date", "2026-12" to null, w = en))
        assertEquals(listOf("2,5"), heads("number", "2.5" to null))
        assertEquals(listOf("45min", "1h", "1h 15min"), heads("duration", "45" to null, "60" to null, "75" to null))
        // With no column that groups them there is no heading.
        assertEquals(0, shown(answer(row("e_1", group = "o_a" to "Fijo"))).rows!!.count { it is Row.Group })
    }

    @Test
    fun theRowsThatFitAndHowManyMore() {
        val s = shown(answer(*(1..5).map { row("e_$it") }.toTypedArray(), total = 42))
        val fit = ListRules.rows(s, 3 * 44 + 34)
        assertEquals(4, fit.size)
        assertEquals(Row.More(39), fit.last())
        // All it has are there, and there are still others the server left out.
        assertEquals(Row.More(37), ListRules.rows(s, 2000).last())
        // Always one, however small.
        assertEquals(listOf(true, false), ListRules.rows(s, 20).map { it is Row.Item })
        val whole = shown(answer(row("e_1"), row("e_2")))
        assertEquals(2, ListRules.rows(whole, 2 * 44).size)
        assertEquals(listOf(Row.Nothing), ListRules.rows(shown(answer()), 200))
    }

    @Test
    fun aGroupsNameNeverEndsTheList() {
        val s = shown(answer(row("e_1", group = "a" to "A"), row("e_2", group = "b" to "B"), by = "Forma" to "select"))
        val fit = ListRules.rows(s, 30 + 44 + 30 + 34)
        assertEquals(listOf(Row.Group("A"), Row.More(1)), listOf(fit[0], fit[2]))
        assertEquals(3, fit.size)
        // The least height it can be given (140 dp, less its head) has room for a row and how many more, not for its group's name.
        assertEquals(listOf(true, false), ListRules.rows(s, 140 - WidgetCard.HEAD_DP).map { it is Row.Item })
        // One row in two groups is one.
        val twice = shown(answer(row("e_1", group = "a" to "A"), row("e_1", group = "b" to "B"), total = 1, by = "Forma" to "multiselect"))
        assertEquals(4, ListRules.rows(twice, 200).size)
        assertFalse(ListRules.rows(twice, 100).any { it is Row.More })
    }

    @Test
    fun neverAnotherAccountsListNorWhatIsNone() {
        val k = ListRules.keep(account, now, answer(row("e_1")), null)
        assertNull(ListRules.shown(k, "$account.2", zone, today, es))
        assertNull(ListRules.shown(k, null, zone, today, es))
        assertNull(ListRules.mark(k, "$account.2"))
        assertEquals("41.abc", ListRules.mark(k, account))
        for (t in listOf("", "<html>", "[]", "{}", """{"rows":[]}""", """{"rows":3,"mark":"1.a"}""")) assertNull(t, ListRules.keep(account, now, t, null))
        for (t in listOf(null, "", "{", """{"account":"$account"}""")) assertNull(t, ListRules.shown(t, account, zone, today, es))
    }

    @Test
    fun whatDidNotChangeIsOfNow() {
        val same = """{"mark":"42.abc","same":true}"""
        val k = ListRules.keep(account, now, answer(row("e_1")), null)
        val later = ListRules.keep(account, now + 60_000, same, k)
        assertEquals(now + 60_000, ListRules.shown(later, account, zone, today, es)!!.at)
        assertEquals(1, ListRules.shown(later, account, zone, today, es)!!.rows!!.size)
        // Of a list that is not here any more, or another account's, it says nothing.
        assertNull(ListRules.keep(account, now, same, null))
        assertNull(ListRules.keep("$account.2", now, same, k))
    }

    @Test
    fun aViewThatIsGoneLeavesOnlyItsNames() {
        val gone = ListRules.gone(account, ListRules.keep(account, now, answer(row("e_1", "Alquiler")), null))!!
        assertFalse(gone.contains("Alquiler"))
        assertNull(ListRules.mark(gone, account)) // made again, its rows have to come
        val s = ListRules.shown(gone, account, zone, today, es)!!
        assertEquals("Próximos", s.name)
        assertNull(s.rows)
        assertEquals(gone, ListRules.gone(account, gone))
        assertNull(ListRules.gone(account, null))
    }

    @Test
    fun whyThereIsNoListOfNow() {
        assertEquals(Missed.OFFLINE, ListRules.missed(null))
        assertNull(ListRules.missed(HttpAnswer(200, "{}")))
        assertEquals(Missed.GONE, ListRules.missed(HttpAnswer(404, """{"error":"view-gone"}""")))
        // A server of before does not have the route: the view may be there.
        assertEquals(Missed.FAILED, ListRules.missed(HttpAnswer(404, """{"error":"not-found"}""")))
        assertEquals(Missed.CLOSED, ListRules.missed(HttpAnswer(403, """{"error":"personal-device-only"}""")))
        assertEquals(Missed.FAILED, ListRules.missed(HttpAnswer(502, "<html>")))
    }

    @Test
    fun whatStaysAfterEachAnswer() {
        val k = ListRules.keep(account, now, answer(row("e_1", "Alquiler")), null)!!
        fun after(answer: HttpAnswer?, was: Missed? = null, before: String? = k) = ListRules.settle(account, now + 1, answer, before, was)
        // Not reached, or failing: the last list, saying why it is not of now.
        assertEquals(ListRules.Settled(k, Missed.OFFLINE), after(null))
        assertEquals(ListRules.Settled(k, Missed.FAILED), after(HttpAnswer(502, "")))
        assertEquals(ListRules.Settled(k, Missed.FAILED), after(HttpAnswer(200, "<html>")))
        // Closed to this phone: none of it. Deleted: its names.
        val closed = after(HttpAnswer(403, """{"error":"personal-device-only"}"""))
        assertEquals(ListRules.Settled(null, Missed.CLOSED), closed)
        val gone = after(HttpAnswer(404, """{"error":"view-gone"}"""))
        assertEquals(Missed.GONE, gone.missed)
        assertFalse(gone.file!!.contains("Alquiler"))
        // They stay so while the server cannot be asked, and no longer than that.
        assertEquals(closed, after(null, closed.missed, closed.file))
        assertEquals(gone, after(HttpAnswer(500, ""), gone.missed, gone.file))
        val back = after(HttpAnswer(200, answer(row("e_1", "Alquiler"))), gone.missed, gone.file)
        assertNull(back.missed)
        assertTrue(back.file!!.contains("Alquiler"))
    }

    @Test
    fun whatIsSaidInPlaceOfTheRows() {
        val s = shown(answer(row("e_1")))
        fun says(signedIn: Boolean = true, chosen: Boolean = true, list: ListRules.Shown? = s, missed: Missed? = null, updating: Boolean = false) =
            ListRules.instead(signedIn, chosen, list, missed, updating)
        assertNull(says())
        assertNull(says(missed = Missed.OFFLINE)) // the last list, with its hour
        assertEquals(Instead.SIGNED_OUT, says(signedIn = false))
        assertEquals(Instead.PICK, says(chosen = false, list = null))
        assertEquals(Instead.GONE, says(missed = Missed.GONE))
        assertEquals(Instead.CLOSED, says(list = null, missed = Missed.CLOSED, updating = true))
        assertEquals(Instead.LOADING, says(list = null))
        assertEquals(Instead.LOADING, says(list = null, missed = Missed.OFFLINE, updating = true))
        assertEquals(Instead.OFFLINE, says(list = null, missed = Missed.OFFLINE))
        assertEquals(Instead.FAILED, says(list = null, missed = Missed.FAILED))
    }

    @Test
    fun onlyTheViewsHeSavedThatAreAListOfRowsAreOffered() {
        fun view(id: String, name: String, layout: String) = """{"id":"$id","name":"$name","layout":"$layout"}"""
        fun type(id: String, name: String, views: String, more: String = "") = """{"id":"$id","name":"$name","rowUi":{"views":[$views]}$more}"""
        val types = """{"types":[
            ${type("t_pago", "Pagos", listOf(view("v_a", "Próximos", "table"), view("v_b", "Mes", "calendar"), view("v_c", "Todo", "diagram"), view("v_d", "Por forma", "board")).joinToString(","))},
            ${type("t_nota", "Notas", "")},
            ${type("sys_data", "Mis datos", view("v_e", "Tabla", "table"), ""","system":true""")}]}"""
        assertEquals(
            listOf(View("t_pago", "v_a") to "Pagos · Próximos", View("t_pago", "v_d") to "Pagos · Por forma"),
            ListRules.offered(types),
        )
        for (t in listOf(null, "", "{}", """{"types":[{"id":"t_x"}]}""")) assertEquals(emptyList<Any>(), ListRules.offered(t))
    }
}
