import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { resolveViteBase } from "./src/lib/deployConfig";

export default defineConfig(({ command }) => ({
  base: resolveViteBase(command),
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/testSetup.ts"],
  },
}));
