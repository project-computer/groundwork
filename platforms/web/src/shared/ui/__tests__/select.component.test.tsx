import "@/shared/styles/index.css";
import { expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { Field } from "@/shared/ui/patterns/fields";
import { Select } from "@/shared/ui/select";

it("shows the selected label and reports a new choice", async () => {
  const onValueChange = vi.fn();
  const screen = await render(
    <Field label="Species" htmlFor="species">
      <Select
        id="species"
        value="dog"
        onValueChange={onValueChange}
        options={[
          { value: "dog", label: "Dog" },
          { value: "cat", label: "Cat" },
        ]}
      />
    </Field>,
  );
  const trigger = screen.getByRole("combobox", { name: "Species" });

  await expect.element(trigger).toHaveTextContent("Dog");
  await trigger.click();
  await expect.element(screen.getByRole("listbox")).toBeVisible();
  await screen.getByRole("option", { name: "Cat" }).click();

  expect(onValueChange).toHaveBeenCalledWith("cat");
});

it("supports numeric values", async () => {
  const onValueChange = vi.fn();
  const screen = await render(
    <Select
      aria-label="Duration"
      value={30}
      onValueChange={onValueChange}
      options={[
        { value: 15, label: "15 minutes" },
        { value: 30, label: "30 minutes" },
        { value: 45, label: "45 minutes" },
      ]}
    />,
  );

  await screen.getByRole("combobox", { name: "Duration" }).click();
  await screen.getByRole("option", { name: "45 minutes" }).click();

  expect(onValueChange).toHaveBeenCalledWith(45);
});

it("marks the trigger disabled and ignores presses", async () => {
  const screen = await render(
    <Select aria-label="Owner" value="a" onValueChange={() => {}} disabled options={[{ value: "a", label: "Ada" }]} />,
  );
  const trigger = screen.getByRole("combobox", { name: "Owner" });

  await expect.element(trigger).toBeDisabled();
  await trigger.click({ force: true });
  await expect.element(screen.getByRole("listbox")).not.toBeInTheDocument();
});

it("forwards invalid state and caller classes to the trigger", async () => {
  const screen = await render(
    <Select aria-label="Diagnosis status" aria-invalid className="diagnosis-status" value="provisional" onValueChange={() => {}} options={[{ value: "provisional", label: "provisional" }]} />,
  );
  const trigger = screen.getByRole("combobox", { name: "Diagnosis status" });

  await expect.element(trigger).toHaveAttribute("aria-invalid", "true");
  await expect.element(trigger).toHaveClass("diagnosis-status");
});
