package io.github.juanbonastre.boni

import java.text.Normalizer
import kotlin.math.max
import kotlin.math.sqrt

/**
 * What is heard in a call, with nothing of Android in it: the same rules as the conversation's in the page (`Cutter` in
 * apps/boni-web/src/core/voice.ts, and `yesOrNo`, `optionSaid` and `turnRest` in core/aloud.ts), for a phone that is
 * locked, where there is no page. CallTest holds it to samples of the page's own tests.
 */
class Cutter {
    private class Frame(val x: ShortArray, val level: Double, val voice: Boolean)

    private var rest = ShortArray(0)
    private var kept = ArrayList<Frame>()
    private var voiced = 0
    private var quiet = 0
    private var noise = FAINT / OVER_NOISE

    /** Whether any voice was heard since the start, and how long ago the last was, by what has been listened to. */
    var heard = false
        private set
    var silentMs = 0
        private set

    /** The pieces that end with what is given now, each a stretch of voice with its rests. */
    fun push(more: ShortArray, count: Int = more.size): List<ShortArray> {
        val all = rest + more.copyOf(count)
        val out = ArrayList<ShortArray>()
        var at = 0
        while (at + FRAME <= all.size) {
            frame(all.copyOfRange(at, at + FRAME))?.let(out::add)
            at += FRAME
        }
        rest = all.copyOfRange(at, all.size)
        return out
    }

    /** What was being said when it was stopped, if anything was. */
    fun end(): ShortArray? = take(kept.size)

    private fun frame(x: ShortArray): ShortArray? {
        var sum = 0.0
        for (v in x) sum += (v / 32768.0) * (v / 32768.0)
        val level = sqrt(sum / x.size)
        noise = if (level < noise) level else max(noise, FAINT / 100) * RISE
        val voice = level > max(noise * OVER_NOISE, FAINT)
        kept.add(Frame(x, level, voice))
        silentMs = if (voice) 0 else silentMs + 20
        if (voice) {
            voiced++
            quiet = 0
            if (voiced >= LEAST) heard = true
        } else {
            quiet++
        }
        if (voiced == 0) {
            if (kept.size > BEFORE) kept.removeAt(0)
            return null
        }
        if (quiet >= REST) return take(kept.size)
        if (kept.size < LONGEST) return null
        var cut = kept.size - LOOK
        for (i in cut until kept.size) if (kept[i].level < kept[cut].level) cut = i
        return take(cut)
    }

    private fun take(n: Int): ShortArray? {
        val piece = kept.subList(0, n).toList()
        kept = ArrayList(kept.subList(n, kept.size))
        voiced = kept.count { it.voice }
        quiet = 0
        if (piece.count { it.voice } < LEAST) return null
        val out = ShortArray(piece.sumOf { it.x.size })
        var at = 0
        for (f in piece) {
            f.x.copyInto(out, at)
            at += f.x.size
        }
        return out
    }

    companion object {
        const val RATE = 16_000
        private const val FRAME = RATE / 50
        private const val REST = 700 / 20
        private const val LEAST = 160 / 20
        private const val BEFORE = 300 / 20
        private const val LONGEST = 25_000 / 20
        private const val LOOK = 5_000 / 20
        private const val OVER_NOISE = 3
        private const val FAINT = 0.004
        private const val RISE = 1.005
    }
}

/** What the words heard are. */
object Heard {
    fun plain(text: String): String = Normalizer.normalize(text.lowercase(), Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "")
        .replace(Regex("[^\\p{L}\\p{N}]+"), " ")
        .trim()

    private val YES = Regex("^(si|si si|si claro|claro|vale|si por favor|yes|yes please|yeah|ok|okay)$")
    private val NO = Regex("^(no|no no|no gracias|que no|nope|no thanks|no thank you)$")

    /** A plain «sí» or «no», and nothing else said with it. */
    fun yesOrNo(heard: String): Boolean? = plain(heard).let { if (YES.matches(it)) true else if (NO.matches(it)) false else null }

    private val DENIES = Regex("^(no|nope|que no|eso no|asi no|mal|that s not|that is not|wrong)( |$)")

    /** After what it understood is read back, whether he says that it is not that: a correction begins so too. */
    fun denies(heard: String): Boolean = DENIES.containsMatchIn(plain(heard))

    private val AGREES = Regex("^(si|vale|claro|correcto|exacto|eso es|perfecto|bien|muy bien|ok|okay|yes|yeah|right|correct|exactly|that s it|good)( |$)")
    private val BUT = Regex("(^| )(no|not|pero|but)( |$)")

    /** The same, whether he says that it is: as yes is said to that, with nothing against it. */
    fun agrees(heard: String): Boolean = plain(heard).let { AGREES.containsMatchIn(it) && !BUT.containsMatchIn(it) }

    private val GO_ON = Regex("^(si )?(dime|adelante|venga|cuentame|pregunta|preguntame|go ahead|sure|go on|tell me)$")
    private val NOT_NOW = Regex("^(no )?(ahora no|ahora no puedo|no puedo|luego|mas tarde|despues|not now|later|i can t)$")

    /** Whether it is a good moment: as a plain «sí» or «no», or as one says it when a phone is taken. */
    fun goodMoment(heard: String): Boolean? = yesOrNo(heard) ?: plain(heard).let {
        if (GO_ON.matches(it)) true else if (NOT_NOW.matches(it)) false else null
    }

    private val ORDER = listOf(
        "^(la |el )?(primer[ao]?|uno|una|1)$|^(the )?first( one)?$|^one$",
        "^(la |el )?(segund[ao]|dos|2)$|^(the )?second( one)?$|^two$",
        "^(la |el )?(tercer[ao]?|tres|3)$|^(the )?third( one)?$|^three$",
        "^(la |el )?(cuart[ao]|cuatro|4)$|^(the )?fourth( one)?$|^four$",
        "^(la |el )?(quint[ao]|cinco|5)$|^(the )?fifth( one)?$|^five$",
    ).map(::Regex)

    /** Which of the options he said, by its name or its place; -1 when it is none of them, or more than one. */
    fun option(heard: String, options: List<String>): Int {
        val said = plain(heard)
        val names = options.map(::plain)
        val same = names.indexOf(said)
        if (same >= 0) return same
        val inside = names.indices.filter { names[it].isNotEmpty() && " $said ".contains(" ${names[it]} ") }
        if (inside.size == 1) return inside[0]
        val place = ORDER.indexOfFirst { it.matches(said) }
        return if (place < options.size) place else -1
    }

    /** After one of these nobody has finished: he is thinking of what comes next. */
    private val HANGING = (
        "y e o u que de del a al el la los las un una unos unas en con por para sin sobre mi tu su mis tus sus este esta " +
            "pero porque como cuando si entonces pues eh em mm " +
            "and or the an of to in on with for my your his her this that but because when if so um uh"
        ).split(" ").toSet()

    /** How long he has to be silent for what he said to be whole. */
    fun rest(said: String): Int =
        if (plain(said).split(" ").last() in HANGING || Regex("[,…]\\s*$").containsMatchIn(said)) 3_000 else 1_300
}
