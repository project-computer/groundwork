using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;
using VetCare.Windows.Features;

namespace VetCare.Windows;

public sealed partial class MainWindow : Window
{
    private readonly Store _store;

    public MainWindow(Store store)
    {
        _store = store;
        InitializeComponent();
        _store.Changed += () =>
        {
            var resources = ResourceLoader.GetForCurrentView();
        NavPatients.Content = resources.GetString("nav_patients");
        NavAppointments.Content = resources.GetString("nav_appointments");
        NavVisits.Content = resources.GetString("nav_visits");
        NavPharmacy.Content = resources.GetString("nav_pharmacy");
        NavSettings.Content = resources.GetString("nav_settings");
        _store.VisitRequested += _ =>
        {
            Nav.SelectedItem = Nav.MenuItems[2];
            ContentFrame.Navigate(typeof(VisitsPage), _store);
        };
        StatusText.Text = _store.Status;
            if (!_store.SetupComplete)
            {
                ContentFrame.Navigate(typeof(OnboardingPage), _store);
            }
        };
        StatusText.Text = _store.Status;
        if (!_store.SetupComplete)
        {
            ContentFrame.Navigate(typeof(OnboardingPage), _store);
        }
        else
        {
            ContentFrame.Navigate(typeof(PatientsPage), _store);
            Nav.SelectedItem = Nav.MenuItems[0];
        }
    }

    private void Nav_SelectionChanged(NavigationView sender, NavigationViewSelectionChangedEventArgs args)
    {
        if (args.SelectedItemContainer is not NavigationViewItem item)
        {
            return;
        }
        Type page = item.Tag as string switch
        {
            "Appointments" => typeof(AppointmentsPage),
            "Visits" => typeof(VisitsPage),
            "Pharmacy" => typeof(PharmacyPage),
            "Settings" => typeof(SettingsPage),
            _ => typeof(PatientsPage),
        };
        ContentFrame.Navigate(page, _store);
    }
}
