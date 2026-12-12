using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class AppointmentsPage : Page
{
    private Store _store = null!;
    private bool _clashAcked;
    private readonly List<JsonObject> _appointments = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        PageTitle.Text = ResourceLoader.GetForCurrentView().GetString("nav_appointments");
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
        var action = new JsonObject
        {
            ["type"] = "appointment.transition",
            ["appointmentId"] = Store.Str(_appointments[index], "id"),
            ["to"] = to,
        };
        try
        {
            var result = _store.ApplyClinicAction(action);
            if (result["visitId"]?.GetValue<string>() is { } visitId && visitId.Length > 0)
            {
                _store.SetStatus("Visit started — fill the encounter under Visits.");
                _store.RequestVisit(visitId);
            }
            else
            {
                _store.SetStatus($"Appointment → {to}.");
            }
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private void WalkIn_Click(object sender, RoutedEventArgs e)
    {
        var patient = Store.FindPatient(_store.Clinic, WalkPatient.Text);
        if (patient is null)
        {
            _store.SetStatus("⚠ No patient matches that MRN or name.");
            return;
        }
        var action = new JsonObject
        {
            ["type"] = "appointment.walkIn",
            ["patientId"] = Store.Str(patient, "id"),
            ["reason"] = WalkReason.Text.Trim(),
        };
        try
        {
            _store.ApplyClinicAction(action);
            _store.SetStatus("Walk-in checked in (waiting queue).");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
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
        var action = new JsonObject
        {
            ["type"] = "appointment.book",
            ["patientId"] = Store.Str(patient, "id"),
            ["startsAt"] = startsAt,
            ["durationMin"] = duration,
            ["reason"] = Reason.Text.Trim(),
            ["vetName"] = VetName.Text.Trim(),
            ["allowClash"] = _clashAcked,
        };
        try
        {
            _store.ApplyClinicAction(action);
            _clashAcked = false;
            ClashWarning.Text = "";
            _store.SetStatus("Appointment booked.");
        }
        catch (Exception error)
        {
            if (error.Message.Contains("appointment_clash"))
            {
                _clashAcked = true;
                ClashWarning.Text = $"⚠ {error.Message} — tap Book again to book anyway.";
            }
            else
            {
                _store.SetStatus($"⚠ {error.Message}");
            }
        }
        RefreshList();
    }
}
