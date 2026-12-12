using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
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
        var doc = _store.Clinic;
        var patient = Store.FindPatient(doc, PatientQuery.Text);
        if (patient is null)
        {
            _store.SetStatus("⚠ No patient matches that MRN or name.");
            return;
        }
        var visitId = Store.NewId();
        var visits = Store.Records(doc, "visits");
        visits.Add(Store.BlankVisit(visitId, Store.Str(patient, "id"), Store.NowIso()));
        Store.SetRecords(doc, "visits", visits);
        Store.AddAudit(doc, "visit.start", "Visit", visitId, "Started visit");
        _currentVisitId = visitId;
        Cc.Text = ""; Hx.Text = "";
        PeWeight.Text = ""; PeTemp.Text = ""; PeHeartRate.Text = ""; PeRespRate.Text = "";
        PeNotes.Text = ""; AssessmentNotes.Text = ""; PlanText.Text = "";
        _diagnoses.Clear(); _treatments.Clear(); _prescriptions.Clear();
        RefreshPendingLists();
        _store.SaveClinic();
        _store.SetStatus("Visit started — fill the encounter below and Save.");
        RefreshList();
    }

    private void Save_Click(object sender, RoutedEventArgs e)
    {
        if (_currentVisitId is null)
        {
            _store.SetStatus("⚠ Start or open a visit first.");
            return;
        }
        var doc = _store.Clinic;
        var visits = Store.Records(doc, "visits");
        foreach (var node in visits)
        {
            var visit = node!.AsObject();
            if (Store.Str(visit, "id") != _currentVisitId)
            {
                continue;
            }
            visit["cc"] = Cc.Text;
            visit["hx"] = Hx.Text;
            visit["pe"] = new JsonObject
            {
                ["weightKg"] = PeWeight.Text,
                ["tempC"] = PeTemp.Text,
                ["heartRate"] = PeHeartRate.Text,
                ["respRate"] = PeRespRate.Text,
                ["notes"] = PeNotes.Text,
            };
            var diagArray = new JsonArray();
            foreach (var diagnosis in _diagnoses) diagArray.Add(diagnosis.DeepClone());
            visit["assessment"] = new JsonObject
            {
                ["notes"] = AssessmentNotes.Text,
                ["diagnoses"] = diagArray,
            };
            var txArray = new JsonArray();
            foreach (var treatment in _treatments) txArray.Add(treatment.DeepClone());
            visit["tx"] = new JsonObject { ["items"] = txArray };
            var rxArray = new JsonArray();
            foreach (var prescription in _prescriptions) rxArray.Add(prescription.DeepClone());
            visit["rx"] = new JsonObject { ["items"] = rxArray };
            var plan = visit["plan"]?.AsObject() ?? new JsonObject();
            plan["text"] = PlanText.Text;
            visit["plan"] = plan;
            visit["version"] = (visit["version"]?.GetValue<int>() ?? 1) + 1;
        }
        Store.SetRecords(doc, "visits", visits);
        _store.SaveClinic();
        _store.SetStatus("Encounter saved.");
        RefreshList();
    }
}
