import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "test/build.ts",
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["test/unit/**/*.test.ts"], testTimeout: 20_000 },
      },
      {
        extends: true,
        test: {
          name: "e2e",
          include: ["test/e2e/**/*.test.ts"],
          // Installing dependencies and compiling Rust take minutes, not seconds.
          testTimeout: 15 * 60_000,
          maxConcurrency: 3,
        },
      },
    ],
  },
});
