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

const mount = async () => {
  await initI18n();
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
