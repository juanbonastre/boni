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
         * Says `saying`, if there is anything, and gives what he says to it, once he rests, or the answer he touches. He need
         * not wait for the end of it: an answer given over it stops it. Empty when he says nothing for `waitMs` after it;
         * never longer than `longestMs`.
         */
        fun listen(waitMs: Long, longestMs: Long, asking: Asking, saying: String = ""): Words

        /** What it is likely to say next, for its voice to be made beforehand. */
        fun soon(texts: List<String>) = Unit

        /** An answer, to the server; what is kept to be sent later is `KEPT`. */
        fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): Sent

        /** He put it off (`CallRules.LATER`); whether the server knows. */
        fun later(at: String): Boolean
        fun now(): Long
    }

    /**
     * `locked`: the phone was, at some moment of it. `noisy`: there was noise over it. `flat`: no sound came at all.
     * `picked`: the answer he touched (`Asking.names`), or -1. `touch`: the answers were on the screen, to be touched.
     * `over`: he spoke as soon as Boni began, so he had not finished what he was saying before.
     * `unclear`: he said something, and no words were made of it.
     */
    class Words(
        val text: String,
        val locked: Boolean,
        val noisy: Boolean = false,
        val flat: Boolean = false,
        val picked: Int = -1,
        val touch: Boolean = false,
        val over: Boolean = false,
        val unclear: Boolean = false,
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
        /** Whether words are already an answer to it: he is not waited for any longer, and Boni is quiet at once. */
        val answers: (String) -> Boolean = { false },
        /** What Boni says next if he said that, to be made while he rests. */
        val next: ((String) -> String)? = null,
    ) {
        @Volatile var picked = -1
            private set

        fun pick(i: Int) {
            if (picked < 0 && i in names.indices) picked = i
        }

        /** Whether what he says over Boni, which was saying that, is for it to be quiet: an answer, or more than one word. */
        fun cuts(said: String, saying: String) =
            !Heard.echo(said, saying) && (answers(said) || ' ' in Heard.plain(said))

        /**
         * Whether that is Boni's own voice come back: a part of what it was saying. One word of it that answers is his: «Dime
         * sí o no».
         */
        fun echoes(said: String, saying: String) =
            said.isNotBlank() && Heard.echo(said, saying) && (' ' in Heard.plain(said) || !answers(said))

        fun after(trouble: CallWhy?) = Asking(text, names, his, hisNames, trouble, answers, next)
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
    private fun hear(asking: Asking, saying: String, waitMs: Long = WAIT_MS, longestMs: Long = SHORT_MS): Words {
        if (over()) throw TooLong()
        return by.listen(waitMs, minOf(longestMs, end - by.now()), asking, saying)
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
        var ask = first
        var trouble: CallWhy? = null
        for (n in 1..TRIES) {
            // Told what went wrong, he has time to read it and to look for the answer.
            val touches = trouble != null && asking.names.isNotEmpty()
            val said = hear(asking.after(trouble), ask, longestMs = if (touches) maxOf(longestMs, TOUCHES_MS) else longestMs)
            if (said.picked >= 0 || said.text.isNotBlank()) read(said)?.let {
                why = null
                return it
            }
            why = if (said.flat) CallWhy.NO_MICROPHONE else if (said.noisy) CallWhy.NOISE else CallWhy.NOT_UNDERSTOOD
            if (n == TRIES) break
            // He is told why it is asked again, and what he can do: said the same, it seems that nothing was heard at all.
            if (said.flat && said.touch) by.say("${words.silent} ${words.touch}")
            else if (said.noisy) by.say(if (said.touch) "${words.noise} ${words.closerOrTouch}" else words.noise)
            // Nothing said and nothing heard, there is nothing to explain.
            val nothing = said.text.isBlank() && !said.unclear
            trouble = why.takeIf { !nothing || it != CallWhy.NOT_UNDERSTOOD }
            ask = if (nothing) first else again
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
        by.say(words.hello(asked.questions.size, asked.trial))
        by.soon(asked.questions.take(1).map(::asks))
        val good = until(Asking(words.good, words.yesNo, answers = { Heard.goodMoment(it) != null }), words.good, words.moment) {
            yes(it, Heard::goodMoment)
        } ?: return left()
        if (!good) return putOff()
        var left = asked.questions
        val done = HashSet<Pair<String, Int>>()
        while (left.isNotEmpty()) {
            if (over()) throw TooLong()
            val q = left.first()
            by.soon(after(q) + if (left.size > 1) listOf(asks(left[1])) else listOf(words.bye))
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
            val which = { s: String -> Heard.option(s, names).takeIf { it >= 0 } }
            until(Asking(words.whenCall, shown, answers = { which(it) != null }), words.whenToCall(names), words.oneOf(names)) { w ->
                if (w.picked >= 0) w.picked else which(w.text) ?: if (Heard.yesOrNo(w.text) == false) names.lastIndex else null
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

    private fun asks(q: CallQuestion) = words.asks(q)
    private fun after(q: CallQuestion) = words.after(q, asked.trial)

    /** One question, answered and sent; null when nothing was made of what he said. */
    private fun answer(q: CallQuestion): Sent? = when (q.answer) {
        "yesNo" -> yesNo(q)
        "one" -> one(q)
        else -> written(q)
    }

    private fun one(q: CallQuestion): Sent? {
        var ask = asks(q)
        for (n in 1..TRIES) {
            val asking = Asking(words.plain(q.text), q.options, his = true, hisNames = true, answers = { Heard.option(it, q.options) >= 0 })
            val (choice, w) = until(asking, ask, words.oneOf(q.options)) { w ->
                (if (w.picked >= 0) w.picked else Heard.option(w.text, q.options)).takeIf { it >= 0 }?.let { it to w }
            } ?: return null
            given(q.options[choice], w, q, JSONObject().put("choice", choice)) { s ->
                Heard.option(s, q.options).takeIf { it >= 0 }?.let { it == choice }
            }?.let { return it }
            ask = words.oneOf(q.options)
        }
        return null
    }

    /** A plain yes or no is one; said in other words, it is read back first, and only his yes or his silence sends it. */
    private fun yesNo(q: CallQuestion): Sent? {
        var ask = words.plain(q.text)
        for (n in 1..TRIES) {
            val asking = Asking(words.plain(q.text), words.yesNo, his = true, answers = { Heard.meant(it) != null }, next = { said ->
                Heard.meant(said)?.let { if (it) words.yes else words.no }
                    ?.let { if (Heard.yesOrNo(said) != null) words.understood(it) else words.isIt(it) }.orEmpty()
            })
            val (yes, w) = until(asking, ask, words.yesOrNo) { w -> yes(w, Heard::meant)?.let { it to w } } ?: return null
            val name = if (yes) words.yes else words.no
            val answer = JSONObject().put("yes", yes)
            if (w.picked >= 0 || Heard.yesOrNo(w.text) != null) given(name, w, q, answer) { s ->
                // «Vale» to «Has dicho: no» is not another answer; «sí» may be.
                Heard.meant(s)?.let { if (it == yes) true else if (Heard.plain(s) in listOf("si", "yes", "no")) false else null }
            }?.let { return it }
            else {
                val reply = confirm(words.isIt(name), q, answer, w.locked)
                if (agreed(reply)) return by.send(q, answer, w.locked || reply.locked)
                why = CallWhy.NOT_UNDERSTOOD
            }
            ask = words.yesOrNo
        }
        return null
    }

    /** What he says to what was read back: a yes, or a silence that is one. Something said and not understood is neither. */
    private fun agreed(w: Words) = if (w.picked >= 0) w.picked == 0 else if (w.text.isBlank()) !w.unclear && !w.noisy else Heard.agrees(w.text)

    /** In a noise he was asked twice whether it is that, and nothing of it is a no. */
    private fun silentInNoise(w: Words) = w.picked < 0 && w.text.isBlank() && w.noisy

    /** What was understood, read back: he says whether it is that. */
    private fun reads(text: String) = Asking(text, words.yesNo, his = true, answers = { Heard.denies(it) || Heard.agrees(it) })

    /**
     * Sent, and told to him. Touched, there is nothing to take wrong: it goes first, as he may hang up at once. Said, it is
     * told first, and null when he says over it that it is something else: «sí… pero mañana». What he says over it and
     * tells neither is asked about. `same`: whether his words are that answer or another one.
     */
    private fun given(name: String, w: Words, q: CallQuestion, answer: JSONObject, same: (String) -> Boolean?): Sent? {
        if (w.picked >= 0) return by.send(q, answer, w.locked).also { by.say(words.chosen(name), his = true) }
        val text = words.understood(name)
        val reply = kept(q, answer, w.locked) {
            if (over()) Words("", w.locked).also { by.say(text, his = true) }
            else hear(Asking(text, his = true, answers = { Heard.denies(it) }), text, CORRECTS_MS)
        }
        var locked = w.locked || reply.locked
        val told = same(reply.text)
        val right = when {
            reply.text.isBlank() -> if (reply.unclear) null else true
            told != null -> told
            Heard.corrects(reply.text) -> false
            Heard.agrees(reply.text) -> true
            else -> null
        } ?: if (over()) true else kept(q, answer, locked) { hear(reads(text), words.right, CONFIRM_MS) }.let {
            locked = locked || it.locked
            agreed(it) || silentInNoise(it)
        }
        if (right) return by.send(q, answer, locked)
        why = CallWhy.NOT_UNDERSTOOD
        return null
    }

    /** When its voice fails as it tells him what it understood, what he said is not lost with it. */
    private fun <T> kept(q: CallQuestion, answer: JSONObject, locked: Boolean, does: () -> T): T = try {
        does()
    } catch (e: Cannot) {
        by.send(q, answer, locked)
        throw e
    }

    /**
     * What he says in his own words: read back, and sent unless he says it is not that. Anything else than a yes or his
     * silence is not taken for a yes either, once: what he said is asked again, and what he says then is read back too.
     * When he only went on with what he was saying, or there is no asking again, that is joined to it.
     */
    private fun written(q: CallQuestion): Sent? {
        var ask = words.plain(q.text)
        for (n in 1..TRIES) {
            val said = until(Asking(words.plain(q.text), his = true, next = { words.isIt(it.trim().take(MAX_ANSWER)) }), ask, ask, longestMs = LONG_MS) { it } ?: return null
            var text = said.text.trim().take(MAX_ANSWER)
            var locked = said.locked
            var reply: Words
            var more = 0
            while (true) {
                reply = confirm(words.isIt(text), q, JSONObject().put("text", text), locked)
                locked = locked || reply.locked
                // Asked no more, what he adds goes with it: «El martes. Sí, el miércoles».
                if (!reply.over && n < TRIES || reply.picked >= 0 || reply.text.isBlank() || Heard.denies(reply.text) || Heard.agrees(reply.text) || more++ >= GOES_ON) break
                text = "$text ${reply.text.trim()}".take(MAX_ANSWER)
            }
            val yes = agreed(reply) || silentInNoise(reply)
            val no = if (reply.picked >= 0) reply.picked == 1 else Heard.denies(reply.text)
            if (yes || (n == TRIES && !no)) return by.send(q, JSONObject().put("text", text), locked)
            ask = words.sayAgain
        }
        return null
    }

    /**
     * Reads back what it understood and hears what he says to it. His silence is a yes only when he could have said no: with
     * no sound, or with something said that was not understood, he is asked once more. Out of time, what he said is not lost
     * for want of a yes that nobody has to say.
     */
    private fun confirm(text: String, q: CallQuestion, answer: JSONObject, locked: Boolean): Words = kept(q, answer, locked) {
        if (over()) {
            by.say(text, his = true)
            return@kept Words("", locked)
        }
        val asking = reads(text)
        val said = hear(asking, text, CONFIRM_MS)
        if (said.picked >= 0 || said.text.isNotBlank() || over()) return@kept said
        if (said.flat && said.touch) {
            by.say("${words.silent} ${words.touch}")
            hear(asking.after(CallWhy.NO_MICROPHONE), "", CONFIRM_MS, TOUCHES_MS)
        } else if (said.noisy) hear(asking.after(CallWhy.NOT_UNDERSTOOD), words.right, CONFIRM_MS, TOUCHES_MS)
        // It may have been a cough: his silence is waited for no longer than the first time.
        else if (said.unclear) hear(asking, words.right, CONFIRM_MS)
        else said
    }

    companion object {
        /** How long it waits for him to begin to speak, and after reading back what it understood. */
        const val WAIT_MS = 7_000L
        const val CONFIRM_MS = 2_000L

        /** After «Has dicho: sí», only for what he had already begun to say. */
        const val CORRECTS_MS = 250L

        /** For his answer to be touched, when he could not be heard or understood. */
        const val TOUCHES_MS = 20_000L

        /** How long it listens at most: to a yes, a no or an option, and to an answer in his own words. */
        const val SHORT_MS = 10_000L
        const val LONG_MS = 90_000L
        private const val TRIES = 2

        /** How many times he can go on with what he was saying as it is read back. */
        private const val GOES_ON = 3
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
        trial -> t("Hola, soy Boni. Esto es una prueba.", "Hello, this is Boni. This is a test.")
        questions == 1 -> t("Hola, soy Boni. Tengo una pregunta para ti.", "Hello, this is Boni. I have a question for you.")
        else -> t("Hola, soy Boni. Tengo unas preguntas para ti.", "Hello, this is Boni. I have some questions for you.")
    }

    /** What is said before he has said anything. */
    fun first(asked: CallAsked) = listOf(hello(asked.questions.size, asked.trial), good)

    /** How a question is asked, with its options; and what is said of its answer. */
    fun asks(q: CallQuestion) = if (q.answer == "one") "${plain(q.text)} ${oneOf(q.options)}" else plain(q.text)
    fun after(q: CallQuestion, trial: Boolean): List<String> {
        val told = when (q.answer) {
            "yesNo" -> listOf(understood(yes), understood(no))
            "one" -> q.options.map(::understood)
            else -> listOf(isIt(""), right)
        }
        return told + if (trial) this.trial else saved
    }

    /** All that a call is likely to say, in its order, to be made before it is taken. */
    fun all(asked: CallAsked) = first(asked) + asked.questions.flatMap { listOf(asks(it)) + after(it, asked.trial) } + bye
    val good = t("¿Te viene bien ahora?", "Is now a good time?")
    val moment = t("¿Te viene bien ahora? Di sí o no.", "Is now a good time? Say yes or no.")
    val yesOrNo = t("Dime sí o no.", "Say yes or no.")
    val yes = t("sí", "yes")
    val no = t("no", "no")

    /** The two answers that can be touched, the yes first. */
    val yesNo = listOf(t("Sí", "Yes"), "No")
    fun understood(what: String) = t("Has dicho: ${plain(what)}.", "You said: ${plain(what)}.")
    fun chosen(what: String) = t("Has elegido: ${plain(what)}.", "You chose: ${plain(what)}.")

    /**
     * With nothing in it, what is the same whatever he said. It has no «si» nor «no» in it: his own over it would be taken
     * for its echo, and wait for its end.
     */
    fun isIt(what: String) = t("He entendido: ${plain(what)}. Corrígeme y lo cambio.", "I heard: ${plain(what)}. If I got it wrong, tell me.")
    val noise = t("Hay ruido y no te oigo bien.", "It is noisy and I cannot hear you well.")
    val closerOrTouch = t("Dilo más cerca o tócalo en la pantalla.", "Say it closer, or touch it on the screen.")
    val silent = t("No me llega sonido del micrófono.", "No sound comes from the microphone.")
    val touch = t("Toca tu respuesta en la pantalla.", "Touch your answer on the screen.")
    val right = t("¿Es correcto?", "Is that right?")
    val sayAgain = t("Dímelo otra vez.", "Tell me again.")
    val saved = t("Guardado.", "Saved.")
    val kept = t("Ahora no llego a tu servidor. Lo guardo aquí y lo mando en cuanto pueda.", "I cannot reach your server now. I will keep it here and send it as soon as I can.")
    val trial = t("Así suena. Guardo esta prueba una semana, para ver cómo ha ido.", "This is how it sounds. I keep this test for a week, to see how it went.")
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

    /** What is said in most calls; and all that has nothing of his nor of a question's, each as its voice is made. */
    val usual: List<String> by lazy {
        (listOf(VoiceLead.text(if (en) "en" else "es"), hello(1, false), hello(2, false), good, isIt(""), right, saved, bye) +
            listOf(yes, no).flatMap { listOf(understood(it), isIt(it)) } + listOf(moment, yesOrNo, sayAgain)).flatMap(::pieces).distinct()
    }
    val always: Set<String> by lazy {
        val rest = listOf(hello(1, true), trial, noise, closerOrTouch, silent, touch, kept, gone, refused, left, tooLong, deaf, whenCall) +
            CallRules.LATER.map(::until) + until("no") + whenToCall(CallRules.LATER.map(::later))
        (usual + rest.flatMap(::pieces)).toSet()
    }

    /** Without the marks that are not said, nor two stops at its end. */
    fun plain(text: String) = text.replace(MARKS, "").replace(Regex("\\s+"), " ").trim().trimEnd('.', ' ')

    companion object {
        /** What is made at once, for its voice to begin soon: a sentence, or a part of a long one. Marks alone are not said. */
        fun pieces(text: String): List<String> = text.split(Regex("(?<=[.!?…:])\\s+")).flatMap { s ->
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
