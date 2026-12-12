using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace VetCare.Windows.Core;

/// P/Invoke surface of the shared Rust core (`core/vetcare-ffi.dll`).
/// Strings cross as UTF-8; every returned `char*` is released with
/// `vetcare_free_string`. Mirrors the Android JNI bridge and the Swift
/// wrapper: one generic `call(method, payloadJson)`.
internal static partial class NativeMethods
{
    [DllImport("vetcare_ffi.dll", CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr vetcare_engine_open(string dataDir);

    [DllImport("vetcare_ffi.dll", CallingConvention = CallingConvention.Cdecl)]
    internal static extern void vetcare_engine_close(IntPtr handle);

    [DllImport("vetcare_ffi.dll", CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr vetcare_engine_call(IntPtr handle, string method, string payloadJson);

    [DllImport("vetcare_ffi.dll", CallingConvention = CallingConvention.Cdecl)]
    internal static extern void vetcare_free_string(IntPtr text);
}

/// An opened on-device store (`%APPDATA%\com.vetclinic.desktop`:
/// `clinic.db` + `photos/` beside it — the same directory the Tauri
/// build used, so existing installs migrate in place).
public sealed class Engine : IDisposable
{
    private IntPtr _handle;

    public Engine(string dataDirectory)
    {
        Directory.CreateDirectory(dataDirectory);
        _handle = NativeMethods.vetcare_engine_open(dataDirectory);
        if (_handle == IntPtr.Zero)
        {
            throw new InvalidOperationException("failed to open the VetCare store");
        }
    }

    public JsonObject Call(string method, JsonObject? payload = null)
    {
        var payloadJson = payload?.ToJsonString() ?? "{}";
        var replyPtr = NativeMethods.vetcare_engine_call(_handle, method, payloadJson);
        if (replyPtr == IntPtr.Zero)
        {
            throw new InvalidOperationException("core returned no reply");
        }
        try
        {
            var replyText = Marshal.PtrToStringUTF8(replyPtr) ?? "{}";
            return JsonNode.Parse(replyText)?.AsObject() ?? new JsonObject();
        }
        finally
        {
            NativeMethods.vetcare_free_string(replyPtr);
        }
    }

    private static JsonNode? ValueOf(JsonObject reply) =>
        reply["ok"]?.GetValue<bool>() == true ? reply["value"] : null;

    private static string ErrorOf(JsonObject reply) =>
        reply["error"]?.GetValue<string>() ?? "core call failed";

    public JsonObject? LoadClinic() =>
        ValueOf(Call("loadClinic"))?.AsObject()?["document"]?.AsObject();

    public void SaveClinic(JsonObject document)
    {
        var reply = Call("saveClinic", new JsonObject { ["document"] = document.DeepClone() });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
    }

    public JsonObject? LoadPharmacy() =>
        ValueOf(Call("loadPharmacy"))?.AsObject()?["document"]?.AsObject();

    public void SavePharmacy(JsonObject document)
    {
        var reply = Call("savePharmacy", new JsonObject { ["document"] = document.DeepClone() });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
    }

    public JsonObject NewClinicDocument(string id, string name, string timezone) =>
        ValueOf(Call("newClinicDocument", new JsonObject
        {
            ["id"] = id, ["name"] = name, ["timezone"] = timezone,
        }))?.AsObject() ?? new JsonObject();

    public JsonObject NewPharmacyDocument(string id, string name, string timezone) =>
        ValueOf(Call("newPharmacyDocument", new JsonObject
        {
            ["id"] = id, ["name"] = name, ["timezone"] = timezone,
        }))?.AsObject() ?? new JsonObject();

    public string NextMrn(JsonObject document, int year) =>
        ValueOf(Call("nextMrn", new JsonObject
        {
            ["document"] = document.DeepClone(), ["year"] = year,
        }))?.GetValue<string>() ?? $"PT-{year}-0001";

    public bool HasClash(JsonObject document, string vetName, string startsAt, int durationMin, string? excludeId = null)
    {
        var payload = new JsonObject
        {
            ["document"] = document.DeepClone(),
            ["vetName"] = vetName,
            ["startsAt"] = startsAt,
            ["durationMin"] = durationMin,
        };
        if (excludeId is not null) payload["excludeId"] = excludeId;
        var reply = Call("hasClash", payload);
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.GetValue<bool>() ?? false;
    }

    public double BatchQuantity(JsonObject pharmacy, string batchId) =>
        ValueOf(Call("batchQuantity", new JsonObject
        {
            ["document"] = pharmacy.DeepClone(), ["batchId"] = batchId,
        }))?.GetValue<double>() ?? 0.0;

    public JsonArray AllocateFefo(JsonObject pharmacy, string productId, double quantity)
    {
        var reply = Call("allocateFefo", new JsonObject
        {
            ["document"] = pharmacy.DeepClone(),
            ["productId"] = productId,
            ["quantity"] = quantity,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsArray() ?? new JsonArray();
    }

    public JsonObject DatabaseStatus() =>
        ValueOf(Call("databaseStatus"))?.AsObject() ?? new JsonObject();

    public JsonObject BackupCreate(JsonObject document, string path)
    {
        var reply = Call("backupCreate", new JsonObject
        {
            ["document"] = document.DeepClone(), ["path"] = path,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public JsonObject BackupRestore(string path)
    {
        var reply = Call("backupRestore", new JsonObject { ["path"] = path });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public bool CanTransition(string from, string to)
    {
        var reply = Call("canTransition", new JsonObject { ["from"] = from, ["to"] = to });
        return reply["ok"]?.GetValue<bool>() == true && (reply["value"]?.GetValue<bool>() ?? false);
    }

    public JsonObject SyncCall(string method, JsonObject payload)
    {
        var reply = Call(method, payload);
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    /// CSV import via the core importer: returns {document, report}.
    public JsonObject ImportCsv(JsonObject document, string text, string source)
    {
        var reply = Call("importCsv", new JsonObject
        {
            ["document"] = document.DeepClone(),
            ["text"] = text,
            ["source"] = source,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public void Dispose()
    {
        if (_handle != IntPtr.Zero)
        {
            NativeMethods.vetcare_engine_close(_handle);
            _handle = IntPtr.Zero;
        }
    }
}
