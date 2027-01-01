package io.github.juanbonastre.boni

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** D-114: Boni receives its notices by itself (task 358). Its connection is tried here against a small server. */
class OwnPushTest {
    private val offer = PushOffer("https://avisos.example.com", "tk_inventado", listOf("equipo"))

    // ---------- what the server offers, and who brings them ----------
    @Test
    fun theServersOfferIsTakenWholeOrNotAtAll() {
        fun of(own: String) = OwnPushRules.offer("{\"own\":$own}")
        val good = "{\"server\":\"https://avisos.example.com/\",\"key\":\"tk_inventado\",\"alerts\":[\"equipo\"]}"
        assertEquals(offer, of(good))
        // One that offers none, one from before, and one whose words would change what is asked for.
        assertNull(of("null"))
        assertNull(OwnPushRules.offer("{\"error\":\"not-found\"}"))
        assertNull(OwnPushRules.offer("<html>"))
        assertEquals(emptyList<String>(), of(good.replace("equipo", "equipo/json?x="))!!.alerts)
        val many = (1..9).joinToString(",") { "\"t$it\"" }
        assertEquals(listOf("t1", "t2", "t3", "t4", "t5"), of(good.replace("\"equipo\"", many))!!.alerts)
        assertEquals(listOf("alfa", "zeta"), of(good.replace("\"equipo\"", "\"zeta\",\"alfa\",\"zeta\""))!!.alerts)
        assertNull(of(good.replace("tk_inventado", "tk\\r\\nX: 1")))
        assertNull(of(good.replace("https://", "file://")))
    }

    @Test
    fun boniBringsThemWhenChosenOrWhenNothingElseWould() {
        // Nothing chosen: with the ntfy app there, all goes on as it was.
        assertFalse(OwnPushRules.own(offered = true, choice = null, otherApp = true))
        assertTrue(OwnPushRules.own(offered = true, choice = null, otherApp = false))
        assertTrue(OwnPushRules.own(offered = true, choice = OwnPushRules.OWN, otherApp = true))
        assertFalse(OwnPushRules.own(offered = true, choice = OwnPushRules.APP, otherApp = false))
        // A server that does not offer it.
        assertFalse(OwnPushRules.own(offered = false, choice = OwnPushRules.OWN, otherApp = false))
    }

    @Test
    fun theServerIsAskedAgainAsBoniIsSeenAgain() {
        // The key was put on the server with the app open: it is found without ending the app.
        assertTrue(OwnPushRules.askAgain(offered = false, ago = null))
        assertFalse(OwnPushRules.askAgain(offered = false, ago = 59_000))
        assertTrue(OwnPushRules.askAgain(offered = false, ago = 60_000))
        // What it gives already hardly changes; not reached the last time, it is asked at once.
        assertFalse(OwnPushRules.askAgain(offered = true, ago = 59 * 60_000L))
        assertTrue(OwnPushRules.askAgain(offered = true, ago = 60 * 60_000L))
        assertTrue(OwnPushRules.askAgain(offered = true, ago = null))
    }

    // ---------- the addresses it gives ----------
    @Test
    fun eachAppHasOneAddressAndKeepsIt() {
        var n = 0
        val topic = { "up${++n}" }
        val one = OwnPushRules.registered(emptyList(), "boni", "t1", topic)!!
        assertEquals(listOf(PushSub("boni", "t1", "up1")), one)
        assertEquals(one, OwnPushRules.registered(one, "boni", "t1", topic))
        val two = OwnPushRules.registered(one, "calendario", "t2", topic)!!
        // Installed again, its connector has another token: the address of before goes.
        assertEquals(
            listOf(PushSub("calendario", "t2", "up2"), PushSub("boni", "t3", "up3")),
            OwnPushRules.registered(two, "boni", "t3", topic),
        )
        // Nobody takes another's, nor gives it up.
        assertNull(OwnPushRules.registered(two, "calendario", "t1", topic))
        assertNull(OwnPushRules.registered(two, "boni", "", topic))
        assertEquals(two, OwnPushRules.unregistered(two, "calendario", "t1"))
        assertEquals(one, OwnPushRules.unregistered(two, "calendario", "t2"))
        assertEquals(two, OwnPushRules.subs(OwnPushRules.text(two)))
        assertEquals(emptyList<PushSub>(), OwnPushRules.subs("roto"))
    }

