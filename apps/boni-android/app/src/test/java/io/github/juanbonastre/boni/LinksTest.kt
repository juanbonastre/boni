package io.github.juanbonastre.boni

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LinksTest {
    @Test
    fun aNoteLinkOpensTheRecordByItsId() {
        assertEquals("note:e_01m5m5fkq7w3mhh4ywc6aa22zz", Links.target("boni://note?id=e_01m5m5fkq7w3mhh4ywc6aa22zz"))
        assertEquals("note:e_1", Links.target("boni://note?peek=1&id=e_1"))
        // Of an event that repeats in one record, on that day of it (task 406); a day that is none is left out.
        assertEquals("note:e_1@2026-11-16", Links.target("boni://note?id=e_1&day=2026-11-16"))
        assertEquals("note:e_1", Links.target("boni://note?id=e_1&day=hoy"))
    }

    /** Task 219: a record's number goes to the dialler and its address to the mail app; nothing else is opened. */
    @Test
    fun aRecordsPhoneAndMailOpenTheirApps() {
        assertEquals("android.intent.action.DIAL", AndroidBridge.linkAction("tel:+34600111222"))
        assertEquals("android.intent.action.SENDTO", AndroidBridge.linkAction("mailto:ejemplo.noa@example.org"))
        assertEquals("android.intent.action.VIEW", AndroidBridge.linkAction("https://ejemplo.example.com/a"))
        for (bad in listOf("tel:*21*600111222#", "tel:", "mailto:a@b?body=x", "sms:600111222", "intent://x", "file:///a"))
            assertNull(bad, AndroidBridge.linkAction(bad))
    }

    @Test
    fun nothingElseBecomesAScreen() {
        for (bad in listOf(
            null,
            "boni://note",
            "boni://note?id=",
            "boni://note?id=a%2Fb",
            "boni://note?id=../x",
            "boni://note?path=agenda%2Fclase.md",
            "boni://settings?id=e_1",
            "https://example.com/?id=e_1",
            "boni://note?id=" + "a".repeat(101),
            "no es un enlace",
        )) assertNull(bad, Links.target(bad))
    }
}
