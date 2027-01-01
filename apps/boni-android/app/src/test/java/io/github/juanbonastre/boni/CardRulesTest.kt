package io.github.juanbonastre.boni

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cards of a view of his own on the phone's widget (CardRules, D-170): when they are drawn, and which are shown. */
class CardRulesTest {
    private val view = ListRules.View("t_libros", "v_fichas")
    private val day = LocalDate.parse("2026-10-19")

    private fun kept(own: String = ""","own":{"spec":{}}""", rows: String = """{"id":"e_1"}""", account: String = "a") =
        """{"account":"$account","at":5,"list":{"mark":"1.a","rows":[$rows],"total":1$own}}"""

    private fun wanted(kept: String?, height: Int = 220) = CardRules.wanted(kept, "a", view, day, "dark es", 300, height, 2f)
    private val want = wanted(kept())!!
    private fun had(whole: Boolean = true, of: CardRules.Of = want) =
        CardRules.Drawn(of, 5, 1, whole, listOf(CardRules.Card("e_1", "Uno", 0, 0, 10, 10)))

    @Test
    fun aPictureIsWantedOnlyOfAListWithCardsAndForTheRoomUnderTheHead() {
        assertEquals(CardRules.Of("a", "view:t_libros:v_fichas", want.cards, "2026-10-19", "dark es", 568, want.height), want)
        assertEquals((220 - WidgetCard.HEAD_DP - TodayRules.MORE_DP) * 2, want.height)
        // One of lines (also a server of before), with no row, gone, of another account, or with no room.
        assertNull(wanted(kept(own = "")))
        assertNull(wanted(kept(rows = "")))
        assertNull(wanted("""{"account":"a","list":{"name":"Fichas"}}"""))
        assertNull(wanted(kept(account = "b")))
        assertNull(wanted(null))
        assertNull(wanted(kept(), height = 90))
        // Of what is drawn: something else of the collection that changes its mark does not ask for another picture.
        assertEquals(want, wanted(kept().replace("1.a", "2.b").replace("\"total\":1", "\"total\":7")))
        assertNotEquals(want, wanted(kept(rows = """{"id":"e_2"}""")))
        assertNotEquals(want, wanted(kept(own = ""","own":{"spec":{"version":1}}""")))
    }

    @Test
    fun whatDidNotComeWholeIsNotTriedAtEachChangeThatIsHeard() {
        val last = CardRules.Try(want, 1_000, reached = true)
        fun waits(now: Long, want: CardRules.Of = this.want, last: CardRules.Try? = CardRules.Try(this.want, 1_000, true), reached: Boolean = true, anew: Boolean = false) =
            CardRules.waits(last, want, now, reached, anew)
        assertTrue(waits(60_000))
        assertFalse(waits(30 * 60_000))
        assertFalse(waits(60_000, last = null))
        assertFalse(waits(60_000, want = want.copy(width = 9)))
        assertFalse(waits(60_000, anew = true))
        // The clock put back, and the server that is there again.
        assertFalse(waits(0))
        assertFalse(waits(60_000, last = last.copy(reached = false)))
        assertTrue(waits(60_000, last = last.copy(reached = false), reached = false))
    }

    @Test
    fun theSamePictureIsNotDrawnTwiceAndWhatAServerCannotGiveIsNotAskedForWithoutIt() {
        fun due(had: CardRules.Drawn?, reached: Boolean = true, anew: Boolean = false) = CardRules.due(had, want, reached, anew)
        assertTrue(due(null))
        assertFalse(due(had()))
        assertTrue(due(had(), anew = true))
        assertTrue(due(had(whole = false)))
        val yesterday = had(of = want.copy(day = "2026-10-18"))
        assertTrue(due(yesterday))
        for (x in listOf(had(whole = false), yesterday)) assertFalse(due(x, reached = false))
        assertFalse(due(had(), reached = false, anew = true))
        // Another list, size or look needs no server.
        for (x in listOf(want.copy(cards = "2.a"), want.copy(width = 9), want.copy(look = "light es"))) assertTrue(due(had(of = x), reached = false))
    }

