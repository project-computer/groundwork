import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

it("Input and Label render in default, focus, and invalid states", async () => {
  const screen = await render(
    <div className="bg-background grid gap-3 p-8">
      <div className="grid gap-1.5" data-testid="fields">
        <Label htmlFor="pet-name">Patient name</Label>
        <Input id="pet-name" placeholder="e.g. Momo" />
        <Input placeholder="Disabled" disabled />
        <Input placeholder="Invalid" aria-invalid />
      </div>
    </div>,
  );

  await expect.element(screen.getByLabelText("Patient name")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("fields")).toMatchScreenshot("input-label.png");
});

it("Input and Label render in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background grid gap-3 p-8">
      <div className="grid gap-1.5" data-testid="fields-dark">
        <Label htmlFor="pet-name-dark">Patient name</Label>
        <Input id="pet-name-dark" placeholder="e.g. Momo" />
        <Input placeholder="Invalid" aria-invalid />
      </div>
    </div>,
  );

  await expect.element(screen.getByLabelText("Patient name")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("fields-dark")).toMatchScreenshot("input-label-dark.png");
  document.documentElement.classList.remove("dark");
});
