using System;
using System.IO;
using System.Runtime.InteropServices;

namespace VetCare.Windows.Core;

/// Registers the bundled LINE Seed Sans TH TTFs (Assets/Fonts, copied
/// next to the exe by the csproj) as private fonts for this process,
/// so XAML FontFamily="LINE Seed Sans TH" resolves to the web app's
/// typeface instead of a system fallback. Best-effort: a missing
/// font file just leaves the platform default in place.
internal static class FontRegistration
{
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int AddFontResourceEx(string name, uint flags, IntPtr reserved);

    private const uint FrPrivate = 0x10;

    private static readonly string[] FontFiles =
    {
        "LINESeedSansTH_Rg.ttf",
        "LINESeedSansTH_Bd.ttf",
    };

    public static void RegisterBundledFonts()
    {
        foreach (var baseDir in CandidateDirectories())
        {
            foreach (var file in FontFiles)
            {
                var path = Path.Combine(baseDir, "Assets", "Fonts", file);
                try
                {
                    if (File.Exists(path))
                    {
                        AddFontResourceEx(path, FrPrivate, IntPtr.Zero);
                    }
                }
                catch
                {
                    // Font registration must never block startup.
                }
            }
        }
    }

    private static string[] CandidateDirectories()
    {
        var dirs = new System.Collections.Generic.List<string> { AppContext.BaseDirectory };
        try
        {
            var current = Directory.GetCurrentDirectory();
            if (!dirs.Contains(current))
            {
                dirs.Add(current);
            }
        }
        catch
        {
            // Ignore: BaseDirectory above is the primary candidate.
        }
        return dirs.ToArray();
    }
}
