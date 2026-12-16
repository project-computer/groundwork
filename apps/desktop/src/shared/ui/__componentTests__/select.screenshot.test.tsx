import "@/shared/styles/index.css";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Field } from "@/shared/ui/patterns/fields";
import { Select } from "@/shared/ui/select";
import { screenshotThemes, withScreenshotTheme } from "@/test/screenshot";

it.each(screenshotThemes)("Select trigger renders default, invalid, and disabled states (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
    const screen = await render(
      <div className="bg-background grid gap-3 p-8">
        <div className="grid gap-3" data-testid={`select-triggers${suffix}`}>
          <Field label="Species" htmlFor={`species${suffix}`}>
            <Select
              id={`species${suffix}`}
              value="dog"
              onValueChange={() => {}}
              options={[
                { value: "dog", label: "Dog" },
                { value: "cat", label: "Cat" },
              ]}
            />
          </Field>
          <Field label="Diagnosis status" htmlFor={`diagnosis-status${suffix}`}>
            <Select
              id={`diagnosis-status${suffix}`}
              aria-invalid
              value="provisional"
              onValueChange={() => {}}
              options={[
                { value: "provisional", label: "provisional" },
                { value: "confirmed", label: "confirmed" },
              ]}
            />
          </Field>
          {theme === "light" && (
            <Field label="Owner" htmlFor="owner">
              <Select id="owner" disabled value="none" onValueChange={() => {}} options={[{ value: "none", label: "No owner on file" }]} />
            </Field>
          )}
        </div>
      </div>,
    );

    await expect.element(screen.getByLabelText("Species")).toBeVisible();
    await document.fonts.ready;
    await expect.element(screen.getByTestId(`select-triggers${suffix}`)).toMatchScreenshot(`select-trigger${suffix}.png`);
  });
});

it.each(screenshotThemes)("Select popup renders the option list with the selected item checked (%s)", async (theme) => {
  await withScreenshotTheme(theme, async () => {
    const suffix = theme === "dark" ? "-dark" : "";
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
    await expect.element(page.elementLocator(popup)).toMatchScreenshot(`select-popup${suffix}.png`);
  });
});
