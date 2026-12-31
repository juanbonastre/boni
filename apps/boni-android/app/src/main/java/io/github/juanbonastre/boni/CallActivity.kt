package io.github.juanbonastre.boni

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.media.AudioManager
import android.content.res.ColorStateList
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * What is seen of a call of Boni's (D-127), also over the lock: who calls and the name he gave it, never what is asked.
 * Before it is taken, «Contestar» and «Ahora no», which asks when to call again; then who speaks and what it says (with the
 * phone locked, only what tells nothing of his), the loudspeaker and «Colgar»; and at the end the way into Boni and, when
 * it could not go on, why. Nothing of it has to be looked at while he talks.
 */
class CallActivity : Activity() {
    private lateinit var page: LinearLayout

    /** The call this window is of: when it is over, the window says so and goes. */
    private var call: LiveCall? = null
    private var leaving = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(48), dp(24), dp(32))
        }
        volumeControlStream = AudioManager.STREAM_VOICE_CALL
        setContentView(ScrollView(this).apply {
            setBackgroundColor(BG)
            isFillViewport = true
            fitsSystemWindows = true
            addView(page, MATCH_PARENT, MATCH_PARENT)
        })
        // Asked for before the system made it again (a new text size), the touch was done already.
        if (savedInstanceState == null) touched(intent)
        follow()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        touched(intent)
        follow()
    }

    override fun onStart() {
        super.onStart()
        Calls.changed = ::draw
        draw()
    }

    override fun onStop() {
        if (Calls.changed == ::draw) Calls.changed = null
        // «Ahora no» and gone without saying when: what is asked waits, with its notice.
        if (!isChangingConfigurations && call?.at == LiveCall.At.NOT_NOW) Calls.unsaid(applicationContext)
        super.onStop()
    }

    /** The notice's own buttons: only this app can send them (the window is not exported). */
    private fun touched(intent: Intent?) {
        // One opened again from the recent apps brings its old touch.
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        when (intent.action) {
            ANSWER -> Calls.answer(applicationContext)
            NOT_NOW -> Calls.notNow(applicationContext)
            HANG_UP -> Calls.hangUp(applicationContext)
        }
    }

    private fun follow() {
        (Calls.live ?: Calls.left)?.let {
            call = it
            leaving = false
        }
        draw()
    }

    private fun draw() {
        if (isFinishing) return
        val c = call ?: return finish()
        page.removeAllViews()
        page.addView(
            ImageView(this).apply {
                setBackgroundResource(R.drawable.chat_widget_circle)
                setImageResource(R.drawable.ic_chat)
                setPadding(dp(24), dp(24), dp(24), dp(24))
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            },
            LinearLayout.LayoutParams(dp(96), dp(96)),
        )
        page.addView(text("Boni", 28f, TEXT, bold = true).apply { setPadding(0, dp(20), 0, dp(4)) })
        page.addView(text(Calls.name(this, c.asked), 18f, MUTED))
        val state = text(
            when (c.at) {
                LiveCall.At.RINGING -> getString(R.string.call_rings)
                LiveCall.At.NOT_NOW -> getString(R.string.call_when)
                LiveCall.At.TALKING -> getString(
                    when (c.does) {
                        LiveCall.Does.WAITS -> R.string.call_waits
                        LiveCall.Does.SPEAKS -> R.string.call_speaks
                        LiveCall.Does.LISTENS -> R.string.call_listens
                    },
                )
                LiveCall.At.OVER -> getString(R.string.call_over)
            },
            16f, MUTED,
        ).apply {
            setPadding(0, dp(24), 0, dp(12))
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }
        page.addView(state)
        val words = said(c)
        if (words.isNotEmpty()) page.addView(text(words, 20f, TEXT).apply { setPadding(0, 0, 0, dp(24)) })
        page.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))
        val app = applicationContext
        when (c.at) {
            LiveCall.At.RINGING -> {
                button(R.string.call_answer, main = true) { Calls.answer(app) }
                button(R.string.call_not_now) { Calls.notNow(app) }
            }
            LiveCall.At.NOT_NOW -> {
                for (at in c.asked.later) {
                    val name = when (at) {
                        "soon" -> R.string.call_soon
                        "afternoon" -> R.string.call_afternoon
                        else -> R.string.call_no
                    }
                    button(name) { Calls.chose(app, at) }
                }
                button(R.string.call_never, quiet = true) { never() }
            }
            LiveCall.At.TALKING -> {
                button(R.string.call_speaker, on = c.speaker) { c.line?.speaker(!c.speaker) }
                button(R.string.call_hang_up, main = true) { Calls.hangUp(app) }
            }
            LiveCall.At.OVER -> {
                button(R.string.call_go_on) {
                    startActivity(UnlockActivity.intent(this))
                    finish()
                }
                if (!leaving) {
                    leaving = true
                    // Put off or not taken, there is nothing to go on with.
                    page.postDelayed({ if (call === c && c.at == LiveCall.At.OVER) finish() }, if (c.why != null) Calls.EXPLAINS_MS else if (c.talked) STAYS_MS else 0)
                }
            }
        }
    }

    /** What Boni is saying, to be read where it cannot be heard; and at the end, why it could not go on. */
    private fun said(c: LiveCall): String = when (c.at) {
        LiveCall.At.TALKING ->
            if (c.words.his && getSystemService(KeyguardManager::class.java).isKeyguardLocked) "" else c.words.text
        LiveCall.At.OVER -> c.why?.let { Calls.said(this, it) }.orEmpty()
        else -> ""
    }

    /** Whoever turns it off is its owner: with the phone locked, it is unlocked first. */
    private fun never() {
        val c = call ?: return
        val lock = getSystemService(KeyguardManager::class.java)
        if (!lock.isKeyguardLocked) return turnOff(c)
        Calls.unlocks(c, begins = true)
        lock.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = turnOff(c)
            override fun onDismissCancelled() = Calls.unlocks(c, begins = false)
            override fun onDismissError() = Calls.unlocks(c, begins = false)
        })
    }

    private fun turnOff(c: LiveCall) {
        val app = applicationContext
        Calls.never(app, c) { ok ->
            Toast.makeText(app, if (ok) R.string.call_never_done else R.string.call_failed, Toast.LENGTH_LONG).show()
        }
    }

    private fun button(name: Int, main: Boolean = false, quiet: Boolean = false, on: Boolean = false, pressed: () -> Unit) {
        val shape = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            setColor(if (main) ACCENT else if (quiet) Color.TRANSPARENT else if (on) ON else SURFACE)
            if (!main && !quiet) setStroke(dp(1), if (on) ACCENT else LINE)
        }
        page.addView(
            Button(this).apply {
                text = getString(name)
                isAllCaps = false
                isSelected = on
                setTextSize(TypedValue.COMPLEX_UNIT_SP, if (quiet) 16f else 18f)
                setTextColor(if (main) BG else if (quiet) MUTED else TEXT)
                background = RippleDrawable(ColorStateList.valueOf(PRESSED), shape, null)
                stateListAnimator = null
                minHeight = dp(if (quiet) 56 else 72)
                setOnClickListener { pressed() }
            },
            LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(12) },
        )
    }

    private fun text(s: String, sp: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = s
        gravity = Gravity.CENTER
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val ANSWER = "answer"
        const val NOT_NOW = "not-now"
        const val HANG_UP = "hang-up"

        /** How long the end stays, for whoever wants to go on in Boni. */
        private const val STAYS_MS = 6_000L

        // The app's tokens, dark (docs/design-guide.md §2), as its other windows with no page (PickActivity).
        private val BG = Color.parseColor("#16171A")
        private val SURFACE = Color.parseColor("#1D1E22")
        private val LINE = Color.parseColor("#34363D")
        private val TEXT = Color.parseColor("#E9EAED")
        private val MUTED = Color.parseColor("#8B8F99")
        private val ACCENT = Color.parseColor("#7B8CFF")
        private val ON = Color.parseColor("#2A2D44")
        private val PRESSED = Color.parseColor("#33FFFFFF")

        fun intent(context: Context, action: String?): Intent =
            Intent(context, CallActivity::class.java).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
