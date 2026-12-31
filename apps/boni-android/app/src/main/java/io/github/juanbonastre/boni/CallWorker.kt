package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** A call that was to ring with the server out of reach: asked for again as the network is back, while it may still ring. */
class CallWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val id = inputData.getString(ID) ?: return Result.success()
        return if (Calls.prepare(applicationContext, CallPush(id, inputData.getLong(UNTIL, 0)))) Result.retry() else Result.success()
    }

    companion object {
        private const val ID = "id"
        private const val UNTIL = "until"
        internal val NETWORK = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun later(app: Context, push: CallPush) {
            val job = OneTimeWorkRequestBuilder<CallWorker>()
                .setConstraints(NETWORK)
                .setBackoffCriteria(BackoffPolicy.LINEAR, 30, TimeUnit.SECONDS)
                .setInputData(workDataOf(ID to push.id, UNTIL to push.until))
                .addTag(CallAnswerWorker.TAG)
                .build()
            WorkManager.getInstance(app).enqueueUniqueWork("boni-call-${push.id}", ExistingWorkPolicy.REPLACE, job)
        }
    }
}

/**
 * An answer given in a call with no network, sent when it is back (docs/llamadas.md §8), as it was said and with whether
 * the phone was locked. The same one twice counts once (the server), and it goes with its account when that leaves (A-61).
 */
class CallAnswerWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val id = inputData.getString(CALL) ?: return Result.success()
        val body = inputData.getString(BODY) ?: return Result.success()
        val shell = Shell.get(ctx)
        // While its session is over (also when only the server knows, a 401) it waits: signing out is what takes it away.
        val now = shell.inAccount()
        if (now != inputData.getString(ACCOUNT)) return if (now == null) Result.retry() else Result.success()
        val said = CallRules.said(shell.request("POST", "${CallRules.path(id)}/answer", body))
        if (!said.reached) return Result.retry()
        Log.i(MainActivity.TAG, "call: an answer kept, sent: ${said.body?.optBoolean("taken")}")
        return Result.success()
    }

    override fun getForegroundInfo(): ForegroundInfo = QueueWorker.sending(applicationContext, FOREGROUND_ID)

    companion object {
        internal const val TAG = "boni-call"
        private const val CALL = "call"
        private const val BODY = "body"
        private const val ACCOUNT = "account"
        private const val FOREGROUND_ID = 375

        fun keep(app: Context, id: String, body: JSONObject, account: String?) {
            val job = OneTimeWorkRequestBuilder<CallAnswerWorker>()
                .setConstraints(CallWorker.NETWORK)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setInputData(workDataOf(CALL to id, BODY to body.toString(), ACCOUNT to account))
                .addTag(TAG)
                .build()
            val name = "boni-call-$id-${body.optString("step")}-${body.optInt("i")}"
            WorkManager.getInstance(app).enqueueUniqueWork(name, ExistingWorkPolicy.KEEP, job)
        }

        fun forget(app: Context) {
            // What they carried is his words: ended, it does not stay written either.
            WorkManager.getInstance(app).run {
                cancelAllWorkByTag(TAG)
                pruneWork()
            }
        }
    }
}
