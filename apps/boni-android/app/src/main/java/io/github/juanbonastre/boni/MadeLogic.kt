package io.github.juanbonastre.boni

import org.json.JSONArray
import org.json.JSONObject

/**
 * What was made and deleted without network, and what the worker sent with no page to note it (`made-offline.json`,
 * docs/datos.md §11.6): the desktop's rules (apps/boni-desktop/made.cjs) in the phone's app, which owns the file. The
 * page asks for each change of it (`boniAndroid.changeMade`) and is given the list as it stays; with the app closed the
 * worker sends what is in it (`flush`): the rows made here first, and those deleted after everything else. Pure, so it
 * is unit-tested; the shell does the I/O.
 */
object MadeLogic {
    /** More of what was sent than this is not kept: the oldest go. */
    private const val MOST_SENT = 200
    /** How many of the versions of a row that were sent are remembered (made.cjs). */
    private const val VERSIONS = 8
    private val ROW = Regex("^api/data/rows/([^/?]+)(\\?.*)?$")

    /** The list as text; anything else, or a file cut halfway, is none. */
    fun parse(text: String?): List<JSONObject> {
        if (text.isNullOrEmpty()) return emptyList()
        return try {
            objects(JSONArray(text))
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun objects(a: JSONArray) = (0 until a.length()).mapNotNull { a.optJSONObject(it) }

    fun text(list: List<JSONObject>): String = UnsentLogic.text(list)

    private fun copy(x: JSONObject) = JSONObject(x.toString())

    /** Row `x` about to be sent as it is now: what was sent with no answer goes with the next one (made.cjs `sentNow`). */
    private fun sentNow(x: JSONObject): JSONObject {
        val sent = objects(x.optJSONArray("sent") ?: JSONArray())
        if (x.optBoolean("tried") && sent.lastOrNull()?.optLong("at") == x.optLong("at")) return x
        val one = JSONObject().put("at", x.opt("at")).put("values", x.opt("values")).put("body", x.opt("body"))
        return copy(x).put("tried", true).put("sent", copyOf((sent + one).takeLast(VERSIONS)))
    }

    private fun copyOf(list: List<JSONObject>) = JSONArray(list.map { copy(it) })

    /** One change of the list, of the account `by`: what each does is said in made.cjs `madeWith`. */
    fun with(list: List<JSONObject>, op: JSONObject): List<JSONObject> {
        val id = op.opt("id")
        val by = op.opt("by")
        fun of(kind: String) = list.firstOrNull { it.opt("kind") == kind && it.opt("id") == id && it.opt("by") == by }
        val row = of("new-row")
        val drop = of("drop-row")
        fun put(x: JSONObject, now: JSONObject) = list.map { if (it === x) now else it }
        fun without(vararg gone: JSONObject?) = list.filter { x -> gone.none { it === x } }
        return when (op.optString("do")) {
            "new" -> if (row != null) list else list + entry("new-row", op, "type", "values", "body", "at", "tried", "sent")
            "edit" -> if (row == null) list else put(row, copy(row).also { now ->
                now.remove("why")
                val values = now.optJSONObject("values") ?: JSONObject().also { now.put("values", it) }
                op.optJSONObject("values")?.let { v -> v.keys().forEach { values.put(it, v.get(it)) } }
                if (op.has("body")) now.put("body", op.get("body"))
                now.put("at", maxOf(op.optLong("at"), row.optLong("at") + 1))
            })
            "try" -> when {
                drop != null -> put(drop, copy(drop).put("tried", true).also { now ->
                    drop.optJSONObject("row")?.let { now.put("row", sentNow(it)) }
                })
                row != null -> put(row, sentNow(row))
                else -> list
            }
            "why" -> (drop ?: row)?.let { put(it, copy(it).put("why", op.get("why"))) } ?: list
            "made" -> when {
                row == null -> list
                row.optLong("at") <= op.optLong("at") -> without(row)
                else -> put(row, copy(row).put(
                    "sent",
                    copyOf(objects(row.optJSONArray("sent") ?: JSONArray()).filter { it.optLong("at") >= op.optLong("at") }),
                ))
            }
            "out" -> without(row, drop)
            "drop" -> when {
                drop != null -> list
                row != null && !row.optBoolean("tried") -> without(row)
                else -> {
                    val gone = entry("drop-row", op, "type", "title", "seen", "mark", "own", "entry", "at")
                    without(row) + if (row != null) gone.put("row", row) else gone
                }
            }
            "undrop" -> if (drop == null) list else without(drop) + listOfNotNull(drop.optJSONObject("row"))
            "own" -> if (drop == null) list else {
                val all = numbers(drop.optJSONArray("own")) + numbers(op.optJSONArray("own"))
                put(drop, copy(drop).put("own", JSONArray(all.distinct().takeLast(MOST_SENT))))
            }
            "took" -> {
                val taken = objects(op.optJSONArray("sent") ?: JSONArray()).map { "${it.opt("path")} ${it.opt("seq")}" }.toSet()
                list.filter { it.opt("kind") != "sent" || "${it.opt("path")} ${it.optJSONObject("answer")?.opt("seq")}" !in taken }
            }
            "forget" -> list.filter { it.opt("kind") != "sent" }
            else -> list
        }
    }

    private fun entry(kind: String, op: JSONObject, vararg keys: String) = JSONObject().put("kind", kind)
        .put("by", op.opt("by")).put("id", op.opt("id"))
        .also { x -> keys.forEach { if (op.has(it)) x.put(it, op.get(it)) } }

    private fun numbers(a: JSONArray?): List<Long> =
        if (a == null) emptyList() else (0 until a.length()).mapNotNull { (a.opt(it) as? Number)?.toLong() }

    /** All of the page's changes, one after another. */
    fun with(list: List<JSONObject>, ops: JSONArray): List<JSONObject> = objects(ops).fold(list) { l, op -> with(l, op) }

    /**
     * The list with one more that was sent: `r` was written for the account `by` with the app closed and the server took
     * it (`answer`). The page puts it over this device's copy when it opens (docs/datos.md DT-45). Null when there is
     * nothing to add: a server of before does not say the change's number.
     */
    fun withSent(list: List<JSONObject>, by: String, r: UnsentLogic.Request, answer: String): List<JSONObject>? {
        val said = try {
            JSONObject(answer)
        } catch (e: Exception) {
            return null
        }
        if (said.opt("seq") !is Number) return null
        val one = JSONObject().put("kind", "sent").put("by", by).put("method", r.method).put("path", r.path)
            .put("body", r.body ?: JSONObject()).put("answer", said)
        // Its other kinds are not this version's to take out.
        val sent = list.filter { it.opt("kind") == "sent" }
        val old = sent.take(maxOf(0, sent.size + 1 - MOST_SENT))
        val left = list.filter { x -> old.none { it === x } } + one
        // Deleted here meanwhile: this change is its own, not another's that the deletion must ask about.
        val id = ROW.find(r.path)?.groupValues?.get(1)?.let { java.net.URLDecoder.decode(it, "UTF-8") }
            ?: r.body?.opt("id") as? String
        val own = said.optJSONArray("own") ?: return left
        return if (id == null) left else with(left, op("own", by, id).put("own", own))
    }

    fun op(what: String, by: String, id: String): JSONObject = JSONObject().put("do", what).put("by", by).put("id", id)

    /** What `user` made or deleted here and the server may take; what it refused waits for him. */
    fun waiting(list: List<JSONObject>, user: String) =
        list.filter { it.opt("kind") in setOf("new-row", "drop-row") && it.opt("by") == user && !it.has("why") }

    /** What this server does with what waits (`can` of `GET api/data/copy?can=1`); null when it was not reached. */
    fun canOf(answer: HttpAnswer?): Set<String>? {
        // One with no such route, or with no calendar in the account and before this, says so in its own way.
        if (answer == null || (answer.status != 404 && answer.status != 200 && "no-calendar" !in answer.body)) return null
        val said = try {
            JSONObject(answer.body).optJSONArray("can")
        } catch (e: Exception) {
            null
        } ?: return emptySet()
        return (0 until said.length()).mapNotNull { said.opt(it) as? String }.toSet()
    }

    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    /**
     * A row made here, with its id: made once, however many times it is sent (DT-47). `copy`, for a server of before to
     * refuse it (agent.ts `makeRow`). Null: it is no such entry.
     */
    fun requestOf(row: JSONObject): UnsentLogic.Request? {
        val id = row.opt("id") as? String ?: return null
        val type = row.opt("type") as? String ?: return null
        val body = JSONObject().put("id", id).put("copy", id).put("values", row.optJSONObject("values") ?: return null)
        row.optString("body").takeIf { it.isNotEmpty() }?.let { body.put("body", it) }
        // As it was the other times it went: the server may have any of them, and none is somebody else's change.
        val sent = objects(row.optJSONArray("sent") ?: JSONArray()).filter { it.optLong("at") != row.optLong("at") }
        if (sent.isNotEmpty()) body.put("sent", JSONArray(sent.map { v ->
            JSONObject().put("values", v.opt("values")).put("body", v.opt("body"))
        }))
        // The names of this version and of those that went before, the last first (`versionNames` in core/made.ts, D-119).
        body.put("ids", JSONArray((listOf(row) + sent.reversed()).map { "$id@${it.optLong("at")}" }))
        return UnsentLogic.Request("POST", "api/data/types/${enc(type)}/rows", body)
    }

    /** One deleted here, with until where this device had everything and which changes since are its own (DT-48). */
    fun dropOf(drop: JSONObject): UnsentLogic.Request? {
        val id = drop.opt("id") as? String ?: return null
        val own = numbers(drop.optJSONArray("own"))
        val q = "seen=${drop.optLong("seen")}&mark=${enc(drop.optString("mark"))}&entry=${enc(drop.optString("entry"))}" +
            if (own.isEmpty()) "" else "&own=${enc(own.joinToString(","))}"
        return UnsentLogic.Request("DELETE", "api/data/rows/${enc(id)}?$q", null)
    }

    /** How a sending ended: `retry`, something is left to go by itself later; `out`, nobody answered: nothing else goes now. */
    data class Flushed(val answered: Int, val retry: Boolean, val out: Boolean = false)

    /** Which entry it is as it stands, for what the server refused: written in again, it has another `at`. */
    private fun which(e: JSONObject) = JSONObject().put("path", "${e.opt("kind")} ${e.opt("id")}").put("at", e.optLong("at"))

    fun isRefused(book: UnsentLogic.Book, e: JSONObject) = book.isRefused(which(e))

    /**
     * The worker's sending of what waits here, the rows made (`kind` "new-row") or the deletions ("drop-row"), as the page
     * sends them (offline/made.ts). `read` gives the list as it is and `change` makes one change of it, each at once on
     * the disk. What the server refuses, or takes only in part, is left for the page, which sends it again when it opens
     * and says it: the same thing sent twice does nothing more.
     */
    fun flush(
        kind: String,
        user: String,
        book: UnsentLogic.Book,
        read: () -> List<JSONObject>,
        change: (JSONObject) -> Unit,
        stop: () -> Boolean,
        send: (UnsentLogic.Request) -> HttpAnswer?,
        ready: (String) -> Boolean = { true },
    ): Flushed {
        fun now() = waiting(read(), user).filter { it.opt("kind") == kind }
        var count = 0
        var retry = false
        for (id in now().map { it.optString("id") }.sorted()) {
            if (stop()) return Flushed(count, true)
            fun mine() = now().firstOrNull { it.optString("id") == id }
            val first = mine() ?: continue
            if (isRefused(book, first)) continue
            if (!ready(id)) continue
            change(op("try", user, id))
            // Made here and then deleted: what was written in it since it went is in the trash with it.
            val row = mine()?.optJSONObject("row")?.let { requestOf(it) }
            val had = if (row == null) null else send(row) ?: return Flushed(count, true, out = true)
            if (had != null && (had.status == 0 || had.status == 401)) return Flushed(count, true, out = true)
            if (had != null && UnsentLogic.later(had.status)) {
                retry = true
                continue
            }
            val e = mine() ?: continue
            // Not all of it went in, or its id is of something else: the page's, which has somewhere to say it.
            if (had != null && (had.status == 409 || (UnsentLogic.taken(had.status) && UnsentLogic.leftOut(had.body).isNotEmpty()))) {
                book.refuse(which(e))
                continue
            }
            val answer = (if (kind == "new-row") requestOf(e) else dropOf(e))?.let { send(it) }
            val status = answer?.status ?: 0
            if (status == 0 || status == 401) return Flushed(count, true, out = true)
            when {
                UnsentLogic.later(status) -> retry = true
                UnsentLogic.taken(status) && UnsentLogic.leftOut(answer!!.body).isEmpty() -> {
                    change(if (kind == "new-row") op("made", user, id).put("at", e.optLong("at")) else op("out", user, id))
                    count++
                }
                else -> book.refuse(which(e))
            }
        }
        return Flushed(count, retry)
    }
}
