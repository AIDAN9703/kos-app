import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";
import type { Role } from "@/shared/lib/auth/permissions";

/**
 * The admin two-factor step-up (rule 13.2, ARCHITECTURE section 9): while an
 * admin's session hasn't passed a code, the data layer sees them without the
 * admin role, and pages send them to /admin/two-factor.
 */

type Store = { type: string; phase: string; url: { pathname: string; search: string } };

const state = vi.hoisted(() => ({
  session: null as AppSession | null,
  store: null as Store | null,
  cookieHeader: "",
  jar: [] as { name: string; value: string }[],
  lastHeaders: null as Headers | null,
}));

vi.mock("react", () => ({ cache: <T>(fn: T) => fn }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: state.cookieHeader, "x-test": "1" }),
  cookies: async () => ({ getAll: () => state.jar }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/dist/server/app-render/work-unit-async-storage.external", () => ({
  workUnitAsyncStorage: { getStore: () => state.store },
}));
vi.mock("@/shared/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        state.lastHeaders = headers;
        return state.session;
      },
    },
  },
}));

import * as utils from "@/shared/lib/utils/auth-utils";

function sessionFor(
  roles: Role[],
  opts: { enabled?: boolean; stamp?: Date | null } = {}
): AppSession {
  return {
    user: {
      id: "u1",
      email: "admin@example.com",
      name: "Admin",
      firstName: null,
      lastName: null,
      profileImage: null,
      phoneNumber: null,
      phoneVerified: false,
      emailVerified: true,
      twoFactorEnabled: opts.enabled ?? false,
      roles,
      isAdmin: roles.includes("admin"),
      isBroker: roles.includes("broker"),
      isOwner: false,
      isCaptain: false,
      isCrew: false,
    },
    session: {
      id: "s1",
      expiresAt: new Date(),
      impersonatedBy: null,
      twoFactorVerifiedAt: opts.stamp ?? null,
    },
  };
}

/** A page render of `pathname` (the router's _rsc parameter included, as on a client navigation). */
function rendering(pathname: string, search = ""): Store {
  return { type: "request", phase: "render", url: { pathname, search } };
}

const twoFactorFor = (path: string) =>
  `REDIRECT /admin/two-factor?callbackUrl=${encodeURIComponent(path)}`;

