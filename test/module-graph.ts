import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The repo's own modules a file loads, for unit tests that guard what the
 * server imports. A "use client" module anywhere in a server module's imports
 * hands the server a client reference instead of its exports, and Vitest
 * ignores the directive, so only a test that reads the files catches it.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** `import … from` and `export … from`, except `import type` / `export type` (gone at build). */
const FROM = /^\s*(?:import|export)\s+(?!type\s)[^;]*?\sfrom\s+["']([^"']+)["']/gm;
/** `import "x";` */
const BARE = /^\s*import\s+["']([^"']+)["']/gm;
const USE_CLIENT = /^\s*["']use client["']/m;

/** An "@/…" or relative import as a repo file; null for a package. */
function localFile(specifier: string, importer: string): string | null {
  const base = specifier.startsWith("@/")
    ? resolve(ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(importer), specifier)
      : null;
  if (!base) return null;
  for (const file of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/** Every repo module `entry` (repo-relative) loads, itself included, repo-relative. */
export function modulesReachedFrom(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [resolve(ROOT, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const pattern of [FROM, BARE]) {
      for (const [, specifier] of source.matchAll(pattern)) {
        const next = localFile(specifier, file);
        if (next) queue.push(next);
      }
    }
  }
  return [...seen].map((file) => relative(ROOT, file)).sort();
}

/** Whether this repo file (repo-relative) starts with "use client". */
export function isClientModule(file: string): boolean {
  return USE_CLIENT.test(readFileSync(resolve(ROOT, file), "utf8"));
}
