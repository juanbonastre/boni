package io.github.juanbonastre.boni

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * What the page asks of the phone, as `window.boniAndroid` (the web side is `apps/boni-web/src/android.ts`), with Boni
 * Calendar's protocol: `call(id, method, args)` runs on a small pool of threads, then the page is told
 * (`__boniReply(id)`) and fetches the answer with `take(id)`. Every answer is `{ ok: true, value }` or
 * `{ ok: false, code, message }`.
 */
class AndroidBridge(
    private val context: Context,
    private val web: WebView,
    private val shell: Shell,
    /** The app's window (launcher entries that started it); null for a page nobody sees (UnseenPage). */
    private val activity: MainActivity?,
    /** A widget's picture page is drawn: when its numbers are from (epoch ms; null: it has none), and where a view's cards are. */
    private val onPicture: ((Long?, String?) -> Unit)? = null,
    /** The page that brings the copy up to date unseen has ended, and how (CopyWorker). */
    private val onCopied: ((String) -> Unit)? = null,
) {
    private val ui = Handler(Looper.getMainLooper())
    // What the phone answers by itself never waits behind the network: with the server out of reach every request holds
    // its thread for as long as it is left waiting, and the page could read neither its files nor its copy (task 353).
    private val pool = Executors.newFixedThreadPool(4)
    private val network = Executors.newFixedThreadPool(8)
    // Nor does the question of whether the server is there wait behind what made the page ask it.
    private val reaching = Executors.newFixedThreadPool(2)
    // A file attached from the phone goes on its own thread, one after another (task 114): a long one never holds
    // the page's requests; and the picker waits for the owner on another.
    private val sending = Executors.newSingleThreadExecutor()
    private val picking = Executors.newSingleThreadExecutor()
    // The dictation's recogniser (D-124) takes minutes to come, and each piece of speech some seconds.
    private val fetching = Executors.newCachedThreadPool()
    private val hearing = Executors.newSingleThreadExecutor()
    private val speaking = Executors.newSingleThreadExecutor()
    private val answers = ConcurrentHashMap<String, String>()
    /** Whose a picture page is: what it asked for is not kept once that account has left. */
    private val account = shell.inAccount()

    /** Its page is gone: a widget's picture is drawn often, and each one's threads end with it. */
    fun close() = listOf(pool, network, reaching, sending, picking, fetching, hearing, speaking).forEach { it.shutdown() }

    @JavascriptInterface
    fun call(id: String, method: String, args: String) {
        val runner = when (lane(method, args)) {
            Lane.UPLOAD -> sending
            Lane.OWNER -> picking
            Lane.NETWORK -> network
            Lane.REACH -> reaching
            Lane.FETCH -> fetching
            Lane.HEAR -> hearing
            Lane.SPEAK -> speaking
            Lane.PHONE -> pool
        }
        val work = Runnable {
            val out = try {
                ok(dispatch(method, JSONArray(args)))
            } catch (e: Exception) {
                fail("failed", e.message ?: e.toString())
            }
            answers[id] = out
            ui.post {
                web.evaluateJavascript("window.__boniReply && window.__boniReply(${JSONObject.quote(id)})", null)
            }
        }
        try {
            runner.execute(work)
        } catch (e: RejectedExecutionException) {
            // Its page is gone (`close`).
        }
    }

    @JavascriptInterface
    fun take(id: String): String = answers.remove(id) ?: fail("lost", "No answer for $id")

    /**
     * Keeps the page's list of what was typed and has no answer yet (`unsent.json`, D-65) before it returns, on the
     * bridge's own thread: the page calls it as it hides or goes, and the system may end the app a moment later
     * (task 106). `call("storeWrite")` would return first and write it afterwards, on the pool.
     */
    @JavascriptInterface
    fun keepUnsent(text: String) = shell.keepUnsent(text)

    /**
     * Changes what was made and deleted without network (`made-offline.json`, docs/datos.md §11.6) before it returns, as
     * `keepUnsent`: the list as it stays, or "" when it could not be written, and then nothing was done.
     */
    @JavascriptInterface
    fun changeMade(ops: String): String = try {
        shell.changeMade(JSONArray(ops))
    } catch (e: Exception) {
        ""
    }

    /** Whether the page may dictate: this app turns speech into words, and its window is there to be spoken to. */
    @JavascriptInterface
    fun hasVoice(): Boolean = activity != null

    /** Whether it says a sentence aloud too, for the page to talk with him. */
    @JavascriptInterface
    fun hasSpeech(): Boolean = activity != null

    /** Whether it can listen for «Oye Boni» (Wake). */
    @JavascriptInterface
    fun hasWake(): Boolean = activity != null

    /** Whether it can ring to ask him something (Calls, D-127). */
    @JavascriptInterface
    fun hasCalls(): Boolean = activity != null

    /** Whether he can choose what hears him and what speaks (D-187). */
    @JavascriptInterface
    fun hasVoiceModels(): Boolean = activity != null

    /** Whether it keeps the calls he tries (CallTrials, D-186). */
    @JavascriptInterface
    fun hasCallTrials(): Boolean = activity != null

    /** Whether it can notice what begins his situations (Signs, D-127). */
    @JavascriptInterface
    fun hasSigns(): Boolean = activity != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH)

    /** Whether it can notice that he arrives at a place of his, or leaves it (Places, D-179). */
    @JavascriptInterface
    fun hasPlaces(): Boolean = activity != null

    private fun ok(value: Any?): String =
        JSONObject().put("ok", true).put("value", value ?: JSONObject.NULL).toString()

    private fun fail(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()

    private fun text(a: JSONArray, i: Int): String? = if (a.isNull(i)) null else a.getString(i)

    private fun dispatch(method: String, a: JSONArray): Any? = when (method) {
        "request" -> shell.request(a.getString(0), a.getString(1), text(a, 2))
        "storeRead" -> shell.storeRead(a.getString(0))
        "storeWrite" -> {
            if (activity != null || shell.inAccount() == account) shell.storeWrite(a.getString(0), a.getString(1))
            null
        }
        "storeRemove" -> shell.storeRemove(a.getString(0)).let { null }
        "storeNames" -> JSONArray(shell.storeNames())
        "dropDatabases" -> shell.dropDatabases().let { null }
        "getSettings" -> shell.clientSettings()
        "setSettings" -> shell.setSettings(JSONObject(a.getString(0)))
        // After a login the phone gets its address for Boni's notices; after a logout it lets it go (task 62).
        "login" -> shell.login(JSONObject(a.getString(0))).also { answer ->
            val act = activity
            // Not in the test copy (the debug build): it never asks for the permission nor registers.
            if (answer.optBoolean("ok") && act != null && !context.resources.getBoolean(R.bool.test_copy)) {
                ui.post { Notices.start(act) }
            }
        }
        "logout" -> shell.logout().also { Notices.stop(context) }
        "suggestedDevice" -> shell.suggestedDevice()
        "pin" -> Launcher.pin(context, JSONObject(a.getString(0)))
        "setTargets" -> {
            if (shell.inAccount() != null) Launcher.setTargets(context, JSONArray(a.getString(0)), a.getInt(1))
            null
        }
        "takeLaunch" -> activity?.takeLaunch()
        // «Adjuntar» in the conversation (task 114): the phone's picker, then each file chosen sent by its key.
        "chooseFiles" -> activity?.chooseFiles() ?: JSONArray()
        "uploadFile" -> uploadFile(a.getString(0), a.optString(1), a.optString(2))
        // Where the phone is, recorded for Boni (Recorder, docs/datos.md §6.5): turned on, it asks for the permission.
        "recorder" -> Recorder.get(context).state()
        "setRecorder" -> {
            if (a.getBoolean(0)) activity?.askLocation()
            Recorder.get(context).set(a.getBoolean(0))
        }
        // Dictation (Voice, D-124): the page opens the microphone, and hands over the sound of each piece in base64.
        "voiceState" -> Voice.get(context).state()
        "voiceGet" -> bring(Voice.get(context), "voice", text(a, 0))
        "voiceCancel" -> Voice.get(context).cancel(text(a, 0)).let { null }
        "voiceWarm" -> {
            // The phrase after it: the first time, the voice that says it has to be loaded too.
            Voice.get(context).warm { Speech.get(context).lead(a.optString(0)) }
            null
        }
        "voiceRecognise" -> Voice.get(context)
            .recognise(Base64.decode(a.getString(0), Base64.DEFAULT), Speech.get(context).lead(a.optString(1)))
        // Which of them he has here and which hears him (D-187).
        "voiceModels" -> Voice.get(context).all()
        "useVoice" -> Voice.get(context).choose(a.getString(0))
        "removeVoice" -> Voice.get(context).remove(a.getString(0))
        // The page opens or closes the microphone: «Oye Boni» lets it go meanwhile (WakeService).
        "voiceMicrophone" -> {
            WakeService.taken = a.getBoolean(0)
            null
        }
        // «Oye Boni» (Wake, D-124): whether it listens, and what was said after it, which the page takes once.
        "wake" -> wake()
        "setWake" -> {
            if (a.getBoolean(0)) {
                activity?.ask(Manifest.permission.RECORD_AUDIO)
                // Its notice has to be seen.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity?.ask(Manifest.permission.POST_NOTIFICATIONS)
            }
            Wake.get(context).on = a.getBoolean(0)
            WakeService.follow(context)
            wake()
        }
        "wakeChoose" -> {
            context.startActivity(BoniAssistant.choose())
            null
        }
        "wakeWaits" -> activity != null && Wake.get(context).waits()
        "wakeTake" -> if (activity == null) null else Wake.get(context).take()?.let {
            val bytes = ByteBuffer.allocate(it.size * 2).order(ByteOrder.LITTLE_ENDIAN)
            it.forEach(bytes::putShort)
            Base64.encodeToString(bytes.array(), Base64.NO_WRAP)
        }
        // Boni rings to ask him something (Calls, D-127): what the phone lets it do, and one to try how it goes. Whether
        // it is on, the server says.
        "calls" -> Calls.state(context)
        "readyCalls" -> {
            activity?.ask(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity?.ask(Manifest.permission.POST_NOTIFICATIONS)
            Calls.state(context)
        }
        "callsScreen" -> {
            Calls.openScreenSetting(context)
            null
        }
        "tryCall" -> Calls.tryOne(context, a.getString(0))
        // Those he tried, kept for a week (CallTrials, D-186): their logs, his mark, and the sound of one, as a WAV in base64.
        "callTrials" -> CallTrials.said(CallTrials.get(context).all())
        "markCallTrial" -> CallTrials.get(context).mark(a.getString(0), if (a.isNull(1)) null else a.getString(1))
            .also { if (it) CallTrials.tell(context) }
        "removeCallTrial" -> {
            CallTrials.get(context).remove(if (a.isNull(0)) null else a.getString(0))
            CallTrials.tell(context)
            null
        }
        "sendCallTrial" -> CallTrials.get(context).send(a.getString(0)) { path, body -> shell.request("PUT", path, body) }
            .also { CallTrials.tell(context) }
        "callTrialSound" -> CallTrials.get(context).sound(a.getString(0))?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        // Which paired devices begin his situations (Signs, D-127): the page has their names, never an address.
        "signs" -> Signs.state(context)
        "pairedDevices" -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) activity?.ask(Manifest.permission.BLUETOOTH_CONNECT)
            Signs.list(context, a.getString(0))
        }
        "setSign" -> Signs.choose(context, a.getString(0), JSONArray(a.getString(1)), shell.inAccount())
        // The places that begin his situations (Places, D-179): where he is now, to give it a name, and what each is of.
        "places" -> Places.state(context)
        "readyPlaces" -> {
            activity?.askLocation()
            Places.state(context)
        }
        "placeHere" -> {
            activity?.askLocation()
            Recorder.get(context).current()?.let {
                JSONObject().put("lat", it.latitude).put("lon", it.longitude).put("accuracy", if (it.hasAccuracy()) it.accuracy.toDouble() else JSONObject.NULL)
            }
        }
        "setPlace" -> {
            val place = if (a.isNull(1)) null else PlaceRules.Place(a.getDouble(1), a.getDouble(2))
            Places.choose(context, a.getString(0), place, shell.inAccount())
        }
        // Boni's voice (Speech): a sentence comes back as its sound, in base64 too.
        "speechState" -> Speech.get(context).state()
        "speechGet" -> bring(Speech.get(context), "speech", null)
        "speechCancel" -> Speech.get(context).cancel().let { null }
        "speechWarm" -> Speech.get(context).warm().let { null }
        // In the voice he chose, or in the one he is listening to before he does.
        "speechSpeak" -> Speech.get(context).let { it.speak(a.getString(0), a.getString(1), speaker = a.optInt(2, it.speaker)) }.let {
            JSONObject().put("pcm", Base64.encodeToString(it.pcm, Base64.NO_WRAP)).put("rate", it.rate)
        }
        "speaker" -> JSONObject().put("used", Speech.get(context).speaker).put("of", Speech.VOICES)
        "useSpeaker" -> {
            Speech.get(context).speaker = a.getInt(0)
            null
        }
        // Who brings Boni's notices to this phone (OwnPush, D-114). Not in the test copy, which never registers for them.
        "notices" -> if (context.resources.getBoolean(R.bool.test_copy)) null else OwnPush.said(context)
        "askNotices" ->
            if (context.resources.getBoolean(R.bool.test_copy)) null
            else activity?.let { Notices.look(it) } ?: OwnPush.said(context)
        "setNotices" -> activity?.let { Notices.choose(it, a.getBoolean(0)) }
        "openBattery" -> OwnPush.askBattery(context).let { null }
        "openNotices" -> Notices.openSettings(context).let { null }
        "openPermissions" -> {
            val page = Uri.fromParts("package", context.packageName, null)
            context.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            null
        }
        "pictureReady" -> {
            val of = if (a.isNull(0)) null else a.getLong(0)
            val cards = if (a.isNull(1)) null else a.getString(1)
            onPicture?.let { ready -> ui.post { ready(of, cards) } }
            null
        }
        "copied" -> {
            onCopied?.invoke(a.getString(0))
            null
        }
        // An outside address (a mail in its webmail, task 55): the phone's browser. A number or a mail address of a
        // record (task 219): the dialler, with the number written and nothing called, or the mail app.
        "openUrl" -> {
            val url = a.getString(0)
            val action = linkAction(url) ?: throw IllegalArgumentException("Bad link")
            val open = Intent(action, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(open)
            } catch (e: ActivityNotFoundException) {
                throw IllegalArgumentException("Nothing opens links")
            }
            null
        }
        // An event of an external calendar (task 386), in the app that shows them; false when it is not on this phone.
        "openCalendar" -> try {
            context.startActivity(CalendarApp.event(a.getString(0)))
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
        // A text he sends himself (docs/datos.md DT-55): the phone's own list of apps, and nothing sent here.
        "shareText" -> {
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString(0))
            context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            null
        }
        else -> throw IllegalArgumentException("Unknown call: $method")
    }

    /** `WakeState` in host.ts. */
    private fun wake(): JSONObject = JSONObject()
        .put("on", Wake.get(context).on)
        .put("assistant", BoniAssistant.chosen(context))
        .put("allowed", context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
        .put("seen", WakeService.seen(context))
        .put("hears", WakeService.hears)
        .put("times", JSONArray(Wake.get(context).times()))

    /** Sends the chosen file `key` (as `name`, when the page gives it another), telling the page how much has gone a few times a second (`upload` events). */
    private fun uploadFile(key: String, place: String, name: String): JSONObject {
        val (own, size, open) = activity?.chosen?.take(key) ?: return JSONObject().put("error", "unreadable")
        var shown = 0L
        return shell.upload(name.ifBlank { own }, place, size, open) { sent ->
            val now = System.currentTimeMillis()
            if (now - shown >= 150) {
                shown = now
                shell.emit?.invoke(JSONObject().put("type", "upload").put("key", key).put("sent", sent))
            }
        }
    }

    /** Brings the recogniser or the voice, telling the page each percent more (events named `type`). */
    private fun bring(what: Local<*>, type: String, name: String?): String {
        var told = -1L
        return what.get(name) { have, bytes ->
            val percent = have * 100 / bytes
            if (percent != told) {
                told = percent
                shell.emit?.invoke(JSONObject().put("type", type).put("have", have).put("bytes", bytes))
            }
        }
    }

    /** What a call waits for, each on threads of its own. */
    internal enum class Lane { PHONE, NETWORK, REACH, UPLOAD, OWNER, FETCH, HEAR, SPEAK }

    internal companion object {
        /** How `JSON.stringify` writes that question. */
        private const val REACHES = "[\"GET\",\"${Paths.REACH}\""

        fun lane(method: String, args: String): Lane = when (method) {
            "uploadFile", "sendCallTrial" -> Lane.UPLOAD
            // They wait for the owner: the picker, the phone's question about its places.
            "chooseFiles", "setRecorder", "setWake", "readyCalls", "pairedDevices", "readyPlaces", "placeHere" -> Lane.OWNER
            // Told by how it begins: what a request carries may be long, and this runs on the page's own call.
            "request" -> if (args.startsWith(REACHES)) Lane.REACH else Lane.NETWORK
            "voiceGet", "speechGet" -> Lane.FETCH
            "voiceRecognise" -> Lane.HEAR
            "speechSpeak" -> Lane.SPEAK
            // Who brings the notices is chosen once the server says what it gives (OwnPush.ask).
            "login", "logout", "askNotices", "setNotices" -> Lane.NETWORK
            else -> Lane.PHONE
        }

        private val LINK = Regex("^https?://\\S{1,2000}$")
        private val PHONE = Regex("^tel:\\+?\\d{3,30}$")
        private val MAIL = Regex("^mailto:[^\\s@?&]{1,200}@[^\\s@?&]{1,200}$")

        /** What opens an outside link, or null when it is none of those the page may open. */
        fun linkAction(url: String): String? = when {
            LINK.matches(url) -> Intent.ACTION_VIEW
            PHONE.matches(url) -> Intent.ACTION_DIAL
            MAIL.matches(url) -> Intent.ACTION_SENDTO
            else -> null
        }
    }
}