beforeEach(() => {
  state.store = rendering("/admin/trips/abc", "?tab=money&_rsc=xyz");
  state.cookieHeader = "old=1";
  state.jar = [
    { name: "better-auth.session_token", value: "tok.sig+/=" },
    { name: "gone", value: "" },
  ];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("with REQUIRE_ADMIN_2FA off (dev)", () => {
  beforeEach(() => vi.stubEnv("REQUIRE_ADMIN_2FA", ""));

  it("changes nothing for an admin without two-factor", async () => {
    state.session = sessionFor(["admin"]);
    expect((await utils.assertCan({ payment: ["refund"] })).isAdmin).toBe(true);
    await expect(utils.requireAdmin()).resolves.toBeTruthy();
  });

  it("never asks for a code, however old the last one", async () => {
    const stamp = new Date(Date.now() - 30 * 24 * 3_600_000);
    state.session = sessionFor(["admin"], { enabled: true, stamp });
    expect(utils.pendingAdminStepUp(state.session)).toBeNull();
    await expect(utils.requireAdmin()).resolves.toBeTruthy();
  });
});

describe("with REQUIRE_ADMIN_2FA=1 (production)", () => {
  beforeEach(() => vi.stubEnv("REQUIRE_ADMIN_2FA", "1"));

  it("sends Better Auth the cookies as this request has them now", async () => {
    state.session = sessionFor(["customer"]);
    await utils.getSession();
    expect(state.lastHeaders?.get("cookie")).toBe("better-auth.session_token=tok.sig%2B%2F%3D");
    expect(state.lastHeaders?.get("x-test")).toBe("1");
  });

  describe("the data layer", () => {
    beforeEach(() => {
      // A server action: callers get StepUpRequired back, never a redirect.
      state.store = { type: "request", phase: "action", url: { pathname: "/admin", search: "" } };
    });

    it("refuses an admin-only statement with StepUpRequired (verify) until a code is entered", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toBeInstanceOf(
        utils.StepUpRequired
      );
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toMatchObject({
        step: "verify",
        status: 403,
      });
    });

    it("asks an admin who hasn't set it up to enroll", async () => {
      state.session = sessionFor(["admin"]);
      await expect(utils.assertCan({ trip: ["view"] })).rejects.toMatchObject({ step: "enroll" });
    });

    it("leaves an admin who is also a broker the broker's powers only", async () => {
      state.session = sessionFor(["admin", "broker"], { enabled: true });
      const user = await utils.assertCan({ trip: ["view"] });
      expect(user.isAdmin).toBe(false);
      expect(user.roles).toEqual(["broker"]);
      expect(utils.can(user, { trip: ["view-all"] })).toBe(false);
      await expect(utils.assertCan({ trip: ["view-all"] })).rejects.toBeInstanceOf(
        utils.StepUpRequired
      );
    });

    it("downgrades in assertSignedIn too", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      const user = await utils.assertSignedIn();
      expect(user.isAdmin).toBe(false);
      expect(user.roles).toEqual(["customer"]);
    });

    it("lets a session that passed a code through", async () => {
      state.session = sessionFor(["admin"], { enabled: true, stamp: new Date() });
      expect((await utils.assertCan({ payment: ["refund"] })).isAdmin).toBe(true);
    });

    it("asks for a code again once the step-up is more than 12 hours old", async () => {
      const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
      state.session = sessionFor(["admin"], { enabled: true, stamp: hoursAgo(11) });
      expect((await utils.assertCan({ payment: ["refund"] })).isAdmin).toBe(true);
      state.session = sessionFor(["admin"], { enabled: true, stamp: hoursAgo(13) });
      expect(utils.pendingAdminStepUp(state.session)).toBe("verify");
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toMatchObject({
        step: "verify",
      });
      // An admin who is also a broker keeps the broker's powers meanwhile.
      state.session = sessionFor(["admin", "broker"], { enabled: true, stamp: hoursAgo(13) });
      expect((await utils.assertCan({ trip: ["view"] })).roles).toEqual(["broker"]);
    });

    it("asks a stamped session to enroll again once two-factor is off", async () => {
      state.session = sessionFor(["admin"], { enabled: false, stamp: new Date() });
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toMatchObject({
        step: "enroll",
      });
    });

    it("refuses someone who isn't an admin plainly", async () => {
      state.session = sessionFor(["broker"]);
      const refusal = utils.assertCan({ payment: ["refund"] });
      await expect(refusal).rejects.toBeInstanceOf(Error);
      await expect(refusal).rejects.not.toBeInstanceOf(utils.StepUpRequired);
    });
  });

  describe("a page rendering (a client-side navigation skips the admin layout)", () => {
    it("redirects an admin-only read to the code screen, coming back after", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toThrow(
        twoFactorFor("/admin/trips/abc?tab=money")
      );
    });

    it("doesn't redirect the code screen to itself", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      state.store = rendering("/admin/two-factor", "?callbackUrl=%2Fadmin");
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toBeInstanceOf(
        utils.StepUpRequired
      );
    });

    it("never redirects outside a render, like after()", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      state.store = { type: "request", phase: "after", url: { pathname: "/admin", search: "" } };
      await expect(utils.assertCan({ payment: ["refund"] })).rejects.toBeInstanceOf(
        utils.StepUpRequired
      );
    });
  });

  describe("requireAdmin and requireBrokerPortal", () => {
    it("lets a session that passed a code in", async () => {
      state.session = sessionFor(["admin"], { enabled: true, stamp: new Date() });
      await expect(utils.requireAdmin()).resolves.toBeTruthy();
    });

    it("sends an admin whose code is more than 12 hours old back to the code screen; /brokers stays open to a broker", async () => {
      const stamp = new Date(Date.now() - 13 * 3_600_000);
      state.session = sessionFor(["admin"], { enabled: true, stamp });
      await expect(utils.requireAdmin()).rejects.toThrow(
        twoFactorFor("/admin/trips/abc?tab=money")
      );
      state.store = rendering("/brokers");
      state.session = sessionFor(["admin", "broker"], { enabled: true, stamp });
      await expect(utils.requireBrokerPortal()).resolves.toBeTruthy();
    });

    it("sends a pending admin to /admin/two-factor with the page as callbackUrl, minus _rsc", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      await expect(utils.requireAdmin()).rejects.toThrow(
        twoFactorFor("/admin/trips/abc?tab=money")
      );
    });

    it("lets the two-factor page itself render", async () => {
      state.session = sessionFor(["admin"], { enabled: true });
      state.store = rendering("/admin/two-factor", "?callbackUrl=%2Fadmin");
      await expect(utils.requireAdmin()).resolves.toBeTruthy();
      state.store = rendering("/admin/two-factor/");
      await expect(utils.requireAdmin()).resolves.toBeTruthy();
    });

    it("never redirects when the path is unknown, and says so in the log", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      state.session = sessionFor(["admin"], { enabled: true });
      state.store = null;
      await expect(utils.requireAdmin()).resolves.toBeTruthy();
      expect(log).toHaveBeenCalledOnce();
    });

    it("sends an admin who isn't a broker through two-factor for /brokers; a broker passes", async () => {
      state.store = rendering("/brokers");
      state.session = sessionFor(["admin"], { enabled: true });
      await expect(utils.requireBrokerPortal()).rejects.toThrow(twoFactorFor("/brokers"));
      state.session = sessionFor(["admin", "broker"], { enabled: true });
      await expect(utils.requireBrokerPortal()).resolves.toBeTruthy();
    });

    it("sends a stale session to sign in, coming back to the page, minus _rsc", async () => {
      state.session = null;
      await expect(utils.requireAdmin()).rejects.toThrow(
        `REDIRECT /sign-in?callbackUrl=${encodeURIComponent("/admin/trips/abc?tab=money")}`
      );
      state.store = null;
      await expect(utils.requireOwner()).rejects.toThrow(/^REDIRECT \/sign-in$/);
    });

    it("sends someone who isn't an admin to /403", async () => {
      state.session = sessionFor(["broker"]);
      await expect(utils.requireAdmin()).rejects.toThrow("REDIRECT /403");
    });
  });
});
