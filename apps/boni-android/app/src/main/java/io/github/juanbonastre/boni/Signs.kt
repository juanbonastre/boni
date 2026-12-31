package io.github.juanbonastre.boni

import android.Manifest
import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothHeadset
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequest
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** A device paired with the phone. Its address never leaves the app: neither to the page nor to the server. */
data class PairedDevice(val address: String, val name: String)

/** What begins and ends a sign of a situation (docs/llamadas.md §12, D-127), with nothing of Android's state in it. */
object SignRules {
    const val PATH = "api/data/situations/signs"

    /** A car's calls and its music, each with what it is joined by. The system alone can send them. */
    val HEARD = mapOf(
        BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED to BluetoothProfile.HEADSET,
        BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED to BluetoothProfile.A2DP,
    )

    /** What a paired device says that it can do, for its calls or its music: headset, hands-free, sound received. */
    private val SOUNDS = listOf("00001108", "0000111e", "0000110b")

    /** Whether the phone would hear of that one joining: a watch or a keyboard has neither. Not said yet, it may. */
    fun canTell(uuids: List<String>?): Boolean =
        uuids.isNullOrEmpty() || uuids.any { it.lowercase().substringBefore('-') in SOUNDS }

    /** A device joined for its calls or its music, when, and until when that was known to hold (`still`). */
    data class Joined(val address: String, val by: Int, val at: Long, val seen: Long = at)

    /** What is joined after one of the two is told, and what that says of each sign: `sign to "began"` or `"ended"`. */
    data class After(val joined: List<Joined>, val told: List<Pair<String, String>>)

    /**
     * A sign begins with the first of its devices to join, by its calls or its music, and ends as the last one leaves: a
     * car that lets go only of the music is still there. `before` may be old (the phone's Bluetooth fell over): `live`
     * says whether anything is joined by that way now, and what is told as joining was not joined before.
     */
    fun after(
        before: List<Joined>, address: String?, action: String?, state: Int, now: Long,
        signs: Map<String, List<PairedDevice>>, live: (Int) -> Boolean,
    ): After? {
        val by = HEARD[action] ?: return null
        val joins = when (state) {
            BluetoothProfile.STATE_CONNECTED -> true
            BluetoothProfile.STATE_DISCONNECTED -> false
            else -> return null
        }
        val of = of(address, signs)
        if (address == null || of.isEmpty()) return null
        val others = before.filter { !(it.address == address && it.by == by) && now - it.seen in 0..SURE_MS && live(it.by) }
        val left = of.filter { sign -> others.none { o -> signs[sign].orEmpty().any { it.address == o.address } } }
        val next = if (joins) others + Joined(address, by, now) else others
        return After(next, left.map { it to if (joins) "began" else "ended" })
    }

    /** How a sign is, with nothing new: going on since `at`, or not at all. */
    data class Still(val sign: String, val on: Boolean, val at: Long)

    /** What is joined yet, how each sign is, and of which ones that is known from now on. */
    data class Now(val joined: List<Joined>, val signs: List<Still>, val known: Set<String>)

    /**
     * What the phone repeats every few hours, for the server to know that it is there. Of a sign whose devices never were
     * told of, nothing: one may have been joined before he chose it, unless nothing at all is joined to the phone. Nor of
     * one that has just been found gone: the system may be about to tell of it, which counts as its end. The next time, it does not.
     */
    fun still(
        before: List<Joined>, known: Set<String>, signs: Map<String, List<PairedDevice>>, now: Long, live: (Int) -> Boolean,
    ): Now {
        val joined = before.filter { live(it.by) }.map { it.copy(seen = now) }
        val alone = HEARD.values.none(live)
        fun of(all: List<Joined>, sign: String) = all.filter { j -> signs[sign].orEmpty().any { it.address == j.address } }
        val gone = signs.keys.filter { of(before, it).isNotEmpty() && of(joined, it).isEmpty() }.toSet()
        val all = (signs.keys - gone).mapNotNull { sign ->
            val since = of(joined, sign).minOfOrNull { it.at }
            if (since != null) Still(sign, true, since) else if (alone || sign in known) Still(sign, false, now) else null
        }
        return Now(joined, all, all.mapTo(gone.toMutableSet()) { it.sign })
    }

    /** The signs that a restart ended: nothing joined outlives one, and what comes back joins again. */
    fun ended(before: List<Joined>, signs: Map<String, List<PairedDevice>>): List<String> =
        before.flatMap { of(it.address, signs) }.distinct()

    fun writeJoined(all: List<Joined>): String =
        JSONArray(all.map { JSONObject().put("address", it.address).put("by", it.by).put("at", it.at).put("seen", it.seen) }).toString()

