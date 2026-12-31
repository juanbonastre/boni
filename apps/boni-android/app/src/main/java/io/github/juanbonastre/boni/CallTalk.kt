package io.github.juanbonastre.boni

import org.json.JSONObject

/**
 * What Boni says in a call and what it does with what it hears (docs/llamadas.md §3, D-127), with nothing of Android in
 * it. It asks the step's own questions and takes their answers, and nothing else: no order is taken, nothing of his is
 * read out, and no model is asked. It says «guardado» only of what the server has.
 */
class CallTalk(private val asked: CallAsked, private val by: Ports) {
    /** What it needs of the phone. Each may throw `Ended`: he hung up. */
    interface Ports {
        /** `his`: it carries what is asked or what he said, which a locked phone does not show. */
        fun say(text: String, his: Boolean = false)

        /** What he says next, once he rests; empty when he says nothing for `waitMs`. Never longer than `longestMs`. */
        fun listen(waitMs: Long, longestMs: Long): Words

        /** An answer, to the server; what is kept to be sent later is `KEPT`. */
        fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): Sent

        /** He put it off (`CallRules.LATER`); whether the server knows. */
        fun later(at: String): Boolean
        fun now(): Long
    }

    /** `locked`: the phone was, at some moment of it. `noisy`: there was noise over it. `flat`: no sound came at all. */
    class Words(val text: String, val locked: Boolean, val noisy: Boolean = false, val flat: Boolean = false)

    /** How an answer went; `next`: what its run asks now. */
    class Sent(val how: How, val next: List<CallQuestion> = emptyList()) {
        enum class How { SAVED, KEPT, GONE, REFUSED, TRIAL }
    }

    class Ended : Exception()

    /** The phone does not let it go on, and why. */
    class Cannot(val why: CallWhy, cause: Throwable? = null) : Exception(cause)

    /** Ten minutes: it ends wherever it is (`CallRules.LASTS_MS`). */
    private class TooLong : Exception()

    /** How it ended: `LATER`, the server was told when it is to ring again. */
    enum class End { DONE, LATER, LEFT }

    /** Why nothing was made of what he said, as its screen says it; null while something is. */
    var why: CallWhy? = null
        private set

    private val words = CallWords.of(asked.language)
    private val end = by.now() + CallRules.LASTS_MS

    private fun over() = by.now() >= end
    private fun hear(waitMs: Long = WAIT_MS, longestMs: Long = SHORT_MS): Words {
        if (over()) throw TooLong()
        return by.listen(waitMs, minOf(longestMs, end - by.now()))
    }

    /** Asks until `read` makes something of what is heard, `TRIES` times in all; null when it never does. */
    private fun <T : Any> until(
        first: String,
        again: String,
        his: Boolean = true,
        longestMs: Long = SHORT_MS,
        read: (Words) -> T?,
    ): T? {
        by.say(first, his)
        for (n in 1..TRIES) {
            val said = hear(longestMs = longestMs)
            if (said.text.isNotBlank()) read(said)?.let {
                why = null
                return it
            }
            why = if (said.flat) CallWhy.NO_MICROPHONE else if (said.noisy) CallWhy.NOISE else CallWhy.NOT_UNDERSTOOD
            if (n == TRIES) break
            // He is told why it is asked again: said the same, it seems that nothing was heard at all.
            if (said.noisy) by.say(words.noise)
            by.say(if (said.text.isBlank()) first else again, his)
        }
        return null
    }

    fun run(): End = try {
        talk()
    } catch (e: TooLong) {
        why = CallWhy.TOO_LONG
        by.say(words.tooLong)
        End.LEFT
    }

    private fun talk(): End {
        val good = until(words.hello(asked.questions.size, asked.trial), words.moment, his = false) { Heard.goodMoment(it.text) }
            ?: return left()
        if (!good) return putOff()
        var left = asked.questions
        val done = HashSet<Pair<String, Int>>()
        while (left.isNotEmpty()) {
            if (over()) throw TooLong()
            val q = left.first()
            val sent = answer(q) ?: return left()
            done.add(q.step to q.i)
            when (sent.how) {
                Sent.How.SAVED -> by.say(words.saved)
                Sent.How.KEPT -> by.say(words.kept)
                Sent.How.GONE -> by.say(words.gone)
                Sent.How.TRIAL -> by.say(words.trial)
                Sent.How.REFUSED -> {
                    why = CallWhy.NOT_SAVED
                    by.say(words.refused)
                    return End.LEFT
                }
            }
            // What the server says is left; with no network, the ones it came with.
            left = (if (sent.how == Sent.How.KEPT) left else sent.next).filter { (it.step to it.i) !in done }
        }
        by.say(words.bye)
        return End.DONE
    }

    private fun left(): End {
        why = why ?: CallWhy.NOT_UNDERSTOOD
        by.say(if (why == CallWhy.NO_MICROPHONE) words.deaf else words.left)
        return End.LEFT
    }

    private fun putOff(): End {
        // A try never rings again.
        if (asked.trial) {
            by.say(words.trial)
            by.say(words.bye)
            return End.LATER
        }
        val names = asked.later.map(words::later)
        val at = if (names.size < 2) 0 else {
            until(words.whenToCall(names), words.oneOf(names), his = false) { w ->
                Heard.option(w.text, names).takeIf { it >= 0 } ?: if (Heard.yesOrNo(w.text) == false) names.lastIndex else null
            }
        }
        // Not understood, it does not ring again: what is asked waits for him where it was.
        val chosen = asked.later.getOrNull(at ?: asked.later.lastIndex) ?: "no"
        if (by.later(chosen)) {
            by.say(words.until(chosen))
            return End.LATER
        }
        why = CallWhy.NOT_SAVED
        by.say(words.refused)
        return End.LEFT
    }

    /** One question, answered and sent; null when nothing was made of what he said. */
    private fun answer(q: CallQuestion): Sent? = when (q.answer) {
        "yesNo" -> until(words.plain(q.text), words.yesOrNo) { w -> Heard.yesOrNo(w.text)?.let { it to w.locked } }
            ?.let { (yes, locked) ->
                val answer = JSONObject().put("yes", yes)
                back(words.understood(if (yes) words.yes else words.no), q, answer, locked)
                by.send(q, answer, locked)
            }
        "one" -> until("${words.plain(q.text)} ${words.oneOf(q.options)}", words.oneOf(q.options)) { w ->
            Heard.option(w.text, q.options).takeIf { it >= 0 }?.let { it to w.locked }
        }?.let { (choice, locked) ->
            val answer = JSONObject().put("choice", choice)
            back(words.understood(q.options[choice]), q, answer, locked)
            by.send(q, answer, locked)
        }
        else -> written(q)
    }

    /** Tells him what it understood. When its voice fails there, what he said is not lost with it. */
    private fun back(text: String, q: CallQuestion, answer: JSONObject, locked: Boolean) = try {
        by.say(text, his = true)
    } catch (e: Cannot) {
        by.send(q, answer, locked)
        throw e
    }

    /**
     * What he says in his own words: read back, and sent unless he says it is not that. Anything else than a yes or his
     * silence is not taken for a yes either, once: what he said is asked again, and what he says then is read back too.
     */
    private fun written(q: CallQuestion): Sent? {
        var ask = words.plain(q.text)
        for (n in 1..TRIES) {
            val said = until(ask, ask, longestMs = LONG_MS) { it } ?: return null
            val text = said.text.trim().take(MAX_ANSWER)
            back(words.isIt(text), q, JSONObject().put("text", text), said.locked)
            // Out of time, what he said is not lost for want of a yes that nobody has to say.
            val reply = if (over()) Words("", said.locked) else hear(CONFIRM_MS)
            val yes = reply.text.isBlank() || Heard.agrees(reply.text)
            if (yes || (n == TRIES && !Heard.denies(reply.text))) {
                return by.send(q, JSONObject().put("text", text), said.locked || reply.locked)
            }
            ask = words.sayAgain
        }
        return null
    }

    companion object {
        /** How long it waits for him to begin to speak, and after reading back what it understood. */
        const val WAIT_MS = 8_000L
        const val CONFIRM_MS = 3_500L

        /** How long it listens at most: to a yes, a no or an option, and to an answer in his own words. */
        const val SHORT_MS = 20_000L
        const val LONG_MS = 90_000L
        private const val TRIES = 2
        /** The longest the server takes (`RING_LIMITS.spoken`). */
        private const val MAX_ANSWER = 2_000
    }
}

