// Screen (component) tests. They run in a simulated browser (jsdom) with no network and no
// database: every screen is given fake data and fake fetch answers. Run with: npm run test:ui
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.ui.test.jsx"],
    setupFiles: ["./src/test/setup.js"],
    css: false,
    restoreMocks: true,
  },
});
