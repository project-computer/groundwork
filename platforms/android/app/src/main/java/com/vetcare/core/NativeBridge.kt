package com.vetcare.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * JNI bridge to the shared Rust core (`core/vetcare-ffi`, ADR-0034).
 * One generic entry point — [NativeBridge.nativeCall] — dispatches a
 * method name + JSON payload to the opened engine and returns the JSON
 * reply (`{"ok":true,"value":…}` / `{"ok":false,"error":"…"}`, mirroring
 * the C ABI the Swift/C# shells use).
 */
object NativeBridge {
    init {
        System.loadLibrary("vetcare_ffi")
    }

    external fun nativeVersion(): String

    external fun nativeOpen(dataDir: String): Long

    external fun nativeClose(handle: Long)

    external fun nativeCall(handle: Long, method: String, payloadJson: String): String
}

/** An opened on-device store (SQLite document + photos/ in [Context.filesDir]). */
class Engine(context: Context) : AutoCloseable {
    // Keep in step with core/vetcare-ffi VERSION (the version handshake).
    private val expectedVersion = "0.3.0"

    private val handle: Long = run {
        require(NativeBridge.nativeVersion() == expectedVersion) {
            "core version mismatch: expected $expectedVersion, got ${NativeBridge.nativeVersion()}"
        }
        NativeBridge.nativeOpen(context.filesDir.absolutePath)
            .also { require(it != 0L) { "failed to open the VetCare store" } }
    }

    @Volatile
    private var closed = false

    fun call(method: String, payload: JSONObject = JSONObject()): JSONObject {
        check(!closed) { "engine is closed" }
        return JSONObject(NativeBridge.nativeCall(handle, method, payload.toString()))
    }

    /** Applies a clinic action in the core (see vetcare-domain actions):
     * callers send intent; the core applies, saves, and returns
     * `{document, result}`. */
    fun applyClinicAction(action: JSONObject): Result<JSONObject> {
        val reply = call("applyClinicAction", JSONObject().put("action", action))
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "action failed")))
    }

    /** Applies a pharmacy action in the core (product.create,
     * purchase.receive, stock.adjust, sale.dispense): the core applies,
     * saves, and returns `{document, result}`. */
    fun applyPharmacyAction(action: JSONObject): Result<JSONObject> {
        val reply = call("applyPharmacyAction", JSONObject().put("action", action))
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "action failed")))
    }

    fun syncConfigure(config: JSONObject): Result<Unit> {
        val reply = call("syncConfigure", JSONObject().put("config", config))
        return if (reply.optBoolean("ok")) Result.success(Unit)
        else Result.failure(IllegalStateException(reply.optString("error", "sync configure failed")))
    }

    fun syncRegister(): Result<JSONObject> {
        val reply = call("syncRegister")
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "registration failed")))
    }

    fun syncPush(): Result<JSONObject> {
        val reply = call("syncPush")
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "push failed")))
    }

    fun syncPull(force: Boolean = false): Result<JSONObject> {
        val reply = call("syncPull", JSONObject().put("force", force))
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "pull failed")))
    }

    /** Success(null) = no clinic created yet; failure = the load failed
     * (distinct states — never conflated into a fake first run). */
    fun loadClinic(): Result<JSONObject?> {
        val reply = call("loadClinic")
        if (!reply.optBoolean("ok")) {
            return Result.failure(IllegalStateException(reply.optString("error", "load failed")))
        }
        return Result.success(reply.optJSONObject("value")?.optJSONObject("document"))
    }

    fun loadPharmacy(): Result<JSONObject?> {
        val reply = call("loadPharmacy")
        if (!reply.optBoolean("ok")) {
            return Result.failure(IllegalStateException(reply.optString("error", "load failed")))
        }
        return Result.success(reply.optJSONObject("value")?.optJSONObject("document"))
    }

    fun newClinicDocument(id: String, name: String, timezone: String): JSONObject {
        val reply = call(
            "newClinicDocument",
            JSONObject().put("id", id).put("name", name).put("timezone", timezone),
        )
        check(reply.optBoolean("ok")) { reply.optString("error") }
        return reply.getJSONObject("value")
    }

    fun newPharmacyDocument(id: String, name: String, timezone: String): JSONObject {
        val reply = call(
            "newPharmacyDocument",
            JSONObject().put("id", id).put("name", name).put("timezone", timezone),
        )
        check(reply.optBoolean("ok")) { reply.optString("error") }
        return reply.getJSONObject("value")
    }

    fun nextMrn(document: JSONObject, year: Int): String {
        val reply = call("nextMrn", JSONObject().put("document", document).put("year", year))
        check(reply.optBoolean("ok")) { reply.optString("error") }
        return reply.optString("value")
    }

    fun hasClash(
        document: JSONObject,
        vetName: String,
        startsAt: String,
        durationMin: Int,
        excludeId: String? = null,
    ): Result<Boolean> {
        val payload = JSONObject()
            .put("document", document)
            .put("vetName", vetName)
            .put("startsAt", startsAt)
            .put("durationMin", durationMin)
        if (excludeId != null) payload.put("excludeId", excludeId)
        val reply = call("hasClash", payload)
        return if (reply.optBoolean("ok")) Result.success(reply.optBoolean("value"))
        else Result.failure(IllegalStateException(reply.optString("error", "clash check failed")))
    }

    fun canTransition(from: String, to: String): Boolean {
        val reply = call("canTransition", JSONObject().put("from", from).put("to", to))
        return reply.optBoolean("ok") && reply.optBoolean("value")
    }

    fun batchQuantity(pharmacy: JSONObject, batchId: String): Result<Double> {
        val reply = call(
            "batchQuantity",
            JSONObject().put("document", pharmacy).put("batchId", batchId),
        )
        return if (reply.optBoolean("ok")) Result.success(reply.optDouble("value", 0.0))
        else Result.failure(IllegalStateException(reply.optString("error", "batch quantity failed")))
    }

    /** FEFO allocations (`[{batchId, quantity}]`) or failure (insufficient stock). */
    fun allocateFefo(pharmacy: JSONObject, productId: String, quantity: Double): Result<JSONArray> {
        val reply = call(
            "allocateFefo",
            JSONObject()
                .put("document", pharmacy)
                .put("productId", productId)
                .put("quantity", quantity),
        )
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONArray("value") ?: JSONArray())
        else Result.failure(IllegalStateException(reply.optString("error", "FEFO failed")))
    }

    fun databaseStatus(): JSONObject {
        val reply = call("databaseStatus")
        return reply.optJSONObject("value") ?: JSONObject()
    }

    fun backupCreate(document: JSONObject, path: String): Result<JSONObject> {
        val reply = call(
            "backupCreate",
            JSONObject().put("document", document).put("path", path),
        )
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "backup failed")))
    }

    fun backupRestore(path: String): Result<JSONObject> {
        val reply = call("backupRestore", JSONObject().put("path", path))
        return if (reply.optBoolean("ok")) Result.success(reply.optJSONObject("value") ?: JSONObject())
        else Result.failure(IllegalStateException(reply.optString("error", "restore failed")))
    }

    override fun close() {
        closed = true
        NativeBridge.nativeClose(handle)
    }
}
