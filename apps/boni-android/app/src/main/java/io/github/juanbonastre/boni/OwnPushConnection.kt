package io.github.juanbonastre.boni

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The one connection to the notices server (D-114), with nothing of Android in it, so that it is tried against a real
 * one: it stays open, silent but for the server's sign of life, and each message is handed on as it comes. Cut, it is
 * made again: at once when the phone changes network (`again`), and else after a wait that grows (OwnPushRules.again).
 */
class OwnPushConnection(
    /** Where to listen now; null, nowhere, and it ends. */
    private val plan: () -> Plan?,
    private val seen: PushSeen,
    /** A message not seen before. Its line counts as seen once this returns. */
    private val onMessage: (PushLine) -> Unit,
    private val onState: (State) -> Unit,
    /** Milliseconds that go on while the phone sleeps. */
    private val clock: () -> Long,
    quiet: Long = OwnPushRules.quiet(0, 45_000),
    private val wait: (failed: Int, refused: Boolean) -> Long = OwnPushRules::again,
) {
    data class Plan(val offer: PushOffer, val topics: List<String>)

    enum class State { UP, DOWN, REFUSED }

    private val lock = Object()
    private var thread: Thread? = null
    private var now = false
    private var fresh = false
    private var waiting = false
    /** How many times it was started: one that comes as the thread ends is not lost. */
    private var starts = 0
    @Volatile private var conn: HttpURLConnection? = null
    @Volatile private var heardAt = 0L
    @Volatile private var began = 0L
    @Volatile private var up = false
    /** How long it may say nothing (OwnPushRules.quiet). */
    @Volatile var quiet = quiet
        private set

    /** Whether it is there now: up, and heard not long ago. */
    val well get() = up && clock() - heardAt <= quiet

    fun start() = synchronized(lock) {
        starts++
        if (thread != null) return
        began = clock()
        val t = Thread({ run(Thread.currentThread()) }, "boni-notices")
        thread = t
        t.isDaemon = true
        t.start()
    }

    fun stop() {
        synchronized(lock) {
            thread = null
            lock.notifyAll()
        }
        cut()
    }

    /** Connects again now: another network, or other topics. */
    fun again() {
        synchronized(lock) {
            now = true
            fresh = true
            lock.notifyAll()
        }
        cut()
    }

    /**
     * The phone woke to look: one that has said nothing for too long, slept through, is made again, and so is one that
     * the phone fell asleep connecting (its own limits do not count while it sleeps); and a wait ends.
     */
    fun check() {
        if (up && !well) return again()
        if (!up && !synchronized(lock) { waiting } && clock() - began > CONNECTING) return again()
        synchronized(lock) {
            if (!waiting) return
            now = true
            lock.notifyAll()
        }
    }

    /** Closing it waits for the network: never on who asks. */
    private fun cut() {
        val c = conn ?: return
        Thread { c.disconnect() }.start()
    }

    private fun mine(me: Thread) = synchronized(lock) { thread === me }

    private fun run(me: Thread) {
        var failed = 0
        while (mine(me)) {
            val started = synchronized(lock) {
                now = false
                fresh = false
                starts
            }
            began = clock()
            val to = plan()
            if (to == null) {
                synchronized(lock) {
                    if (thread === me && starts == started && !now) thread = null
                }
                continue
            }
            var refused = false
            val from = clock()
            try {
                listen(me, to)
            } catch (e: Refused) {
                refused = true
            } catch (e: java.net.SocketTimeoutException) {
                // Silent for longer than it should: cut, or a server that now says it is there less often.
                if (up) quiet = OwnPushRules.quiet(quiet, null)
            } catch (e: Exception) {
                // Cut, or not reached.
            }
            // One that lasted was well: a server that hangs up at once is not asked again every few seconds.
            if (up && clock() - from > LASTED) failed = 0
            up = false
            conn = null
            if (!mine(me)) return
            failed++
            onState(if (refused) State.REFUSED else State.DOWN)
            val until = clock() + wait(failed, refused)
            synchronized(lock) {
                waiting = true
                while (thread === me && !now) {
                    val left = until - clock()
                    if (left <= 0) break
                    lock.wait(left)
                }
                waiting = false
                if (fresh) failed = 0
            }
        }
    }

    private class Refused : IOException()

    private companion object {
        const val LASTED = 60_000L
        const val CONNECTING = 60_000L
    }

    private fun listen(me: Thread, to: Plan) {
        val c = URL(OwnPushRules.url(to.offer.server, to.topics, seen.since)).openConnection() as HttpURLConnection
        conn = c
        try {
            // Asked for meanwhile, when there was nothing yet to cut.
            if (synchronized(lock) { now }) throw IOException("again")
            c.connectTimeout = 20_000
            c.readTimeout = quiet.toInt()
            c.instanceFollowRedirects = false
            c.setRequestProperty("Authorization", "Bearer ${to.offer.key}")
            when (val status = c.responseCode) {
                200 -> Unit
                401, 403 -> throw Refused()
                else -> throw IOException("HTTP $status")
            }
            heardAt = clock()
            up = true
            onState(State.UP)
            // The server's clock at its last sign of life: what the phone slept through comes all at once.
            var sign = 0L
            c.inputStream.bufferedReader(Charsets.UTF_8).useLines { lines ->
                for (text in lines) {
                    if (!mine(me)) return
                    if (synchronized(lock) { now }) throw IOException("again")
                    val l = OwnPushRules.line(text) ?: continue
                    heardAt = clock()
                    if (l.event == "keepalive" || l.event == "open") {
                        if (sign > 0) quiet = OwnPushRules.quiet(quiet, (l.time - sign) * 1000)
                        sign = l.time
                    }
                    if (l.event == "message" && seen.isNew(l)) onMessage(l)
                    seen.heard(l)
                }
            }
        } finally {
            c.disconnect()
        }
    }
}
