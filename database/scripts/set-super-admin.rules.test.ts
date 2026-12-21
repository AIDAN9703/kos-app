import { describe, expect, it } from "vitest";
import {
  PROD_BRANCH,
  Refusal,
  directHost,
  held,
  resolveTarget,
  roleChange,
  sameEndpoint,
  storedRoles,
} from "./set-super-admin.rules";

const PROD = "postgresql://u:p@ep-prod-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const TRIAL = "postgresql://u:p@ep-trial-456-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const PROD_HOST = "ep-prod-123.us-east-1.aws.neon.tech";
const env = { DATABASE_URL: TRIAL, PROD_DATABASE_URL: PROD };
const onRelease = () => PROD_BRANCH;
const neverAsked = () => {
  throw new Error("the branch was asked for");
};

describe("directHost and sameEndpoint", () => {
  it("drops Neon's -pooler, the case and a trailing dot", () => {
    expect(directHost("EP-Prod-123-pooler.us-east-1.aws.neon.tech.")).toBe(PROD_HOST);
  });

  it("matches a Neon endpoint by its id, pooled or not", () => {
    expect(sameEndpoint("ep-prod-123-pooler.us-east-1.aws.neon.tech", PROD_HOST)).toBe(true);
    expect(sameEndpoint("ep-prod-123.c-2.us-east-1.aws.neon.tech", PROD_HOST)).toBe(true);
    expect(sameEndpoint("ep-trial-456.us-east-1.aws.neon.tech", PROD_HOST)).toBe(false);
  });

  it("compares any other host whole", () => {
    expect(sameEndpoint("db.example.com", "DB.example.com")).toBe(true);
    expect(sameEndpoint("db.example.com", "db.example.org")).toBe(false);
  });
});

