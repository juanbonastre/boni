package io.github.juanbonastre.boni

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.media.AudioManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import kotlin.concurrent.thread
import kotlin.math.roundToInt

/**
 * What is seen of a call of Boni's (D-127), also over the lock: who calls and the name he gave it, never what is asked.
 * Before it is taken, «Contestar» and «Ahora no», which asks when to call again; then the talk as it goes, what Boni says
 * and what it hears him say, the answers that can be touched instead of said (with the phone locked, only what tells nothing
 * of his), the voice of whoever speaks (`CallWave`), the loudspeaker and «Colgar»; and at the end the way into Boni and, when it could not go on, why. Nothing of it has to be
 * looked at while he talks. Its parts stay as they are while they say the same, so that a touch is never lost.
 */
class CallActivity : Activity() {
    private lateinit var name: TextView
    private lateinit var orb: CallOrb
    private lateinit var wave: CallWave
    private lateinit var state: TextView

    /** The talk: what was asked before and what he answered, what Boni says now, and what it is hearing him say. */
    private lateinit var before: TextView
    private lateinit var answered: TextView
    private lateinit var words: TextView
    private lateinit var heard: TextView

    /** What was asked, under what went wrong. */
    private lateinit var again: TextView

    /** The answers that can be touched; the other choices, one under the other; and the round buttons, always in sight. */
    private lateinit var answers: LinearLayout
    private lateinit var rows: LinearLayout
    private lateinit var foot: LinearLayout
    private lateinit var scroll: ScrollView

    /** The voice and whose turn it is; and the room over the talk. */
    private lateinit var turn: LinearLayout
    private lateinit var room: View
    private var speaker: ImageView? = null

    /** There is room to keep the place of what is not there now. */
    private var tall = true

    /** The call this window is of: when it is over, the window says so and goes. */
    private var call: LiveCall? = null
    private var leaving = false

    /** What each group of buttons was made for. */
    private val made = HashMap<LinearLayout, Any?>()

    /** When it began to be as it is: the second of two quick touches is not for what has just come under the finger. */
    private var since = 0L
    private var was: LiveCall.At? = null

