import { useEffect } from "react";
import { ClinicApp } from "@/app/layouts";
import { ErrorBoundary } from "@/app/error-boundary";
import { ClinicProvider } from "@/app/store/store";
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
        <ErrorBoundary>
          <ClinicApp />
        </ErrorBoundary>
      </ClinicProvider>
    </LocaleProvider>
  );
}
