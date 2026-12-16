import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Button } from "@/shared/ui/button";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Button renders the default, outline, and destructive variants (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background p-8">
        <div className="flex gap-4" data-testid={`variants${suffix}`}>
          <Button>Save visit</Button>
          <Button variant="outline">Cancel</Button>
          <Button variant="destructive">Delete</Button>
        </div>
      </div>,
    );

    await expect.element(screen.getByRole("button", { name: "Save visit" })).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`variants${suffix}`)).toMatchScreenshot(`button-variants${suffix}.png`);
  });
});
