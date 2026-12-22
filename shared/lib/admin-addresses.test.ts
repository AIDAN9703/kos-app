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
 * Campaigns, the Mailing list and the Blog are the Marketing pill's, under
 * /admin/marketing (PORTALS 3.4), since 2026-12-22. Their Settings addresses
 * only redirect (the Mailing list's was never pushed, so it has none): no
 * code links to them, refreshes them or sends them in an alert.
 */
const OLD_SETTINGS = [
  "/admin/settings/campaigns",
  "/admin/settings/blog",
  "/admin/settings/mailing-list",
];

/**
 * Every old Campaigns and Blog page, and the one helper it must send through
 * (features/marketing/domain/old-addresses.ts, whose test checks each
 * target with its id and query). `id`: the page passes its id first.
 */
const MARKETING_HELPERS = [
  "oldCampaignsTarget",
  "oldCampaignTarget",
  "oldBlogTarget",
  "oldNewPostTarget",
  "oldPostTarget",
] as const;

const MARKETING_REDIRECTS: Record<
  string,
  { helper: (typeof MARKETING_HELPERS)[number]; id: boolean }
> = {
  // The Settings addresses (2026-12-21 to 2026-12-22).
  "app/(protected)/admin/settings/campaigns/page.tsx": { helper: "oldCampaignsTarget", id: false },
  "app/(protected)/admin/settings/campaigns/[id]/page.tsx": {
    helper: "oldCampaignTarget",
    id: true,
  },
  "app/(protected)/admin/settings/blog/page.tsx": { helper: "oldBlogTarget", id: false },
  "app/(protected)/admin/settings/blog/create/page.tsx": { helper: "oldNewPostTarget", id: false },
  "app/(protected)/admin/settings/blog/[id]/edit/page.tsx": { helper: "oldPostTarget", id: true },
  // The addresses before those.
  "app/(protected)/admin/marketing/[id]/page.tsx": { helper: "oldCampaignTarget", id: true },
  "app/(protected)/admin/blog/page.tsx": { helper: "oldBlogTarget", id: false },
  "app/(protected)/admin/blog/create/page.tsx": { helper: "oldNewPostTarget", id: false },
  "app/(protected)/admin/blog/[id]/edit/page.tsx": { helper: "oldPostTarget", id: true },
};

/** The redirect pages at the old Settings addresses, and nothing else under them. */
const SETTINGS_REDIRECTS = Object.keys(MARKETING_REDIRECTS).filter((file) =>
  file.startsWith("app/(protected)/admin/settings/")
);

describe("the old Settings addresses of Marketing's sections", () => {
  it("are named by no code", () => {
    const naming = codeFiles().filter((file) => {
      if (file === "shared/lib/admin-addresses.test.ts") return false;
      const text = readFileSync(join(ROOT, file), "utf8");
      return OLD_SETTINGS.some((old) => text.includes(old));
    });
    expect(naming).toEqual([]);
  });

  it("keep only their redirect pages", () => {
    expect(SETTINGS_REDIRECTS).toHaveLength(5);
    const left = ["campaigns", "blog", "mailing-list"].flatMap((name) => {
      const folder = join("app", "(protected)", "admin", "settings", name);
      if (!existsSync(join(ROOT, folder))) return [];
      return readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => join(folder, file).split("\\").join("/"));
    });
    expect(left.sort()).toEqual([...SETTINGS_REDIRECTS].sort());
  });
});

describe("every old Campaigns and Blog page", () => {
  it("redirects through its own helper, with its id and query, and no other", () => {
    for (const [file, { helper, id }] of Object.entries(MARKETING_REDIRECTS)) {
      const text = readFileSync(join(ROOT, file), "utf8");
      expect(text, file).toContain('from "@/features/marketing/domain/old-addresses"');
      expect(text, file).toContain(`redirect(${helper}(`);
      // The id first where the address has one; the query always.
      expect(text, file).toContain(id ? `${helper}(id, query)` : `${helper}(await searchParams)`);
      const called = MARKETING_HELPERS.filter((name) => text.includes(`${name}(`));
      expect(called, file).toEqual([helper]);
      // No target written out by hand beside it.
      expect(text, file).not.toMatch(/["`]\/admin\//);
    }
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
