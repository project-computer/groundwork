import "@/shared/styles/index.css";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Field } from "@/shared/ui/patterns/fields";
import { Select } from "@/shared/ui/select";

// The popup fades/scales in with a CSS transition; wait for it to finish so
// the screenshot is stable instead of racing the animation.
const settleAnimations = async (element: HTMLElement) => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})));
};

it("Select trigger renders default, invalid, and disabled states", async () => {
  const screen = await render(
    <div className="bg-background grid gap-3 p-8">
      <div className="grid gap-3" data-testid="select-triggers">
        <Field label="Species" htmlFor="species">
          <Select
            id="species"
            value="dog"
            onValueChange={() => {}}
            options={[
              { value: "dog", label: "Dog" },
              { value: "cat", label: "Cat" },
            ]}
          />
        </Field>
        <Field label="Diagnosis status" htmlFor="diagnosis-status">
          <Select
            id="diagnosis-status"
            aria-invalid
            value="provisional"
            onValueChange={() => {}}
            options={[
              { value: "provisional", label: "provisional" },
              { value: "confirmed", label: "confirmed" },
            ]}
          />
        </Field>
        <Field label="Owner" htmlFor="owner">
          <Select id="owner" disabled value="none" onValueChange={() => {}} options={[{ value: "none", label: "No owner on file" }]} />
        </Field>
      </div>
    </div>,
  );

  await expect.element(screen.getByLabelText("Species")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("select-triggers")).toMatchScreenshot("select-trigger.png");
});

it("Select trigger renders in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background grid gap-3 p-8">
      <div className="grid gap-3" data-testid="select-triggers-dark">
        <Field label="Species" htmlFor="species-dark">
          <Select
            id="species-dark"
            value="dog"
            onValueChange={() => {}}
            options={[
              { value: "dog", label: "Dog" },
              { value: "cat", label: "Cat" },
            ]}
          />
        </Field>
        <Field label="Diagnosis status" htmlFor="diagnosis-status-dark">
          <Select
            id="diagnosis-status-dark"
            aria-invalid
            value="provisional"
            onValueChange={() => {}}
            options={[
              { value: "provisional", label: "provisional" },
              { value: "confirmed", label: "confirmed" },
            ]}
          />
        </Field>
      </div>
    </div>,
  );

  await expect.element(screen.getByLabelText("Species")).toBeVisible();
  await document.fonts.ready;
  await expect.element(screen.getByTestId("select-triggers-dark")).toMatchScreenshot("select-trigger-dark.png");
  document.documentElement.classList.remove("dark");
});

it("Select popup renders the option list with the selected item checked", async () => {
  const screen = await render(
    <div className="bg-background p-8">
      <Select
        aria-label="Species"
        value="dog"
        onValueChange={() => {}}
        options={[
          { value: "dog", label: "Dog" },
          { value: "cat", label: "Cat" },
          { value: "rabbit", label: "Rabbit" },
        ]}
      />
    </div>,
  );

  await screen.getByRole("combobox", { name: "Species" }).click();
  const listbox = screen.getByRole("listbox");
  await expect.element(listbox).toBeVisible();
  const popup = listbox.element().closest('[data-slot="select-content"]') as HTMLElement;
  expect(getComputedStyle(popup).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  await document.fonts.ready;
  await settleAnimations(popup);
  await expect.element(page.elementLocator(popup)).toMatchScreenshot("select-popup.png");
});

it("Select popup renders in dark theme", async () => {
  document.documentElement.classList.add("dark");
  const screen = await render(
    <div className="bg-background p-8">
      <Select
        aria-label="Species"
        value="dog"
        onValueChange={() => {}}
        options={[
          { value: "dog", label: "Dog" },
          { value: "cat", label: "Cat" },
          { value: "rabbit", label: "Rabbit" },
        ]}
      />
    </div>,
  );

  await screen.getByRole("combobox", { name: "Species" }).click();
  const listbox = screen.getByRole("listbox");
  await expect.element(listbox).toBeVisible();
  const popup = listbox.element().closest('[data-slot="select-content"]') as HTMLElement;
  expect(getComputedStyle(popup).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  await document.fonts.ready;
  await settleAnimations(popup);
  await expect.element(page.elementLocator(popup)).toMatchScreenshot("select-popup-dark.png");
  document.documentElement.classList.remove("dark");
});
