package io.github.juanbonastre.boni

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.SystemClock
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Whose turn it is in a call (`CallActivity`), at a glance: full, Boni speaks; hollow, he is listened to, and it moves with
 * the voice of whoever speaks. As it rings, Boni's bubble in its circles. With the phone's animations off it stands still.
 */
class CallOrb(context: Context) : View(context) {
    enum class Looks { RINGS, WAITS, FULL, HOLLOW, OVER }

    var looks = Looks.RINGS
        set(v) {
            if (field == v) return
            field = v
            invalidate()
        }

    /** How loud the voice is now, from 0 to 1. */
    var loud: () -> Float = { 0f }

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ACCENT }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = ACCENT
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()
    private val bubble = context.getDrawable(R.drawable.ic_chat)?.mutate()?.apply { setTint(BG) }

    private var last = 0L
    private var turn = 0.0

    /** What is drawn follows the voice, and from hollow to full, in a moment and not at once. */
    private var moved = 0f
    private var full = 0f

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
        val now = SystemClock.uptimeMillis()
        val still = !ValueAnimator.areAnimatorsEnabled()
        val dt = if (last == 0L) 0L else (now - last).coerceIn(0, 100)
        last = now
        val to = if (looks == Looks.FULL) 1f else 0f
        val voice = if (still) STILL else loud()
        if (still || dt == 0L) {
            full = to
            moved = voice
        } else {
            full += (to - full) * min(1f, dt / 120f)
            moved += (voice - moved) * min(1f, dt / 90f)
            turn += dt * (0.0008 + 0.0035 * moved)
        }
        canvas.save()
        canvas.translate(width / 2f, height / 2f)
        min(width, height).let { canvas.scale(it / SIZE, it / SIZE) }
        when (looks) {
            Looks.RINGS -> rings(canvas, if (still) 0f else sin(now * 2 * PI / 1_600).toFloat())
            Looks.OVER -> {
                line.alpha = 110
                line.strokeWidth = 5f
                canvas.drawCircle(0f, 0f, 74f, line)
            }
            // Nothing is heard: it breathes.
            Looks.WAITS -> {
                fill.alpha = 90
                canvas.drawCircle(0f, 0f, 78f + if (still) 0f else 4f * sin(now * 2 * PI / 2_400).toFloat(), fill)
            }
            else -> voice(canvas)
        }
        canvas.restore()
        if (!still && looks != Looks.OVER) postInvalidateOnAnimation()
    }

    private fun rings(canvas: Canvas, beat: Float) {
        for ((radius, alpha) in listOf(121f + 3f * beat to 18, 98f + 2f * beat to 36, 74f to 255)) {
            fill.alpha = alpha
            canvas.drawCircle(0f, 0f, radius, fill)
        }
        bubble?.setBounds(-36, -36, 36, 36)
        bubble?.draw(canvas)
    }

    private fun voice(canvas: Canvas) {
        val amount = 0.4f + 1.2f * moved
        wave(103f + 7f * moved, 7f * amount, 0.4 + turn)
        line.alpha = (115 * (1 - full)).toInt()
        line.strokeWidth = 2.5f
        canvas.drawPath(path, line)
        fill.alpha = (56 * full).toInt()
        canvas.drawPath(path, fill)
        wave(90f + 5f * moved, 4f * amount, 2.0 - turn)
        line.alpha = 255
        line.strokeWidth = 9f
        canvas.drawPath(path, line)
        fill.alpha = (255 * full).toInt()
        canvas.drawPath(path, fill)
    }

    /** A circle that waves: `deep`, how much; `at`, where its waves are. */
    private fun wave(radius: Float, deep: Float, at: Double) {
        path.rewind()
        for (i in 0 until POINTS) {
            val t = i * 2 * PI / POINTS
            val r = radius + deep * (0.55 * sin(5 * t + at) + 0.3 * sin(8 * t + at * 2) + 0.25 * sin(3 * t - at))
            val x = (r * cos(t)).toFloat()
            val y = (r * sin(t)).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
    }

    companion object {
        /** Its size, in dp, and what everything in it is measured in. */
        const val SIZE = 260f

        /** How it looks when it does not move. */
        private const val STILL = 0.5f
        private const val POINTS = 180
        private val ACCENT = Color.parseColor("#7B8CFF")
        private val BG = Color.parseColor("#16171A")
    }
}
