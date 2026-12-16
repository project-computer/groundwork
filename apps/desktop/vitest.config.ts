import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { lingui } from "@lingui/vite-plugin";
import path from "node:path";

const alias = [
  {
    find: /^@groundwork\/clinic-core\/(.*)$/,
    replacement: path.resolve(import.meta.dirname, "../../packages/clinic-core/src/$1"),
  },
  {
    find: /^@groundwork\/clinic-core$/,
    replacement: path.resolve(import.meta.dirname, "../../packages/clinic-core/src/index.ts"),
  },
  {
    find: "@",
    replacement: path.resolve(import.meta.dirname, "./src"),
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
      include: ["src/**/*.{ts,tsx}", `${path.resolve(import.meta.dirname, "../../packages/clinic-core/src")}/**/*.{ts,tsx}`],
      exclude: [
        "src/**/*.d.ts",
        "src/**/*.{test,spec}.{ts,tsx}",
        "../../packages/clinic-core/src/**/__tests__/**",
        "src/**/__tests__/**",
        "src/**/__componentTests__/**",
        "src/**/__screenshots__/**",
        "src/locales/**",
        "src/test/**",
        "src/main.tsx",
      ],
      thresholds: {
        statements: 36,
        branches: 20,
        functions: 22,
        lines: 38,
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
