import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { App } from "../App";

let container: HTMLDivElement;
let root: Root;

const renderApp = () => {
  act(() => {
    root.render(<App />);
  });
};

const flush = () => act(async () => {});

const findButton = (label: string): HTMLButtonElement => {
  const button = [...document.querySelectorAll("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(label),
  );
  if (!button) throw new Error(`button not found: ${label}`);
  return button as HTMLButtonElement;
};

const type = (input: HTMLInputElement, value: string) => {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const click = (element: Element) => {
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
});

describe("App shell", () => {
  it("boots to first run on an empty device and opens the workspace", async () => {
    renderApp();
    await flush();

    const name = document.querySelector<HTMLInputElement>("#onboarding-name");
    expect(name, "first run asks for the clinic name").not.toBeNull();
    type(name!, "Test Clinic");
    click(findButton("Open workspace"));
    await flush();

    const nav = document.querySelector('[aria-label="Main navigation"]');
    expect(nav).not.toBeNull();
    for (const label of ["Patients", "Visits", "Appointments", "Settings"]) {
      expect(
        [...nav!.querySelectorAll("button")].some((b) => b.textContent?.includes(label)),
        `nav must contain ${label}`,
      ).toBe(true);
    }

    click(findButton("Appointments"));
    await flush();
    expect(document.body.textContent).toContain("Book appointment");

    click(findButton("Settings"));
    await flush();
    expect(document.querySelector("#clinic-name")).not.toBeNull();

    click(findButton("Visits"));
    await flush();
    expect(document.body.textContent).toContain("No visits yet");
  });

  it("a persisted document skips first run", async () => {
    const state = {
      clinic: { id: "c-1", name: "Reloaded Clinic", timezone: "UTC", currency: "THB", setupComplete: true },
      owners: [],
      patients: [],
      appointments: [],
      visits: [],
      attachments: [],
      audit: [],
    };
    window.localStorage.setItem("vetcare:state:v1", JSON.stringify(state));
    renderApp();
    await flush();

    expect(document.body.textContent).not.toContain("Welcome to VetCare");
    expect(document.querySelector('[aria-label="Main navigation"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Reloaded Clinic");
  });
});
