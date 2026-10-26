import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("./", import.meta.url));

/**
 * Two projects:
 * - `unit` (`npm test`): the `*.test.ts` files next to the code. Pure, no database.
 * - `db` (`npm run test:db`): `test/db/**`, against a throwaway Neon branch that
 *   `test/db/setup.ts` checks first. One file at a time, since they share that branch.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // Next.js resolves `server-only` itself. Under Vitest it's a no-op stub.
      "server-only": `${root}test/server-only.ts`,
    },
  },
  test: {
    // Until the first tests land (W1-C), an empty run is a pass.
    coverage: {
      provider: "v8",
      include: ["shared/domain/**/*.ts", "shared/money/**/*.ts", "features/*/domain/**/*.ts"],
      // ARCHITECTURE 11.3: these three are fully branch-covered.
      thresholds: { "shared/money/{owner,schedule,paid}.ts": { branches: 100 } },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          exclude: [...configDefaults.exclude, ".next/**", "test/db/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["test/db/**/*.test.ts"],
          setupFiles: ["test/db/setup.ts"],
          fileParallelism: false,
          // Each test makes hundreds of round trips to Neon, about 160 ms apiece from a
          // laptop, so a test can take a minute or more.
          testTimeout: 300_000,
          hookTimeout: 300_000,
        },
      },
    ],
  },
});
