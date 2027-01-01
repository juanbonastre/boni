package io.github.juanbonastre.boni

import java.text.Normalizer
import java.util.concurrent.Future
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

/**
 * What is heard in a call, with nothing of Android in it: the same rules as the conversation's in the page (`Cutter` in
 * apps/boni-web/src/core/voice.ts, and `yesOrNo`, `optionSaid` and `turnRest` in core/aloud.ts), for a phone that is
 * locked, where there is no page. CallTest holds it to samples of the page's own tests. A call waits for a «sí», which is
 * shorter than a knock (`LEAST`), and is heard over Boni's own voice (`over`).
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

    /** The pieces that end with what is given now, each a stretch of voice with its rests. `over`: what is louder is a voice. */
    fun push(more: ShortArray, count: Int = more.size, over: Double = 0.0): List<ShortArray> {
        val all = rest + more.copyOf(count)
        val out = ArrayList<ShortArray>()
        var at = 0
        while (at + FRAME <= all.size) {
            frame(all.copyOfRange(at, at + FRAME), over)?.let(out::add)
            at += FRAME
        }
        rest = all.copyOfRange(at, all.size)
        return out
    }

    /** What is being said now, with no end to it yet, and it goes on; null when nothing is. */
    fun now(): ShortArray? = if (voiced >= LEAST) joined(kept) else null

    /** What was heard was not him: it goes. */
    fun forget() {
        rest = ShortArray(0)
        kept = ArrayList()
        voiced = 0
        quiet = 0
        voiceMs = 0
        silentMs = 0
        heard = false
    }

    /** What was being said when it was stopped, if anything was. */
    fun end(): ShortArray? = take(kept.size)

    private fun frame(x: ShortArray, over: Double): ShortArray? {
        var sum = 0.0
        for (v in x) sum += (v / 32768.0) * (v / 32768.0)
        val level = sqrt(sum / x.size)
        noise = if (level < noise) level else max(noise, FAINT / 100) * RISE
        val voice = level > maxOf(noise * OVER_NOISE, FAINT, over)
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
        const val REST_MS = 700
        private const val REST = REST_MS / 20
        private const val LEAST = 100 / 20
        private const val BEFORE = 300 / 20
        private const val LONGEST = 25_000 / 20
        private const val LOOK = 5_000 / 20
        private const val OVER_NOISE = 3
        private const val FAINT = 0.004
        private const val RISE = 1.005
    }
}

/**
 * When what he says is whole. In a quiet place, when he rests: a little when his words are already an answer, longer when
 * they are not (`rest`). Where there is noise there is no rest to hear, and it would go on listening for as long as it can:
 * there the words tell it, read again and again while they come. It ends when no more of them come, or when the noise had
 * none. Times are of what has been listened to since it was his turn, in ms.
 */
class Turn(private val waitMs: Long, private val longestMs: Long, private val rest: (String) -> Int = Heard::rest) {
    /** With noise, how much longer than a rest no new word has to come: in his own words, he may draw one out. */
    private val steadyMs = if (longestMs > CallTalk.SHORT_MS) 2_000L else 500L

    /** From one reading of what is being said to the next. */
    val againMs = if (longestMs > CallTalk.SHORT_MS) 1_200L else 700L

    /** Something kept sounding with no word in it, or after his last one. */
    var noisy = false
        private set

    /** What he said, as last read. */
    var text = ""
        private set

    /** It ended because there was no more to come, and `text` is the whole of it. */
    var whole = false
        private set

    /** He said something of which no words were made: it is asked again, with no more waiting. */
    private fun unclear(cutter: Cutter) = cutter.silentMs >= UNCLEAR_MS && cutter.voiceMs in WORD_MS until NOISE_MS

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

    /** Its clock begins again, that much later. */
    fun later(ms: Long) {
        since -= ms
        read -= ms
    }