describe("resolveTarget without --prod", () => {
  it("is DATABASE_URL on its direct host, and never asks for the branch", () => {
    const target = resolveTarget({ prod: false, env, branch: neverAsked });
    expect(target.label).toBe("DATABASE_URL");
    expect(target.url.hostname).toBe("ep-trial-456.us-east-1.aws.neon.tech");
  });

  it("refuses the prod host, pooled or direct", () => {
    for (const url of [PROD, PROD.replace("-pooler", "")]) {
      expect(() =>
        resolveTarget({ prod: false, env: { ...env, DATABASE_URL: url }, branch: neverAsked })
      ).toThrow(/Prod runs with --prod only/);
    }
  });

  it("refuses when the prod host can't be ruled out", () => {
    expect(() =>
      resolveTarget({ prod: false, env: { DATABASE_URL: TRIAL }, branch: neverAsked })
    ).toThrow(/can't be ruled out/);
  });

  it("refuses --confirm-prod on its own, an unset URL and one that isn't a URL", () => {
    expect(() =>
      resolveTarget({ prod: false, confirmProd: PROD_HOST, env, branch: neverAsked })
    ).toThrow(/goes with --prod/);
    expect(() =>
      resolveTarget({ prod: false, env: { PROD_DATABASE_URL: PROD }, branch: neverAsked })
    ).toThrow(/DATABASE_URL is not set/);
    expect(() =>
      resolveTarget({ prod: false, env: { ...env, DATABASE_URL: "nonsense" }, branch: neverAsked })
    ).toThrow(/not a valid URL/);
  });

  it("never puts a URL in a refusal", () => {
    for (const bad of [{ ...env, DATABASE_URL: PROD }, { DATABASE_URL: TRIAL }]) {
      try {
        resolveTarget({ prod: false, env: bad, branch: neverAsked });
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(Refusal);
        expect((error as Error).message).not.toMatch(/postgresql:|u:p@/);
      }
    }
  });
});

describe("resolveTarget with --prod", () => {
  it("is PROD_DATABASE_URL when its host is typed back from the release branch", () => {
    for (const typed of [
      PROD_HOST,
      ` ${PROD_HOST.toUpperCase()} `,
      "ep-prod-123-pooler.us-east-1.aws.neon.tech",
    ]) {
      const target = resolveTarget({ prod: true, confirmProd: typed, env, branch: onRelease });
      expect(target.label).toBe("prod");
      expect(target.url.hostname).toBe(PROD_HOST);
    }
  });

  it("doesn't need DATABASE_URL", () => {
    const target = resolveTarget({
      prod: true,
      confirmProd: PROD_HOST,
      env: { PROD_DATABASE_URL: PROD },
      branch: onRelease,
    });
    expect(target.url.hostname).toBe(PROD_HOST);
  });

  it("refuses without the host typed back, before it asks for the branch", () => {
    expect(() => resolveTarget({ prod: true, env, branch: neverAsked })).toThrow(
      /--confirm-prod=<prod host>/
    );
  });

  it("refuses another host typed back, the trial's included", () => {
    for (const typed of ["ep-trial-456.us-east-1.aws.neon.tech", "", "prod"]) {
      expect(() =>
        resolveTarget({ prod: true, confirmProd: typed, env, branch: neverAsked })
      ).toThrow(/doesn't match/);
    }
  });

  it("refuses from any branch but the release branch, and names it", () => {
    expect(() =>
      resolveTarget({ prod: true, confirmProd: PROD_HOST, env, branch: () => "dev" })
    ).toThrow("Prod is changed from main only (this is dev).");
  });

  it("refuses when PROD_DATABASE_URL is unset", () => {
    expect(() =>
      resolveTarget({
        prod: true,
        confirmProd: PROD_HOST,
        env: { DATABASE_URL: TRIAL },
        branch: onRelease,
      })
    ).toThrow(/PROD_DATABASE_URL is not set/);
  });
});

describe("held and storedRoles", () => {
  it("keeps the roles that mean something, once each, sorted", () => {
    expect(held(["superadmin", " admin ", "customer", "", "admin"])).toEqual([
      "admin",
      "superadmin",
    ]);
    expect(held(["customer"])).toEqual([]);
  });

  it("stores customer when nothing is held", () => {
    expect(storedRoles([])).toBe("customer");
    expect(storedRoles(["admin", "superadmin"])).toBe("admin,superadmin");
  });
});

describe("roleChange", () => {
  it("gives super admin with admin to a guest", () => {
    for (const stored of ["customer", "", null]) {
      expect(roleChange(stored, false)).toEqual({
        before: [],
        after: ["admin", "superadmin"],
        stored: "admin,superadmin",
        summary: "Roles changed: added Admin, Super admin",
      });
    }
  });

  it("adds only super admin to an admin, and keeps every other role", () => {
    expect(roleChange("admin", false)).toMatchObject({
      stored: "admin,superadmin",
      summary: "Roles changed: added Super admin",
    });
    expect(roleChange("captain,admin", false)).toMatchObject({
      before: ["admin", "captain"],
      after: ["admin", "captain", "superadmin"],
      stored: "admin,captain,superadmin",
    });
  });

  it("takes a department role off when it gives super admin, and says so", () => {
    expect(roleChange("ops", false)).toEqual({
      before: ["ops"],
      after: ["admin", "superadmin"],
      stored: "admin,superadmin",
      summary: "Roles changed: added Admin, Super admin; removed Operations",
      note: "Operations comes off: it stands alone on a login, and a super admin does all it did.",
    });
    expect(roleChange("finance,captain", false)).toMatchObject({
      after: ["admin", "captain", "superadmin"],
      stored: "admin,captain,superadmin",
      summary: "Roles changed: added Admin, Super admin; removed Finance",
    });
    expect(roleChange("marketing", false)?.stored).toBe("admin,superadmin");
    // Nothing comes off a login without one.
    expect(roleChange("admin", false)).not.toHaveProperty("note");
  });

  it("takes super admin away and keeps admin", () => {
    expect(roleChange("admin,superadmin", true)).toEqual({
      before: ["admin", "superadmin"],
      after: ["admin"],
      stored: "admin",
      summary: "Roles changed: removed Super admin",
    });
  });

  it("is null when there is nothing to do", () => {
    expect(roleChange("admin,superadmin", false)).toBeNull();
    expect(roleChange("superadmin", false)).toBeNull();
    expect(roleChange("admin", true)).toBeNull();
    expect(roleChange(null, true)).toBeNull();
  });
});
