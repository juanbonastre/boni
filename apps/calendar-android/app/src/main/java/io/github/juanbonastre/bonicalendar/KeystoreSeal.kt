package io.github.juanbonastre.bonicalendar

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Log
import java.security.KeyStore
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Seals a text with a key of the Android Keystore, which never leaves it and goes with the app (as Boni's own app does,
 * its TokenVault.kt). Each vault has a key of its own: renewing one loses nothing of the other's. The phone may be
 * locked, because the reminders are asked for then too.
 */
class KeystoreSeal(private val alias: String) : Seal {
    private fun store() = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    private fun key(): SecretKey? = store().getKey(alias, null) as SecretKey?

    override fun close(text: String): String {
        val c = Cipher.getInstance(TRANSFORMATION)
        c.init(Cipher.ENCRYPT_MODE, key() ?: make())
        val data = c.doFinal(text.toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(c.iv) + ":" + Base64.getEncoder().encodeToString(data)
    }

    override fun open(sealed: String): String {
        val (iv, data) = sealed.split(":").map { Base64.getDecoder().decode(it) }
        val c = Cipher.getInstance(TRANSFORMATION)
        c.init(Cipher.DECRYPT_MODE, key() ?: throw missing(), GCMParameterSpec(128, iv))
        try {
            return String(c.doFinal(data), Charsets.UTF_8)
        } catch (e: AEADBadTagException) {
            throw KeyLost() // another key's
        }
    }

    /** Before Android 12 the key store answers «no such key» also when it only failed to answer: nothing is given up then. */
    private fun missing(): Exception =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) KeyLost() else IllegalStateException("no key")

    override fun renew() = store().deleteEntry(alias)

    private fun make(): SecretKey {
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

/** One text of the app's preferences. */
class PrefShelf(private val prefs: SharedPreferences, private val name: String) : Shelf {
    override fun get(): String? = prefs.getString(name, null)

    override fun put(text: String?): Boolean =
        prefs.edit().apply { if (text == null) remove(name) else putString(name, text) }.commit()
}

/** The app's two vaults, one of each for the whole process: the window's and a receiver's calls share them. */
object Vaults {
    private var session: Vault? = null
    private var server: Vault? = null

    /** The page's session on the server (`androidStorage` in apps/calendar-web/src/android.ts). */
    @Synchronized
    fun session(ctx: Context): Vault = session ?: vault(ctx, "session", null).also { session = it }

    /** How the app itself reaches the server for the reminders (ServerSync): its address and the session. */
    @Synchronized
    fun server(ctx: Context): Vault {
        val before = PrefShelf(ctx.applicationContext.getSharedPreferences("server", Context.MODE_PRIVATE), "config")
        return server ?: vault(ctx, "server", before).also { server = it }
    }

    private fun vault(ctx: Context, name: String, clear: Shelf?): Vault {
        val prefs = ctx.applicationContext.getSharedPreferences("sealed", Context.MODE_PRIVATE)
        return Vault(PrefShelf(prefs, name), KeystoreSeal("boni-calendar-$name"), clear, say = {
            Log.w(MainActivity.TAG, "$name $it")
        })
    }
}
