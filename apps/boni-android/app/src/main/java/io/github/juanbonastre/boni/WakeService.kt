package io.github.juanbonastre.boni

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import kotlin.concurrent.thread

/**
 * Listens for «Oye Boni» while it is on (`Wake`), with its notice always there to turn it off with a touch: swiped away
 * it comes back, and with Boni's notices blocked it does not listen. The sound goes from the microphone to
 * `WakeDetector` and nowhere else: this file has no network, no file and no words. The microphone is let go while the
 * page has it, during a call and with the battery saver, and the notice says so.
 */
class WakeService : Service() {
    @Volatile private var running = false
    private var worker: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // The notice's button: only this app can send it (the service is not exported). With no action, it was started, or the
        // notice was swiped away: it is shown again.
        if (intent?.action == OFF) Wake.get(this).on = false
        val may = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (!shown() || !may || !wanted(this)) {
            running = false
            changed?.invoke()
            stopSelf()
            return START_NOT_STICKY
        }
        if (!running) {
            running = true
            worker = thread(name = "wake") { listen() }
        }
        // Ended by the system, it is the assistant (BoniAssistant) that starts it again: only it may, from behind.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        hearing(false)
        Wake.get(this).drop()
        super.onDestroy()
    }

    /** The notice first, whatever comes next: Android ends an app that does not show it in time. */
    private fun shown(): Boolean = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            startForeground(ID, notice(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(ID, notice())
        }
        true
    } catch (e: Exception) {
        // Not allowed from where it was started (Android 14).
        Log.w(MainActivity.TAG, "wake: not started: $e")
        false
    }

    private fun notice(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, getString(R.string.wake_channel), NotificationManager.IMPORTANCE_LOW),
            )
        }
        val off = PendingIntent.getService(
            this, 0, Intent(this, WakeService::class.java).setAction(OFF), PendingIntent.FLAG_IMMUTABLE,
        )
        val again = PendingIntent.getService(this, 1, Intent(this, WakeService::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(getString(if (hears) R.string.wake_title else R.string.wake_rests))
            .setContentText(getString(R.string.wake_text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setDeleteIntent(again)
            .addAction(Notification.Action.Builder(null, getString(R.string.wake_off), off).build())
            .build()
    }

    /** The microphone is open for this now, or not: the notice and Ajustes say it. */
    private fun hearing(now: Boolean) {
        if (hears == now || (now && !running)) return
        hears = now
        if (running) getSystemService(NotificationManager::class.java).notify(ID, notice())
        changed?.invoke()
    }

    private fun listen() {
        val detector = try {
            WakeDetector(resources.openRawResource(R.raw.wake).use { it.readBytes() })
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "wake: no detector: $e")
            running = false
            stopSelf()
            return
        }
        // With the phone locked nothing is kept after the phrase: it rests a moment, not to ring for each one of a television's.
        var rest = 0L
        val samples = ShortArray(WakeDetector.RATE / 10)
        while (running) {
            val microphone = if (free()) open() else null
            if (microphone == null) {
                hearing(false)
                detector.forget()
                pause()
                continue
            }
            hearing(true)
            var well = true
            try {
                var reads = 0
                // Asked once a second: it is the system that answers. The page's microphone is told in here.
                while (running && !taken && (reads++ % 10 != 0 || free())) {
                    val n = microphone.read(samples, 0, samples.size)
                    well = n > 0
                    if (!well) break
                    // What follows the phrase is kept until the page comes for it, and the detector rests meanwhile.
                    if (Wake.get(this).after(samples, n)) continue
                    if (detector.hears(samples, n) && SystemClock.elapsedRealtime() > rest) {
                        detector.forget()
                        val locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
                        if (locked) rest = SystemClock.elapsedRealtime() + 10_000
                        heard(locked)
                    }
                }
            } finally {
                samples.fill(0)
                microphone.release()
                // Nobody goes on writing it: what was said after the phrase does not wait in here.
                if (!taken) Wake.get(this).drop()
            }
            if (!well) pause()
        }
    }

    /** Whether the microphone is there for this: its notice can be seen, nobody of Boni's has it, no call is on, and the battery is not being saved. */
    private fun free(): Boolean =
        !taken && seen(this) && getSystemService(AudioManager::class.java).mode == AudioManager.MODE_NORMAL &&
            !getSystemService(PowerManager::class.java).isPowerSaveMode

    private fun pause() = try {
        Thread.sleep(if (taken) 300 else 5_000)
    } catch (e: InterruptedException) {
        running = false
    }

    @SuppressLint("MissingPermission") // Asked in onStartCommand; taken away, the system ends the app.
    private fun open(): AudioRecord? {
        val least = AudioRecord.getMinBufferSize(WakeDetector.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val microphone = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION, WakeDetector.RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(least, WakeDetector.RATE),
            )
        } catch (e: Exception) {
            return null
        }
        if (microphone.state == AudioRecord.STATE_INITIALIZED) microphone.startRecording()
        if (microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING) return microphone
        microphone.release()
        return null
    }

    /** It was said: it is written down, it sounds, and Boni opens. */
    private fun heard(locked: Boolean) {
        Wake.get(this).heard(locked)
        try {
            val tone = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 50)
            tone.startTone(ToneGenerator.TONE_PROP_ACK, 150)
            thread {
                Thread.sleep(400)
                tone.release()
            }
        } catch (e: RuntimeException) {
            // With no sound to give, the screen says it.
        }
        BoniAssistant.open()
    }

    companion object {
        private const val CHANNEL = "wake"
        private const val ID = 81
        private const val OFF = "off"

        /** The page has the microphone (it dictates or talks): this lets it go. */
        @Volatile var taken = false

        /** The microphone is open for the phrase now. */
        @Volatile var hears = false
            private set

        /** Told when that changes, or it is turned off in its notice, while Boni's page is there. */
        @Volatile var changed: (() -> Unit)? = null

        /** Whether its notice would be seen: without it, nothing listens. */
        fun seen(context: Context): Boolean {
            val nm = context.getSystemService(NotificationManager::class.java)
            return nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        /** Turned on, by who is signed in now, in the phone's assistant: only that one can open Boni from behind. */
        private fun wanted(context: Context) =
            Wake.get(context).on && Shell.get(context).inAccount() != null && BoniAssistant.chosen(context)

        /** Starts or ends it, as `Wake.on`, the session and the phone's assistant say. */
        fun follow(context: Context) {
            val service = Intent(context, WakeService::class.java)
            if (!wanted(context)) {
                context.stopService(service)
                return
            }
            try {
                context.startForegroundService(service)
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "wake: not started: $e")
            }
        }
    }
}
