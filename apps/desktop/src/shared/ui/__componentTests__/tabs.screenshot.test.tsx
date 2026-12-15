import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";

it("Tabs render the line and default variants with an active tab", async () => {
  const screen = await render(
    <div className="bg-background grid gap-6 p-8" data-testid="tabs">
      <Tabs defaultValue="patients">
        <TabsList variant="line">
          <TabsTrigger value="patients">Patients</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
        </TabsList>
        <TabsContent value="patients">Patients panel</TabsContent>
      </Tabs>
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">Overview panel</TabsContent>
      </Tabs>
    </div>,
  );

  await expect.element(screen.getByText("Patients panel")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("tabs")).toMatchScreenshot("tabs-variants.png");
});

it("Tabs render in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background grid gap-6 p-8" data-testid="tabs-dark">
      <Tabs defaultValue="patients">
        <TabsList variant="line">
          <TabsTrigger value="patients">Patients</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
        </TabsList>
        <TabsContent value="patients">Patients panel</TabsContent>
      </Tabs>
    </div>,
  );

  await expect.element(screen.getByText("Patients panel")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("tabs-dark")).toMatchScreenshot("tabs-variants-dark.png");
  document.documentElement.classList.remove("dark");
});
