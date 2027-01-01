package io.github.juanbonastre.boni

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Draws every home-screen widget again (one at a time, on the main thread, waiting for each picture). */
class WidgetWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val main = Handler(Looper.getMainLooper())
        for (id in ChartWidget.turns(ctx)) {
            // A newer round took its place.
            if (isStopped) break
            val t = ChartWidget.begin(ctx, id) ?: continue
            val (w, h) = ChartWidget.sizePx(ctx, id)
            val latch = CountDownLatch(1)
            main.post {
                WidgetRenderer(ctx).render(t.chartId, w, h) { picture, of, _ ->
                    ChartWidget.finish(ctx, id, t, picture, of)
                    latch.countDown()
                }
            }
            latch.await(WidgetRenderer.TIME_LIMIT_MS + 5_000, TimeUnit.MILLISECONDS)
        }
        return Result.success()
    }

    companion object {
        private const val NOW = "boni-widgets"
        private const val PERIODIC = "boni-widgets-periodic"

        /** All widgets again, soon (a few changes in a row draw once), those of lines too. */
        fun refresh(context: Context, delayMs: Long = 1_500) {
            TodayWorker.refresh(context, delayMs)
            ListWorker.refresh(context, delayMs)
            if (ChartWidget.ids(context).isEmpty()) return
            val request = OneTimeWorkRequestBuilder<WidgetWorker>()
                .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request)
        }

        /**
         * Every 30 minutes while there are widgets, without network too: yesterday's picture, still there, says then
         * since when its numbers are.
         */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<WidgetWorker>(30, TimeUnit.MINUTES)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun cancelPeriodic(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        }
    }
}
