package io.github.juanbonastre.boni

import android.bluetooth.BluetoothProfile
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** What begins and ends his situations on this phone (docs/llamadas.md §12, D-127), without a phone. */
class SignsTest {
    private val car = PairedDevice("00:00:5E:00:53:01", "Coche de ejemplo")
    private val watch = PairedDevice("00:00:5E:00:53:02", "Reloj de ejemplo")
    private val headset = "android.bluetooth.headset.profile.action.CONNECTION_STATE_CHANGED"
    private val music = "android.bluetooth.a2dp.profile.action.CONNECTION_STATE_CHANGED"

    /** Told one after another: «car headset 2», each a second later unless it says when. What each sign is told. */
    private fun told(vararg events: Triple<PairedDevice, String, Int>, signs: Map<String, List<PairedDevice>>, every: Long = 1_000, live: (Int) -> Boolean = { true }): List<List<Pair<String, String>>?> {
        var joined = emptyList<SignRules.Joined>()
        return events.mapIndexed { i, (device, action, state) ->
            val after = SignRules.after(joined, device.address, action, state, i * every, signs, live)
            joined = SignRules.readJoined(SignRules.writeJoined(after?.joined ?: joined))
            after?.told
        }
    }
    private val on = BluetoothProfile.STATE_CONNECTED
    private val off = BluetoothProfile.STATE_DISCONNECTED

    @Test
    fun `D-127 a sign begins with the first of its devices to join, by its calls or its music, and ends as the last one leaves`() {
        val one = mapOf("g_1" to listOf(car))
        val began = listOf("g_1" to "began")
        val ended = listOf("g_1" to "ended")
        val none = emptyList<Pair<String, String>>()
        // A car lets go of the music and takes it back: it is the same trip.
        assertEquals(
            listOf(began, none, none, none, none, ended, began),
            told(
                Triple(car, headset, on), Triple(car, music, on), Triple(car, music, off), Triple(car, music, on),
                Triple(car, headset, off), Triple(car, music, off), Triple(car, music, on), signs = one,
            ),
        )
        // Two of his for one sign, and the watch for another too.
        val two = mapOf("g_1" to listOf(car, watch), "g_2" to listOf(watch))
        assertEquals(
            listOf(began, listOf("g_2" to "began"), none, listOf("g_1" to "ended", "g_2" to "ended")),
            told(Triple(car, music, on), Triple(watch, headset, on), Triple(car, music, off), Triple(watch, headset, off), signs = two),
        )
        // Its end was lost: joined again it begins, whether nothing else is joined now or it was too long ago.
        val lost = arrayOf(Triple(car, music, on), Triple(car, headset, on))
        assertEquals(listOf(began, began), told(*lost, signs = one, live = { false }))
        assertEquals(listOf(began, began), told(*lost, signs = one, every = 13 * 3_600_000L))
        assertEquals(listOf(began, began), told(lost[0], lost[0], signs = one))
        // Nothing else says anything, nor what any app may send.
        for (state in listOf(BluetoothProfile.STATE_CONNECTING, BluetoothProfile.STATE_DISCONNECTING, -1))
            assertEquals(listOf(null), told(Triple(car, music, state), signs = one))
        assertEquals(listOf(null), told(Triple(car, "android.intent.action.VIEW", on), signs = one))
        assertEquals(listOf(null), told(Triple(watch, music, on), signs = one))
        assertNull(SignRules.after(emptyList(), null, music, on, 0, one) { true })
    }

    @Test
    fun `D-127 it repeats how each sign is, since it began, and says nothing of one it cannot know`() {
        val signs = mapOf("g_1" to listOf(car), "g_2" to listOf(watch))
        val h = 3_600_000L
        val music = BluetoothProfile.A2DP
        val calls = BluetoothProfile.HEADSET
        val inCar = listOf(SignRules.Joined(car.address, music, 5 * h), SignRules.Joined(car.address, calls, 6 * h))
        // The watch may have been joined before he chose it.
        val first = SignRules.still(inCar, setOf("g_1"), signs, 9 * h) { true }
        assertEquals(listOf(SignRules.Still("g_1", true, 5 * h)), first.signs)
        assertEquals(setOf("g_1"), first.known)
        val known = SignRules.still(inCar, setOf("g_1", "g_2"), signs, 9 * h) { true }
        assertEquals(listOf(SignRules.Still("g_1", true, 5 * h), SignRules.Still("g_2", false, 9 * h)), known.signs)
        // Nothing at all is joined, and the car was: its end may be about to be told. The next time, it was lost.
        val gone = SignRules.still(inCar, emptySet(), signs, 9 * h) { false }
        assertEquals(listOf(SignRules.Still("g_2", false, 9 * h)), gone.signs)
        val end = SignRules.after(gone.joined, car.address, headset, off, 9 * h, signs) { false }
        assertEquals(listOf("g_1" to "ended"), end?.told)
        val none = SignRules.still(gone.joined, gone.known, signs, 12 * h) { true }
        assertEquals(listOf(SignRules.Still("g_1", false, 12 * h), SignRules.Still("g_2", false, 12 * h)), none.signs)
        assertEquals(emptyList<SignRules.Joined>(), none.joined)
        assertEquals(signs.keys, none.known)
        // Repeated, one joined for days still counts: the car that lets go of its calls is there yet by its music.
        var joined = inCar
        for (at in 9 * h..30 * h step 3 * h) joined = SignRules.readJoined(SignRules.writeJoined(SignRules.still(joined, setOf("g_1"), signs, at) { true }.joined))
        val left = SignRules.after(joined, car.address, headset, off, 31 * h, signs) { true }
        assertEquals(emptyList<Pair<String, String>>(), left?.told)
        assertEquals(5 * h, joined.first().at)
        // Only what repeats says so.
        assertTrue(SignRules.body("g_1", "began", 5, true).getBoolean("still"))
        assertEquals(9 * h, SignWorker.request("g_1", "began", 5 * h, null, 9 * h).workSpec.input.getLong(SignWorker.STILL, 0))
    }

