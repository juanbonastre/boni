package io.github.juanbonastre.boni

import android.content.Context
import android.util.Log
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Boni's ears and its voice on this phone (docs/conversacion.md §3.7, D-124): what each one needs is downloaded once
 * from its public release, and works here. The page opens the microphone and hands over the sound (`Voice`), and plays
 * what comes of a sentence (`Speech`): neither is written down nor sent anywhere. Of several that do the same, he chooses
 * which (D-187).
 */
abstract class Local<T : Any>(context: Context, folder: String, models: List<VoiceModel>) {
    private val set = VoiceSet(File(context.filesDir, folder), models, ::open)
    private val files get() = set.used()

    /** The one in use, which may not be here yet. */
    val model get() = files.model

    /** One at a time, on its own thread: its native code is asked by nobody else, and it goes from here too. */
    private val lane = Executors.newSingleThreadScheduledExecutor()
    private var one: T? = null
    private var idle: ScheduledFuture<*>? = null

    /** What `one` was made of: another may have been chosen since. */
    private var of: VoiceFiles? = null

    protected abstract fun make(model: VoiceModel, path: (String) -> String): T
    protected abstract fun end(it: T)

    fun state(): JSONObject = files.let(::said)

    private fun said(it: VoiceFiles) = JSONObject()
        .put("ready", it.ready())
        .put("bytes", it.model.bytes)
        .put("have", it.have())
        .put("coming", set.comes(it))

    /** All that he can choose from, and which is in use. */
    fun all(): JSONArray {
        val used = files
        return JSONArray(set.all().map { said(it).put("id", it.model.name).put("used", it === used) })
    }

    /**
     * Downloads the one in use, or the one of `name`, which is the one in use from then on; from where it was left. It
     * returns when it ended, and how ("ready", "cancelled", "offline"…).
     */
    fun get(name: String?, progress: (have: Long, bytes: Long) -> Unit): String = set.get(name, progress)

    /** Stops the download that goes on; with a `name`, only if it is its own. */
    fun cancel(name: String? = null) = set.cancel(name)

    /** From the next time it is asked something; false when that one is not here. */
    fun choose(name: String): Boolean = set.choose(name)

    /** Takes the files of one that is not in use off the phone. */
    fun remove(name: String): Boolean = lane.submit<Boolean> {
        // On the lane: what it is reading, or being loaded for, it ends before its files go from under it.
        set.remove(name).also { if (it && of?.model?.name == name) unload() }
    }.get()

    /** A file of its own beside the model's, which goes with them; null while they are not here. */
    protected fun beside(name: String): File? = files.let { if (it.ready()) File(it.path(name)) else null }

    /** `then`: once it is loaded. */
    fun warm(then: () -> Unit = {}) {
        lane.execute {
            try {
                if (files.ready()) loaded()
                then()
                rest()
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "voice: ${e.message}")
            }
        }
    }

    /** `work`: with what was loaded, and which one it is. Whole with that one, chosen another meanwhile or not. */
    protected fun <R> use(work: (T, VoiceModel) -> R): R = lane.submit<R> {
        if (!files.ready()) throw IOException("${model.name} is not here")
        try {
            val it = loaded()
            work(it, of?.model ?: model)
        } finally {
            rest()
        }
    }.get()

    private fun loaded(): T {
        val now = files
        if (of !== now) unload()
        return one ?: make(now.model, now::path).also {
            one = it
            of = now
        }
    }

    private fun unload() {
        one?.let(::end)
        one = null
    }

    /** The recogniser takes about 1 GB of the phone's memory: with nothing asked of it for a while, it goes. */
    private fun rest() {
        idle?.cancel(false)
        idle = lane.schedule(::unload, IDLE_S, TimeUnit.SECONDS)
    }

    protected companion object {
        const val IDLE_S = 90L
        fun threads() = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)

        /** The file from byte `from` on; the server may give it whole instead, and says so. */
        private fun open(url: String, from: Long): VoiceFiles.Answer {
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            // How long it may stand still: a slow download goes on for as long as it takes.
            conn.readTimeout = 60_000
            if (from > 0) conn.setRequestProperty("Range", "bytes=$from-")
            val status = conn.responseCode
            if (status != 200 && status != 206) {
                conn.disconnect()
                throw IOException("download $status")
            }
            return VoiceFiles.Answer(conn.inputStream, rest = status == 206)
        }
    }
}

