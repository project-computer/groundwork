import "@/shared/styles/index.css";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { SearchField } from "@/shared/ui/patterns/fields";
import { LocaleProvider } from "@/shared/lib/i18n";

const SearchHarness = ({ onValueChange }: { onValueChange?: (value: string) => void }) => {
  const [value, setValue] = useState("");
  return (
    <LocaleProvider>
      <SearchField
        className="toolbar-search"
        value={value}
        onValueChange={(next) => {
          setValue(next);
          onValueChange?.(next);
        }}
        aria-label="Search patients"
        placeholder="Search patients"
      />
    </LocaleProvider>
  );
};

it("clears the query through the clear affordance", async () => {
  const onValueChange = vi.fn();
  const screen = await render(<SearchHarness onValueChange={onValueChange} />);
  const search = screen.getByRole("searchbox", { name: "Search patients" });

  await search.fill("Moo");
  await expect.element(search).toHaveValue("Moo");

  await screen.getByRole("button", { name: "Clear search" }).click();
  await expect.element(search).toHaveValue("");
  expect(onValueChange).toHaveBeenLastCalledWith("");
});

it("puts caller classes on the search wrapper, not the input", async () => {
  const screen = await render(
    <LocaleProvider>
      <SearchField value="" onValueChange={() => {}} aria-label="Search patients" className="toolbar-search" />
    </LocaleProvider>,
  );
  const wrapper = screen.getByRole("searchbox", { name: "Search patients" }).element().closest(".search-bar");

  expect(wrapper?.classList.contains("toolbar-search")).toBe(true);
});
