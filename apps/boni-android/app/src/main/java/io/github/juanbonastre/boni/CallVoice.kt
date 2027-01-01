package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.FutureTask
import java.util.concurrent.LinkedBlockingDeque
import java.util.concurrent.PriorityBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * Boni's voice in a call, made before it is needed: a phone takes as long to make a sentence as to say half of it. What is
 * asked for now goes before what may be said later. It lives in memory, and goes with the call.
 */
class CallSpeech(
    private val language: String,
    private val phrase: ((language: String) -> Speech.Said)? = null,
    private val speak: (text: String, language: String) -> Speech.Said,
) {
    constructor(app: Context, language: String) :
        this(language, { Speech.get(app).phrase(it) }, { s, l -> Speech.get(app).call(s, l) })

    private val made = HashMap<String, FutureTask<Speech.Said>>()
    private val order = AtomicLong()
    private val lane = ThreadPoolExecutor(1, 1, 10, TimeUnit.SECONDS, PriorityBlockingQueue()).apply { allowCoreThreadTimeOut(true) }

    /** Asked for twice, it is made once. */
    private inner class Task(val later: Boolean, val at: Long, val of: FutureTask<*>) : Runnable, Comparable<Task> {
        override fun run() {
            if (!later || !waits(this)) of.run()
        }
        override fun compareTo(other: Task) = compareValuesBy(this, other, { it.later }, { it.at })
    }

    private fun make(of: FutureTask<*>, later: Boolean) {
        if (!of.isDone && !lane.isShutdown) lane.execute(Task(later, order.incrementAndGet(), of))
    }

    private var held = false
    private val waiting = ArrayList<Task>()

    @Synchronized
    private fun waits(one: Task) = held.also { if (it) waiting.add(one) }

    /**
     * While he speaks and is understood, nothing that can wait is begun: the phone has one processor for both, and he would
     * wait twice as long for his answer.
     */
    @Synchronized
    fun hold(on: Boolean) {
        if (held == on) return
        held = on
        if (!on && !lane.isShutdown) waiting.forEach(lane::execute)
        if (!on) waiting.clear()
    }

    /** For the recogniser to know his language (`VoiceLead`); null until it is made. */
    private val lead = FutureTask { VoiceLead.of(phrase?.invoke(language) ?: trimmed(speak(VoiceLead.text(language), language))) }

    init {
        make(lead, later = true)
    }

    fun lead(): FloatArray? = if (lead.isDone) runCatching { lead.get() }.getOrNull() else null

    @Synchronized
    fun of(piece: String, later: Boolean = false): Future<Speech.Said> {
        // One that failed is tried again.
        val kept = made[piece]?.takeUnless { it.isCancelled || it.isDone && runCatching { it.get() }.isFailure }
        val of = kept ?: FutureTask { trimmed(speak(piece, language)) }.also { made[piece] = it }
        if (kept == null || !later) make(of, later)
        return of
    }

    private var guessed = emptyList<String>()

    /** What it would say to what he has said so far: a guess before it that was not begun is let go. */
    @Synchronized
    fun guess(text: String) {
        val all = CallWords.pieces(text)
        val pieces = all.filter { it !in made || it in guessed }
        for (old in guessed - pieces.toSet()) if (made[old]?.cancel(false) == true) made.remove(old)
        guessed = pieces
        // Also those that waited for him to be understood.
        all.forEach { if (made[it]?.isDone != true) of(it) }
    }

    fun soon(texts: List<String>) = texts.flatMap(CallWords::pieces).forEach { of(it, later = true) }

    @Synchronized
    fun close() {
        lane.shutdownNow()
        waiting.clear()
        made.clear()
    }

    companion object {
        /** From what level it is a voice, and how much of the silence around it stays. */
        private const val LEAST = 300
        private const val BEFORE_MS = 40
        private const val AFTER_MS = 220

        /** The voice comes with almost a second of silence around each sentence: the talk would be slow for nothing. */
        fun trimmed(said: Speech.Said): Speech.Said {
            val x = ByteBuffer.wrap(said.pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            val loud = { i: Int -> x.get(i) > LEAST || x.get(i) < -LEAST }
            val first = (0 until x.remaining()).firstOrNull(loud) ?: return said
            val last = (x.remaining() - 1 downTo first).first(loud)
            val from = maxOf(0, first - said.rate * BEFORE_MS / 1000)
            val to = minOf(x.remaining(), last + said.rate * AFTER_MS / 1000)
            return Speech.Said(said.pcm.copyOfRange(from * 2, to * 2), said.rate)
        }
    }
}

/** The phone's microphone, open for as long as the call lasts: opened at each turn, his first word would be lost. */
private class CallMic(private val trace: CallTrace?) {
    private val heard = LinkedBlockingDeque<ShortArray>(KEPT)

    @Volatile private var closed = false
    @Volatile var failed: Throwable? = null
        private set
    @Volatile private var of: AudioRecord? = null

    init {
        thread(name = "call-mic") {
            try {
                listen()
            } catch (e: Throwable) {
                failed = e
            }
        }
    }

    /** The next moment of sound, or null when none came in `ms`. Whoever takes it clears it. */
    fun next(ms: Long): ShortArray? = heard.poll(ms, TimeUnit.MILLISECONDS)

    /** What was heard until now is for nobody. */
    fun clear() {
        while (true) (heard.poll() ?: return).fill(0)
    }

    /** The system keeps it from an app that it does not take to be in front, and gives nothing but silence. */
    fun silenced() = runCatching { of?.activeRecordingConfiguration?.isClientSilenced }.getOrNull() == true

    fun close() {
        closed = true
    }

    @SuppressLint("MissingPermission") // Looked at before it rang (Calls.phone); taken away, the system ends the app.
    private fun listen() {
        val least = AudioRecord.getMinBufferSize(Cutter.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val microphone = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION, Cutter.RATE, AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT, maxOf(least, Cutter.RATE * 2),
        )
        var echo: AcousticEchoCanceler? = null
        try {
            if (microphone.state == AudioRecord.STATE_INITIALIZED) microphone.startRecording()
            check(microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "it does not record" }
            of = microphone
            // A call's sound has it by itself on most phones; asked for, on the others too.
            echo = runCatching {
                if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(microphone.audioSessionId)?.apply { enabled = true } else null
            }.getOrNull()
            while (!closed) {
                val x = ShortArray(Cutter.RATE * CHUNK_MS / 1000)
                val n = microphone.read(x, 0, x.size)
                check(n > 0) { "it gave $n" }
                trace?.heard(x, n)
                while (!heard.offer(if (n == x.size) x else x.copyOf(n))) heard.poll()?.fill(0)
            }
        } finally {
            of = null
            runCatching { echo?.release() }
            microphone.release()
            clear()
        }
    }

    companion object {
        const val CHUNK_MS = 20

        /** What waits to be listened to, at most: two seconds. */
        private const val KEPT = 2_000 / CHUNK_MS
    }
}

/**
 * The ears, the mouth and the line of a call (`CallTalk.Ports`), with the phone's own microphone and voice. It hears while
 * it speaks: an answer given over its question is one, and Boni is quiet at once.
 */
class CallVoice(
    private val app: Context,
    private val call: LiveCall,
    private val recognise: (ByteArray, FloatArray?) -> String = { pcm, lead ->
        Voice.get(app).recognise(pcm, lead, english = call.asked.language == "en")
    },
) : CallTalk.Ports {
    private val speech = call.speech ?: CallSpeech(app, call.asked.language)
    private val hearing = Executors.newSingleThreadExecutor()
    private val around = Around()
    private var mic: CallMic? = null

    /** What goes to the server: hung up meanwhile, it goes on by itself, and what he said is not lost. */
    private val sending = Executors.newSingleThreadExecutor()
    private val lock = app.getSystemService(KeyguardManager::class.java)

    fun close() {
        mic?.close()
        speech.close()
        hearing.shutdownNow()
        sending.shutdown()
    }

    /** It has spoken already. */
    private var begun = false

    /** When he ended his last words, until Boni says something after them; 0 when it has. And what of it went already. */
    private var ended = 0L
    private var restMs = 0L
    private var readMs = 0L

    /** How long the last reading took: on a slow phone, what he says is not read again and again as he says it. */
    private var slowMs = 0L

    private fun locked() = lock.isKeyguardLocked || lock.isDeviceLocked
    private fun check() {
        if (call.ended) throw CallTalk.Ended()
    }

    private fun does(what: LiveCall.Does) {
        if (call.does == what) return
        call.does = what
        Calls.redraw()
    }

    override fun now() = System.currentTimeMillis()

    override fun soon(texts: List<String>) = speech.soon(texts)

    /** Open from the first word of Boni's: one that failed is tried again. */
    private fun ears(): CallMic = mic?.takeIf { it.failed == null } ?: CallMic(call.trace).also { mic = it }

    override fun say(text: String, his: Boolean) {
        check()
        ears()
        says(text, his)
        for (s in CallWords.pieces(text)) made(speech.of(s), null)?.let { play(it, null) }
    }

    private fun says(text: String, his: Boolean) {
        if (call.does != LiveCall.Does.WAITS) call.does = LiveCall.Does.SPEAKS
        call.words = LiveCall.Words(text, his)
        call.heard = ""
        call.trace?.add("says", "text" to text)
        Calls.redraw()
    }

    /** A listening, from when Boni begins to ask: what was heard so far, and whether that is enough to be quiet. */
    private inner class Ear(val asking: CallTalk.Asking, val saying: String, waitMs: Long, longestMs: Long) {
        val listening: Listening = Listening(waitMs, longestMs, ::rest, ::words).apply { tookMs = slowMs }
        private var looked = 0L

        /** How long a silence after that is the end of it. */
        fun rest(said: String): Int {
            val rest = Heard.rest(said)
            // «Sí,» may have a «pero» coming.
            return if (!asking.answers(clean(said))) rest else if (rest > Heard.RESTS_MS) Heard.RESTS_MS else ANSWERED_MS
        }

        private var guessed = ""

        /** When Boni's first word of it was heard. */
        var since = Long.MAX_VALUE

        /** How much voice there had been when Boni ended; while it speaks, all of it is over Boni's. */
        private var before = Int.MAX_VALUE

        /** What he says, without what came back of Boni's own. */
        fun clean(said: String): String =
            if (saying.isEmpty() || listening.voiceMs == 0 || before == 0) said
            else Heard.without(said, saying, before / SPOKEN_MS)

        /** The phone was locked at some moment of it. */
        var locked = locked()
            private set

        /** He spoke as soon as Boni began. */
        var over = false
            private set

        /** How loud what comes is and from what level it may be a voice, now and then: for a try's log. */
        private val levels = StringBuilder()
        private var chunks = 0

        private fun level(loud: Double, over: Double) {
            if (call.trace == null || chunks++ % LEVEL_CHUNKS != 0 || levels.length > MOST_LEVELS) return
            levels.append((loud * 10_000).toInt()).append('/').append((over * 10_000).toInt()).append(' ')
        }

        /** How it ended, in a try's log. */
        fun log(text: String) = call.trace?.add(
            "heard", "text" to text, "voice" to listening.voiceMs, "silent" to listening.silentMs, "noisy" to listening.noisy,
            "unclear" to listening.unclear, "flat" to listening.flat, "over" to over, "touched" to (asking.picked >= 0),
            "listened" to listening.ms, "levels" to levels.toString().trim(),
        )

        /** All that the microphone has given; true when there is no more to listen to. `boni`: how loud Boni is now. */
        fun hear(boni: Double, waitMs: Long = 0): Boolean {
            val mic = mic ?: return false
            var x = mic.next(waitMs)
            var done = false
            while (x != null && !done) {
                val loud = Loudness.raw(x.size) { i -> x!![i].toInt() }
                val least = around.over(boni, loud, his = listening.voiceMs > 0 && listening.silentMs < 1_000)
                level(loud, least)
                done = listening.push(x, x.size, least)
                if (boni == 0.0) call.loud = Loudness.seen(loud)
                x.fill(0)
                x = if (done) null else mic.next(0)
            }
            speech.hold(listening.voiceMs >= Turn.WORD_MS && (listening.silentMs < 400 || !listening.whole))
            if (now() - since in 0 until SOON_MS && listening.voiceMs >= TALKS_MS) over = true
            if (now() - looked >= 100) {
                looked = now()
                locked = locked || locked()
            }
            val said = if (echoed) "" else clean(listening.words)
            if (call.heard != said) {
                call.heard = said
                Calls.redraw()
            }
            // What Boni says to it takes its time to be made: it begins as he rests, with all of it read.
            if (said.isNotBlank() && said != guessed && listening.silentMs > 0 && listening.whole) {
                guessed = said
                asking.next?.let { speech.guess(it(said)) }
            }
            return done
        }

        /** He speaks over Boni: it lowers its voice, and is quiet once what he says is something. */
        val talks get() = listening.voiceMs >= TALKS_MS && listening.silentMs < 400
        val enough get() = asking.picked >= 0 || asking.cuts(clean(listening.words), saying)

        /** What was heard is Boni's own voice: none of it came after Boni ended, but for what a room holds of it. */
        val echoed get() = saying.isNotEmpty() && listening.voiceMs - minOf(before, listening.voiceMs) < ROOM_MS && asking.echoes(listening.words, saying)

        /** Boni is done: what there is of its own voice goes, unless he is talking over the end of it. */
        fun yours() {
            if (echoed && listening.silentMs >= ROOM_MS) listening.forget()
            before = listening.voiceMs
            listening.yours()
        }

        fun forget() {
            listening.forget()
            before = 0
            listening.yours()
        }
    }

    /** What is being made, once it is; he can hang up meanwhile, and it is not waited for without end. */
    private fun made(of: Future<Speech.Said>, ear: Ear?): Speech.Said? = try {
        val since = now()
        while (!of.isDone && now() - since < MAKES_MS) {
            check()
            // Nothing is said meanwhile: the screen says that it goes on.
            if (now() - since >= 200) does(LiveCall.Does.WAITS)
            if (ear == null) overheard(0.0, 10) else {
                ear.hear(0.0, 20)
                // He has answered already: it need not be said.
                if (ear.enough) break
            }
        }
        if (ear?.enough == true) null else of.get(0, TimeUnit.MILLISECONDS)
    } catch (e: ExecutionException) {
        throw CallTalk.Cannot(CallWhy.NO_VOICE, e.cause)
    } catch (e: TimeoutException) {
        throw CallTalk.Cannot(CallWhy.NO_VOICE, e)
    }

    /** Says it, and listens meanwhile with `ear`; true when he answered over it. */
    private fun play(said: Speech.Said, ear: Ear?): Boolean {
        if (said.pcm.isEmpty()) throw CallTalk.Cannot(CallWhy.NO_VOICE)
        // The loudspeaker takes a moment to be given: the first word is not lost to the ear's.
        val settles = now() + SETTLES_MS
        while (!begun && !call.sound.settled && now() < settles) {
            check()
            if (ear == null) overheard(0.0, 20) else ear.hear(0.0, 20)
        }
        begun = true
        does(LiveCall.Does.SPEAKS)
        val track = try {
            open(said.rate)
        } catch (e: Exception) {
            throw CallTalk.Cannot(CallWhy.NO_SOUND, e)
        }
        try {
            track.play()
            // Silence after it, as much as the track holds: a phone does not begin a track that is not full, nor counts
            // where it goes once it is stopped. So it is not, until all of the voice was heard.
            val all = said.pcm.copyOf(said.pcm.size + track.bufferSizeInFrames * 2)
            val frames = said.pcm.size / 2
            val played = CallPlayed(now())
            var at = 0
            var low = false
            var sounds = false
            while (track.playbackHeadPosition < frames) {
                check()
                val n = if (at == all.size) 0 else {
                    track.write(all, at, minOf(said.rate / 5, all.size - at), AudioTrack.WRITE_NON_BLOCKING)
                }
                val head = track.playbackHeadPosition
                if (n < 0 || played.stuck(now(), head)) throw CallTalk.Cannot(CallWhy.NO_SOUND)
                at += n
                if (head > 0 && !sounds) {
                    sounds = true
                    call.trace?.add("sounds", "ms" to frames * 1000L / said.rate)
                }
                if (head > 0 && ear != null && ear.since == Long.MAX_VALUE) ear.since = now()
                if (head > 0 && ended > 0) {
                    call.replies.add(LiveCall.Reply(restMs, readMs, now() - ended - restMs - readMs))
                    ended = 0
                }
                val loud = Loudness.at(said.pcm, head, said.rate / 20)
                call.loud = Loudness.seen(loud)
                if (ear == null) overheard(loud) else {
                    ear.hear(loud)
                    if (ear.enough) {
                        call.trace?.add("stops", "ms" to head * 1000L / said.rate)
                        return true
                    }
                    if (ear.talks != low) {
                        low = ear.talks
                        track.setVolume(if (low) LOW else 1f)
                    }
                }
                if (n == 0) Thread.sleep(10)
            }
            return false
        } finally {
            call.loud = 0f
            // Cut at once, not when what it holds is over.
            runCatching { track.pause() }
            track.release()
        }
    }

    /** While it says what has no answer, it only learns what there is around. */
    private fun overheard(boni: Double, waitMs: Long = 0) {
        val mic = mic ?: return
        var x = mic.next(waitMs)
        if (x == null && mic.failed != null) Thread.sleep(waitMs)
        while (x != null) {
            val one = x
            around.over(boni, Loudness.raw(one.size) { one[it].toInt() })
            one.fill(0)
            x = mic.next(0)
        }
    }

    private fun open(rate: Int): AudioTrack = AudioTrack.Builder()
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        .setAudioFormat(
            AudioFormat.Builder()
                .setSampleRate(rate)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build(),
        )
        .setBufferSizeInBytes(
            maxOf(AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), rate / 2),
        )
        .build()

    private fun words(piece: ShortArray): Future<String> = hearing.submit<String> {
        val bytes = ByteBuffer.allocate(piece.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        piece.forEach(bytes::putShort)
        piece.fill(0)
        val lead = speech.lead()?.takeIf { Voice.get(app).leads }
        val since = System.nanoTime()
        recognise(bytes.array(), lead).also {
            call.trace?.read(bytes.array(), lead != null, it, (System.nanoTime() - since) / 1_000_000)
        }
    }

    /** Its screen is open and shows the answers: a locked phone does not show his. */
    private fun touchable(asking: CallTalk.Asking) =
        asking.names.isNotEmpty() && Calls.changed != null && !(asking.hisNames && locked())

    override fun listen(waitMs: Long, longestMs: Long, asking: CallTalk.Asking, saying: String): CallTalk.Words {
        check()
        ears().clear()
        // Before the answers come to the screen.
        if (saying.isNotEmpty()) says(saying, asking.his)
        call.asking = asking
        return try {
            hear(if (asking.trouble != null && touchable(asking)) CallTalk.TOUCHES_MS else waitMs, longestMs, asking, saying)
        } catch (e: CallTalk.Cannot) {
            if (e.why != CallWhy.NO_MICROPHONE || !touchable(asking)) throw e
            touched(asking, longestMs)
        } catch (e: ExecutionException) {
            throw CallTalk.Cannot(CallWhy.CUT, e.cause)
        } catch (e: TimeoutException) {
            throw CallTalk.Cannot(CallWhy.CUT, e)
        } finally {
            speech.hold(false)
            call.asking = null
            call.loud = 0f
        }
    }

    private fun hear(waitMs: Long, longestMs: Long, asking: CallTalk.Asking, saying: String): CallTalk.Words {
        val ear = Ear(asking, saying, waitMs, longestMs)
        val listening = ear.listening
        for (s in CallWords.pieces(saying)) if (play(made(speech.of(s), ear) ?: break, ear)) break
        ear.yours()
        does(LiveCall.Does.LISTENS)
        var since = now()
        while (asking.picked < 0) {
            check()
            val before = listening.ms
            val done = ear.hear(0.0, 50)
            if (listening.ms != before) since = now()
            // What keeps it from hearing is told apart from his silence.
            val kept = listening.flat && listening.ms >= SILENCED_MS && mic?.silenced() == true
            if (kept || mic?.failed != null || now() - since >= STILL_MS) throw CallTalk.Cannot(CallWhy.NO_MICROPHONE, mic?.failed)
            if (!done) continue
            // Read only now, it turned out to be Boni's own voice: he has still to speak.
            if (!ear.echoed) break
            ear.forget()
        }
        val quiet = now() - listening.silentMs
        val text = if (asking.picked < 0) ear.clean(listening.text { read(it, asking) }) else ""
        check()
        ear.log(text)
        slowMs = listening.tookMs
        if (text.isNotBlank()) {
            // What he would have been waited for anyway is no time of the reading's, which goes on meanwhile.
            ended = quiet
            restMs = minOf(now() - quiet, ear.rest(text).toLong())
            readMs = now() - quiet - restMs
        }
        val answer = asking.names.getOrNull(asking.picked) ?: text
        if (answer.isNotBlank()) call.past = LiveCall.Past(asking.text, answer)
        return CallTalk.Words(text, ear.locked || locked(), listening.noisy, listening.flat, asking.picked, touchable(asking), ear.over, listening.unclear)
    }

    /** With no microphone, his answer can still be touched: he is told so first, and then it is waited for. */
    private fun touched(asking: CallTalk.Asking, longestMs: Long): CallTalk.Words {
        var locked = locked()
        val end = now() + if (asking.trouble == CallWhy.NO_MICROPHONE) minOf(CallTalk.TOUCHES_MS, longestMs) else 0
        while (asking.picked < 0 && now() < end) {
            check()
            Thread.sleep(50)
            locked = locked || locked()
        }
        return CallTalk.Words("", locked || locked(), flat = true, picked = asking.picked, touch = true)
    }

    /** The words of what was heard; the answers are still there to be touched, and a touch is not kept waiting for them. */
    private fun read(of: Future<String>, asking: CallTalk.Asking): String {
        val since = now()
        while (asking.picked < 0) {
            check()
            try {
                return of.get(50, TimeUnit.MILLISECONDS)
            } catch (e: TimeoutException) {
                if (now() - since >= MAKES_MS) throw e
                if (now() - since >= 200) does(LiveCall.Does.WAITS)
            }
        }
        return ""
    }

    override fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): CallTalk.Sent {
        check()
        if (call.asked.trial) return CallTalk.Sent(CallTalk.Sent.How.TRIAL)
        return asked { give(CallRules.body(q, answer, locked)) }
    }

    private fun give(body: JSONObject): CallTalk.Sent {
        // Another account came in meanwhile: this answer is not for it.
        if (Shell.get(app).inAccount() != call.account) throw CallTalk.Ended()
        val said = CallRules.said(Shell.get(app).request("POST", "${CallRules.path(call.asked.id)}/answer", body.toString()))
        if (!said.reached) {
            // It left while the server was asked: nothing of his is kept for it (A-61).
            if (Shell.get(app).inAccount() != call.account) throw CallTalk.Ended()
            CallAnswerWorker.keep(app, call.asked.id, body, call.account)
            return CallTalk.Sent(CallTalk.Sent.How.KEPT)
        }
        val next = CallRules.questions(said.body?.optJSONArray("questions")).orEmpty()
        return when {
            said.body == null -> CallTalk.Sent(CallTalk.Sent.How.REFUSED)
            said.body.optBoolean("taken") -> CallTalk.Sent(CallTalk.Sent.How.SAVED, next)
            else -> CallTalk.Sent(CallTalk.Sent.How.GONE, next)
        }
    }

    override fun later(at: String) = asked { Calls.later(app, call.asked, at) }

    /** What is asked of the server; he can hang up while it answers. */
    private fun <T> asked(what: () -> T): T = try {
        whole(sending.submit<T> { what() })
    } catch (e: ExecutionException) {
        throw e.cause as? CallTalk.Ended ?: CallTalk.Cannot(CallWhy.CUT, e.cause)
    } catch (e: TimeoutException) {
        throw CallTalk.Cannot(CallWhy.CUT, e)
    }

    private fun <T> whole(of: Future<T>): T {
        val end = now() + SENDS_MS
        while (true) {
            check()
            try {
                return of.get(50, TimeUnit.MILLISECONDS)
            } catch (e: TimeoutException) {
                if (now() >= end) throw e
                if (end - now() < SENDS_MS - 200) does(LiveCall.Does.WAITS)
            }
        }
    }

    internal companion object {
        /** A level is written down of one chunk in ten, five a second; and how many letters of them at most. */
        const val LEVEL_CHUNKS = 10
        const val MOST_LEVELS = 4_000

        /** When his words are already an answer, a short rest is the end of them. */
        const val ANSWERED_MS = 500

        /** What a word of Boni's takes, at the least. */
        const val SPOKEN_MS = 120

        /** What a room holds of a voice that has ended, and no word of his. */
        const val ROOM_MS = 150

        /** Voice for this long, over Boni's, is somebody talking; and how low Boni's goes then. */
        const val TALKS_MS = 200
        const val LOW = 0.35f

        /** Within this of Boni's first word, he was still saying what he was saying. */
        const val SOON_MS = 900

        /** A microphone that gives nothing at all for this long does not work. */
        const val STILL_MS = 4_000L

        /** The longest that its voice, or the words of what was heard, are waited for. */
        const val MAKES_MS = 20_000L

        /** The server answers or gives up well before (`Shell.request`). */
        const val SENDS_MS = 60_000L

        /** For the sound to go where it is to be heard. */
        const val SETTLES_MS = 2_000L

        /** With no sound at all for this long, whether the system took the microphone away is asked. */
        const val SILENCED_MS = 1_500L
    }
}
