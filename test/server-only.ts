/**
 * Vitest's stand-in for the `server-only` package (aliased in vitest.config.ts). Next.js
 * makes that import fail in a client bundle; tests have no bundle, so here it does nothing.
 */
export {};
