using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class OnboardingPage : Page
{
    private Store _store = null!;

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        _store = (Store)e.Parameter;
    }

    private void Create_Click(object sender, RoutedEventArgs e)
    {
        _store.CreateClinic(ClinicName.Text, Timezone.Text, PharmacyName.Text);
        if (_store.SetupComplete)
        {
            Frame.Navigate(typeof(PatientsPage), _store);
        }
    }
}
