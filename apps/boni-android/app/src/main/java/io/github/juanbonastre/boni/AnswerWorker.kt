package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequest
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf

/**
 * Sends the answer touched on a question's notice (AU-247, task 148), with the app's session and also with the app
 * closed, and says on the same notice how it went. Once: an answer the server did not take is never kept to go later,
 * when he may have answered elsewhere; the notice says so and has its buttons again. The server decides who answers.
 */
class AnswerWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val json = inputData.getString(AnswerReceiver.NOTICE) ?: return Result.success()
        val notice = NoticeRules.parse(json.toByteArray(Charsets.UTF_8), true) ?: return Result.success()
        val about = notice.about ?: return Result.success()
        val ask = notice.ask ?: return Result.success()
        val choice = inputData.getInt(AnswerReceiver.CHOICE, -1)
        val body = NoticeRules.answerBody(ask, choice) ?: return Result.success()
        val asked = inputData.getString(ACCOUNT)
        // Touched with another account in, or with one that is out: it goes to nobody else (A-61).
        if (NoticeRules.said(asked, Shell.get(ctx).inAccount()) != NoticeRules.Said.WHOLE) {
            Notices.answered(ctx, asked, notice) {}
            return Result.success()
        }
        val outcome = NoticeRules.outcome(Shell.get(ctx).request("POST", NoticeRules.answerPath(about), body.toString()))
        Log.i(MainActivity.TAG, "answer from a notice: $outcome")
        val state = when (outcome) {
            NoticeRules.Outcome.SENT -> ctx.getString(R.string.answer_sent, Notices.answers(ctx, ask)[choice])
            NoticeRules.Outcome.GONE -> ctx.getString(R.string.answer_gone)
            NoticeRules.Outcome.PERSONAL_ONLY -> ctx.getString(R.string.answer_personal)
            NoticeRules.Outcome.SIGNED_OUT -> ctx.getString(R.string.answer_signed_out)
            NoticeRules.Outcome.UNREACHED -> ctx.getString(R.string.answer_unreached)
            NoticeRules.Outcome.REFUSED -> ctx.getString(R.string.answer_refused)
        }
        val sent = outcome == NoticeRules.Outcome.SENT
        // One that went leaves by itself; the rest sounds.
        Notices.answered(ctx, asked, notice) {
            Notices.show(
                ctx,
                notice,
                state,
                buttons = outcome.again,
                alert = !sent,
                goneIn = if (sent) SENT_MS else 0,
            )
        }
        return Result.success()
    }

    override fun getForegroundInfo(): ForegroundInfo = QueueWorker.sending(applicationContext, FOREGROUND_ID)

    companion object {
        private const val FOREGROUND_ID = 148

        /** How long the notice stays to say that the answer went. */
        private const val SENT_MS = 8_000L

        /** Whose notice it was as it was touched (`Shell.inAccount`). */
        internal const val ACCOUNT = "account"

        internal fun request(notice: Notice, choice: Int, asked: String?): OneTimeWorkRequest = OneTimeWorkRequestBuilder<AnswerWorker>()
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .setInputData(workDataOf(AnswerReceiver.NOTICE to NoticeRules.json(notice), AnswerReceiver.CHOICE to choice, ACCOUNT to asked))
            .build()

        /** At once and with no wait for a network: without one it says so now. A second touch of the same does nothing. */
        fun send(ctx: Context, notice: Notice, choice: Int) {
            WorkManager.getInstance(ctx)
                .enqueueUniqueWork("boni-answer-${notice.id}", ExistingWorkPolicy.KEEP, request(notice, choice, Shell.get(ctx).inAccount()))
        }
    }
}
