package io.github.juanbonastre.boni

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import java.util.concurrent.Executors

/**
 * A notice of Boni's as it arrives by UnifiedPush (the server's `Push.notice`, apps/server/src/reminders.ts): the run
 * it is about, which a tap opens (AU-102), and the question its buttons answer (AU-247). A server from before
 * sends neither, and its notices open Boni. `opens`: one of `Launcher.NOTICE_OPENS`. `silent`: without sound, as
 * something he is doing asked for (D-171).
 */
data class Notice(
    val id: String,
    val text: String,
    val at: Long,
    val about: About? = null,
    val ask: Ask? = null,
    val opens: String? = null,
    val silent: Boolean = false,
) {
    /** The page's screen a tap opens (`navigate` in store.ts); null: Boni as it is. */
    val screen get() = about?.screen ?: opens
}

/** The run of an automation a notice is about. */
data class About(val automation: String, val run: String) {
    /** The page's screen for it (`navigate` in store.ts). */
    val screen get() = "run:$automation:$run"
}

/** The question of a waiting run (the server's `NoticeAsk`): `options` null is «Sí o no». */
data class Ask(val step: String, val i: Int, val options: List<String>?, val from: String, val outside: Boolean)

/**
 * Pure rules about Boni's notices (unit-tested): what a push message must be to show, and how the app registers its
 * address. A notice only counts when the connector opened it with this device's keys (RFC 8291): a message in the
 * clear, or sealed for another device, shows nothing.
 */
object NoticeRules {
    /** As the server cuts a notice (packages/agent's notify). */
    const val MAX_TEXT = 500

    /** As the server's `NOTICE_BUTTONS` (waits.ts): what fits on the buttons of a notice. */
    private const val MAX_OPTIONS = 3
    private const val MAX_FROM = 80
    /** Characters of the longest label the server sends, each perhaps two of Kotlin's. */
    private const val MAX_LABEL = 72

    /** An id as the server makes them: what the page's `run:` screen and the answer's path take, nothing more. */
    private val ID = Regex("^[A-Za-z0-9_-]{1,80}$")

    // Control characters other than tab and new line.
    private val CONTROL = Regex("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]")

    /** The notice in a push message, or null. */
    fun parse(content: ByteArray, decrypted: Boolean): Notice? {
        if (!decrypted) return null
        return try {
            val o = JSONObject(String(content, Charsets.UTF_8))
            if (o.optString("kind") != "notice") return null
            val text = o.optString("text").replace(CONTROL, "").trim().take(MAX_TEXT)
            if (text.isEmpty()) return null
            val about = o.optJSONObject("about")?.let { about(it) }
            Notice(
                o.optString("id").ifEmpty { text },
                text,
                o.optLong("at"),
                about,
                if (about == null) null else o.optJSONObject("ask")?.let { ask(it) },
                o.optString("opens").takeIf { it in Launcher.NOTICE_OPENS },
                o.opt("silent") == true,
            )
        } catch (e: Exception) {
            null
        }
    }

    private fun about(o: JSONObject): About? {
        val automation = o.optString("automation")
        val run = o.optString("run")
        return if (ID.matches(automation) && ID.matches(run)) About(automation, run) else null
    }

    /** A question whose buttons could not say what they answer has none: the notice only opens its run. */
    private fun ask(o: JSONObject): Ask? {
        val step = o.optString("step")
        val i = o.optInt("i", -1)
        if (!ID.matches(step) || i < 0) return null
        val options = if (!o.has("options")) null else {
            val list = o.optJSONArray("options") ?: return null
            val labels = (0 until list.length()).map { list.optString(it) }
            if (labels.isEmpty() || labels.size > MAX_OPTIONS) return null
            if (labels.any { it.isBlank() || it.length > MAX_LABEL || CONTROL.containsMatchIn(it) }) return null
            labels
        }
        val from = o.optString("from").replace(CONTROL, "").trim().take(MAX_FROM)
        return Ask(step, i, options, from, o.optBoolean("outside"))
    }

    /** The notice as it arrived, for its buttons to carry: `parse` reads it back the same. */
    fun json(n: Notice): String {
        val o = JSONObject().put("kind", "notice").put("id", n.id).put("text", n.text).put("at", n.at)
        n.about?.let { o.put("about", JSONObject().put("automation", it.automation).put("run", it.run)) }
        n.ask?.let { a ->
            val ask = JSONObject().put("step", a.step).put("i", a.i).put("from", a.from).put("outside", a.outside)
            a.options?.let { ask.put("options", JSONArray(it)) }
            o.put("ask", ask)
        }
        n.opens?.let { o.put("opens", it) }
        if (n.silent) o.put("silent", true)
        return o.toString()
    }

