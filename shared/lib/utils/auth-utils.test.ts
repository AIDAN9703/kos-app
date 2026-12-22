import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";
import { holdsAdminPortal, type Role } from "@/shared/lib/auth/permissions";
import { AccessDenied } from "@/shared/lib/errors";

/** The doors server code goes through: the session, the data layer's checks, and the page guards. */

type Store = { type: string; url: { pathname: string; search: string } };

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
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { ADMIN_NOT_FOR_ROLE_HREF } from "@/shared/lib/constants/navigation-data";

function sessionFor(roles: Role[], o: { isOwner?: boolean } = {}): AppSession {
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
      roles,
      isStaff: holdsAdminPortal(roles),
      isAdmin: roles.includes("admin"),
      isSuperAdmin: roles.includes("superadmin"),
      isBroker: roles.includes("broker"),
      isOwner: o.isOwner ?? false,
      isCaptain: roles.includes("captain"),
      isCrew: roles.includes("crew"),
    },
    session: { id: "s1", expiresAt: new Date(), impersonatedBy: null },
  };
}

/** A page render of `pathname` (the router's _rsc parameter included, as on a client navigation). */
function rendering(pathname: string, search = ""): Store {
  return { type: "request", url: { pathname, search } };
}

beforeEach(() => {
  state.store = rendering("/admin/trips/abc", "?tab=money&_rsc=xyz");
  state.cookieHeader = "old=1";
  state.jar = [
    { name: "better-auth.session_token", value: "tok.sig+/=" },
    { name: "gone", value: "" },
  ];
});

it("sends Better Auth the cookies as this request has them now", async () => {
  state.session = sessionFor(["customer"]);
  await utils.getSession();
  expect(state.lastHeaders?.get("cookie")).toBe("better-auth.session_token=tok.sig%2B%2F%3D");
  expect(state.lastHeaders?.get("x-test")).toBe("1");
});

describe("the data layer", () => {
  it("lets an admin do what the admin role allows", async () => {
    state.session = sessionFor(["admin"]);
    expect((await utils.assertCan({ payment: ["correct"] })).isAdmin).toBe(true);
  });

  it("hands back a super admin with both roles", async () => {
    state.session = sessionFor(["admin", "superadmin"]);
    const user = await utils.assertCan({ payment: ["refund"] });
    expect(user.roles).toEqual(["admin", "superadmin"]);
    expect(user.isSuperAdmin).toBe(true);
  });

  it("refuses someone the statement isn't for", async () => {
    state.session = sessionFor(["broker"]);
    await expect(utils.assertCan({ payment: ["correct"] })).rejects.toMatchObject({
      name: "AccessDenied",
      status: 403,
    });
  });

  it("refuses a request with no session as not signed in", async () => {
    state.session = null;
    await expect(utils.assertSignedIn()).rejects.toBeInstanceOf(AccessDenied);
    await expect(utils.assertCan({ trip: ["view"] })).rejects.toMatchObject({ status: 401 });
  });
});

describe("the page guards", () => {
  it("let an admin into the admin, and an admin who isn't a broker into /brokers", async () => {
    state.session = sessionFor(["admin"]);
    await expect(utils.requireStaffPortal()).resolves.toBeTruthy();
    state.store = rendering("/brokers");
    await expect(utils.requireBrokerPortal()).resolves.toBeTruthy();
  });

  it("let every login whose roles open the admin portal in, super admins included", async () => {
    for (const roles of [["admin"], ["admin", "superadmin"], ["superadmin"]] as Role[][]) {
      state.session = sessionFor(roles);
      expect(state.session.user.isStaff).toBe(true);
      await expect(utils.requireStaffPortal()).resolves.toBeTruthy();
    }
  });

  it("send someone who isn't staff to /403", async () => {
    for (const roles of [["broker"], ["captain"], ["crew"], ["customer"]] as Role[][]) {
      state.session = sessionFor(roles);
      await expect(utils.requireStaffPortal()).rejects.toThrow("REDIRECT /403");
      await expect(utils.requirePage({ trip: ["view"] })).rejects.toThrow("REDIRECT /403");
    }
  });

  it("send a stale session to sign in, coming back to the page, minus _rsc", async () => {
    state.session = null;
    await expect(utils.requireStaffPortal()).rejects.toThrow(
      `REDIRECT /sign-in?callbackUrl=${encodeURIComponent("/admin/trips/abc?tab=money")}`
    );
    state.store = null;
    await expect(utils.requireAuth()).rejects.toThrow(/^REDIRECT \/sign-in$/);
  });
});

