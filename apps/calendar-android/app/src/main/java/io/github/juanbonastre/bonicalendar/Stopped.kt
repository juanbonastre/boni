package io.github.juanbonastre.bonicalendar

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * What the window shows once its page has ended too many times in a row (Renderer.kt): what happens, what helps and a
 * button to open it again. Drawn by Android itself, since there is no page to draw it.
 */
object Stopped {
    fun view(ctx: Context, again: () -> Unit): View {
        fun dp(v: Int) = (v * ctx.resources.displayMetrics.density).toInt()
        fun text(id: Int, sp: Float, color: String) = TextView(ctx).apply {
            setText(id)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
            setTextColor(Color.parseColor(color))
            gravity = Gravity.CENTER
            maxWidth = dp(420)
            layoutParams = LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT)
        }
        val column = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(24), dp(24), dp(24))
        }
        column.addView(text(R.string.stopped_title, 20f, "#E9EAED").apply { setTypeface(typeface, Typeface.BOLD) })
        column.addView(text(R.string.stopped_text, 16f, "#8B8F99").apply { setPadding(0, dp(12), 0, dp(24)) })
        val button = Button(ctx).apply {
            setText(R.string.stopped_again)
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTextColor(Color.parseColor("#16171A"))
            setPadding(dp(24), 0, dp(24), 0)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#7B8CFF"))
                cornerRadius = dp(12).toFloat()
            }
            setOnClickListener { again() }
        }
        column.addView(button, LinearLayout.LayoutParams(WRAP_CONTENT, dp(48)))
        // On its side, or with large letters, it scrolls.
        return ScrollView(ctx).apply {
            isFillViewport = true
            addView(column, MATCH_PARENT, WRAP_CONTENT)
        }
    }
}
