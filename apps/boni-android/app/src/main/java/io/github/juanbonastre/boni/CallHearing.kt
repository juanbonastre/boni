package io.github.juanbonastre.boni

import java.text.Normalizer
import java.util.concurrent.Future
import kotlin.math.log10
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

    /** How much voice there was in all, or what sounded as one. */
    var voiceMs = 0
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

    /** What is being said now, with no end to it yet, and it goes on; null when nothing is. */
    fun now(): ShortArray? = if (voiced >= LEAST) joined(kept) else null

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
            voiceMs += 20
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
        return if (piece.count { it.voice } < LEAST) null else joined(piece)
    }

    private fun joined(piece: List<Frame>): ShortArray {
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

/**
 * When what he says is whole. In a quiet place, when he rests. Where there is noise there is no rest to hear, and it would
 * go on listening for as long as it can: there the words tell it, read again and again while they come. It ends when no
 * more of them come, or when the noise had none. Times are of what has been listened to, in ms.
 */
class Turn(private val waitMs: Long, private val longestMs: Long) {
    /** With noise, how much longer than a rest no new word has to come: in his own words, he may draw one out. */
    private val steadyMs = if (longestMs > CallTalk.SHORT_MS) 2_000L else 700L

    /** Something kept sounding with no word in it, or after his last one. */
    var noisy = false
        private set

    /** What he said, as last read. */
    var text = ""
        private set

    /** It ended because there was no more to come, and `text` is the whole of it. */
    var whole = false
        private set

    private var words = ""
    private var since = 0L
    private var read = 0L

    /** The words so far, of what had been listened to at `at`. */
    fun words(text: String, at: Long) {
        val now = Heard.plain(text)
        if (now != words) {
            words = now
            since = at
        }
        read = at
        this.text = text
    }

    /** Whether to stop listening, at `at`. `all`: what was heard is read whole, with nothing on its way. */
    fun over(at: Long, cutter: Cutter, all: Boolean): Boolean {
        val rest = Heard.rest(text)
        val rested = all && cutter.silentMs >= rest
        whole = when {
            !cutter.heard -> at >= waitMs
            // A noise that was no word: he has still to begin.
            rested -> words.isNotEmpty() || at >= waitMs
            words.isEmpty() -> read >= waitMs + AGAIN_MS
            else -> read - since >= rest + steadyMs
        }
        val over = whole || at >= longestMs
        if (over) noisy = if (words.isEmpty()) read > 0 && cutter.voiceMs >= NOISE_MS else whole && !rested
        return over
    }

    companion object {
        /** From one reading of what is being said to the next. */
        const val AGAIN_MS = 1_200L

        /** A knock is no noise that keeps anyone from being heard. */
        private const val NOISE_MS = 2_000
    }
}

/** One listening: the sound goes in, `read` makes words of a piece of it in its own time, and it says when he is done. */
class Listening(waitMs: Long, longestMs: Long, private val read: (ShortArray) -> Future<String>) {
    private val cutter = Cutter()
    private val turn = Turn(waitMs, longestMs)
    private val heard = ArrayList<Future<String>>()

    /** What is being said, read before it ends, and up to when: with noise, it may never end by itself. */
    private var early: Future<String>? = null
    private var earlyAt = 0L
    private var samples = 0L

    val ms get() = samples * 1000 / Cutter.RATE

    /** Nothing but silence came, not even the faint sound that any microphone gives. */
    var flat = true
        private set
    val noisy get() = turn.noisy

    /** The next sound; true when there is no more to listen to. */
    fun push(x: ShortArray, count: Int): Boolean {
        samples += count
        flat = flat && (0 until count).all { x[it].toInt() == 0 }
        val pieces = cutter.push(x, count)
        if (pieces.isNotEmpty()) early = null
        pieces.forEach { heard.add(read(it)) }
        val all = heard.all { it.isDone }
        val now = early
        if (all && now?.isDone != false) {
            if (now != null) turn.words(joined(heard + now) { it.get() }, earlyAt)
            else if (heard.isNotEmpty()) turn.words(joined(heard) { it.get() }, ms)
            if (cutter.silentMs < Heard.rest("") && ms - earlyAt >= Turn.AGAIN_MS) {
                cutter.now()?.let {
                    earlyAt = ms
                    early = read(it)
                }
            }
        }
        return turn.over(ms, cutter, all)
    }

    /** What he said, once it is over; `wait` waits for what is still being read. */
    fun text(wait: (Future<String>) -> String): String {
        if (turn.whole) return turn.text
        cutter.end()?.let { heard.add(read(it)) }
        return joined(heard, wait)
    }

    private fun joined(all: List<Future<String>>, wait: (Future<String>) -> String) =
        all.joinToString(" ") { wait(it) }.replace(Regex("\\s+"), " ").trim()
}

/** How loud a moment of sound is, for the call's screen to move with it (`CallOrb`). */
object Loudness {
    /** Of `count` samples, from 0, a quiet room, to 1, a voice close by. */
    fun of(count: Int, sample: (Int) -> Int): Float {
        if (count <= 0) return 0f
        var sum = 0.0
        for (i in 0 until count) sample(i).let { sum += it.toDouble() * it }
        val db = 20 * log10(sqrt(sum / count).coerceAtLeast(1.0) / 32_768)
        return ((db - QUIET) / (LOUD - QUIET)).coerceIn(0.0, 1.0).toFloat()
    }

    /** Of the sound that Boni says (16 bits, little endian), around the frame that is heard now. */
    fun at(pcm: ByteArray, frame: Int, count: Int): Float {
        val n = minOf(count, pcm.size / 2 - frame)
        return of(n) { (pcm[(frame + it) * 2].toInt() and 0xff) or (pcm[(frame + it) * 2 + 1].toInt() shl 8) }
    }

    private const val QUIET = -50.0
    private const val LOUD = -15.0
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
        if (Regex("[,…]\\s*$").containsMatchIn(said)) 3_000
        // A «sí» alone is not the «si» that something follows.
        else if (yesOrNo(said) == null && plain(said).split(" ").last() in HANGING) 3_000
        else 1_300
}
