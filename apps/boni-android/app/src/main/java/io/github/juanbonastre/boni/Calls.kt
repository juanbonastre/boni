package io.github.juanbonastre.boni

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.telecom.CallAudioState
import android.telecom.Connection
import android.telecom.ConnectionRequest
import android.telecom.ConnectionService
import android.telecom.DisconnectCause
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.util.Log
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/** The call there is now, from when it rings until it is over. */
class LiveCall(val asked: CallAsked, val account: String?) {
    enum class At { RINGING, NOT_NOW, TALKING, OVER }

    @Volatile var at = At.RINGING

    /** Hung up: whatever is being said or heard stops. */
    @Volatile var ended = false

    /** What Boni does while it is on: its voice takes a moment to be made. */
    enum class Does { WAITS, SPEAKS, LISTENS }

    @Volatile var does = Does.WAITS

    /** What it says, to be read too; `his`: it carries what is asked or what he said, and a locked phone does not show it. */
    class Words(val text: String, val his: Boolean)

    @Volatile var words = Words("", his = false)

    /** What he is being listened to for, with the answers he can touch; null while he is not. */
    @Volatile var asking: CallTalk.Asking? = null

    /** How loud what is being said is, Boni's or his, from 0 to 1: its screen moves with it. */
    @Volatile var loud = 0f

    /** Why it could not go on: its screen says it, and stays longer. */
    @Volatile var why: CallWhy? = null

    @Volatile var speaker = false
    val sound = CallSound()

    /** The phone is at his ear; and the headset or the car, if any, had time to take it. On the main thread. */
    var near = false
    var waited = false
    @Volatile var talked = false
    @Volatile var line: BoniLine? = null

    /** The system let it be seen and heard. */
    @Volatile var shown = false

    /** He is unlocking the phone to turn it off for good: until then nothing gives it up for left without an answer. */
    @Volatile var unlocksUntil = 0L

    /** What is being heard of what he says, to be read as he says it. */
    @Volatile var heard = ""

    /** The last that was asked and what he answered, which a locked phone does not show: it stays over what comes next. */
    class Past(val asked: String, val answer: String)

    @Volatile var past: Past? = null

    /** What goes on in it, kept to be looked at later: only of a try (CallTrials, D-186). */
    @Volatile var trace: CallTrace? = null

    /** How he said at its end that it went, by its place in `CallTrials.MARKS`; on the main thread. */
    var mark = -1

    /** What is said first, made ready while it rings; and how long he waited each time for Boni to answer, in ms. */
    @Volatile var speech: CallSpeech? = null
    val replies = CopyOnWriteArrayList<Reply>()

    /** What a wait of his went in, in ms: to know that he had ended, to understand him, and for Boni's voice to begin. */
    class Reply(val rest: Long, val read: Long, val voice: Long)
}

/**
 * Boni's calls on this phone (docs/llamadas.md, D-127). The server says that one is to ring (BoniPushService); this asks
 * it for the call, looks at whether the phone can take it, and rings as a call of the app's own (`TelecomManager`, self
 * managed): over the lock, on the headset or the car, and never over another call. Each thing that happens to it is told to
 * the server, which decides what follows: a notice, another try, or nothing. A call lives in memory only.
 */
object Calls {
    private const val RINGING_CHANNEL = "calls"
    const val GOING_CHANNEL = "calls-going"
    private const val RINGING_ID = 373
    const val GOING_ID = 374
    private const val WHY_ID = 377

    private val main = Handler(Looper.getMainLooper())

    /** What is told to the server, in its order; and the server's calls, which wait for it. */
    private val telling = Executors.newSingleThreadExecutor()
    private val asking = Executors.newSingleThreadExecutor()

    @Volatile var live: LiveCall? = null
        internal set

    /** A try was asked for, and is to ring in a moment. */
    @Volatile private var coming = false

    /** The last one, while it says why it could not go on: its screen may be made again meanwhile. */
    @Volatile var left: LiveCall? = null
        private set

