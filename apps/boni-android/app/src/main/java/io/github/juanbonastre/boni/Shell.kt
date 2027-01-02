package io.github.juanbonastre.boni

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebStorage
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.URLEncoder
import java.time.ZoneId

/**
 * What the app owns for the page, once per process (the activity and the queue worker share it): the settings,
 * the session token, every request to the server, the page's small files and the live connection. The same jobs
 * as the desktop shell's main process (apps/desktop/main.cjs), with the same answers.
 */
class Shell private constructor(context: Context) {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val tokens = TokenVault(app)
    private val storeDir = File(app.filesDir, "store").apply { mkdirs() }

    /** Learnt with the app closed, no page is there to take its copy off the phone (docs/datos.md DT-44): it goes from here. */
    @Volatile var sessionEnded = false
        set(over) {
            field = over
            if (over && !foreground) {
                dropDatabases()
                storeNames().filter(WidgetRules::figures).forEach(::storeRemove)
            }
            if (over) {
                clearScreen()
                // Nobody is signed in: nothing listens for him until he is back.
                WakeService.follow(app)
            }
        }
    @Volatile var liveUnsupported = false

    /** Events for the page (`window.__boniEvent`), set while the activity is there. */
    @Volatile var emit: ((JSONObject) -> Unit)? = null

    val live = Live(
        target = { target() },
        onChange = { what ->
            when (what) {
                "session" -> {
                    sessionEnded = true
                    emitSettings()
                }
                "unsupported" -> {
                    liveUnsupported = true
                    emitSettings()
                }
                // What the collections hold changed: the page has its own word for it («data»), the widgets of lines this one.
                "records" -> {
                    TodayWorker.refresh(app)
                    ListWorker.refresh(app)
                }
                else -> {
                    if (what == "data" || what == "charts" || what == "all") WidgetWorker.refresh(app)
                    if (liveUnsupported) {
                        liveUnsupported = false
                        emitSettings()
                    }
                    emit?.invoke(JSONObject().put("type", "changed").put("what", what))
                }
            }
        },
        onState = { emitSettings() },
    )

    init {
        // The page's own events say nothing of it behind a VPN.
        Networks.watch(app) { emit?.invoke(JSONObject().put("type", "network")) }
    }

    /** How long to wait for the connection of a request to `path`, as the phone's networks are now. */
    private fun connectMs(path: String) = Paths.connectMs(path, Networks.any(app))

    /** Nobody is in: nothing of the account that was is on the home screen nor among the notices (A-61). */
    private fun clearScreen() {
        CopyWorker.cancel(app)
        ChartWidget.signedOut(app)
        TodayWidget.signedOut(app)
        OwnPush.signedOut(app)
        ListWidget.signedOut(app)
        Notices.clear(app)
        Calls.forget(app)
        Signs.forget(app)
        Places.forget(app)
        // A launcher that refuses its entries does not keep the session open.
        runCatching { Launcher.signedOut(app) }
    }

    /** The files of the page's databases: emptied, they still have what was in them (docs/datos.md DT-44). */
    fun dropDatabases() {
        Handler(Looper.getMainLooper()).post {
            // A phone whose WebView is being updated has none to ask: the page erases its copy when it opens.
            runCatching { WebStorage.getInstance().deleteOrigin(ORIGIN) }
        }
    }

    private fun str(key: String, default: String = "") = prefs.getString(key, default) ?: default

    private fun target(): Pair<String, String>? {
        val server = str("serverUrl")
        val token = tokens.read()
        return if (server.isNotEmpty() && token != null) server to token else null
    }

    fun configured() = target() != null

    /** Whose session this is: the server and the user. Null once signed out. */
    fun account(): String? = str("user").takeIf { it.isNotEmpty() }?.let { "${str("serverUrl")} $it" }

    /** The same, once its session is known to be over too: null, and nothing of it is drawn nor listed. */
    fun inAccount(): String? = if (configured() && !sessionEnded) account() else null

    /** The server no longer takes `token`: whether that is the session here, and not one that left meanwhile. */
    private fun over(token: String): Boolean {
        if (target()?.second != token) return false
        sessionEnded = true
        return true
    }