    @Test
    fun anAddressIsOfThoseTheServersAccountMayWriteToAndNobodyGuessesIt() {
        val random = java.util.Random(1)
        val topics = (1..50).map { OwnPushRules.topic(random::nextInt) }
        assertEquals(50, topics.toSet().size)
        assertTrue(topics.all { Regex("^up[A-Za-z0-9]{20}$").matches(it) })
        assertEquals("https://avisos.example.com/upA?up=1", OwnPushRules.endpoint(offer.server, "upA"))
    }

    // ---------- what comes ----------
    private fun message(id: String, time: Long, topic: String, more: String) =
        "{\"id\":\"$id\",\"time\":$time,\"event\":\"message\",\"topic\":\"$topic\",$more}"

    @Test
    fun aSealedNoticeComesAsItsBytesAndAnAlertAsShortPlainText() {
        val sealed = OwnPushRules.line(message("a", 5, "upA", "\"message\":\"AP8Q\",\"encoding\":\"base64\""))!!
        assertArrayEquals(byteArrayOf(0, -1, 16), OwnPushRules.bytes(sealed))
        val text = OwnPushRules.line(message("b", 5, "upA", "\"message\":\"reminders\""))!!
        assertEquals("reminders", String(OwnPushRules.bytes(text)))
        assertNull(OwnPushRules.line("not json"))

        fun alert(more: String) = OwnPushRules.alert(OwnPushRules.line(message("c", 5, "equipo", more))!!)
        assertEquals(
            ServerAlert("c", "Servicio parado", "boni no contesta", 5000, false),
            alert("\"title\":\"Servicio parado\",\"message\":\"boni no contesta\\u0007\""),
        )
        assertTrue(alert("\"message\":\"Hay una versión nueva\",\"priority\":2")!!.quiet)
        assertFalse(alert("\"message\":\"Disco lleno\",\"priority\":5")!!.quiet)
        assertEquals(NoticeRules.MAX_TEXT, alert("\"message\":\"${"x".repeat(900)}\"")!!.text.length)
        assertNull(alert("\"message\":\" \""))
    }

    @Test
    fun whatComesTwiceIsShownOnceAndNothingBetweenTwoConnectionsIsLost() {
        val seen = PushSeen.of(null, 1000)
        val a = OwnPushRules.line(message("a", 1010, "upA", "\"message\":\"1\""))!!
        assertTrue(seen.isNew(a))
        // Neither that it opened nor a message says that all that waited has come: cut now, it is asked for again.
        seen.heard(a.copy(event = "open", time = 1010))
        seen.heard(a)
        assertEquals(970, seen.since)
        assertFalse(seen.isNew(a))
        // The sign of life comes after it. Asked for again a little from before.
        seen.heard(a.copy(event = "keepalive", time = 1010))
        assertEquals(980, seen.since)
        // A phone whose clock was ahead: the server's is the one that counts.
        val ahead = PushSeen.of(null, 9000)
        ahead.heard(a.copy(event = "keepalive", time = 1010))
        assertEquals(980, ahead.since)
        // Also after the phone ended the app.
        val later = PushSeen.of(seen.text(), 5000)
        assertEquals(980, later.since)
        assertFalse(later.isNew(a))
        assertTrue(later.isNew(a.copy(id = "c")))
        assertEquals(4970, PushSeen.of("roto", 5000).since)
    }

