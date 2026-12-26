package io.github.juanbonastre.boni

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StrikethroughSpan
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

/**
 * The day on the home screen (task 325): what the calendars hold today and, under it, the tasks left undone, each with
 * its box. Drawn here from the last list the server said (`TodayRules.FILE`), so it is there after a restart and without
 * network, with the hour it is of; never another day's list, nor another account's. A box ticked is kept on the phone at
 * once and sent when the server can be reached (TodayWorker).
 */
class TodayWidget : AppWidgetProvider() {
    /** Put there, the phone started again or the app updated: what is kept, at once, and then the server's. */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        draw(context)
        TodayWorker.schedulePeriodic(context)
        TodayWorker.refresh(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        draw(context) // a new size: other lines fit
    }

    /** The last one was taken away: its list goes. Its ticks not, which are still to be sent. */
    override fun onDisabled(context: Context) {
        TodayWorker.cancelPeriodic(context)
        context.getSystemService(AlarmManager::class.java).cancel(midnight(context))
        synchronized(LOCK) { Shell.get(context).storeRemove(TodayRules.FILE) }
    }

    /** Why the list shown is not of now. */
    enum class Missed { OFFLINE, FAILED }

    /** The app's colours, in its theme (styles.css). */
    private class Colours(light: Boolean) {
        val background = if (light) R.drawable.widget_background_light else R.drawable.widget_background
        val text = Color.parseColor(if (light) "#1B1C20" else "#E9EAED")
        val muted = Color.parseColor(if (light) "#5F636D" else "#8B8F99")
        val accent = Color.parseColor(if (light) "#4B5CE0" else "#7B8CFF")
    }

