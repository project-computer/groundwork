using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class AppointmentsPage : Page
{
    private Store _store = null!;
    private readonly List<JsonObject> _appointments = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        _store = (Store)e.Parameter;
        RefreshList();
    }

    private void RefreshList()
    {
        _appointments.Clear();
        foreach (var node in Store.Records(_store.Clinic, "appointments"))
        {
            _appointments.Add(node!.AsObject());
        }
        _appointments.Sort((a, b) => string.CompareOrdinal(Store.Str(a, "startsAt"), Store.Str(b, "startsAt")));
        AppointmentList.ItemsSource = _appointments.Select(a =>
            $"{Store.Str(a, "startsAt")} · {Store.PatientName(_store.Clinic, Store.Str(a, "patientId"))} · " +
            $"{Store.Str(a, "status")} · {Store.Str(a, "vetName")} — {Store.Str(a, "reason")}").ToList();
        WaitingText.Text = $"Waiting queue: {_appointments.Count(a => Store.Str(a, "status") == "checked_in")} checked in";
    }

    private void Transition_Click(object sender, RoutedEventArgs e)
    {
        var index = AppointmentList.SelectedIndex;
        if (index < 0 || index >= _appointments.Count)
        {
            _store.SetStatus("⚠ Select an appointment first.");
            return;
        }
        var to = (string)((Button)sender).Tag;
        var appointment = _appointments[index];
        var from = Store.Str(appointment, "status");
        if (!_store.Engine.CanTransition(from, to))
        {
            _store.SetStatus($"⚠ cannot move an appointment from {from} to {to}");
            return;
        }
        appointment["status"] = to;
        appointment["version"] = (appointment["version"]?.GetValue<int>() ?? 1) + 1;
        if (to == "in_consult")
        {
            var visitId = Store.NewId();
            var visit = Store.BlankVisit(visitId, Store.Str(appointment, "patientId"), Store.NowIso());
            visit["appointmentId"] = Store.Str(appointment, "id");
            Store.Records(_store.Clinic, "visits").Add(visit);
            Store.SetRecords(_store.Clinic, "visits", Store.Records(_store.Clinic, "visits"));
            _store.PendingVisitId = visitId;
        }
        Store.AddAudit(_store.Clinic, "appointment.status", "Appointment", Store.Str(appointment, "id"), $"Appointment → {to}");
        _store.SaveClinic();
        _store.SetStatus(to == "in_consult" ? "Visit started — fill the encounter under Visits." : $"Appointment → {to}.");
        if (to == "in_consult")
        {
            _store.VisitRequested?.Invoke(_store.PendingVisitId ?? "");
        }
        RefreshList();
    }

    private void WalkIn_Click(object sender, RoutedEventArgs e)
    {
        var doc = _store.Clinic;
        var patient = Store.FindPatient(doc, WalkPatient.Text);
        if (patient is null)
        {
            _store.SetStatus("⚠ No patient matches that MRN or name.");
            return;
        }
        var appointmentId = Store.NewId();
        var appointments = Store.Records(doc, "appointments");
        appointments.Add(new JsonObject
        {
            ["id"] = appointmentId,
            ["patientId"] = Store.Str(patient, "id"),
            ["startsAt"] = Store.NowIso(),
            ["durationMin"] = 0,
            ["reason"] = WalkReason.Text.Trim(),
            ["vetName"] = "",
            ["status"] = "checked_in",
            ["version"] = 1,
        });
        Store.SetRecords(doc, "appointments", appointments);
        Store.AddAudit(doc, "appointment.walk_in", "Appointment", appointmentId, "Walk-in checked in");
        _store.SaveClinic();
        _store.SetStatus("Walk-in checked in (waiting queue).");
        RefreshList();
    }

    private void Book_Click(object sender, RoutedEventArgs e)
    {
        var doc = _store.Clinic;
        var patient = Store.FindPatient(doc, PatientQuery.Text);
        if (patient is null)
        {
            _store.SetStatus("⚠ No patient matches that MRN or name.");
            return;
        }
        if (!Store.TryParseFormTime(WhenText.Text, out var startsAt))
        {
            _store.SetStatus("⚠ Use YYYY-MM-DD HH:MM (UTC).");
            return;
        }
        var duration = int.TryParse(DurationText.Text.Trim(), out var parsed) ? parsed : 30;
        try
        {
            ClashWarning.Text = _store.Engine.HasClash(doc, VetName.Text.Trim(), startsAt, duration)
                ? "⚠ This veterinarian already has an appointment then (clash warning)."
                : "";
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
            return;
        }
        var appointmentId = Store.NewId();
        var appointments = Store.Records(doc, "appointments");
        appointments.Add(new JsonObject
        {
            ["id"] = appointmentId,
            ["patientId"] = Store.Str(patient, "id"),
            ["startsAt"] = startsAt,
            ["durationMin"] = duration,
            ["reason"] = Reason.Text.Trim(),
            ["vetName"] = VetName.Text.Trim(),
            ["status"] = "booked",
            ["version"] = 1,
        });
        Store.SetRecords(doc, "appointments", appointments);
        Store.AddAudit(doc, "appointment.book", "Appointment", appointmentId, "Booked appointment");
        _store.SaveClinic();
        _store.SetStatus("Appointment booked.");
        RefreshList();
    }
}
