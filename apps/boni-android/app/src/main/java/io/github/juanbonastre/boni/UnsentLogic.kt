package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject

/**
 * What was typed and has not reached the server yet (`unsent.json`, D-65, D-68, D-70), kept by the app as the desktop's
 * main process keeps it (apps/boni-desktop/unsent.cjs: the same file, the same rules): the page writes the list as it
 * hides (`boniAndroid.keepUnsent`), every answer the app sees takes out the fields its request carried, even with the
 * page gone, and the queue worker sends what is left with the app closed (task 109): the pages made here first, then
 * what was typed, field by field. A page's save goes with the version it was made on, and one the server refuses
 * stays kept for the page, which merges it or says it (task 209). Pure, so it is unit-tested; the shell and the worker
 * do the I/O.
 */
object UnsentLogic {
    /** The paths whose writes the page keeps until they are answered: a page and a row (PUT). */
    private val KEPT = Regex("^api/(pages|data/rows)/[^/?]+$")

    fun kept(method: String, path: String) = method == "PUT" && KEPT.matches(path)

    /** The id a create of a page made here carries (task 109), or null. */
    fun madeHere(method: String, path: String, body: JSONObject?): String? =
        if (method == "POST" && path == "api/pages") body?.opt("id") as? String else null

    /** A request's body, read only when it may be a kept write or a page made here (a note's text can be long). */
    fun bodyOf(method: String, path: String, text: String?): JSONObject? {
        if (text == null || !(kept(method, path) || (method == "POST" && path == "api/pages"))) return null
        return try {
            JSONObject(text)
        } catch (e: Exception) {
            null
        }
    }

    /** The page's id in a create's answer, or null. */
    fun pageIdOf(text: String): String? = try {
        JSONObject(text).optJSONObject("page")?.opt("id") as? String
    } catch (e: Exception) {
        null
    }

    /**
     * Whether the server took a write, by its answer (unsent.cjs `taken`). Any other leaves it kept: to go later
     * (`later`), or, refused (changed elsewhere, in the trash, a bad value), for the page to say it and take it out.
     */
    fun taken(status: Int) = status in 200..299

    /** An answer that says nothing of the write itself (core/unsent.ts `refused`): it goes again by itself. */
    fun later(status: Int) = status >= 500 || status in setOf(401, 403, 408, 429)

    /** What `user` typed of the list; another account's (`by`) waits until that one is back (core/unsent.ts `ofAccount`). */
    fun ofAccount(list: List<JSONObject>, user: String) = list.filter { !it.has("by") || it.optString("by") == user }

    /** The list as the page wrote it; anything else is no list. */
    fun parse(text: String?): List<JSONObject> = objects(text).filter { it.opt("path") is String }

    private fun objects(text: String?): List<JSONObject> {
        if (text.isNullOrEmpty()) return emptyList()
        val a = try {
            JSONArray(text)
        } catch (e: Exception) {
            return emptyList()
        }
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }

    fun text(list: List<JSONObject>): String = JSONArray().also { a -> list.forEach { a.put(it) } }.toString()

    /** The fields a kept write holds, by name: a page's `patch.<key>`, a row's `values.<key>` and its `body`. */
    fun fieldsOf(w: JSONObject): List<String> {
        val out = mutableListOf<String>()
        w.optJSONObject("patch")?.keys()?.forEach { out.add("patch.$it") }
        w.optJSONObject("values")?.keys()?.forEach { out.add("values.$it") }
        if (w.has("body")) out.add("body")
        return out
    }

    /** The fields a PUT to `path` with `body` carries, named as `fieldsOf` names them (none for a body it cannot read). */
    fun carriedBy(path: String, body: JSONObject?): List<String> {
        if (body == null) return emptyList()
        if (path.startsWith("api/pages/")) return body.keys().asSequence().map { "patch.$it" }.toList()
        val out = mutableListOf<String>()
        body.optJSONObject("values")?.keys()?.forEach { out.add("values.$it") }
        // A long note's text goes as what changed in it (`bodyPart`, core/bodyPart.ts): its answer takes the text out too.
        if (body.has("body") || body.has("bodyPart")) out.add("body")
        return out
    }

