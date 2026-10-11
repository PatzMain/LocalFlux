import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { devBackendPlugin } from "./scripts/dev-backend";

// https://vitejs.dev/config/
export default defineConfig({
  base: "./",
  plugins: [react(), devBackendPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    cors: false,
  },
  // Never load .env files or expose host variables to the client bundle.
  envDir: false,
  envPrefix: [],
  optimizeDeps: { entries: ["index.html"] },
  build: {
    // Tauri uses Chromium on Windows and WebKit on macOS and Linux
    target: ["chrome105", "safari13"],
    minify: "esbuild",
    sourcemap: false,
  },
});
