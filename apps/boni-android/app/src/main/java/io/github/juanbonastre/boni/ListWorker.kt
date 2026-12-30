package io.github.juanbonastre.boni

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** The widgets of the views he saved kept true (ListWidget): asks the server for each view once, however many show it. */
class ListWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result = synchronized(RUN) {
        val ctx = applicationContext
        val shell = Shell.get(ctx)
        val account = shell.inAccount()
        if (account == null) {
            ListWidget.draw(ctx)
            return Result.success()
        }
        var reached = true
        for (v in ListWidget.views(ctx)) {
            // A newer round took its place.
            if (isStopped) break
            val asked = System.currentTimeMillis()
            // One left without an answer leaves the rest so too: each would wait for as long.
            val answer = if (reached) shell.view(account, v) else null
            reached = answer != null
            ListWidget.arrived(ctx, account, v, asked, answer)
        }
        Result.success()
    }

    companion object {
        /** One run at a time: no list is asked for before one put over a later one. */
        private val RUN = Any()
        private const val NOW = "boni-lists"
        private const val PERIODIC = "boni-lists-periodic"

        /** All again, soon (a few changes in a row ask once). Without network too: they say then that they are not of now. */
        fun refresh(context: Context, delayMs: Long = 1_500) {
            if (ListWidget.ids(context).isEmpty()) return
            val request = OneTimeWorkRequestBuilder<ListWorker>().setInitialDelay(delayMs, TimeUnit.MILLISECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request)
        }

        /** Every 30 minutes while there is one: the server tells nothing to a phone with Boni closed. */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<ListWorker>(30, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun cancelPeriodic(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        }
    }
}
