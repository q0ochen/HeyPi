/// <reference types="vitest/config" />
import { defineConfig } from "vite";

export default defineConfig({
  // JSX für Preact (Vite 8 übersetzt mit Oxc).
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: {
    target: ["es2022", "safari16.4"],
    assetsInlineLimit: 0,
  },
  // Beim Entwickeln läuft der Server mit Attrappe daneben: npm run dev:server.
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8930" },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    restoreMocks: true,
  },
});
