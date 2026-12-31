package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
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
import java.util.concurrent.Executors
import java.util.concurrent.Future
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
            if (call != null) Calls.finished(applicationContext, call, told = false)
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
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "boni:call")
        awake.acquire(CallRules.LASTS_MS + 60_000)
        WakeService.taken = true
        val voice = CallVoice(app, call)
        var told = false
        try {
            told = CallTalk(call.asked, voice).run() == CallTalk.End.LATER
        } catch (e: CallTalk.Ended) {
            // He hung up: what is left waits for him.
        } catch (e: CallVoice.Deaf) {
            Log.w(MainActivity.TAG, "call: no microphone")
            runCatching { voice.say(CallWords.of(call.asked.language).deaf) }
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "call: cut: $e")
        } finally {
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

/** The ears, the mouth and the line of a call (`CallTalk.Ports`), with the phone's own microphone and voice. */
class CallVoice(private val app: Context, private val call: LiveCall) : CallTalk.Ports {
    /** The microphone could not be opened. */
    class Deaf : Exception()

    private val language = call.asked.language
    private val hearing = Executors.newSingleThreadExecutor()
    private val lock = app.getSystemService(KeyguardManager::class.java)

    fun close() = hearing.shutdownNow().let { }

    private fun locked() = lock.isKeyguardLocked || lock.isDeviceLocked
    private fun check() {
        if (call.ended) throw CallTalk.Ended()
    }

    override fun now() = System.currentTimeMillis()

    override fun say(text: String) {
        check()
        call.listens = false
        Calls.redraw()
        // Made ready while it rang, the first thing is said at once.
        val ready = call.hello
        call.hello = null
        if (ready != null) return play(ready.get())
        for (s in text.split(Regex("(?<=[.!?…])\\s+")).filter(String::isNotBlank)) {
            check()
            play(Speech.get(app).speak(s, language))
        }
    }

    private fun play(said: Speech.Said) {
        val format = AudioFormat.Builder()
            .setSampleRate(said.rate)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()
        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            .setAudioFormat(format)
            .setBufferSizeInBytes(
                maxOf(AudioTrack.getMinBufferSize(said.rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), said.rate / 2),
            )
            .build()
        try {
            track.play()
            var at = 0
            while (at < said.pcm.size) {
                check()
                val n = track.write(said.pcm, at, minOf(said.rate / 5, said.pcm.size - at))
                if (n <= 0) return
                at += n
            }
            track.stop()
            // What was written is still to be heard: the microphone does not open over it.
            val frames = said.pcm.size / 2
            val end = now() + 2_000
            while (track.playbackHeadPosition in 1 until frames && now() < end) {
                check()
                Thread.sleep(20)
            }
        } finally {
            track.release()
        }
    }

    @SuppressLint("MissingPermission") // Looked at before it rang (Calls.phone); taken away, the system ends the app.
    private fun open(): AudioRecord {
        val least = AudioRecord.getMinBufferSize(Cutter.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val microphone = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION, Cutter.RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(least, Cutter.RATE * 2),
            )
        } catch (e: Exception) {
            throw Deaf()
        }
        if (microphone.state == AudioRecord.STATE_INITIALIZED) microphone.startRecording()
        if (microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING) return microphone
        microphone.release()
        throw Deaf()
    }

    private fun words(piece: ShortArray): Future<String> = hearing.submit<String> {
        val bytes = ByteBuffer.allocate(piece.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        piece.forEach(bytes::putShort)
        piece.fill(0)
        Voice.get(app).recognise(bytes.array())
    }

    override fun listen(waitMs: Long): CallTalk.Words {
        check()
        call.listens = true
        Calls.redraw()
        var locked = locked()
        val cutter = Cutter()
        val heard = ArrayList<Future<String>>()
        val samples = ShortArray(Cutter.RATE / 10)
        var listened = 0L
        val microphone = open()
        try {
            while (listened < LONGEST_MS) {
                check()
                val n = microphone.read(samples, 0, samples.size)
                if (n <= 0) break
                listened += n * 1000L / Cutter.RATE
                locked = locked || locked()
                cutter.push(samples, n).forEach { heard.add(words(it)) }
                if (!cutter.heard) {
                    if (listened >= waitMs) break
                } else if (cutter.silentMs >= Heard.rest("") && heard.all { it.isDone }) {
                    val text = heard.joinToString(" ") { it.get() }.trim()
                    // A noise that was no word: he has still to begin.
                    if (text.isEmpty() && listened < waitMs) continue
                    if (cutter.silentMs >= Heard.rest(text)) break
                }
            }
        } finally {
            samples.fill(0)
            microphone.release()
        }
        cutter.end()?.let { heard.add(words(it)) }
        val text = heard.joinToString(" ") { it.get() }.replace(Regex("\\s+"), " ").trim()
        check()
        return CallTalk.Words(text, locked || locked())
    }

    override fun send(q: CallQuestion, answer: JSONObject, locked: Boolean): CallTalk.Sent {
        check()
        if (call.asked.trial) return CallTalk.Sent(CallTalk.Sent.How.TRIAL)
        val body = CallRules.body(q, answer, locked)
        // Another account came in meanwhile: this answer is not for it.
        if (Shell.get(app).inAccount() != call.account) throw CallTalk.Ended()
        val said = CallRules.said(Shell.get(app).request("POST", "${CallRules.path(call.asked.id)}/answer", body.toString()))
        if (!said.reached) {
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

    override fun later(at: String) = Calls.later(app, call.asked, at)

    private companion object {
        /** The longest answer it listens to at once. */
        const val LONGEST_MS = 90_000L
    }
}