    /** Unlocked with it in front, what was kept from a locked phone is seen. */
    private val unlocked = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = draw()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        volumeControlStream = AudioManager.STREAM_VOICE_CALL
        lay()
        // Asked for before the system made it again (a new text size), the touch was done already.
        if (savedInstanceState == null) touched(intent)
        follow()
    }

    /** Turned on its side, or its size changed. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        lay()
        draw()
    }

    private fun lay() {
        made.clear()
        val screen = resources.configuration
        tall = screen.screenHeightDp >= TALL
        val lies = screen.screenWidthDp > screen.screenHeightDp
        orb = CallOrb(this).apply { minimumHeight = dp(if (tall) 96 else 64) }
        wave = CallWave(this).apply { loud = { call?.loud ?: 0f } }
        name = text(15f, MUTED).apply { setPadding(0, dp(3), 0, dp(if (tall) 18 else 8)) }
        state = text(15f, MUTED)
        before = text(16f, MUTED).apply { gravity = Gravity.START }
        answered = said(16f, MUTED)
        words = text(WORDS, TEXT).apply { setPadding(0, dp(10), 0, 0) }
        heard = said(20f, TEXT)
        again = text(16f, MUTED).apply { setPadding(0, dp(8), 0, 0) }
        answers = column()
        rows = column()
        foot = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            // Away from the answers: a slip would hang up.
            setPadding(dp(16), dp(if (lies) 4 else 16), dp(16), dp(if (tall) 24 else 8))
        }
        val page = column().apply { setPadding(dp(22), dp(if (tall) 32 else 8), dp(22), dp(if (tall) 8 else 0)) }
        val beside = column().apply { setPadding(dp(22), dp(12), 0, dp(12)) }
        // On its side there is no room for all of it, one under the other: the voice goes beside what is said.
        (if (lies) beside else page).apply {
            addView(text(20f, TEXT).apply {
                text = "Boni"
                setTypeface(typeface, Typeface.BOLD)
            })
            addView(name)
            // It gives way to the words where not all of it fits.
            addView(orb, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        // The talk grows from its foot, next to the answers and the thumb.
        page.addView(View(this).also { room = it }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        page.addView(before, MATCH_PARENT, WRAP_CONTENT)
        page.addView(answered, his(dp(8)))
        page.addView(words, MATCH_PARENT, WRAP_CONTENT)
        page.addView(again, MATCH_PARENT, WRAP_CONTENT)
        page.addView(heard, his(dp(14)))
        for (v in listOf(answers, rows)) page.addView(v, MATCH_PARENT, WRAP_CONTENT)
        val voice = column().apply {
            addView(wave, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(state, MATCH_PARENT, WRAP_CONTENT)
        }
        turn = voice
        if (lies) beside.addView(voice, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(page, MATCH_PARENT, WRAP_CONTENT)
        }
        val main = column().apply {
            addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            if (!lies) addView(voice, MATCH_PARENT, dp(if (tall) 136 else 84))
            addView(foot, MATCH_PARENT, WRAP_CONTENT)
        }
        setContentView(LinearLayout(this).apply {
            setBackgroundColor(BG)
            fitsSystemWindows = true
            if (lies) addView(beside, LinearLayout.LayoutParams(0, MATCH_PARENT, 2f))
            addView(main, LinearLayout.LayoutParams(0, MATCH_PARENT, 3f))
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        touched(intent)
        follow()
    }

    override fun onStart() {
        super.onStart()
        Calls.changed = ::draw
        registerReceiver(unlocked, IntentFilter(Intent.ACTION_USER_PRESENT))
        draw()
    }

    override fun onStop() {
        if (Calls.changed == ::draw) Calls.changed = null
        unregisterReceiver(unlocked)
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
        if (was != c.at) {
            was = c.at
            since = SystemClock.uptimeMillis()
        }
        val talks = c.at == LiveCall.At.TALKING
        val asking = c.asking?.takeIf { talks }
        val locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
        val names = asking?.names?.takeUnless { asking.hisNames && locked }.orEmpty()
        val rings = c.at == LiveCall.At.RINGING || c.at == LiveCall.At.NOT_NOW
        orb.visibility = if (rings) View.VISIBLE else View.GONE
        turn.visibility = if (rings) View.GONE else View.VISIBLE
        room.visibility = turn.visibility
        wave.looks = when {
            !talks -> CallWave.Looks.OVER
            c.does == LiveCall.Does.WAITS -> CallWave.Looks.WAITS
            c.does == LiveCall.Does.SPEAKS -> CallWave.Looks.BONI
            else -> CallWave.Looks.HIS
        }
        says(name, Calls.name(this, c.asked))
        // Read aloud in the talk, «Te escucho» would be heard by Boni as an answer.
        state.accessibilityLiveRegion = if (talks) View.ACCESSIBILITY_LIVE_REGION_NONE else View.ACCESSIBILITY_LIVE_REGION_POLITE
        says(state, if (rings) "" else getString(
            when {
                !talks -> R.string.call_over
                c.does == LiveCall.Does.WAITS -> R.string.call_waits
                c.does == LiveCall.Does.SPEAKS -> R.string.call_speaks
                else -> when (asking?.trouble) {
                    CallWhy.NOISE -> R.string.call_noise
                    CallWhy.NOT_UNDERSTOOD -> R.string.call_unclear
                    CallWhy.NO_MICROPHONE -> R.string.call_deaf
                    else -> R.string.call_listens
                }
            },
        ))
        val asked = asking?.text?.takeUnless { asking.his && locked }.orEmpty()
        val trouble = asking?.trouble?.let { wrong(it, touch = names.isNotEmpty()) }.orEmpty()
        says(words, when (c.at) {
            LiveCall.At.RINGING -> getString(R.string.call_rings)
            LiveCall.At.NOT_NOW -> getString(R.string.call_when)
            LiveCall.At.TALKING -> if (asking != null) trouble.ifEmpty { asked } else if (c.words.his && locked) "" else c.words.text
            LiveCall.At.OVER -> c.why?.let { Calls.said(this, it) } ?: took(c)
        })
        // In the talk it is read as a text, from its left; alone in the screen, in its middle.
        words.gravity = if (talks) Gravity.START else Gravity.CENTER_HORIZONTAL
        again.gravity = words.gravity
        says(again, if (trouble.isEmpty()) "" else asked)
        val past = c.past?.takeIf { talks && tall && trouble.isEmpty() && !locked && it.asked != asked }
        says(before, past?.asked.orEmpty())
        says(answered, past?.answer.orEmpty())
        // What he says is his: a locked phone does not show it.
        val saying = if (talks && !locked) c.heard else ""
        val grows = heard.text.toString() != saying
        says(heard, saying)
        // What he is saying now is what he looks at, and with it the answers.
        if (grows && saying.isNotEmpty()) scroll.post {
            val end = answers.bottom - scroll.height
            scroll.scrollTo(0, maxOf(0, if (answers.childCount > 0) minOf(end, heard.top) else end))
        }
        // While he talks Boni says them itself.
        words.accessibilityLiveRegion =
            if (talks && trouble.isEmpty()) View.ACCESSIBILITY_LIVE_REGION_NONE else View.ACCESSIBILITY_LIVE_REGION_POLITE
        // Kept while he talks, so that what is over it does not jump at each turn.
        answers.minimumHeight = if (talks && tall) dp(68) else 0
        make(answers, asking.takeIf { names.isNotEmpty() }) {
            if (asking != null) choices(asking, names)
            // Where not all of it fits, the question and its answers are what is seen.
            scroll.post {
                val end = minOf(answers.bottom - scroll.height, answers.top)
                scroll.scrollTo(0, if (answers.childCount > 0) maxOf(words.top, end) else 0)
            }
        }
        make(rows, c to c.at) { more(c) }
        make(foot, c to c.at) { round(c) }
        if (talks) loudspeaker(c.speaker)
        if (c.at == LiveCall.At.OVER && !leaving) {
            leaving = true
            // Put off or not taken, there is nothing to go on with.
            foot.postDelayed({ if (call === c && c.at == LiveCall.At.OVER) finish() }, if (c.why != null || c.trace != null) Calls.EXPLAINS_MS else if (c.talked) STAYS_MS else 0)
        }
    }

    /** At the end of a try, how long he waited for Boni each time, on average, and what for: a slow phone is told from one that does not hear. */
    private fun took(c: LiveCall): String {
        if (!c.asked.trial || c.replies.isEmpty()) return ""
        // In tenths, so that the parts shown are what the whole is.
        val of = listOf<(LiveCall.Reply) -> Long>({ it.rest }, { it.read }, { it.voice }).map { (c.replies.map(it).average() / 100).roundToInt() / 10.0 }
        return getString(R.string.call_took, of.sum(), of[0], of[1], of[2])
    }

    /** What to do when he was not heard or understood; nothing when there is nothing that he can do. */
    private fun wrong(why: CallWhy, touch: Boolean): String = when (why) {
        CallWhy.NOISE -> getString(if (touch) R.string.call_noise_touch else R.string.call_noise_say)
        CallWhy.NOT_UNDERSTOOD -> getString(if (touch) R.string.call_unclear_touch else R.string.call_unclear_say)
        CallWhy.NO_MICROPHONE -> if (touch) getString(R.string.call_deaf_touch) else ""
        else -> ""
    }

    /** Written only when it changes: the same said again would be read aloud again (TalkBack). */
    private fun says(v: TextView, s: String) {
        if (v.text.toString() != s) v.text = s
        v.visibility = if (s.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun make(group: LinearLayout, of: Any?, fill: () -> Unit) {
        if (group in made && made[group] == of) return
        made[group] = of
        group.removeAllViews()
        fill()
    }

    /** Two short ones side by side, as «Sí» and «No»; any others, one under the other. */
    private fun choices(asking: CallTalk.Asking, names: List<String>) {
        // The second of two quick touches is not for the next question, whose answers come to the same place.
        val asked = SystemClock.uptimeMillis()
        val short = names.size == 2 && names.all { it.length <= SHORT }
        val row = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(if (tall) 16 else 10), 0, 0)
        }
        if (short) answers.addView(row, MATCH_PARENT, WRAP_CONTENT)
        names.forEachIndexed { i, s ->
            val answer = pill(s) { if (SystemClock.uptimeMillis() - asked >= TWICE_MS) asking.pick(i) }.apply { minWidth = dp(96) }
            if (short) row.addView(answer, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { setMargins(dp(6), 0, dp(6), 0) })
            else answers.addView(answer, under(first = i == 0))
        }
    }

    private fun under(first: Boolean) =
        LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(if (first) 20 else 10) }

    private fun more(c: LiveCall) {
        val app = applicationContext
        val add = { v: View -> rows.addView(v, under(first = rows.childCount == 0)) }
        if (c.at == LiveCall.At.NOT_NOW) {
            for (at in c.asked.later) {
                val name = when (at) {
                    "soon" -> R.string.call_soon
                    "afternoon" -> R.string.call_afternoon
                    else -> R.string.call_no
                }
                add(pill(getString(name)) { Calls.chose(app, at) })
            }
            add(pill(getString(R.string.call_never), quiet = true) { never() })
        } else if (c.at == LiveCall.At.OVER) {
            if (c.trace != null) marks(c)
            add(pill(getString(R.string.call_go_on)) {
                startActivity(UnlockActivity.intent(this))
                finish()
            })
        }
    }

    /** How a try went, by his word: it is kept with it (CallTrials). */
    private fun marks(c: LiveCall) {
        rows.addView(text(16f, MUTED).apply { text = getString(R.string.call_trial_how) }, under(first = true))
        val row = LinearLayout(this).apply { gravity = Gravity.CENTER }
        val names = listOf(R.string.call_trial_good, R.string.call_trial_fair, R.string.call_trial_bad)
        val show = {
            for (i in 0 until row.childCount) (row.getChildAt(i) as Button).run {
                isSelected = i == c.mark
                setTextColor(if (isSelected) ACCENT else TEXT)
                background = pillBack(if (isSelected) ON else SURFACE, if (isSelected) ACCENT else LINE)
            }
        }
        names.forEachIndexed { i, name ->
            val mark = pill(getString(name)) {
                c.mark = i
                show()
                val app = applicationContext
                thread(name = "call-mark") { if (CallTrials.get(app).mark(c.asked.id, CallTrials.MARKS[i])) CallTrials.tell(app) }
            }
            mark.setPadding(dp(4), dp(10), dp(4), dp(10))
            row.addView(mark, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { setMargins(dp(4), 0, dp(4), 0) })
        }
        show()
        rows.addView(row, under(first = false))
    }

    private fun round(c: LiveCall) {
        val app = applicationContext
        if (c.at == LiveCall.At.RINGING) {
            round(R.string.call_not_now, R.drawable.ic_call_later, SURFACE, TEXT) { Calls.notNow(app) }
            round(R.string.call_answer, R.drawable.ic_call, ACCENT, BG) { Calls.answer(app) }
        } else if (c.at == LiveCall.At.TALKING) {
            speaker = round(R.string.call_speaker, R.drawable.ic_call_speaker, SURFACE, TEXT, { c.speaker }) { c.line?.speaker(!c.speaker) }
            round(R.string.call_hang_up, R.drawable.ic_call_end, BAD, BG) { Calls.hangUp(app) }
        }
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

    /** Changed where it is: the phone changes it by itself, also with a finger on «Colgar». */
    private fun loudspeaker(on: Boolean) {
        val button = speaker?.takeIf { it.tag != on } ?: return
        button.tag = on
        button.background = ripple(circle(if (on) ON else SURFACE))
        button.setColorFilter(if (on) ACCENT else TEXT)
    }

    private fun circle(color: Int) = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(color)
    }

    /** Not for the second of two quick touches: «Contestar» leaves «Colgar» in its place. */
    private fun once(pressed: () -> Unit) = View.OnClickListener { if (SystemClock.uptimeMillis() - since >= TWICE_MS) pressed() }

    private fun ripple(shape: GradientDrawable) = RippleDrawable(ColorStateList.valueOf(PRESSED), shape, null)

    private fun pillBack(color: Int, line: Int?) = ripple(GradientDrawable().apply {
        cornerRadius = dp(26).toFloat()
        setColor(color)
        if (line != null) setStroke(dp(1), line)
    })

    private fun pill(name: String, quiet: Boolean = false, pressed: () -> Unit) = Button(this).apply {
        text = name
        isAllCaps = false
        setTextSize(TypedValue.COMPLEX_UNIT_SP, if (quiet) 16f else 18f)
        setTextColor(if (quiet) MUTED else TEXT)
        background = if (quiet) pillBack(Color.TRANSPARENT, null) else pillBack(SURFACE, LINE)
        typeface = Typeface.DEFAULT
        stateListAnimator = null
        minHeight = dp(52)
        setPadding(dp(20), dp(10), dp(20), dp(10))
        setOnClickListener(once(pressed))
    }

    /** A circle with its name under it, which is touched too. */
    private fun round(name: Int, icon: Int, back: Int, front: Int, on: (() -> Boolean)? = null, pressed: () -> Unit): ImageView {
        val circle = ImageView(this).apply {
            setImageResource(icon)
            setColorFilter(front)
            scaleType = ImageView.ScaleType.CENTER
            background = ripple(circle(back))
            isDuplicateParentStateEnabled = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        foot.addView(
            column().apply {
                addView(circle, LinearLayout.LayoutParams(dp(72), dp(72)))
                addView(text(15f, SOFT).apply {
                    text = getString(name)
                    setPadding(0, dp(9), 0, 0)
                })
                accessibilityDelegate = object : View.AccessibilityDelegate() {
                    override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
                        super.onInitializeAccessibilityNodeInfo(host, info)
                        info.className = if (on == null) Button::class.java.name else Switch::class.java.name
                        info.isCheckable = on != null
                        info.isChecked = on?.invoke() == true
                    }
                }
                setOnClickListener(once(pressed))
            },
            LinearLayout.LayoutParams(dp(136), WRAP_CONTENT),
        )
        return circle
    }

    private fun column() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
    }

    private fun text(sp: Float, color: Int) = TextView(this).apply {
        gravity = Gravity.CENTER
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
    }

    /** What he says, as a message of his: at the right, in its own bubble. */
    private fun said(sp: Float, color: Int) = text(sp, color).apply {
        gravity = Gravity.START
        background = GradientDrawable().apply {
            cornerRadius = dp(18).toFloat()
            setColor(SURFACE)
        }
        setPadding(dp(14), dp(8), dp(14), dp(8))
    }

    private fun his(top: Int) = LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply {
        gravity = Gravity.END
        topMargin = top
        marginStart = dp(48)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val ANSWER = "answer"
        const val NOT_NOW = "not-now"
        const val HANG_UP = "hang-up"

        /** How long the end stays, for whoever wants to go on in Boni. */
        private const val STAYS_MS = 6_000L

        /** Two touches closer than this are one. */
        private const val TWICE_MS = 500L

        /** The letters of an answer that has another beside it. */
        private const val SHORT = 10

        /** What Boni says, in sp. */
        private const val WORDS = 24f

        /** From this height of the screen, in dp. */
        private const val TALL = 600

        // The app's tokens, dark (docs/design-guide.md §2), as its other windows with no page (PickActivity).
        private val BG = Color.parseColor("#16171A")
        private val SURFACE = Color.parseColor("#232429")
        private val LINE = Color.parseColor("#34363D")
        private val TEXT = Color.parseColor("#E9EAED")
        private val SOFT = Color.parseColor("#C2C5CC")
        private val MUTED = Color.parseColor("#8B8F99")
        private val ACCENT = Color.parseColor("#7B8CFF")
        private val BAD = Color.parseColor("#FF6B6B")
        private val ON = Color.parseColor("#2A2D44")
        private val PRESSED = Color.parseColor("#33FFFFFF")

        fun intent(context: Context, action: String?): Intent =
            Intent(context, CallActivity::class.java).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
