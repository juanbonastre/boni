package io.github.juanbonastre.boni

import android.content.Context
import android.graphics.Bitmap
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
        val press = pressed
        for ((id, want) in ListWidget.due(ctx, reached, anew = press != answered)) {
            if (isStopped) break
            picture(ctx, id, want, reached)
        }
        // Cut short by another round, that one answers it.
        if (!isStopped) answered = press
        Result.success()
    }

    /** The cards of a view of his own for one widget, drawn by the app's page; the widget has what it had meanwhile. */
    private fun picture(ctx: Context, id: Int, want: CardRules.Of, reached: Boolean) {
        val latch = CountDownLatch(1)
        var came: Triple<Bitmap?, Long?, String?>? = null
        Handler(Looper.getMainLooper()).post {
            WidgetRenderer(ctx).render("@${want.target}", want.width, want.height, want.look.substringBefore(" ")) { picture, at, cards ->
                came = Triple(picture, at, cards)
                latch.countDown()
            }
        }
        latch.await(WidgetRenderer.TIME_LIMIT_MS + 5_000, TimeUnit.MILLISECONDS)
        // Written to the disk here, not in the app's own thread.
        ListWidget.pictured(ctx, id, want, reached, came?.first, came?.second, came?.third)
    }

    companion object {
        /** The presses on the widgets' hour, and the last one answered: after one, cards are drawn again although their list is the same. */
        @Volatile private var pressed = 0
        @Volatile private var answered = 0

        fun again(context: Context) {
            pressed++
            refresh(context, 0)
        }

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