    /** What may be said of an answer once it is known how it went. */
    enum class Said { WHOLE, BARE, NOTHING }

    /** `asked`: whose notice it was, touched; `now`: who is in. With nobody, only that it did not go; to another, nothing. */
    fun said(asked: String?, now: String?): Said = when (now) {
        null -> Said.BARE
        asked -> Said.WHOLE
        else -> Said.NOTHING
    }

    /** In the place of `n`, words of the app's own and nothing of the account's: a tap opens Boni. */
    fun bare(n: Notice, text: String) = Notice(n.id, text, 0)

    /** What the buttons say, in the order of their numbers: the options, or `yes` and `no`. */
    fun labels(ask: Ask, yes: String, no: String): List<String> = ask.options ?: listOf(yes, no)

    /** The answer's route (`POST /api/agent/automations/:id/runs/:run/answer`, in every server that has these questions). */
    fun answerPath(about: About) = "api/agent/automations/${about.automation}/runs/${about.run}/answer"

    /** What button `choice` sends there; null for a button the question does not have. */
    fun answerBody(ask: Ask, choice: Int): JSONObject? {
        if (choice !in 0 until (ask.options?.size ?: 2)) return null
        val answer = if (ask.options == null) JSONObject().put("yes", choice == 0) else JSONObject().put("choice", choice)
        return JSONObject().put("step", ask.step).put("i", ask.i).put("answer", answer)
    }

    /**
     * Whether a button touched now answers: never with the phone locked. From Android 12 the system itself asks to
     * unlock before it hands over the touch (`setAuthenticationRequired`), and the lock may still read as closed for a
     * moment after; before it, the app looks.
     */
    fun unlocked(sdk: Int, locked: Boolean): Boolean = sdk >= Build.VERSION_CODES.S || !locked

    /**
     * How an answer went, from what the server said (`Shell.request`). `again`: the notice has its buttons back, only
     * when the server was not reached; the same touch on any other would get the same answer.
     */
    enum class Outcome(val again: Boolean = false) {
        SENT,
        GONE,
        PERSONAL_ONLY,
        SIGNED_OUT,
        UNREACHED(again = true),
        REFUSED,
    }

    fun outcome(r: JSONObject): Outcome {
        if (!r.optBoolean("ok")) return if (r.optBoolean("notConfigured")) Outcome.SIGNED_OUT else Outcome.UNREACHED
        val body = try {
            JSONObject(r.optString("body"))
        } catch (e: Exception) {
            JSONObject()
        }
        val status = r.optInt("status")
        return when {
            status == 200 && body.optBoolean("gone") -> Outcome.GONE
            status == 200 && body.has("run") -> Outcome.SENT
            // Its automation was deleted, and its questions with it.
            status == 404 && body.optString("error") == "not-found" -> Outcome.GONE
            status == 401 -> Outcome.SIGNED_OUT
            status == 403 && body.optString("error") == "personal-device-only" -> Outcome.PERSONAL_ONLY
            status >= 500 -> Outcome.UNREACHED
            else -> Outcome.REFUSED
        }
    }

    /**
     * Whether what arrives is seen: `no`, the phone hides it, and it is lost; `muted`, in its list with no sound; `yes`.
     * `importance`: what he left the channel «Avisos» with; null, it was never made, as before the first one.
     */
    fun seen(enabled: Boolean, importance: Int?): String = when {
        !enabled || importance == NotificationManager.IMPORTANCE_NONE -> "no"
        importance != null && importance < NotificationManager.IMPORTANCE_DEFAULT -> "muted"
        else -> "yes"
    }

    /**
     * What `PUT /api/push` gets for notices: the address with this device's keys; nothing without them. `silent`: this
     * app shows the ones without sound as such; a server sends them to no other (D-171), and one from before ignores it.
     */
    fun registration(endpoint: String, pubKey: String?, auth: String?): JSONObject? {
        if (endpoint.isBlank() || pubKey.isNullOrBlank() || auth.isNullOrBlank()) return null
        return JSONObject()
            .put("endpoint", endpoint)
            .put("for", "notices")
            .put("keys", JSONObject().put("p256dh", pubKey).put("auth", auth))
            .put("silent", true)
    }
}

