package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush
import java.security.SecureRandom

/**
 * Boni receives its notices by itself (D-114, task 358): it is the phone's UnifiedPush distributor for itself and for
 * Boni Calendar, in the place of the ntfy app, over one connection of its own (OwnPushService) to the server's ntfy. The
 * server offers it (`GET /api/push`); it is on when he chose it on this phone, or when no other app would bring
 * them. What it brings to an app is what the server sealed for it: Boni reads its own notices only as `BoniPushService`
 * gets them, and Boni Calendar's not at all.
 */
object OwnPush {
    private const val REGISTER = "org.unifiedpush.android.distributor.REGISTER"
    private const val UNREGISTER = "org.unifiedpush.android.distributor.UNREGISTER"
    private const val NEW_ENDPOINT = "org.unifiedpush.android.connector.NEW_ENDPOINT"
    private const val UNREGISTERED = "org.unifiedpush.android.connector.UNREGISTERED"
    private const val MESSAGE = "org.unifiedpush.android.connector.MESSAGE"
    private const val RAISE = "org.unifiedpush.android.connector.RAISE_TO_FOREGROUND"
    private const val RAISED_MS = 5_000L

    private val main = Handler(Looper.getMainLooper())
    private var vault: TokenVault? = null

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("own-push", Context.MODE_PRIVATE)

    @Synchronized
    private fun vault(ctx: Context) = vault ?: TokenVault(ctx.applicationContext, "own-push-key").also { vault = it }

    /** How it goes, for Ajustes and the fixed notification: since when, when it is not up. */
    @Volatile var state = OwnPushConnection.State.DOWN
    @Volatile var downSince = 0L

    // ---------- whether it is on ----------
    /** On now: this phone's notices come through here. */
    fun on(ctx: Context) = prefs(ctx).getBoolean("on", false)

    fun choose(ctx: Context, own: Boolean) =
        prefs(ctx).edit().putString("choice", if (own) OwnPushRules.OWN else OwnPushRules.APP).apply()

    /** Another app that would bring them (ntfy's). */
    private fun other(ctx: Context) = UnifiedPush.getDistributors(ctx).any { it != ctx.packageName }

    fun offer(ctx: Context): PushOffer? {
        val server = prefs(ctx).getString("server", null) ?: return null
        val key = vault(ctx).read() ?: return null
        return PushOffer(server, key, prefs(ctx).getStringSet("alerts", null).orEmpty().sorted())
    }

    /**
     * What the server offers now, asked for with the session; not reached, what it offered last. Never on the UI thread.
     * `keyOnly`, with Boni in the background: another key for the same place, and nothing else. What takes the addresses
     * away waits for the app to open, which asks for new ones. False when the server did not say.
     */
    fun ask(ctx: Context, keyOnly: Boolean = false): Boolean {
        val account = Shell.get(ctx).inAccount() ?: return false
        val r = Shell.get(ctx).ownPush() ?: return false
        // Its answer for now: the session is over, or something failed there.
        if (r.status == 401 || r.status >= 500) return false
        val now = if (r.status == 200) OwnPushRules.offer(r.body) else null
        if (keyOnly && (now == null || now.server != offer(ctx)?.server)) return true
        offered(ctx, account, now)
        return true
    }

    /** Kept only while `account`, which asked, is still in: its key does not come back after it left (A-61). */
    @Synchronized
    private fun offered(ctx: Context, account: String, offer: PushOffer?) {
        if (Shell.get(ctx).inAccount() != account) return
        val before = offer(ctx)
        if (offer == before) return
        vault(ctx).write(offer?.key)
        prefs(ctx).edit().putString("server", offer?.server).putStringSet("alerts", offer?.alerts?.toSet()).apply()
        // Other topics' addresses, on another server: the ones given are of no use there.
        if (offer?.server != before?.server) prefs(ctx).edit().remove("subs").remove("seen").apply()
        if (offer != null && on(ctx)) OwnPushService.again()
    }

