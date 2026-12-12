using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace VetCare.Windows.Core;

/// P/Invoke surface of the shared Rust core (`core/vetcare-ffi.dll`).
/// Strings cross as UTF-8; every returned `char*` is released with
/// `vetcare_free_string`. Mirrors the Android JNI bridge and the Swift
/// wrapper: one generic `call(method, payloadJson)`.
internal static partial class NativeMethods
{
    [DllImport("vetcare_ffi.dll", CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr vetcare_version();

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

    // Keep in step with core/vetcare-ffi VERSION (the version handshake).
    private const string ExpectedVersion = "0.3.0";

    public Engine(string dataDirectory)
    {
        var coreVersion = Marshal.PtrToStringUTF8(NativeMethods.vetcare_version()) ?? "";
        if (coreVersion != ExpectedVersion)
        {
            throw new InvalidOperationException(
                $"core version mismatch: expected {ExpectedVersion}, got {coreVersion} — update the app");
        }
        Directory.CreateDirectory(dataDirectory);
        _handle = NativeMethods.vetcare_engine_open(dataDirectory);
        if (_handle == IntPtr.Zero)
        {
            throw new InvalidOperationException("failed to open the VetCare store");
        }
    }

    public JsonObject Call(string method, JsonObject? payload = null)
    {
        ObjectDisposedException.ThrowIf(_handle == IntPtr.Zero, this);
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

    /// Null only when no clinic has been created yet; a failed load throws.
    public JsonObject? LoadClinic()
    {
        var reply = Call("loadClinic");
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        var value = reply["value"]?.AsObject();
        if (value is null || value["document"] is null
            || value["document"]!.GetValueKind() == JsonValueKind.Null)
        {
            return null;
        }
        return value["document"]?.AsObject();
    }

    public JsonObject? LoadPharmacy()
    {
        var reply = Call("loadPharmacy");
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        var value = reply["value"]?.AsObject();
        if (value is null || value["document"] is null
            || value["document"]!.GetValueKind() == JsonValueKind.Null)
        {
            return null;
        }
        return value["document"]?.AsObject();
    }

    public JsonObject NewClinicDocument(string id, string name, string timezone)
    {
        var reply = Call("newClinicDocument", new JsonObject
        {
            ["id"] = id, ["name"] = name, ["timezone"] = timezone,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public JsonObject NewPharmacyDocument(string id, string name, string timezone)
    {
        var reply = Call("newPharmacyDocument", new JsonObject
        {
            ["id"] = id, ["name"] = name, ["timezone"] = timezone,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public string NextMrn(JsonObject document, int year)
    {
        var reply = Call("nextMrn", new JsonObject
        {
            ["document"] = document.DeepClone(), ["year"] = year,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.GetValue<string>()
            ?? throw new InvalidOperationException("core returned no MRN");
    }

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

    public double BatchQuantity(JsonObject pharmacy, string batchId)
    {
        var reply = Call("batchQuantity", new JsonObject
        {
            ["document"] = pharmacy.DeepClone(), ["batchId"] = batchId,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.GetValue<double>() ?? 0.0;
    }

    /// Applies a clinic action in the core and returns `{document, result}`
    /// (the core has already saved; callers adopt the returned document).
    public JsonObject ApplyClinicAction(JsonObject action)
    {
        var reply = Call("applyClinicAction", new JsonObject { ["action"] = action });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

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

    /// Applies a pharmacy action in the core and returns `{document, result}`.
    public JsonObject ApplyPharmacyAction(JsonObject action)
    {
        var reply = Call("applyPharmacyAction", new JsonObject { ["action"] = action });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public JsonArray SnapshotsList()
    {
        var reply = Call("snapshots");
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsArray() ?? new JsonArray();
    }

    public JsonObject ParseCsv(string text)
    {
        var reply = Call("parseCsv", new JsonObject { ["text"] = text });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public void SyncConfigure(JsonObject config)
    {
        var reply = Call("syncConfigure", new JsonObject { ["config"] = config });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
    }

    public JsonObject SyncRegister()
    {
        var reply = Call("syncRegister");
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public JsonObject SyncPush()
    {
        var reply = Call("syncPush");
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(ErrorOf(reply));
        }
        return reply["value"]?.AsObject() ?? new JsonObject();
    }

    public JsonObject SyncPull(bool force = false)
    {
        var reply = Call("syncPull", new JsonObject { ["force"] = force });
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
