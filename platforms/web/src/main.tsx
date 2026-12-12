import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { ReadOnlyTab } from "./app/layouts/read-only-tab";
import { initI18n, LocaleProvider } from "./shared/lib/i18n";
import { requestPersistentStorage } from "./shared/lib/pwa";
import { acquireTabLease } from "./shared/lib/tab-lease";
import "@/shared/styles/index.css";

const container = document.getElementById("root")!;
const root = ReactDOM.createRoot(container);

// One writer per browser: the first tab holds the lease, a second tab shows a
// read-only notice and takes over when the first closes (see tab-lease.ts).
const mount = async () => {
  await initI18n();
  // Keep the clinic's records from being evicted under storage pressure.
  void requestPersistentStorage();

  const lease = await acquireTabLease({ ifAvailable: true });
  if (lease) {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
    return;
  }

  root.render(
    <React.StrictMode>
      <LocaleProvider>
        <ReadOnlyTab />
      </LocaleProvider>
    </React.StrictMode>,
  );
  // Queues behind the writing tab; granted when it closes.
  const queued = await acquireTabLease();
  if (queued) {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  }
};

void mount();
