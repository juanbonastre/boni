package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.ForegroundInfo
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** When a place that a situation of his is of begins and ends (docs/situaciones.md §4, D-179). No Android here. */
object PlaceRules {
    /** So near it he is there: as the server takes a stay for that place (`STAY_METRES`, segments.ts). */
    const val NEAR_M = 150.0

    /** A fix that may be further off than this says nothing. */
    private const val SURE_M = 200f

    /** Further than this from all of them, the phone is asked for where it is less often. */
    private const val FAR_M = 30_000.0
    const val FAR_EVERY_MS = 15 * 60_000L

    /** With no fix for longer, he may have been there a while already: it is no arrival. */
    const val GAP_MS = 60 * 60_000L

    /** How often the server is told how each one is (`SignsRepeater.HOURS`). */
    const val REPEAT_MS = 3 * 60 * 60_000L

    data class Place(val lat: Double, val lon: Double)

    /**
     * How he stands with a place: there or not, since when, and when that was last seen. `away`: the first fix that saw
     * him out of it, until another says so too, for one alone may be a jump of the phone's. `told`: when the server was.
     */
    data class Stand(val inside: Boolean, val since: Long, val seen: Long, val away: Long? = null, val told: Long = seen)

    /** What a fix leaves, and what the server is told: that it began or ended (`still`, that it goes on so), and since when. */
    data class After(val stand: Stand, val told: Told?)
    data class Told(val state: String, val at: Long, val still: Boolean)

    fun metres(a: Place, lat: Double, lon: Double): Double {
        val rad = Math.PI / 180
        val s = sin((lat - a.lat) * rad / 2).pow(2) +
            cos(a.lat * rad) * cos(lat * rad) * sin((lon - a.lon) * rad / 2).pow(2)
        return 2 * 6_371_000 * asin(min(1.0, sqrt(s)))
    }

    /** Null: this fix says nothing of that place. */
    fun after(known: Stand?, place: Place, fix: RecorderLogic.Fix, now: Long): After? {
        // What was seen with the clock ahead is of no moment: from here on, as a place just chosen.
        val was = known?.takeIf { it.seen <= now + SKEW_MS }
        if (fix.at > now + SKEW_MS || (was != null && fix.at <= was.seen)) return null
        val off = fix.accuracy ?: 0f
        if (off > SURE_M) return null
        val far = metres(place, fix.lat, fix.lon)
        val inside = far <= NEAR_M
        // Out, but no further than the fix may be wrong by.
        if (!inside && far <= NEAR_M + off) return null
        val state = if (inside) "began" else "ended"
        if (was == null) return After(Stand(inside, fix.at, fix.at), Told(state, fix.at, true))
        if (inside == was.inside) {
            val next = was.copy(seen = fix.at, away = null)
            if (now - was.told in 0 until REPEAT_MS) return After(next, null)
            return After(next.copy(told = now), Told(state, was.since, true))
        }
        if (inside) return After(Stand(true, fix.at, fix.at, told = now), Told(state, fix.at, fix.at - was.seen > GAP_MS))
        val away = was.away ?: return After(was.copy(seen = fix.at, away = fix.at), null)
        return After(Stand(false, away, fix.at, told = now), Told(state, away, false))
    }

    /** How often to ask where the phone is, by how far the last fix was from them. */
    fun every(places: Collection<Place>, lat: Double, lon: Double): Long =
        if (places.all { metres(it, lat, lon) > FAR_M }) FAR_EVERY_MS else RecorderLogic.EVERY_MS

    fun writePlaces(all: Map<String, Place>): String = JSONObject().apply {
        for ((sign, p) in all) put(sign, JSONObject().put("lat", p.lat).put("lon", p.lon))
    }.toString()

    fun readPlaces(text: String?): Map<String, Place> = read(text) { Place(getDouble("lat"), getDouble("lon")) }

    fun writeStands(all: Map<String, Stand>): String = JSONObject().apply {
        for ((sign, s) in all) {
            put(sign, JSONObject().put("inside", s.inside).put("since", s.since).put("seen", s.seen).put("told", s.told).putOpt("away", s.away))
        }
    }.toString()

    fun readStands(text: String?): Map<String, Stand> = read(text) {
        Stand(getBoolean("inside"), getLong("since"), getLong("seen"), if (has("away")) getLong("away") else null, getLong("told"))
    }

    private fun <V> read(text: String?, one: JSONObject.() -> V): Map<String, V> = runCatching {
        val o = JSONObject(text ?: "{}")
        o.keys().asSequence().associateWith { o.getJSONObject(it).one() }
    }.getOrDefault(emptyMap())

    private const val SKEW_MS = 2 * 60_000L
}

/**
 * The places that begin and end his situations on this phone (docs/situaciones.md §4, D-179). Each fix of the phone's is
 * compared here, on the phone, and is not kept by this: the server is told that he arrived or left, never where he is. The
 * fixes are the recorder's (Recorder.kt): the same ones while «Dónde has estado» is on; off, asked for only while there
 * is one of these.
 */
