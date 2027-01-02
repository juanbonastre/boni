package io.github.juanbonastre.boni

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * A question's notice as the phone draws it (AU-247): `Notices.show` posts it to Android 15 with no phone
 * (Robolectric), and its views are read. What each button sends is NoticesTest's.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "es")
class NoticePaintedTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val posted get() = app.getSystemService(NotificationManager::class.java).activeNotifications.map { it.notification }

    @Before
    fun allowed() = shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)

    private fun asks(options: List<String>?, outside: Boolean = false) = Notice(
        "n1",
        "¿Apunto 12,50 € de ejemplo?",
        5,
        About("a_1", "r_1"),
        Ask("p1", 0, options, "Gastos de ejemplo", outside),
    )

    /** Every text in sight of the notice opened. */
    private fun texts(n: Notification): List<String> {
        val views = Notification.Builder.recoverBuilder(app, n).createBigContentView().apply(app, FrameLayout(app))
        fun of(v: View): List<String> = when {
            v.visibility != View.VISIBLE -> emptyList()
            v is TextView -> listOf(v.text.toString())
            v is ViewGroup -> (0 until v.childCount).flatMap { of(v.getChildAt(it)) }
            else -> emptyList()
        }
        return of(views).filter { it.isNotBlank() }
    }

    private fun intentOf(a: Notification.Action) = shadowOf(a.actionIntent).savedIntent

    @Test
    fun aQuestionIsDrawnWithItsButtonsAndTheSystemAsksToUnlockForEach() {
        for (options in listOf(null, listOf("Casa", "Trabajo", "Ninguna"))) {
            val asked = asks(options, outside = true)
            Notices.show(app, asked)
            val n = posted.single()
            val labels = options ?: listOf("Sí", "No")
            val seen = texts(n)
            assertTrue("$seen", seen.containsAll(listOf("Gastos de ejemplo", "¿Apunto 12,50 € de ejemplo?", "Viene de fuera")))
            assertEquals(labels, seen.filter { it in labels })
            assertEquals(labels, n.actions.map { it.title.toString() })
            n.actions.forEachIndexed { choice, action ->
                assertTrue(labels[choice], action.isAuthenticationRequired)
                val touch = intentOf(action)
                assertEquals(AnswerReceiver::class.java.name, touch.component?.className)
                assertEquals(choice, touch.getIntExtra(AnswerReceiver.CHOICE, -1))
                val carried = touch.getStringExtra(AnswerReceiver.NOTICE)!!.toByteArray()
                assertEquals(asked, NoticeRules.parse(carried, true))
            }
            // A tap anywhere else opens its run.
            assertEquals("run:a_1:r_1", shadowOf(n.contentIntent).savedIntent.getStringExtra(Launcher.EXTRA_TARGET))
        }
    }

    @Test
    fun whileItsAnswerGoesItSaysSoWithNoButtonsAndNotReachedItHasThemBack() {
        Notices.show(app, asks(null))
        Notices.show(app, asks(null), "Enviando «Sí»", buttons = false, alert = false)
        val going = posted.single()
        assertNull(going.actions)
        assertTrue(texts(going).any { "¿Apunto 12,50 € de ejemplo?" in it && "Enviando «Sí»" in it })
        Notices.show(app, asks(null), "Boni no contesta")
        assertEquals(listOf("Sí", "No"), posted.single().actions.map { it.title.toString() })
    }

    @Test
    fun aNoticeThatAsksNothingHasNoButtonsAndNoneIsDrawnWithoutThePermission() {
        Notices.show(app, Notice("n2", "Sacar la basura", 5))
        val n = posted.single()
        assertNull(n.actions)
        assertTrue("Sacar la basura" in texts(n))
        assertFalse(texts(n).any { it == "Sí" || it == "No" })
        shadowOf(app).denyPermissions(Manifest.permission.POST_NOTIFICATIONS)
        Notices.show(app, asks(null))
        assertEquals(1, posted.size)
    }

    /** D-114: connected is not seen. What the phone hides is told in Ajustes, with when the last one arrived. */
    @Test
    fun whatThePhoneHidesIsToldAndWhenTheLastArrivedLeavesWithTheAccount() {
        assertEquals("yes", NoticeRules.seen(true, null))
        assertEquals("yes", NoticeRules.seen(true, NotificationManager.IMPORTANCE_DEFAULT))
        assertEquals("muted", NoticeRules.seen(true, NotificationManager.IMPORTANCE_LOW))
        assertEquals("no", NoticeRules.seen(true, NotificationManager.IMPORTANCE_NONE))
        assertEquals("no", NoticeRules.seen(false, NotificationManager.IMPORTANCE_HIGH))
        assertEquals("yes", Notices.seen(app))
        shadowOf(app.getSystemService(NotificationManager::class.java)).setNotificationsEnabled(false)
        assertEquals("no", Notices.seen(app))
        assertEquals(0L, Notices.last(app))
        Notices.arrived(app)
        assertTrue(Notices.last(app) > 0)
        Notices.clear(app)
        assertEquals(0L, Notices.last(app))
    }

    /** In a channel of its own (D-171): what he set for «Avisos» stays, and signing out takes both away. */
    @Test
    fun aNoticeWithoutSoundHasItsOwnChannelThatNeitherSoundsNorTakesTheScreen() {
        Notices.show(app, Notice("n3", "Sacar la basura", 5, silent = true))
        val nm = app.getSystemService(NotificationManager::class.java)
        assertEquals(Notices.SILENT, posted.single().channelId)
        assertNull(nm.getNotificationChannel(Notices.CHANNEL))
        val channel = nm.getNotificationChannel(Notices.SILENT)
        assertEquals(NotificationManager.IMPORTANCE_LOW, channel.importance)
        assertEquals("Avisos sin sonido", channel.name.toString())
        Notices.show(app, Notice("n4", "Otro aviso", 5))
        assertEquals(setOf(Notices.SILENT, Notices.CHANNEL), posted.map { it.channelId }.toSet())
        assertEquals(NotificationManager.IMPORTANCE_HIGH, nm.getNotificationChannel(Notices.CHANNEL).importance)
        Notices.clear(app)
        assertEquals(0, posted.size)
    }
}
