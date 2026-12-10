import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "es2024" },
  test: {
    environment: "happy-dom",
    restoreMocks: true,
    setupFiles: ["src/testing/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**"],
      exclude: ["src/main.tsx", "src/types.ts", "src/testing/**", "src/preview/**", "src/**/*.test.*"],
      thresholds: { lines: 95, functions: 95, branches: 90, statements: 95 },
    },
  },
});