    /** What the page may know (`ClientSettings` in host.ts): never the token. */
    fun clientSettings(): JSONObject = JSONObject()
        .put("serverUrl", str("serverUrl"))
        .put("hasToken", tokens.read() != null)
        .put("user", str("user"))
        .put("device", str("device"))
        .put("legacyToken", false)
        .put("sessionEnded", sessionEnded)
        .put("live", live.live)
        .put("liveUnsupported", liveUnsupported)
        .put("theme", str("theme", "dark"))
        .put("language", str("language", "es"))
        .put("showWidgets", false)
        .put("hiddenWidgets", JSONArray())
        .put("autostart", false)
        .put("layerAvailable", false)

    fun emitSettings() {
        emit?.invoke(JSONObject().put("type", "settings").put("settings", clientSettings()))
    }

    /** Theme and language (the rest of `SettingsPatch` is the desktop's). */
    fun setSettings(patch: JSONObject): JSONObject {
        val before = str("theme") to str("language")
        val edit = prefs.edit()
        patch.optString("theme").takeIf { it in setOf("dark", "light", "system") }?.let { edit.putString("theme", it) }
        patch.optString("language").takeIf { it in setOf("es", "en") }?.let { edit.putString("language", it) }
        edit.apply()
        // Its widgets are drawn in them.
        if (before != str("theme") to str("language")) WidgetWorker.refresh(app)
        emitSettings()
        return clientSettings()
    }

    fun suggestedDevice(): String = str("device").ifEmpty { Build.MODEL.trim().lowercase().take(80).ifEmpty { "movil" } }

    // ---------- account ----------
    /** `LoginAnswer` in host.ts. The password goes straight to the server; only the session token is kept. */
    fun login(form: JSONObject): JSONObject {
        val url = Paths.serverUrl(form.optString("serverUrl")) ?: return fail("bad-url")
        val user = form.optString("user").trim()
        val password = form.optString("password")
        val device = form.optString("device").trim().take(80)
        if (user.isEmpty() || password.isEmpty() || device.isEmpty()) return fail("missing")
        val body = JSONObject().put("user", user).put("password", password).put("device", device).toString()
        val r = try {
            Http.send("POST", "$url/api/v1/login", null, body, 20_000)
        } catch (e: IOException) {
            return fail("offline")
        }
        when (r.status) {
            401 -> return fail("bad-login")
            429 -> return fail("too-many")
            404 -> return fail("old-server")
        }
        val json = try {
            JSONObject(r.body)
        } catch (e: Exception) {
            null
        }
        val token = json?.optString("token").orEmpty()
        if (r.status != 200 || token.isEmpty()) return fail("server")
        val recorder = Recorder.get(app)
        // Before the new token is there to send with: the server takes rows only of the device that records.
        recorder.renamed(str("device"), json!!.optString("device", device))
        // Another one's: what the phone listened for, and when, was not his, nor the devices that began his situations, nor the calls he tried.
        if (account() != "$url ${json.optString("user", user)}") {
            Wake.get(app).forget()
            Signs.forget(app)
            Places.forget(app)
            CallTrials.get(app).forget()
        }
        tokens.write(token)
        prefs.edit()
            .putString("serverUrl", url)
            .putString("user", json.optString("user", user))
            .putString("device", json.optString("device", device))
            .apply()
        sessionEnded = false
        recorder.sessionChanged()
        recorder.claim()
        // Its session was closed from elsewhere, and is open again.
        recorder.listen()
        WakeService.follow(app)
        live.start()
        QueueWorker.warm(app)
        CopyWorker.schedule(app)
        WidgetWorker.refresh(app)
        // What was deleted here with the session closed is still there.
        CallTrials.tell(app)
        emitSettings()
        emit?.invoke(JSONObject().put("type", "changed").put("what", "all"))
        return JSONObject().put("ok", true).put("settings", clientSettings())
    }

    private fun fail(code: String) = JSONObject().put("ok", false).put("code", code)

    fun logout(): JSONObject {
        // It stops recording before anything else: what follows waits for the network, or the app may be closed meanwhile.
        val recorder = Recorder.get(app)
        val recorded = recorder.on
        recorder.forget()
        // Nor does it listen for anybody.
        Wake.get(app).forget()
        WakeService.follow(app)
        target()?.let { (server, token) ->
            // The server says so from now on, in Privacidad too.
            if (recorded) tell("PUT", RecorderLogic.SERIES_PATH, JSONObject().put("on", false).toString())
            try {
                Http.send("POST", "$server/api/v1/logout", token, "{}", 10_000)
            } catch (e: IOException) {
                // offline: the session ends by itself after 90 idle days
            }
        }
        tokens.write(null)
        prefs.edit().putString("user", "").apply()
        live.stop()
        clearScreen()
        emitSettings()
        return clientSettings()
    }