/** What turns speech into words. */
class Voice private constructor(context: Context) :
    Local<OfflineRecognizer>(context, "voice", VoiceModel.EARS) {
    override fun make(model: VoiceModel, path: (String) -> String) = OfflineRecognizer(
        null,
        OfflineRecognizerConfig(
            featConfig = FeatureConfig(sampleRate = RATE, featureDim = 80),
            modelConfig = OfflineModelConfig(
                transducer = OfflineTransducerModelConfig(
                    encoder = path("encoder.int8.onnx"),
                    decoder = path("decoder.int8.onnx"),
                    joiner = path("joiner.int8.onnx"),
                ),
                tokens = path("tokens.txt"),
                // Said outright: this sherpa-onnx does not know the name that TinyASR gives itself, and closes the app.
                modelType = if (model.nemo) "nemo_transducer" else "transducer",
                numThreads = threads(),
            ),
        ),
    )

    override fun end(it: OfflineRecognizer) = it.release()

    /** Loaded, and asked once already: the first time takes longer than the others. */
    fun ready() = thread(name = "voice-ready") {
        runCatching { use { r, _ -> words(r, FloatArray(RATE), null) } }.onFailure { Log.w(MainActivity.TAG, "voice: ${it.message}") }
    }

    /**
     * What is said in `pcm`: 16-bit samples, the low byte first, one channel, 16,000 a second. A recogniser of many languages
     * cannot be told which, and takes a lone «sí» for an English «see»: `lead` is a phrase in his language that it hears
     * first (`VoiceLead`), and its words are left out. One that `leads` not is not given it.
     */
    fun recognise(pcm: ByteArray, lead: FloatArray? = null, english: Boolean = false): String =
        use { r, its -> VoiceLead.read(samples(pcm), lead.takeIf { its.nemo }, english) { x, phrase -> words(r, x, phrase) } }

    /** Whether the one in use hears that phrase first. */
    val leads get() = model.nemo

    private fun words(r: OfflineRecognizer, x: FloatArray, lead: FloatArray?): String {
        val stream = r.createStream()
        return try {
            stream.acceptWaveform(if (lead == null) x else lead + FloatArray(RATE * VoiceLead.REST_MS / 1000) + x, RATE)
            r.decode(stream)
            val said = r.getResult(stream)
            if (lead == null) said.text
            else VoiceLead.after(said.tokens, said.timestamps, lead.size.toFloat() / RATE)
        } finally {
            stream.release()
        }
    }

    companion object {
        const val RATE = 16_000

        @Volatile private var one: Voice? = null
        fun get(context: Context): Voice =
            one ?: synchronized(this) { one ?: Voice(context.applicationContext).also { one = it } }

        fun samples(pcm: ByteArray): FloatArray {
            val s = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            return FloatArray(s.remaining()) { s.get(it) / 32768f }
        }
    }
}

/** The phrase that the recogniser hears before what he says, in Boni's own voice, for it to know the language. */
object VoiceLead {
    /** Between it and what he says: the recogniser says that a word begins up to 0.4 s before it does. */
    const val REST_MS = 600

    /** How long after it its own word and its stop may be dated, in seconds; nothing he says begins, or is over, by then. */
    private const val LATE_WORD = 0.15f
    private const val LATE = 0.45f
    private val LANGUAGES = listOf("es", "en")

    /** With a voice in it for this long, a piece is heard alone: after the phrase, whole sentences were lost. */
    private const val LONG_MS = 1_000

    /** A moment of sound; and what part of the loudest one is a voice. */
    private const val MOMENT_MS = 20
    private const val VOICE = 0.1

    /**
     * How loud a piece is made, and the faint noise under it. Where a microphone takes the noise away, the silence around a
     * voice is a nothing that the recogniser never heard as it learnt, and it gives no words for what is clearly said.
     */
    private const val PEAK = 0.5f
    private const val FAINT = 0.02f

    /** What a breath, a knock or a hum comes out as when it is heard alone. */
    private val NOISES =
        "yeah yes yep okay ok right all mm mmm mhm hmm hm uh um oh ah huh thank thanks you very much th no one".split(' ').toSet()

    /** As short as it can be: he waits for it to be read each time. A longer one made it no better. */
    fun text(language: String) = if (language == "en") "Hello." else "Hola."

