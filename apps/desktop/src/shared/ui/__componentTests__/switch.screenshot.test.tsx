import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Switch } from "@/shared/ui/switch";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Switch renders unchecked, checked, and small sizes (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background flex items-center gap-3 p-8" data-testid={`switches${suffix}`}>
        <Switch aria-label="Accept walk-ins" />
        <Switch defaultChecked aria-label="Clinic open" />
        {theme === "light" && (
          <>
            <Switch size="sm" defaultChecked aria-label="Compact" />
            <Switch disabled aria-label="Unavailable" />
          </>
        )}
      </div>,
    );

    await expect.element(screen.getByRole("switch", { name: "Clinic open" })).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`switches${suffix}`)).toMatchScreenshot(`switch-states${suffix}.png`);
  });
});
