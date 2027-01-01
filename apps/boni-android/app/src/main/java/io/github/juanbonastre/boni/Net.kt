package io.github.juanbonastre.boni

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

/** Pure rules about addresses and paths (unit-tested): the same as the desktop shell's (paths.cjs, settings.cjs). */
object Paths {
    // v1 (charts, capture), the agent's conversation and inbox, the pages, the views he built, the collections as
    // databases, what is shared between accounts (D-139), the mailbox and what Boni records by itself: what the
    // page uses (apps/boni-desktop/paths.cjs). Nothing else on the server.
    private val API_PATH =
        Regex("^api/(v1|agent|pages|pages-trash|views|data|shared|shares|mail|observations)(/[A-Za-z0-9_\\-./%]*)?(\\?[A-Za-z0-9_\\-.=&%+]*)?$")
    private val STORE_NAME = Regex("^[A-Za-z0-9._-]+\\.json$")
    val METHODS = setOf("GET", "POST", "PUT", "DELETE")

    /** A server address the app may talk to: http(s), a host, no credentials, no trailing slash. Null otherwise. */
    fun serverUrl(raw: String?): String? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        return try {
            val u = URI(text)
            val scheme = u.scheme?.lowercase()
            if ((scheme != "https" && scheme != "http") || u.host.isNullOrEmpty() || u.userInfo != null) null
            else text.trimEnd('/')
        } catch (e: Exception) {
            null
        }
    }

    // How long a request may take: a turn of the agent's conversation runs plans and model calls (minutes at
    // worst), and the server's measures and «Comprobar registro» read the whole store or its log; a pasted
    // file, or the sound of a test call, takes what the connection takes (task 274); anything else answers in seconds (apps/boni-desktop/paths.cjs `timeoutFor`, the same).
    private val SLOW_PATH = Regex("^api/(agent/(turn|answer|confirm|decline|automations/[^/]+/ask)|data/(files|server/measures|audit/verify|calls/trials/[^/]+/sound))$")

    fun timeoutMs(path: String): Int = if (SLOW_PATH.matches(path)) 180_000 else 30_000

    /** The smallest question there is, with which the page finds out whether the server is there (core/reach.ts). */
    const val REACH = "api/v1/me"

    /**
     * How long to wait for the connection itself. Behind a VPN one that goes nowhere is not refused, it is left waiting,
     * also in airplane mode (task 353): with no `network` under it the answer is known at once, and the page's question
     * does not take as long as what made it ask. A server that is only busy connects all the same.
     */
    fun connectMs(path: String, network: Boolean): Int = when {
        !network -> 1_500
        path == REACH -> 3_000
        else -> 10_000
    }

    /** A request the page may make: one of the API's methods on one of those paths, never outside them. */
    fun apiRequest(method: String, path: String): Boolean =
        method in METHODS && API_PATH.matches(path) && !path.contains("..")

    /** A file name of the page's small store (queue.json, charts.json...). */
    fun storeName(name: String): Boolean = STORE_NAME.matches(name) && !name.startsWith(".")
}

class HttpAnswer(val status: Int, val body: String)

/** Plain HTTP for the server. An exception means the server could not be reached (offline). */
object Http {
    private const val MAX_BODY = 10 * 1024 * 1024

    @Throws(IOException::class)
    fun send(
        method: String,
        url: String,
        token: String?,
        body: String?,
        timeoutMs: Int = 30_000,
        accept: String = "application/json",
        connectMs: Int = 15_000,
    ): HttpAnswer {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = connectMs
            conn.readTimeout = timeoutMs
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", accept)
            conn.setRequestProperty("X-Boni-Client", "boni-android")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status >= 400) conn.errorStream else conn.inputStream
            val out = ByteArrayOutputStream()
            stream?.use { input ->
                val buf = ByteArray(32 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    if (out.size() + n > MAX_BODY) return HttpAnswer(status, "")
                    out.write(buf, 0, n)
                }
            }
            return HttpAnswer(status, out.toString("UTF-8"))
        } finally {
            conn.disconnect()
        }
    }
}