    fun readJoined(text: String?): List<Joined> = runCatching {
        val a = JSONArray(text ?: "[]")
        List(a.length()) { a.getJSONObject(it).run { Joined(getString("address"), getInt("by"), getLong("at"), getLong("seen")) } }
    }.getOrDefault(emptyList())

    /** The signs that device is of. */
    fun of(address: String?, signs: Map<String, List<PairedDevice>>): List<String> =
        signs.filterValues { all -> address != null && all.any { it.address == address } }.keys.toList()

    /** `still`: nothing happened, it only goes on as it was. */
    fun body(sign: String, state: String, ago: Long, still: Boolean): JSONObject =
        JSONObject().put("sign", sign).put("state", state).put("ago", ago).apply { if (still) put("still", true) }

    /**
     * One line for all the signs: told in the order in which it happened, also after hours with no network. He gets in
     * the car and then leaves the place, and what waits for both needs to be told so.
     */
    const val LINE = "boni-signs-told"

    /** Past a day the server takes no word of it; a clock put back says «just now». */
    fun ago(at: Long, now: Long): Long? = (now - at).coerceAtLeast(0).takeIf { it <= KEPT_MS }

    fun write(signs: Map<String, List<PairedDevice>>): String = JSONObject().apply {
        for ((sign, all) in signs) put(sign, JSONArray(all.map { JSONObject().put("address", it.address).put("name", it.name) }))
    }.toString()

    fun read(text: String?): Map<String, List<PairedDevice>> = runCatching {
        val o = JSONObject(text ?: "{}")
        o.keys().asSequence().associateWith { sign ->
            val a = o.getJSONArray(sign)
            List(a.length()) { a.getJSONObject(it).run { PairedDevice(getString("address"), getString("name")) } }
        }
    }.getOrDefault(emptyMap())

    /** The chosen ones of the list that the page was given, which knows them only by their place in it. */
    fun chosen(listed: List<PairedDevice>, ids: JSONArray): List<PairedDevice> {
        val wanted = List(ids.length()) { ids.optString(it) }
        return listed.filterIndexed { i, _ -> i.toString() in wanted }
    }

    /** As long as the server takes a sign for what it last heard of it. */
    private const val SURE_MS = 12 * 60 * 60_000L
    private const val KEPT_MS = 24 * 60 * 60_000L
}

/**
 * The paired devices that begin his situations («En el coche»), chosen in Ajustes › Situaciones and kept only on this
 * phone. Until one is, nothing here hears of any device (`SignReceiver` is off); the server is told that a sign began or
 * ended, never of what device.
 */
object Signs {
    private const val SIGNS = "signs"
    private const val ACCOUNT = "account"
    private const val JOINED = "joined"
    private const val BOOT = "boot"
    private const val KNOWN = "known"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("signs", Context.MODE_PRIVATE)
    fun all(ctx: Context): Map<String, List<PairedDevice>> = SignRules.read(prefs(ctx).getString(SIGNS, null))
    fun account(ctx: Context): String? = prefs(ctx).getString(ACCOUNT, null)

    /** The list the page was last given. */
    @Volatile private var listed: List<PairedDevice> = emptyList()

    private fun allowed(ctx: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
        ctx.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun on(ctx: Context) =
        runCatching { ctx.getSystemService(BluetoothManager::class.java)?.adapter?.isEnabled }.getOrNull() == true

    /** What its Bluetooth is paired with that it would hear of (a car, earphones); null when it cannot be seen: no permission, or Bluetooth off. */
    private fun paired(ctx: Context): List<PairedDevice>? = try {
        if (!allowed(ctx) || !on(ctx)) null
        else ctx.getSystemService(BluetoothManager::class.java).adapter.bondedDevices
            .filter { d -> SignRules.canTell(d.uuids?.map { it.toString() }) }
            .map { PairedDevice(it.address, name(it)) }.sortedBy { it.name.lowercase() }
    } catch (e: SecurityException) {
        null // taken back meanwhile
    }

    /** As he calls it on the phone, if he changed its name there. */
    private fun name(d: BluetoothDevice): String {
        val alias = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) d.alias else null
        return (alias ?: d.name).orEmpty().ifBlank { "—" }
    }

    /** `BluetoothSigns` in host.ts. One that is no longer paired is not said any more; unseen, they are as they were. */
    fun state(ctx: Context): JSONObject = said(ctx, paired(ctx))

    private fun said(ctx: Context, now: List<PairedDevice>?): JSONObject {
        val names = JSONObject()
        for ((sign, mine) in all(ctx)) {
            val shown = now?.filter { d -> mine.any { it.address == d.address } } ?: mine
            names.put(sign, JSONArray(shown.map { it.name }))
        }
        return JSONObject().put("allowed", allowed(ctx)).put("on", on(ctx)).put("names", names)
    }