/**
 * Boni's notices on the phone (task 62): its address with the phone's UnifiedPush distributor (Boni itself, OwnPush, or
 * the ntfy app), registered when the app opens with a session and after a login, and each notice that arrives as a
 * system notification, also with the app closed: channel «Avisos» or, without sound, its own; its text as plain text. A tap opens the run it is
 * about (AU-102), or Boni; a question's buttons answer it (AU-247, task 148; AnswerReceiver, AnswerWorker).
 */
object Notices {
    const val CHANNEL = "notices"
    /** The ones without sound (D-171): in the phone's list and nowhere else, however he has set the other channel. */
    const val SILENT = "notices-silent"
    private val CHANNELS = setOf(CHANNEL, SILENT, ServerAlerts.CHANNEL, ServerAlerts.QUIET)
    private val pool = Executors.newSingleThreadExecutor()

    /** From the app's window: the permission, then who brings them, once the server says whether Boni can by itself. */
    fun start(activity: MainActivity) {
        activity.askNotificationPermission()
        val app = activity.applicationContext
        pool.execute {
            ask(app)
            activity.runOnUiThread { receive(activity) }
        }
    }

    /** When the server last said what it gives (the phone's clock since it started, asleep too); null, not yet. */
    @Volatile private var saidAt: Long? = null

    private val asking = Any()

    /** One at a time: of two together, the answer that left first could come last and undo the other's. */
    private fun ask(ctx: Context) = synchronized(asking) {
        val said = runCatching { OwnPush.ask(ctx) }
            .onFailure { Log.w(MainActivity.TAG, "notices: not asked: ${it.message}") }.getOrDefault(false)
        saidAt = if (said) SystemClock.elapsedRealtime() else null
    }

    /** Boni is seen again, with no new start: the server may give now what it did not (the key put there since). */
    fun seen(activity: MainActivity) {
        val app = activity.applicationContext
        pool.execute {
            val ago = saidAt?.let { SystemClock.elapsedRealtime() - it }
            if (OwnPushRules.askAgain(OwnPush.offer(app) != null, ago)) look(activity)
        }
    }

    /** Asks the server now, as Ajustes › Avisos opens; what changed is followed. How it is left. Never on the UI thread. */
    fun look(activity: MainActivity): JSONObject {
        val before = OwnPush.offer(activity)
        ask(activity)
        val on = OwnPush.wanted(activity)
        // With nothing new, or brought by another app before and after, nothing is registered again.
        if (OwnPush.offer(activity) != before && (on || OwnPush.on(activity))) activity.runOnUiThread { receive(activity) }
        return OwnPush.said(activity, on)
    }

    /** What he chooses in Ajustes: Boni by itself, or the phone's other app. How it is left. Never on the UI thread. */
    fun choose(activity: MainActivity, own: Boolean): JSONObject {
        OwnPush.choose(activity, own)
        ask(activity)
        val on = OwnPush.wanted(activity)
        activity.runOnUiThread { receive(activity) }
        return OwnPush.said(activity, on)
    }

    /** Boni itself (OwnPush), or another distributor (the first time it may ask which app to use). */
    private fun receive(activity: MainActivity) {
        if (activity.isDestroyed || Shell.get(activity).inAccount() == null) return
        if (OwnPush.wanted(activity)) return OwnPush.take(activity)
        OwnPush.leave(activity)
        val app = activity.applicationContext
        UnifiedPush.tryUseCurrentOrDefaultDistributor(activity) { ok ->
            // Nobody brings them: the server knows it, and what is for one device goes to the computer (A-17).
            if (ok) UnifiedPush.register(activity) else pool.execute { Shell.get(app).forgetPush() }
        }
    }

    /** The distributor gave this device an address: the server learns it with the keys the connector made. */
    fun endpoint(ctx: Context, endpoint: PushEndpoint) {
        val keys = endpoint.pubKeySet
        val body = NoticeRules.registration(endpoint.url, keys?.pubKey, keys?.auth)
        if (body == null) {
            Log.w(MainActivity.TAG, "push address without keys: not registered")
            return
        }
        val app = ctx.applicationContext
        pool.execute { Shell.get(app).registerPush(body) }
    }

