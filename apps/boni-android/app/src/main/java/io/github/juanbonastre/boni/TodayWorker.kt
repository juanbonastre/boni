package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.time.LocalTime
import java.util.concurrent.TimeUnit

/**
 * The widget of the day kept true (TodayWidget): sends what was ticked on it, and then asks the server for the day. Also
 * with the app in front, whose page knows nothing of these ticks. A tick leaves the phone's list only with the server's
 * answer to it: with none, this runs again when the network is back, and what reached it already is the same twice.
 */
class TodayWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result = synchronized(RUN) {
        val ctx = applicationContext
        val shell = Shell.get(ctx)
        val account = shell.inAccount()
        if (account == null) {
            TodayWidget.draw(ctx)
            return Result.success() // its ticks wait for it to come back (Shell.login)
        }
        val left = shell.sendTicks(account, stopped = { isStopped }) {
            TodayWidget.taken(ctx, account, it)
            ListWorker.refresh(ctx) // the task may be in one of his views
        }
        if (!isStopped && TodayWidget.ids(ctx).isNotEmpty()) {
            val asked = System.currentTimeMillis()
            val r = shell.today()
            val missed = when {
                r == null -> TodayWidget.Missed.OFFLINE
                r.status != 200 -> TodayWidget.Missed.FAILED
                else -> null
            }
            // The two clocks change day some seconds apart.
            if (!TodayWidget.arrived(ctx, account, asked, r?.body?.takeIf { missed == null }, missed) && LocalTime.now() < SOON) {
                refresh(ctx, 60_000)
            }
        }
        if (!left) return Result.success()
        Log.i(MainActivity.TAG, "today: ticks left to send")
        if (inputData.getBoolean(TICKS, false)) return Result.retry()
        // Some of an account that is back, or whose job was dropped: there is always one to send them.
        send(ctx, ExistingWorkPolicy.KEEP)
        Result.success()
    }

    /** Below Android 12 an expedited job shows a notification while it sends, as the queue's (QueueWorker). */
    override fun getForegroundInfo(): ForegroundInfo = QueueWorker.sending(applicationContext, FOREGROUND_ID)

    companion object {
        /** One run at a time: no tick is sent twice at once, nor is a list asked for before one put over a later one. */
        private val RUN = Any()
        private const val NOW = "boni-today"
        private const val SENDING = "boni-today-ticks"
        private const val PERIODIC = "boni-today-periodic"
        private const val TICKS = "ticks"
        private const val FOREGROUND_ID = 325
        private val SOON = LocalTime.of(0, 10)

        /** The day again, soon (a few changes in a row ask once). Without network too: it says then it is not of now. */
        fun refresh(context: Context, delayMs: Long = 1_500) {
            val shell = Shell.get(context)
            if (TodayWidget.ids(context).isEmpty() && shell.ticks(shell.inAccount()).isEmpty()) return
            val request = OneTimeWorkRequestBuilder<TodayWorker>()
                .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request)
        }

        /** What was ticked, at once with the network, or when it is back: the job stays, also over a restart. */
        fun send(context: Context, policy: ExistingWorkPolicy = ExistingWorkPolicy.APPEND_OR_REPLACE) {
            val request = OneTimeWorkRequestBuilder<TodayWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setInputData(workDataOf(TICKS to true))
                .build()
            // Behind the one there, never in its place: that one may be sending (QueueWorker.behind).
            WorkManager.getInstance(context).enqueueUniqueWork(SENDING, policy, request)
        }

        /** Every 30 minutes while there is one: the server tells nothing to a phone with Boni closed. */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<TodayWorker>(30, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun cancelPeriodic(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        }
    }
}
