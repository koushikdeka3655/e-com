import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "store.spec.js",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:5195",
    channel: process.env.CI || process.env.CHROMIUM_PATH ? undefined : "chrome",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    reducedMotion: "reduce",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5195 --strictPort",
    url: "http://127.0.0.1:5195",
    timeout: 60000,
  },
});
