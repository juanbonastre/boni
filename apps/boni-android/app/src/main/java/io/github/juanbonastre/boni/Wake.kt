package io.github.juanbonastre.boni

import android.content.Context
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

/**
 * «Oye Boni» (docs/conversacion.md §3.7, D-124): whether this phone listens for it, when it was heard, and what was
 * said right after, which the page takes once. Off unless its owner turns it on, and off again when he signs out.
 *
 * Everything said before the phrase stays inside `WakeDetector`, which keeps no sound; `Said` begins empty at the phrase.
 */
class Wake private constructor(app: Context) {
    private val prefs = app.getSharedPreferences("wake", Context.MODE_PRIVATE)
    private val said = Said()

    var on: Boolean
        get() = prefs.getBoolean("on", false)
        set(value) = prefs.edit().putBoolean("on", value).apply()

    /** When it was heard, the newest first. */
    fun times(): List<Long> = JSONArray(prefs.getString("times", "[]")).let { a -> List(a.length()) { a.getLong(it) } }

    /** The phrase was heard: it is written down, and what comes next is kept for the page, unless the phone is `locked`. */
    fun heard(locked: Boolean) {
        prefs.edit().putString("times", JSONArray((listOf(System.currentTimeMillis()) + times()).take(TIMES)).toString()).apply()
        if (locked) said.drop() else said.begin(SystemClock.elapsedRealtime())
    }

    /** Its owner called Boni with the phone's own gesture: he talks with it, as with the phrase. */
    fun asked() = said.begin(SystemClock.elapsedRealtime())

    /** What the microphone gives after the phrase; false once nobody waits for it. */
    fun after(samples: ShortArray, count: Int): Boolean = said.add(samples, count, SystemClock.elapsedRealtime())

    /** Whether there is something to take: Boni was called just now. */
    fun waits(): Boolean = said.waits(SystemClock.elapsedRealtime())

    /** For the page, once: what was said since the phrase, or null when it was not heard just now. */
    fun take(): ShortArray? = said.take(SystemClock.elapsedRealtime())

    fun drop() = said.drop()

    fun forget() {
        said.drop()
        prefs.edit().clear().apply()
    }

    companion object {
        /** How many times are remembered. */
        private const val TIMES = 50
        @Volatile private var one: Wake? = null
        fun get(context: Context): Wake = one ?: synchronized(this) {
            one ?: Wake(context.applicationContext).also { one = it }
        }
    }
}

/** What was said after the phrase, in memory only: some seconds at most, given once, and gone if nobody comes for it. */
internal class Said {
    private var sound: ShortArray? = null
    private var have = 0
    private var since = 0L

    @Synchronized fun begin(now: Long) {
        sound = ShortArray(WakeDetector.RATE * SECONDS)
        have = 0
        since = now
    }

    @Synchronized fun add(samples: ShortArray, count: Int, now: Long): Boolean {
        val into = sound ?: return false
        if (now - since > SECONDS * 1000) {
            drop()
            return false
        }
        val n = minOf(count, into.size - have)
        samples.copyInto(into, have, 0, n)
        have += n
        return true
    }

    @Synchronized fun waits(now: Long): Boolean = sound != null && now - since <= SECONDS * 1000

    @Synchronized fun take(now: Long): ShortArray? {
        val got = if (waits(now)) sound?.copyOf(have) else null
        drop()
        return got
    }

    @Synchronized fun drop() {
        sound?.fill(0)
        sound = null
        have = 0
    }

    companion object {
        /** So long has the app to open. */
        const val SECONDS = 15
    }
}
