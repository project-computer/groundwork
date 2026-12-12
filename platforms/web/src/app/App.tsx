import { useEffect } from "react";
import { ClinicApp } from "@/app/layouts";
import { PwaUpdateBanner } from "@/app/layouts/pwa-update-banner";
import { ErrorBoundary } from "@/app/error-boundary";
import { ClinicProvider } from "@/app/store/store";
import { PharmacyProvider } from "@/app/store/pharmacy-store";
import { LocaleProvider } from "@/shared/lib/i18n";
import { applyTheme, watchSystemTheme } from "@/shared/lib/theme";

export const App = () => {
  useEffect(() => {
    applyTheme();
    return watchSystemTheme();
  }, []);

  return (
    <LocaleProvider>
      <ClinicProvider>
        <PharmacyProvider>
          <ErrorBoundary>
            <ClinicApp />
          </ErrorBoundary>
        </PharmacyProvider>
      </ClinicProvider>
      <PwaUpdateBanner />
    </LocaleProvider>
  );
}
