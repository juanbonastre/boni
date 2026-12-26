package io.github.juanbonastre.boni

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Brings the phone's copy of the collections up to date with Boni closed (docs/datos.md DT-51), so that in the morning
 * and without network there is what changed last night: a few times a day, on a network that costs nothing and with
 * the battery not low. The page does it (`?copy=1`, offline/unseen.ts), in a WebView that is never shown, as a widget's
 * picture (WidgetRenderer). While the app is in front the page keeps its copy itself, and this one gives way.
 */
class CopyWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val shell = Shell.get(applicationContext)
        val account = shell.inAccount()
        if (!CopyRules.may(Shell.foreground, account, shell.storeRead(CopyRules.CHOICE_FILE))) return Result.success()
        val main = Handler(Looper.getMainLooper())
        val ended = CountDownLatch(1)
        var how = "cut"
        var page: UnseenPage? = null
        main.post {
            page = UnseenPage.open(applicationContext, "copy=1", { web ->
                AndroidBridge(applicationContext, web, shell, null, onCopied = {
                    how = it
                    ended.countDown()
                })
            }, gone = { ended.countDown() })
            if (page == null) ended.countDown()
        }
        val from = SystemClock.elapsedRealtime()
        while (!ended.await(LOOK_MS, TimeUnit.MILLISECONDS)) {
            val past = SystemClock.elapsedRealtime() - from
            if (CopyRules.stops(Shell.foreground, isStopped, account, shell.inAccount(), past)) break
        }
        // It writes nothing more once it is closed, and only then is this run over.
        val closed = CountDownLatch(1)
        main.post {
            page?.close()
            closed.countDown()
        }
        closed.await(5, TimeUnit.SECONDS)
        // The account left meanwhile: also what this page may have put away after its copy was taken off the phone.
        if (shell.inAccount() == null) shell.dropDatabases()
        Log.i(MainActivity.TAG, "the copy with the app closed: $how")
        // What it did not reach is brought by the next run, from where this one left it.
        return Result.success()
    }

    companion object {
        private const val NAME = "boni-copy"
        private const val LOOK_MS = 300L

        internal fun request(minutes: Long = CopyRules.EVERY_MINUTES): PeriodicWorkRequest = PeriodicWorkRequestBuilder<CopyWorker>(minutes, TimeUnit.MINUTES)
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.UNMETERED)
                    .setRequiresBatteryNotLow(true)
                    .build(),
            )
            .build()

        /** With an account in. Asked for at every start: the one there keeps its turn. */
        fun schedule(context: Context) {
            // The test copy (the debug build) does not make its phone test wait for hours.
            val test = context.resources.getBoolean(R.bool.test_copy)
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, if (test) request(15) else request())
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(NAME)
        }
    }
}

/** When the copy is brought with the app closed, apart from Android so that it is tested. */
object CopyRules {
    /** Four times a day: any night has one. */
    const val EVERY_MINUTES = 6 * 60L

    /** The system ends a job at ten minutes. */
    const val LIMIT_MS = 8 * 60_000L

    /** What he chose on this phone (offline/device.ts): `on` false, it keeps nothing. */
    const val CHOICE_FILE = "offline.json"

    /** `account`: whose session is open here, null when none is. */
    fun may(foreground: Boolean, account: String?, choice: String?): Boolean {
        if (foreground || account == null) return false
        return try {
            choice == null || JSONObject(choice).optBoolean("on", true)
        } catch (e: Exception) {
            true // broken: the page reads it the same way
        }
    }

    /** The app came to the front, the system asks for it, another account or none is in, or it has taken too long. */
    fun stops(foreground: Boolean, stopped: Boolean, account: String?, now: String?, past: Long): Boolean =
        foreground || stopped || now != account || past >= LIMIT_MS
}