    /** The sound of it, as the recogniser takes it. */
    fun of(said: Speech.Said): FloatArray {
        val x = Voice.samples(said.pcm)
        val step = said.rate.toDouble() / Voice.RATE
        // Each one is the mean of those it stands for: what is too high for so few a second would come back as noise.
        return FloatArray((x.size / step).toInt()) { i ->
            val from = (i * step).toInt()
            val to = ((i + 1) * step).toInt().coerceIn(from + 1, x.size)
            var sum = 0f
            for (k in from until to) sum += x[k]
            sum / (to - from)
        }
    }

    /** The commonest words of Spanish, without those that English has more than it. */
    private val SPANISH = (
        "de la que el en y los se del las un por una su para es al lo como más pero le " +
            "ha si sí sé sin sobre este esta esto está ya entre cuando todo ser dos también fue era " +
            "muy hasta desde mi porque estoy nos te hay eso bien vale gracias hoy mañana ahora luego tengo"
        ).split(' ').toSet()

    /** As loud as the others, with a faint noise under it: always the same, so that a piece is always read the same. */
    fun even(x: FloatArray): FloatArray {
        val most = x.maxOfOrNull(::abs) ?: 0f
        val k = if (most > 0) PEAK / most else 0f
        var seed = 1L
        return FloatArray(x.size) {
            seed = seed * 16_807 % 2_147_483_647
            x[it] * k + (seed / 2_147_483_647f - 0.5f) * FAINT
        }
    }

    /** From the first moment of a voice in it to the last, in ms. */
    fun voicedMs(x: FloatArray): Int {
        val moment = Voice.RATE * MOMENT_MS / 1000
        val loud = List(x.size / moment) { i ->
            var sum = 0.0
            for (k in i * moment until (i + 1) * moment) sum += x[k] * x[k]
            sqrt(sum)
        }
        val over = (loud.maxOrNull() ?: 0.0) * VOICE
        val first = loud.indexOfFirst { it > over }
        return if (first < 0) 0 else (loud.indexOfLast { it > over } - first + 1) * MOMENT_MS
    }

    /** Whether words heard alone are somebody's, and no noise: three, or two of Spanish, or one that is long. */
    fun said(text: String): Boolean {
        val all = wordsOf(text)
        val own = all - NOISES
        return all.size > 1 && spanish(all) || all.size > 2 && own.size > 1 || own.any { it.length > 4 }
    }

    /**
     * Whether words heard alone can be taken as they are: they are surely Spanish, or so many that they are surely not.
     * «Sí, me viene bien», said low, came out as «Say it mean every year».
     */
    fun sure(text: String): Boolean = wordsOf(text).let { it.size > 6 || spanish(it) }

    private fun spanish(words: Set<String>) = words.any { it in SPANISH }

    private fun wordsOf(text: String): Set<String> = Regex("[\\p{L}\\p{N}]+").findAll(text.lowercase()).map { it.value }.toSet()

    /**
     * What `words` makes of a piece, with the phrase before it or with none. One of a second or more is heard alone; a short
     * one, after the phrase, as alone it may be taken for English; and each the other way when that gives none, or a few
     * words that may not be Spanish. Alone, a breath or a knock comes out as «Yeah» or «Okay», a yes that nobody said, so
     * what is heard so counts only when it is surely somebody's (`said`). `english`: the phrase is in English, and so are
     * his words.
     */
    fun read(x: FloatArray, lead: FloatArray?, english: Boolean = false, words: (FloatArray, FloatArray?) -> String): String {
        fun alone() = words(even(x), null)
        fun kept(text: String) = text.takeIf(::said).orEmpty()
        // As it came, or a breath would be made into a word more often; and evened only if that gives nothing.
        fun bare() = words(x, null).ifBlank { kept(alone()) }
        if (lead == null) return bare()
        val long = if (voicedMs(x) >= LONG_MS) alone() else null
        if (long != null && said(long) && (english || sure(long))) return long
        val short = runCatching { words(x, lead) }.getOrElse { return kept(long.orEmpty()).ifEmpty(::bare) }
        return short.ifBlank { kept(long ?: alone()) }
    }

