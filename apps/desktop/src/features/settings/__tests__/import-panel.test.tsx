import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { ImportReport } from "@/shared/domain/import";
import type { ImportPreview } from "@/app/store/store";
import { LocaleProvider } from "@/shared/lib/i18n";
import { ImportPanel } from "../import-panel";

interface PanelState {
  lastImport: ImportReport | undefined;
  preview: ImportPreview | null;
  errorCode: string | null;
  applyReport: ImportReport | undefined;
  applied: ImportPreview[];
}

const state = vi.hoisted((): PanelState => ({
  lastImport: undefined,
  preview: null,
  errorCode: null,
  applyReport: undefined,
  applied: [],
}));

vi.mock("@/app/store/store", () => ({
  useClinic: () => ({ session: { lastImport: state.lastImport } }),
  useImportTools: () => ({
    preview: async () => {
      if (state.errorCode) throw new Error(state.errorCode);
      return state.preview as ImportPreview;
    },
    apply: (value: ImportPreview) => {
      state.applied.push(value);
      state.lastImport = state.applyReport;
    },
  }),
}));

let container: HTMLDivElement;
let root: Root;

const renderPanel = async () => {
  act(() => {
    root.render(
      <LocaleProvider>
        <ImportPanel />
      </LocaleProvider>,
    );
  });
  await vi.waitFor(() => expect(container.querySelector('[data-testid="import-pick"]')).not.toBeNull());
};

const pickFile = async (name: string) => {
  const input = container.querySelector('[data-testid="import-file"]') as HTMLInputElement;
  const file = new File(["x"], name, { type: "text/csv" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

const click = async (testId: string) => {
  const element = container.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement;
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
};

const byTestId = (testId: string) => container.querySelector(`[data-testid="${testId}"]`);

const report = (overrides: Partial<ImportReport> = {}): ImportReport => ({
  ownersAdded: 0,
  patientsAdded: 0,
  patientsSkipped: 0,
  visitsAdded: 0,
  visitsSkipped: 0,
  recordsKept: 0,
  skipped: [],
  ...overrides,
});

beforeEach(() => {
  state.lastImport = undefined;
  state.preview = null;
  state.errorCode = null;
  state.applyReport = undefined;
  state.applied = [];
  window.localStorage.clear();
  document.body.innerHTML = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("settings ImportPanel", () => {
  it("previews a CSV (rows, skips, unmatched columns), confirms once, then reports", async () => {
    state.preview = {
      kind: "csv",
      fileName: "records.csv",
      sourceHash: "abc123",
      rows: [{ ownerName: "Kanya", ownerPhone: "081", patientName: "Moo Daeng" }],
      skipped: [
        { line: 3, reason: "patient.name_missing" },
        { line: 4, reason: "owner.name_missing" },
        { line: 5, reason: "visit.date_invalid" },
        { line: 6, reason: "mystery.reason" },
        { reason: "patient.name_missing" },
      ],
      unmatchedHeaders: ["Mystery"],
    };
    state.applyReport = report({ patientsAdded: 1, visitsAdded: 1, patientsSkipped: 2, recordsKept: 3 });
    await renderPanel();

    await pickFile("records.csv");
    await vi.waitFor(() => expect(byTestId("import-preview")).not.toBeNull());
    const previewText = byTestId("import-preview")?.textContent ?? "";
    expect(previewText).toContain("records.csv");
    expect(previewText).toContain("rows ready to import.");
    expect(previewText).toContain("rows will be skipped.");
    expect(previewText).toContain("Columns not used: Mystery");
    expect(previewText).toContain("Row 3: ");
    expect(previewText).toContain("No patient name");
    expect(previewText).toContain("No owner name");
    expect(previewText).toContain("visit date could not be read");
    expect(previewText).toContain("mystery.reason");
    expect(state.applied).toHaveLength(0);

    await click("import-confirm");
    expect(state.applied).toEqual([state.preview]);
    await vi.waitFor(() => expect(byTestId("import-preview")).toBeNull());
    const reportText = container.textContent ?? "";
    expect(reportText).toContain("Imported 1 patients and 1 visits.");
    expect(reportText).toContain("patients already existed and were not duplicated.");
    expect(reportText).toContain("records were kept as they were.");
  });

  it("lists at most eight skipped rows and counts the rest", async () => {
    state.preview = {
      kind: "csv",
      fileName: "many.csv",
      sourceHash: "abc123",
      rows: [],
      skipped: Array.from({ length: 10 }, (_, index) => ({ line: index + 2, reason: "patient.name_missing" })),
      unmatchedHeaders: [],
    };
    await renderPanel();

    await pickFile("many.csv");
    await vi.waitFor(() => expect(byTestId("import-preview")).not.toBeNull());
    expect(byTestId("import-preview")?.textContent ?? "").toContain("…and 2 more.");
  });

  it("previews a VetCare document with the already-imported warning, and cancel applies nothing", async () => {
    state.preview = {
      kind: "document",
      fileName: "export.json",
      sourceHash: "abc123",
      alreadyImportedAt: "2026-12-01T10:00:00.000Z",
      document: {},
      counts: { patients: 2, visits: 3, attachments: 1 },
    };
    await renderPanel();

    await pickFile("export.json");
    await vi.waitFor(() => expect(byTestId("import-preview")).not.toBeNull());
    const previewText = byTestId("import-preview")?.textContent ?? "";
    expect(previewText).toContain("already imported on");
    expect(previewText).toContain("clinic file with");
    expect(previewText).toContain("patients");
    expect(previewText).toContain("visits");
    expect(previewText).toContain("attachments");

    const cancel = [...container.querySelectorAll("button")].find((button) => (button.textContent ?? "").includes("Cancel"));
    await act(async () => {
      cancel?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(byTestId("import-preview")).toBeNull());
    expect(state.applied).toHaveLength(0);
  });

  it("shows mapped errors for invalid files and imports nothing", async () => {
    await renderPanel();

    state.errorCode = "import.invalid_json";
    await pickFile("broken.json");
    await vi.waitFor(() => expect(container.textContent ?? "").toContain("not valid JSON"));
    expect(state.applied).toHaveLength(0);

    state.errorCode = "import.invalid_document";
    await pickFile("foreign.json");
    await vi.waitFor(() => expect(container.textContent ?? "").toContain("not a VetCare clinic document"));

    state.errorCode = "import.something_else";
    await pickFile("odd.json");
    await vi.waitFor(() => expect(container.textContent ?? "").toContain("import.something_else"));
    expect(state.applied).toHaveLength(0);
  });
});
