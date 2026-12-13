using System.Text;
using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class VisitsPage : Page
{
    private Store _store = null!;
    private readonly List<string> _visitIds = [];
    private string? _currentVisitId;
    private readonly List<JsonObject> _diagnoses = [];
    private readonly List<JsonObject> _treatments = [];
    private readonly List<JsonObject> _prescriptions = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        PageTitle.Text = ResourceLoader.GetForCurrentView().GetString("nav_visits");
        _store = (Store)e.Parameter;
        RefreshList();
        if (_store.PendingVisitId is { } pendingId)
        {
            _store.PendingVisitId = null;
            foreach (var node in Store.Records(_store.Clinic, "visits"))
            {
                var visit = node!.AsObject();
                if (Store.Str(visit, "id") == pendingId)
                {
                    OpenVisit(visit);
                }
            }
        }
    }

    private void OpenVisit(JsonObject visit)
    {
        _currentVisitId = Store.Str(visit, "id");
        Cc.Text = Store.Str(visit, "cc");
        Hx.Text = Store.Str(visit, "hx");
        var pe = visit["pe"]?.AsObject() ?? new JsonObject();
        PeWeight.Text = Store.Str(pe, "weightKg");
        PeTemp.Text = Store.Str(pe, "tempC");
        PeHeartRate.Text = Store.Str(pe, "heartRate");
        PeRespRate.Text = Store.Str(pe, "respRate");
        PeNotes.Text = Store.Str(pe, "notes");
        var assessment = visit["assessment"]?.AsObject() ?? new JsonObject();
        AssessmentNotes.Text = Store.Str(assessment, "notes");
        PlanText.Text = visit["plan"]?["text"]?.GetValue<string>() ?? "";
        FollowUpDate.Text = visit["plan"]?["followUpDate"]?.GetValue<string>() ?? "";
        _diagnoses.Clear();
        if (assessment["diagnoses"] is JsonArray diagArray)
        {
            foreach (var node in diagArray) _diagnoses.Add(node!.AsObject());
        }
        _treatments.Clear();
        if (visit["tx"]?["items"] is JsonArray txArray)
        {
            foreach (var node in txArray) _treatments.Add(node!.AsObject());
        }
        _prescriptions.Clear();
        if (visit["rx"]?["items"] is JsonArray rxArray)
        {
            foreach (var node in rxArray) _prescriptions.Add(node!.AsObject());
        }
        RefreshPendingLists();
    }

    private void RefreshPendingLists()
    {
        DiagList.ItemsSource = _diagnoses.Select(d => $"{Store.Str(d, "text")} ({Store.Str(d, "status")})").ToList();
        TxList.ItemsSource = _treatments.Select(t => Store.Str(t, "description")).ToList();
        RxList.ItemsSource = _prescriptions.Select(prescription =>
            $"{Store.Str(prescription, "medication")} {Store.Str(prescription, "dose")} {Store.Str(prescription, "route")}").ToList();
    }

    private void AddDiagnosis_Click(object sender, RoutedEventArgs e)
    {
        if (DiagText.Text.Trim().Length == 0) return;
        _diagnoses.Add(new JsonObject
        {
            ["id"] = Store.NewId(),
            ["text"] = DiagText.Text.Trim(),
            ["status"] = DiagConfirmed.IsChecked == true ? "confirmed" : "provisional",
        });
        DiagText.Text = "";
        RefreshPendingLists();
    }

    private void AddTreatment_Click(object sender, RoutedEventArgs e)
    {
        if (TxText.Text.Trim().Length == 0) return;
        _treatments.Add(new JsonObject
        {
            ["id"] = Store.NewId(),
            ["description"] = TxText.Text.Trim(),
        });
        TxText.Text = "";
        RefreshPendingLists();
    }

    private void AddPrescription_Click(object sender, RoutedEventArgs e)
    {
        if (RxMed.Text.Trim().Length == 0) return;
        _prescriptions.Add(new JsonObject
        {
            ["id"] = Store.NewId(),
            ["medication"] = RxMed.Text.Trim(),
            ["dose"] = RxDose.Text.Trim(),
            ["route"] = RxRoute.Text.Trim(),
            ["frequency"] = "",
            ["duration"] = "",
        });
        RxMed.Text = ""; RxDose.Text = ""; RxRoute.Text = "";
        RefreshPendingLists();
    }

    private void RefreshList()
    {
        _visitIds.Clear();
        var items = new List<string>();
        foreach (var node in Store.Records(_store.Clinic, "visits"))
        {
            var visit = node!.AsObject();
            _visitIds.Add(Store.Str(visit, "id"));
            items.Add($"{Store.PatientName(_store.Clinic, Store.Str(visit, "patientId"))} · {Store.Str(visit, "openedAt")} — {Store.Str(visit, "cc")}");
        }
        VisitList.ItemsSource = items;
    }

    private void VisitList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        var index = VisitList.SelectedIndex;
        if (index < 0 || index >= _visitIds.Count)
        {
            return;
        }
        foreach (var node in Store.Records(_store.Clinic, "visits"))
        {
            var visit = node!.AsObject();
            if (Store.Str(visit, "id") != _visitIds[index])
            {
                continue;
            }
            OpenVisit(visit);
        }
    }

    private void Start_Click(object sender, RoutedEventArgs e)
    {
        var patient = Store.FindPatient(_store.Clinic, PatientQuery.Text);
        if (patient is null)
        {
            _store.SetStatus("⚠ No patient matches that MRN or name.");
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
            foreach (var node in Store.Records(_store.Clinic, "visits"))
            {
                var visit = node!.AsObject();
                if (Store.Str(visit, "id") == visitId)
                {
                    OpenVisit(visit);
                }
            }
            _store.SetStatus("Visit started — fill the encounter below and Save.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private void Save_Click(object sender, RoutedEventArgs e)
    {
        if (_currentVisitId is null)
        {
            _store.SetStatus("⚠ Start or open a visit first.");
            return;
        }
        var diagArray = new JsonArray();
        foreach (var diagnosis in _diagnoses) diagArray.Add(diagnosis.DeepClone());
        var txArray = new JsonArray();
        foreach (var treatment in _treatments) txArray.Add(treatment.DeepClone());
        var rxArray = new JsonArray();
        foreach (var prescription in _prescriptions) rxArray.Add(prescription.DeepClone());
        var action = new JsonObject
        {
            ["type"] = "visit.update",
            ["visitId"] = _currentVisitId,
            ["patch"] = new JsonObject
            {
                ["cc"] = Cc.Text,
                ["hx"] = Hx.Text,
                ["pe"] = new JsonObject
                {
                    ["weightKg"] = PeWeight.Text,
                    ["tempC"] = PeTemp.Text,
                    ["heartRate"] = PeHeartRate.Text,
                    ["respRate"] = PeRespRate.Text,
                    ["notes"] = PeNotes.Text,
                },
                ["assessment"] = new JsonObject
                {
                    ["notes"] = AssessmentNotes.Text,
                    ["diagnoses"] = diagArray,
                },
                ["tx"] = new JsonObject { ["items"] = txArray },
                ["rx"] = new JsonObject { ["items"] = rxArray },
                ["plan"] = string.IsNullOrWhiteSpace(FollowUpDate.Text)
                    ? new JsonObject { ["text"] = PlanText.Text }
                    : new JsonObject { ["text"] = PlanText.Text, ["followUpDate"] = FollowUpDate.Text.Trim() },
            },
        };
        try
        {
            _store.ApplyClinicAction(action);
            _store.SetStatus("Encounter saved.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private static string Dash(string value) => value.Trim().Length == 0 ? "—" : value.Trim();

    private async void Review_Click(object sender, RoutedEventArgs e)
    {
        if (_currentVisitId is null)
        {
            _store.SetStatus("⚠ Start or open a visit first.");
            return;
        }
        JsonObject? visit = null;
        foreach (var node in Store.Records(_store.Clinic, "visits"))
        {
            var candidate = node!.AsObject();
            if (Store.Str(candidate, "id") == _currentVisitId)
            {
                visit = candidate;
                break;
            }
        }
        if (visit is null)
        {
            _store.SetStatus("⚠ This visit no longer exists.");
            return;
        }
        var patientId = Store.Str(visit, "patientId");
        var patientName = Store.PatientName(_store.Clinic, patientId);
        var mrn = "";
        foreach (var node in Store.Records(_store.Clinic, "patients"))
        {
            var patient = node!.AsObject();
            if (Store.Str(patient, "id") == patientId)
            {
                mrn = Store.Str(patient, "mrn");
                break;
            }
        }
        var patientLabel = patientName.Length > 0 ? patientName : "Unknown patient";
        if (mrn.Length > 0)
        {
            patientLabel += $" · MRN {mrn}";
        }
        var peParts = new List<string>();
        if (PeWeight.Text.Trim().Length > 0)
        {
            peParts.Add($"weight {PeWeight.Text.Trim()} kg");
        }
        if (PeTemp.Text.Trim().Length > 0)
        {
            peParts.Add($"{PeTemp.Text.Trim()} °C");
        }
        if (PeHeartRate.Text.Trim().Length > 0)
        {
            peParts.Add($"HR {PeHeartRate.Text.Trim()}");
        }
        if (PeRespRate.Text.Trim().Length > 0)
        {
            peParts.Add($"RR {PeRespRate.Text.Trim()}");
        }
        if (PeNotes.Text.Trim().Length > 0)
        {
            peParts.Add(PeNotes.Text.Trim());
        }
        var diagParts = new List<string>();
        foreach (var diagnosis in _diagnoses)
        {
            var text = Store.Str(diagnosis, "text");
            if (text.Length > 0)
            {
                diagParts.Add($"{text} ({Store.Str(diagnosis, "status")})");
            }
        }
        var txParts = new List<string>();
        foreach (var treatment in _treatments)
        {
            var description = Store.Str(treatment, "description");
            if (description.Length > 0)
            {
                txParts.Add(description);
            }
        }
        var rxParts = new List<string>();
        foreach (var prescription in _prescriptions)
        {
            var rowParts = new List<string>();
            foreach (var key in new[] { "medication", "dose", "route", "frequency", "duration" })
            {
                var value = Store.Str(prescription, key);
                if (value.Trim().Length > 0)
                {
                    rowParts.Add(value.Trim());
                }
            }
            if (rowParts.Count > 0)
            {
                rxParts.Add(string.Join(" ", rowParts));
            }
        }
        var planText = PlanText.Text.Trim();
        var followUp = visit["plan"]?["followUpDate"]?.GetValue<string>() ?? "";
        if (followUp.Trim().Length > 0)
        {
            planText = planText.Length > 0 ? $"{planText} — follow-up {followUp.Trim()}" : $"follow-up {followUp.Trim()}";
        }
        var builder = new StringBuilder();
        builder.AppendLine($"Patient: {patientLabel}");
        builder.AppendLine($"Opened: {Dash(Store.Str(visit, "openedAt"))}");
        builder.AppendLine($"CC — Chief complaint: {Dash(Cc.Text)}");
        builder.AppendLine($"Hx — History: {Dash(Hx.Text)}");
        builder.AppendLine($"PE — Physical examination: {(peParts.Count == 0 ? "—" : string.Join(" · ", peParts))}");
        builder.AppendLine($"Assessment notes: {Dash(AssessmentNotes.Text)}");
        builder.AppendLine($"Diagnoses: {(diagParts.Count == 0 ? "—" : string.Join(", ", diagParts))}");
        builder.AppendLine($"TX — Treatment: {(txParts.Count == 0 ? "—" : string.Join("; ", txParts))}");
        builder.AppendLine($"RX — Prescription: {(rxParts.Count == 0 ? "—" : string.Join("; ", rxParts))}");
        builder.AppendLine($"Plan: {Dash(planText)}");
        var dialog = new ContentDialog();
        dialog.Title = "Review visit";
        var body = new TextBlock();
        body.Text = builder.ToString();
        body.TextWrapping = TextWrapping.Wrap;
        var scroll = new ScrollViewer();
        scroll.Content = body;
        scroll.MaxHeight = 400;
        dialog.Content = scroll;
        dialog.PrimaryButtonText = "Close";
        dialog.XamlRoot = XamlRoot;
        await dialog.ShowAsync();
    }
}
