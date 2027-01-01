package io.github.juanbonastre.boni

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PathsTest {
    @Test
    fun serverAddresses() {
        assertEquals("https://boni.example.ts.net", Paths.serverUrl(" https://boni.example.ts.net/ "))
        assertEquals("http://localhost:8765", Paths.serverUrl("http://localhost:8765"))
        assertNull(Paths.serverUrl("ftp://boni.example.ts.net"))
        assertNull(Paths.serverUrl("https://user:pw@boni.example.ts.net"))
        assertNull(Paths.serverUrl("boni.example.ts.net"))
        assertNull(Paths.serverUrl(""))
    }

    @Test
    fun onlyTheApiAndOnlyItsMethods() {
        assertTrue(Paths.apiRequest("GET", "api/v1/charts/spending-by-category/data?drill=comida"))
        assertTrue(Paths.apiRequest("PUT", "api/v1/shortcuts/order"))
        assertFalse(Paths.apiRequest("PATCH", "api/v1/charts"))
        assertFalse(Paths.apiRequest("GET", "api/v1/../healthz"))
        assertFalse(Paths.apiRequest("GET", "admin"))
        // What the page uses besides v1 (as the desktop app's paths.cjs): the agent, pages, data and mail.
        assertTrue(Paths.apiRequest("GET", "api/agent/proposals"))
        assertTrue(Paths.apiRequest("POST", "api/agent/proposals/0b6f1c2e-5d4a/accept"))
        // «Guardar como automatización» (AU-143): what a turn did, as a draft.
        assertTrue(Paths.apiRequest("POST", "api/agent/runs/r_01m8ejemplo0turno/automation"))
        assertTrue(Paths.apiRequest("GET", "api/pages"))
        // The views he built (docs/vistas.md).
        assertTrue(Paths.apiRequest("GET", "api/views"))
        assertTrue(Paths.apiRequest("DELETE", "api/views/e_01abc?base=3"))
        assertTrue(Paths.apiRequest("GET", "api/data/types/t_docencia/rows"))
        assertTrue(Paths.apiRequest("GET", "api/data/fields-trash"))
        assertTrue(Paths.apiRequest("GET", "api/data/copy?since=120&mark=0f3a&look=9c1d&whole=t_nota&after=t_a%2Fb"))
        // What is shared between two accounts, from each side (D-139).
        assertTrue(Paths.apiRequest("PUT", "api/shares/t_compras/2"))
        assertTrue(Paths.apiRequest("GET", "api/shared"))
        assertTrue(Paths.apiRequest("GET", "api/shared/2/t_compras/rows?after=1766400000000%2Ce_01abc"))
        assertTrue(Paths.apiRequest("DELETE", "api/shared/2/t_compras/rows/e_01abc"))
        assertFalse(Paths.apiRequest("GET", "api/sharedx"))
        assertTrue(Paths.apiRequest("GET", "api/mail"))
        // What Boni records by itself (docs/datos.md §6.5).
        assertTrue(Paths.apiRequest("GET", "api/observations"))
        assertTrue(Paths.apiRequest("POST", "api/observations/location/rows"))
        // A file dropped on Boni's window (A-24, desktop and browser for now), its name escaped strictly.
        assertTrue(Paths.apiRequest("POST", "api/data/files/upload?name=Factura%20FAC-2026-0142%20%28taller%29.pdf"))
        assertFalse(Paths.apiRequest("POST", "api/data/files/upload?name=Factura (taller).pdf"))
        // The records a mention `[[Título]]` names (task 110), its title escaped strictly.
        assertTrue(Paths.apiRequest("GET", "api/data/titled?title=Reuni%C3%B3n%20%28martes%29"))
        assertFalse(Paths.apiRequest("GET", "api/data/titled?title=Reunión (martes)"))
        // More of what points to a record than the first fifty (task 344).
        assertTrue(Paths.apiRequest("GET", "api/data/rows/e_01abc/related?show=t_tarea%3Af_proyecto%3A200"))
        // What «Buscar» (Ctrl+K) finds among the records (task 169), its words escaped as strictly.
        assertTrue(Paths.apiRequest("GET", "api/data/search?q=ana%20ejemplo%20%28tfg%29"))
        assertFalse(Paths.apiRequest("GET", "api/data/search?q=ana ejemplo (tfg)"))
        assertFalse(Paths.apiRequest("GET", "api/agent/../../healthz"))
        assertFalse(Paths.apiRequest("GET", "api/export"))
        assertFalse(Paths.apiRequest("POST", "api/apply"))
        assertFalse(Paths.apiRequest("GET", "api/mcp"))
    }

    @Test
    fun storeNames() {
        assertTrue(Paths.storeName("queue.json"))
        assertFalse(Paths.storeName("../queue.json"))
        assertFalse(Paths.storeName(".hidden.json"))
        assertFalse(Paths.storeName("notes.txt"))
    }

    @Test
    fun aTurnAndTheServersMeasuresMayTakeMinutes() {
        for (p in listOf("api/agent/turn", "api/agent/answer", "api/agent/confirm", "api/agent/decline", "api/data/server/measures", "api/data/audit/verify", "api/data/files", "api/data/calls/trials/t-1/sound"))
            assertEquals(p, 180_000, Paths.timeoutMs(p))
        for (p in listOf("api/agent/proposals", "api/agent/turnx", "api/data/server", "api/data/audit", "api/data/calls/trials", "api/agent/turn/x"))
            assertEquals(p, 30_000, Paths.timeoutMs(p))
    }

    @Test
    fun aConnectionThatGoesNowhereIsKnownSoon() {
        // «I-51»: with no network under the VPN at once, and the page's question before what made it ask.
        assertEquals(1_500, Paths.connectMs("api/pages", network = false))
        assertEquals(1_500, Paths.connectMs(Paths.REACH, network = false))
        assertEquals(3_000, Paths.connectMs(Paths.REACH, network = true))
        assertEquals(10_000, Paths.connectMs("api/pages", network = true))
    }
}