    // ---------- how long it waits ----------
    @Test
    fun itTriesSoonThenSeldomAndSeldomWithAKeyThatIsRefused() {
        assertEquals(listOf(5L, 10L, 30L, 60L, 120L, 300L, 900L, 900L), (1..8).map { OwnPushRules.again(it, false) / 1000 })
        assertEquals(listOf(60L, 300L, 900L, 900L), (1..4).map { OwnPushRules.again(it, true) / 1000 })
    }

    @Test
    fun itsPatienceFollowsWhatTheServerTakesToSayItIsThere() {
        val first = OwnPushRules.quiet(0, 45_000)
        assertEquals(120_000, first)
        // A server that says it every ten minutes: silence at first, twice as long each time, then what it is seen to take.
        var quiet = first
        while (quiet < 600_000) quiet = OwnPushRules.quiet(quiet, null)
        assertEquals(960_000, quiet)
        assertEquals(OwnPushRules.MAX_QUIET, OwnPushRules.quiet(quiet, 600_000))
        assertEquals(OwnPushRules.MIN_QUIET, OwnPushRules.quiet(first, 1000))
    }

    // ---------- the connection, against a server that says what the test wants ----------
    /** A notices server of one connection at a time: what was asked of it, and the socket to answer on. */
    private class Server : AutoCloseable {
        private val door = ServerSocket(0, 5, java.net.InetAddress.getByName("127.0.0.1"))
        val calls = LinkedBlockingQueue<Pair<List<String>, Socket>>()
        val at = "http://127.0.0.1:${door.localPort}"

        init {
            Thread {
                runCatching {
                    while (true) {
                        val s = door.accept()
                        val r = s.getInputStream().bufferedReader()
                        calls.put(generateSequence { r.readLine()?.ifEmpty { null } }.toList() to s)
                    }
                }
            }.apply { isDaemon = true }.start()
        }

        fun next(): Pair<List<String>, Socket> = calls.poll(20, TimeUnit.SECONDS) ?: throw AssertionError("nobody called")

        override fun close() = door.close()
    }

    private fun Socket.say(text: String) = getOutputStream().run {
        write(text.toByteArray())
        flush()
    }

    private val ok = "HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nConnection: close\r\n\r\n"

