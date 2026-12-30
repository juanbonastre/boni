package io.github.juanbonastre.boni

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * What a new widget shows (also when one that is placed is changed), chosen from a list of rows in the app's look
 * (graphite, 16 sp, 56 dp): the charts (WidgetConfigActivity) or the views he saved (ListConfigActivity).
 */
abstract class PickActivity(private val title: Int) : Activity() {
    protected var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
        private set
    private lateinit var list: LinearLayout

    /** Shows what there is to choose from, with `say` and `offer`. */
    protected abstract fun load()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(24), dp(16), dp(24))
        }
        clear()
        setContentView(ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#16171A"))
            fitsSystemWindows = true
            addView(list, MATCH_PARENT, WRAP_CONTENT)
        })
        load()
    }

    /** The title alone. */
    protected fun clear() {
        list.removeAllViews()
        list.addView(text(getString(title), 20f, Color.parseColor("#E9EAED"), bold = true).apply {
            setPadding(0, 0, 0, dp(16))
        })
    }

    /** A text in place of the rows. */
    protected fun say(text: Int) {
        clear()
        list.addView(text(getString(text), 16f, Color.parseColor("#8B8F99")).apply { setPadding(0, 0, 0, dp(16)) })
    }

    /** One more row, with its dot when it has a colour. */
    protected fun offer(name: String, colour: String?, pressed: () -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
            setPadding(dp(16), 0, dp(16), 0)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1D1E22"))
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), Color.parseColor("#25262B"))
            }
            isClickable = true
            setOnClickListener { pressed() }
        }
        if (colour != null) {
            row.addView(View(this).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(Color.parseColor(colour))
                }
                layoutParams = LinearLayout.LayoutParams(dp(12), dp(12)).apply { marginEnd = dp(14) }
            })
        }
        row.addView(text(name, 16f, Color.parseColor("#E9EAED")).apply {
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        })
        list.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = dp(8) })
    }

    /** Chosen: the widget is put. */
    protected fun picked() {
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        finish()
    }

    private fun text(s: String, sp: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = s
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
}