    fun wanted(ctx: Context) =
        OwnPushRules.own(offer(ctx) != null, prefs(ctx).getString("choice", null), other(ctx))

    /** From the app's window: Boni is its own distributor from here on. Each time it opens, its address is told again. */
    fun take(activity: Activity) {
        val ctx = activity.applicationContext
        if (!on(ctx)) {
            // The app that brought them forgets this one, and the address is a new one: what that app says later of the
            // old one (it is uninstalled, or cleaned up by hand) must not end this one's.
            UnifiedPush.unregister(ctx)
            // What came while another app brought them is not news. And from here on it is Boni: another app that is
            // installed later, for something else, does not take them away.
            prefs(ctx).edit().remove("seen").putString("choice", OwnPushRules.OWN).putBoolean("on", true).commit()
        }
        listed(ctx, true)
        UnifiedPush.saveDistributor(ctx, ctx.packageName)
        UnifiedPush.register(ctx)
        OwnPushService.start(ctx)
        // Android stops the connection of an app it saves battery with: asked once, after the notices' own question.
        if (!prefs(ctx).getBoolean("battery", false) && !unlimited(ctx) && mayNotify(ctx)) {
            prefs(ctx).edit().putBoolean("battery", true).apply()
            askBattery(activity)
        }
    }

    /** Off: the phone's other app brings them again (`Notices.start` registers with it), or none does. */
    @Synchronized
    fun leave(ctx: Context) {
        if (!on(ctx)) return listed(ctx, false)
        UnifiedPush.unregister(ctx)
        prefs(ctx).edit().putBoolean("on", false).commit()
        // Boni Calendar asks another app for an address the next time it opens.
        for (s in subs(ctx)) if (s.app != ctx.packageName) tell(ctx, UNREGISTERED, s)
        prefs(ctx).edit().remove("subs").remove("seen").commit()
        listed(ctx, false)
        OwnPushService.stop(ctx)
        ctx.getSystemService(NotificationManager::class.java).cancel(OwnPushService.ID)
        state = OwnPushConnection.State.DOWN
        downSince = 0
    }

    /** The account left the phone: neither its key nor its connection stay (A-61). What he chose here does. */
    @Synchronized
    fun signedOut(ctx: Context) {
        leave(ctx)
        vault(ctx).write(null)
        prefs(ctx).edit().remove("server").remove("alerts").apply()
    }

    /** Whether the phone's apps find Boni as a distributor: only while it is one. */
    private fun listed(ctx: Context, yes: Boolean) = ctx.packageManager.setComponentEnabledSetting(
        ComponentName(ctx.packageName, DistributorReceiver::class.java.name),
        if (yes) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
        PackageManager.DONT_KILL_APP,
    )

    /** For Ajustes (`PhoneNotices` in host.ts). */
    fun said(ctx: Context, on: Boolean = on(ctx)): JSONObject = JSONObject()
        .put("offered", offer(ctx) != null)
        .put("own", on)
        .put("otherApp", other(ctx))
        .put("state", state.name.lowercase())
        .put("since", downSince)
        .put("unlimited", unlimited(ctx))
        .put("seen", Notices.seen(ctx))
        .put("last", Notices.last(ctx))

