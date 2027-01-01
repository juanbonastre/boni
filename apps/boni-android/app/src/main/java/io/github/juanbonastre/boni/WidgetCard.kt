package io.github.juanbonastre.boni

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import java.util.Locale

/**
 * What the home screen's widgets made of lines share (TodayWidget, ListWidget; `widget_today.xml`): the app's colours and
 * language, the head with the hour they are of, a text in place of the lines, and what a press on them opens.
 */
internal object WidgetCard {
    /** The head and the card's own edges: what is left of the height is for the lines. */
    const val HEAD_DP = 44 + 2 * 6
    const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    /** The app's colours, in its theme (styles.css). */
    class Colours(light: Boolean) {
        val background = if (light) R.drawable.widget_background_light else R.drawable.widget_background
        val text = Color.parseColor(if (light) "#1B1C20" else "#E9EAED")
        val muted = Color.parseColor(if (light) "#5F636D" else "#8B8F99")
        val accent = Color.parseColor(if (light) "#4B5CE0" else "#7B8CFF")
    }

    fun locale(context: Context): Locale = Locale.forLanguageTag(Shell.get(context).clientSettings().optString("language"))

    /** Its texts in the app's language, which may not be the phone's. */
    fun words(context: Context): Context =
        context.createConfigurationContext(Configuration(context.resources.configuration).apply { setLocale(locale(context)) })

    fun colours(context: Context) = Colours(light(context))

    fun light(context: Context): Boolean {
        val theme = Shell.get(context).clientSettings().optString("theme")
        val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return theme == "light" || (theme == "system" && night != Configuration.UI_MODE_NIGHT_YES)
    }

    /** Puts the widget `id`, drawn by `views` (its width and height in dp) for each way the phone is held. */
    fun put(context: Context, id: Int, views: (Int, Int) -> RemoteViews) {
        val (width, height) = upright(context, id)
        val onSide = views(
            dp(context, id, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250), dp(context, id, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 220),
        )
        AppWidgetManager.getInstance(context).updateAppWidget(id, RemoteViews(onSide, views(width, height)))
    }

    /** Its width and height in dp with the phone upright, as launchers report them: the least width and the most height; on its side, the other two. */
    fun upright(context: Context, id: Int): Pair<Int, Int> =
        dp(context, id, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250) to dp(context, id, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 220)

    private fun dp(context: Context, id: Int, key: String, or: Int): Int =
        AppWidgetManager.getInstance(context).getAppWidgetOptions(id).getInt(key, 0).takeIf { it > 0 } ?: or

    /**
     * What its head says. `hour`: when what it shows is of, and `of` the same for a screen reader (null: it shows
     * nothing); `reason`: why it is not of now, written beside the hour only where it fits (`why`).
     */
    class Head(
        val title: CharSequence, val hour: String?, val of: String?, val reason: String?, val why: Boolean,
        val updating: Boolean, val signedIn: Boolean,
    )

    /**
     * The card with its head, and `text` in place of its lines (null: they are added to `today_rows`). Each part's
     * visibility is said: a launcher puts this over the view it already has.
     */
    fun views(ctx: Context, c: Colours, h: Head, text: String?, open: PendingIntent, again: PendingIntent): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_today)
        v.setInt(R.id.today_root, "setBackgroundResource", c.background)
        v.setTextViewText(R.id.today_day, h.title)
        v.setTextColor(R.id.today_day, c.text)
        v.setOnClickPendingIntent(R.id.today_day, open)
        v.setOnClickPendingIntent(R.id.today_text, open)
        v.setViewVisibility(R.id.today_refresh, if (h.signedIn) View.VISIBLE else View.GONE)
        v.setTextViewText(R.id.today_since, listOfNotNull(h.reason.takeIf { h.why && h.hour != null }, h.hour).joinToString(" · "))
        v.setTextColor(R.id.today_since, c.muted)
        // Asked for by hand: the list is still of its hour until another comes.
        v.setInt(R.id.today_refresh_icon, "setColorFilter", if (h.updating) c.accent else c.muted)
        val said = listOfNotNull(h.reason, h.of, ctx.getString(if (h.updating) R.string.today_updating else R.string.today_refresh))
        v.setContentDescription(R.id.today_refresh, said.joinToString(". "))
        v.setOnClickPendingIntent(R.id.today_refresh, again)
        v.removeAllViews(R.id.today_rows)
        v.setViewVisibility(R.id.today_rows, if (text == null) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.today_text, if (text == null) View.GONE else View.VISIBLE)
        v.setTextColor(R.id.today_text, c.muted)
        v.setTextViewText(R.id.today_text, text ?: "")
        return v
    }

    /** A line that is only a text: a heading, how many did not fit, or that there is nothing. */
    fun note(ctx: Context, c: Colours, layout: Int, text: String, open: PendingIntent) = RemoteViews(ctx.packageName, layout).apply {
        setTextViewText(R.id.today_note, text)
        setTextColor(R.id.today_note, c.muted)
        setOnClickPendingIntent(R.id.today_note, open)
    }

    private fun window(context: Context, intent: Intent): PendingIntent = PendingIntent.getActivity(
        context, 0, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), FLAGS,
    )

    /** A screen of the app (`Launcher.opens`); `action`: its own, or Android gives the intent of another one's. */
    fun screen(context: Context, target: String, action: String): PendingIntent = window(
        context, Intent(context, MainActivity::class.java).setAction("io.github.juanbonastre.boni.$action").putExtra(Launcher.EXTRA_TARGET, target),
    )

    /** An event of an external calendar, in Boni Calendar. Its id names the intent: what it carries tells none from another. */
    fun event(context: Context, id: String): PendingIntent =
        PendingIntent.getActivity(context, 0, CalendarApp.event(id).setIdentifier(id), FLAGS)

    /** A record, by the link other apps open it with (Links); `day`: which one, of an event that repeats in one record. */
    fun record(context: Context, id: String, day: String? = null): PendingIntent = window(
        context, Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse("boni://note?id=$id${day?.let { "&day=$it" } ?: ""}")),
    )
}