    /**
     * `w` without the fields `gone`; null when nothing of it is left. A page's `base` and `sent` (task 209) are no
     * fields of its own: they stay while any is left, and go with the last.
     */
    fun without(w: JSONObject, gone: List<String>): JSONObject? {
        if (gone.isEmpty()) return w
        val out = JSONObject(w.toString())
        for (f in gone) {
            if (f == "body") {
                out.remove("body")
                out.remove("bodyMade")
                continue
            }
            val dot = f.indexOf('.')
            out.optJSONObject(f.substring(0, dot))?.remove(f.substring(dot + 1))
        }
        return if (fieldsOf(out).isEmpty()) null else out
    }

    /** The values of `a`, in order. */
    private fun items(a: JSONArray) = (0 until a.length()).map { a.get(it) }

    /**
     * What each field of `a` then `b` is known to have had (`wasOf` in core/unsent.ts and unsent.cjs, the same rule):
     * what `a` knew, what `a` wrote and what `b` knew. A field either writes over anything stays so.
     */
    private fun wasOf(a: JSONObject, b: JSONObject): JSONObject {
        val out = JSONObject()
        val av = a.optJSONObject("values") ?: JSONObject()
        val bv = b.optJSONObject("values") ?: JSONObject()
        for (f in av.keys().asSequence().toSet() + bv.keys().asSequence().toSet()) {
            val x = (if (av.has(f)) a.optJSONObject("was")?.optJSONArray(f) else JSONArray()) ?: continue
            val y = (if (bv.has(f)) b.optJSONObject("was")?.optJSONArray(f) else JSONArray()) ?: continue
            val all = items(x) + (if (av.has(f) && bv.has(f)) listOf(av.get(f)) else emptyList()) + items(y)
            out.put(f, JSONArray(all.distinctBy { JSONArray().put(it).toString() }.takeLast(20)))
        }
        return out
    }

    /**
     * What the text of `a` then `b` was made on (`madeOf` in core/unsent.ts and unsent.cjs, task 245): what `a`'s was,
     * and the marks both know. One either writes over anything stays so.
     */
    private fun madeOf(a: JSONObject, b: JSONObject): JSONObject? {
        val x = a.optJSONObject("bodyMade")
        val y = b.optJSONObject("bodyMade")
        if (!b.has("body")) return x
        if (!a.has("body")) return y
        val was = items(x?.optJSONArray("was") ?: return null) + items(y?.optJSONArray("was") ?: return null)
        return JSONObject().put("base", x.opt("base")).put("was", JSONArray(was.distinct().takeLast(20)))
    }

    /**
     * `later` over `earlier`, one level down: a page's patch, a row's values with what they had (its body is the later
     * one's if it has one). A page's `base` and `sent` are the earlier's unless the later says its own (core/unsent.ts
     * `merged`). In the trash (`gone`) only if the later one says so: restored since, it goes.
     */
    fun joined(earlier: JSONObject, later: JSONObject): JSONObject {
        val out = JSONObject(earlier.toString())
        for (k in later.keys()) out.put(k, later.get(k))
        for (k in listOf("patch", "values")) {
            val a = earlier.optJSONObject(k) ?: continue
            val b = later.optJSONObject(k) ?: continue
            val m = JSONObject(a.toString())
            for (x in b.keys()) m.put(x, b.get(x))
            out.put(k, m)
        }
        if (earlier.has("was") || later.has("was")) {
            val was = wasOf(earlier, later)
            if (was.length() > 0) out.put("was", was) else out.remove("was")
        }
        // How each column was seen as it was written (`lateOf` in core/unsent.ts): a field written again, as the last time.
        val seen = JSONObject(earlier.optJSONObject("seen")?.toString() ?: "{}")
        later.optJSONObject("values")?.let { v -> for (f in v.keys()) seen.remove(f) }
        later.optJSONObject("seen")?.let { s -> for (f in s.keys()) seen.put(f, s.get(f)) }
        if (seen.length() > 0) out.put("seen", seen) else out.remove("seen")
        // The names of each field's writes (`lateOf` too): the later's first, and only of what each writes.
        val ids = JSONObject()
        for (w in listOf(earlier, later)) w.optJSONObject("ids")?.let { its ->
            for (f in its.keys()) {
                val names = its.optJSONArray(f) ?: continue
                if (if (f == "body") !w.has("body") else w.optJSONObject("values")?.has(f) != true) continue
                ids.put(f, JSONArray((items(names) + items(ids.optJSONArray(f) ?: JSONArray())).distinct().take(100)))
            }
        }
        if (ids.length() > 0) out.put("ids", ids) else out.remove("ids")
        val made = madeOf(earlier, later)
        if (made != null) out.put("bodyMade", made) else out.remove("bodyMade")
        if (!later.optBoolean("gone")) out.remove("gone")
        // Which write it is to the server, sent more than once: the same while anything of it waits (`late`, DT-48).
        if (earlier.has("entry")) out.put("entry", earlier.get("entry"))
        return out
    }