    @Test
    fun `D-127 a restart ends the signs of what was joined, once each`() {
        val signs = mapOf("g_1" to listOf(car), "g_2" to listOf(watch), "g_3" to listOf(car, watch))
        val before = listOf(SignRules.Joined(car.address, BluetoothProfile.A2DP, 1), SignRules.Joined(car.address, BluetoothProfile.HEADSET, 2))
        assertEquals(listOf("g_1", "g_3"), SignRules.ended(before, signs))
        assertEquals(emptyList<String>(), SignRules.ended(emptyList(), signs))
    }

    @Test
    fun `D-127 only what joins for calls or music is offered, for nothing else would be heard of`() {
        assertTrue(SignRules.canTell(listOf("0000111E-0000-1000-8000-00805F9B34FB")))
        assertTrue(SignRules.canTell(listOf("00001800-0000-1000-8000-00805f9b34fb", "0000110b-0000-1000-8000-00805f9b34fb")))
        assertFalse(SignRules.canTell(listOf("00001124-0000-1000-8000-00805f9b34fb")))
        assertTrue(SignRules.canTell(null))
    }

    @Test
    fun `D-127 only the devices he chose for a sign are its own`() {
        val signs = mapOf("g_1" to listOf(car), "g_2" to listOf(car, watch))
        assertEquals(listOf("g_1", "g_2"), SignRules.of(car.address, signs))
        assertEquals(listOf("g_2"), SignRules.of(watch.address, signs))
        assertEquals(emptyList<String>(), SignRules.of("00:00:5E:00:53:03", signs))
        assertEquals(emptyList<String>(), SignRules.of(null, signs))
        assertEquals(emptyList<String>(), SignRules.of(car.address, emptyMap()))
    }

    @Test
    fun `D-127 one a day old is not sent, and it says nothing of the device`() {
        val at = 1_800_000_000_000
        // One line for each sign, so that they are told in order.
        assertFalse(SignRules.work("g_1") == SignRules.work("g_2"))
        assertEquals(90_000L, SignRules.ago(at, at + 90_000))
        assertEquals(0L, SignRules.ago(at, at - 90_000))
        assertNull(SignRules.ago(at, at + 25 * 3_600_000))
        val said = SignRules.body("g_1", "began", 5, false)
        assertEquals(setOf("sign", "state", "ago"), said.keys().asSequence().toSet())
        val r = SignWorker.request("g_1", "began", at, "https://boni.example.ts.net ejemplo").workSpec
        assertTrue(r.expedited)
        assertEquals(at, r.input.getLong(SignWorker.AT, 0))
        assertEquals(
            setOf(SignWorker.SIGN, SignWorker.STATE, SignWorker.AT, SignWorker.ACCOUNT, SignWorker.STILL),
            r.input.keyValueMap.keys,
        )
    }

    @Test
    fun `D-127 what he chose is kept whole, and the page knows a device only by its place in the list`() {
        val signs = mapOf("g_1" to listOf(car), "g_2" to listOf(car, watch))
        assertEquals(signs, SignRules.read(SignRules.write(signs)))
        assertEquals(emptyMap<String, List<PairedDevice>>(), SignRules.read(null))
        assertEquals(emptyMap<String, List<PairedDevice>>(), SignRules.read("{rota"))
        assertEquals(listOf(watch), SignRules.chosen(listOf(car, watch), JSONArray(listOf("1", "7", car.address))))
        assertEquals(emptyList<PairedDevice>(), SignRules.chosen(emptyList(), JSONArray(listOf("0"))))
    }

    @Test
    fun `D-127 nothing hears of the phone's devices until he chooses one, and Boni never looks for them`() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        val receiver = Regex("<receiver[^>]*\\.SignReceiver\"[\\s\\S]*?</receiver>").find(manifest)!!.value
        assertTrue("android:enabled=\"false\"" in receiver)
        val boot = "android.intent.action.BOOT_COMPLETED"
        assertEquals(SignRules.HEARD.keys + boot, Regex("<action android:name=\"([^\"]+)\"").findAll(receiver).map { it.groupValues[1] }.toSet())
        for (more in listOf("BLUETOOTH_SCAN", "BLUETOOTH_ADVERTISE", "BLUETOOTH_ADMIN")) assertFalse(manifest.contains(more))
    }
}