object Places {
    private const val PLACES = "places"
    private const val STANDS = "stands"
    private const val ACCOUNT = "account"
    private const val LAST = "last"
    private const val EVERY = "every"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("places", Context.MODE_PRIVATE)
    private fun all(ctx: Context) = PlaceRules.readPlaces(prefs(ctx).getString(PLACES, null))

    /** Whether a fix is needed for any of them, for the account that is in. */
    fun watching(ctx: Context): Boolean {
        val whose = prefs(ctx).getString(ACCOUNT, null) ?: return false
        return all(ctx).isNotEmpty() && Shell.get(ctx).inAccount() == whose
    }

    fun every(ctx: Context): Long = prefs(ctx).getLong(EVERY, RecorderLogic.EVERY_MS)

    /** No fix has come for longer than they are asked for. */
    fun stale(ctx: Context, now: Long): Boolean = watching(ctx) && now - prefs(ctx).getLong(LAST, 0L) > every(ctx) * 2

    /** `PlacesState` in host.ts: what the phone lets Boni see, and the signs whose place it looks at. */
    fun state(ctx: Context): JSONObject =
        JSONObject().put("allowed", Recorder.get(ctx).allowed()).put("signs", JSONArray(all(ctx).keys))

    /** That sign is of this place; null, of none any more. Only while `account` is still in (A-61). */
    fun choose(ctx: Context, sign: String, place: PlaceRules.Place?, account: String?): JSONObject {
        keep(ctx, sign, place, account)
        return state(ctx)
    }

    /** The server knows no such sign of this phone. */
    fun drop(ctx: Context, sign: String) = keep(ctx, sign, null, prefs(ctx).getString(ACCOUNT, null))

    @Synchronized
    private fun keep(ctx: Context, sign: String, place: PlaceRules.Place?, account: String?) {
        if (account == null || Shell.get(ctx).inAccount() != account) return
        val was = all(ctx)
        if (was[sign] == place) return
        val next = was - sign + if (place == null) emptyMap() else mapOf(sign to place)
        val stands = PlaceRules.readStands(prefs(ctx).getString(STANDS, null)) - sign
        prefs(ctx).edit().apply {
            if (next.isEmpty()) clear()
            else putString(PLACES, PlaceRules.writePlaces(next)).putString(ACCOUNT, account).putString(STANDS, PlaceRules.writeStands(stands)).remove(EVERY)
        }.commit()
        Recorder.get(ctx).follow()
        // Whether he is there already is looked at now, and told as how it is.
        if (place != null) PlaceWorker.look(ctx)
    }

    /** The phone's fixes, in order. All that is told of them is asked for in here, one at a time. */
    @Synchronized
    fun heard(ctx: Context, fixes: List<RecorderLogic.Fix>, now: Long) {
        if (fixes.isEmpty() || !watching(ctx)) return
        val places = all(ctx)
        val stands = PlaceRules.readStands(prefs(ctx).getString(STANDS, null)).toMutableMap()
        val told = ArrayList<Pair<String, PlaceRules.Told>>()
        var doubt = false
        for (fix in fixes.sortedBy { it.at }) for ((sign, place) in places) {
            val after = PlaceRules.after(stands[sign], place, fix, now) ?: continue
            stands[sign] = after.stand
            if (after.stand.away == fix.at) doubt = true
            after.told?.let { told.add(sign to it) }
        }
        val fix = fixes.maxBy { it.at }
        prefs(ctx).edit().putString(STANDS, PlaceRules.writeStands(stands)).putLong(LAST, now)
            .putLong(EVERY, PlaceRules.every(places.values, fix.lat, fix.lon)).commit()
        for ((sign, t) in told) SignWorker.tell(ctx, sign, t.state, t.at, if (t.still) now else 0, prefs(ctx).getString(ACCOUNT, null))
        // Once for each doubt: a phone that gives the same fix again would be asked for ever.
        if (doubt) PlaceWorker.look(ctx)
    }

    /** The session ended, or another account came in: nothing of it is left (A-61). */
    @Synchronized
    fun forget(ctx: Context) {
        WorkManager.getInstance(ctx).cancelUniqueWork(PlaceWorker.NAME)
        prefs(ctx).edit().clear().commit()
        Recorder.get(ctx).follow()
    }
}

/** Looks where the phone is at once: a place has just been chosen, or a fix saw him out of one and another has to say so. */
class PlaceWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        if (Places.watching(applicationContext)) Recorder.get(applicationContext).look()
        Log.i(MainActivity.TAG, "places: looked")
        return Result.success()
    }

    override fun getForegroundInfo(): ForegroundInfo = QueueWorker.sending(applicationContext, FOREGROUND_ID)

    companion object {
        internal const val NAME = "boni-place"
        private const val FOREGROUND_ID = 378

        fun look(ctx: Context) {
            val job = OneTimeWorkRequestBuilder<PlaceWorker>()
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .build()
            // One that runs already may have looked before this was asked.
            WorkManager.getInstance(ctx).enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, job)
        }
    }
}
