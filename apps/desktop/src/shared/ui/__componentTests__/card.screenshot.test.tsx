import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/shared/ui/card";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Card renders its anatomy (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background p-8" data-testid={`card${suffix}`}>
        <Card className="w-72">
          <CardHeader>
            <CardTitle>Next appointment</CardTitle>
            <CardDescription>Today · 14:30</CardDescription>
          </CardHeader>
          <CardContent>Momo — annual vaccination follow-up.</CardContent>
          <CardFooter>Dr. Anucha · Room 2</CardFooter>
        </Card>
      </div>,
    );

    await expect.element(screen.getByText("Next appointment")).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`card${suffix}`)).toMatchScreenshot(`card${suffix}.png`);
  });
});