    companion object {
        /** The list, its ticks and what is on the screen change together, and never after their account has left. */
        private val LOCK = Any()
        private const val HEAD_DP = 44 + 2 * 6
        /**
         * The least width, with the letters at their size, for the day whole; for that and why the list is not of now; and
         * for the why with the day in short.
         */
        private const val WIDE_DP = 320
        private const val WIDE_WHY_DP = 410
        private const val WHY_DP = 270
        const val TICK = "io.github.juanbonastre.boni.TODAY_TICK"
        const val REFRESH = "io.github.juanbonastre.boni.TODAY_REFRESH"
        const val MIDNIGHT = "io.github.juanbonastre.boni.TODAY_MIDNIGHT"

        fun ids(context: Context): IntArray =
            AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, TodayWidget::class.java))

        private fun prefs(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)

        private fun missed(context: Context): Missed? =
            Missed.entries.firstOrNull { it.name == prefs(context).getString("today_missed", null) }

        /** What the server answered to `account` (null: it did not), kept and drawn. False: it was of another day. */
        fun arrived(context: Context, account: String, asked: Long, answer: String?, missed: Missed?): Boolean =
            synchronized(LOCK) {
                val shell = Shell.get(context)
                if (shell.inAccount() != account || ids(context).isEmpty()) return true
                val before = shell.storeRead(TodayRules.FILE)
                val next = answer?.let { TodayRules.keep(account, LocalDate.now(), ZoneId.systemDefault(), asked, it, before) }
                if (next != null) shell.storeWrite(TodayRules.FILE, next)
                val why = missed ?: if (next == null) Missed.FAILED else null
                prefs(context).edit().putString("today_missed", why?.name).apply()
                draw(context)
                answer == null || next != null
            }

        /** A box pressed: kept on the phone before anything else, and shown so. False: it was of a list that has gone. */
        fun press(context: Context, link: String?): Boolean = synchronized(LOCK) {
            val shell = Shell.get(context)
            val account = shell.inAccount()
            val t = TodayRules.pressed(link, account)
            if (t == null || account == null) {
                draw(context)
                return false
            }
            shell.changeTicks { TodayRules.withTick(it, t, account, System.currentTimeMillis(), ZoneId.systemDefault().id) }
            draw(context)
            true
        }

        /** The server has `w`: the list kept says so too, for one that cannot be asked for now. */
        fun taken(context: Context, account: String, w: JSONObject): Unit = synchronized(LOCK) {
            val shell = Shell.get(context)
            if (shell.inAccount() != account) return
            val next = TodayRules.ticked(shell.storeRead(TodayRules.FILE), TodayRules.tickOf(w), System.currentTimeMillis())
            if (next != null) shell.storeWrite(TodayRules.FILE, next)
        }

        /** The account left the phone: its day leaves the home screen and the phone (A-61). */
        fun signedOut(context: Context) = synchronized(LOCK) {
            Shell.get(context).storeRemove(TodayRules.FILE)
            prefs(context).edit().remove("today_missed").apply()
            draw(context)
        }

        /** Every one there is, from what is kept; `updating`: it was just asked for by hand. */
        fun draw(context: Context, updating: Boolean = false) = synchronized(LOCK) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = ids(context)
            if (ids.isEmpty()) return
            val shell = Shell.get(context)
            val account = shell.inAccount()
            val settings = shell.clientSettings()
            val locale = Locale.forLanguageTag(settings.optString("language"))
            val ctx = context.createConfigurationContext(Configuration(context.resources.configuration).apply { setLocale(locale) })
            val day = LocalDate.now()
            val kept = shell.storeRead(TodayRules.FILE)
            val zone = ZoneId.systemDefault()
            val lists = TodayRules.lists(
                kept, account, day, zone, System.currentTimeMillis(), locale,
                mine = TodayRules.boxes(shell.ticks(account)),
                app = TodayRules.waiting(shell.waitingWrites()),
            )
            val look = Look(ctx, colours(context, settings.optString("theme")), day, locale, account, lists, TodayRules.since(kept, account, day, zone), missed(context), updating)
            for (id in ids) {
                val o = manager.getAppWidgetOptions(id)
                fun dp(key: String, or: Int) = o.getInt(key, 0).takeIf { it > 0 } ?: or
                // As launchers report them: upright, the least width and the most height; on its side, the other two.
                val upright = views(look, dp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250), dp(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 220))
                val onSide = views(look, dp(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250), dp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 220))
                manager.updateAppWidget(id, RemoteViews(onSide, upright))
            }
            // The next day's list is due at its start. The list says its day, so a phone asleep then shows no lie.
            context.getSystemService(AlarmManager::class.java).setWindow(
                AlarmManager.RTC, TodayRules.midnight(day, zone), 10 * 60_000L, midnight(context),
            )
        }

        private fun colours(context: Context, theme: String): Colours {
            val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            return Colours(theme == "light" || (theme == "system" && night != Configuration.UI_MODE_NIGHT_YES))
        }

        /** All that is said, whatever the size. */
        private class Look(
            val ctx: Context, val colours: Colours, val day: LocalDate, val locale: Locale, val account: String?,
            val lists: TodayRules.Lists?, val since: Long?, val missed: Missed?, val updating: Boolean,
        )

        /** One of them whole. Each part's visibility is said: a launcher puts this over the view it already has. */
        private fun views(l: Look, width: Int, height: Int): RemoteViews {
            val v = RemoteViews(l.ctx.packageName, R.layout.widget_today)
            val c = l.colours
            val lists = l.lists
            v.setInt(R.id.today_root, "setBackgroundResource", c.background)
            // Larger letters take the room of a narrower one: the day is never what is cut.
            val room = width / l.ctx.resources.configuration.fontScale
            val why = l.missed != null && room >= WHY_DP
            v.setTextViewText(R.id.today_day, TodayRules.heading(l.day, l.locale, short = room < if (why) WIDE_WHY_DP else WIDE_DP))
            v.setTextColor(R.id.today_day, c.text)
            v.setOnClickPendingIntent(R.id.today_day, opensToday(l.ctx))
            v.setOnClickPendingIntent(R.id.today_text, opensToday(l.ctx))
            v.setViewVisibility(R.id.today_refresh, if (l.account == null) View.GONE else View.VISIBLE)
            val hour = l.since?.takeIf { lists != null }?.let { TodayRules.hour(it, ZoneId.systemDefault()) }
            val reason = when (l.missed) {
                Missed.OFFLINE -> l.ctx.getString(R.string.today_offline)
                Missed.FAILED -> l.ctx.getString(R.string.today_not_updated)
                null -> null
            }
            v.setTextViewText(R.id.today_since, listOfNotNull(reason.takeIf { why && hour != null }, hour).joinToString(" · "))
            v.setTextColor(R.id.today_since, c.muted)
            // Asked for by hand: the list is still of its hour until another comes.
            v.setInt(R.id.today_refresh_icon, "setColorFilter", if (l.updating) c.accent else c.muted)
            val said = listOfNotNull(reason, hour?.let { l.ctx.getString(R.string.today_of, it) }, l.ctx.getString(if (l.updating) R.string.today_updating else R.string.today_refresh))
            v.setContentDescription(R.id.today_refresh, said.joinToString(". "))
            v.setOnClickPendingIntent(R.id.today_refresh, own(l.ctx, REFRESH, null))
            v.removeAllViews(R.id.today_rows)
            v.setViewVisibility(R.id.today_rows, if (lists == null) View.GONE else View.VISIBLE)
            v.setViewVisibility(R.id.today_text, if (lists == null) View.VISIBLE else View.GONE)
            v.setTextColor(R.id.today_text, c.muted)
            v.setTextViewText(
                R.id.today_text,
                if (lists != null) ""
                else l.ctx.getString(
                    when {
                        l.account == null -> R.string.today_signed_out
                        l.updating || l.missed == null -> R.string.widget_loading
                        l.missed == Missed.OFFLINE -> R.string.today_offline
                        else -> R.string.today_failed
                    },
                ),
            )
            if (lists != null && l.account != null) {
                for (row in TodayRules.rows(lists, height - HEAD_DP)) v.addView(R.id.today_rows, row(l, l.account, row))
            }
            return v
        }

        private fun row(l: Look, account: String, row: TodayRules.Row): RemoteViews = when (row) {
            is TodayRules.Row.Task -> line(l, account, row.line)
            TodayRules.Row.Left -> note(l, R.layout.widget_today_left, l.ctx.getString(R.string.today_left))
            TodayRules.Row.Nothing -> note(l, R.layout.widget_today_none, l.ctx.getString(R.string.today_none))
            is TodayRules.Row.More -> note(l, R.layout.widget_today_more, more(l.ctx, row))
        }

        private fun more(ctx: Context, m: TodayRules.Row.More) = listOfNotNull(
            m.today.takeIf { it > 0 }?.let { ctx.getString(R.string.today_more, it) },
            m.left.takeIf { it > 0 }?.let { ctx.getString(R.string.today_more_left, it) },
        ).joinToString(" · ")

        private fun note(l: Look, layout: Int, text: String) = RemoteViews(l.ctx.packageName, layout).apply {
            setTextViewText(R.id.today_note, text)
            setTextColor(R.id.today_note, l.colours.muted)
            setOnClickPendingIntent(R.id.today_note, opensToday(l.ctx))
        }

        private fun line(l: Look, account: String, x: TodayRules.Line) = RemoteViews(l.ctx.packageName, R.layout.widget_today_line).apply {
            val c = l.colours
            val title = x.title.ifEmpty { l.ctx.getString(R.string.today_untitled) }
            val shown = SpannableString(title).apply {
                if (x.done) setSpan(StrikethroughSpan(), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            setTextViewText(R.id.today_title, shown)
            setTextColor(R.id.today_title, if (x.done) c.muted else c.text)
            setContentDescription(R.id.today_title, if (x.done) "$title. ${l.ctx.getString(R.string.today_done)}" else title)
            setTextViewText(R.id.today_when, x.whenIs)
            setTextColor(R.id.today_when, c.muted)
            setViewVisibility(R.id.today_when, if (x.whenIs.isEmpty()) View.GONE else View.VISIBLE)
            val box = x.done || x.tick != null
            setImageViewResource(
                R.id.today_box,
                if (!box) R.drawable.ic_today_mark else if (x.done) R.drawable.ic_today_box_done else R.drawable.ic_today_box,
            )
            setInt(R.id.today_box, "setColorFilter", if (box && !x.done) c.muted else c.accent)
            setOnClickPendingIntent(R.id.today_line, opens(l.ctx, x.id))
            // With nothing to tick it is no button of its own: a press on it is one on its line.
            val t = x.tick
            if (t != null) {
                setContentDescription(R.id.today_box, l.ctx.getString(if (t.done) R.string.today_tick else R.string.today_untick, title))
                setOnClickPendingIntent(R.id.today_box, own(l.ctx, TICK, TodayRules.link(t, account)))
            }
        }

        private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        /** To this app's own receiver. */
        private fun own(context: Context, action: String, link: String?): PendingIntent {
            val intent = Intent(context, TodayReceiver::class.java).setAction(action)
            if (link != null) intent.setData(Uri.parse(link))
            return PendingIntent.getBroadcast(context, 0, intent, FLAGS)
        }

        private fun midnight(context: Context) = own(context, MIDNIGHT, null)

        private fun opensToday(context: Context): PendingIntent = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java)
                .setAction("io.github.juanbonastre.boni.TODAY")
                .putExtra(Launcher.EXTRA_TARGET, Launcher.TODAY)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            FLAGS,
        )

        /** A record, by the link other apps open it with (Links). */
        private fun opens(context: Context, id: String): PendingIntent = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("boni://note?id=$id"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            FLAGS,
        )
    }
}

/** What is pressed on the widget of the day, its midnight, and the phone's clock or zone changed by hand. */
class TodayReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            TodayWidget.TICK -> if (TodayWidget.press(context, intent.dataString)) {
                TodayWorker.send(context)
                // That one waits for the network: this one says, without it, that the list is not of now.
                TodayWorker.refresh(context, 0)
            }
            TodayWidget.REFRESH -> {
                TodayWidget.draw(context, updating = true)
                TodayWorker.refresh(context, 0)
            }
            else -> {
                TodayWidget.draw(context)
                TodayWorker.refresh(context)
            }
        }
    }
}
