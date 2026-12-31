package io.github.juanbonastre.boni

import java.net.URI

/**
 * Links into Boni from other apps on the phone: Boni Calendar's «Abrir en Boni» sends `boni://note?id=<id>` (a
 * record by its id, the same link Boni's desktop app takes), and the widget of «Hoy», of an event that repeats in one record,
 * on which day of it (`&day=YYYY-MM-DD`). Only that shape becomes something the page opens.
 */
object Links {
    private val ID = Regex("^[A-Za-z0-9_-]{1,100}$")

    private val DAY = Regex("^\\d{4}-\\d\\d-\\d\\d$")

    /** The screen a link opens (`note:<id>`, `note:<id>@<day>`), or null for anything else. */
    fun target(link: String?): String? {
        if (link == null || link.length > 300) return null
        val uri = try {
            URI(link)
        } catch (e: Exception) {
            return null
        }
        if (uri.scheme != "boni" || uri.host != "note") return null
        val said = (uri.rawQuery ?: "").split("&")
        fun of(key: String) = said.firstOrNull { it.startsWith("$key=") }?.removePrefix("$key=")
        val id = of("id")?.takeIf(ID::matches) ?: return null
        val day = of("day")?.takeIf(DAY::matches)
        return if (day == null) "note:$id" else "note:$id@$day"
    }
}