    @Test
    fun aPictureWithSomethingMissingDoesNotTakeThePlaceOfAWholeOneOfTheSameList() {
        val short = had(whole = false)
        assertTrue(CardRules.staysOver(had(of = want.copy(day = "2026-10-18")), short))
        assertFalse(CardRules.staysOver(had(), had()))
        assertFalse(CardRules.staysOver(had(whole = false), short))
        assertFalse(CardRules.staysOver(null, short))
        assertFalse(CardRules.staysOver(had(of = want.copy(cards = "0.a")), short))
        // None could be drawn: the one there is stays while it says the truth.
        assertTrue(CardRules.stands(had(), want))
        assertFalse(CardRules.stands(had(of = want.copy(cards = "0.a")), want))
        assertFalse(CardRules.stands(had(of = want.copy(day = "2026-10-18")), want))
        assertFalse(CardRules.stands(null, want))
    }

    private fun drawn(cards: String, mark: String = "1.a", of: CardRules.Of = want.copy(width = 200, height = 300)) =
        CardRules.drawn(of, "1.a", 5, 9, """{"mark":"$mark","whole":true,"cards":[$cards]}""", 2f) { id -> "Fila $id".takeIf { id != "no" } }

    private fun card(id: String, x: Int, y: Int, h: Int) = """{"id":"$id","x":$x,"y":$y,"w":42,"h":$h}"""

    @Test
    fun whatThePageSaysBecomesPiecesThatTouchAndNoneIsCutButTheFirstOnes() {
        // Two in each row, 42 wide with 8 between them, in a page of 100 × 150.
        val two = drawn(listOf(card("a", 4, 4, 52), card("b", 54, 4, 30), card("c", 4, 64, 60), card("d", 54, 64, 90)).joinToString(","))!!
        assertEquals(
            listOf(CardRules.Card("a", "Fila a", 0, 0, 100, 120), CardRules.Card("b", "Fila b", 100, 0, 100, 76)),
            two.cards, // the second row has one that does not end in the picture
        )
        assertEquals(two, CardRules.parse(CardRules.text(two)))
        assertEquals(listOf(300), drawn(card("a", 4, 4, 400))!!.cards.map { it.h })
        // A row the list does not have has no card; an answer for another list, or one that is none, no picture.
        assertEquals(emptyList<Any>(), drawn(card("no", 4, 4, 52))!!.cards)
        assertNull(drawn(card("a", 4, 4, 52), mark = "0.a"))
        assertNull(CardRules.drawn(want, "1.a", 5, 9, null, 2f) { it })
        assertNull(CardRules.drawn(want, "1.a", 5, 9, """{"mark":"1.a"}""", 2f) { it })
    }

    @Test
    fun asManyRowsOfCardsAsFitAndHowManyAreLeft() {
        fun c(id: String, h: Int = 100) = CardRules.Card(id, id, 0, 0, 100, h)
        fun fit(n: Int, total: Int, width: Int, height: Int) =
            CardRules.fit((1..n).map { c("$it") }, total, width, height, 20)?.let { f -> f.rows.map { it.size } to f.left }
        assertEquals(listOf(2, 2) to 0, fit(4, 4, 200, 200))
        // One more that the picture has no room for: its line needs a place.
        assertEquals(listOf(2) to 3, fit(4, 5, 200, 200))
        assertEquals(listOf(2, 2) to 1, fit(4, 5, 200, 220))
        // The phone on its side: wider and lower.
        assertEquals(listOf(4) to 0, fit(4, 4, 430, 110))
        assertEquals(listOf(2, 1) to 0, fit(3, 3, 200, 200))
        // None fits whole, or it is narrower than a card: lines.
        assertNull(fit(4, 4, 430, 90))
        assertNull(fit(4, 4, 90, 400))
        assertNull(fit(0, 3, 400, 400))
        // A row is as high as its highest.
        assertEquals(1, CardRules.fit(listOf(c("a"), c("b", 140), c("c")), 3, 200, 230, 20)!!.left)
    }
}
