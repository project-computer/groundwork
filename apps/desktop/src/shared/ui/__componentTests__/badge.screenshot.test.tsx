import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Badge } from "@/shared/ui/badge";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Badge renders its variants (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background flex gap-2 p-8" data-testid={`badges${suffix}`}>
        <Badge>Confirmed</Badge>
        <Badge variant="secondary">In consult</Badge>
        <Badge variant="outline">Walk-in</Badge>
        <Badge variant="destructive">Cancelled</Badge>
      </div>,
    );

    await expect.element(screen.getByText("Confirmed")).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`badges${suffix}`)).toMatchScreenshot(`badge-variants${suffix}.png`);
  });
});
