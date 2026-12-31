package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.concurrent.thread

/**
 * Talks and hears in a call of Boni's (CallTalk, D-127), outside the page and with the phone locked. What is heard goes
 * from the microphone to the recogniser on this phone (Voice.kt), in memory, and is let go; only its words go to the
 * server, as the answer. It takes turns: with the microphone open Boni is quiet, so it does not hear itself.
 */
class CallService : Service() {
    private val main = Handler(Looper.getMainLooper())

    /** The last time it was asked to start: stopped by it, it does not stop one that has just been asked for. */
    private var last = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        last = startId
        // The notice first, whatever comes next: Android ends an app that does not show it in time.
        val shown = shown()
        val call = Calls.live?.takeIf { it.at == LiveCall.At.TALKING }
        if (!shown || call == null) {
            if (call != null) {
                call.why = CallWhy.CUT
                Calls.finished(applicationContext, call, told = false)
            }
            if (of == null) stopSelf(startId)
        } else if (of !== call) {
            of = call
            thread(name = "call") { talk(call) }
        }
        return START_NOT_STICKY
    }

    private fun shown(): Boolean {
        Calls.channels(this)
        val phone = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
        // The microphone's own kind is refused when it was answered from the car or a headset with Boni closed; the
        // call's is not, and in a call it may be enough.
        val kinds = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            listOf(phone or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE, phone)
        } else {
            listOf(phone)
        }
        for (kind in kinds) {
            try {
                startForeground(Calls.GOING_ID, Calls.going(this), kind)
                return true
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "call: not in front as $kind: $e")
            }
        }
        return false
    }

    private fun talk(call: LiveCall) {
        val app = applicationContext
        val voice = CallVoice(app, call)
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "boni:call")
        awake.acquire(CallRules.LASTS_MS + 60_000)
        WakeService.taken = true
        var ear: CallEar? = null
        var told = false
        try {
            ear = CallEar(app, call)
            val talk = CallTalk(call.asked, voice)
            told = talk.run() == CallTalk.End.LATER
            call.why = talk.why
        } catch (e: CallTalk.Ended) {
            // He hung up: what is left waits for him.
        } catch (e: CallTalk.Cannot) {
            Log.w(MainActivity.TAG, "call: ${e.why}: ${e.cause}")
            call.why = e.why
            if (e.why == CallWhy.NO_MICROPHONE) runCatching { voice.say(CallWords.of(call.asked.language).deaf, his = false) }
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "call: cut: $e")
            call.why = CallWhy.CUT
        } finally {
            ear?.close()
            voice.close()
            awake.release()
            Calls.finished(app, call, told)
            main.post {
                // Another may have been taken as this one was ending.
                if (of === call) {
                    of = null
                    WakeService.taken = false
                    stopSelf(last)
                }
            }
        }
    }

    companion object {
        /** The one it is talking in. On the main thread. */
        @Volatile var of: LiveCall? = null
            private set
    }
}

/** Whether the phone is at his ear: there it is heard by the ear's own speaker, and the screen is dark to his cheek. */
private class CallEar(app: Context, private val call: LiveCall) : SensorEventListener {
    private val main = Handler(Looper.getMainLooper())
    private val sensors = app.getSystemService(SensorManager::class.java)
    private val dark = app.getSystemService(PowerManager::class.java).let {
        if (!it.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) null
        else it.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "boni:ear")
    }

    init {
        sensors.getDefaultSensor(Sensor.TYPE_PROXIMITY)?.let {
            sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL, main)
            dark?.acquire(CallRules.LASTS_MS + 60_000)
        }
    }

    override fun onSensorChanged(e: SensorEvent) {
        val near = e.values[0] < minOf(e.sensor.maximumRange, NEAR_CM)
        if (near == call.near) return
        call.near = near
        call.line?.settle()
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    fun close() {
        sensors.unregisterListener(this)
        // Not lit against his cheek, with the end's button under it.
        if (dark?.isHeld == true) dark.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
    }

    private companion object {
        const val NEAR_CM = 5f
    }
}

