package io.github.juanbonastre.boni

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Talks and hears in a call of Boni's (CallTalk, D-127), outside the page and with the phone locked. What is heard goes
 * from the microphone to the recogniser on this phone (Voice.kt), in memory, and is let go; only its words go to the
 * server, as the answer. Of a try, and of no other, the sound stays on the phone for a week (CallTrials.kt). The microphone is open all along (CallVoice.kt), so that his first word is never lost.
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
        if (call.asked.trial) call.trace = CallTrials.get(app).begin(call.asked.id)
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
            call.trace?.let {
                CallTrials.get(app).keep(call.asked.id, it, about(app, call))
                CallTrials.tell(app)
            }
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

    /** What is kept of a try beside what went on in it: with what it was heard and said, and how it ended. */
    private fun about(app: Context, call: LiveCall) = JSONObject()
        .put("language", call.asked.language)
        .put("ears", VoiceModel.PARAKEET.name)
        .put("voice", VoiceModel.SUPERTONIC.name)
        .put("app", app.packageManager.getPackageInfo(app.packageName, 0).versionName.orEmpty())
        .put("cores", Runtime.getRuntime().availableProcessors())
        .put("why", call.why?.name?.lowercase().orEmpty())
        .put("replies", JSONArray(call.replies.map { JSONObject().put("rest", it.rest).put("read", it.read).put("voice", it.voice) }))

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
