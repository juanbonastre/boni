package io.github.juanbonastre.bonicalendar

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * With Boni Calendar Server, the app keeps its reminders current by itself (phase 5): it asks the server
 * for the notices of the next days when the server tells it by UnifiedPush that something changed, after
 * the phone restarts, and every few hours in case a message was lost; when it cannot, again some minutes
 * later. The page tells it how to reach the server (`serverSync`), or that there is none.
 */
object ServerSync {
    /** The server no longer takes the session (401). */
    private class SessionOver : Exception()

    const val ACTION_SYNC = "io.github.juanbonastre.bonicalendar.SYNC"
    /** How many tries in a row failed before this one. */
    const val EXTRA_FAILED = "failed"
    private const val HOURS = 7 * 24
    /** Boni's own app, which can bring this one the server's messages (its OwnPush.kt). */
    private const val BONI = "io.github.juanbonastre.boni"
    private val pool = Executors.newSingleThreadExecutor()

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("server", Context.MODE_PRIVATE)

    private fun config(ctx: Context): JSONObject? = Vaults.server(ctx).read()?.let { JSONObject(it) }

    /** Whose reminders a configuration asks for: the server and the session. */
    private fun session(c: JSONObject?): Pair<String, String>? = c?.let { it.optString("url") to it.optString("token") }

    /** The page's server, or null (no server: the page itself hands over the notices). */
    fun configure(ctx: Context, json: String?) {
        val before = config(ctx)
        // Together: a list asked for by the session before never comes after it has gone.
        synchronized(Notices) {
            Vaults.server(ctx).run { if (json == null) forget() else write(json) }
            if (NoticeRules.leaves(session(before), session(config(ctx)))) Notices.clear(ctx)
        }
        if (json == null) {
            stop(ctx)
            if (before != null) {
                UnifiedPush.unregister(ctx)
                prefs(ctx).edit().remove("endpoint").remove("byBoni").apply()
            }
            return
        }
        start(ctx)
        pool.execute { syncNow(ctx) }
    }

    /**
     * Who brings the server's messages to this phone: Boni's own app when it receives them by itself (D-114), or another
     * distributor (the ntfy app). With none, the app still syncs every few hours. On the UI thread.
     */
    fun receive(activity: Activity) {
        val boni = offers(activity)
        if (boni != byBoni(activity)) {
            // The one before forgets this app, and the address is a new one: what is said later of the old one (its app
            // was uninstalled, or cleaned up by hand) must not end this one's.
            UnifiedPush.unregister(activity)
            prefs(activity).edit().putBoolean("byBoni", boni).apply()
        }
        prefs(activity).edit().remove("lost").apply()
        if (boni) {
            UnifiedPush.saveDistributor(activity, BONI)
            UnifiedPush.register(activity)
            return
        }
        UnifiedPush.tryUseCurrentOrDefaultDistributor(activity) { ok -> if (ok) UnifiedPush.register(activity) }
    }

    /** The app is on the screen: Boni may have begun to bring its messages, or stopped, since it was last. */
    fun look(activity: Activity) {
        if (config(activity) == null) return
        if (prefs(activity).getBoolean("lost", false) || offers(activity) != byBoni(activity)) receive(activity)
    }

    /** Boni offers itself only while it receives its own notices. */
    private fun offers(ctx: Context) = BONI in UnifiedPush.getDistributors(ctx)

    private fun byBoni(ctx: Context) = prefs(ctx).getBoolean("byBoni", false)

    /** UnifiedPush gave this device an address: the server learns it. */
    fun endpoint(ctx: Context, url: String?) {
        // Without one, whoever brought the messages no longer does: it is looked for again when the app opens.
        prefs(ctx).edit()
            .apply {
                if (url == null) remove("endpoint").remove("byBoni").putBoolean("lost", true) else putString("endpoint", url)
            }.apply()
        if (url != null) pool.execute { register(ctx, url) }
    }

