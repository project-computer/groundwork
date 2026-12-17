import { beforeEach } from "vitest";
import { clearDocument, clearPharmacyDocument } from "./document";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(async () => {
  await clearDocument();
  await clearPharmacyDocument();
});

if (typeof window !== "undefined") {
  void import("@lingui/core").then(({ i18n }) => i18n.activate("en"));
}

if (typeof window !== "undefined" && !window.localStorage) {
  const store = new Map<string, string>();
  const shim: Storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(window, "localStorage", { value: shim, configurable: true });
}