    /** The paired ones to choose from, with those of that sign marked. */
    fun list(ctx: Context, sign: String): JSONObject {
        val now = paired(ctx)
        listed = now.orEmpty()
        val mine = all(ctx)[sign].orEmpty()
        val of = listed.mapIndexed { i, d ->
            JSONObject().put("id", i.toString()).put("name", d.name).put("mine", mine.any { it.address == d.address })
        }
        return said(ctx, now).put("paired", JSONArray(of))
    }

    /** None: the sign is forgotten. */
    fun choose(ctx: Context, sign: String, ids: JSONArray, account: String?): JSONObject {
        keep(ctx, sign, SignRules.chosen(listed, ids), account)
        return state(ctx)
    }

    /** The server knows no such sign of this phone: its situation is gone, or another device tells of it. */
    fun drop(ctx: Context, sign: String) = keep(ctx, sign, emptyList(), account(ctx))

    /** Only while `account` is still in: what he chose does not come back after it left (A-61). */
    @Synchronized
    private fun keep(ctx: Context, sign: String, devices: List<PairedDevice>, account: String?) {
        if (account == null || Shell.get(ctx).inAccount() != account) return
        val next = all(ctx) - sign + if (devices.isEmpty()) emptyMap() else mapOf(sign to devices)
        // Whether the ones chosen now are joined already, nobody has said.
        val known = known(ctx) - sign
        prefs(ctx).edit().putString(SIGNS, SignRules.write(next)).putString(ACCOUNT, account).putStringSet(KNOWN, known).commit()
        hear(ctx, next.isNotEmpty())
        SignsRepeater.on(ctx, next.isNotEmpty())
        repeat(ctx, System.currentTimeMillis())
    }

    private fun known(ctx: Context): Set<String> = prefs(ctx).getStringSet(KNOWN, null).orEmpty().toSet()

    /** What was joined, in this very start of the phone; one before it ended all of it, and that is told first. */
    private fun joined(ctx: Context, now: Long): List<SignRules.Joined> {
        val boot = Settings.Global.getInt(ctx.contentResolver, Settings.Global.BOOT_COUNT, 0)
        val kept = prefs(ctx)
        val before = SignRules.readJoined(kept.getString(JOINED, null))
        if (kept.getInt(BOOT, -1) == boot) return before
        // What joined before he first unlocked the phone was told to nobody: of none it is known how it is.
        kept.edit().remove(JOINED).putInt(BOOT, boot).remove(KNOWN).commit()
        for (sign in SignRules.ended(before, all(ctx))) SignWorker.tell(ctx, sign, "ended", now)
        return emptyList()
    }

    /** The phone has started. */
    @Synchronized
    fun started(ctx: Context, now: Long) {
        joined(ctx, now)
    }

    /** Every few hours: how each sign is (`SignRules.still`). Without the permission nothing is known of any. */
    @Synchronized
    fun repeat(ctx: Context, now: Long) {
        val before = joined(ctx, now)
        if (!allowed(ctx)) {
            prefs(ctx).edit().remove(JOINED).remove(KNOWN).commit()
            return
        }
        val still = SignRules.still(before, known(ctx), all(ctx), now) { by -> joinedBy(ctx, by) }
        prefs(ctx).edit().putString(JOINED, SignRules.writeJoined(still.joined)).putStringSet(KNOWN, still.known).commit()
        for (s in still.signs) SignWorker.tell(ctx, s.sign, if (s.on) "began" else "ended", s.at, now)
    }

    /**
     * One of the two that the system tells, and with it the server, of each sign that begins or ends by it. All that is
     * told is asked for in here, one at a time: what is repeated never goes behind what happened after it.
     */
    @Synchronized
    fun heard(ctx: Context, address: String?, action: String?, state: Int, now: Long) {
        val signs = all(ctx)
        val after = SignRules.after(joined(ctx, now), address, action, state, now, signs) { by -> joinedBy(ctx, by) } ?: return
        val known = known(ctx) + after.told.map { it.first }
        prefs(ctx).edit().putString(JOINED, SignRules.writeJoined(after.joined)).putStringSet(KNOWN, known).commit()
        for ((sign, said) in after.told) SignWorker.tell(ctx, sign, said, now)
    }

    /** Whether any device is joined to the phone that way. Not known, what it was told stands. */
    private fun joinedBy(ctx: Context, by: Int): Boolean = try {
        ctx.getSystemService(BluetoothManager::class.java)?.adapter?.getProfileConnectionState(by) != BluetoothProfile.STATE_DISCONNECTED
    } catch (e: SecurityException) {
        true
    }

