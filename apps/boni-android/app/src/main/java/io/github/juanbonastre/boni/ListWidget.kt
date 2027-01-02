package io.github.juanbonastre.boni

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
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
 * One drawn with a view of his own (task 418) shows its cards, each a picture that the app's page drew (`CardRules`), and
 * its lines while there is none.
 */
class ListWidget : AppWidgetProvider() {
    /** Put there, the phone started again or the app updated: what is kept, at once, and then the server's. */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        draw(context)
        ListWorker.schedulePeriodic(context)
        ListWorker.refresh(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        draw(context) // a new size: other lines fit, and cards are drawn for it
        if (due(context, reached = true, anew = false).any { it.first == id }) ListWorker.refresh(context)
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
            for (id in ids) CardPictures.remove(context, id)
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
            // It is drawn with lines now, or it is gone or closed: nothing of its cards stays.
            for (id in ids(context)) if (viewOf(context, id) == v && wanted(context, id) == null) CardPictures.remove(context, id)
            draw(context)
        }

        // ---------- the cards of a view of his own (CardRules) ----------
        /** The app's theme, language and letters, as the cards are drawn with them. */
        private fun look(context: Context): String {
            val c = context.resources.configuration
            return "${if (WidgetCard.light(context)) "light" else "dark"} ${WidgetCard.locale(context)} ${c.fontScale} ${c.densityDpi}"
        }

        private fun wanted(context: Context, id: Int): CardRules.Of? {
            val account = Shell.get(context).inAccount() ?: return null
            val v = viewOf(context, id) ?: return null
            val (width, height) = WidgetCard.upright(context, id)
            val density = context.resources.displayMetrics.density
            return CardRules.wanted(Shell.get(context).storeRead(v.file), account, v, LocalDate.now(), look(context), width, height, density)
        }

        /** The widgets whose cards have to be drawn, and what of (`CardRules.due`). */
        fun due(context: Context, reached: Boolean, anew: Boolean): List<Pair<Int, CardRules.Of>> = synchronized(LOCK) {
            ids(context).toList().mapNotNull { id -> wanted(context, id)?.let { id to it } }
                .filter { (id, want) -> !CardRules.waits(tries[id], want, System.currentTimeMillis(), reached, anew) }
                .filter { (id, want) -> CardRules.due(CardPictures.read(context, id), want, reached, anew) }
        }

        /** The last try at each widget's cards, since the app started. */
        private val tries = HashMap<Int, CardRules.Try>()

        /**
         * What came of drawing `want` for the widget `id`: its picture, when its list is of and where its cards are (null:
         * it could not be drawn); `reached`: the server was there. A try that came late, for what the widget shows no more, is nothing.
         */
        fun pictured(context: Context, id: Int, want: CardRules.Of, reached: Boolean, picture: Bitmap?, at: Long?, cards: String?) {
            val bytes = if (at == null || cards == null) null else picture?.let(CardPictures::bytes)
            synchronized(LOCK) {
                if (wanted(context, id) != want) return
                tries[id] = CardRules.Try(want, System.currentTimeMillis(), reached)
                val ctx = WidgetCard.words(context)
                val v = viewOf(context, id)!!
                val kept = Shell.get(context).storeRead(v.file)
                val shown = ListRules.shown(kept, want.account, ZoneId.systemDefault(), LocalDate.now(), words(ctx))
                val lines = shown?.rows.orEmpty().filterIsInstance<ListRules.Row.Item>().associate { it.line.id to said(ctx, it.line) }
                val density = context.resources.displayMetrics.density
                val had = CardPictures.read(context, id)
                val mark = ListRules.mark(kept, want.account)
                val new = if (bytes == null || shown == null) null else CardRules.drawn(want, mark, at!!, shown.total, cards, density, lines::get)
                when {
                    new != null && CardRules.staysOver(had, new) -> Unit
                    new != null && CardPictures.write(context, id, new, bytes!!) -> Unit
                    !CardRules.stands(had, want) -> CardPictures.remove(context, id)
                }
                draw(context)
            }
        }

        /** The cards `id` has to show: what the kept picture says, and the picture. `kept`: of the list as it is now. */
        private class Cards(val drawn: CardRules.Drawn, picture: Bitmap, val now: Boolean) {
            /** The same piece for both ways the phone is held: the launcher is given each once. */
            private val pieces = drawn.cards.associate { it.id to Bitmap.createBitmap(picture, it.x, it.y, it.w, it.h) }

            fun of(c: CardRules.Card): Bitmap = pieces.getValue(c.id)
        }