/** The ears, the mouth and the line of a call (`CallTalk.Ports`), with the phone's own microphone and voice. */
class CallVoice(private val app: Context, private val call: LiveCall) : CallTalk.Ports {
    private val language = call.asked.language
    private val hearing = Executors.newSingleThreadExecutor()
    private val speaking = Executors.newSingleThreadExecutor()

    /** What goes to the server: hung up meanwhile, it goes on by itself, and what he said is not lost. */
    private val sending = Executors.newSingleThreadExecutor()
    private val lock = app.getSystemService(KeyguardManager::class.java)

    fun close() {
        hearing.shutdownNow()
        speaking.shutdownNow()
        sending.shutdown()
    }

    /** It has spoken already. */
    private var begun = false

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

    override fun say(text: String, his: Boolean) {
        check()
        if (call.does != LiveCall.Does.WAITS) call.does = LiveCall.Does.SPEAKS
        call.words = LiveCall.Words(text, his)
        Calls.redraw()
        // Made ready while it rang, the first thing is said at once.
        val ready = call.hello
        call.hello = null
        if (ready != null) return play(made(ready))
        for (s in CallWords.pieces(text)) {
            check()
            play(made(speaking.submit<Speech.Said> { Speech.get(app).speak(s, language) }))
        }
    }

    /** What is being made, once it is; he can hang up meanwhile, and it is not waited for without end. */
    private fun made(of: Future<Speech.Said>): Speech.Said = try {
        whole(of)
    } catch (e: ExecutionException) {
        throw CallTalk.Cannot(CallWhy.NO_VOICE, e.cause)
    } catch (e: TimeoutException) {
        throw CallTalk.Cannot(CallWhy.NO_VOICE, e)
    }

    private fun <T> whole(of: Future<T>, longestMs: Long = MAKES_MS): T {
        val end = now() + longestMs
        while (true) {
            check()
            try {
                return of.get(200, TimeUnit.MILLISECONDS)
            } catch (e: TimeoutException) {
                if (now() >= end) throw e
                // Nothing is heard meanwhile: the screen says that it goes on.
                does(LiveCall.Does.WAITS)
            }
        }
    }