    /** The order the page sends them in (store.ts `sendUnsent`): the pages made here first, each in its turn. */
    fun order(list: List<JSONObject>): List<JSONObject> =
        list.filter { it.optString("kind") == "new-page" } + list.filter { it.optString("kind") != "new-page" }

    /** Of the user's own rows alone: Boni's, which stand for something else, are not joined (core/unsent.ts `lateWrite`). */
    private fun mayWait(id: String) = id.startsWith("e_")
    private fun entryOf(w: JSONObject) = w.optString("entry").ifEmpty { "${w.optString("id")}@${w.optLong("at")}" }

    /** One request of the list's. */
    data class Request(val method: String, val path: String, val body: JSONObject?)

    /**
     * What the page sends for a kept write (store.ts `sendNewPage` and `sendWrite`): a page made here is created with
     * its id; a page's write is its patch, with the version of the server's copy it was made on when it says one
     * (task 209: changed elsewhere since, the server refuses it instead of writing over that change); a row's, its
     * values and its text, and to be joined with what the row is now when the server knows how (`offers`, DT-48: what is
     * kept here did not arrive as it was written). Null for anything else.
     */
    fun requestOf(w: JSONObject, offers: Boolean = false): Request? {
        val id = w.opt("id") as? String ?: return null
        val path = w.optString("path")
        return when (w.optString("kind")) {
            "new-page" -> {
                val parent = w.opt("parent")
                if (parent != JSONObject.NULL && parent !is String) return null
                Request("POST", "api/pages", JSONObject().put("id", id).put("title", "").put("parent", parent))
            }
            "page" -> w.optJSONObject("patch")?.takeIf { kept("PUT", path) && path.startsWith("api/pages/") }
                ?.let { patch ->
                    val base = w.optJSONObject("base")?.opt("version").takeIf { it is Int || it is Long }
                    Request("PUT", path, if (base == null) patch else JSONObject(patch.toString()).put("base", base))
                }
            "row" -> w.optJSONObject("values")?.takeIf { kept("PUT", path) && path.startsWith("api/data/rows/") }
                ?.let { v -> Request("PUT", path, JSONObject().put("values", v).also { b ->
                    // `was`: what each field is known to have had, so the server never writes over a newer change (task 211).
                    // `ids`: the names of its writes, for one that comes late to do nothing (D-119).
                    for (k in listOf("body", "was", "ids")) if (w.has(k)) b.put(k, w.get(k))
                    // The same of its text, by the marks of those it may be written over (task 245).
                    val made = w.optJSONObject("bodyMade")?.optJSONArray("was")
                    if (w.has("body") && made != null) b.put("bodyWas", made)
                    if (offers && mayWait(id)) {
                        b.put("offer", true).put("entry", entryOf(w))
                        if (w.has("seen")) b.put("seen", w.get("seen"))
                    }
                }) }
            else -> null
        }
    }

    /**
     * Of what a request written without network carried (`offer`, docs/datos.md DT-48), what its answer says did not go in:
     * the columns the row has no place for (`not`) and a text to be joined (`text`). It stays kept, for the page.
     */
    fun leftOut(text: String): List<String> {
        val said = try {
            JSONObject(text)
        } catch (e: Exception) {
            return emptyList()
        }
        val not = said.optJSONObject("not")?.optJSONArray("fields")
        val fields = if (not == null) emptyList() else (0 until not.length()).map { "values.${not.get(it)}" }
        return if (said.has("text") && !said.isNull("text")) fields + "body" else fields
    }

    /** A request leaving, to give back with its answer: a create of a page made here, or a kept write's fields. */
    class Ticket(val path: String?, val made: String?, val at: Long, val fields: List<String>, val offer: Boolean = false)

    /**
     * The answers this process saw (unsent.cjs `createUnsent`): each path's, field by field, the moment the last
     * request carrying that field left (what was written of it before then is on the server); and the pages made here
     * whose create was answered, each one's id on the server (itself, or a server's own before task 109).
     */
    class Book(private val now: () -> Long = System::currentTimeMillis) {
        private val answers = HashMap<String, HashMap<String, Long>>()
        private val made = HashMap<String, String>()

