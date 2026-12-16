import { act, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { createEmptyClinicState, type ClinicState } from "@/shared/domain/types";
import { ClinicProvider, useClinic, useImportTools, type ImportPreview, type ImportTools } from "../store";

interface Captured {
  tools: ImportTools | null;
  store: ReturnType<typeof useClinic> | null;
}

const captured: Captured = { tools: null, store: null };

const Probe = () => {
  const tools = useImportTools();
  const store = useClinic();
  useEffect(() => {
    captured.tools = tools;
    captured.store = store;
  });
  return null;
};

let container: HTMLDivElement;
let root: Root;

const renderProvider = async () => {
  act(() => {
    root.render(
      <ClinicProvider>
        <Probe />
      </ClinicProvider>,
    );
  });
  await vi.waitFor(() => expect(captured.store?.hydrated).toBe(true));
};

const preview = async (file: File): Promise<ImportPreview> => {
  let result: ImportPreview | undefined;
  await act(async () => {
    result = await captured.tools?.preview(file);
  });
  if (!result) throw new Error("preview produced no result");
  return result;
};

const apply = (value: ImportPreview) => {
  act(() => captured.tools?.apply(value));
};

const CSV = [
  "Owner,Phone,Patient,Species,Date,Note",
  "Kanya,0810000000,Moo Daeng,Dog,05/01/2026,Check-up",
  "Kanya,0810000000,,Dog,05/01/2026,Check-up",
  "",
].join("\n");

const remoteDocument = (): ClinicState => {
  const state = createEmptyClinicState();
  state.clinic = { ...state.clinic, name: "Other Clinic" };
  state.patients = [
    {
      id: "p-remote",
      ownerId: "o-remote",
      mrn: "PT-2026-0001",
      name: "Remote",
      species: "Dog",
      breed: "",
      sex: "Male",
      birthDate: "",
      allergies: [],
      medicalAlerts: [],
      version: 1,
    },
  ];
  return state;
};

beforeEach(() => {
  captured.tools = null;
  captured.store = null;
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

describe("useImportTools (web import preview)", () => {
  it("previews a CSV without changing the store, then applies it as one import", async () => {
    await renderProvider();
    const file = new File([CSV], "records.csv", { type: "text/csv" });

    const value = await preview(file);
    expect(value.kind).toBe("csv");
    expect(value.fileName).toBe("records.csv");
    expect(value.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(value.rows).toHaveLength(1);
    expect(value.skipped).toEqual([{ line: 3, reason: "patient.name_missing" }]);
    expect(value.alreadyImportedAt).toBeUndefined();
    expect(captured.store?.data.patients).toHaveLength(0);

    apply(value);
    expect(captured.store?.data.patients).toHaveLength(1);
    expect(captured.store?.session.lastImport?.patientsAdded).toBe(1);

    const again = await preview(file);
    expect(again.alreadyImportedAt).toBeTruthy();

    act(() => captured.store?.dispatch({ type: "clinicUpdate", patch: { name: "Renamed" } }));
    const other = await preview(new File([CSV.replace("Moo Daeng", "Other")], "other.csv", { type: "text/csv" }));
    expect(other.alreadyImportedAt).toBeUndefined();
  });

  it("previews a wrapped VetCare export and merges it without overwriting the clinic", async () => {
    await renderProvider();
    const wrapped = JSON.stringify({ format: "vetcare-export", state: remoteDocument() });

    const value = await preview(new File([wrapped], "export.json", { type: "application/json" }));
    expect(value.kind).toBe("document");
    expect(value.counts?.patients).toBe(1);
    expect(captured.store?.data.patients).toHaveLength(0);

    apply(value);
    expect(captured.store?.data.patients.map((patient) => patient.id)).toEqual(["p-remote"]);
    expect(captured.store?.session.lastImport?.patientsAdded).toBe(1);
    expect(captured.store?.session.lastImport?.recordsKept).toBe(0);
  });

  it("previews a raw (unwrapped) VetCare document", async () => {
    await renderProvider();
    const raw = JSON.stringify(remoteDocument());

    const value = await preview(new File([raw], "export.json", { type: "application/json" }));
    expect(value.kind).toBe("document");
    expect(value.counts?.patients).toBe(1);

    apply(value);
    expect(captured.store?.data.patients).toHaveLength(1);
  });

  it("applying a row-less CSV preview changes nothing; an invalid document is rejected by the reducer", async () => {
    await renderProvider();

    apply({ kind: "csv", fileName: "empty.csv", sourceHash: "abc" });
    expect(captured.store?.data.patients).toHaveLength(0);
    expect(captured.store?.session.lastImport).toBeUndefined();

    apply({ kind: "document", fileName: "foreign.json", sourceHash: "abc", document: { foo: 1 } });
    expect(captured.store?.data.patients).toHaveLength(0);
    expect(captured.store?.session.lastRejection?.code).toBe("import.invalid_document");
  });

  it("rejects invalid JSON and non-VetCare documents with stable codes", async () => {
    await renderProvider();

    await expect(preview(new File(["{not json"], "broken.json", { type: "application/json" }))).rejects.toThrow(
      "import.invalid_json",
    );
    await expect(preview(new File(['{"foo":1}'], "foreign.json", { type: "application/json" }))).rejects.toThrow(
      "import.invalid_document",
    );
    expect(captured.store?.data.patients).toHaveLength(0);
  });
});