    // ---------- requests (`TransportAnswer` in api.ts) ----------
    fun request(method: String, path: String, body: String?): JSONObject {
        if (!Paths.apiRequest(method, path)) return offline("bad request")
        val (server, token) = target()
            ?: return JSONObject().put("ok", false).put("offline", false).put("notConfigured", true)
        // A kept write's answer takes it out of `unsent.json` even if the page has gone meanwhile (D-65, D-68).
        val ticket = unsentBook.sending(method, path, UnsentLogic.bodyOf(method, path, body))
        var reached = false
        var answer = ""
        return try {
            val r = Http.send(method, "$server/$path", token, body, Paths.timeoutMs(path), connectMs = connectMs(path))
            // A server failing (5xx), or one that refuses the write, did not take it: it stays kept (as on the desktop).
            reached = UnsentLogic.taken(r.status)
            answer = r.body
            if (r.status == 401 && !sessionEnded && over(token)) emitSettings()
            JSONObject().put("ok", true).put("status", r.status).put("body", r.body)
        } catch (e: IOException) {
            offline(e.message ?: e.toString())
        } finally {
            if (unsentBook.answered(ticket, reached, answer)) settleUnsent()
        }
    }

    private fun offline(message: String) = JSONObject().put("ok", false).put("offline", true).put("message", message)

    /**
     * Sends a file chosen on the phone to `POST api/data/files/upload` (task 114, A-24), streamed with the token:
     * the server's answer `{status, body}` or `{error}` (`UploadAnswer` in uploads.ts), as the desktop's uploads.cjs.
     * `place`: the collection it is added to, as the page writes it.
     */
    fun upload(name: String, place: String, size: Long, open: () -> InputStream, progress: (Long) -> Unit): JSONObject {
        val error = { code: String -> JSONObject().put("error", code) }
        val path = Uploads.path(name, place)
        if (path == null || !Paths.apiRequest("POST", path)) return error("bad-name")
        if (size > Uploads.MAX_UPLOAD) return error("too-big")
        val (server, token) = target() ?: return error("offline")
        // Gone from the phone, or its grant went with the app's restart since it was chosen: not the network.
        val input = try {
            open()
        } catch (e: Exception) {
            return error("unreadable")
        }
        return try {
            val r = input.use { Uploads.send("$server/$path", token, size, it, progress) }
            if (r.status == 401 && !sessionEnded && over(token)) emitSettings()
            JSONObject().put("status", r.status).put("body", r.body)
        } catch (e: Uploads.Unreadable) {
            error("unreadable")
        } catch (e: IOException) {
            error("offline")
        }
    }

    /**
     * This phone's UnifiedPush address for Boni's notices, with the keys its connector made (Notices, task 62), told to
     * the server with the session's token: PUT /api/push «for notices».
     */
    fun registerPush(body: JSONObject): Boolean {
        val (server, token) = target() ?: return false
        return try {
            val r = Http.send("PUT", "$server/api/push", token, body.toString(), 15_000)
            if (r.status != 200) Log.w(MainActivity.TAG, "push address not registered: HTTP ${r.status}")
            r.status == 200
        } catch (e: IOException) {
            Log.w(MainActivity.TAG, "push address not registered: ${e.message}")
            false
        }
    }

    /** No app of the phone brings its notices: the server stops counting on it. */
    fun forgetPush() {
        val (server, token) = target() ?: return
        asked(server, token, "DELETE", "api/push", null)
    }

    /** Where the notices server is and its key, for a phone that receives its notices itself (OwnPush); null, not reached. */
    fun ownPush(): HttpAnswer? {
        val (server, token) = target() ?: return null
        return asked(server, token, "GET", "api/push", null)
    }

    // ---------- what was typed and has no answer yet (`unsent.json`, UnsentLogic) ----------
    /** Every answer this process saw to a kept write, the page's and the worker's (unsent.cjs `createUnsent`). */
    internal val unsentBook = UnsentLogic.Book()