        /** The writes the server refused to the worker, by path: which one each was (`which`). */
        private val refused = HashMap<String, String>()

        /** A request is leaving: a ticket, or null if it is not a kept write. */
        @Synchronized
        fun sending(method: String, path: String, body: JSONObject?): Ticket? {
            madeHere(method, path, body)?.let { return Ticket(null, it, now(), emptyList()) }
            if (!kept(method, path)) return null
            return Ticket(path, null, now(), carriedBy(path, body), body?.opt("offer") == true)
        }

        /**
         * Its answer: `reached` when the server took it, `text` what it answered. Only an answer with the page makes a
         * page made here. True when the list may have lost something.
         */
        @Synchronized
        fun answered(ticket: Ticket?, reached: Boolean, text: String): Boolean {
            if (ticket == null || !reached) return false
            ticket.made?.let { local ->
                made[local] = pageIdOf(text) ?: return false
                return true
            }
            val path = ticket.path ?: return false
            if (ticket.fields.isEmpty()) return false
            val got = answers.getOrPut(path) { HashMap() }
            val not = if (ticket.offer) leftOut(text) else emptyList()
            for (f in ticket.fields - not.toSet()) got[f] = maxOf(got[f] ?: 0L, ticket.at)
            return true
        }

        /** Whether the server has made page `id`, made here. */
        @Synchronized
        fun isMade(id: String) = made.containsKey(id)

        /** The server refused `w` as it is: sent again it would be refused again (task 209). */
        @Synchronized
        fun refuse(w: JSONObject) {
            refused[w.optString("path")] = which(w)
        }

        /** Whether the server refused `w` and nothing of it changed since. */
        @Synchronized
        fun isRefused(w: JSONObject) = refused[w.optString("path")] == which(w)

        /** A kept write as it stands: typed in again it has another `at`; merged by the page, another base. */
        private fun which(w: JSONObject) = "${w.optLong("at")} ${w.optJSONObject("base")?.opt("version")}"

        /** What of `list` the server has not answered yet; the same objects where nothing changed. */
        @Synchronized
        fun left(list: List<JSONObject>): List<JSONObject> = madeOut(list).mapNotNull { rest(it) }

        /** What of `w` the server has not answered yet: null when all of it has. */
        private fun rest(w: JSONObject): JSONObject? {
            val got = answers[w.optString("path")] ?: return w
            val at = w.optLong("at")
            return without(w, fieldsOf(w).filter { f -> got[f]?.let { it >= at } == true })
        }

        /** `list` with each answered create out and what was typed in its page under the id the server gave it. */
        private fun madeOut(list: List<JSONObject>): List<JSONObject> {
            if (made.isEmpty()) return list
            val out = mutableListOf<JSONObject>()
            for (w in list) {
                val kind = w.optString("kind")
                val id = w.optString("id")
                if (kind == "new-page" && made.containsKey(id)) continue
                val to = if (kind == "page") made[id] else null
                val moved = if (to != null && to != id) JSONObject(w.toString()).put("id", to).put("path", "api/pages/$to") else w
                val i = out.indexOfFirst { it.optString("path") == moved.optString("path") }
                if (i < 0) {
                    out.add(moved)
                } else {
                    out[i] = if (moved.optLong("at") >= out[i].optLong("at")) joined(out[i], moved) else joined(moved, out[i])
                }
            }
            return out
        }
    }

    /** Whether `next` is `list` itself, object by object (nothing was answered). */
    fun same(list: List<JSONObject>, next: List<JSONObject>) =
        list.size == next.size && list.indices.all { list[it] === next[it] }

    /** The job a write of the page's asks for: none, one in place of the job there, or one behind it. */
    enum class Ask { NONE, IN_PLACE, BEHIND }

    /**
     * The job a write the worker sends asks for (the kept list, the queue), when it is `due` (task 109). In front, in
     * place of the job there (the page sends while it is in front, so that job only waits). Hidden, always behind it,
     * never in its place: the system may end the app at any moment, and taking a job out before scheduling the new
     * one left, on a phone, nothing to send what was kept. The job `onStop` leaves, before it returns, sends it.
     */
    fun ask(foreground: Boolean, due: Boolean): Ask = when {
        !due -> Ask.NONE
        foreground -> Ask.IN_PLACE
        else -> Ask.BEHIND
    }

