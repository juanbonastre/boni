package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject
import java.util.Base64

/** What the server gives a phone that receives its notices by itself (`GET /api/push`): where to listen, and with what. */
data class PushOffer(
    val server: String,
    /** Reads the topics of the notices server, and writes none. */
    val key: String,
    /** Topics where the server's machine says that something of it is down: in the clear, shown as they come. */
    val alerts: List<String>,
)

/** An app that Boni brings messages to (itself, or Boni Calendar): its connector's token and the topic it was given. */
data class PushSub(val app: String, val token: String, val topic: String)

/** One line of the notices server's stream (ntfy's JSON): `time` is its clock, in seconds. */
data class PushLine(
    val event: String,
    val id: String,
    val time: Long,
    val topic: String,
    val title: String,
    val message: String,
    val bytes: ByteArray?,
    val priority: Int,
)

/** Something of the server's machine that it says is down, or back. `quiet`: news that can wait (an update there is). */
data class ServerAlert(val id: String, val title: String, val text: String, val at: Long, val quiet: Boolean)

/**
 * Pure rules (unit-tested) of the notices Boni receives by itself (D-114, task 358), with neither another app nor
 * Google's service: one connection to the notices server (ntfy), whose messages Boni hands on as UnifiedPush's
 * distributor, to itself and to Boni Calendar.
 */
object OwnPushRules {
    private val TOPIC = Regex("^[A-Za-z0-9_-]{1,64}$")
    private val KEY = Regex("^[A-Za-z0-9_-]{1,200}$")
    private val CONTROL = Regex("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]")
    private const val MAX_ALERT_TOPICS = 5

    /** What he chose on this phone; nothing chosen, it depends on what is installed. */
    const val OWN = "own"
    const val APP = "app"

    /** The server's answer; null when it offers none (a server from before, or one with no key to give). */
    fun offer(body: String): PushOffer? = try {
        val o = JSONObject(body).getJSONObject("own")
        val server = Paths.serverUrl(o.getString("server"))
        val key = o.getString("key")
        val alerts = o.optJSONArray("alerts") ?: JSONArray()
        // One that is no topic, or one too many, does not take the notices with it.
        val topics = (0 until alerts.length()).map { alerts.getString(it) }.filter(TOPIC::matches).take(MAX_ALERT_TOPICS)
            // As the phone keeps them: in another order they would pass for others, and cut the connection to make it again.
            .distinct().sorted()
        if (server == null || !KEY.matches(key)) null
        else PushOffer(server, key, topics)
    } catch (e: Exception) {
        null
    }

    /** Whether Boni receives them itself: his choice, or with none, when no other app on the phone would bring them. */
    fun own(offered: Boolean, choice: String?, otherApp: Boolean): Boolean =
        offered && (choice == OWN || (choice != APP && !otherApp))

    private const val ASK_MS = 60 * 60_000L
    private const val ASK_NONE_MS = 60_000L

    /**
     * Whether the server is asked again what it gives, as Boni is seen again: it may have got its key, or another one, with
     * the app open behind others for days. `ago`, since it last said (ms); null, it has not. Soon while it gives nothing.
     */
    fun askAgain(offered: Boolean, ago: Long?): Boolean = ago == null || ago >= if (offered) ASK_MS else ASK_NONE_MS

    // ---------- the apps it brings messages to ----------
    const val CALENDAR = "io.github.juanbonastre.bonicalendar"

    /** The only apps that get an address: Boni itself (`me`) and Boni Calendar. */
    fun answers(app: String?, me: String) = app != null && (app == me || app == CALENDAR)

    /** `app` asked for an address with `token`: the one it had, or a new one in the place of its earlier. */
    fun registered(subs: List<PushSub>, app: String, token: String, newTopic: () -> String): List<PushSub>? {
        if (token.isBlank()) return null
        val same = subs.find { it.token == token }
        // A token is of the app that made it.
        if (same != null) return if (same.app == app) subs else null
        return subs.filter { it.app != app } + PushSub(app, token, newTopic())
    }

    fun unregistered(subs: List<PushSub>, app: String, token: String): List<PushSub> =
        subs.filterNot { it.app == app && it.token == token }

    /** As ntfy's own app names them: the server's account may write to `up*` alone. */
    fun topic(random: (Int) -> Int): String {
        val letters = ('A'..'Z') + ('a'..'z') + ('0'..'9')
        return "up" + (1..20).map { letters[random(letters.size)] }.joinToString("")
    }

    fun endpoint(server: String, topic: String) = "$server/$topic?up=1"

    fun text(subs: List<PushSub>): String = JSONArray(
        subs.map { JSONObject().put("app", it.app).put("token", it.token).put("topic", it.topic) },
    ).toString()