    /** Logged out: no more notices on this phone (the server forgets the address with the session). */
    fun stop(ctx: Context) {
        try {
            UnifiedPush.unregister(ctx)
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "push not unregistered: ${e.message}")
        }
    }

    /** One that arrives: nothing of an account that has left the phone meanwhile (A-61). */
    @Synchronized
    fun of(ctx: Context, show: () -> Unit) {
        if (Shell.get(ctx).inAccount() != null) show()
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("notices", Context.MODE_PRIVATE)

    /** One arrived, whoever brought it and whether or not the phone lets it be seen: Ajustes says when. */
    fun arrived(ctx: Context) = prefs(ctx).edit().putLong("last", System.currentTimeMillis()).apply()

    /** When the last one arrived; 0, none since this account is in. */
    fun last(ctx: Context) = prefs(ctx).getLong("last", 0)

    /** `NoticeRules.seen`, as the phone is now. */
    fun seen(ctx: Context): String {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        return NoticeRules.seen(nm.areNotificationsEnabled(), nm.getNotificationChannel(CHANNEL)?.importance)
    }

    /** The phone's own page where they are let be seen: the app's, or the channel's when that alone is what hides them. */
    fun openSettings(ctx: Context) {
        val page = if (ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL)
        } else {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        }
        ctx.startActivity(page.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** What is said of an answer to `n`, touched with `asked` in: `whole` while that account is still in. */
    @Synchronized
    fun answered(ctx: Context, asked: String?, n: Notice, whole: () -> Unit) {
        when (NoticeRules.said(asked, Shell.get(ctx).inAccount())) {
            NoticeRules.Said.WHOLE -> whole()
            NoticeRules.Said.BARE -> show(ctx, NoticeRules.bare(n, ctx.getString(R.string.answer_signed_out)))
            NoticeRules.Said.NOTHING -> Unit
        }
    }

    /** The account left the phone: its notices leave the screen and the system's list. What is being sent goes on. */
    @Synchronized
    fun clear(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        for (n in nm.activeNotifications) if (n.notification.channelId in CHANNELS) nm.cancel(n.tag, n.id)
        prefs(ctx).edit().remove("last").apply()
    }

    /**
     * One notice as a system notification; nothing without the permission. `state`: how its answer goes, under its
     * text, in place of what was there; `buttons`: whether it can (still) be answered; `alert`: whether it sounds again;
     * `goneIn`: it leaves by itself after these milliseconds.
     */
    fun show(
        ctx: Context,
        n: Notice,
        state: String? = null,
        buttons: Boolean = true,
        alert: Boolean = true,
        goneIn: Long = 0,
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val channel = if (n.silent) SILENT else CHANNEL
        if (nm.getNotificationChannel(channel) == null) {
            val name = ctx.getString(if (n.silent) R.string.notices_silent_channel else R.string.notices_channel)
            val importance = if (n.silent) NotificationManager.IMPORTANCE_LOW else NotificationManager.IMPORTANCE_HIGH
            nm.createNotificationChannel(NotificationChannel(channel, name, importance))
        }
        // Each notice its own (`setIdentifier`): two at once would otherwise share one intent, the last one's.
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val tap = Intent(ctx, MainActivity::class.java)
            .setIdentifier(n.id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        n.screen?.let { tap.putExtra(Launcher.EXTRA_TARGET, it) }
        val open = PendingIntent.getActivity(ctx, 0, tap, flags)
        // Plain text: no spans, no links (text a model wrote is painted as text).
        val notification = Notification.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentText(state ?: n.text)
            .setStyle(Notification.BigTextStyle().bigText(if (state == null) n.text else "${n.text}\n$state"))
            .setWhen(if (n.at > 0) n.at else System.currentTimeMillis())
            .setShowWhen(true)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setOnlyAlertOnce(!alert)
        if (goneIn > 0) notification.setTimeoutAfter(goneIn)
        n.ask?.let { ask ->
            // Who asks, and whether something of it came from outside, as its card in the Bandeja says them.
            if (ask.from.isNotEmpty()) notification.setContentTitle(ask.from)
            if (ask.outside) notification.setSubText(ctx.getString(R.string.notice_outside))
            if (buttons) answers(ctx, ask).forEachIndexed { choice, label ->
                val touch = Intent(ctx, AnswerReceiver::class.java)
                    .setIdentifier(n.id)
                    .putExtra(AnswerReceiver.NOTICE, NoticeRules.json(n))
                    .putExtra(AnswerReceiver.CHOICE, choice)
                val action = Notification.Action.Builder(
                    null as Icon?,
                    label,
                    PendingIntent.getBroadcast(ctx, choice, touch, flags),
                )
                // The phone must be unlocked to answer: the system asks for it before the touch counts.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) action.setAuthenticationRequired(true)
                notification.addAction(action.build())
            }
        }
        nm.notify(n.id.hashCode(), notification.build())
    }

    fun answers(ctx: Context, ask: Ask): List<String> =
        NoticeRules.labels(ask, ctx.getString(R.string.answer_yes), ctx.getString(R.string.answer_no))
}