/** Why a call could not go on, as its screen says it (`CallActivity`): it never ends, nor stays quiet, without a word. */
enum class CallWhy { NO_VOICE, NO_SOUND, NO_MICROPHONE, NOISE, NOT_UNDERSTOOD, NOT_SAVED, TOO_LONG, CUT }

/** What Boni says in a call. Aloud and in the language of the app, so not among the screen's strings. */
class CallWords private constructor(private val en: Boolean) {
    private fun t(es: String, english: String) = if (en) english else es

    fun hello(questions: Int, trial: Boolean): String = when {
        trial -> t("Hola, soy Boni. Esto es una prueba. ¿Te viene bien ahora?", "Hello, this is Boni. This is a test. Is now a good time?")
        questions == 1 -> t("Hola, soy Boni. Tengo una pregunta para ti. ¿Te viene bien ahora?", "Hello, this is Boni. I have a question for you. Is now a good time?")
        else -> t("Hola, soy Boni. Tengo unas preguntas para ti. ¿Te viene bien ahora?", "Hello, this is Boni. I have some questions for you. Is now a good time?")
    }
    val moment = t("¿Te viene bien ahora? Di sí o no.", "Is now a good time? Say yes or no.")
    val yesOrNo = t("Dime sí o no.", "Say yes or no.")
    val yes = t("sí", "yes")
    val no = t("no", "no")
    fun understood(what: String) = t("Has dicho: ${plain(what)}.", "You said: ${plain(what)}.")
    fun isIt(what: String) = t("He entendido: ${plain(what)}. Si no es eso, di no.", "I heard: ${plain(what)}. If that is not it, say no.")
    val noise = t("Hay ruido y no te oigo bien.", "It is noisy and I cannot hear you well.")
    val sayAgain = t("Dímelo otra vez.", "Tell me again.")
    val saved = t("Guardado.", "Saved.")
    val kept = t("Ahora no llego a tu servidor. Lo guardo aquí y lo mando en cuanto pueda.", "I cannot reach your server now. I will keep it here and send it as soon as I can.")
    val trial = t("Así suena. Como es una prueba, no guardo nada.", "This is how it sounds. As it is a test, I save nothing.")
    val gone = t("Esa ya no hace falta.", "That one is no longer needed.")
    val refused = t("No he podido guardarlo. La pregunta te espera en Boni. Hasta luego.", "I could not save it. The question is waiting for you in Boni. Goodbye.")
    val left = t("No te he entendido. La pregunta te espera en Boni. Hasta luego.", "I did not get that. The question is waiting for you in Boni. Goodbye.")
    val tooLong = t("Tengo que colgar. Lo que falta te espera en Boni. Hasta luego.", "I have to go. The rest is waiting for you in Boni. Goodbye.")
    val deaf = t("No me llega sonido del micrófono. La pregunta te espera en Boni. Hasta luego.", "No sound comes from the microphone. The question is waiting for you in Boni. Goodbye.")
    val bye = t("Eso es todo. Hasta luego.", "That is all. Goodbye.")