    /** The phone's devices are heard of only while one of them is a sign. */
    private fun hear(ctx: Context, on: Boolean) = ctx.packageManager.setComponentEnabledSetting(
        ComponentName(ctx, SignReceiver::class.java),
        if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
        PackageManager.DONT_KILL_APP,
    )

    /** The account left the phone: which devices were its owner's goes with it (A-61). */
    @Synchronized
    fun forget(ctx: Context) {
        hear(ctx, false)
        WorkManager.getInstance(ctx).cancelAllWorkByTag(SignWorker.TAG)
        listed = emptyList()
        prefs(ctx).edit().clear().commit()
    }
}

/** The phone joined a device or left it, or has just started. Off (AndroidManifest.xml) until he chooses one. */
class SignReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // Anyone may send it an intent of another kind; these, only the system.
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) Signs.started(context.applicationContext, System.currentTimeMillis())
        if (intent.action !in SignRules.HEARD) return
        val state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1)
        val device = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        } else {
            @Suppress("DEPRECATION") intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
        }
        Signs.heard(context.applicationContext, device?.address, intent.action, state, System.currentTimeMillis())
    }
}

/**
 * Every few hours, and as the network is back after longer: the server is told how each sign is, or in half a day it
 * would no longer know (docs/situaciones.md §4). Only while there is one.
 */
class SignsRepeater(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        Signs.repeat(applicationContext, System.currentTimeMillis())
        return Result.success()
    }

    companion object {
        private const val NAME = "boni-signs"
        internal const val HOURS = 3L

        fun on(ctx: Context, on: Boolean) {
            val works = WorkManager.getInstance(ctx)
            if (!on) {
                works.cancelUniqueWork(NAME)
                return
            }
            val request = PeriodicWorkRequestBuilder<SignsRepeater>(HOURS, TimeUnit.HOURS)
                .setConstraints(CallWorker.NETWORK).addTag(SignWorker.TAG).build()
            works.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
        }
    }
}

/** Tells the server that a sign began or ended and how long ago, when there is network. What starts then, it decides. */
class SignWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val at = inputData.getLong(AT, 0)
        val still = inputData.getLong(STILL, 0)
        val clock = System.currentTimeMillis()
        // One that only repeats may be of a sign that began days ago; what grows old is the repeating.
        if (SignRules.ago(if (still > 0) still else at, clock) == null) return Result.success()
        val ago = (clock - at).coerceAtLeast(0)
        val sign = inputData.getString(SIGN) ?: return Result.success()
        val state = inputData.getString(STATE) ?: return Result.success()
        val shell = Shell.get(ctx)
        // Signing out, or the server ending the session, takes away what waits here (`Signs.forget`).
        val now = shell.inAccount()
        if (now != inputData.getString(ACCOUNT)) return if (now == null) Result.retry() else Result.success()
        val said = CallRules.said(shell.request("POST", SignRules.PATH, SignRules.body(sign, state, ago, still > 0).toString()))
        if (!said.reached) return Result.retry()
        if (said.body?.optBoolean("gone") == true) {
            Signs.drop(ctx, sign)
            Places.drop(ctx, sign)
        }
        Log.i(MainActivity.TAG, "sign: told, ${said.body != null}")
        return Result.success()
    }

    override fun getForegroundInfo(): ForegroundInfo = QueueWorker.sending(applicationContext, FOREGROUND_ID)

    companion object {
        internal const val SIGN = "sign"
        internal const val STATE = "state"
        internal const val AT = "at"
        internal const val STILL = "still"
        internal const val ACCOUNT = "account"
        internal const val TAG = "boni-sign"
        private const val FOREGROUND_ID = 376

        internal fun request(sign: String, state: String, at: Long, account: String?, still: Long = 0): OneTimeWorkRequest =
            OneTimeWorkRequestBuilder<SignWorker>()
                .setConstraints(CallWorker.NETWORK)
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setBackoffCriteria(BackoffPolicy.LINEAR, 30, TimeUnit.SECONDS)
                .setInputData(workDataOf(SIGN to sign, STATE to state, AT to at, ACCOUNT to account, STILL to still))
                .addTag(TAG)
                .build()

        /** `still`: when it was seen to go on so, with nothing new. */
        fun tell(app: Context, sign: String, state: String, at: Long, still: Long = 0, account: String? = Signs.account(app)) {
            val job = request(sign, state, at, account, still)
            WorkManager.getInstance(app).enqueueUniqueWork(SignRules.LINE, ExistingWorkPolicy.APPEND_OR_REPLACE, job)
        }
    }
}
