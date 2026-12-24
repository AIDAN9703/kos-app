import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * People is the Directory, at /admin/directory (PORTALS 3.4). The old
 * address only redirects: no code links to it, refreshes it
 * (revalidatePath) or sends it in an alert, since a missed one gives no
 * error. The only files that may name it are listed here.
 */
const OLD = "/admin/people";

const ALLOWED = [
  // This guard.
  "shared/lib/admin-addresses.test.ts",
  // The redirect pages at the old addresses.
  "app/(protected)/admin/people/page.tsx",
  "app/(protected)/admin/people/[id]/page.tsx",
  "app/(protected)/admin/people/owners/page.tsx",
  "app/(protected)/admin/people/owners/[id]/page.tsx",
  // Where the old addresses go, and its test.
  "features/people/domain/old-addresses.ts",
  "features/people/domain/old-addresses.test.ts",
];

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Every .ts and .tsx file under app/, features/ and shared/, and proxy.ts, from the repo root. */
function codeFiles(): string[] {
  const under = (dir: string) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => join(dir, file).split("\\").join("/"));
  return [...under("app"), ...under("features"), ...under("shared"), "proxy.ts"];
}

describe("the old People address", () => {
  it("is named by no code but its redirects", () => {
    const files = codeFiles();
    expect(files.length).toBeGreaterThan(500);
    const naming = files.filter(
      (file) => !ALLOWED.includes(file) && readFileSync(join(ROOT, file), "utf8").includes(OLD)
    );
    expect(naming).toEqual([]);
  });

  it("keeps only its four redirect pages, with no loading or not-found of its own", () => {
    for (const file of ALLOWED) expect(existsSync(join(ROOT, file)), file).toBe(true);
    const oldFolder = join("app", "(protected)", "admin", "people");
    const left = readdirSync(join(ROOT, oldFolder), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => join(oldFolder, file).split("\\").join("/"))
      .sort();
    expect(left).toEqual(ALLOWED.filter((file) => file.startsWith("app/")).sort());
  });
});

/**
 * Campaigns, the Mailing list and the Blog are under /admin/marketing. Their older addresses are
 * gone with no redirect, so no code may name one.
 */
const OLD_MARKETING = /["'`]\/admin\/(settings\/(campaigns|blog|mailing-list)|blog)\b/;

describe("Marketing's older addresses", () => {
  it("are named by no code", () => {
    const naming = codeFiles().filter((file) => {
      if (file === "shared/lib/admin-addresses.test.ts") return false;
      return OLD_MARKETING.test(readFileSync(join(ROOT, file), "utf8"));
    });
    expect(naming).toEqual([]);
  });
});

/**
 * Settings > Team became Settings > Workspace members, at
 * /admin/settings/members, on 2026-12-22. The old address was never
 * pushed, so it has no redirect: no code links to it or refreshes it, and
 * its folder is gone.
 */
describe("the Workspace members address", () => {
  it("is /admin/settings/members, and no code names /admin/settings/team", () => {
    const naming = codeFiles().filter(
      (file) =>
        file !== "shared/lib/admin-addresses.test.ts" &&
        /\/admin\/settings\/team\b/.test(readFileSync(join(ROOT, file), "utf8"))
    );
    expect(naming).toEqual([]);
    const settings = join("app", "(protected)", "admin", "settings");
    expect(existsSync(join(ROOT, settings, "team"))).toBe(false);
    expect(existsSync(join(ROOT, settings, "members", "page.tsx"))).toBe(true);
  });
});
