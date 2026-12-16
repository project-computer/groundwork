import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Tabs render the line and default variants with an active tab (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background grid gap-6 p-8" data-testid={`tabs${suffix}`}>
        <Tabs defaultValue="patients">
          <TabsList variant="line">
            <TabsTrigger value="patients">Patients</TabsTrigger>
            <TabsTrigger value="schedule">Schedule</TabsTrigger>
            {theme === "light" && <TabsTrigger value="inventory">Inventory</TabsTrigger>}
          </TabsList>
          <TabsContent value="patients">Patients panel</TabsContent>
        </Tabs>
        {theme === "light" && (
          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="reports">Reports</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">Overview panel</TabsContent>
          </Tabs>
        )}
      </div>,
    );

    await expect.element(screen.getByText("Patients panel")).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`tabs${suffix}`)).toMatchScreenshot(`tabs-variants${suffix}.png`);
  });
});
