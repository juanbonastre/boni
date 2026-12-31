package io.github.juanbonastre.boni

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Looper
import android.util.Log
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Records where this phone is for Boni, only while it is turned on in Privacidad (docs/datos.md §6.5, DT-23): the system
 * hands each fix to `LocationReceiver`, also with the app closed; it waits in a file of the app's own, and a job every
 * quarter of an hour sends what waits and asks the system again (a restart of the phone forgets what was asked). The
 * rules are RecorderLogic's. Off, it keeps nothing, and asks the system only for the places of his situations
 * (`Places`), which are given every fix that comes.
 */
class Recorder private constructor(private val app: Context) {
    private val prefs = app.getSharedPreferences("recorder", Context.MODE_PRIVATE)
    private val file = File(app.filesDir, "recorder.ndjson")

    /** Whose it is: the server and the user it was turned on with. Null: off. */
    private val account: String? get() = prefs.getString("account", null)
    val on: Boolean get() = account != null
    private val records: Boolean get() = RecorderLogic.records(on, allowed(), prefs.getBoolean("closed", false))

    private fun granted(permission: String) = app.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun allowed() = RecorderLogic.allowed(
        granted(Manifest.permission.ACCESS_FINE_LOCATION),
        granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION),
    )

    /** `RecorderState` in host.ts. */
    fun state(): JSONObject = JSONObject()
        .put("on", on)
        .put("allowed", allowed())
        .put("waiting", synchronized(LOCK) { read().size })

    /** Turned on or off, with the permissions already asked for. Without one, it stays off. */
    fun set(want: Boolean): JSONObject {
        if (!want) forget() else if (allowed() != "no") {
            Shell.get(app).account()?.let {
                if (it != account) forget()
                prefs.edit().putString("account", it).putLong("since", System.currentTimeMillis()).remove("unknown").apply()
                follow()
            }
        }
        return state()
    }

    /** Off, and nothing of it left on the phone. */
    fun forget() {
        synchronized(LOCK) {
            prefs.edit().clear().apply()
            file.delete()
        }
        follow()
    }

    /** The session changed (a login, a logout): what is recorded is of the account it was turned on with. */
    fun sessionChanged() {
        if (on && Shell.get(app).account() != account) forget()
    }

    /** A login gives this phone another name (a new session of the same one): the server is told of it (`claim`). */
    fun renamed(before: String, after: String) {
        if (!on) return
        val was = RecorderLogic.claimed(prefs.getString("claim", null), before, after)
        prefs.edit().remove("closed").apply { if (was == null) remove("claim") else putString("claim", was) }.apply()
    }

    /**
     * Tells the server that the phone that records is this one under its new name, and only then goes on: turned off
     * from another device meanwhile, or with another phone recording, it stops. False: not told yet.
     */
    fun claim(): Boolean {
        val whose = account ?: return false
        val was = prefs.getString("claim", null) ?: return true
        val shell = Shell.get(app)
        if (shell.account() != whose) return false
        val body = JSONObject().put("series", RecorderLogic.SERIES).put("was", was).toString()
        when (RecorderLogic.next(shell.tell("POST", RecorderLogic.CLAIM_PATH, body))) {
            RecorderLogic.Next.SENT -> prefs.edit().remove("claim").remove("closed").apply()
            RecorderLogic.Next.OFF -> forget()
            RecorderLogic.Next.CLOSED -> return closed()
            else -> return false
        }
        return on
    }

    /** The server no longer knows its session: nothing more is recorded until the next login. */
    private fun closed(): Boolean {
        if (on) prefs.edit().putBoolean("closed", true).apply()
        listen()
        return false
    }

    private fun manager() = app.getSystemService(LocationManager::class.java)

    private fun updates(): PendingIntent = PendingIntent.getBroadcast(
        app,
        0,
        Intent(app, LocationReceiver::class.java),
        // The system writes the fix in it.
        PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0,
    )

    /** The system's own mix of what the phone has, where there is one; else the network's, else the satellites'. */
    private fun provider(m: LocationManager): String? {
        val all = m.allProviders
        return listOfNotNull(
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) LocationManager.FUSED_PROVIDER else null,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.GPS_PROVIDER,
        ).firstOrNull { it in all }
    }

    /** Whether any fix is wanted: to be recorded, or for the places of his situations. */
    private fun wanted() = records || (allowed() != "no" && Places.watching(app))

    /** What it is wanted for has changed: the system is asked, and the job is there, only while something is. */
    fun follow() {
        listen()
        if (on || Places.watching(app)) job() else WorkManager.getInstance(app).cancelUniqueWork(JOB)
    }

    /** Asks the system for fixes; asked again, it takes the place of what was asked. With nothing to do with them, for none. */
    fun listen() {
        if (!wanted()) {
            manager()?.removeUpdates(updates())
            return
        }
        try {
            val m = manager() ?: return
            val from = provider(m) ?: return
            m.requestLocationUpdates(from, if (records) RecorderLogic.EVERY_MS else Places.every(app), 0f, updates())
        } catch (e: SecurityException) {
            Log.w(MainActivity.TAG, "recorder: not allowed: ${e.message}")
        }
    }

    private fun job() {
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(
            JOB,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<RecorderWorker>(15, TimeUnit.MINUTES).build(),
        )
    }

    fun keep(fixes: List<Location>) {
        val all = fixes.map { RecorderLogic.Fix(it.time, it.latitude, it.longitude, if (it.hasAccuracy()) it.accuracy else null) }
        synchronized(LOCK) { add(all) }
        Places.heard(app, all, System.currentTimeMillis())
    }

    private fun add(fixes: List<RecorderLogic.Fix>) {
        if (!records) return
        val now = System.currentTimeMillis()
        val since = prefs.getLong("since", 0L)
        var last = prefs.getLong("last", 0L)
        val out = StringBuilder()
        for (fix in fixes.sortedBy { it.at }) {
            if (!RecorderLogic.keeps(last, fix, now, since)) continue
            last = fix.at
            // A line of its own even after one the phone cut as it went off.
            out.append('\n').append(RecorderLogic.line(fix))
        }
        if (out.isEmpty()) return
        file.appendText(out.toString())
        prefs.edit().putLong("last", last).apply()
    }

    private fun read(): List<String> = if (file.exists()) RecorderLogic.lines(file.readText()) else emptyList()

    /** The first `n` rows of `whose` go. Rows that came meanwhile are at the end, and stay. */
    private fun drop(whose: String, n: Int) {
        synchronized(LOCK) { if (account == whose) write(read().drop(n)) }
    }

    /** These rows of `whose` go, wherever they are. */
    private fun remove(whose: String, rows: List<String>) {
        if (rows.isEmpty()) return
        val gone = rows.toSet()
        synchronized(LOCK) { if (account == whose) write(read().filterNot { it in gone }) }
    }

    /** What waits, in the order it is sent in. */
    private fun waiting(): List<String> = synchronized(LOCK) {
        val all = read()
        RecorderLogic.waiting(all).also { if (it != all) write(it) }
    }

    private fun write(left: List<String>) {
        if (left.isEmpty()) {
            file.delete()
            return
        }
        val tmp = File(file.parentFile, "${file.name}.tmp")
        tmp.writeText(left.joinToString("\n"))
        if (!tmp.renameTo(file)) {
            file.writeText(left.joinToString("\n"))
            tmp.delete()
        }
    }

    /** The job's turn: a fix if none came lately, the system asked again, and what waits, sent. */
    fun work() {
        val shell = Shell.get(app)
        sessionChanged()
        listen()
        val now = System.currentTimeMillis()
        val old = records && now - prefs.getLong("last", 0L) > RecorderLogic.STALE_MS
        if (old || Places.stale(app, now)) look()
        if (!on) return
        val whose = account ?: return
        val rows = waiting()
        if (!claim() || rows.isEmpty()) return
        val sent = RecorderLogic.send(rows, gone = { drop(whose, it) }) { some ->
            // Another account signed in half way: what is left is not its own.
            if (shell.account() == whose) shell.tell("POST", RecorderLogic.ROWS_PATH, RecorderLogic.body(some)) else null
        }
        if (account != whose) return
        when (sent.end) {
            // Just turned on, the page may not have told the server yet that this phone records.
            RecorderLogic.Next.OFF -> if (RecorderLogic.stops(prefs.getLong("since", 0L), System.currentTimeMillis())) forget()
            RecorderLogic.Next.UNKNOWN -> {
                val now = System.currentTimeMillis()
                val since = prefs.getLong("unknown", 0L)
                if (since == 0L) prefs.edit().putLong("unknown", now).apply()
                else if (now - since > RecorderLogic.UNKNOWN_MS) forget()
            }
            RecorderLogic.Next.CLOSED -> closed()
            else -> {
                if (sent.end == RecorderLogic.Next.EARLY) remove(whose, RecorderLogic.wrong(sent.left, System.currentTimeMillis()))
                if (sent.left.size < rows.size) prefs.edit().remove("unknown").remove("closed").apply()
            }
        }
        Log.i(MainActivity.TAG, "recorder: ${rows.size - sent.left.size} sent, ${sent.left.size} wait (${sent.end})")
    }

    /** A fix now, for all that wants one. */
    fun look() {
        if (wanted()) current()?.let { keep(listOf(it)) }
    }

    /** Where the phone is now; null when it cannot be told. It takes some seconds. */
    fun current(): Location? {
        return try {
            val m = manager() ?: return null
            val from = provider(m) ?: return null
            val answer = CompletableFuture<Location?>()
            val stop: () -> Unit
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val signal = CancellationSignal()
                stop = signal::cancel
                m.getCurrentLocation(from, signal, { it.run() }) { answer.complete(it) }
            } else {
                // Never the last one that is known: it may be of hours ago, and of another place.
                val heard = OneFix(answer)
                stop = { m.removeUpdates(heard) }
                @Suppress("DEPRECATION")
                m.requestSingleUpdate(from, heard, Looper.getMainLooper())
            }
            try {
                answer.get(FIX_SECONDS, TimeUnit.SECONDS)
            } catch (e: Exception) {
                stop()
                null
            }
        } catch (e: SecurityException) {
            null // Only while he uses the app: with it closed there is no fix to have.
        }
    }

    companion object {
        private const val JOB = "boni-recorder"
        private const val FIX_SECONDS = 25L

        /** The receiver, the job and the page never write the file at once. */
        private val LOCK = Any()

        @Volatile private var instance: Recorder? = null

        fun get(context: Context): Recorder = instance
            ?: synchronized(this) { instance ?: Recorder(context.applicationContext).also { instance = it } }
    }
}

/** One fix, for an Android before 11, whose listener has more to be told of. */
private class OneFix(private val answer: CompletableFuture<Location?>) : LocationListener {
    override fun onLocationChanged(location: Location) {
        answer.complete(location)
    }
    @Deprecated("Android 10 calls it")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
    override fun onProviderEnabled(provider: String) = Unit
    override fun onProviderDisabled(provider: String) = Unit
}

/** The fixes the system hands over; only its own (it is not exported). */
class LocationReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        val many = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            intent.getParcelableArrayExtra(LocationManager.KEY_LOCATIONS)?.filterIsInstance<Location>()
        } else {
            null
        }
        val one = intent.getParcelableExtra<Location>(LocationManager.KEY_LOCATION_CHANGED)
        Recorder.get(context).keep(many?.ifEmpty { null } ?: listOfNotNull(one))
    }
}

/** The recorder's job, every quarter of an hour. */
class RecorderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        Recorder.get(applicationContext).work()
        return Result.success()
    }
}
