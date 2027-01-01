package io.github.juanbonastre.boni

import android.app.Application
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The widget of a view drawn with one of his own, as the launcher has it (ListWidget, D-170), with no phone (Robolectric). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "es-w400dp-h800dp-mdpi")
class ListPaintedTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val view = ListRules.View("t_libros", "v_fichas")
    private val id = 7

    private fun field(of: Any, name: String) = of.javaClass.getDeclaredField(name).apply { isAccessible = true }

    /** In, with a widget of 300 × 260 dp of that view: 284 × 180 for its cards. The Keystore of a phone is not here. */
    @Before
    fun placed() {
        Shell::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, null)
        app.getSharedPreferences("settings", Context.MODE_PRIVATE).edit()
            .putString("serverUrl", "https://boni.example.com").putString("user", "ejemplo").commit()
        val vault = field(shell, "tokens").get(shell)!!
        field(vault, "cached").set(vault, "invented")
        field(vault, "loaded").set(vault, true)
        val manager = AppWidgetManager.getInstance(app)
        // Placed with nothing of its own run: that would ask WorkManager for a round.
        shadowOf(manager).addBoundWidget(id, AppWidgetProviderInfo().apply { provider = ComponentName(app, ListWidget::class.java) })
        val size = Bundle()
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 300)
        size.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 260)
        manager.updateAppWidgetOptions(id, size)
        ListWidget.choose(app, listOf(id), view)
    }

    private val shell get() = Shell.get(app)

    /** What the server says: `total` rows, of which the first three come. */
    private fun says(mark: String, total: Int = 3, own: Boolean = true, name: String = "Libro") {
        val rows = (1..minOf(total, 3)).joinToString(",") { """{"id":"e_$it","title":"$name $it"}""" }
        val body = """{"mark":"$mark","name":"Fichas","collection":"Libros","rows":[$rows],"total":$total${if (own) ""","own":{}""" else ""}}"""
        ListWidget.arrived(app, shell.inAccount()!!, view, System.currentTimeMillis(), HttpAnswer(200, body))
    }

    private fun due(anew: Boolean = false) = ListWidget.due(app, reached = true, anew)

    /** The page's answer: two cards side by side and one under them, each of its colour. */
    private fun drawn(mark: String, whole: Boolean = true, picture: Boolean = true, at: Long = System.currentTimeMillis()) {
        val (_, want) = due(anew = true).single()
        val b = Bitmap.createBitmap(want.width, want.height, Bitmap.Config.ARGB_8888)
        val cards = (1..3).joinToString(",") {
            """{"id":"e_$it","x":${if (it == 2) 146 else 4},"y":${if (it == 3) 84 else 4},"w":134,"h":72}"""
        }
        val answer = """{"mark":"$mark","whole":$whole,"cards":[$cards]}"""
        ListWidget.pictured(app, id, want, true, b.takeIf { picture }, at.takeIf { picture }, answer.takeIf { picture })
    }

    private fun all(v: View): List<View> =
        if (v.visibility != View.VISIBLE) emptyList() else listOf(v) + if (v is ViewGroup) (0 until v.childCount).flatMap { all(v.getChildAt(it)) } else emptyList()

    private val onScreen get() = all(shadowOf(AppWidgetManager.getInstance(app)).getViewFor(id))
    private val cards get() = onScreen.filter { it.id == R.id.list_card }
    private val texts get() = onScreen.filterIsInstance<TextView>().map { "${it.text}" }

    @Test
    fun theLinesGiveWayToTheCardsAndEachIsAButtonWithItsName() {
        says("1.a")
        assertEquals(emptyList<View>(), cards)
        assertTrue("$texts", "Libro 1" in texts)
        drawn("1.a")
        assertEquals(listOf("Libro 1", "Libro 2", "Libro 3"), cards.map { "${it.contentDescription}" })
        assertEquals(listOf(142 to 80), cards.map { (it as ImageView).drawable.let { d -> d.intrinsicWidth to d.intrinsicHeight } }.distinct())
        assertTrue("$texts", "Fichas · Libros" in texts && "Libro 1" !in texts && texts.none { "más" in it })
        cards[1].performClick()
        assertEquals("boni://note?id=e_2", "${shadowOf(app).nextStartedActivity.data}")
        // The same list again draws nothing.
        says("1.a")
        assertEquals(emptyList<Any>(), due())
        assertEquals(3, cards.size)
    }

    @Test
    fun aListOfNowKeepsTheCardsItHadUntilItsOwnAreDrawnAndLinesWhenTheyCannotBe() {
        says("1.a")
        drawn("1.a", at = OLD)
        says("2.a", total = 9, name = "Tomo")
        assertEquals(listOf("Libro 1", "Libro 2", "Libro 3"), cards.map { "${it.contentDescription}" })
        // Yesterday's, with its hour: not that of the list which has just come.
        assertTrue("$texts", texts.none { "más" in it } && "1 ene, 00:00" in texts)
        assertEquals(1, due().size)
        drawn("2.a")
        assertTrue("$texts", cards.size == 3 && "6 más" in texts)
        says("3.a", name = "Libro")
        drawn("3.a", picture = false)
        assertTrue("$texts", cards.isEmpty() && "Libro 1" in texts)
        // One with something missing is shown, and tried again: not at once.
        drawn("3.a", whole = false)
        assertTrue(cards.size == 3 && due().isEmpty() && due(anew = true).size == 1)
        // Without its view it is a list of lines, and the picture goes.
        says("4.a", own = false)
        assertTrue("$texts", cards.isEmpty() && "Libro 1" in texts)
        assertNull(CardPictures.read(app, id))
    }

    @Test
    fun signedOutNoPictureOfTheAccountStaysNorComesLate() {
        says("1.a")
        drawn("1.a")
        val (_, want) = due(anew = true).single()
        field(shell, "sessionEnded").set(shell, true)
        ListWidget.signedOut(app)
        assertTrue("$texts", cards.isEmpty() && "Entra en Boni para ver tu lista" in texts)
        val late = Bitmap.createBitmap(want.width, want.height, Bitmap.Config.ARGB_8888)
        ListWidget.pictured(app, id, want, true, late, 5, """{"mark":"1.a","whole":true,"cards":[]}""")
        assertEquals(emptyList<String>(), File(app.noBackupFilesDir, "list-cards").list().orEmpty().toList())
    }

    @Test
    fun anotherViewOneThatIsGoneAndOneThatIsEmptyLeaveNoCardOfTheOneBefore() {
        says("1.a")
        drawn("1.a")
        // One that comes late, for a list that is not that any more.
        val (_, want) = due(anew = true).single()
        says("2.a", name = "Tomo")
        drawn("2.a")
        ListWidget.pictured(app, id, want, true, null, null, null)
        assertEquals("Tomo 1", "${cards.first().contentDescription}")
        says("3.a", total = 0)
        assertTrue("$texts", cards.isEmpty() && "No hay nada en esta vista." in texts)
        says("4.a")
        drawn("4.a")
        ListWidget.arrived(app, shell.inAccount()!!, view, 9, HttpAnswer(404, """{"error":"view-gone"}"""))
        assertTrue("$texts", cards.isEmpty() && "Esta vista ya no existe" in texts)
        assertNull(CardPictures.read(app, id))
        says("5.a")
        drawn("5.a")
        ListWidget.choose(app, listOf(id), ListRules.View("t_libros", "v_otra"))
        ListWidget.draw(app)
        assertTrue(cards.isEmpty() && CardPictures.read(app, id) == null)
    }

    private companion object {
        /** The first of January of 2026, in this machine's zone. */
        val OLD = java.time.LocalDate.parse("2026-01-01").atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
    }
}
