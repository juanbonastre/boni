package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit
import java.util.zip.CRC32

/**
 * What goes on in a test call, as it goes (docs/llamadas.md §13, D-186): all that the microphone gives, in a file of its
 * own, and beside it what Boni said, what was understood of each piece and what it took. Only a try has one. Nothing that
 * fails here is heard of in the call.
 */
class CallTrace(private val dir: File, private val began: Long) {
    private val events = JSONArray()
    private val sound = File(dir, SOUND)
    private var out: BufferedOutputStream? = null
    private var samples = 0
    private var closed = false

    init {
        runCatching {
            dir.mkdirs()
            out = sound.outputStream().buffered().apply { write(ByteArray(HEAD)) }
        }
    }

    /** How much of the microphone has been kept, in ms: what an event is dated by, to be found in the sound. */
    private val at get() = samples * 1000L / Cutter.RATE

    @Synchronized
    fun heard(x: ShortArray, count: Int) {
        val to = out ?: return
        if (closed || samples + count > MOST) return
        val bytes = ByteBuffer.allocate(count * 2).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until count) bytes.putShort(x[i])
        // A full disk: what there is stays, and no more of it is written.
        runCatching { to.write(bytes.array()) }.onSuccess { samples += count }.onFailure { out = null }
    }

    @Synchronized
    fun add(what: String, vararg of: Pair<String, Any>) {
        if (closed || events.length() >= MOST_EVENTS) return
        events.put(JSONObject().put("at", at).put("what", what).apply { of.forEach { (k, v) -> put(k, v) } })
    }

    /** One reading of the recogniser's. `pcm`: what it was given, by its length and its CRC, to be found in the sound. */
    fun read(pcm: ByteArray, lead: Boolean, text: String, tookMs: Long) = add(
        "read", "text" to text.take(MOST_TEXT), "ms" to pcm.size / 2 * 1000L / Cutter.RATE,
        "crc" to CRC32().apply { update(pcm) }.value, "lead" to lead, "took" to tookMs,
    )

    /** It is over: `about` goes with what there is, and it is a kept one from now on. */
    @Synchronized
    fun close(id: String, about: JSONObject) {
        if (closed) return
        closed = true
        runCatching {
            out?.close()
            RandomAccessFile(sound, "rw").use { f ->
                f.setLength(HEAD + samples * 2L)
                f.write(head(samples * 2))
            }
            about.put("id", id).put("began", began).put("ms", at).put("events", events)
            // The server takes so many letters (`TRIAL_LIMITS`): what helps least goes first.
            if (about.toString().length > MOST_LETTERS) for (i in 0 until events.length()) events.getJSONObject(i).remove("levels")
            while (about.toString().length > MOST_LETTERS && events.length() > 0) events.remove(events.length() - 1)
            // Whole or not at all: one with no log is no call.
            File(dir, "$LOG.part").apply { writeText(about.toString()) }.renameTo(File(dir, LOG))
        }.onFailure { Log.w(MainActivity.TAG, "call: the try was not kept: ${it.message}") }
    }

    @Synchronized
    fun drop() {
        closed = true
        runCatching { out?.close() }
        dir.deleteRecursively()
    }

    companion object {
        const val SOUND = "sound.wav"
        const val LOG = "log.json"
        private const val HEAD = 44
        private const val MOST = Cutter.RATE * 180
        private const val MOST_EVENTS = 400
        private const val MOST_TEXT = 2_000
        private const val MOST_LETTERS = 39_000

        /** What a WAV begins with: one channel of 16 bits. */
        private fun head(bytes: Int): ByteArray = ByteBuffer.allocate(HEAD).order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".toByteArray()).putInt(HEAD - 8 + bytes).put("WAVEfmt ".toByteArray()).putInt(16)
            .putShort(1).putShort(1).putInt(Cutter.RATE).putInt(Cutter.RATE * 2).putShort(2).putShort(16)
            .put("data".toByteArray()).putInt(bytes).array()
    }
}

/**
 * The test calls this phone keeps, to know later how each went (D-186): at most `MOST`, for `KEPT_MS`, and gone at once when
 * he deletes one or his account leaves. Files with nothing of Android in them: `dir` is a folder of their own.
 */
class CallTrials(private val dir: File, private val now: () -> Long = System::currentTimeMillis) {
    /** The one that goes on: with no log yet, it is not one that was cut short. */
    private var going: String? = null

    @Synchronized
    fun begin(id: String): CallTrace {
        going = id
        sweep()
        return CallTrace(File(dir, id), now())
    }

    @Synchronized
    fun keep(id: String, trace: CallTrace, about: JSONObject) {
        // Its account left as it ended: nothing of it stays.
        if (going != id) return trace.drop()
        trace.close(id, about)
        going = null
        sweep()
    }

    private fun log(id: String): JSONObject? = runCatching { JSONObject(File(File(dir, id), CallTrace.LOG).readText()) }.getOrNull()

    /** Old ones, those over the most and those cut short go. */
    @Synchronized
    fun sweep() {
        val all = dir.listFiles().orEmpty().filter { it.name != going }.map { it to log(it.name)?.optLong("began", 0) }
        val (kept, cut) = all.partition { (_, began) -> began != null && now() - began in -SKEW_MS until KEPT_MS }
        val over = kept.sortedByDescending { it.second }.drop(MOST)
        for ((f) in cut + over) f.deleteRecursively()
    }

    /** The newest first. */
    @Synchronized
    fun all(): List<JSONObject> {
        sweep()
        return dir.listFiles().orEmpty().mapNotNull { log(it.name) }.sortedByDescending { it.optLong("began") }
    }