        /** Null when it is one of lines, or there is no picture that can be shown: of an older list, it is, with that one's hour. */
        private fun cards(context: Context, id: Int): Cards? {
            val want = wanted(context, id) ?: return null
            val had = CardPictures.read(context, id)?.takeIf { it.cards.isNotEmpty() } ?: return null
            if (had.of.account != want.account || had.of.target != want.target || had.of.look != want.look) return null
            return try {
                CardPictures.picture(context, id)?.let { Cards(had, it, CardRules.stands(had, want)) }
            } catch (e: OutOfMemoryError) {
                null
            } catch (e: IllegalArgumentException) {
                null // not the picture its file says
            }
        }

        /** The account left the phone: its lists leave the home screen and the phone (A-61). Which each showed does not. */
        fun signedOut(context: Context) = synchronized(LOCK) {
            val shell = Shell.get(context)
            shell.storeNames().filter(ListRules::isFile).forEach(shell::storeRemove)
            CardPictures.clear(context)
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
                val look = Look(ctx, colours, words, account, v, shown, v?.let { missed(context, it) }, updating, cards(context, id))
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
            val cards: Cards?,
        )

        /** One of them whole. */
        private fun views(l: Look, width: Int, height: Int): RemoteViews {
            // Larger letters take the room of a narrower one.
            val room = width / l.ctx.resources.configuration.fontScale
            val instead = ListRules.instead(l.account != null, l.view != null, l.shown, l.missed, l.updating)
            val list = l.shown?.takeIf { instead == null }
            val zone = ZoneId.systemDefault()
            val density = l.ctx.resources.displayMetrics.density
            fun px(dp: Int) = (dp * density).toInt()
            val cards = l.cards?.takeIf { list != null }
            val fit = cards?.let {
                val total = if (it.now) list!!.total else it.drawn.total
                CardRules.fit(it.drawn.cards, total, px(width - 2 * CardRules.SIDE_DP), px(height - WidgetCard.HEAD_DP), px(TodayRules.MORE_DP))
            }
            // Cards of the list before say the hour of theirs, until the new ones are drawn.
            val at = if (fit != null && !cards.now) cards.drawn.at else list?.at ?: 0
            val since = list?.let { WidgetRules.since(at, System.currentTimeMillis(), zone, l.words.locale) }
            val head = WidgetCard.Head(
                title = title(l),
                hour = list?.let { since ?: TodayRules.hour(at, zone) },
                of = list?.let { since?.let { l.ctx.getString(R.string.list_of, it) } ?: l.ctx.getString(R.string.today_of, TodayRules.hour(at, zone)) },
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
            val target = l.view?.target?.takeIf { l.account != null } ?: Launcher.TODAY_WIDGET
            val open = WidgetCard.screen(l.ctx, target, "LIST_$target")
            val v = WidgetCard.views(l.ctx, l.colours, head, text, open, own(l.ctx, REFRESH))
            if (fit != null) {
                for (row in fit.rows) v.addView(R.id.today_rows, cardRow(l, row, cards))
                if (fit.left > 0) v.addView(R.id.today_rows, more(l, fit.left, open))
            } else if (list != null) {
                for (row in ListRules.rows(list, height - WidgetCard.HEAD_DP)) {
                    v.addView(
                        R.id.today_rows,
                        when (row) {
                            is ListRules.Row.Item -> line(l, row.line, room)
                            is ListRules.Row.Group -> WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_left, row.name, open)
                            ListRules.Row.Nothing ->
                                WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_none, l.ctx.getString(R.string.list_none), open)
                            is ListRules.Row.More -> more(l, row.n, open)
                        },
                    )
                }
            }
            return v
        }

        private fun more(l: Look, n: Int, open: PendingIntent) =
            WidgetCard.note(l.ctx, l.colours, R.layout.widget_today_more, l.ctx.getString(R.string.list_more, n), open)

        /** Cards side by side, each a button that opens its row. */
        private fun cardRow(l: Look, row: List<CardRules.Card>, cards: Cards) = RemoteViews(l.ctx.packageName, R.layout.widget_list_cards).apply {
            for (c in row) {
                val card = RemoteViews(l.ctx.packageName, R.layout.widget_list_card)
                card.setImageViewBitmap(R.id.list_card, cards.of(c))
                card.setContentDescription(R.id.list_card, c.said)
                card.setOnClickPendingIntent(R.id.list_card, WidgetCard.record(l.ctx, c.id))
                addView(R.id.list_cards, card)
            }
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
            setContentDescription(R.id.list_line, said(l.ctx, x))
            setOnClickPendingIntent(R.id.list_line, WidgetCard.record(l.ctx, x.id))
        }

        private fun said(ctx: Context, x: ListRules.Line): String =
            listOf(x.title, x.right, x.day, if (x.done) ctx.getString(R.string.today_done) else "").filter { it.isNotEmpty() }.joinToString(". ")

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
        if (byHand) ListWorker.again(context) else ListWorker.refresh(context)
    }
}
