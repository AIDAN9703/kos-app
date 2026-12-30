import { describe, expect, it } from "vitest";
import { readiness, repoSlug, takesAway } from "./release.rules";

describe("readiness", () => {
  it("is ready once the checks passed and the dev site built", () => {
    expect(readiness({ checks: "success", build: "success" })).toEqual({ is: "ready" });
  });

  it("waits while either is unfinished", () => {
    expect(readiness({ checks: null, build: "success" }).is).toBe("wait");
    expect(readiness({ checks: undefined, build: undefined }).is).toBe("wait");
    expect(readiness({ checks: "success", build: "pending" }).is).toBe("wait");
  });

  it("stops on a failed or cancelled check and on a failed build", () => {
    expect(readiness({ checks: "failure", build: "success" }).is).toBe("stop");
    expect(readiness({ checks: "cancelled", build: "pending" }).is).toBe("stop");
    expect(readiness({ checks: "success", build: "failure" }).is).toBe("stop");
    expect(readiness({ checks: null, build: "error" }).is).toBe("stop");
  });
});

describe("takesAway", () => {
  it("is empty for a migration that only adds", () => {
    const sql = `ALTER TABLE "customer" ADD COLUMN "nickname" text;--> statement-breakpoint
CREATE INDEX "customer_nickname_idx" ON "customer" USING btree ("nickname");--> statement-breakpoint
ALTER TABLE "region" DROP CONSTRAINT "region_id_valid";--> statement-breakpoint
INSERT INTO "region" ("id") VALUES ('hamptons') ON CONFLICT DO NOTHING;`;
    expect(takesAway(sql)).toEqual([]);
  });

  it("names what removes, renames or tightens", () => {
    const sql = `-- a comment that says DROP TABLE
ALTER TABLE "boat" DROP COLUMN "old_price";--> statement-breakpoint
ALTER TABLE "boat" RENAME COLUMN "a" TO "b";--> statement-breakpoint
ALTER TABLE "boat" ALTER COLUMN "length" SET DATA TYPE numeric;--> statement-breakpoint
ALTER TABLE "boat" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
DROP TABLE "legacy_booking";`;
    expect(takesAway(sql)).toEqual([
      'ALTER TABLE "boat" DROP COLUMN "old_price";',
      'ALTER TABLE "boat" RENAME COLUMN "a" TO "b";',
      'ALTER TABLE "boat" ALTER COLUMN "length" SET DATA TYPE numeric;',
      'ALTER TABLE "boat" ALTER COLUMN "name" SET NOT NULL;',
      'DROP TABLE "legacy_booking";',
    ]);
  });
});

describe("repoSlug", () => {
  it("reads owner/name from an https or ssh GitHub remote", () => {
    expect(repoSlug("https://github.com/acme/site.git\n")).toBe("acme/site");
    expect(repoSlug("git@github.com:acme/site.git")).toBe("acme/site");
    expect(repoSlug("https://github.com/acme/site")).toBe("acme/site");
    expect(repoSlug("https://example.com/acme/site.git")).toBeNull();
  });
});
