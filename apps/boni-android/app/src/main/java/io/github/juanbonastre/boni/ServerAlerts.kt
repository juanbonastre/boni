package io.github.juanbonastre.boni

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

/**
 * What the machine of Boni's server says of itself (something is down, or is back), which comes by Boni's own
 * connection (OwnPush, D-114) without passing through Boni's server: it is how a server that is down is known of. Plain
 * text, on a channel of its own; what can wait goes on another, silent. A tap opens Boni.
 */
object ServerAlerts {
    const val CHANNEL = "server-alerts"
    const val QUIET = "server-news"

    fun show(ctx: Context, a: ServerAlert) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val (channel, name, importance) =
            if (a.quiet) Triple(QUIET, R.string.alerts_quiet_channel, NotificationManager.IMPORTANCE_LOW)
            else Triple(CHANNEL, R.string.alerts_channel, NotificationManager.IMPORTANCE_HIGH)
        nm.createNotificationChannel(NotificationChannel(channel, ctx.getString(name), importance))
        val open = PendingIntent.getActivity(
            ctx,
            0,
            Intent(ctx, MainActivity::class.java)
                .setIdentifier(a.id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val said = Notification.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(a.title.ifEmpty { ctx.getString(name) })
            .setContentText(a.text)
            .setStyle(Notification.BigTextStyle().bigText(a.text))
            .setWhen(if (a.at > 0) a.at else System.currentTimeMillis())
            .setShowWhen(true)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        nm.notify("alert-${a.id}".hashCode(), said)
    }
}
