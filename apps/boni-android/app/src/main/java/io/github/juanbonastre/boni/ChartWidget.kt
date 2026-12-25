package io.github.juanbonastre.boni

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.time.ZoneId

/**
 * A home-screen widget: the picture of one chart, the same card as in the app (drawn by the web page off screen,
 * WidgetRenderer). A tap opens that chart in Boni. Refreshed when the app leaves the front, when the server says
 * the data changed while it is open, after the offline queue was sent, and every 30 minutes (WidgetWorker). A try that
 * comes to nothing leaves the last good picture (WidgetRules), and with nobody in there is none (A-61).
 */
class ChartWidget : AppWidgetProvider() {
    /** The phone started again, or the app was updated: Android has none of the pictures there were. */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        synchronized(LOCK) { for (id in ids) forget(context, id) }
        WidgetWorker.schedulePeriodic(context)
        WidgetWorker.refresh(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        WidgetWorker.refresh(context) // a new size: a new picture
    }

    override fun onEnabled(context: Context) {
        WidgetWorker.schedulePeriodic(context)
    }

    override fun onDisabled(context: Context) {
        WidgetWorker.cancelPeriodic(context)
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        val edit = prefs(context).edit()
        for (id in ids) edit.remove("chart_$id").remove("of_$id")
        edit.apply()
    }

    companion object {
        fun prefs(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)

        fun chartOf(context: Context, id: Int): String? = prefs(context).getString("chart_$id", null)

        fun setChart(context: Context, id: Int, chartId: String) {
            prefs(context).edit().putString("chart_$id", chartId).apply()
        }

        /** What a widget shows and what is written of it change together, and never after its account has left. */
        private val LOCK = Any()
        private var tries = 0L
        /** The try each widget's picture is of. */
        private val shown = HashMap<Int, Long>()

        private fun forget(context: Context, id: Int) {
            prefs(context).edit().remove("of_$id").apply()
            shown.remove(id)
        }

        /** The widgets there are, the one drawn longest ago first: a round cut short by the next leaves none for ever. */
        fun turns(context: Context): List<Int> = synchronized(LOCK) { ids(context).sortedBy { shown[it] ?: 0 } }

        /** A widget about to be drawn; null, with its text said, when there is nothing to draw. */
        fun begin(context: Context, id: Int): WidgetRules.Try? = synchronized(LOCK) {
            val account = Shell.get(context).inAccount()
            val chartId = chartOf(context, id)
            if (account != null && chartId != null) {
                WidgetRules.Try(++tries, account, chartId)
            } else {
                showText(context, id, null, if (account == null) R.string.widget_signed_out else R.string.widget_pick)
                null
            }
        }

        /** What came of it: the picture, and when its numbers are from (null: none worth showing). */
        fun finish(context: Context, id: Int, t: WidgetRules.Try, picture: Bitmap?, of: Long?) = synchronized(LOCK) {
            val had = prefs(context).getLong("of_$id", 0).takeIf { it != 0L }
            val account = Shell.get(context).inAccount()
            val drawn = of.takeIf { picture != null }
            when (WidgetRules.after(t, account, chartOf(context, id), shown[id] ?: 0, drawn, had)) {
                WidgetRules.Shows.NEW -> {
                    showPicture(context, id, t.chartId, picture!!)
                    shown[id] = t.number
                    prefs(context).edit().putLong("of_$id", of!!).apply()
                }
                WidgetRules.Shows.LAST -> showSince(context, id, had!!)
                WidgetRules.Shows.TEXT -> showText(context, id, t.chartId, R.string.widget_failed)
                WidgetRules.Shows.NOTHING -> Unit
            }
        }

        /** The account left the phone: no figure of it stays on the home screen (A-61). Its choice of chart does. */
        fun signedOut(context: Context) = synchronized(LOCK) {
            for (id in ids(context)) showText(context, id, null, R.string.widget_signed_out)
        }

        fun ids(context: Context): IntArray =
            AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, ChartWidget::class.java))

        /** The widget's size in pixels (portrait: the minimum width, the maximum height, as launchers report). */
        fun sizePx(context: Context, id: Int): Pair<Int, Int> {
            val o = AppWidgetManager.getInstance(context).getAppWidgetOptions(id)
            val d = context.resources.displayMetrics.density
            val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250).coerceAtLeast(110)
            val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180).coerceAtLeast(80)
            return (w * d).toInt() to (h * d).toInt()
        }

        /** The widget with only `part` to be seen. Each is said: a launcher puts this over the view it already has. */
        private fun views(context: Context, part: Int) = RemoteViews(context.packageName, R.layout.widget_chart).apply {
            for (v in intArrayOf(R.id.widget_picture, R.id.widget_text, R.id.widget_since)) {
                setViewVisibility(v, if (v == part) View.VISIBLE else View.GONE)
            }
        }

        private fun showPicture(context: Context, id: Int, chartId: String, picture: Bitmap) {
            val views = views(context, R.id.widget_picture)
            views.setImageViewBitmap(R.id.widget_picture, picture)
            put(context, id, chartId, views)
        }

        /** A short text in place of any picture. */
        fun showText(context: Context, id: Int, chartId: String?, text: Int) = synchronized(LOCK) {
            forget(context, id)
            val views = views(context, R.id.widget_text)
            views.setTextViewText(R.id.widget_text, context.getString(text))
            // Not only out of sight: the launcher keeps the view it had, with its picture in it.
            views.setImageViewResource(R.id.widget_picture, android.R.color.transparent)
            put(context, id, chartId, views)
        }

        /** The picture it has stays, saying when its numbers are from unless they are of today. */
        private fun showSince(context: Context, id: Int, of: Long) {
            val locale = context.resources.configuration.locales[0]
            val since = WidgetRules.since(of, System.currentTimeMillis(), ZoneId.systemDefault(), locale) ?: return
            val views = RemoteViews(context.packageName, R.layout.widget_chart)
            views.setTextViewText(R.id.widget_since, context.getString(R.string.widget_since, since))
            views.setViewVisibility(R.id.widget_since, View.VISIBLE)
            AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, views)
        }

        /** Puts the whole widget; a tap opens its chart. */
        private fun put(context: Context, id: Int, chartId: String?, views: RemoteViews) {
            val intent = Intent(context, MainActivity::class.java)
                .setAction("io.github.juanbonastre.boni.WIDGET_$id")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            if (chartId != null) intent.putExtra(Launcher.EXTRA_TARGET, "chart:$chartId")
            views.setOnClickPendingIntent(
                R.id.widget_root,
                PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
            )
            AppWidgetManager.getInstance(context).updateAppWidget(id, views)
        }
    }
}