    fun subs(text: String?): List<PushSub> = try {
        val a = JSONArray(text ?: "[]")
        (0 until a.length()).map { a.getJSONObject(it) }
            .map { PushSub(it.getString("app"), it.getString("token"), it.getString("topic")) }
            .filter { TOPIC.matches(it.topic) }
    } catch (e: Exception) {
        emptyList()
    }

    // ---------- the stream ----------
    /** The stream of all the topics, with what came after `since` (seconds of the server's clock). */
    fun url(server: String, topics: List<String>, since: Long) = "$server/${topics.joinToString(",")}/json?since=$since"

    fun line(text: String): PushLine? = try {
        val o = JSONObject(text)
        val message = o.optString("message")
        PushLine(
            o.getString("event"),
            o.optString("id"),
            o.optLong("time"),
            o.optString("topic"),
            o.optString("title"),
            message,
            // What is not text (a sealed notice) travels in base64.
            if (o.optString("encoding") == "base64") Base64.getDecoder().decode(message) else null,
            o.optInt("priority", 3),
        )
    } catch (e: Exception) {
        null
    }

    fun bytes(l: PushLine): ByteArray = l.bytes ?: l.message.toByteArray(Charsets.UTF_8)

    /** An alert as it is shown: plain text, as short as a notice; null when it says nothing. */
    fun alert(l: PushLine): ServerAlert? {
        val text = (l.bytes?.let { String(it, Charsets.UTF_8) } ?: l.message).clean(NoticeRules.MAX_TEXT)
        val title = l.title.clean(MAX_TITLE)
        if (text.isEmpty() && title.isEmpty()) return null
        return ServerAlert(l.id, title, text, l.time * 1000, l.priority in 1..2)
    }

    private const val MAX_TITLE = 100

    private fun String.clean(max: Int) = replace(CONTROL, "").trim().take(max)

    // ---------- how long to wait ----------
    /** Before trying again: soon at first, and up to a quarter of an hour; a key that is refused, never soon. */
    fun again(failed: Int, refused: Boolean): Long {
        val waits = if (refused) REFUSED else FAILED
        return waits[(failed - 1).coerceIn(0, waits.size - 1)] * 1000L
    }

    private val FAILED = listOf(5, 10, 30, 60, 120, 300, 900)

    /** ntfy bans who is refused often, and refuses a good key while it cannot read its accounts (task 352). */
    private val REFUSED = listOf(60, 300, 900)

    const val MIN_QUIET = 90_000L
    const val MAX_QUIET = 20 * 60_000L

    /**
     * How long the connection may say nothing before it counts as cut: twice what the server takes to say it is there
     * (`gap`, seen here), so a server set to say it less often, which spends less battery, needs nothing changed on
     * the phone. When that time passed with nothing (`gap` null), the next one is given twice as long.
     */
    fun quiet(before: Long, gap: Long?): Long =
        (if (gap == null) before * 2 else maxOf(gap * 2 + 30_000, MIN_QUIET)).coerceIn(MIN_QUIET, MAX_QUIET)
}

/**
 * What came already, to ask for what follows: the server's clock at its last sign of life, and the messages since. Only
 * that sign moves it: ntfy says it has opened, and hands on what comes meanwhile, before it has sent what was waiting, so
 * a connection cut halfway asks for all of it again. What comes twice is dropped here. The clock is the server's also when
 * it goes back: the phone's own, with which it starts, may be ahead.
 */
class PushSeen(since: Long, ids: List<String>) {
    private val ids = LinkedHashSet(ids)
    var time = since
        private set

    val since get() = maxOf(0, time - OVERLAP)

    @Synchronized
    fun heard(l: PushLine) {
        if (l.event == "keepalive" && l.time > 0) time = l.time
    }

    /** Whether it is new; from now on it is not. */
    @Synchronized
    fun isNew(l: PushLine): Boolean {
        if (l.id.isEmpty() || !ids.add(l.id)) return false
        while (ids.size > KEPT) ids.remove(ids.first())
        return true
    }

    @Synchronized
    fun text(): String = JSONObject().put("time", time).put("ids", JSONArray(ids.toList())).toString()

    companion object {
        private const val OVERLAP = 30L
        private const val KEPT = 500

        /** `now`: the phone's clock, in seconds, for a phone that starts: nothing from before is shown. */
        fun of(text: String?, now: Long): PushSeen = try {
            val o = JSONObject(text!!)
            val a = o.getJSONArray("ids")
            PushSeen(o.getLong("time"), (0 until a.length()).map { a.getString(it) })
        } catch (e: Exception) {
            PushSeen(now, emptyList())
        }
    }
}
