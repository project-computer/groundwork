import "@/shared/styles/index.css";
import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { Badge } from "@/shared/ui/badge";

it("renders a custom element via the render prop, keeping slot and variant hooks", async () => {
  const screen = await render(
    <Badge variant="destructive" render={<a href="/patients/tiger" />}>Tiger</Badge>,
  );

  const badge = screen.getByRole("link", { name: "Tiger" });
  await expect.element(badge).toBeVisible();
  const element = badge.element();
  expect(element.getAttribute("data-slot")).toBe("badge");
  expect(element.getAttribute("data-variant")).toBe("destructive");
});
