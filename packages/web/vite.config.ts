/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  // JSX für Preact (Vite 8 übersetzt mit Oxc).
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: {
    target: ["es2022", "safari16.4"],
    assetsInlineLimit: 0,
    // Zwei Einstiege: die Web-App und die Monitor-Seite für den Bildschirm am Pi (lädt nur, was sie braucht).
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL("index.html", import.meta.url)),
        monitor: fileURLToPath(new URL("monitor.html", import.meta.url)),
      },
    },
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
