package io.github.juanbonastre.boni

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.SystemClock
import android.view.View
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sin

/** Who calls, as it rings (`CallActivity`): Boni's bubble in its circles. With the phone's animations off it stands still. */
class CallOrb(context: Context) : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val disc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(0f, -74f, 0f, 74f, CallWave.LIGHT, CallWave.ACCENT, Shader.TileMode.CLAMP)
    }
    private val bubble = context.getDrawable(R.drawable.ic_chat)?.mutate()?.apply { setTint(CallWave.BG) }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    /** As much as it is given, up to its own size: what is left over stays under the words. */
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val most = (SIZE * resources.displayMetrics.density).toInt()
        val given = MeasureSpec.getSize(heightMeasureSpec)
        val height = if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED) minimumHeight else min(given, most)
        setMeasuredDimension(getDefaultSize(most, widthMeasureSpec), height)
    }

    override fun onDraw(canvas: Canvas) {
        val still = !ValueAnimator.areAnimatorsEnabled()
        canvas.save()
        canvas.translate(width / 2f, height / 2f)
        min(width, height).let { canvas.scale(it / SIZE, it / SIZE) }
        // Each circle leaves the disc and fades on its way out, one after the other.
        val at = if (still) 0f else SystemClock.uptimeMillis() % LASTS_MS / LASTS_MS.toFloat()
        for (i in 0 until CIRCLES) {
            val out = (at + i / CIRCLES.toFloat()) % 1f
            fill.color = CallWave.ACCENT
            fill.alpha = ((if (still) 1 - i / 4f else 1 - out) * 46).toInt()
            canvas.drawCircle(0f, 0f, 74f + (SIZE / 2 - 76f) * out, fill)
        }
        canvas.drawCircle(0f, 0f, 74f, disc)
        bubble?.setBounds(-34, -34, 34, 34)
        bubble?.draw(canvas)
        canvas.restore()
        if (!still) postInvalidateOnAnimation()
    }

    private companion object {
        /** Its size, in dp, and what everything in it is measured in. */
        const val SIZE = 260f
        const val CIRCLES = 3
        const val LASTS_MS = 3_000L
    }
}

/**
 * The voice in a call, and whose it is: Boni's, in the accent and over a glow of it; his, in white, so that he sees that he
 * is heard. The last moments of it go out from the middle to both sides. In silence it is a row of dots, which run while
 * something is being done. With the phone's animations off it stands still.
 */
class CallWave(context: Context) : View(context) {
    enum class Looks { WAITS, BONI, HIS, OVER }

    var looks = Looks.WAITS
        set(v) {
            if (field == v) return
            field = v
            if (v == Looks.OVER) {
                // Drawn once and no more: nothing of the last voice stays.
                levels.fill(0f)
                shine = 0f
            }
            invalidate()
        }

    /** How loud the voice is now, from 0 to 1. */
    var loud: () -> Float = { 0f }

    private val bar = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG)
    private val dp = resources.displayMetrics.density

    /** The last moments of the voice, the newest first. */
    private val levels = FloatArray(BARS)
    private var next = 0L
    private var shine = 0f

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
        glow.shader = RadialGradient(
            0f, 0f, 1f, intArrayOf(ACCENT, ACCENT and 0x00FFFFFF or 0x59000000, ACCENT and 0x00FFFFFF), floatArrayOf(0f, 0.45f, 1f),
            Shader.TileMode.CLAMP,
        )
    }

    override fun onDraw(canvas: Canvas) {
        val now = SystemClock.uptimeMillis()
        val still = !ValueAnimator.areAnimatorsEnabled()
        val voice = looks == Looks.BONI || looks == Looks.HIS
        if (still) {
            for (i in levels.indices) levels[i] = if (voice) STILL * (1 - i / BARS.toFloat()) else 0f
        } else {
            if (now - next > 200) next = now
            while (next <= now) {
                levels.copyInto(levels, 1, 0, BARS - 1)
                // What is faint is a room, not a voice.
                levels[0] = if (voice) ((loud() - 0.12f) / 0.88f).coerceIn(0f, 1f) else 0f
                next += EACH_MS
            }
        }
        shine += ((if (looks == Looks.BONI) 0.35f + 0.65f * levels[0] else 0f) - shine) * if (still) 1f else 0.12f
        canvas.save()
        canvas.translate(width / 2f, height / 2f)
        if (shine > 0.01f) {
            canvas.save()
            canvas.scale(min(width * 0.52f, 210 * dp), height * 0.5f)
            glow.alpha = (110 * shine).toInt()
            canvas.drawCircle(0f, 0f, 1f, glow)
            canvas.restore()
        }
        val step = min(STEP * dp, width / (2f * BARS + 1))
        bar.strokeWidth = step * 0.5f
        val tall = height * 0.72f
        for (i in -(BARS - 1)..BARS - 1) {
            val far = abs(i) / BARS.toFloat()
            // The voice as it was a moment before, lower the farther it goes.
            val high = tall / 2 * levels[abs(i)] * (1 - far * far) * (0.72f + 0.28f * sin(i * 2.4f))
            val runs = if (looks == Looks.WAITS && !still) (0.5f + 0.5f * sin(now / 260.0 - i * 0.55).toFloat()) else 0.5f
            bar.color = when (looks) {
                Looks.HIS -> HIS
                Looks.OVER -> QUIET
                else -> if (looks == Looks.BONI && high > tall * 0.12f) LIGHT else ACCENT
            }
            bar.alpha = ((1 - 0.75f * far) * if (looks == Looks.WAITS) 80 + 175 * runs else 255f).toInt()
            canvas.drawLine(i * step, -high, i * step, high + 0.01f, bar)
        }
        canvas.restore()
        if (!still && looks != Looks.OVER) postInvalidateOnAnimation()
    }

    companion object {
        /** From the middle to one side, the middle one included; how far apart, in dp; and how long each is a moment of. */
        private const val BARS = 18
        private const val STEP = 8f
        private const val EACH_MS = 45L

        /** How it looks when it does not move. */
        private const val STILL = 0.5f
        private val HIS = Color.parseColor("#E9EAED")
        private val QUIET = Color.parseColor("#34363D")
        val ACCENT = Color.parseColor("#7B8CFF")
        val LIGHT = Color.parseColor("#A9B4FF")
        val BG = Color.parseColor("#16171A")
    }
}
