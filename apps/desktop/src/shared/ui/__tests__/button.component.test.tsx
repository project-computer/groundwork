import "@/shared/styles/index.css";
import { expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { Button } from "@/shared/ui/button";

it("calls onClick when clicked", async () => {
  const onClick = vi.fn();
  const screen = await render(<Button onClick={onClick}>Save visit</Button>);

  await screen.getByRole("button", { name: "Save visit" }).click();

  expect(onClick).toHaveBeenCalledOnce();
});

it("does not call onClick when disabled", async () => {
  const onClick = vi.fn();
  const screen = await render(
    <Button disabled onClick={onClick}>
      Save visit
    </Button>,
  );

  await expect.element(screen.getByRole("button", { name: "Save visit" })).toBeDisabled();
  await screen.getByRole("button", { name: "Save visit" }).click({ force: true });

  expect(onClick).not.toHaveBeenCalled();
});

it("renders a custom element via the render prop, keeping slot and variant hooks", async () => {
  const screen = await render(
    <Button variant="destructive" render={<a href="/patients">Patients</a>} />,
  );

  const link = screen.getByRole("link", { name: "Patients" });
  await expect.element(link).toBeVisible();
  const element = link.element();
  expect(element.className).toContain("bg-destructive/10");
  expect(element.getAttribute("data-slot")).toBe("button");
});
