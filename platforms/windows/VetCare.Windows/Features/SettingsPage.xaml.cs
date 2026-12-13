using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using System.Text.Json.Nodes;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class SettingsPage : Page
{
    private Store _store = null!;
    private readonly List<JsonObject> _snapshots = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        PageTitle.Text = ResourceLoader.GetForCurrentView().GetString("nav_settings");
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
        try
        {
            _store.ApplyClinicAction(new JsonObject
            {
                ["type"] = "clinic.update",
                ["patch"] = new JsonObject
                {
                    ["name"] = ClinicName.Text.Trim(),
                    ["address"] = ClinicAddress.Text.Trim(),
                    ["phone"] = ClinicPhone.Text.Trim(),
                    ["email"] = ClinicEmail.Text.Trim(),
                    ["setupComplete"] = true,
                },
            });
            _store.ApplyPharmacyAction(new JsonObject
            {
                ["type"] = "pharmacy.update",
                ["patch"] = new JsonObject
                {
                    ["name"] = PharmacyName.Text.Trim(),
                    ["setupComplete"] = true,
                },
            });
            _store.SetStatus("Settings saved.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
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

    private void SyncSave_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            _store.Engine.SyncConfigure(SyncConfig());
            _store.SetStatus("Sync settings saved on this device.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void SyncRegister_Click(object sender, RoutedEventArgs e)
    {
        var config = SyncConfig();
        try
        {
            await Task.Run(() =>
            {
                _store.Engine.SyncConfigure(config);
                return _store.Engine.SyncRegister();
            });
            _store.SetStatus("Device registered.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void SyncPush_Click(object sender, RoutedEventArgs e)
    {
        var config = SyncConfig();
        try
        {
            _ = await Task.Run(() =>
            {
                _store.Engine.SyncConfigure(config);
                return _store.Engine.SyncPush();
            });
            _store.SetStatus("Pushed to the sync server.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void SyncPull_Click(object sender, RoutedEventArgs e)
    {
        var config = SyncConfig();
        try
        {
            _ = await Task.Run(() =>
            {
                _store.Engine.SyncConfigure(config);
                return _store.Engine.SyncPull(false);
            });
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
            var report = await Task.Run(() =>
            {
                var text = File.ReadAllText(path);
                var source = Path.GetFileName(path);
                var parsed = _store.Engine.ParseCsv(text);
                var rows = parsed["rows"]?.AsArray() ?? new JsonArray();
                var action = new JsonObject
                {
                    ["type"] = "import.apply",
                    ["rows"] = rows.DeepClone(),
                    ["source"] = string.IsNullOrWhiteSpace(source) ? "a spreadsheet" : source,
                    ["year"] = DateTime.Now.Year,
                };
                return _store.ApplyClinicAction(action);
            });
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

    private async void Merge_Click(object sender, RoutedEventArgs e)
    {
        var path = MergePath.Text.Trim();
        if (string.IsNullOrWhiteSpace(path))
        {
            _store.SetStatus("⚠ Enter the VetCare document file (.json) path.");
            return;
        }
        try
        {
            var report = await Task.Run(() =>
            {
                var text = File.ReadAllText(path);
                var document = JsonNode.Parse(text)?.AsObject()
                    ?? throw new InvalidOperationException("That file is not a VetCare clinic document.");
                var action = new JsonObject
                {
                    ["type"] = "import.merge",
                    ["document"] = document.DeepClone(),
                    ["source"] = Path.GetFileName(path),
                    ["year"] = DateTime.Now.Year,
                };
                return _store.ApplyClinicAction(action);
            });
            _store.SetStatus(
                $"Merged {report["patientsAdded"]?.GetValue<int>() ?? 0} patients and " +
                $"{report["visitsAdded"]?.GetValue<int>() ?? 0} visits; " +
                $"{report["recordsKept"]?.GetValue<int>() ?? 0} records already existed and were kept.");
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
