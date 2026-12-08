/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed port and ignores the Rust sources.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  // The app, and the floating orb's window (see orbMode).
  build: { rollupOptions: { input: { main: "index.html", orb: "orb.html" } } },
  test: { environment: "node" },
});