    /** Whether to stop listening, at `at`. `all`: what was heard is read whole, with nothing on its way. */
    fun over(at: Long, cutter: Cutter, all: Boolean): Boolean {
        val rest = rest(text)
        val rested = all && cutter.silentMs >= rest
        whole = when {
            !cutter.heard -> at >= waitMs
            // A noise that was no word: he has still to begin.
            rested -> words.isNotEmpty() || at >= waitMs || unclear(cutter)
            words.isEmpty() -> read >= waitMs + againMs
            else -> read - since >= rest + steadyMs
        }
        val over = whole || at >= longestMs
        if (over) noisy = if (words.isEmpty()) read > 0 && cutter.voiceMs >= NOISE_MS else whole && !rested
        return over
    }

    companion object {
        /** A knock is no noise that keeps anyone from being heard. */
        private const val NOISE_MS = 2_000

        /** A short word, at the least; and how long after it nothing more is waited for. */
        const val WORD_MS = 160
        private const val UNCLEAR_MS = 2_000
    }
}

/**
 * One listening: the sound goes in, `read` makes words of a piece of it in its own time, and it says when he is done. It
 * begins while Boni still speaks, and his time counts from when Boni is done (`yours`). What he says is read as soon as he
 * pauses, so that its words are there by the time the pause is an end.
 */
class Listening(
    waitMs: Long,
    longestMs: Long,
    rest: (String) -> Int = Heard::rest,
    private val read: (ShortArray) -> Future<String>,
) {
    private val cutter = Cutter()
    private val turn = Turn(waitMs, longestMs, rest)
    private val heard = ArrayList<Future<String>>()

    /** What is being said, read before it ends: when, and how much voice there was then. With noise, it may never end. */
    private var early: Future<String>? = null
    private var earlyAt = 0L
    private var earlyVoice = 0

    /** The last reading begun in a pause or as he spoke, and when. */
    private var asked: Future<String>? = null
    private var askedAt = 0L

    /** All that was heard has been read. */
    var whole = true
        private set

    /** What the last reading took; at its start, that of the listening before. */
    var tookMs = 0L
    private var samples = 0L
    private var yoursAt = 0L

    val ms get() = samples * 1000 / Cutter.RATE - yoursAt

    /** Nothing but silence came, not even the faint sound that any microphone gives. */
    var flat = true
        private set
    val noisy get() = turn.noisy

    /** Something sounded as a voice, and no words were made of it: that is no silence of his. */
    val unclear get() = turn.text.isBlank() && cutter.voiceMs >= Turn.WORD_MS

    /** The words so far, how much voice there was, and how long ago the last of it was. */
    val words get() = turn.text
    val voiceMs get() = cutter.voiceMs
    val silentMs get() = cutter.silentMs

    /** Boni is done speaking: he is waited for from now on. */
    fun yours() {
        earlyAt -= ms
        turn.later(ms)
        yoursAt = samples * 1000 / Cutter.RATE
    }

    /** What was heard is Boni's own voice, or is for nobody. */
    fun forget() {
        cutter.forget()
        heard.clear()
        early = null
        earlyVoice = 0
        turn.words("", ms)
    }

    /** The next sound, where what is louder than `over` may be a voice; true when there is no more to listen to. */
    fun push(x: ShortArray, count: Int, over: Double = 0.0): Boolean {
        samples += count
        flat = flat && (0 until count).all { x[it].toInt() == 0 }
        if (asked?.isDone == true) {
            tookMs = (samples - askedAt) * 1000 / Cutter.RATE
            asked = null
        }
        for (piece in cutter.push(x, count, over)) {
            // Nothing was said since it was read: those are its words.
            heard.add(early?.takeIf { earlyVoice == cutter.voiceMs } ?: read(piece))
            early = null
        }
        if (cutter.now() == null && early == null) earlyAt = ms
        val now = early
        val done = heard.all { it.isDone } && now?.isDone != false
        if (done) {
            if (now != null) turn.words(joined(heard + now) { it.get() }, earlyAt)
            // What is being said and was not read yet may have more words.
            else if (heard.isNotEmpty() && cutter.now() == null) turn.words(joined(heard) { it.get() }, ms)
            val more = cutter.voiceMs != earlyVoice
            if (more && (cutter.silentMs in PAUSE_MS until Cutter.REST_MS || cutter.silentMs < PAUSE_MS && ms - earlyAt >= againMs)) {
                cutter.now()?.let {
                    earlyAt = ms
                    earlyVoice = cutter.voiceMs
                    early = read(it)
                    asked = early
                    askedAt = samples
                }
            }
        }
        val all = done && (cutter.now() == null || early?.isDone == true && earlyVoice == cutter.voiceMs)
        whole = all
        return turn.over(ms, cutter, all)
    }

    /** Read while he speaks, his last word waits for that reading and for its own: where each takes long, there are fewer. */
    private val againMs get() = maxOf(turn.againMs, minOf(tookMs * 2, SELDOM_MS))

    /** What he said, once it is over; `wait` waits for what is still being read. */
    fun text(wait: (Future<String>) -> String): String {
        if (turn.whole) return turn.text
        cutter.end()?.let { heard.add(early?.takeIf { earlyVoice == cutter.voiceMs } ?: read(it)) }
        return joined(heard, wait)
    }

    private fun joined(all: List<Future<String>>, wait: (Future<String>) -> String) =
        all.joinToString(" ") { wait(it) }.replace(Regex("\\s+"), " ").trim()

    private companion object {
        /** A pause in which what was said so far is read. */
        const val PAUSE_MS = 200
        const val SELDOM_MS = 2_000L
    }
}