    /**
     * The page's list, kept before the call returns (`boniAndroid.keepUnsent`, task 106), but for what was answered
     * meanwhile. With the app hidden, the worker sends it (task 109).
     */
    fun keepUnsent(text: String) {
        val list = UnsentLogic.parse(text)
        val front = foreground
        val wrote = synchronized(UNSENT_LOCK) {
            val f = storeFile(UNSENT_FILE)
            val had = f.exists()
            val next = unsentBook.left(list)
            writeUnsent(next, if (UnsentLogic.same(list, next)) text else null)
            // The backstop while anything is kept (task 121), asked for under the lock: see `QueueWorker.backstop`.
            if (next.isNotEmpty() && (!had || !front)) QueueWorker.backstop(app)
            !had && next.isNotEmpty()
        }
        // Said first: the system may end the app while the job is asked for.
        Log.i(MainActivity.TAG, "unsent: kept ${list.size}, foreground $front")
        // The first kept write, or the last one as the app hides: a job that sends them, also if the app is closed.
        QueueWorker.ask(app, front, (wrote || !front) && hasUnsent()) { QueueWorker.schedule(app, 0) }
    }

    /** Something typed, or a row made or deleted here, that the server does not have. */
    fun hasUnsent(): Boolean = synchronized(UNSENT_LOCK) {
        storeFile(UNSENT_FILE).exists() || MadeLogic.waiting(madeList(), str("user")).isNotEmpty()
    }

    // ---------- what was made and deleted without network (`made-offline.json`, MadeLogic) ----------
    private fun madeList(): List<JSONObject> =
        MadeLogic.parse(storeFile(MADE_FILE).takeIf { it.exists() }?.readText())

    /** One change after another of the list, each on the disk before the next; the list as it stays. */
    private fun madeAs(fn: (List<JSONObject>) -> List<JSONObject>): List<JSONObject> {
        synchronized(UNSENT_LOCK) {
            val f = storeFile(MADE_FILE)
            val had = f.takeIf { it.exists() }?.readText()
            val next = fn(MadeLogic.parse(had))
            val text = MadeLogic.text(next)
            // None yet and nothing to keep: no file. One cut halfway is written again: it may have texts of an account.
            if (text == had || (had == null && next.isEmpty())) return next
            val tmp = File(f.parentFile, "${f.name}.tmp")
            tmp.writeText(text)
            if (!tmp.renameTo(f)) {
                f.writeText(text)
                tmp.delete()
            }
            return next
        }
    }

    /** The page's changes of that list (`boniAndroid.changeMade`), on the disk before the call returns. */
    fun changeMade(ops: JSONArray): String {
        val front = foreground
        val list = madeAs { MadeLogic.with(it, ops) }
        // As with what is typed: the backstop while anything waits, and with the app hidden, a job to send it.
        if (ops.length() > 0 && MadeLogic.waiting(list, str("user")).isNotEmpty()) {
            QueueWorker.backstop(app)
            QueueWorker.ask(app, front, !front) { QueueWorker.schedule(app, 0) }
        }
        return MadeLogic.text(list)
    }

    /** `list` as the device's copy (its text, when the page's own is still it); none when it is empty. */
    private fun writeUnsent(list: List<JSONObject>, text: String? = null) {
        val f = storeFile(UNSENT_FILE)
        if (list.isEmpty()) {
            f.delete()
            return
        }
        val tmp = File(f.parentFile, "${f.name}.tmp")
        tmp.writeText(text ?: UnsentLogic.text(list))
        if (!tmp.renameTo(f)) {
            f.writeText(text ?: UnsentLogic.text(list))
            tmp.delete()
        }
    }

    /** The device's copy without what was answered. */
    private fun settleUnsent() {
        synchronized(UNSENT_LOCK) {
            val f = storeFile(UNSENT_FILE)
            if (!f.exists()) return
            val list = UnsentLogic.parse(f.readText())
            val next = unsentBook.left(list)
            if (!UnsentLogic.same(list, next)) writeUnsent(next)
        }
    }

