import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import "@/shared/styles/index.css";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/shared/ui/card";

it("Card renders its anatomy", async () => {
  const screen = await render(
    <div className="bg-background p-8" data-testid="card">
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
  await expect.element(screen.getByTestId("card")).toMatchScreenshot("card.png");
});

it("Card renders in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background p-8" data-testid="card-dark">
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
  await expect.element(screen.getByTestId("card-dark")).toMatchScreenshot("card-dark.png");
  document.documentElement.classList.remove("dark");
});
