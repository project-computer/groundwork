import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Input and Label render in default, focus, and invalid states (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background grid gap-3 p-8">
        <div className="grid gap-1.5" data-testid={`fields${suffix}`}>
          <Label htmlFor={`pet-name${suffix}`}>Patient name</Label>
          <Input id={`pet-name${suffix}`} placeholder="e.g. Momo" />
          {theme === "light" && <Input placeholder="Disabled" disabled />}
          <Input placeholder="Invalid" aria-invalid />
        </div>
      </div>,
    );

    await expect.element(screen.getByLabelText("Patient name")).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`fields${suffix}`)).toMatchScreenshot(`input-label${suffix}.png`);
  });
});