    /** What was heard from `from` on, in seconds. */
    fun after(tokens: Array<String>, at: FloatArray, from: Float): String {
        // Its stop, and the end of its word, may be dated late too: they are the phrase's all the same.
        val late = tokens.indices.filter { it < at.size && at[it] >= from && at[it] < from + LATE }
        val stop = late.firstOrNull { tokens[it].any { c -> c in "?.!" } }?.takeIf { end ->
            val before = late.takeWhile { it < end }.joinToString("") { tokens[it] }.replace("▁", "").trim()
            LANGUAGES.any { text(it).trimEnd('.').endsWith(before, ignoreCase = true) }
        } ?: -1
        return tokens.indices.filter { it > stop && it < at.size && at[it] >= from + LATE_WORD }.joinToString("") { tokens[it] }.replace('▁', ' ')
            // What the recogniser could not write goes.
            .replace("<unk>", " ").trimStart { it.isWhitespace() || it in "?.!,…" }.trim()
    }
}

/** What says a sentence aloud: its sound, for the page to play. */
class Speech private constructor(context: Context) :
    Local<OfflineTts>(context, "speech", listOf(VoiceModel.SUPERTONIC)) {
    class Said(val pcm: ByteArray, val rate: Int)

    private val prefs = context.getSharedPreferences("voice", Context.MODE_PRIVATE)

    /** Which of its voices he chose, from 0 (D-187); until he does, `FIRST`. */
    var speaker: Int
        get() = prefs.getInt("speaker", FIRST).coerceIn(0, VOICES - 1)
        set(of) = prefs.edit().putInt("speaker", of.coerceIn(0, VOICES - 1)).apply()

    override fun make(model: VoiceModel, path: (String) -> String) = OfflineTts(
        null,
        OfflineTtsConfig(
            model = OfflineTtsModelConfig(
                supertonic = OfflineTtsSupertonicModelConfig(
                    durationPredictor = path("duration_predictor.int8.onnx"),
                    textEncoder = path("text_encoder.int8.onnx"),
                    vectorEstimator = path("vector_estimator.int8.onnx"),
                    vocoder = path("vocoder.int8.onnx"),
                    ttsJson = path("tts.json"),
                    unicodeIndexer = path("unicode_indexer.bin"),
                    voiceStyle = path("voice.bin"),
                ),
                numThreads = threads(),
            ),
        ),
    )

    override fun end(it: OfflineTts) = it.release()

    @Volatile private var lead: FloatArray? = null
    private val making = AtomicBoolean()

    /**
     * The phrase for the recogniser to know the language (`VoiceLead`), or null: it is not made yet, and then it is for the
     * next time; or none is needed, as in English, which is what a short word is taken for with nothing before it. Once made
     * it is kept beside the voice's files, as the voice is heavy to load for it each time; and one that fails is asked for no
     * more until the app starts again.
     */
    fun lead(language: String): FloatArray? {
        if (language != "es") return null
        lead?.let { return it }
        // Named for what it says: one kept with other words is made again.
        val kept = beside(named(VoiceLead.text(language), language, "lead")) ?: return null
        val pcm = runCatching { kept.readBytes() }.getOrNull()
        if (pcm != null && pcm.isNotEmpty()) return Voice.samples(pcm).also { lead = it }
        if (making.compareAndSet(false, true)) thread(name = "voice-lead") {
            try {
                val x = VoiceLead.of(phrase(language))
                lead = x
                // Whole or not at all.
                val part = File(kept.path + ".part")
                part.writeBytes(bytes(x))
                if (!part.renameTo(kept)) part.delete()
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "voice: no phrase before it: ${e.message}")
            }
        }
        return null
    }

    /** That phrase, always in the voice it was tried with, whichever he chose: it is for the recogniser alone. */
    fun phrase(language: String): Said = VoiceLead.text(language).let { text ->
        kept(beside(named(text, language, "call"))) { CallSpeech.trimmed(speak(text, language, speaker = 0)) }
    }

    /**
     * A sentence of a call, without the silence around it. What Boni says in every call (`CallWords.always`) has nothing of
     * his: made once, it is kept beside the voice's files, and no call waits for it again.
     */
    fun call(text: String, language: String): Said {
        val by = speaker
        val at = if (text in CallWords.of(language).always) beside(named(text, language, "call", by)) else null
        // What is made in the call itself has him waiting: half the time, and as well understood.
        return kept(at) { CallSpeech.trimmed(speak(text, language, if (at == null) SOON_STEPS else STEPS, by)) }
    }

    /** Voice 0's are named as when it was the only one: what a phone has kept goes on being good. */
    private fun named(text: String, language: String, what: String, by: Int = 0) =
        "$what-$language-${if (by == 0) "" else "$by-"}${UUID.nameUUIDFromBytes(text.toByteArray())}.pcm"

    /** What Boni says in most calls, made while there is none, for the next one; `goes`: whether to go on. */
    fun usual(language: String, goes: () -> Boolean) = thread(name = "voice-usual") {
        runCatching { for (s in CallWords.of(language).usual) if (goes()) call(s, language) else break }
            .onFailure { Log.w(MainActivity.TAG, "voice: ${it.message}") }
    }

    /** In which of its voices, how fast and in how many steps: the same in boni-desktop's speech-worker.cjs. */
    fun speak(text: String, lang: String, steps: Int = STEPS, speaker: Int = this.speaker): Said = use { v, _ ->
        val how = GenerationConfig(sid = speaker, speed = 1.1f, numSteps = steps, extra = mapOf("lang" to lang))
        val said = v.generateWithConfig(text.take(1000), how)
        Said(bytes(said.samples), said.sampleRate)
    }

    companion object {
        /** How many voices it has. */
        const val VOICES = 10

        /** The one it speaks with until he chooses: «Voz 2», as in boni-desktop's settings.cjs. */
        const val FIRST = 1
        private const val STEPS = 8
        private const val SOON_STEPS = 5
        private const val KEPT_HEAD = 8

        @Volatile private var one: Speech? = null
        fun get(context: Context): Speech =
            one ?: synchronized(this) { one ?: Speech(context.applicationContext).also { one = it } }

        /** What `make` says, kept in `at` the first time: how many samples a second, how many bytes, and these. */
        fun kept(at: File?, make: () -> Said): Said {
            if (at == null) return make()
            runCatching {
                val all = at.readBytes()
                val head = ByteBuffer.wrap(all)
                val rate = head.int
                if (rate in 8_000..48_000 && head.int == all.size - KEPT_HEAD) return Said(all.copyOfRange(KEPT_HEAD, all.size), rate)
            }
            val said = make()
            runCatching {
                // Whole or not at all.
                val part = File.createTempFile("call", ".part", at.parentFile)
                part.writeBytes(ByteBuffer.allocate(KEPT_HEAD).putInt(said.rate).putInt(said.pcm.size).array() + said.pcm)
                if (!part.renameTo(at)) part.delete()
            }.onFailure { Log.w(MainActivity.TAG, "voice: not kept: ${it.message}") }
            return said
        }

        /** As the page reads it: 16-bit samples, the low byte first. */
        fun bytes(samples: FloatArray): ByteArray {
            val out = ByteBuffer.allocate(samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
            for (v in samples) out.putShort((v.coerceIn(-1f, 1f) * 32767).toInt().toShort())
            return out.array()
        }
    }
}

