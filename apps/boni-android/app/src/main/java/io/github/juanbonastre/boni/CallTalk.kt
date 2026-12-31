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

        /**
         * What he says next, once he rests, or the answer he touches; empty when he says nothing for `waitMs`. Never longer
         * than `longestMs`.
         */
        fun listen(waitMs: Long, longestMs: Long, asking: Asking): Words

        /** An answer, to the server; what is kept to be sent later is `KEPT`. */
        fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): Sent

        /** He put it off (`CallRules.LATER`); whether the server knows. */
        fun later(at: String): Boolean
        fun now(): Long
    }

    /**
     * `locked`: the phone was, at some moment of it. `noisy`: there was noise over it. `flat`: no sound came at all.
     * `picked`: the answer he touched (`Asking.names`), or -1. `touch`: the answers were on the screen, to be touched.
     */
    class Words(
        val text: String,
        val locked: Boolean,
        val noisy: Boolean = false,
        val flat: Boolean = false,
        val picked: Int = -1,
        val touch: Boolean = false,
    )

    /**
     * What the screen shows while he is listened to: the question, the answers that can be touched, and what went wrong the
     * time before. `his`: the question is one of his; `hisNames`: so are the answers. A touch counts only for its own one.
     */
    class Asking(
        val text: String,
        val names: List<String> = emptyList(),
        val his: Boolean = false,
        val hisNames: Boolean = false,
        val trouble: CallWhy? = null,
    ) {
        @Volatile var picked = -1
            private set

        fun pick(i: Int) {
            if (picked < 0 && i in names.indices) picked = i
        }

        fun after(trouble: CallWhy?) = Asking(text, names, his, hisNames, trouble)
    }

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
    private fun hear(asking: Asking, waitMs: Long = WAIT_MS, longestMs: Long = SHORT_MS): Words {
        if (over()) throw TooLong()
        return by.listen(waitMs, minOf(longestMs, end - by.now()), asking)
    }

    /** A yes or a no: the first of the two answers touched, or what `said` makes of his words. */
    private fun yes(w: Words, said: (String) -> Boolean?): Boolean? = if (w.picked >= 0) w.picked == 0 else said(w.text)

    /** Asks until `read` makes something of what is heard, `TRIES` times in all; null when it never does. */
    private fun <T : Any> until(
        asking: Asking,
        first: String,
        again: String,
        longestMs: Long = SHORT_MS,
        read: (Words) -> T?,
    ): T? {
        by.say(first, asking.his)
        var trouble: CallWhy? = null
        for (n in 1..TRIES) {
            val said = hear(asking.after(trouble), longestMs = longestMs)
            if (said.picked >= 0 || said.text.isNotBlank()) read(said)?.let {
                why = null
                return it
            }
            why = if (said.flat) CallWhy.NO_MICROPHONE else if (said.noisy) CallWhy.NOISE else CallWhy.NOT_UNDERSTOOD
            if (n == TRIES) break
            // He is told why it is asked again: said the same, it seems that nothing was heard at all.
            if (said.flat && said.touch) by.say(words.silent) else if (said.noisy) by.say(words.noise)
            // Nothing said and nothing heard, there is nothing to explain.
            trouble = why.takeIf { said.text.isNotBlank() || it != CallWhy.NOT_UNDERSTOOD }
            by.say(if (said.text.isBlank()) first else again, asking.his)
            // Last, as the answers come to the screen.
            if (said.touch && (said.flat || said.noisy)) by.say(if (said.flat) words.touch else words.closerOrTouch)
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
        val good = until(Asking(words.good, words.yesNo), words.hello(asked.questions.size, asked.trial), words.moment) {
            yes(it, Heard::goodMoment)
        } ?: return left()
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
            val shown = names.map { it.replaceFirstChar(Char::uppercase) }
            until(Asking(words.whenCall, shown), words.whenToCall(names), words.oneOf(names)) { w ->
                if (w.picked >= 0) w.picked else Heard.option(w.text, names).takeIf { it >= 0 } ?: if (Heard.yesOrNo(w.text) == false) names.lastIndex else null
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
        "yesNo" -> until(Asking(words.plain(q.text), words.yesNo, his = true), words.plain(q.text), words.yesOrNo) { w ->
            yes(w, Heard::yesOrNo)?.let { it to w }
        }?.let { (yes, w) ->
            given(if (yes) words.yes else words.no, w, q, JSONObject().put("yes", yes))
        }
        "one" -> until(
            Asking(words.plain(q.text), q.options, his = true, hisNames = true),
            "${words.plain(q.text)} ${words.oneOf(q.options)}",
            words.oneOf(q.options),
        ) { w ->
            (if (w.picked >= 0) w.picked else Heard.option(w.text, q.options)).takeIf { it >= 0 }?.let { it to w }
        }?.let { (choice, w) ->
            given(q.options[choice], w, q, JSONObject().put("choice", choice))
        }
        else -> written(q)
    }

    /** Sent, and told to him. Touched, there is nothing to take wrong: it goes first, as he may hang up at once. */
    private fun given(name: String, w: Words, q: CallQuestion, answer: JSONObject): Sent {
        if (w.picked < 0) back(words.understood(name), q, answer, w.locked)
        val sent = by.send(q, answer, w.locked)
        if (w.picked >= 0) by.say(words.chosen(name), his = true)
        return sent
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
            val said = until(Asking(words.plain(q.text), his = true), ask, ask, longestMs = LONG_MS) { it } ?: return null
            val text = said.text.trim().take(MAX_ANSWER)
            back(words.isIt(text), q, JSONObject().put("text", text), said.locked)
            // Out of time, what he said is not lost for want of a yes that nobody has to say.
            val reply = if (over()) Words("", said.locked) else confirm(Asking(words.isIt(text), words.yesNo, his = true))
            val yes = yes(reply) { it.isBlank() || Heard.agrees(it) } == true
            val no = yes(reply) { !Heard.denies(it) } == false
            if (yes || (n == TRIES && !no)) {
                return by.send(q, JSONObject().put("text", text), said.locked || reply.locked)
            }
            ask = words.sayAgain
        }
        return null
    }

    /** His silence is a yes only when he could have said no. */
    private fun confirm(asking: Asking): Words {
        val said = hear(asking, CONFIRM_MS)
        if (!said.flat || !said.touch || said.picked >= 0 || over()) return said
        by.say(words.silent)
        by.say(words.touch)
        return hear(asking.after(CallWhy.NO_MICROPHONE), CONFIRM_MS)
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
    val good = t("¿Te viene bien ahora?", "Is now a good time?")
    val moment = t("¿Te viene bien ahora? Di sí o no.", "Is now a good time? Say yes or no.")
    val yesOrNo = t("Dime sí o no.", "Say yes or no.")
    val yes = t("sí", "yes")
    val no = t("no", "no")

    /** The two answers that can be touched, the yes first. */
    val yesNo = listOf(t("Sí", "Yes"), "No")
    fun understood(what: String) = t("Has dicho: ${plain(what)}.", "You said: ${plain(what)}.")
    fun chosen(what: String) = t("Has elegido: ${plain(what)}.", "You chose: ${plain(what)}.")
    fun isIt(what: String) = t("He entendido: ${plain(what)}. Si no es eso, di no.", "I heard: ${plain(what)}. If that is not it, say no.")
    val noise = t("Hay ruido y no te oigo bien.", "It is noisy and I cannot hear you well.")
    val closerOrTouch = t("Dilo más cerca o tócalo en la pantalla.", "Say it closer, or touch it on the screen.")
    val silent = t("No me llega sonido del micrófono.", "No sound comes from the microphone.")
    val touch = t("Toca tu respuesta en la pantalla.", "Touch your answer on the screen.")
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
    val whenCall = t("¿Cuándo te llamo?", "When should I call?")
    fun whenToCall(names: List<String>) = "$whenCall ${oneOf(names)}"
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