    /**
     * The worker's resend of what is kept with the app closed (task 109), with this app's session: the rows made here,
     * what was typed (`UnsentLogic.flush`) and the rows deleted here, in the page's order (docs/datos.md §11.6). The
     * network is used outside the lock, so the page's own keep never waits for it. True when some of it is left to try
     * again later.
     */
    fun sendUnsent(stopped: () -> Boolean): Boolean {
        val user = str("user")
        fun typed() = synchronized(UNSENT_LOCK) {
            val f = storeFile(UNSENT_FILE)
            if (f.exists()) UnsentLogic.ofAccount(UnsentLogic.parse(f.readText()), user) else emptyList()
        }
        val list = typed()
        val made = MadeLogic.waiting(madeList(), user)
        if (list.isEmpty() && made.isEmpty()) return false
        val (server, token) = target() ?: return true
        fun ask(method: String, path: String, body: JSONObject?) = asked(server, token, method, path, body)
        val stop = { foreground || stopped() }
        val send = { r: UnsentLogic.Request ->
            ask(r.method, r.path, r.body)?.also { if (UnsentLogic.taken(it.status)) noteSent(token, r, it.body) }
        }
        // Asked before anything goes: a server of before would make a row twice, or delete one somebody has changed.
        val can = MadeLogic.canOf(ask("GET", "api/data/copy?can=1", null)) ?: return true
        fun flushMade(kind: String, ready: (String) -> Boolean = { true }) = MadeLogic.flush(
            kind, user, unsentBook, { madeList() }, { op -> madeAs { MadeLogic.with(it, op) } }, stop, send, ready,
        )
        val rows = if ("id" in can) flushMade("new-row") else MadeLogic.Flushed(0, false)
        if (rows.out) return true
        val out = UnsentLogic.flush(list, unsentBook, stop, send, offers = "offer" in can) { settleUnsent() }
        // Those deleted, once nothing written in them is still to go.
        val drops = if ("seen" in can && !out.retry) {
            flushMade("drop-row") { id -> typed().none { it.optString("id") == id && !it.optBoolean("gone") } }
        } else {
            MadeLogic.Flushed(0, false)
        }
        val retry = rows.retry || out.retry || drops.retry
        // Out of the list, what was ticked in the app is only in the server's: the widgets made of lines read it there.
        if (rows.answered + out.answered + drops.answered > 0) {
            TodayWorker.refresh(app)
            ListWorker.refresh(app)
        }
        Log.i(
            MainActivity.TAG,
            "unsent: the worker sent ${out.answered} of ${list.size}, made ${rows.answered + drops.answered} of ${made.size}, again later: $retry",
        )
        return retry
    }

    /** A worker's request: null when the server was not reached. */
    private fun asked(server: String, token: String, method: String, path: String, body: JSONObject?): HttpAnswer? = try {
        Http.send(method, "$server/$path", token, body?.toString(), connectMs = connectMs(path))
            .also { if (it.status == 401) over(token) }
    } catch (e: IOException) {
        null
    }

    // ---------- the widget of the day (TodayWidget, TodayRules) ----------
    /** What `account` ticked on it and the server has not taken. */
    fun ticks(account: String?): List<JSONObject> = TodayRules.ticksOf(storeRead(TodayRules.TICKS_FILE), account)

    /** Those ticks changed, on the disk before it returns. */
    fun changeTicks(fn: (String?) -> List<JSONObject>) = synchronized(TODAY_LOCK) {
        val next = fn(storeRead(TodayRules.TICKS_FILE))
        if (next.isEmpty()) storeRemove(TodayRules.TICKS_FILE) else storeWrite(TodayRules.TICKS_FILE, UnsentLogic.text(next))
    }

    /** What the app keeps unsent of who is in: its boxes are shown as it left them. */
    fun waitingWrites(): List<JSONObject> = UnsentLogic.ofAccount(UnsentLogic.parse(storeRead(UNSENT_FILE)), str("user"))

    /** Sends `account`'s ticks (`TodayRules.flush`); `taken` runs for each the server has. True when some are left. */
    fun sendTicks(account: String, stopped: () -> Boolean, taken: (JSONObject) -> Unit): Boolean {
        val list = ticks(account)
        if (list.isEmpty()) return false
        val (server, token) = target()?.takeIf { inAccount() == account } ?: return true
        val can = MadeLogic.canOf(asked(server, token, "GET", "api/data/copy?can=1", null)) ?: return true
        val send = { r: UnsentLogic.Request -> asked(server, token, r.method, r.path, r.body) }
        return TodayRules.flush(list, "offer" in can, stopped, send) { w, took ->
            if (took) taken(w)
            changeTicks { TodayRules.without(it, w) }
        }
    }

    /** The day, as the server says it now: null when it was not reached. */
    fun today(): HttpAnswer? {
        val zone = URLEncoder.encode(ZoneId.systemDefault().id, "UTF-8")
        // `can`: this app knows an event of an external calendar when it comes (task 386). `widget`: a widget asks (D-199).
        return read("api/data/today?tz=$zone&can=external&widget=1")
    }

    private fun read(path: String): HttpAnswer? = target()?.let { (server, token) -> asked(server, token, "GET", path, null) }

    // ---------- the widgets of the views he saved (ListWidget, ListRules) ----------
    /** The first rows of `v`, as the server says them now to `account`: null when it was not reached. */
    fun view(account: String, v: ListRules.View): HttpAnswer? =
        read(ListRules.path(v, ZoneId.systemDefault(), ListRules.mark(storeRead(v.file), account)))

