import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Badge } from "@/shared/ui/badge";

it("Badge renders its variants", async () => {
  const screen = await render(
    <div className="bg-background flex gap-2 p-8" data-testid="badges">
      <Badge>Confirmed</Badge>
      <Badge variant="secondary">In consult</Badge>
      <Badge variant="outline">Walk-in</Badge>
      <Badge variant="destructive">Cancelled</Badge>
    </div>,
  );

  await expect.element(screen.getByText("Confirmed")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("badges")).toMatchScreenshot("badge-variants.png");
});

it("Badge renders its variants in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background flex gap-2 p-8" data-testid="badges-dark">
      <Badge>Confirmed</Badge>
      <Badge variant="secondary">In consult</Badge>
      <Badge variant="outline">Walk-in</Badge>
      <Badge variant="destructive">Cancelled</Badge>
    </div>,
  );

  await expect.element(screen.getByText("Confirmed")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("badges-dark")).toMatchScreenshot("badge-variants-dark.png");
  document.documentElement.classList.remove("dark");
});
