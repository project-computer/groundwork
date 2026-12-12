using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using System.Text.Json.Nodes;
using Microsoft.UI.Xaml.Navigation;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class SettingsPage : Page
{
    private Store _store = null!;
    private long _syncBaseVersion;
    private readonly List<JsonObject> _snapshots = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        _store = (Store)e.Parameter;
        RefreshFields();
    }

    private void RefreshFields()
    {
        var clinic = _store.Clinic["clinic"]?.AsObject();
        ClinicName.Text = clinic is null ? "" : Store.Str(clinic, "name");
        ClinicAddress.Text = clinic is null ? "" : Store.Str(clinic, "address");
        ClinicPhone.Text = clinic is null ? "" : Store.Str(clinic, "phone");
        ClinicEmail.Text = clinic is null ? "" : Store.Str(clinic, "email");
        var pharmacy = _store.Pharmacy["pharmacy"]?.AsObject();
        PharmacyName.Text = pharmacy is null ? "" : Store.Str(pharmacy, "name");
        BackupPath.Text = Path.Combine(_store.DataDirectory, "vetcare-backup.zip");
        var status = _store.Engine.DatabaseStatus();
        var healthy = status["ok"]?.GetValue<bool>() ?? false;
        DataStatus.Text = $"Database {(healthy ? "healthy" : "needs attention")} · " +
            $"{Store.Records(_store.Clinic, "patients").Count} patients · " +
            $"{Store.Records(_store.Clinic, "visits").Count} visits";
        LoadSnapshots();
        var syncFile = Path.Combine(_store.DataDirectory, "sync-state.json");
        try
        {
            if (File.Exists(syncFile))
            {
                var saved = JsonNode.Parse(File.ReadAllText(syncFile))?.AsObject() ?? new JsonObject();
                SyncUrl.Text = saved["baseUrl"]?.GetValue<string>() ?? "";
                SyncToken.Text = saved["token"]?.GetValue<string>() ?? "";
                SyncClinicId.Text = saved["clinicId"]?.GetValue<string>() ?? "";
                SyncDeviceId.Text = saved["deviceId"]?.GetValue<string>() ?? "";
                SyncDeviceName.Text = saved["deviceName"]?.GetValue<string>() ?? "Front desk";
                _syncBaseVersion = saved["baseVersion"]?.GetValue<long>() ?? 0;
            }
            if (string.IsNullOrWhiteSpace(SyncClinicId.Text))
            {
                SyncClinicId.Text = _store.Clinic["clinic"]?["id"]?.GetValue<string>() ?? "";
            }
            if (string.IsNullOrWhiteSpace(SyncDeviceId.Text))
            {
                SyncDeviceId.Text = Store.NewId();
            }
            if (string.IsNullOrWhiteSpace(SyncDeviceName.Text))
            {
                SyncDeviceName.Text = "Front desk";
            }
        }
        catch
        {
            // Fresh sync defaults; saving writes the file.
        }
    }

    private void Save_Click(object sender, RoutedEventArgs e)
    {
        var clinic = _store.Clinic["clinic"]?.AsObject() ?? new System.Text.Json.Nodes.JsonObject();
        clinic["name"] = ClinicName.Text.Trim();
        clinic["address"] = ClinicAddress.Text.Trim();
        clinic["phone"] = ClinicPhone.Text.Trim();
        clinic["email"] = ClinicEmail.Text.Trim();
        clinic["setupComplete"] = true;
        _store.Clinic["clinic"] = clinic;
        var pharmacy = _store.Pharmacy["pharmacy"]?.AsObject() ?? new System.Text.Json.Nodes.JsonObject();
        pharmacy["name"] = PharmacyName.Text.Trim();
        pharmacy["setupComplete"] = true;
        _store.Pharmacy["pharmacy"] = pharmacy;
        Store.AddAudit(_store.Clinic, "clinic.update", "Clinic", "clinic", "Updated clinic profile");
        _store.SaveClinic();
        _store.SavePharmacy();
        _store.SetStatus("Settings saved.");
    }

    private void BackupCreate_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            _store.Engine.BackupCreate(_store.Clinic, BackupPath.Text.Trim());
            _store.SetStatus($"Backup written to {BackupPath.Text.Trim()}.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private void BackupRestore_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            _store.Engine.BackupRestore(BackupPath.Text.Trim());
            _store.Reload();
            RefreshFields();
            _store.SetStatus("Backup restored.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private void Export_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var target = BackupPath.Text.Trim();
            var jsonPath = Path.ChangeExtension(target, "json");
            File.WriteAllText(jsonPath, _store.Clinic.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
            _store.SetStatus($"Records exported to {jsonPath}.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private JsonObject SyncConfig() => new()
    {
        ["baseUrl"] = SyncUrl.Text.Trim(),
        ["token"] = SyncToken.Text.Trim(),
        ["clinicId"] = SyncClinicId.Text.Trim(),
        ["deviceId"] = SyncDeviceId.Text.Trim(),
        ["deviceName"] = SyncDeviceName.Text.Trim(),
    };

    private void PersistSync()
    {
        try
        {
            var saved = SyncConfig();
            saved["baseVersion"] = _syncBaseVersion;
            File.WriteAllText(
                Path.Combine(_store.DataDirectory, "sync-state.json"),
                saved.ToJsonString());
        }
        catch
        {
            // Surfaced by the next sync attempt.
        }
    }

    private void SyncSave_Click(object sender, RoutedEventArgs e)
    {
        PersistSync();
        _store.SetStatus("Sync settings saved on this device.");
    }

    private async void SyncRegister_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            _ = await Task.Run(() => _store.Engine.SyncCall(
                "syncRegisterDevice", new JsonObject { ["config"] = SyncConfig() }));
            _store.SetStatus("Device registered.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void SyncPush_Click(object sender, RoutedEventArgs e)
    {
        var payload = new JsonObject
        {
            ["config"] = SyncConfig(),
            ["baseVersion"] = _syncBaseVersion,
            ["requestId"] = Store.NewId(),
            ["document"] = _store.Clinic.DeepClone(),
        };
        try
        {
            var value = await Task.Run(() => _store.Engine.SyncCall("syncPush", payload));
            _syncBaseVersion = value["version"]?.GetValue<long>() ?? _syncBaseVersion;
            PersistSync();
            _store.SetStatus("Pushed to the sync server.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void SyncPull_Click(object sender, RoutedEventArgs e)
    {
        var payload = new JsonObject
        {
            ["config"] = SyncConfig(),
            ["since"] = 0,
        };
        try
        {
            var value = await Task.Run(() => _store.Engine.SyncCall("syncPull", payload));
            var document = value["document"]?.AsObject();
            if (document is null)
            {
                _store.SetStatus("⚠ The server reply carries no document.");
                return;
            }
            _syncBaseVersion = value["version"]?.GetValue<long>() ?? _syncBaseVersion;
            PersistSync();
            _store.Engine.SaveClinic(document);
            _store.Reload();
            _store.SetStatus("Server copy applied.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void Import_Click(object sender, RoutedEventArgs e)
    {
        var path = ImportPath.Text.Trim();
        try
        {
            var value = await Task.Run(() =>
            {
                var text = File.ReadAllText(path);
                var source = Path.GetFileName(path);
                return _store.Engine.ImportCsv(
                    _store.Clinic, text, string.IsNullOrWhiteSpace(source) ? "a spreadsheet" : source);
            });
            var document = value["document"]?.AsObject();
            if (document is null)
            {
                _store.SetStatus("⚠ Import produced no document.");
                return;
            }
            _store.Engine.SaveClinic(document);
            _store.Reload();
            var report = value["report"]?.AsObject() ?? new JsonObject();
            _store.SetStatus(
                $"Imported {report["patientsAdded"]?.GetValue<int>() ?? 0} patients " +
                $"({report["patientsSkipped"]?.GetValue<int>() ?? 0} skipped), " +
                $"{report["visitsAdded"]?.GetValue<int>() ?? 0} visits; " +
                $"{report["ownersAdded"]?.GetValue<int>() ?? 0} owners added.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private void LoadSnapshots()
    {
        _snapshots.Clear();
        try
        {
            foreach (var node in _store.Engine.SnapshotsList())
            {
                _snapshots.Add(node!.AsObject());
            }
        }
        catch
        {
            // No snapshots directory yet — the list simply stays empty.
        }
        SnapshotList.ItemsSource = _snapshots.Select(snapshot =>
            $"{Store.Str(snapshot, "file")} · {snapshot["manifest"]?["createdAt"]?.GetValue<string>() ?? ""}").ToList();
    }

    private void RefreshSnapshots_Click(object sender, RoutedEventArgs e)
    {
        LoadSnapshots();
    }

    private void RestoreSnapshot_Click(object sender, RoutedEventArgs e)
    {
        var index = SnapshotList.SelectedIndex;
        if (index < 0 || index >= _snapshots.Count)
        {
            _store.SetStatus("⚠ Select a snapshot first.");
            return;
        }
        var path = Store.Str(_snapshots[index], "path");
        try
        {
            _store.Engine.BackupRestore(path);
            _store.Reload();
            RefreshFields();
            _store.SetStatus("Snapshot restored.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }
}
