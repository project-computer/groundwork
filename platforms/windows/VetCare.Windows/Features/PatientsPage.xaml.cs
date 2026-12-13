using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.Storage.Streams;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class PatientsPage : Page
{
    private static readonly string[] SpeciesOptions = ["Dog", "Cat", "Rabbit", "Bird", "Other"];
    private static readonly string[] SexOptions =
        ["Male", "Female", "Male (neutered)", "Female (spayed)", "Unknown"];

    private Store _store = null!;
    private readonly List<JsonObject> _patientRows = [];
    private readonly List<JsonObject> _attachmentRows = [];
    private string? _selectedPatientId;
    private Window? _previewWindow;

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        PageTitle.Text = ResourceLoader.GetForCurrentView().GetString("nav_patients");
        _store = (Store)e.Parameter;
        RefreshList();
    }

    private void Search_TextChanged(object sender, TextChangedEventArgs e) => RefreshList();

    private void RefreshList()
    {
        var query = Search.Text.Trim();
        var items = new List<string>();
        _patientRows.Clear();
        foreach (var node in Store.Records(_store.Clinic, "patients"))
        {
            var patient = node!.AsObject();
            var name = Store.Str(patient, "name");
            var mrn = Store.Str(patient, "mrn");
            if (query.Length > 0
                && !name.Contains(query, StringComparison.OrdinalIgnoreCase)
                && !mrn.Contains(query, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            var owner = "";
            foreach (var ownerNode in Store.Records(_store.Clinic, "owners"))
            {
                var candidate = ownerNode!.AsObject();
                if (Store.Str(candidate, "id") == Store.Str(patient, "ownerId"))
                {
                    owner = Store.Str(candidate, "name");
                }
            }
            _patientRows.Add(patient);
            items.Add($"{name} · {mrn} · {Store.Str(patient, "species")} {Store.Str(patient, "breed")} · {owner}");
        }
        PatientList.ItemsSource = items;
    }

    private void Register_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(PatientName.Text) || string.IsNullOrWhiteSpace(OwnerName.Text) || string.IsNullOrWhiteSpace(OwnerPhone.Text))
        {
            _store.SetStatus("⚠ Patient name, owner name and owner phone are required.");
            return;
        }
        var action = new JsonObject
        {
            ["type"] = "patient.register",
            ["ownerName"] = OwnerName.Text.Trim(),
            ["ownerPhone"] = OwnerPhone.Text.Trim(),
            ["year"] = DateTime.Now.Year,
            ["patient"] = new JsonObject
            {
                ["name"] = PatientName.Text.Trim(),
                ["species"] = SpeciesOptions[Math.Max(0, Species.SelectedIndex)],
                ["breed"] = Breed.Text.Trim(),
                ["sex"] = SexOptions[Math.Max(0, Sex.SelectedIndex)],
                ["birthDate"] = BirthDate.Text.Trim(),
            },
        };
        try
        {
            var result = _store.ApplyClinicAction(action);
            _store.SetStatus($"Registered with MRN {result["mrn"]?.GetValue<string>() ?? ""}.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private void PatientList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        var index = PatientList.SelectedIndex;
        if (index < 0 || index >= _patientRows.Count)
        {
            return;
        }
        _selectedPatientId = Store.Str(_patientRows[index], "id");
        FillDetail();
    }

    private JsonObject? SelectedPatient()
    {
        if (_selectedPatientId is null)
        {
            return null;
        }
        foreach (var node in Store.Records(_store.Clinic, "patients"))
        {
            var patient = node!.AsObject();
            if (Store.Str(patient, "id") == _selectedPatientId)
            {
                return patient;
            }
        }
        return null;
    }

    private void FillDetail()
    {
        var patient = SelectedPatient();
        if (patient is null)
        {
            DetailText.Text = "Select a patient to see their record.";
            AttachmentList.ItemsSource = new List<string>();
            return;
        }
        var owner = new JsonObject();
        foreach (var node in Store.Records(_store.Clinic, "owners"))
        {
            var candidate = node!.AsObject();
            if (Store.Str(candidate, "id") == Store.Str(patient, "ownerId"))
            {
                owner = candidate;
            }
        }
        var visitCount = 0;
        foreach (var node in Store.Records(_store.Clinic, "visits"))
        {
            if (Store.Str(node!.AsObject(), "patientId") == _selectedPatientId) visitCount++;
        }
        DetailText.Text =
            $"{Store.Str(patient, "name")} · {Store.Str(patient, "mrn")} · {Store.Str(patient, "species")} {Store.Str(patient, "breed")}\n" +
            $"Sex {Store.Str(patient, "sex")} · Born {Store.Str(patient, "birthDate")} · Weight {Store.Str(patient, "weightKg")} · Chip {Store.Str(patient, "microchip")}\n" +
            $"Owner: {Store.Str(owner, "name")} · {Store.Str(owner, "phone")} · {Store.Str(owner, "email")}\n" +
            $"Visits: {visitCount}";
        _attachmentRows.Clear();
        var labels = new List<string>();
        foreach (var node in Store.Records(_store.Clinic, "attachments"))
        {
            var attachment = node!.AsObject();
            if (Store.Str(attachment, "patientId") != _selectedPatientId)
            {
                continue;
            }
            _attachmentRows.Add(attachment);
            labels.Add($"{Store.Str(attachment, "caption")} · {Store.Str(attachment, "kind")} · {attachment["bytes"]?.GetValue<long>() ?? 0} bytes");
        }
        AttachmentList.ItemsSource = labels;
    }

    private void Attach_Click(object sender, RoutedEventArgs e)
    {
        var patient = SelectedPatient();
        if (patient is null)
        {
            _store.SetStatus("⚠ Select a patient profile first.");
            return;
        }
        var path = AttachPath.Text.Trim();
        byte[] bytes;
        try
        {
            bytes = File.ReadAllBytes(path);
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
            return;
        }
        var extension = Path.GetExtension(path).TrimStart('.').ToLowerInvariant();
        var (mime, kind) = extension switch
        {
            "jpg" or "jpeg" => ("image/jpeg", "photo"),
            "png" => ("image/png", "photo"),
            "webp" => ("image/webp", "photo"),
            "gif" => ("image/gif", "photo"),
            "pdf" => ("application/pdf", "document"),
            _ => ("application/octet-stream", "document"),
        };
        var attachmentId = Store.NewId();
        var dataUrl = $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
        var reply = _store.Engine.Call("savePhoto", new JsonObject
        {
            ["id"] = attachmentId,
            ["dataUrl"] = dataUrl,
        });
        if (reply["ok"]?.GetValue<bool>() != true)
        {
            _store.SetStatus($"⚠ {reply["error"]?.GetValue<string>() ?? "attach failed"}");
            return;
        }
        var record = new JsonObject
        {
            ["id"] = attachmentId,
            ["patientId"] = Store.Str(patient, "id"),
            ["kind"] = kind,
            ["caption"] = Path.GetFileName(path),
            ["mime"] = mime,
            ["bytes"] = bytes.LongLength,
            ["storage"] = "local-file",
            ["storageKey"] = reply["value"]?.GetValue<string>() ?? "",
            ["contentHash"] = "",
            ["createdAt"] = Store.NowIso(),
        };
        try
        {
            _store.ApplyClinicAction(new JsonObject
            {
                ["type"] = "attachment.add",
                ["attachment"] = record,
            });
            _store.SetStatus("File attached.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        FillDetail();
    }

    private void DeleteAttachment_Click(object sender, RoutedEventArgs e)
    {
        var index = AttachmentList.SelectedIndex;
        if (index < 0 || index >= _attachmentRows.Count)
        {
            _store.SetStatus("⚠ Select an attachment first.");
            return;
        }
        var attachment = _attachmentRows[index];
        var key = Store.Str(attachment, "storageKey");
        if (key.Length > 0)
        {
            _store.Engine.Call("deletePhoto", new JsonObject { ["key"] = key });
        }
        _store.Engine.Call("deletePhoto", new JsonObject { ["key"] = Store.Str(attachment, "id") });
        try
        {
            _store.ApplyClinicAction(new JsonObject
            {
                ["type"] = "attachment.remove",
                ["attachmentId"] = Store.Str(attachment, "id"),
            });
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
            return;
        }
        FillDetail();
    }

    private void StartVisit_Click(object sender, RoutedEventArgs e)
    {
        var patient = SelectedPatient();
        if (patient is null)
        {
            _store.SetStatus("⚠ Select a patient profile first.");
            return;
        }
        var action = new JsonObject
        {
            ["type"] = "visit.start",
            ["patientId"] = Store.Str(patient, "id"),
        };
        try
        {
            var result = _store.ApplyClinicAction(action);
            var visitId = result["visitId"]?.GetValue<string>() ?? "";
            _store.SetStatus("Visit started — fill the encounter under Visits.");
            _store.RequestVisit(visitId);
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }

    private async void ViewAttachment_Click(object sender, RoutedEventArgs e)
    {
        var index = AttachmentList.SelectedIndex;
        if (index < 0 || index >= _attachmentRows.Count)
        {
            _store.SetStatus("⚠ Select an attachment first.");
            return;
        }
        var attachment = _attachmentRows[index];
        if (Store.Str(attachment, "kind") != "photo")
        {
            _store.SetStatus("⚠ Only photos can be viewed here.");
            return;
        }
        try
        {
            var key = Store.Str(attachment, "storageKey");
            if (key.Length == 0) key = Store.Str(attachment, "id");
            var reply = _store.Engine.Call("loadPhoto", new JsonObject { ["key"] = key });
            if (reply["ok"]?.GetValue<bool>() != true)
            {
                throw new InvalidOperationException(reply["error"]?.GetValue<string>() ?? "photo load failed");
            }
            var dataUrl = reply["value"]?.GetValue<string>() ?? "";
            var encoded = dataUrl[(dataUrl.IndexOf(',') + 1)..];
            var bytes = Convert.FromBase64String(encoded);
            using var stream = new MemoryStream(bytes);
            var bitmap = new BitmapImage();
            await bitmap.SetSourceAsync(stream.AsRandomAccessStream());
            var window = new Window
            {
                Title = Store.Str(attachment, "caption"),
                Content = new Image
                {
                    Source = bitmap,
                    Stretch = Microsoft.UI.Xaml.Media.Stretch.Uniform,
                },
            };
            window.Activate();
            _previewWindow = window;
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
    }
}