    /** Every few hours, in case a push message was lost (inexact: the phone batches it with others). */
    fun start(ctx: Context) {
        // Also when the phone cannot open it at this moment (after a restart): it asks when it can.
        if (!Vaults.server(ctx).has()) return
        ctx.getSystemService(AlarmManager::class.java).setInexactRepeating(
            AlarmManager.RTC,
            System.currentTimeMillis() + AlarmManager.INTERVAL_HOUR,
            3 * AlarmManager.INTERVAL_HOUR,
            periodic(ctx),
        )
    }

    private fun stop(ctx: Context) {
        val alarms = ctx.getSystemService(AlarmManager::class.java)
        alarms.cancel(periodic(ctx))
        alarms.cancel(again(ctx, 0))
    }

    /** One more try, after `failed` in a row. */
    private fun again(ctx: Context, failed: Int): PendingIntent = PendingIntent.getBroadcast(
        ctx,
        2,
        Intent(ctx, NoticeReceiver::class.java).setAction(ACTION_SYNC).putExtra(EXTRA_FAILED, failed),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun periodic(ctx: Context): PendingIntent = PendingIntent.getBroadcast(
        ctx,
        1,
        Intent(ctx, NoticeReceiver::class.java).setAction(ACTION_SYNC),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** From a receiver: syncs off the main thread and then lets the receiver finish. */
    fun runAsync(ctx: Context, done: BroadcastReceiver.PendingResult?, failed: Int = 0) {
        pool.execute {
            try {
                syncNow(ctx, failed)
            } finally {
                done?.finish()
            }
        }
    }

    fun runAsync(ctx: Context) = runAsync(ctx, null)

    /**
     * Asks the server for the notices of the next days and sets them as alarms. Without an answer the ones there are
     * stay, and it asks again soon: what the server had to say was a change, and the next usual look is hours away.
     */
    private fun syncNow(ctx: Context, failed: Int = 0) {
        val c = config(ctx)
        if (c == null) {
            if (Vaults.server(ctx).has()) later(ctx, failed)
            return
        }
        try {
            val q = listOf(
                "tz" to c.optString("tz", "UTC"),
                "hours" to HOURS.toString(),
                "locale" to c.optString("locale", "es"),
                "h24" to if (c.optBoolean("h24", true)) "1" else "0",
            ).joinToString("&") { (k, v) -> "$k=${URLEncoder.encode(v, "UTF-8")}" }
            val text = request(c, "GET", "/api/reminders?$q", null)
            val list = JSONObject(text).getJSONArray("notices").toString()
            synchronized(Notices) { if (session(config(ctx)) == session(c)) Notices.schedule(ctx, list) }
            ctx.getSystemService(AlarmManager::class.java).cancel(again(ctx, 0))
        } catch (e: SessionOver) {
            // Closed from elsewhere (A-61): with no session there is nothing to remind of, nor to ask until the next.
            Log.i(MainActivity.TAG, "reminders: the session is over")
            synchronized(Notices) {
                if (session(config(ctx)) != session(c)) return
                Notices.clear(ctx)
                stop(ctx)
            }
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "reminders not updated: ${e.message}")
            later(ctx, failed)
        }
    }

    private fun later(ctx: Context, failed: Int) {
        val wait = NoticeRules.retryIn(failed + 1) ?: return
        ctx.getSystemService(AlarmManager::class.java)
            .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + wait, again(ctx, failed + 1))
    }

    private fun register(ctx: Context, endpoint: String) {
        val c = config(ctx) ?: return
        try {
            request(c, "PUT", "/api/push", JSONObject().put("endpoint", endpoint).toString())
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "push address not registered: ${e.message}")
        }
    }

    private fun request(c: JSONObject, method: String, path: String, body: String?): String {
        val conn = URL(c.getString("url").trimEnd('/') + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 15_000
        conn.readTimeout = 30_000
        conn.setRequestProperty("authorization", "Bearer ${c.getString("token")}")
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("content-type", "application/json")
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        try {
            if (conn.responseCode == 401) throw SessionOver()
            if (conn.responseCode >= 400) throw IllegalStateException("HTTP ${conn.responseCode}")
            return conn.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
        } finally {
            conn.disconnect()
        }
    }
}
