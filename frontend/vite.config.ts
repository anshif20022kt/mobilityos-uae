import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { resolveViteBase } from "./src/lib/deployConfig";

void resolveViteBase;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const siteUrl = (env.VITE_SITE_URL || "https://mobilityos-uae.anshif.workers.dev").replace(/\/+$/, "");
  const apiBaseUrl = (env.VITE_API_BASE_URL || "http://localhost:8000/api/v1").replace(/\/+$/, "");

  return {
    base: "/",
    plugins: [
      react(),
      {
        name: "mobilityos-html-meta-vars",
        transformIndexHtml(html) {
          return html
            .replaceAll("__SITE_URL__", siteUrl)
            .replaceAll("__API_BASE_URL__", apiBaseUrl);
        },
      },
    ],
    server: {
      host: "0.0.0.0",
      port: 5173,
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/testSetup.ts"],
      exclude: ["node_modules/**", "e2e/**"],
      testTimeout: 15000,
    },
  };
});
