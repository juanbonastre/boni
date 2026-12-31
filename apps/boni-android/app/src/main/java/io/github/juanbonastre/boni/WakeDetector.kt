package io.github.juanbonastre.boni

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Hears «Oye Boni» and nothing else (docs/conversacion.md §3.7, D-124): 65,000 numbers of our own (`res/raw/wake.bin`,
 * made by `apps/boni-android/wake`), which give one figure every 20 ms for how much the last two seconds sounded
 * like it. It cannot tell any other word. It keeps no sound: only the bands of the last moments, written over as it goes.
 */
class WakeDetector(weights: ByteArray, private val threshold: Float = THRESHOLD) {
    private val bands = WakeBands()
    private val net = WakeNet(weights)
    private val last = FloatArray(3)
    private var steps = 0

    /** Whether it was said by the end of these samples (16,000 a second). */
    fun hears(samples: ShortArray, count: Int = samples.size): Boolean {
        var heard = false
        bands.push(samples, count) { frame ->
            net.push(frame)?.let {
                last[steps++ % last.size] = 1 / (1 + exp(-it))
                if (last.sum() / last.size > threshold) heard = true
            }
        }
        return heard
    }

    /** Nothing it heard before counts any more. */
    fun forget() {
        bands.forget()
        net.forget()
        last.fill(0f)
        steps = 0
    }

    companion object {
        const val RATE = 16_000
        const val THRESHOLD = 0.95f
    }
}

/** Sound as 40 bands of pitch every 10 ms, each measured against how loud that band has lately been (PCEN). */
internal class WakeBands {
    private val window = FloatArray(WIDTH) { (0.5 - 0.5 * cos(2 * PI * it / WIDTH)).toFloat() }
    private val kept = FloatArray(WIDTH)
    private var have = 0
    private val re = FloatArray(SIZE)
    private val im = FloatArray(SIZE)
    private val smooth = FloatArray(BANDS)
    private var begun = false
    private val cosines = FloatArray(SIZE / 2) { cos(2 * PI * it / SIZE).toFloat() }
    private val sines = FloatArray(SIZE / 2) { sin(2 * PI * it / SIZE).toFloat() }
    private val mel: Array<FloatArray> = run {
        fun up(hz: Double) = 2595 * log10(1 + hz / 700)
        fun down(m: Double) = 700 * (10.0.pow(m / 2595) - 1)
        val (from, to) = up(60.0) to up(7600.0)
        val edges = DoubleArray(BANDS + 2) { down(from + (to - from) * it / (BANDS + 1)) }
        Array(BANDS) { b ->
            FloatArray(SIZE / 2 + 1) { k ->
                val hz = k * WakeDetector.RATE.toDouble() / SIZE
                minOf((hz - edges[b]) / (edges[b + 1] - edges[b]), (edges[b + 2] - hz) / (edges[b + 2] - edges[b + 1]))
                    .coerceAtLeast(0.0).toFloat()
            }
        }
    }

    fun push(samples: ShortArray, count: Int, each: (FloatArray) -> Unit) {
        for (i in 0 until count) {
            kept[have++] = samples[i] / 32768f
            if (have < WIDTH) continue
            each(frame())
            kept.copyInto(kept, 0, HOP, WIDTH)
            have = WIDTH - HOP
        }
    }

    fun forget() {
        kept.fill(0f)
        have = 0
        smooth.fill(0f)
        begun = false
    }

    private fun frame(): FloatArray {
        re.fill(0f)
        im.fill(0f)
        for (i in 0 until WIDTH) re[Integer.reverse(i) ushr (32 - BITS)] = kept[i] * window[i]
        var half = 1
        while (half < SIZE) {
            val step = SIZE / 2 / half
            for (start in 0 until SIZE step 2 * half) for (k in 0 until half) {
                // No pairs here: this runs a quarter of a million times a second, all day.
                val a = start + k
                val b = a + half
                val c = cosines[k * step]
                val s = sines[k * step]
                val x = re[b] * c + im[b] * s
                val y = im[b] * c - re[b] * s
                re[b] = re[a] - x
                im[b] = im[a] - y
                re[a] += x
                im[a] += y
            }
            half *= 2
        }
        val out = FloatArray(BANDS) { b ->
            var sum = 0f
            for (k in 0..SIZE / 2) if (mel[b][k] > 0) sum += mel[b][k] * (re[k] * re[k] + im[k] * im[k])
            smooth[b] = if (begun) smooth[b] + 0.025f * (sum - smooth[b]) else sum
            sqrt(sum / exp(0.98f * ln(1e-6f + smooth[b])) + 2) - ROOT2
        }
        begun = true
        return out
    }

    companion object {
        const val BANDS = 40
        private const val WIDTH = 400
        private const val HOP = 160
        private const val BITS = 9
        private const val SIZE = 1 shl BITS
        private val ROOT2 = sqrt(2f)
    }
}

/**
 * The network, a moment at a time: a first layer that joins the bands of 50 ms, and seven that each look further back and
 * add what they see. Its numbers come in the order they are read here, 32 bits each.
 */
internal class WakeNet(weights: ByteArray) {
    private val from = ByteBuffer.wrap(weights).order(ByteOrder.LITTLE_ENDIAN)
    private val width = from.int
    private fun floats(n: Int) = FloatArray(n) { from.float }

    /** `width` × bands × the 5 moments; then what is added. */
    private val first = floats(width * WakeBands.BANDS * SPAN)
    private val firstBias = floats(width)

    private inner class Layer(val apart: Int) {
        val deep = floats(width * SPAN)
        val deepBias = floats(width)
        val wide = floats(width * width)
        val wideBias = floats(width)
        val past = Array((SPAN - 1) * apart + 1) { FloatArray(width) }
    }
    private val layers = APART.map { Layer(it) }
    private val end = floats(width)
    private val endBias = from.float

    private val frames = Array(SPAN) { FloatArray(WakeBands.BANDS) }
    private var seen = 0
    private var step = 0

    init {
        require(!from.hasRemaining()) { "Not this network's numbers" }
    }

    fun forget() {
        frames.forEach { it.fill(0f) }
        layers.forEach { l -> l.past.forEach { it.fill(0f) } }
        seen = 0
        step = 0
    }

    /** The figure of every second moment; null for those between. */
    fun push(frame: FloatArray): Float? {
        frame.copyInto(frames[seen % SPAN])
        if (seen++ % 2 == 1) return null
        var x = FloatArray(width) { c ->
            var sum = firstBias[c]
            for (b in 0 until WakeBands.BANDS) for (t in 0 until SPAN) {
                val at = seen - SPAN + t
                if (at >= 0) sum += first[(c * WakeBands.BANDS + b) * SPAN + t] * frames[at % SPAN][b]
            }
            maxOf(0f, sum)
        }
        for (l in layers) {
            val size = l.past.size
            x.copyInto(l.past[step % size])
            val deep = FloatArray(width) { c ->
                var sum = l.deepBias[c]
                for (t in 0 until SPAN) {
                    val at = step - (SPAN - 1 - t) * l.apart
                    if (at >= 0) sum += l.deep[c * SPAN + t] * l.past[at % size][c]
                }
                sum
            }
            val before = x
            x = FloatArray(width) { c ->
                var sum = l.wideBias[c]
                for (i in 0 until width) sum += l.wide[c * width + i] * deep[i]
                before[c] + maxOf(0f, sum)
            }
        }
        step++
        var out = endBias
        for (c in 0 until width) out += end[c] * x[c]
        return out
    }

    companion object {
        private const val SPAN = 5
        private val APART = listOf(1, 1, 2, 2, 4, 4, 8)
    }
}