describe("requirePage", () => {
  it("lets admins and super admins open every admin page's main door, as today", async () => {
    for (const roles of [["admin"], ["admin", "superadmin"]] as Role[][]) {
      state.session = sessionFor(roles);
      for (const [page, anyOf] of Object.entries(ADMIN_PAGE_ACCESS)) {
        await expect(
          utils.requirePage(...anyOf),
          `${roles.join(",")} ${page}`
        ).resolves.toMatchObject({ user: { roles } });
      }
    }
  });

  it("sends staff whose role holds none of a page's permissions to the not-for-your-role page", async () => {
    state.session = sessionFor(["admin"]);
    // A plain admin doesn't hold settings:edit or company:view.
    await expect(utils.requirePage({ settings: ["edit"] })).rejects.toThrow(
      `REDIRECT ${ADMIN_NOT_FOR_ROLE_HREF}`
    );
    await expect(utils.requirePage({ company: ["view"] }, { settings: ["edit"] })).rejects.toThrow(
      `REDIRECT ${ADMIN_NOT_FOR_ROLE_HREF}`
    );
    // Any one of them is enough.
    await expect(
      utils.requirePage({ company: ["view"] }, { trip: ["view-all"] })
    ).resolves.toBeTruthy();
    state.session = sessionFor(["admin", "superadmin"]);
    await expect(utils.requirePage({ settings: ["edit"] })).resolves.toBeTruthy();
  });

  it("is mayOpenPage: any one request, and nothing asked is open", () => {
    const admin = sessionFor(["admin"]).user;
    expect(utils.mayOpenPage(admin, [])).toBe(true);
    expect(utils.mayOpenPage(admin, [{ team: ["manage"] }, { trip: ["view"] }])).toBe(true);
    expect(utils.mayOpenPage(admin, [{ team: ["manage"] }])).toBe(false);
  });
});

describe("someone at a door that isn't theirs", () => {
  it("goes to their own area from the broker portal", async () => {
    state.store = rendering("/brokers");
    state.session = sessionFor(["customer"], { isOwner: true });
    await expect(utils.requireBrokerPortal()).rejects.toThrow(/^REDIRECT \/owner$/);
    state.session = sessionFor(["captain"]);
    await expect(utils.requireBrokerPortal()).rejects.toThrow(/^REDIRECT \/profile\/captain$/);
    state.session = sessionFor(["crew"]);
    await expect(utils.requireBrokerPortal()).rejects.toThrow(/^REDIRECT \/profile\/crew$/);
    state.session = sessionFor(["customer"]);
    await expect(utils.requireBrokerPortal()).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("sends staff whose role sees no trips (Marketing) to their own first page, and lets the rest in", async () => {
    state.store = rendering("/brokers");
    state.session = sessionFor(["marketing"]);
    await expect(utils.requireBrokerPortal()).rejects.toThrow(
      /^REDIRECT \/admin\/marketing\/campaigns$/
    );
    for (const roles of [["admin"], ["admin", "superadmin"], ["ops"], ["finance"]] as Role[][]) {
      state.session = sessionFor(roles);
      await expect(utils.requireBrokerPortal(), roles.join()).resolves.toBeTruthy();
    }
  });

  it("goes to their own area from the captain dashboard, else the profile", async () => {
    state.store = rendering("/profile/captain");
    state.session = sessionFor(["broker"]);
    await expect(utils.requireCaptain()).rejects.toThrow(/^REDIRECT \/brokers$/);
    state.session = sessionFor(["admin"]);
    await expect(utils.requireCaptain()).rejects.toThrow(/^REDIRECT \/admin$/);
    state.session = sessionFor(["customer"]);
    await expect(utils.requireCaptain()).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("goes to their own area from the crew page, else the profile", async () => {
    state.store = rendering("/profile/crew");
    state.session = sessionFor(["captain"]);
    await expect(utils.requireCrew()).rejects.toThrow(/^REDIRECT \/profile\/captain$/);
    state.session = sessionFor(["admin"]);
    await expect(utils.requireCrew()).rejects.toThrow(/^REDIRECT \/admin$/);
    state.session = sessionFor(["customer"]);
    await expect(utils.requireCrew()).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("is let in where they belong", async () => {
    state.session = sessionFor(["crew"]);
    await expect(utils.requireCrew()).resolves.toBeTruthy();
    // A captain who is crew too keeps the crew page.
    state.session = sessionFor(["captain", "crew"]);
    await expect(utils.requireCrew()).resolves.toBeTruthy();
    state.session = sessionFor(["captain"]);
    await expect(utils.requireCaptain()).resolves.toBeTruthy();
    state.session = sessionFor(["broker"]);
    await expect(utils.requireBrokerPortal()).resolves.toBeTruthy();
  });
});

describe("currentRequestParam", () => {
  it("reads one search param of the page being rendered", () => {
    state.store = rendering("/sign-in", "?callbackUrl=%2Fbookings%2Fb1%3Fx%3D1&_rsc=xyz");
    expect(utils.currentRequestParam("callbackUrl")).toBe("/bookings/b1?x=1");
    expect(utils.currentRequestParam("email")).toBeNull();
  });

  it("is null with no request store", () => {
    state.store = null;
    expect(utils.currentRequestParam("callbackUrl")).toBeNull();
  });
});
