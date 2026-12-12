import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Switch } from "@/shared/ui/switch";

it("Switch renders unchecked, checked, and small sizes", async () => {
  const screen = await render(
    <div className="bg-background flex items-center gap-3 p-8" data-testid="switches">
      <Switch aria-label="Accept walk-ins" />
      <Switch defaultChecked aria-label="Clinic open" />
      <Switch size="sm" defaultChecked aria-label="Compact" />
      <Switch disabled aria-label="Unavailable" />
    </div>,
  );

  await expect.element(screen.getByRole("switch", { name: "Clinic open" })).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("switches")).toMatchScreenshot("switch-states.png");
});

it("Switch renders in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background flex items-center gap-3 p-8" data-testid="switches-dark">
      <Switch aria-label="Accept walk-ins" />
      <Switch defaultChecked aria-label="Clinic open" />
    </div>,
  );

  await expect.element(screen.getByRole("switch", { name: "Clinic open" })).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("switches-dark")).toMatchScreenshot("switch-states-dark.png");
  document.documentElement.classList.remove("dark");
});