    /** How he says it went; null, he says nothing of it. */
    fun mark(id: String, mark: String?): Boolean =
        (mark == null || mark in MARKS) && write(id) { if (mark == null) it.remove("mark") else it.put("mark", mark) }

    @Synchronized
    private fun write(id: String, change: (JSONObject) -> Unit): Boolean {
        val log = all().firstOrNull { it.optString("id") == id } ?: return false
        change(log)
        val at = File(File(dir, id), CallTrace.LOG)
        return runCatching { File("${at.path}.part").apply { writeText(log.toString()) }.renameTo(at) }.getOrDefault(false)
    }

    /** As a WAV; null when it is not here any more. */
    @Synchronized
    fun sound(id: String): ByteArray? =
        if (all().none { it.optString("id") == id }) null else runCatching { File(File(dir, id), CallTrace.SOUND).readBytes() }.getOrNull()

    /**
     * He sends this one's sound, to be heard from his server (`PUT …/sound`), which has its log first. "" once it is there,
     * or why it is not: `gone` from this phone, `offline`, or `refused` (a server from before takes none).
     */
    fun send(id: String, request: (path: String, body: String) -> JSONObject): String {
        val sound = sound(id) ?: return "gone"
        // By hand: JSONObject writes each «/» as two letters, and a silence is full of them.
        val body = "{\"sound\":\"${java.util.Base64.getEncoder().encodeToString(sound)}\"}"
        give(request).let { if (it != "") return it }
        asked(request(CallRules.path("trials/$id/sound"), body)).let { if (it != "") return it }
        // Deleted as it went: its log's going, told next, takes it from there too.
        return if (write(id) { it.put("sent", true) }) "" else "gone"
    }

    /** Has the server keep the logs there are here, and no other: "", `offline` or `refused`, as `send`. */
    fun give(request: (path: String, body: String) -> JSONObject): String =
        asked(request(CallRules.path("trials"), said(all()).toString()))

    private fun asked(r: JSONObject): String = when {
        !CallRules.said(r).reached || r.optBoolean("notConfigured") -> "offline"
        r.optInt("status") != 200 -> "refused"
        else -> ""
    }

    /** There is nothing to take away, now or later. */
    @Synchronized
    fun none() = going == null && all().isEmpty()

    /** One, or all. */
    @Synchronized
    fun remove(id: String?) {
        for (f in dir.listFiles().orEmpty()) if (if (id == null) f.name != going else f.name == id) f.deleteRecursively()
    }

    /** His account leaves the phone. */
    @Synchronized
    fun forget() {
        going = null
        dir.deleteRecursively()
    }

    companion object {
        val MARKS = listOf("good", "fair", "bad")
        const val MOST = 20
        const val KEPT_MS = 7L * 24 * 60 * 60 * 1000

        /** A clock put right may leave one a little ahead. */
        private const val SKEW_MS = 24L * 60 * 60 * 1000

        @Volatile private var one: CallTrials? = null
        fun get(context: Context): CallTrials = one ?: synchronized(this) {
            one ?: CallTrials(File(context.applicationContext.filesDir, "call-trials")).also { one = it }
        }

        /** What is kept of a try beside what went on in it: with what it was heard and said, and how it ended. */
        fun about(app: Context, call: LiveCall) = JSONObject()
            .put("language", call.asked.language)
            .put("ears", Voice.get(app).model.name)
            .put("voice", Speech.get(app).model.name)
            .put("speaker", Speech.get(app).speaker)
            .put("app", app.packageManager.getPackageInfo(app.packageName, 0).versionName.orEmpty())
            .put("cores", Runtime.getRuntime().availableProcessors())
            .put("why", call.why?.name?.lowercase().orEmpty())
            // Said before it was kept, as he hung up.
            .apply { MARKS.getOrNull(call.mark)?.let { put("mark", it) } }
            .put("replies", JSONArray(call.replies.map { JSONObject().put("rest", it.rest).put("read", it.read).put("voice", it.voice) }))

        /** What he sees of them in the page, and what goes to his server: the log alone; the sound, by `send`. */
        fun said(all: List<JSONObject>): JSONObject = JSONObject().put("trials", JSONArray(all))

        /** Something of them changed: his server has the same, as soon as it can. */
        fun tell(app: Context) = CallTrialWorker.send(app)
    }
}

/**
 * Has his server keep the logs that this phone keeps, and no other (D-186): what is deleted here goes there too. And while
 * there is any, takes away those that are a week old with nobody opening Boni.
 */
class CallTrialWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val app = applicationContext
        val trials = CallTrials.get(app)
        if (tags.contains(SWEEPS)) {
            if (trials.none()) WorkManager.getInstance(app).cancelUniqueWork(SWEEPS)
            return Result.success()
        }
        val shell = Shell.get(app)
        shell.inAccount() ?: return Result.success()
        // A server from before does not keep them: they stay here.
        return if (trials.give { path, body -> shell.request("PUT", path, body) } == "offline") Result.retry() else Result.success()
    }

    companion object {
        private const val SWEEPS = "boni-call-trials-sweep"

        fun send(app: Context) {
            val work = WorkManager.getInstance(app)
            work.enqueueUniqueWork(
                "boni-call-trials", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<CallTrialWorker>().setConstraints(CallWorker.NETWORK)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).addTag(CallAnswerWorker.TAG).build(),
            )
            sweeps(app)
        }

        /** Looks every few hours while there is any. */
        fun sweeps(app: Context) {
            WorkManager.getInstance(app).enqueueUniquePeriodicWork(
                SWEEPS, ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<CallTrialWorker>(6, TimeUnit.HOURS).addTag(SWEEPS).build(),
            )
        }
    }
}
