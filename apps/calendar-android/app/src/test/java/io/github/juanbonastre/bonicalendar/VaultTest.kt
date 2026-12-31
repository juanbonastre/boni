package io.github.juanbonastre.bonicalendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The session kept sealed on the phone, and the one an app from before kept as it was (D-147). */
class VaultTest {
    /** The app's preferences: with a full disk they answer false, and what they hold in memory changes all the same. */
    private class Memory : Shelf {
        var text: String? = null
            set(value) {
                field = value
                memory = value
            }
        private var memory: String? = null
        var full = false
        override fun get() = memory
        override fun put(text: String?): Boolean {
            memory = text
            if (!full) this.text = text
            return !full
        }

        /** The app ends: only the disk is left. */
        fun ends() {
            memory = text
        }
    }

    /** The Keystore's stand-in, with a real cipher: `fails` is how many of the next calls it refuses. */
    private class Soft : Seal {
        private fun make() = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        var key: SecretKey? = make()
        var fails = 0
        var broken = false
        /** A key that the phone has and no longer takes. */
        var stuck: SecretKey? = null

        private fun busy() {
            if (broken || fails-- > 0 || (key != null && key === stuck)) throw IllegalStateException("busy")
        }

        override fun close(text: String): String {
            busy()
            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.ENCRYPT_MODE, key ?: make().also { key = it }, GCMParameterSpec(128, iv))
            return Base64.getEncoder().encodeToString(iv + c.doFinal(text.toByteArray()))
        }

        override fun open(sealed: String): String {
            busy()
            val bytes = Base64.getDecoder().decode(sealed)
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, key ?: throw KeyLost(), GCMParameterSpec(128, bytes, 0, 12))
            return String(c.doFinal(bytes, 12, bytes.size - 12))
        }

        override fun renew() {
            key = null
        }
    }

    private val token = "token-de-ejemplo"
    private val shelf = Memory()
    private val clear = Memory()
    private val seal = Soft()

    private var now = 0L

    /** The app, opened again. */
    private fun vault(): Vault {
        shelf.ends()
        clear.ends()
        return Vault(shelf, seal, clear, { now }, { })
    }

    @Test
    fun whatIsOnTheDiskIsSealedAndOpensInTheNextRun() {
        assertNull(vault().read())
        assertTrue(vault().write(token))
        assertFalse(shelf.text!!.contains(token))
        assertNull(clear.text)
        assertEquals(token, vault().read())
        assertTrue(vault().write("otro"))
        assertEquals("otro", vault().read())
    }

    @Test
    fun anUpdateKeepsTheSessionAndTakesItOutOfWhereItWas() {
        clear.text = token
        assertEquals(token, vault().read())
        assertNull(clear.text)
        assertFalse(shelf.text!!.contains(token))
        assertEquals(token, vault().read())
    }

    @Test
    fun aPhoneThatCannotSealLeavesTheOneFromBeforeWhereItWas() {
        clear.text = token
        seal.broken = true
        val open = vault()
        assertEquals(token, open.read())
        // The page says it again as it opens.
        assertFalse(open.write(token))
        assertEquals(token, clear.text)
        assertFalse(vault().move(token))
        assertTrue(vault().has())
        seal.broken = false
        assertEquals(token, vault().read())
        assertNull(clear.text)
    }

    @Test
    fun aNewSessionThatCannotBeSealedLastsWhileTheAppRunsAndIsNeverWrittenAsItIs() {
        vault().write("antes")
        seal.broken = true
        val now = vault()
        assertFalse(now.write(token))
        assertEquals(token, now.read())
        assertNull(shelf.text)
        assertNull(clear.text)
        assertNull(vault().read())
    }

    @Test
    fun aKeyThatNoLongerWorksIsReplaced() {
        seal.stuck = seal.key
        assertTrue(vault().write(token))
        assertEquals(token, vault().read())
    }

    @Test
    fun oneThatCouldNotBeSealedIsSealedALittleLater() {
        val open = vault()
        seal.broken = true
        assertFalse(open.write(token))
        seal.broken = false
        assertEquals(token, open.read())
        assertNull(shelf.text)
        now += Vault.AGAIN
        assertEquals(token, open.read())
        assertEquals(token, vault().read())
    }

    @Test
    fun withAFullDiskTheOneFromBeforeStaysWhereItWas() {
        clear.text = token
        shelf.full = true
        val open = vault()
        assertEquals(token, open.read())
        assertFalse(open.write(token))
        assertEquals(token, open.read())
        assertEquals(token, clear.text)
        val page = Vault(shelf, seal, null, { now }, { })
        assertFalse(page.move(token))
        assertNull(page.read())
        shelf.full = false
        assertEquals(token, vault().read())
        assertNull(clear.text)
        assertEquals(token, vault().read())
    }

    @Test
    fun aMomentaryFailureLosesNothing() {
        vault().write(token)
        seal.fails = Vault.PAUSES.size - 1
        assertEquals(token, vault().read())
        seal.fails = Vault.PAUSES.size
        val later = vault()
        assertNull(later.read())
        assertTrue(later.has())
        assertEquals(token, later.read())
        seal.fails = 2
        assertTrue(vault().write("otro"))
        assertEquals("otro", vault().read())
    }

    @Test
    fun aKeyThatIsGoneAsksToSignInAgain() {
        vault().write(token)
        seal.key = null
        assertNull(vault().read())
        assertNull(shelf.text)
        assertTrue(vault().write("otro"))
        assertEquals("otro", vault().read())
    }

    @Test
    fun signingOutLeavesNothing() {
        clear.text = token
        vault().forget()
        assertNull(clear.text)
        vault().write(token)
        val open = vault()
        assertEquals(token, open.read())
        open.forget()
        assertNull(open.read())
        assertFalse(open.has())
        assertNull(shelf.text)
        assertNull(vault().read())
    }
}