/** What is downloaded: its address, how big it is, its SHA-256, and the files that are used, with their sizes. */
class VoiceModel(
    val name: String,
    val url: String,
    val bytes: Long,
    val sha256: String,
    val files: Map<String, Long>,
    /** A recogniser made as NVIDIA's are: of many languages, it hears a phrase in his first (`VoiceLead`). */
    val nemo: Boolean = false,
) {
    /** All these, and why these, are in docs/conversacion.md §3.7; the same in boni-desktop's voice.cjs. */
    companion object {
        /** Parakeet Ultra (Moondream, CC-BY-4.0): Parakeet v3, trained further. */
        val ULTRA = VoiceModel(
            name = "sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8.tar.bz2",
            bytes = 487_805_035,
            sha256 = "daf0c8a415d98707b4d0815387d9fce02449725710f7447062578a5dd823d50b",
            files = mapOf(
                "encoder.int8.onnx" to 42_455_741,
                "encoder.int8.weights" to 610_897_920,
                "decoder.int8.onnx" to 11_845_274,
                "joiner.int8.onnx" to 6_355_277,
                "tokens.txt" to 93_939,
            ),
            nemo = true,
        )

        /** Parakeet TDT 0.6b v3 (NVIDIA, CC-BY-4.0), as sherpa-onnx packs it: the only one until D-187. */
        val PARAKEET = VoiceModel(
            name = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2",
            bytes = 488_140_948,
            sha256 = "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d",
            files = mapOf(
                "encoder.int8.onnx" to 42_455_691,
                "encoder.int8.weights" to 610_897_920,
                "decoder.int8.onnx" to 11_845_274,
                "joiner.int8.onnx" to 6_355_277,
                "tokens.txt" to 93_939,
            ),
            nemo = true,
        )

        /** TinyASR (Telegram, GPL-3.0), only for Spanish: small and quick. */
        val TINY = VoiceModel(
            name = "sherpa-onnx-tiny-asr-zipformer-es-int8",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-tiny-asr-zipformer-es-int8.tar.bz2",
            bytes = 55_129_623,
            sha256 = "1060e3b8b7e87c93ef4a12eae51d80bee2857f14d7dfa60d42d09abb04d7fbb9",
            files = mapOf(
                "encoder.int8.onnx" to 63_834_398,
                "decoder.int8.onnx" to 2_132_870,
                "joiner.int8.onnx" to 2_693_519,
                "tokens.txt" to 43_879,
            ),
        )

        /** What he can choose from, in its order: the first, for who has none. */
        val EARS = listOf(ULTRA, PARAKEET, TINY)

        /** Supertonic 3 (Supertone; code MIT, weights OpenRAIL-M), as sherpa-onnx packs it. */
        val SUPERTONIC = VoiceModel(
            name = "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
            bytes = 128_774_318,
            sha256 = "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
            files = mapOf(
                "duration_predictor.int8.onnx" to 3_700_147,
                "text_encoder.int8.onnx" to 36_416_150,
                "vector_estimator.int8.onnx" to 78_400_833,
                "vocoder.int8.onnx" to 25_991_073,
                "tts.json" to 8_253,
                "unicode_indexer.bin" to 262_144,
                "voice.bin" to 517_168,
            ),
        )
    }
}

