package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject

/** What a push says of a call: that one is to ring until `until`, or (`until` null) that it stops. */
data class CallPush(val id: String, val until: Long?)

/** A question as it is said aloud (the server's `CallQuestion`). */
data class CallQuestion(val step: String, val i: Int, val answer: String, val text: String, val options: List<String>)

/** What the server gives for a call that is to ring: asked as it rings, so that the push does not say it. */
data class CallAsked(
    val id: String,
    /** The name he gave it; empty, the phone's own words. */
    val name: String,
    val until: Long,
    val language: String,
    /** When it can be put off to, as the server names them (`CallRules.LATER`). */
    val later: List<String>,
    val automation: String,
    val questions: List<CallQuestion>,
    /** One he asked for in Ajustes to see how it goes: nothing of it leaves the phone. */
    val trial: Boolean = false,
)

/**
 * Boni's calls (docs/llamadas.md, D-127), with nothing of Android in it: what the server's messages must be to count, and
 * what is told to it. The server decides whether and when it rings (apps/server/src/calls.ts); the phone, whether it can.
 */
object CallRules {
    val LATER = listOf("soon", "afternoon", "no")
    private val ANSWERS = setOf("yesNo", "one", "text")
    private val ID = Regex("^[A-Za-z0-9_-]{1,80}$")
    private val CONTROL = Regex("\\p{Cntrl}+")

    /** As a server lets them be (`RING_LIMITS`), with room. */
    private const val MAX_QUESTIONS = 20
    private const val MAX_OPTIONS = 10
    private const val MAX_TEXT = 600
    private const val MAX_NAME = 60

    /** How long it rings, and how long it lasts at most. */
    const val RINGS_MS = 30_000L
    const val LASTS_MS = 10 * 60_000L

    /** A call in a push message, or null. Only one the connector opened with this phone's keys counts. */
    fun parse(content: ByteArray, decrypted: Boolean): CallPush? {
        if (!decrypted) return null
        return try {
            val o = JSONObject(String(content, Charsets.UTF_8))
            val id = o.optString("id")
            when {
                !ID.matches(id) -> null
                o.optString("kind") == "hush" -> CallPush(id, null)
                o.optString("kind") == "call" && o.optLong("until") > 0 -> CallPush(id, o.optLong("until"))
                else -> null
            }
        } catch (e: Exception) {
            null
        }
    }

    fun path(id: String) = "api/data/calls/$id"

    private fun text(o: JSONObject, key: String, most: Int) = o.optString(key).replace(CONTROL, " ").trim().take(most)

    /** Those it can say and hear the answer of; null when any is not, or there is none. */
    fun questions(list: JSONArray?): List<CallQuestion>? {
        if (list == null || list.length() > MAX_QUESTIONS) return null
        return List(list.length()) { n ->
            val o = list.optJSONObject(n) ?: return null
            val options = o.optJSONArray("options")?.let { a -> List(a.length()) { a.optString(it).replace(CONTROL, " ").trim() } }.orEmpty()
            val q = CallQuestion(o.optString("step"), o.optInt("i", -1), o.optString("answer"), text(o, "text", MAX_TEXT), options)
            val whole = ID.matches(q.step) && q.i >= 0 && q.answer in ANSWERS && q.text.isNotEmpty() &&
                (q.answer != "one" || (options.isNotEmpty() && options.size <= MAX_OPTIONS && options.none { it.isEmpty() }))
            if (!whole) return null
            q
        }
    }

    /**
     * What the server said of a request (`Shell.request`): `body` null when it was not reached or did not take it. One that
     * does not know this session is not reached either: signed in again, it is.
     */
    class Said(val reached: Boolean, val body: JSONObject?)

    fun said(r: JSONObject): Said {
        val status = r.optInt("status")
        if (!r.optBoolean("ok") || status >= 500 || status == 401) return Said(r.optBoolean("notConfigured"), null)
        return Said(true, if (status == 200) runCatching { JSONObject(r.optString("body")) }.getOrNull() else null)
    }

    /** The call as the server gives it; null when it is gone. */
    fun asked(o: JSONObject?): CallAsked? {
        if (o == null || o.optBoolean("gone") || !ID.matches(o.optString("id")) || !ID.matches(o.optString("automation"))) return null
        val questions = questions(o.optJSONArray("questions"))?.takeIf { it.isNotEmpty() } ?: return null
        val later = o.optJSONArray("later")?.let { a -> List(a.length()) { a.optString(it) } }.orEmpty()
        return CallAsked(
            o.getString("id"),
            text(o, "name", MAX_NAME),
            o.optLong("until"),
            if (o.optString("language") == "en") "en" else "es",
            LATER.filter { it in later },
            o.getString("automation"),
            questions,
        )
    }

    /** What the phone has, as it is asked whether it can ring. */
    data class Phone(
        val silent: Boolean,
        val inCall: Boolean,
        val microphone: Boolean,
        val voices: Boolean,
        val seen: Boolean,
    )

    /** Why it cannot ring, as the server knows it (`REFUSALS` in calls.ts); null when it can. */
    fun refusal(p: Phone): String? = when {
        !p.microphone -> "no-microphone"
        !p.voices -> "no-voices"
        !p.seen -> "no-screen"
        p.inCall -> "in-call"
        p.silent -> "silent"
        else -> null
    }

    /** An answer as the server takes it. `locked`: the phone was at some moment of it, so anyone may have said it. */
    fun body(q: CallQuestion, answer: JSONObject, locked: Boolean): JSONObject =
        JSONObject().put("step", q.step).put("i", q.i).put("answer", answer).put("locked", locked)
}