    // ---------- the phone's battery saving ----------
    private fun unlimited(ctx: Context) =
        ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)

    private fun mayNotify(ctx: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** The system's own question. The app is not in Google's shop, whose rules keep it for few. */
    @SuppressLint("BatteryLife")
    fun askBattery(ctx: Context) {
        val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.fromParts("package", ctx.packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(ask) }.onFailure { Log.w(MainActivity.TAG, "battery not asked: ${it.message}") }
    }

    // ---------- the distributor ----------
    fun subs(ctx: Context) = OwnPushRules.subs(prefs(ctx).getString("subs", null))

    /** Where to listen now; null, nowhere. */
    fun plan(ctx: Context): OwnPushConnection.Plan? {
        if (!on(ctx)) return null
        val offer = offer(ctx) ?: return null
        val topics = subs(ctx).map { it.topic } + offer.alerts
        return if (topics.isEmpty()) null else OwnPushConnection.Plan(offer, topics.distinct())
    }

    fun seen(ctx: Context) = PushSeen.of(prefs(ctx).getString("seen", null), System.currentTimeMillis() / 1000)

    fun keep(ctx: Context, seen: PushSeen) = prefs(ctx).edit().putString("seen", seen.text()).apply()

    /** `app` asks for an address, or gives it up. */
    @Synchronized
    fun asked(ctx: Context, app: String, token: String, wants: Boolean) {
        if (!on(ctx)) return
        val offer = offer(ctx) ?: return
        val before = subs(ctx)
        val random = SecureRandom()
        val after = if (!wants) OwnPushRules.unregistered(before, app, token)
        else OwnPushRules.registered(before, app, token) { OwnPushRules.topic(random::nextInt) } ?: return
        if (after != before) prefs(ctx).edit().putString("subs", OwnPushRules.text(after)).commit()
        if (wants) {
            val mine = after.first { it.token == token }
            tell(ctx, NEW_ENDPOINT, mine) { putExtra("endpoint", OwnPushRules.endpoint(offer.server, mine.topic)) }
        } else {
            before.find { it.app == app && it.token == token }?.let { tell(ctx, UNREGISTERED, it) }
        }
        if (after != before) OwnPushService.again()
    }

    private fun tell(ctx: Context, action: String, to: PushSub, more: Intent.() -> Unit = {}) =
        ctx.sendBroadcast(Intent(action).setPackage(to.app).putExtra("token", to.token).apply(more))

    /** A message as it came: to the app it is for, still sealed, or an alert of the server's machine. */
    fun deliver(ctx: Context, l: PushLine) {
        val to = subs(ctx).find { it.topic == l.topic }
        if (to == null) {
            if (l.topic in offer(ctx)?.alerts.orEmpty()) OwnPushRules.alert(l)?.let { a ->
                Notices.of(ctx) { ServerAlerts.show(ctx, a) }
            }
            return
        }
        val send = { tell(ctx, MESSAGE, to) { putExtra("bytesMessage", OwnPushRules.bytes(l)) } }
        if (to.app == ctx.packageName) send() else raised(ctx, to.app, send)
    }

    /**
     * Another app of the phone's is lent this one's place for a moment (UnifiedPush's «raise to foreground»): asleep in
     * the background, it could not reach the server to ask for what changed.
     */
    private fun raised(ctx: Context, app: String, send: () -> Unit) = main.post {
        var sent = false
        val once = {
            if (!sent) {
                sent = true
                send()
            }
        }
        val lent = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) = once()
            override fun onServiceDisconnected(name: ComponentName) = Unit
            override fun onNullBinding(name: ComponentName) = once()
        }
        val bound = runCatching {
            ctx.bindService(Intent(RAISE).setPackage(app), lent, Context.BIND_AUTO_CREATE)
        }.getOrDefault(false)
        if (!bound) once()
        main.postDelayed({
            once()
            runCatching { ctx.unbindService(lent) }
        }, RAISED_MS)
    }

    /**
     * Boni's own app and Boni Calendar ask here for an address (UnifiedPush's REGISTER and UNREGISTER). Off until Boni
     * receives its notices itself, so that no app of the phone finds it before.
     */
    class DistributorReceiver : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            if (intent.action != REGISTER && intent.action != UNREGISTER) return
            val token = intent.getStringExtra("token") ?: return
            val app = sender(intent)
            if (app == null || !OwnPushRules.answers(app, ctx.packageName)) {
                Log.w(MainActivity.TAG, "notices: an address refused to $app")
                return
            }
            asked(ctx, app, token, intent.action == REGISTER)
        }

        /** Who sent it, as the system says it: never what the message says of itself. */
        private fun sender(intent: Intent): String? {
            @Suppress("DEPRECATION")
            val creator = intent.getParcelableExtra<PendingIntent>("pi")?.creatorPackage
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) sentFromPackage ?: creator else creator
        }
    }
}