    @Test
    fun itHandsOnEachMessageOnceAndConnectsAgainFromWhereItWas() = Server().use { server ->
        val came = LinkedBlockingQueue<String>()
        val states = LinkedBlockingQueue<OwnPushConnection.State>()
        val plan = OwnPushConnection.Plan(offer.copy(server = server.at), listOf("upA", "equipo"))
        val waits = mutableListOf<Pair<Int, Boolean>>()
        val it = OwnPushConnection(
            { plan },
            PushSeen.of(null, 1000),
            { l -> came.put(l.message) },
            states::put,
            { System.nanoTime() / 1_000_000 },
            wait = { n, refused -> waits.add(n to refused).let { 1L } },
        )
        it.start()
        val (asked, one) = server.next()
        assertEquals("GET /upA,equipo/json?since=970 HTTP/1.1", asked.first())
        assertTrue("Authorization: Bearer tk_inventado" in asked)
        one.say(ok + message("a", 1100, "upA", "\"message\":\"primero\"") + "\n")
        assertEquals("primero", came.poll(20, TimeUnit.SECONDS))
        assertEquals(OwnPushConnection.State.UP, states.poll(20, TimeUnit.SECONDS))
        one.say("{\"id\":\"k\",\"time\":1100,\"event\":\"keepalive\",\"topic\":\"upA,equipo\"}\n")
        one.close()
        assertEquals(OwnPushConnection.State.DOWN, states.poll(20, TimeUnit.SECONDS))
        // Cut: again, from a little before what it had, and what comes twice is not handed on twice.
        val (then, two) = server.next()
        assertEquals("GET /upA,equipo/json?since=1070 HTTP/1.1", then.first())
        two.say(
            ok + message("a", 1100, "upA", "\"message\":\"primero\"") + "\n" +
                message("b", 1101, "equipo", "\"message\":\"segundo\"") + "\n",
        )
        assertEquals("segundo", came.poll(20, TimeUnit.SECONDS))
        // Another network: at once, though nothing was cut.
        it.again()
        val (_, three) = server.next()
        three.say("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
        three.close()
        while (states.poll(20, TimeUnit.SECONDS) != OwnPushConnection.State.REFUSED) Unit
        server.next().second.close()
        it.stop()
        assertTrue(waits.any { (_, refused) -> refused })
        assertTrue(came.isEmpty())
    }

    @Test
    fun oneThatGoesSilentIsGivenUpAlsoWhenThePhoneSleptThroughIt() = Server().use { server ->
        val states = LinkedBlockingQueue<OwnPushConnection.State>()
        val plan = OwnPushConnection.Plan(offer.copy(server = server.at), listOf("upA"))
        val slept = java.util.concurrent.atomic.AtomicLong()
        val clock = { System.nanoTime() / 1_000_000 + slept.get() }
        val it = OwnPushConnection({ plan }, PushSeen.of(null, 1000), {}, states::put, clock, 300, { _, _ -> 1L })
        it.start()
        // Nothing for longer than it waits: another.
        server.next().second.say(ok)
        assertEquals(OwnPushConnection.State.UP, states.poll(20, TimeUnit.SECONDS))
        assertEquals(OwnPushConnection.State.DOWN, states.poll(20, TimeUnit.SECONDS))
        // Its patience is a minute and a half now. The phone sleeps an hour with it up, and looks when it wakes.
        server.next().second.say(ok)
        assertEquals(OwnPushConnection.State.UP, states.poll(20, TimeUnit.SECONDS))
        it.check()
        assertTrue(it.well)
        slept.addAndGet(3_600_000)
        assertFalse(it.well)
        it.check()
        // This one never answers, and the phone falls asleep connecting: it does not wait for hours either.
        server.next()
        it.check()
        assertEquals(OwnPushConnection.State.DOWN, states.poll(20, TimeUnit.SECONDS))
        assertTrue(server.calls.isEmpty())
        slept.addAndGet(120_000)
        it.check()
        server.next()
        it.stop()
    }

    // ---------- what the phone sees of it ----------
    @Test
    fun onlyBonisTwoAppsAreAnsweredAndNothingOfGoogleIsThere() {
        val me = "io.github.juanbonastre.boni"
        assertTrue(OwnPushRules.answers(me, me))
        assertTrue(OwnPushRules.answers("io.github.juanbonastre.bonicalendar", me))
        assertFalse(OwnPushRules.answers("com.example.otra", me))
        assertFalse(OwnPushRules.answers(null, me))
        val manifest = File("src/main/AndroidManifest.xml").readText()
        fun tag(name: String) = Regex("<(?:receiver|service)[^>]*\"${Regex.escape(name)}\"[^>]*>").find(manifest)!!.value
        // Nobody finds Boni as a distributor until it is one.
        assertTrue("enabled=\"false\"" in tag(".OwnPush\$DistributorReceiver"))
        assertTrue("exported=\"false\"" in tag(".OwnPushService"))
        assertTrue("exported=\"false\"" in tag(".OwnPushWake"))
        val build = File("build.gradle.kts").readText() + File("../gradle/libs.versions.toml").readText()
        assertFalse(Regex("firebase|play-services|com\\.google\\.gms", RegexOption.IGNORE_CASE).containsMatchIn(build))
    }

    @Test
    fun theFixedNotificationSpeaksBothLanguages() {
        fun said(folder: String) = Regex("<string name=\"((?:own_push|alerts)_\\w+)\">([^<]+)</string>")
            .findAll(File("src/main/res/$folder/strings.xml").readText())
            .associate { it.groupValues[1] to it.groupValues[2] }
        val es = said("values")
        val en = said("values-en")
        assertEquals(7, es.size)
        assertEquals(es.keys, en.keys)
        for (all in listOf(es, en)) assertTrue("%1\$s" in all["own_push_down"]!!)
    }
}