/**
 * What a voice has to be louder than, learnt all along the call: the noise of where he is, and how much of Boni's own voice
 * comes back by the microphone, which the phone takes away only in part. So his first word is told from either at once.
 */
class Around {
    private val levels = ArrayDeque<Double>()
    private val shares = ArrayDeque<Double>()
    private val said = ArrayDeque<Double>()

    /** The same while neither speaks: others who talk nearby go up and down. */
    private val calm = ArrayDeque<Double>()

    /**
     * How loud a voice must be now. `boni`, `heard`: how loud each is in these moments, as a part of the loudest; `his`:
     * he is talking.
     */
    fun over(boni: Double, heard: Double, his: Boolean = false): Double {
        add(levels, heard, NOISE)
        add(said, boni, LATE)
        if (!his && said.max() < QUIET) add(calm, heard, NOISE)
        val noise = maxOf(
            if (levels.size < ENOUGH) 0.0 else low(levels, 0.15) * OVER_NOISE,
            // A «¿diga?» of his before Boni speaks is not the noise of the place: it has silences in it.
            if (calm.size < KNOWN) 0.0 else minOf(low(calm, 0.5) * OVER_CALM, low(calm, 0.15) * OVER_LOWEST),
        )
        // It comes back a little late.
        val recent = said.max()
        if (recent < QUIET) return noise
        if (!his && boni >= QUIET) add(shares, heard / recent, LEARNS)
        val share = if (shares.size < ENOUGH) UNKNOWN else low(shares, 0.6)
        return maxOf(noise, minOf(share, MOST) * CLEARLY * recent)
    }

    private fun add(to: ArrayDeque<Double>, x: Double, most: Int) {
        to.addLast(x)
        if (to.size > most) to.removeFirst()
    }

    /** What that part of them is under. */
    private fun low(of: ArrayDeque<Double>, part: Double) = of.sorted()[(of.size * part).toInt()]

    private companion object {
        /** In chunks of the microphone's (`CallMic.CHUNK_MS`). */
        const val LATE = 10
        const val ENOUGH = 25
        const val LEARNS = 250
        const val NOISE = 200
        const val OVER_NOISE = 2.2
        const val OVER_CALM = 1.9
        const val OVER_LOWEST = 5
        const val KNOWN = 75
        const val QUIET = 0.005
        const val UNKNOWN = 0.2
        const val MOST = 0.4
        const val CLEARLY = 2.5
    }
}

