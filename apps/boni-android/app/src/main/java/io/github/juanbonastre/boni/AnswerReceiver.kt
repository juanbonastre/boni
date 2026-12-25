package io.github.juanbonastre.boni

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * A button of a question's notice, touched (AU-247, task 148): the notice says the answer is on its way, with no
 * buttons left to touch twice, and AnswerWorker sends it. Not exported: only the notice's own intents reach it.
 */
class AnswerReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val json = intent.getStringExtra(NOTICE) ?: return
        val notice = NoticeRules.parse(json.toByteArray(Charsets.UTF_8), true) ?: return
        val ask = notice.ask ?: return
        val choice = intent.getIntExtra(CHOICE, -1)
        val label = Notices.answers(ctx, ask).getOrNull(choice) ?: return
        val locked = ctx.getSystemService(KeyguardManager::class.java).isDeviceLocked
        if (!NoticeRules.unlocked(Build.VERSION.SDK_INT, locked)) {
            Notices.of(ctx) { Notices.show(ctx, notice, ctx.getString(R.string.answer_locked), alert = false) }
            return
        }
        Notices.of(ctx) {
            Notices.show(ctx, notice, ctx.getString(R.string.answer_sending, label), buttons = false, alert = false)
        }
        AnswerWorker.send(ctx, notice, choice)
    }

    companion object {
        const val NOTICE = "notice"
        const val CHOICE = "choice"
    }
}
