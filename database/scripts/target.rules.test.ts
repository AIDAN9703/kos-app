import { describe, expect, it } from "vitest";
import { Refusal, deployTarget } from "./target.rules";

const LIVE = "postgresql://u:p@ep-prod-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const build = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" };

/** A release migrates the live database from Vercel's production build of main, and from nowhere else. */
describe("deployTarget", () => {
  it("is the build's own database, on its direct host, for the production build of main", () => {
    const target = deployTarget({ ...build, DATABASE_URL: LIVE });
    expect("url" in target && target.url.hostname).toBe("ep-prod-123.us-east-1.aws.neon.tech");
  });

  it("changes nothing for the dev site's build or any other preview", () => {
    for (const VERCEL_ENV of ["preview", "development", undefined]) {
      const target = deployTarget({ ...build, VERCEL_ENV, VERCEL_GIT_COMMIT_REF: "dev" });
      expect(target).toEqual({ skip: expect.stringContaining("no database change") });
    }
  });

  it("is refused outside Vercel's build", () => {
    expect(() => deployTarget({ ...build, VERCEL: undefined, DATABASE_URL: LIVE })).toThrow(
      /Vercel's build only/
    );
  });

  it("is refused for a production build of another branch, or of none", () => {
    for (const VERCEL_GIT_COMMIT_REF of ["dev", "", undefined]) {
      expect(() => deployTarget({ ...build, VERCEL_GIT_COMMIT_REF, DATABASE_URL: LIVE })).toThrow(
        /from main only/
      );
    }
  });

  it("is refused without a database, and never says the URL", () => {
    expect(() => deployTarget(build)).toThrow(Refusal);
    try {
      deployTarget({ ...build, DATABASE_URL: "nonsense://secret" });
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  });
});