/** How loud a moment of sound is, for the call's screen to move with it (`CallOrb`). */
object Loudness {
    /** Of `count` samples, as a part of the loudest there can be. */
    fun raw(count: Int, sample: (Int) -> Int): Double {
        if (count <= 0) return 0.0
        var sum = 0.0
        for (i in 0 until count) sample(i).let { sum += it.toDouble() * it }
        return sqrt(sum / count) / 32_768
    }

    /** The same as it is heard, from 0, a quiet room, to 1, a voice close by. */
    fun of(count: Int, sample: (Int) -> Int): Float = seen(raw(count, sample))

    fun seen(raw: Double): Float {
        if (raw <= 0) return 0f
        val db = 20 * log10(raw.coerceAtLeast(1.0 / 32_768))
        return ((db - QUIET) / (LOUD - QUIET)).coerceIn(0.0, 1.0).toFloat()
    }

    /** Of the sound that Boni says (16 bits, little endian), around the frame that is heard now. */
    fun at(pcm: ByteArray, frame: Int, count: Int): Double {
        val n = minOf(count, pcm.size / 2 - frame)
        return raw(n) { (pcm[(frame + it) * 2].toInt() and 0xff) or (pcm[(frame + it) * 2 + 1].toInt() shl 8) }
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

    /** What a lone «sí», «no» or «vale» is now and then written as, when a yes or a no is all that is waited for. */
    private val ALIKE = mapOf(
        "see" to "si", "so" to "si", "sea" to "si", "sir" to "si", "sie" to "si", "sii" to "si", "cii" to "si", "sid" to "si", "si si si" to "si", "dale" to "vale", "bale" to "vale", "ballet" to "vale",
        "not" to "no", "know" to "no", "nou" to "no", "noo" to "no", "nord" to "no", "nort" to "no", "no no no" to "no",
    )

    /** How one begins to speak, which answers nothing: «hola, Boni», «pues», «bueno». */
    private val OPENS = Regex(
        "^(hola|buenos dias|buenas tardes|buenas noches|buenas|oye|ey|eh|ah|mm|pues|bueno|a ver|boni|bonnie|bony|bonne|" +
            "hi|hello|hey|well|um|uh|oh)( |$)",
    )
    private val YES_OPENS = Regex(
        "^(si|claro|vale|ok|okay|perfecto|correcto|exacto|eso es|por supuesto|desde luego|creo que si|ya esta|de acuerdo|genial|" +
            "yes|yeah|yep|sure|of course|i think so|right)( |$)",
    )
    private val NO_OPENS = Regex(
        "^(no|que no|nada|para nada|que va|nunca|todavia no|aun no|ahora no|hoy no|mejor no|creo que no|tampoco|" +
            "nope|not yet|not really|never|i don t think so)( |$)",
    )
    /** «No» that says yes to a good moment, and may say either to a question; and what turns a yes or a no into something else. */
    private val NO_MATTER = Regex("^(no )?no (pasa nada|hay problema|me importa|problem|worries)( |$)")
    private val TURNS = Regex("(^| )(pero|aunque|depende|no se|quiza|quizas|a lo mejor|but|maybe|depends|not sure|don t know)( |$)")

    /** His words with nothing before them that answers nothing. */
    private fun bare(heard: String): String {
        var s = plain(heard)
        while (true) s = OPENS.find(s)?.let { s.substring(it.range.last + 1).trim() }?.takeIf { it.isNotEmpty() } ?: break
        return ALIKE[s] ?: s
    }

    /**
     * A yes or a no as people say them: «sí, ya la he sacado», «pues todavía no». Less sure than a plain one, so what
     * is saved of it is read back first; null when it is neither, or both.
     */
    fun meant(heard: String): Boolean? {
        val s = bare(heard)
        yesOrNo(s)?.let { return it }
        if (TURNS.containsMatchIn(s)) return null
        if (NO_MATTER.containsMatchIn(s)) return null
        if (NO_OPENS.containsMatchIn(s)) return if (" $s ".contains(" si ") || " $s ".contains(" yes ")) null else false
        if (YES_OPENS.containsMatchIn(s)) return if (" $s ".contains(" no ") || " $s ".contains(" not ")) null else true
        return null
    }

    /** Whether it is Boni's own voice come back: what was heard is a part of what it was saying. */
    fun echo(heard: String, saying: String): Boolean = plain(heard).let { it.isEmpty() || " ${plain(saying)} ".contains(" $it ") }

    private val DENIES = Regex(
        "^(mal|incorrecto|falso|te equivocas|te has equivocado|equivocado|wrong|incorrect|you got it wrong)( |$)|" +
            "(^| )(no|nope|not|nunca|tampoco|que va|para nada|nada de eso)( |$)",
    )

    /** «Y no olvides la leche» goes on with what he was saying; «y no» does not. */
    private val GOES_ON = Regex("^(y|and) .*(?<! no| not)$")

    /** After what it understood is read back, whether he says that it is not that, wherever in his words he says it. */
    fun denies(heard: String): Boolean = plain(heard).let { DENIES.containsMatchIn(it) && !GOES_ON.matches(it) }

    /** The same, or that there is something else to it: «pero mañana». */
    fun corrects(heard: String): Boolean = denies(heard) || TURNS.containsMatchIn(plain(heard))

    private const val AGREED = "si|vale|claro|claro que si|correcto|exacto|exactamente|eso es|asi es|eso|perfecto|bien|muy bien|genial|de acuerdo|" +
        "esta bien|es correcto|es asi|bueno|ok|okay|dale|gracias|thanks|thank you|it is|yes|yeah|yep|right|correct|exactly|that s it|that s right|good|perfect"
    private val AGREES = Regex("^($AGREED)( ($AGREED))*( (gracias|muchas gracias|boni|bonnie|thanks|thank you))*$")

    /** The same, whether he says that it is, and nothing else: «sí, el martes» corrects it. */
    fun agrees(heard: String): Boolean = AGREES.matches(bare(heard))

    /**
     * His words without the end of what Boni was saying, when the microphone heard both: two words of it at the least, as he
     * may well begin with the one it ended with; and no more than `most`, those that there was time for. What he says after
     * «…o la semana que viene» may be just that.
     */
    fun without(heard: String, saying: String, most: Int = Int.MAX_VALUE): String {
        val his = plain(heard).split(" ")
        val boni = plain(saying).split(" ")
        val n = (minOf(his.size, boni.size, most) downTo 2).firstOrNull { his.take(it) == boni.takeLast(it) } ?: return heard
        var rest = heard.trim()
        while (rest.isNotEmpty() && plain(rest).split(" ").size > his.size - n) rest = rest.substringAfter(' ', "")
        return if (his.size == n) "" else rest
    }

    private val GO_ON = Regex(
        "^(te |me )?(dime|diga|digame|adelante|venga|cuentame|pregunta|preguntame|escucho|viene bien|va bien|cuando quieras|aqui estoy|" +
            "ahora si|ahora bien|ahora vale|bien|muy bien|buen momento|go ahead|go on|tell me|i m here|good|fine|now is (good|fine))( |$)",
    )
    private val NOT_NOW = Regex(
        "(^| )(ahora no|no puedo|luego|mas tarde|despues|otro momento|estoy (ocupad[oa]|liad[oa]|conduciendo|reunid[oa])|" +
            "not now|later|i can t|busy|driving)( |$)",
    )

    /** Whether it is a good moment: a yes or a no, or as one says it when a phone is taken. Nothing is saved of it. */
    fun goodMoment(heard: String): Boolean? {
        val s = bare(heard)
        if (NOT_NOW.containsMatchIn(s)) return false
        if (NO_MATTER.containsMatchIn(s)) return true
        return meant(s) ?: if (!TURNS.containsMatchIn(s) && GO_ON.containsMatchIn(s)) true else null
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
        else RESTS_MS

    const val RESTS_MS = 1_300
}