/**
 * Those of a kind that he can choose from (D-187), in the same folder (`dir`), with nothing of Android in it: each comes
 * when he asks for it and stays until he takes it away, and one is in use.
 */
class VoiceSet(
    private val dir: File,
    models: List<VoiceModel>,
    open: (url: String, from: Long) -> VoiceFiles.Answer,
    free: (File) -> Long = { it.usableSpace },
) {
    private val files = models.map { VoiceFiles(dir, it, open, free) }
    private val choice = File(dir, "chosen")
    private val turn = Any()

    @Volatile private var coming: VoiceFiles? = null

    /** A download asked for: it may be waiting for the one before, and be stopped there. */
    private class Ask(val of: VoiceFiles) {
        @Volatile var left = false
    }
    private val asks = CopyOnWriteArrayList<Ask>()

    fun all(): List<VoiceFiles> = files
    private fun of(name: String) = files.firstOrNull { it.model.name == name }

    fun comes(it: VoiceFiles) = it === coming

    /** What he chose; until he does, the one that the phone has. With none here, the one that comes, or the first. */
    fun used(): VoiceFiles = runCatching { choice.readText() }.getOrNull()?.let(::of)?.takeIf { it.ready() }
        ?: files.firstOrNull { it.ready() } ?: coming ?: files.first()

    /** One at a time. Asked for by its name, it is the one in use once it is here. */
    fun get(name: String?, progress: (have: Long, bytes: Long) -> Unit): String {
        val it = if (name == null) used() else of(name) ?: return "error"
        val ask = Ask(it)
        asks += ask
        val got = try {
            if (it.ready()) "ready" else synchronized(turn) {
                if (ask.left) return "cancelled"
                coming = it
                try {
                    it.get { have -> progress(have, it.model.bytes) }
                } finally {
                    coming = null
                }
            }
        } finally {
            asks -= ask
        }
        return if (got == "ready" && name != null && !choose(name)) "error" else got
    }

    /** The one that comes; or that of `name`, which may be waiting for another, and no other. */
    fun cancel(name: String? = null) {
        val now = coming
        if (name != null) asks.forEach { if (it.of.model.name == name) it.left = true }
        if (name == null || now?.model?.name == name) now?.cancel()
    }

    @Synchronized
    fun choose(name: String): Boolean {
        if (of(name)?.ready() != true) return false
        // Whole or not at all.
        val part = File(dir, "chosen.part")
        return runCatching { part.writeText(name) }.isSuccess && part.renameTo(choice)
    }

    @Synchronized
    fun remove(name: String): Boolean {
        // Half of one that is not in use yet can go; the one that hears him, or that comes, cannot.
        val it = of(name)?.takeIf { it !== coming && !(it.ready() && it === used()) } ?: return false
        it.remove()
        return true
    }
}

