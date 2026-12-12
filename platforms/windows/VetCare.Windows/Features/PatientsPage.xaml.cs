using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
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

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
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
        if (string.IsNullOrWhiteSpace(PatientName.Text) || string.IsNullOrWhiteSpace(OwnerPhone.Text))
        {
            _store.SetStatus("⚠ Patient name and owner phone are required.");
            return;
        }
        var doc = _store.Clinic;
        var owners = Store.Records(doc, "owners");
        string? ownerId = null;
        foreach (var node in owners)
        {
            var owner = node!.AsObject();
            if (Store.Str(owner, "phone") == OwnerPhone.Text.Trim())
            {
                ownerId = Store.Str(owner, "id");
            }
        }
        if (ownerId is null)
        {
            ownerId = Store.NewId();
            owners.Add(new JsonObject
            {
                ["id"] = ownerId,
                ["name"] = OwnerName.Text.Trim(),
                ["phone"] = OwnerPhone.Text.Trim(),
                ["version"] = 1,
            });
            Store.SetRecords(doc, "owners", owners);
            Store.AddAudit(doc, "owner.create", "Owner", ownerId, $"Owner {OwnerName.Text.Trim()}");
        }
        var year = DateTime.Now.Year;
        var mrn = _store.Engine.NextMrn(doc, year);
        var patientId = Store.NewId();
        var patients = Store.Records(doc, "patients");
        patients.Add(new JsonObject
        {
            ["id"] = patientId,
            ["ownerId"] = ownerId,
            ["mrn"] = mrn,
            ["name"] = PatientName.Text.Trim(),
            ["species"] = SpeciesOptions[Math.Max(0, Species.SelectedIndex)],
            ["breed"] = Breed.Text.Trim(),
            ["sex"] = SexOptions[Math.Max(0, Sex.SelectedIndex)],
            ["birthDate"] = BirthDate.Text.Trim(),
            ["allergies"] = new JsonArray(),
            ["medicalAlerts"] = new JsonArray(),
            ["version"] = 1,
        });
        Store.SetRecords(doc, "patients", patients);
        Store.AddAudit(doc, "patient.create", "Patient", patientId, $"Registered patient {mrn}");
        _store.SaveClinic();
        _store.SetStatus($"Registered with MRN {mrn}.");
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
        var doc = _store.Clinic;
        var attachments = Store.Records(doc, "attachments");
        attachments.Add(new JsonObject
        {
            ["id"] = attachmentId,
            ["patientId"] = Store.Str(patient, "id"),
            ["kind"] = kind,
            ["caption"] = Path.GetFileName(path),
            ["mime"] = mime,
            ["bytes"] = bytes.LongLength,
            ["storage"] = "local-file",
            ["storageKey"] = reply["value"]?.GetValue<string>() ?? "",
            ["createdAt"] = Store.NowIso(),
        });
        Store.SetRecords(doc, "attachments", attachments);
        Store.AddAudit(doc, "attachment.add", "Attachment", attachmentId, "Attached a file");
        _store.SaveClinic();
        _store.SetStatus("File attached.");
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
        var doc = _store.Clinic;
        var attachments = Store.Records(doc, "attachments");
        for (var i = attachments.Count - 1; i >= 0; i--)
        {
            if (Store.Str(attachments[i]!.AsObject(), "id") == Store.Str(attachment, "id"))
            {
                attachments.RemoveAt(i);
            }
        }
        Store.SetRecords(doc, "attachments", attachments);
        Store.AddAudit(doc, "attachment.remove", "Attachment", Store.Str(attachment, "id"), "Removed attachment");
        _store.SaveClinic();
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
        var doc = _store.Clinic;
        var visitId = Store.NewId();
        var visits = Store.Records(doc, "visits");
        visits.Add(Store.BlankVisit(visitId, Store.Str(patient, "id"), Store.NowIso()));
        Store.SetRecords(doc, "visits", visits);
        Store.AddAudit(doc, "visit.start", "Visit", visitId, "Started visit");
        _store.PendingVisitId = visitId;
        _store.SaveClinic();
        _store.SetStatus("Visit started — fill the encounter under Visits.");
        _store.VisitRequested?.Invoke(visitId);
    }
}
