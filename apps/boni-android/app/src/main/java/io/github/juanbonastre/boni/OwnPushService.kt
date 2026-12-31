package io.github.juanbonastre.boni

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.text.format.DateUtils
import android.util.Log

/**
 * Keeps Boni's connection to the notices server open with the app closed (D-114): a foreground service, which Android
 * shows as a fixed notification, silent here and with how it goes. It does nothing but wait: the phone wakes when
 * something comes. A change of network connects again at once; every quarter of an hour an alarm looks whether the
 * connection still says it is there, and starts the service if the system ended it.
 */
class OwnPushService : Service() {
    private lateinit var connection: OwnPushConnection
    private lateinit var seen: PushSeen
    private lateinit var awake: PowerManager.WakeLock
    private var network: Network? = null
    private var shown: String? = null
    private var ready = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.own_push_channel), NotificationManager.IMPORTANCE_LOW)
                .apply { setShowBadge(false) },
        )
        val first = notification(getString(R.string.own_push_connecting))
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(ID, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(ID, first)
            }
        } catch (e: Exception) {
            // The system does not let it now: the alarm, or Boni opened, tries again.
            Log.w(MainActivity.TAG, "notices: not in the foreground: ${e.message}")
            OwnPushWake.next(this)
            stopSelf()
            return
        }
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "boni:notices")
        awake.setReferenceCounted(false)
        seen = OwnPush.seen(this)
        // Kept from the start: what comes between now and the first message is not lost if the phone ends the app.
        OwnPush.keep(this, seen)
        connection = OwnPushConnection(::plan, seen, ::came, ::goes, SystemClock::elapsedRealtime)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networks)
        running = this
        ready = true
    }

    /** Where to listen. After a key was refused, the server is asked first whether it has another. */
    private fun plan(): OwnPushConnection.Plan? {
        if (OwnPush.state == OwnPushConnection.State.REFUSED) runCatching { OwnPush.ask(this, keyOnly = true) }
        return OwnPush.plan(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!ready || !OwnPush.on(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        OwnPushWake.next(this)
        // Well, there is nothing to stay awake for.
        if (connection.well) return START_STICKY
        // Long enough to connect: asleep, the phone would stop halfway.
        awake.acquire(CONNECT_MS)
        connection.start()
        connection.check()
        return START_STICKY
    }

    override fun onDestroy() {
        if (!ready) return super.onDestroy()
        running = null
        connection.stop()
        // What was heard last, so that the next one asks from there. Not once it was left: nothing of it stays.
        if (OwnPush.on(this)) OwnPush.keep(this, seen)
        runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networks) }
        if (awake.isHeld) awake.release()
        super.onDestroy()
    }

    private val networks = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(now: Network) {
            val before = network
            network = now
            // The first is told as the service starts, with its connection on its way.
            if (before == null) return connection.check()
            if (before == now) return
            awake.acquire(CONNECT_MS)
            connection.again()
        }

        // Back on the same one, what was open on it is of no use.
        override fun onLost(gone: Network) = connection.again()
    }

    /** One message, with the phone kept awake until it is handed on. */
    private fun came(l: PushLine) {
        awake.acquire(DELIVER_MS)
        try {
            OwnPush.deliver(this, l)
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "notices: one not handed on: ${e.message}")
        }
        if (OwnPush.on(this)) OwnPush.keep(this, seen)
    }

    private fun goes(state: OwnPushConnection.State) {
        val before = OwnPush.state
        OwnPush.state = state
        // Connected: a moment more for what was waiting, and the phone may sleep.
        if (state == OwnPushConnection.State.UP) awake.acquire(DELIVER_MS)
        if (state == OwnPushConnection.State.UP) OwnPush.downSince = 0
        else if (before == OwnPushConnection.State.UP || OwnPush.downSince == 0L) OwnPush.downSince = System.currentTimeMillis()
        if (state != before) Log.i(MainActivity.TAG, "notices: the connection is $state")
        if (!OwnPush.on(this)) return
        val down = OwnPush.downSince
        say(
            when {
                state == OwnPushConnection.State.UP -> getString(R.string.own_push_on)
                state == OwnPushConnection.State.REFUSED -> getString(R.string.own_push_refused)
                // A short cut, as on every change of network, is not worth telling.
                System.currentTimeMillis() - down < SHORT_MS -> return
                else -> getString(
                    R.string.own_push_down,
                    DateUtils.formatDateTime(
                        this,
                        down,
                        DateUtils.FORMAT_SHOW_TIME or if (DateUtils.isToday(down)) 0 else DateUtils.FORMAT_SHOW_DATE,
                    ),
                )
            },
        )
    }

    private fun say(text: String) {
        if (text == shown) return
        shown = text
        getSystemService(NotificationManager::class.java).notify(ID, notification(text))
    }

    private fun notification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this,
            ID,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setShowWhen(false)
            .build()
    }

    companion object {
        const val ID = 358
        private const val CHANNEL = "own-push"
        private const val CONNECT_MS = 20_000L
        private const val DELIVER_MS = 5_000L
        private const val SHORT_MS = 2 * 60_000L

        @Volatile private var running: OwnPushService? = null

        /** Starts it, or has it look at its connection. The system may refuse from the background: the alarm tries again. */
        fun start(ctx: Context) {
            if (!OwnPush.on(ctx)) return
            try {
                ctx.startForegroundService(Intent(ctx, OwnPushService::class.java))
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "notices: the service was not started: ${e.message}")
                OwnPushWake.next(ctx)
            }
        }

        fun stop(ctx: Context) {
            OwnPushWake.cancel(ctx)
            // One that is only starting sees that it is off and ends by itself: stopped before, Android ends the app.
            running?.stopSelf()
        }

        /** Other topics, or another server. */
        fun again() {
            val s = running ?: return
            s.connection.start()
            s.connection.again()
        }
    }
}

/** The phone started, Boni was updated, or a quarter of an hour went by: the connection is looked at. */
class OwnPushWake : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (OwnPush.on(ctx)) OwnPushService.start(ctx)
    }

    companion object {
        private const val EVERY_MS = 15 * 60_000L

        private fun alarm(ctx: Context) = PendingIntent.getBroadcast(
            ctx,
            0,
            Intent(ctx, OwnPushWake::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        /** One at a time, each asks for the next: a repeating one is put off while the phone sleeps. */
        fun next(ctx: Context) = ctx.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + EVERY_MS,
            alarm(ctx),
        )

        fun cancel(ctx: Context) = ctx.getSystemService(AlarmManager::class.java).cancel(alarm(ctx))
    }
}