    /** Its screen, while there is one. On the main thread. */
    @Volatile var changed: (() -> Unit)? = null

    fun redraw() {
        main.post { changed?.invoke() }
    }

    // ---------- from the server ----------
    /** A push: one is to ring, or it stops, as it was answered elsewhere or turned off. */
    fun told(ctx: Context, push: CallPush) {
        val app = ctx.applicationContext
        if (push.until == null) {
            main.post {
                val c = live
                if (c?.asked?.id == push.id && c.at == LiveCall.At.RINGING) over(app, c, DisconnectCause.ANSWERED_ELSEWHERE)
            }
            return
        }
        // With no answer from the server, a job goes on asking for as long as it may still ring (CallWorker).
        asking.execute { if (prepare(app, push)) CallWorker.later(app, push) }
    }

    /** Asks for the call and rings; true when the server was not reached and it is worth trying again. */
    fun prepare(app: Context, push: CallPush): Boolean {
        val shell = Shell.get(app)
        val account = shell.inAccount() ?: return false
        val until = push.until ?: return false
        // The same message twice.
        if (live?.asked?.id == push.id) return false
        if (System.currentTimeMillis() > until) return false
        val given = CallRules.said(shell.request("GET", CallRules.path(push.id), null))
        if (!given.reached) return true
        val asked = CallRules.asked(given.body) ?: return false
        val why = if (live != null) "in-call" else CallRules.refusal(phone(app))
        if (why != null) {
            Log.i(MainActivity.TAG, "call: not rung, $why")
            tell(app, asked, JSONObject().put("what", "refused").put("why", why))
            return false
        }
        val may = CallRules.said(shell.request("POST", CallRules.path(asked.id), JSONObject().put("what", "ringing").toString()))
        if (!may.reached) return true
        if (may.body?.optBoolean("ok") == true) main.post { ring(app, LiveCall(asked, account)) }
        return false
    }

    /** What happened, told to the server in its order. Without network it is not kept: the server gives it up by itself. */
    fun tell(app: Context, asked: CallAsked, what: JSONObject) {
        if (asked.trial) return
        telling.execute { Shell.get(app).request("POST", CallRules.path(asked.id), what.toString()) }
    }

    /** He puts it off, and waits to hear whether the server knows. */
    fun later(app: Context, asked: CallAsked, at: String): Boolean {
        if (asked.trial) return true
        val what = JSONObject().put("what", "later").put("when", at).toString()
        return telling.submit<Boolean> {
            CallRules.said(Shell.get(app).request("POST", CallRules.path(asked.id), what)).body?.optBoolean("ok") == true
        }.get()
    }