    private fun play(said: Speech.Said) {
        if (said.pcm.isEmpty()) throw CallTalk.Cannot(CallWhy.NO_VOICE)
        // The loudspeaker takes a moment to be given: the first word is not lost to the ear's.
        val settles = now() + SETTLES_MS
        while (!begun && !call.sound.settled && now() < settles) {
            check()
            Thread.sleep(20)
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
            while (track.playbackHeadPosition < frames) {
                check()
                val n = if (at == all.size) 0 else {
                    track.write(all, at, minOf(said.rate / 5, all.size - at), AudioTrack.WRITE_NON_BLOCKING)
                }
                if (n < 0 || played.stuck(now(), track.playbackHeadPosition)) throw CallTalk.Cannot(CallWhy.NO_SOUND)
                at += n
                call.loud = Loudness.at(said.pcm, track.playbackHeadPosition, said.rate / 20)
                if (n == 0) Thread.sleep(20)
            }
        } finally {
            call.loud = 0f
            track.release()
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

    @SuppressLint("MissingPermission") // Looked at before it rang (Calls.phone); taken away, the system ends the app.
    private fun microphone(): AudioRecord {
        val least = AudioRecord.getMinBufferSize(Cutter.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val microphone = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION, Cutter.RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(least, Cutter.RATE * 2),
            )
        } catch (e: Exception) {
            throw CallTalk.Cannot(CallWhy.NO_MICROPHONE, e)
        }
        if (microphone.state == AudioRecord.STATE_INITIALIZED) runCatching { microphone.startRecording() }
        if (microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING) return microphone
        microphone.release()
        throw CallTalk.Cannot(CallWhy.NO_MICROPHONE)
    }

    private fun words(piece: ShortArray): Future<String> = hearing.submit<String> {
        val bytes = ByteBuffer.allocate(piece.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        piece.forEach(bytes::putShort)
        piece.fill(0)
        Voice.get(app).recognise(bytes.array())
    }

    /** Its screen is open and shows the answers: a locked phone does not show his. */
    private fun touchable(asking: CallTalk.Asking) =
        asking.names.isNotEmpty() && Calls.changed != null && !(asking.hisNames && locked())

    override fun listen(waitMs: Long, longestMs: Long, asking: CallTalk.Asking): CallTalk.Words {
        check()
        call.asking = asking
        does(LiveCall.Does.LISTENS)
        return try {
            // Told what went wrong, he has time to read it and to look for the answer.
            hear(if (asking.trouble != null && touchable(asking)) TOUCHES_MS else waitMs, longestMs, asking)
        } catch (e: CallTalk.Cannot) {
            if (e.why != CallWhy.NO_MICROPHONE || !touchable(asking)) throw e
            touched(asking, longestMs)
        } catch (e: ExecutionException) {
            throw CallTalk.Cannot(CallWhy.CUT, e.cause)
        } catch (e: TimeoutException) {
            throw CallTalk.Cannot(CallWhy.CUT, e)
        } finally {
            call.asking = null
            call.loud = 0f
        }
    }

    /** With no microphone, his answer can still be touched: he is told so first, and then it is waited for. */
    private fun touched(asking: CallTalk.Asking, longestMs: Long): CallTalk.Words {
        var locked = locked()
        val end = now() + if (asking.trouble == CallWhy.NO_MICROPHONE) minOf(TOUCHES_MS, longestMs) else 0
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
                return of.get(100, TimeUnit.MILLISECONDS)
            } catch (e: TimeoutException) {
                if (now() - since >= MAKES_MS) throw e
                if (now() - since >= 200) does(LiveCall.Does.WAITS)
            }
        }
        return ""
    }

    private fun hear(waitMs: Long, longestMs: Long, asking: CallTalk.Asking): CallTalk.Words {
        var locked = locked()
        val listening = Listening(waitMs, longestMs, ::words)
        val samples = ShortArray(Cutter.RATE / 10)
        val microphone = microphone()
        try {
            do {
                check()
                val n = microphone.read(samples, 0, samples.size)
                // The system keeps it from an app that it does not take to be in front, and gives nothing but silence.
                val kept = listening.flat && listening.ms >= SILENCED_MS && microphone.activeRecordingConfiguration?.isClientSilenced == true
                if (n <= 0 || kept) throw CallTalk.Cannot(CallWhy.NO_MICROPHONE)
                call.loud = Loudness.of(n) { samples[it].toInt() }
                locked = locked || locked()
            } while (asking.picked < 0 && !listening.push(samples, n))
        } finally {
            samples.fill(0)
            microphone.release()
        }
        val text = if (asking.picked < 0) listening.text { read(it, asking) } else ""
        check()
        return CallTalk.Words(text, locked || locked(), listening.noisy, listening.flat, asking.picked, touchable(asking))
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
        whole(sending.submit<T> { what() }, SENDS_MS)
    } catch (e: ExecutionException) {
        throw e.cause as? CallTalk.Ended ?: CallTalk.Cannot(CallWhy.CUT, e.cause)
    } catch (e: TimeoutException) {
        throw CallTalk.Cannot(CallWhy.CUT, e)
    }

    private companion object {
        /** The longest that its voice, or the words of what was heard, are waited for. */
        const val MAKES_MS = 20_000L

        /** The server answers or gives up well before (`Shell.request`). */
        const val SENDS_MS = 60_000L

        /** For the sound to go where it is to be heard. */
        const val SETTLES_MS = 2_000L

        /** For his answer to be touched, when he could not be heard. */
        const val TOUCHES_MS = 20_000L

        /** With no sound at all for this long, whether the system took the microphone away is asked. */
        const val SILENCED_MS = 1_500L
    }
}
