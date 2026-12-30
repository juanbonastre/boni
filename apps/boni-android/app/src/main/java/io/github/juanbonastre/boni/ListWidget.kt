package io.github.juanbonastre.boni

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.text.SpannableString
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.StrikethroughSpan
import android.view.View
import android.widget.RemoteViews
import java.time.LocalDate
import java.time.ZoneId

/**
 * A view he saved on the home screen (task 364), as the computer's (ViewCard.tsx): its first rows, in the order its table
 * has them, each opened in Boni with a press. Chosen in ListConfigActivity. Drawn here from the last list the server said
 * of it (`ListRules`), so it is there after a restart and without network, with the hour it is of; never another account's.
 */
class ListWidget : AppWidgetProvider() {
    /** Put there, the phone started again or the app updated: what is kept, at once, and then the server's. */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        draw(context)
        ListWorker.schedulePeriodic(context)
        ListWorker.refresh(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        draw(context) // a new size: other lines fit
    }

    override fun onDeleted(context: Context, ids: IntArray) = choose(context, ids.toList(), null)

    override fun onDisabled(context: Context) {
        ListWorker.cancelPeriodic(context)
        context.getSystemService(AlarmManager::class.java).cancel(own(context, MIDNIGHT))
    }

    companion object {
        /** The lists kept and what is on the screen change together, and never after their account has left. */
        private val LOCK = Any()
        /** The least width, with the letters at their size, for why the list is not of now; and for an amount beside a day. */
        private const val WHY_DP = 320
        private const val AMOUNT_DP = 240
        const val REFRESH = "io.github.juanbonastre.boni.LIST_REFRESH"
        const val MIDNIGHT = "io.github.juanbonastre.boni.LIST_MIDNIGHT"

        fun ids(context: Context): IntArray =
            AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, ListWidget::class.java))

        private fun prefs(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)

        private fun viewOf(context: Context, id: Int) = ListRules.viewOf(prefs(context).getString("list_$id", null))

        /** Those the widgets there are show, each once. */
        fun views(context: Context): Set<ListRules.View> = ids(context).toList().mapNotNull { viewOf(context, it) }.toSet()

        private fun missedKey(v: ListRules.View) = "list_missed_${v.target}"

        private fun missed(context: Context, v: ListRules.View): ListRules.Missed? =
            ListRules.Missed.entries.firstOrNull { it.name == prefs(context).getString(missedKey(v), null) }

        /** What the widgets `ids` show from now on (null: they are gone); a list that none shows any more leaves the phone. */
        fun choose(context: Context, ids: List<Int>, v: ListRules.View?) = synchronized(LOCK) {
            val before = ids.mapNotNull { viewOf(context, it) }.toSet()
            val edit = prefs(context).edit()
            for (id in ids) if (v == null) edit.remove("list_$id") else edit.putString("list_$id", v.target)
            edit.commit()
            for (old in before - views(context)) {
                Shell.get(context).storeRemove(old.file)
                prefs(context).edit().remove(missedKey(old)).apply()
            }
        }

        /** What the server answered to `account` of `v` (null: it was not reached), kept and drawn. */
        fun arrived(context: Context, account: String, v: ListRules.View, asked: Long, answer: HttpAnswer?): Unit = synchronized(LOCK) {
            val shell = Shell.get(context)
            if (shell.inAccount() != account || v !in views(context)) return
            val (file, missed) = ListRules.settle(account, asked, answer, shell.storeRead(v.file), missed(context, v))
            if (file == null) shell.storeRemove(v.file) else shell.storeWrite(v.file, file)
            prefs(context).edit().putString(missedKey(v), missed?.name).apply()
            draw(context)
        }

        /** The account left the phone: its lists leave the home screen and the phone (A-61). Which each showed does not. */
        fun signedOut(context: Context) = synchronized(LOCK) {
            val shell = Shell.get(context)
            shell.storeNames().filter(ListRules::isFile).forEach(shell::storeRemove)
            val edit = prefs(context).edit()
            prefs(context).all.keys.filter { it.startsWith("list_missed_") }.forEach(edit::remove)
            edit.apply()
            draw(context)
        }

        /** Every one there is, from what is kept; `updating`: they were just asked for by hand. */
        fun draw(context: Context, updating: Boolean = false) = synchronized(LOCK) {
            val ids = ids(context)
            if (ids.isEmpty()) return
            val shell = Shell.get(context)
            val account = shell.inAccount()
            val ctx = WidgetCard.words(context)
            val words = words(ctx)
            val colours = WidgetCard.colours(context)
            val zone = ZoneId.systemDefault()
            val day = LocalDate.now()
            for (id in ids) {
                val v = viewOf(context, id)
                val shown = v?.let { ListRules.shown(shell.storeRead(it.file), account, zone, day, words) }
                val look = Look(ctx, colours, words, account, v, shown, v?.let { missed(context, it) }, updating)
                WidgetCard.put(context, id) { width, height -> views(look, width, height) }
            }
            // A view may go by the day («de hoy en adelante»): another list is due when it changes.
            context.getSystemService(AlarmManager::class.java).setWindow(
                AlarmManager.RTC, TodayRules.midnight(day, zone), 10 * 60_000L, own(context, MIDNIGHT),
            )
        }

        private fun words(ctx: Context) = ListRules.Words(
            locale = ctx.resources.configuration.locales[0],
            yes = ctx.getString(R.string.list_yes), no = ctx.getString(R.string.list_no),
            noValue = { ctx.getString(R.string.list_no_value, it) },
            aRecord = ctx.getString(R.string.list_a_record), untitled = ctx.getString(R.string.today_untitled),
            layouts = listOf(R.string.list_table, R.string.list_board, R.string.list_list, R.string.list_gallery).map(ctx::getString).toSet(),
        )

        /** All that is said, whatever the size. */
        private class Look(
            val ctx: Context, val colours: WidgetCard.Colours, val words: ListRules.Words, val account: String?,
            val view: ListRules.View?, val shown: ListRules.Shown?, val missed: ListRules.Missed?, val updating: Boolean,
        )

        /** One of them whole. */
        private fun views(l: Look, width: Int, height: Int): RemoteViews {
            // Larger letters take the room of a narrower one.
            val room = width / l.ctx.resources.configuration.fontScale
            val instead = ListRules.instead(l.account != null, l.view != null, l.shown, l.missed, l.updating)
            val list = l.shown?.takeIf { instead == null }
            val zone = ZoneId.systemDefault()
            val since = list?.let { WidgetRules.since(it.at, System.currentTimeMillis(), zone, l.words.locale) }
            val head = WidgetCard.Head(
                title = title(l),
                hour = list?.let { since ?: TodayRules.hour(it.at, zone) },
                of = list?.let { x -> since?.let { l.ctx.getString(R.string.list_of, it) } ?: l.ctx.getString(R.string.today_of, TodayRules.hour(x.at, zone)) },
                reason = when (l.missed) {
                    ListRules.Missed.OFFLINE -> l.ctx.getString(R.string.today_offline)
                    ListRules.Missed.FAILED -> l.ctx.getString(R.string.today_not_updated)
                    else -> null
                },
                why = room >= WHY_DP, updating = l.updating, signedIn = l.account != null && l.view != null,
            )
            val text = when (instead) {
                null -> null
                ListRules.Instead.SIGNED_OUT -> R.string.list_signed_out
                ListRules.Instead.PICK -> R.string.list_pick
                ListRules.Instead.GONE -> R.string.list_gone
                ListRules.Instead.CLOSED -> R.string.list_closed
                ListRules.Instead.LOADING -> R.string.widget_loading
                ListRules.Instead.OFFLINE -> R.string.today_offline
                ListRules.Instead.FAILED -> R.string.today_failed
            }?.let(l.ctx::getString)
            // Signed out, or with nothing chosen, the app as it opens.
            val target = l.view?.target?.takeIf { l.account != null } ?: Launcher.TODAY
            val open = WidgetCard.screen(l.ctx, target, "LIST_$target")
            val v = WidgetCard.views(l.ctx, l.colours, head, text, open, own(l.ctx, REFRESH))
            if (list != null) {
                for (row in ListRules.rows(list, height - WidgetCard.HEAD_DP)) {
                    v.addView(
                        R.id.today_rows,
                        when (row) {
                            is ListRules.Row.Item -> line(l, row.line, room)
                            is ListRules.Row.Group -> WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_left, row.name, open)
                            ListRules.Row.Nothing ->
                                WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_none, l.ctx.getString(R.string.list_none), open)
                            is ListRules.Row.More ->
                                WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_more, l.ctx.getString(R.string.list_more, row.n), open)
                        },
                    )
                }
            }
            return v
        }

        /** «Próximos pagos · Pagos», the second in `muted`: where there is no room for both, it is the first to be cut. */
        private fun title(l: Look): CharSequence {
            val s = l.shown?.takeIf { it.name.isNotEmpty() } ?: return l.ctx.getString(R.string.list_label)
            val out = SpannableStringBuilder(s.name)
            if (s.under.isNotEmpty()) out.append(" · ${s.under}", ForegroundColorSpan(l.colours.muted), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            return out
        }

        /** One row, all of it one button. A screen reader says it whole, whatever is cut. */
        private fun line(l: Look, x: ListRules.Line, room: Float) = RemoteViews(l.ctx.packageName, R.layout.widget_list_line).apply {
            val c = l.colours
            val title = SpannableString(x.title).apply {
                if (x.done) setSpan(StrikethroughSpan(), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            setTextViewText(R.id.list_title, title)
            setTextColor(R.id.list_title, if (x.done) c.muted else c.text)
            // Beside a day that would leave no room for the name, the amount goes.
            val right = x.right.takeIf { x.day.isEmpty() || room >= AMOUNT_DP } ?: ""
            for ((part, text) in listOf(R.id.list_right to right, R.id.list_day to x.day)) {
                setTextViewText(part, text)
                setTextColor(part, c.muted)
                setViewVisibility(part, if (text.isEmpty()) View.GONE else View.VISIBLE)
            }
            val said = listOf(x.title, x.right, x.day, if (x.done) l.ctx.getString(R.string.today_done) else "")
            setContentDescription(R.id.list_line, said.filter { it.isNotEmpty() }.joinToString(". "))
            setOnClickPendingIntent(R.id.list_line, WidgetCard.record(l.ctx, x.id))
        }

        /** To this app's own receiver. */
        private fun own(context: Context, action: String): PendingIntent =
            PendingIntent.getBroadcast(context, 0, Intent(context, ListReceiver::class.java).setAction(action), WidgetCard.FLAGS)
    }
}

/** The hour pressed on a widget of a view, their midnight, and the phone's clock or zone changed by hand. */
class ListReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val byHand = intent.action == ListWidget.REFRESH
        ListWidget.draw(context, updating = byHand)
        if (byHand) ListWorker.refresh(context, 0) else ListWorker.refresh(context)
    }
}