    fun later(at: String) = when (at) {
        "soon" -> t("en quince minutos", "in fifteen minutes")
        "afternoon" -> t("esta tarde", "this afternoon")
        else -> t("hoy no", "not today")
    }
    fun whenToCall(names: List<String>) = t("¿Cuándo te llamo? ${oneOf(names)}", "When should I call? ${oneOf(names)}")
    fun oneOf(names: List<String>): String {
        val list = names.map(::plain)
        val all = if (list.size < 2) list.joinToString() else "${list.dropLast(1).joinToString(", ")}${t(" o ", " or ")}${list.last()}"
        return t("Puedes decir: $all.", "You can say: $all.")
    }
    fun until(at: String) = if (at == "no") t("De acuerdo. Hasta luego.", "All right. Goodbye.")
    else t("De acuerdo, te llamo ${later(at)}. Hasta luego.", "All right, I will call you ${later(at)}. Goodbye.")

    /** Without the marks that are not said, nor two stops at its end. */
    fun plain(text: String) = text.replace(MARKS, "").replace(Regex("\\s+"), " ").trim().trimEnd('.', ' ')

    companion object {
        /** What is made at once, for its voice to begin soon: a sentence, or a part of a long one. Marks alone are not said. */
        fun pieces(text: String): List<String> = text.split(Regex("(?<=[.!?…])\\s+")).flatMap { s ->
            val out = ArrayList<StringBuilder>()
            for (w in s.split(' ')) {
                if (out.isEmpty() || out.last().length + w.length >= PIECE) out.add(StringBuilder(w)) else out.last().append(' ').append(w)
            }
            out.map { it.toString() }
        }.filter { p -> p.any(Char::isLetterOrDigit) }

        private const val PIECE = 200
        private val MARKS = Regex("[«»\"“”*_`#|<>\\[\\]{}]")
        fun of(language: String) = CallWords(language == "en")
    }
}
