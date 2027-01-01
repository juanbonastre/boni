package io.github.juanbonastre.boni

import io.github.juanbonastre.boni.AndroidBridge.Lane
import org.junit.Assert.assertEquals
import org.junit.Test

/** The page's calls and the threads each runs on: what the phone answers never waits behind the network (I-51). */
class AndroidBridgeTest {
    private fun lane(method: String, args: String = "[]") = AndroidBridge.lane(method, args)

    @Test
    fun whatThePhoneHasNeverWaitsForTheNetwork() {
        for (m in listOf("storeRead", "storeWrite", "storeRemove", "storeNames", "getSettings", "setSettings", "recorder")) {
            assertEquals(m, Lane.PHONE, lane(m, """["last-page.json"]"""))
        }
        assertEquals(Lane.NETWORK, lane("request", """["GET","api/pages",null]"""))
        assertEquals(Lane.NETWORK, lane("request", """["POST","api/data/types/t_nota/rows","{}"]"""))
        assertEquals(Lane.NETWORK, lane("login", "[{}]"))
        assertEquals(Lane.NETWORK, lane("logout"))
        assertEquals(Lane.PHONE, lane("notices"))
        assertEquals(Lane.NETWORK, lane("askNotices"))
        assertEquals(Lane.NETWORK, lane("setNotices", "[true]"))
    }

    @Test
    fun whetherTheServerIsThereIsAskedOnItsOwn() {
        assertEquals(Lane.REACH, lane("request", """["GET","api/v1/me",null]"""))
        assertEquals(Lane.NETWORK, lane("request", """["GET","api/v1/meters"]"""))
    }

    @Test
    fun whatWaitsForTheOwnerOrIsLongHasItsOwn() {
        assertEquals(Lane.UPLOAD, lane("uploadFile"))
        assertEquals(Lane.UPLOAD, lane("sendCallTrial"))
        assertEquals(Lane.FETCH, lane("voiceGet"))
        assertEquals(Lane.HEAR, lane("voiceRecognise"))
        assertEquals(Lane.FETCH, lane("speechGet"))
        assertEquals(Lane.SPEAK, lane("speechSpeak"))
        assertEquals(Lane.OWNER, lane("chooseFiles"))
        assertEquals(Lane.OWNER, lane("setRecorder", "[true]"))
        assertEquals(Lane.OWNER, lane("placeHere"))
    }
}