/** The recogniser's files on the phone (`dir`), with nothing of Android in it: `open` is the network, or a test's. */
class VoiceFiles(
    private val dir: File,
    val model: VoiceModel,
    private val open: (url: String, from: Long) -> Answer,
    private val free: (File) -> Long = { it.usableSpace },
) {
    /** `rest`: only what was asked for; if not, the whole file. */
    class Answer(val body: InputStream, val rest: Boolean)

    private val home = File(dir, model.name)
    private val part = File(dir, "${model.name}.part")
    private val fresh = File(dir, "new")

    @Volatile private var stopped = false

    private fun whole(at: File) = model.files.all { (name, bytes) -> File(at, name).length() == bytes }

    fun ready() = whole(home)
    fun have(): Long = if (ready()) model.bytes else part.length()
    fun path(name: String): String = File(home, name).path

    fun cancel() {
        stopped = true
    }

    fun remove() {
        home.deleteRecursively()
        part.delete()
    }

    /** Asked again while it goes, it waits for it and finds it done. */
    @Synchronized
    fun get(progress: (have: Long) -> Unit): String {
        stopped = false
        return try {
            if (!ready()) bring(progress)
            "ready"
        } catch (e: Stopped) {
            "cancelled"
        } catch (e: NoSpace) {
            "space"
        } catch (e: Exception) {
            // What came stays, and the next time goes on from there.
            when {
                e.message?.contains("ENOSPC") == true -> "space"
                e is Wrong -> "error"
                part.length() < model.bytes -> "offline"
                else -> "error"
            }
        } finally {
            fresh.deleteRecursively()
        }
    }

    private class Stopped : Exception()
    private class NoSpace : Exception()

    /** What came is not the recogniser. */
    private class Wrong : Exception()

    private fun bring(progress: (Long) -> Unit) {
        dir.mkdirs()
        fresh.deleteRecursively()
        if (part.length() > model.bytes) part.delete()
        if (free(dir) < model.bytes - part.length() + model.files.values.sum() + SPARE) throw NoSpace()
        if (part.length() < model.bytes) download(progress)
        if (part.length() != model.bytes || sha(part) != model.sha256) {
            part.delete()
            throw Wrong()
        }
        fresh.mkdirs()
        unpack()
        if (!whole(fresh)) throw Wrong()
        home.deleteRecursively()
        if (!fresh.renameTo(home)) throw Wrong()
        part.delete()
    }

    private fun download(progress: (Long) -> Unit) {
        val answer = open(model.url, part.length())
        answer.body.use { body ->
            var have = if (answer.rest) part.length() else 0L
            FileOutputStream(part, answer.rest).use { out ->
                copy(body, out) {
                    have += it
                    progress(have)
                    have <= model.bytes
                }
            }
        }
        if (part.length() < model.bytes) throw IOException("cut short")
    }

    /** Only the files that are used, by their own names: nothing the pack says decides where one is written. */
    private fun unpack() {
        TarArchiveInputStream(BZip2CompressorInputStream(part.inputStream().buffered(BUFFER), true)).use { tar ->
            while (true) {
                val entry = tar.nextEntry ?: break
                val name = entry.name.substringAfterLast('/')
                if (!entry.isFile || model.files[name] != entry.size) continue
                File(fresh, name).outputStream().use { out -> copy(tar, out) { true } }
            }
        }
    }

    private fun sha(file: File): String {
        val hash = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(BUFFER)
        file.inputStream().use { from ->
            while (true) {
                val n = from.read(buffer)
                if (n < 0) break
                if (stopped) throw Stopped()
                hash.update(buffer, 0, n)
            }
        }
        return hash.digest().joinToString("") { "%02x".format(it) }
    }

    /** Until it ends, `cancel` or `on` (how much more came) says no. */
    private fun copy(from: InputStream, to: FileOutputStream, on: (Int) -> Boolean) {
        val buffer = ByteArray(BUFFER)
        while (true) {
            val n = from.read(buffer)
            if (n < 0) return
            if (stopped) throw Stopped()
            to.write(buffer, 0, n)
            if (!on(n)) return
        }
    }

    private companion object {
        const val BUFFER = 64 * 1024

        /** What has to stay free besides. */
        const val SPARE = 200L * 1024 * 1024
    }
}