    // ---------- what the phone lets ----------
    fun phone(app: Context): CallRules.Phone {
        val nm = app.getSystemService(NotificationManager::class.java)
        val audio = app.getSystemService(AudioManager::class.java)
        channels(app)
        return CallRules.Phone(
            silent = audio.ringerMode == AudioManager.RINGER_MODE_SILENT ||
                nm.currentInterruptionFilter > NotificationManager.INTERRUPTION_FILTER_ALL,
            inCall = audio.mode != AudioManager.MODE_NORMAL,
            microphone = app.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            voices = Voice.get(app).state().optBoolean("ready") && Speech.get(app).state().optBoolean("ready"),
            seen = nm.areNotificationsEnabled() &&
                nm.getNotificationChannel(RINGING_CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE,
        )
    }

    private fun overLock(app: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
        app.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    /** `CallsPhone` in host.ts. */
    fun state(app: Context): JSONObject = phone(app).let {
        JSONObject().put("allowed", it.microphone).put("seen", it.seen).put("screen", overLock(app)).put("voices", it.voices)
    }

    /** The phone's own page where an app is let show itself over the lock (Android 14). */
    fun openScreenSetting(ctx: Context) {
        val app = Uri.fromParts("package", ctx.packageName, null)
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT
        } else {
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS
        }
        ctx.startActivity(Intent(action, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** One to hear how it goes, in a few seconds, to lock the phone meanwhile: "" or why it cannot. It is kept (CallTrials). */
    fun tryOne(ctx: Context, language: String): String {
        val app = ctx.applicationContext
        val why = if (live != null) "in-call" else CallRules.refusal(phone(app))
        if (why != null) return why
        // Asked for twice, it is one.
        if (coming) return ""
        coming = true
        val question = CallQuestion("prueba", 0, "text", app.getString(R.string.call_trial_question), emptyList())
        val asked = CallAsked(
            UUID.randomUUID().toString(), app.getString(R.string.call_trial), 0, language, CallRules.LATER, "prueba", listOf(question),
            trial = true,
        )
        val account = Shell.get(app).inAccount()
        val call = LiveCall(asked, account).also { ready(app, it) }
        main.postDelayed({
            coming = false
            if (live == null && Shell.get(app).inAccount() == account) ring(app, call) else call.speech?.close()
        }, TRIAL_MS)
        return ""
    }

    // ---------- the call ----------
    private fun handle(app: Context) = PhoneAccountHandle(ComponentName(app, CallLine::class.java), "boni")

    private fun ring(app: Context, call: LiveCall) {
        // Its account left meanwhile, or another came first.
        if (call.account == null || Shell.get(app).inAccount() != call.account) return
        if (live != null) return refused(app, call)
        live = call
        left = null
        app.getSystemService(NotificationManager::class.java).cancel(WHY_ID)
        try {
            val telecom = app.getSystemService(TelecomManager::class.java)
            telecom.registerPhoneAccount(
                PhoneAccount.builder(handle(app), "Boni").setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED).build(),
            )
            val from = Bundle().apply {
                putParcelable(TelecomManager.EXTRA_INCOMING_CALL_ADDRESS, Uri.fromParts("boni", "boni", null))
            }
            telecom.addNewIncomingCall(handle(app), from)
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "call: the phone did not take it: $e")
            return refused(app, call, "other")
        }
        // The system asks CallLine for it in a moment, and then to be shown; one it never does is not left there, nor told
        // as one that he did not take.
        main.postDelayed({ if (live === call && !call.shown && call.at == LiveCall.At.RINGING) refused(app, call, "other") }, TAKEN_MS)
    }

    /** The phone would not ring: another call is on, or the system said no. */
    fun refused(app: Context, call: LiveCall, why: String = "in-call") {
        tell(app, call.asked, JSONObject().put("what", "refused").put("why", why))
        over(app, call, DisconnectCause.ERROR)
    }

    /** The system is ready for it to be seen and heard. */
    fun shows(app: Context, call: LiveCall) {
        if (live !== call || call.at != LiveCall.At.RINGING || call.shown) return
        call.shown = true
        ready(app, call)
        app.getSystemService(NotificationManager::class.java).notify(RINGING_ID, ringing(app, call))
        main.postDelayed({
            if (live === call && call.at == LiveCall.At.RINGING) {
                tell(app, call.asked, JSONObject().put("what", "missed"))
                over(app, call, DisconnectCause.MISSED)
            }
        }, CallRules.RINGS_MS)
    }

    /** What it is to hear and to say, made beforehand: asked for while it rings, or before. */
    private fun ready(app: Context, call: LiveCall) {
        if (call.speech != null) return
        call.speech = CallSpeech(app, call.asked.language).apply { soon(CallWords.of(call.asked.language).all(call.asked)) }
        Voice.get(app).ready()
    }

    /** Taken: on its screen, on the headset or in the car. */
    fun answer(app: Context) {
        val call = live ?: return
        if (call.at != LiveCall.At.RINGING) return
        call.at = LiveCall.At.TALKING
        call.talked = true
        silence(app)
        tell(app, call.asked, JSONObject().put("what", "answered"))
        call.line?.setActive()
        call.line?.settle()
        main.postDelayed({
            call.waited = true
            call.line?.settle()
        }, CallSound.GIVEN_MS)
        try {
            app.startForegroundService(Intent(app, CallService::class.java))
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "call: cannot talk from here: $e")
            call.why = CallWhy.CUT
            hangUp(app)
        }
        redraw()
    }

    /** «Ahora no»: it stops ringing, and its screen asks when. */
    fun notNow(app: Context) {
        val call = live ?: return
        if (call.at != LiveCall.At.RINGING) return
        // A try does not ring again: there is nothing to choose.
        if (call.asked.trial) return over(app, call, DisconnectCause.REJECTED)
        call.at = LiveCall.At.NOT_NOW
        silence(app)
        drop(call, DisconnectCause.REJECTED)
        redraw()
        waits(app, call)
    }

    /** Nothing chosen in a while: what is asked waits, with its notice. */
    private fun waits(app: Context, call: LiveCall) {
        main.postDelayed({
            if (live === call && call.at == LiveCall.At.NOT_NOW) {
                if (System.currentTimeMillis() < call.unlocksUntil) waits(app, call) else unsaid(app)
            }
        }, CHOOSES_MS)
    }

    /** He begins to unlock the phone for `never`, or leaves it. */
    fun unlocks(call: LiveCall, begins: Boolean) {
        call.unlocksUntil = if (begins) System.currentTimeMillis() + UNLOCKS_MS else 0
    }

    /** He did not say when: the server leaves the notice. */
    fun unsaid(app: Context) {
        val call = live ?: return
        if (call.at != LiveCall.At.NOT_NOW || System.currentTimeMillis() < call.unlocksUntil) return
        tell(app, call.asked, JSONObject().put("what", "over"))
        over(app, call, DisconnectCause.REJECTED)
    }

    /** When he chose, on its screen. */
    fun chose(app: Context, at: String) {
        val call = live ?: return
        if (call.at != LiveCall.At.NOT_NOW) return
        tell(app, call.asked, JSONObject().put("what", "later").put("when", at))
        over(app, call, DisconnectCause.REJECTED)
    }

    /**
     * «No me llames más para esto», with the phone unlocked: its automation is turned off, as in Automatizaciones. Also
     * when unlocking it took so long that the call was given up: it is what he asked for. `done` is always told.
     */
    fun never(app: Context, call: LiveCall, done: (Boolean) -> Unit) {
        // While the server is asked, and no more: it answers or gives up well before.
        unlocks(call, begins = true)
        telling.execute {
            val body = JSONObject().put("enabled", false).toString()
            val r = Shell.get(app).request("PUT", "api/agent/automations/${call.asked.automation}/enabled", body)
            val ok = CallRules.said(r).body?.has("enabled") == true
            main.post {
                unlocks(call, begins = false)
                if (live === call) if (ok) over(app, call, DisconnectCause.REJECTED) else unsaid(app)
                done(ok)
            }
        }
    }

    fun hangUp(app: Context) {
        val call = live ?: return
        if (call.at != LiveCall.At.TALKING) return
        // CallService stops at this and says that it is over; without it, nobody else would.
        call.ended = true
        if (CallService.of !== call) finished(app, call, told = false)
    }

    /** The talk ended; `told`: the server knows already how. */
    fun finished(app: Context, call: LiveCall, told: Boolean) {
        if (!told) tell(app, call.asked, JSONObject().put("what", "over"))
        main.post { over(app, call, DisconnectCause.LOCAL) }
    }

    /** Nothing is left of it on the phone. On the main thread. */
    private fun over(app: Context, call: LiveCall, cause: Int) {
        call.ended = true
        call.at = LiveCall.At.OVER
        if (live === call) {
            live = null
            silence(app)
        }
        call.speech?.close()
        // Its voice is at hand now; another call, or the next, has it to itself.
        if (call.talked) Speech.get(app).usual(call.asked.language) { live == null && !coming }
        drop(call, cause)
        // CallService stops by itself: stopped before it shows its notice, Android would end the app.
        redraw()
        val why = call.why ?: return
        left = call
        main.postDelayed({ if (left === call) left = null }, EXPLAINS_MS)
        // Answered from a headset or with its screen left, there is none to say it.
        if (changed == null) app.getSystemService(NotificationManager::class.java).notify(WHY_ID, ended(app, why))
    }

    /** Why it could not go on, in the words of its screen. */
    fun said(ctx: Context, why: CallWhy): String = ctx.getString(
        when (why) {
            CallWhy.NO_VOICE -> R.string.call_why_no_voice
            CallWhy.NO_SOUND -> R.string.call_why_no_sound
            CallWhy.NO_MICROPHONE -> R.string.call_why_no_microphone
            CallWhy.NOISE -> R.string.call_why_noise
            CallWhy.NOT_UNDERSTOOD -> R.string.call_why_not_understood
            CallWhy.NOT_SAVED -> R.string.call_why_not_saved
            CallWhy.TOO_LONG -> R.string.call_why_too_long
            CallWhy.CUT -> R.string.call_why_cut
        },
    )

    private fun drop(call: LiveCall, cause: Int) {
        call.line?.let {
            it.setDisconnected(DisconnectCause(cause))
            it.destroy()
        }
        call.line = null
    }

    private fun silence(app: Context) = app.getSystemService(NotificationManager::class.java).cancel(RINGING_ID)

    /** The account left the phone: its call and what was kept of one go with it (A-61). */
    fun forget(ctx: Context) {
        val app = ctx.applicationContext
        CallAnswerWorker.forget(app)
        CallTrials.get(app).forget()
        main.post {
            live?.let { over(app, it, DisconnectCause.CANCELED) }
            left = null
            app.getSystemService(NotificationManager::class.java).cancel(WHY_ID)
        }
    }

    // ---------- its notices ----------
    fun channels(app: Context) {
        val nm = app.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(RINGING_CHANNEL) != null) return
        val rings = NotificationChannel(RINGING_CHANNEL, app.getString(R.string.call_channel), NotificationManager.IMPORTANCE_HIGH)
        rings.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(),
        )
        rings.enableVibration(true)
        nm.createNotificationChannel(rings)
        nm.createNotificationChannel(
            NotificationChannel(GOING_CHANNEL, app.getString(R.string.call_going_channel), NotificationManager.IMPORTANCE_LOW),
        )
    }

    /** What is seen before it is taken: the name he gave it, or «Una pregunta». */
    fun name(ctx: Context, asked: CallAsked): String = asked.name.ifEmpty { ctx.getString(R.string.call_name) }

    private fun screen(app: Context, action: String?, code: Int): PendingIntent = PendingIntent.getActivity(
        app, code, CallActivity.intent(app, action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** A volume key while it rings: no more sound, and it can still be taken. */
    fun hush(app: Context, call: LiveCall) {
        if (live !== call || call.at != LiveCall.At.RINGING) return
        app.getSystemService(NotificationManager::class.java).notify(RINGING_ID, ringing(app, call, quiet = true))
    }

    private fun ringing(app: Context, call: LiveCall, quiet: Boolean = false): Notification {
        val see = screen(app, null, 0)
        val answer = screen(app, CallActivity.ANSWER, 1)
        val notNow = screen(app, CallActivity.NOT_NOW, 2)
        val b = Notification.Builder(app, if (quiet) GOING_CHANNEL else RINGING_CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(app.getString(R.string.call_rings))
            .setContentText(name(app, call.asked))
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            // With the app ended while it rang, nobody else would take it away.
            .setTimeoutAfter(CallRules.RINGS_MS + 5_000)
            .setContentIntent(see)
            .setFullScreenIntent(see, true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val boni = Person.Builder().setName("Boni").setImportant(true).build()
            b.setStyle(Notification.CallStyle.forIncomingCall(boni, notNow, answer))
        } else {
            b.addAction(Notification.Action.Builder(null as Icon?, app.getString(R.string.call_not_now), notNow).build())
            b.addAction(Notification.Action.Builder(null as Icon?, app.getString(R.string.call_answer), answer).build())
        }
        // It goes on ringing until something is done with it.
        return b.build().apply { if (!quiet) flags = flags or Notification.FLAG_INSISTENT }
    }

    /** Nothing of his in it, so it is seen over the lock too. */
    private fun ended(app: Context, why: CallWhy): Notification {
        val open = PendingIntent.getActivity(
            app, 4, UnlockActivity.intent(app), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(app, GOING_CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(app.getString(R.string.call_over))
            .setContentText(said(app, why))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
    }

    /** While he talks (CallService): a touch opens its screen, and it can be hung up from it. */
    fun going(app: Context): Notification {
        val see = screen(app, null, 0)
        val hangUp = screen(app, CallActivity.HANG_UP, 3)
        val b = Notification.Builder(app, GOING_CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("Boni")
            .setContentText(app.getString(R.string.call_going))
            .setCategory(Notification.CATEGORY_CALL)
            .setOngoing(true)
            .setContentIntent(see)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setStyle(Notification.CallStyle.forOngoingCall(Person.Builder().setName("Boni").setImportant(true).build(), hangUp))
        } else {
            b.addAction(Notification.Action.Builder(null as Icon?, app.getString(R.string.call_hang_up), hangUp).build())
        }
        return b.build()
    }

    /** From «Probar» until it rings; from telling the system until it takes it; and to choose when to call again. */
    private const val TRIAL_MS = 6_000L
    private const val TAKEN_MS = 8_000L
    private const val CHOOSES_MS = 30_000L

    /** How long its screen says why it could not go on: there is something to read. */
    const val EXPLAINS_MS = 30_000L

    /** To unlock the phone for «No me llames más para esto». */
    private const val UNLOCKS_MS = 90_000L
}

/** What the system knows of a call of Boni's: a headset's button or the car answers and hangs up through it. */
class BoniLine(private val app: Context, private val call: LiveCall) : Connection() {
    init {
        connectionProperties = PROPERTY_SELF_MANAGED
        audioModeIsVoip = true
        setCallerDisplayName("Boni", TelecomManager.PRESENTATION_ALLOWED)
        setRinging()
    }

    override fun onShowIncomingCallUi() = Calls.shows(app, call)
    override fun onAnswer(videoState: Int) = Calls.answer(app)

    /** Hung up from the car before taking it: as «Ahora no», with nobody at the screen to say when. */
    override fun onReject() {
        Calls.notNow(app)
        Calls.unsaid(app)
    }
    override fun onSilence() = Calls.hush(app, call)
    override fun onDisconnect() = Calls.hangUp(app)
    override fun onAbort() = Calls.hangUp(app)

    @Deprecated("Deprecated in Java")
    override fun onCallAudioStateChanged(state: CallAudioState) {
        call.speaker = state.route == CallAudioState.ROUTE_SPEAKER
        settle()
        Calls.redraw()
    }

    /** Where it is heard, as `CallSound` says. On the main thread. */
    @Suppress("DEPRECATION")
    fun settle() {
        if (call.at != LiveCall.At.TALKING) return
        val now = callAudioState ?: return
        call.sound.wants(now.route, now.supportedRouteMask, call.near, call.waited)?.let(::setAudioRoute)
    }

    @Suppress("DEPRECATION")
    fun speaker(on: Boolean) {
        call.sound.chosen = true
        setAudioRoute(if (on) CallAudioState.ROUTE_SPEAKER else CallAudioState.ROUTE_WIRED_OR_EARPIECE)
    }
}

/** Where the system asks for the call that `Calls.ring` told it of. Only the system can reach it. */
class CallLine : ConnectionService() {
    override fun onCreateIncomingConnection(account: PhoneAccountHandle?, request: ConnectionRequest?): Connection {
        val call = Calls.live?.takeIf { it.at == LiveCall.At.RINGING && it.line == null }
            ?: return Connection.createFailedConnection(DisconnectCause(DisconnectCause.CANCELED))
        return BoniLine(applicationContext, call).also { call.line = it }
    }

    override fun onCreateIncomingConnectionFailed(account: PhoneAccountHandle?, request: ConnectionRequest?) {
        Calls.live?.takeIf { it.line == null }?.let { Calls.refused(applicationContext, it) }
    }
}