    /** His collections, with the views he saved of each. */
    fun types(): HttpAnswer? = read("api/data/types")

    /** What the worker sent, for the page to show it over the device's copy; not once that session (`sent`) is over. */
    private fun noteSent(sent: String, r: UnsentLogic.Request, answer: String) {
        if (target()?.second != sent) return
        madeAs { MadeLogic.withSent(it, str("user"), r, answer) ?: it }
    }

    /** One queued capture, sent by the worker with the app closed (POST /api/v1/actions). */
    fun sendAction(request: JSONObject): QueueLogic.Outcome {
        val (server, token) = target() ?: return QueueLogic.Outcome.Retry
        return try {
            val r = Http.send("POST", "$server/$ACTIONS", token, request.toString(), connectMs = connectMs(ACTIONS))
            if (r.status == 401) over(token)
            QueueLogic.outcome(r.status, r.body)
        } catch (e: IOException) {
            QueueLogic.Outcome.Retry
        }
    }

    /** What the recorder tells the server: its status, or null when it was not reached. */
    fun tell(method: String, path: String, body: String): Int? {
        val (server, token) = target() ?: return null
        return try {
            Http.send(method, "$server/$path", token, body, 10_000).status
        } catch (e: IOException) {
            null
        }
    }

    // ---------- the page's small files (queue, last answers) ----------
    fun storeFile(name: String): File {
        require(Paths.storeName(name)) { "bad name" }
        return File(storeDir, name)
    }

    private fun lockFor(name: String) = when (name) {
        UNSENT_FILE, MADE_FILE -> UNSENT_LOCK
        // Never the queue's, which is held while a capture is sent: a press on the home screen would wait for the network.
        TodayRules.FILE, TodayRules.TICKS_FILE -> TODAY_LOCK
        QUEUE_FILE -> QUEUE_LOCK
        // The rest of what the app opens with, and the lists of the views he saved, for the same reason (task 353).
        else -> FILES_LOCK
    }

    fun storeRead(name: String): String? = synchronized(lockFor(name)) {
        storeFile(name).takeIf { it.exists() }?.readText()
    }

    fun storeWrite(name: String, text: String) {
        synchronized(lockFor(name)) {
            val f = storeFile(name)
            val tmp = File(f.parentFile, "${f.name}.tmp")
            tmp.writeText(text)
            if (!tmp.renameTo(f)) {
                f.writeText(text)
                tmp.delete()
            }
            if (name == QUEUE_FILE && QueueLogic.waiting(text)) QueueWorker.backstop(app)
        }
        if (name == QUEUE_FILE) QueueWorker.ask(app, foreground, true) { QueueWorker.scheduleFor(app, text) }
    }

    fun storeRemove(name: String) {
        synchronized(lockFor(name)) { storeFile(name).delete() }
    }

    /** All there are, for the page to take off the phone what is not to stay when the account leaves it. */
    fun storeNames(): List<String> =
        storeDir.list().orEmpty().filter { Paths.storeName(it) && it != TodayRules.TICKS_FILE }

    companion object {
        /** Where the page is served from (MainActivity): its databases are of it. */
        private const val ORIGIN = "https://appassets.androidplatform.net"
        const val QUEUE_FILE = "queue.json"
        /** What was typed and has no answer yet (the page's `core/unsent.ts`), kept at once by `keepUnsent`. */
        const val UNSENT_FILE = "unsent.json"

        /** What was made and deleted without network, and what the worker sent with no page to note it (docs/datos.md §11.6). */
        const val MADE_FILE = "made-offline.json"

        private const val ACTIONS = "api/v1/actions"

        /** Page writes and the worker's flush of the queue never interleave inside the process. */
        val QUEUE_LOCK = Any()

        /** The same for `unsent.json`, held only while the file is read or written, never over the network. */
        val UNSENT_LOCK = Any()

        /** The same for the files of the widget of the day, held only while one is read or written. */
        private val TODAY_LOCK = Any()

        /** The same for the page's other files. */
        private val FILES_LOCK = Any()

        /** The activity is in front: the page sends the queue itself (minute ticks). */
        @Volatile var foreground = false

        @Volatile private var instance: Shell? = null

        fun get(context: Context): Shell =
            instance ?: synchronized(this) { instance ?: Shell(context).also { instance = it } }
    }
}
