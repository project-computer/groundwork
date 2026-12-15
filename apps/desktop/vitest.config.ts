import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { lingui } from "@lingui/vite-plugin";
import path from "node:path";

const alias = [
  {
    find: "@",
    replacement: path.resolve(import.meta.dirname, "./src"),
  },
  {
    find: "@clinic-core",
    replacement: path.resolve(import.meta.dirname, "../shared/clinic-core/src"),
  },
];

export default defineConfig({
  plugins: [react(), lingui({ macroTransform: true }), tailwindcss()],
  resolve: { alias, dedupe: ["react", "react-dom"] },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "class-variance-authority",
      "vitest-browser-react",
      "@base-ui/react/select",
    ],
  },
  test: {
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.d.ts",
        "src/**/*.{test,spec}.{ts,tsx}",
        "src/**/__tests__/**",
        "src/**/__componentTests__/**",
        "src/**/__screenshots__/**",
        "src/locales/**",
        "src/test/**",
        "src/main.tsx",
      ],
      // Floor just under the current unit-suite coverage: a regression fails
      // the run. Raise the numbers as tests land; never lower them silently.
      thresholds: {
        statements: 45,
        branches: 31,
        functions: 28,
        lines: 47,
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["src/**/*.{test,spec}.{ts,tsx}"],
          exclude: ["src/**/*.{component,screenshot}.test.{ts,tsx}"],
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          alias,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: "chromium" }],
          },
          include: ["src/**/*.{component,screenshot}.test.{ts,tsx}"],
        },
      },
    ],
  },
});
