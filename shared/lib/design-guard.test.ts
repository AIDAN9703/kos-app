import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The design system's guardrail (docs/DESIGN.md): code in these folders uses
 * the theme's tokens only. A look that's missing is a token or a variant in
 * shared/components/ui, never a one-off value here.
 */
const GUARDED = [
  "shared/components/ui",
  "shared/components/blocks",
  "features/chat/components",
  "features/offers/components",
  "features/profile/components",
  "features/trips/components/guest",
  "app/(protected)/profile",
];

const BANNED: { pattern: RegExp; why: string }[] = [
  { pattern: /text-\[\d/, why: "an arbitrary text size: use text-caption … text-display" },
  { pattern: /rounded-\[/, why: "an arbitrary radius: use a rounded-* token" },
  { pattern: /shadow-\[/, why: "an arbitrary shadow: use shadow-overlay or shadow-raised" },
  { pattern: /(bg|text|border|ring)-\[#/, why: "a hex color: use a semantic color" },
  {
    pattern: /(text|bg|border|ring|divide)-(slate|gray|zinc)-\d/,
    why: "a palette grey: use foreground, muted-foreground, muted or border",
  },
  {
    pattern: /bg-(white|sand)\b/,
    why: "bg-white or bg-sand: use bg-background, bg-card or bg-muted",
  },
  { pattern: /→/, why: "an arrow in copy: say it in words" },
];

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function tsxFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => join(ROOT, dir, f));
}

function hits(dir: string): string[] {
  const found: string[] = [];
  for (const file of tsxFiles(dir)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const { pattern, why } of BANNED) {
          if (pattern.test(line)) found.push(`${relative(ROOT, file)}:${i + 1} ${why}`);
        }
      });
  }
  return found;
}

describe("design guard", () => {
  for (const dir of GUARDED) {
    it(`${dir} uses tokens only`, () => {
      expect(tsxFiles(dir).length).toBeGreaterThan(0);
      expect(hits(dir)).toEqual([]);
    });
  }
});