    /**
     * How long the job made as the app hides waits before it reads what was kept (task 121): until `notBefore`, what the
     * page keeps just after `onStop` being in it by then, and never more than `max` (a clock moved does not hold it).
     */
    fun waitFor(notBefore: Long, now: Long, max: Long): Long = (notBefore - now).coerceIn(0L, max)

    /** The waits between one run's tries when something was left (no server reached, a server failing): task 121. */
    val AGAIN_MS = listOf(3_000L, 6_000L, 12_000L)

    /**
     * The wait before try `attempt + 1` of the same run, or null to leave it to WorkManager's backoff: after the
     * last of `AGAIN_MS`, or when the run must stop (the app back in front, the system's stop, the session gone).
     */
    fun againIn(attempt: Int, stopped: Boolean): Long? = if (stopped) null else AGAIN_MS.getOrNull(attempt)

    /**
     * After a run's last try, how long until the next run, the `round`-th in a row with nothing sent: 30 s, doubling,
     * never more than 10 minutes. The run asks for it itself before it ends (task 121: a WorkManager retry was lost
     * to a kill just as the run ended, and only the backstop's 15 minutes were left).
     */
    fun laterIn(round: Int): Long = (30_000L shl round.coerceIn(0, 5)).coerceAtMost(600_000L)

    /** What one resend of the list did: how many requests were answered, and whether to try again later. */
    data class Flushed(val answered: Int, val retry: Boolean)

    /**
     * The worker's resend of the kept list with the app closed (task 109), in the page's order: the pages made here
     * first, created with their ids; what was typed in a page goes only once the server has it. `send` gives the
     * server's answer, or null without a connection; `stop` says the page is back (it sends from then on); `answered`
     * runs after each answer, for the caller to write the list again (`book.left`).
     *
     * Only an answer that took it takes something out, as on the desktop: a page made here only with the page in it; a
     * write, once the server has it (`taken`). No connection or a session gone (401) stops it all; a failing server
     * (5xx), a forbidden or timed-out request (403, 408) or too many (429) keep that one, and the others go on (D-68).
     * What the server refuses (a page, a page's save made on an older version, a bad value, something in the trash or
     * changed elsewhere) is left for the page, which merges it or says so (tasks 209 and 211): it asks for no later
     * try, and this process does not send it again until it changes.
     */
    fun flush(
        list: List<JSONObject>,
        book: Book,
        stop: () -> Boolean,
        send: (Request) -> HttpAnswer?,
        offers: Boolean = false,
        answered: () -> Unit = {},
    ): Flushed {
        var count = 0
        var retry = false
        /** Pages made here that the server has not made in this run: what was typed in them waits. */
        val waiting = mutableSetOf<String>()
        for (entry in order(list)) {
            if (stop()) return Flushed(count, true)
            // The page's own request may have been answered meanwhile (it was in flight as the app hid).
            val w = book.left(listOf(entry)).firstOrNull() ?: continue
            val kind = w.optString("kind")
            val id = w.optString("id")
            if (kind == "page" && id in waiting) continue
            // In the trash (task 211): it waits for the person's «Restaurar». Refused already: for the page.
            if (w.optBoolean("gone") || book.isRefused(w)) continue
            val r = requestOf(w, offers) ?: continue
            val ticket = book.sending(r.method, r.path, r.body)
            val answer = send(r)
            val status = answer?.status ?: 0
            if (answer == null || status == 401) {
                book.answered(ticket, false, "")
                return Flushed(count, true)
            }
            if (later(status)) {
                book.answered(ticket, false, "")
                if (kind == "new-page") waiting.add(id)
                retry = true
                continue
            }
            // Refused: it stays kept for the page, which merges it, says so or sends its parts alone.
            if (kind != "new-page" && !taken(status)) {
                book.answered(ticket, false, "")
                book.refuse(w)
                continue
            }
            val ok = if (kind == "new-page") taken(status) && book.answered(ticket, true, answer.body)
            else book.answered(ticket, true, answer.body)
            if (kind == "new-page" && !ok) waiting.add(id) // refused: the page sees why when it opens
            // What did not go in is the page's to join or to say: it is not sent again as it is.
            if (r.body?.opt("offer") == true && leftOut(answer.body).isNotEmpty()) book.refuse(w)
            count++
            answered()
        }
        return Flushed(count, retry)
    }
}
