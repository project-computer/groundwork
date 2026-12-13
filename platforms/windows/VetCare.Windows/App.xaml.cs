using Microsoft.UI.Xaml;
using VetCare.Windows.Core;

namespace VetCare.Windows;

public partial class App : Application
{
    public Store Store { get; } = new();

    public App()
    {
        InitializeComponent();
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        FontRegistration.RegisterBundledFonts();
        var window = new MainWindow(Store);
        window.Activate();
    }
}
