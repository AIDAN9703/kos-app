import { describe, expect, it } from "vitest";

import { isClientModule, modulesReachedFrom } from "@/test/module-graph";
import { toSessionUser } from "@/shared/lib/auth/session-user";
import {
  afterSignInPath,
  landingFor,
  mustCompleteAccount,
  staffHomeHref,
  wrongDoorPath,
} from "./landing";

/** Where signing in takes each person: the plan's table, two-role logins, and the callback rule. */

type Flags = {
  isStaff: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string | null;
};

/** A guest whose account has a name and a phone number. */
const NOBODY: Flags = {
  isStaff: false,
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
  firstName: "Maria",
  lastName: "Lopez",
  phoneNumber: "+13055550100",
};
const who = (flags: Partial<Flags>): Flags => ({ ...NOBODY, ...flags });

const superAdmin = who({ isStaff: true });
const admin = who({ isStaff: true });
const broker = who({ isBroker: true });
const owner = who({ isOwner: true });
const captain = who({ isCaptain: true });
const crew = who({ isCrew: true });
const guest = who({});

describe("landingFor", () => {
  it("sends each role to its own area, with that area's name", () => {
    expect(landingFor(superAdmin)).toEqual({ href: "/admin", label: "Admin" });
    expect(landingFor(admin)).toEqual({ href: "/admin", label: "Admin" });
    expect(landingFor(broker)).toEqual({ href: "/brokers", label: "Broker portal" });
    // Owners and managers alike: isOwner is membership of an owner account that isn't KOS's.
    expect(landingFor(owner)).toEqual({ href: "/owner", label: "Owner portal" });
    expect(landingFor(captain)).toEqual({ href: "/profile/captain", label: "Captain dashboard" });
    expect(landingFor(crew)).toEqual({ href: "/profile/crew", label: "Crew trips" });
  });

  it("lands everyone whose roles open the admin portal on /admin, as a real sign-in builds them", () => {
    const row = { id: "u1", email: "someone@example.com", name: "Someone", emailVerified: true };
    for (const role of ["admin", "admin,superadmin", "superadmin"]) {
      expect(landingFor(toSessionUser({ ...row, role }, false)).href, role).toBe("/admin");
    }
    expect(landingFor(toSessionUser({ ...row, role: "broker" }, false)).href).toBe("/brokers");
    expect(landingFor(toSessionUser({ ...row, role: "customer" }, false)).href).toBe("/profile");
  });

  it("lands each staff role on its own first page: the Dashboard, or Marketing > Calendar for Marketing", () => {
    const row = { id: "u1", email: "someone@example.com", name: "Someone", emailVerified: true };
    const landing = (role: string) => landingFor(toSessionUser({ ...row, role }, false));
    for (const role of ["admin", "admin,superadmin", "superadmin", "ops", "finance"]) {
      expect(landing(role), role).toEqual({ href: "/admin", label: "Admin" });
    }
    expect(landing("marketing")).toEqual({ href: "/admin/marketing/calendar", label: "Admin" });
    // A callback still wins; without one, Marketing goes to its Calendar.
    const marketing = toSessionUser({ ...row, role: "marketing" }, false);
    expect(afterSignInPath(marketing, null)).toBe("/admin/marketing/calendar");
    expect(afterSignInPath(marketing, "/admin/marketing/blog")).toBe("/admin/marketing/blog");
  });

  it("answers the Dashboard for a staff role that opens it, and the first page of one that doesn't", () => {
    expect(staffHomeHref(["admin"])).toBe("/admin");
    expect(staffHomeHref(["superadmin"])).toBe("/admin");
    expect(staffHomeHref(["ops"])).toBe("/admin");
    expect(staffHomeHref(["finance"])).toBe("/admin");
    expect(staffHomeHref(["marketing"])).toBe("/admin/marketing/calendar");
    // Outside the staff portal there's no admin page of theirs: the admin's own door answers.
    expect(staffHomeHref(["broker"])).toBe("/admin");
  });

  it("sends guests to their profile", () => {
    expect(landingFor(guest)).toEqual({ href: "/profile", label: "Your profile" });
  });

  it("takes admin first, then broker, then owner, then the captain dashboard, then the crew page", () => {
    expect(landingFor(who({ isStaff: true, isBroker: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isStaff: true, isOwner: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isStaff: true, isCaptain: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isBroker: true, isOwner: true }))).toMatchObject({ href: "/brokers" });
    expect(landingFor(who({ isBroker: true, isCaptain: true }))).toMatchObject({
      href: "/brokers",
    });
    expect(landingFor(who({ isOwner: true, isCaptain: true }))).toMatchObject({ href: "/owner" });
    expect(
      landingFor({ isStaff: true, isBroker: true, isOwner: true, isCaptain: true, isCrew: true })
    ).toMatchObject({ href: "/admin" });
    // The captain dashboard lists the trips they're crew on too.
    expect(landingFor(who({ isCaptain: true, isCrew: true }))).toMatchObject({
      href: "/profile/captain",
    });
    expect(landingFor(who({ isBroker: true, isCrew: true }))).toMatchObject({ href: "/brokers" });
    expect(landingFor(who({ isOwner: true, isCrew: true }))).toMatchObject({ href: "/owner" });
  });
});

describe("afterSignInPath", () => {
  it("lets a page someone asked for win, with its query", () => {
    const booking = "/bookings/b1/details?start=2026-12-01T10%3A00&end=2026-12-01T14%3A00&guests=6";
    expect(afterSignInPath(admin, booking)).toBe(booking);
    expect(afterSignInPath(guest, "/owner-invite/tok123")).toBe("/owner-invite/tok123");
    expect(afterSignInPath(broker, "/profile/trips/KOS-1042")).toBe("/profile/trips/KOS-1042");
    expect(afterSignInPath(owner, "/list-your-boat/abc/photos?resume=1")).toBe(
      "/list-your-boat/abc/photos?resume=1"
    );
  });

  it("treats no callback, the home page and the sign-in pages as no callback", () => {
    for (const nothing of [undefined, null, "", "/", "/?x=1", "/#top"]) {
      expect(afterSignInPath(admin, nothing)).toBe("/admin");
    }
    for (const page of [
      "/sign-in",
      "/sign-in?callbackUrl=%2Fadmin",
      "/sign-in/",
      "/sign-up",
      "/forgot-password",
      "/reset-password?token=t",
      "/after-sign-in",
      "/after-sign-in?callbackUrl=%2Fsign-in",
    ]) {
      expect(afterSignInPath(broker, page)).toBe("/brokers");
    }
  });

  it("falls back to the area for somewhere off the site, and for encoded tricks", () => {
    for (const away of [
      "https://evil.com",
      "//evil.com",
      "/\\evil.com",
      "/\t/evil.com",
      "javascript:alert(1)",
      "/%2F%2Fevil.com",
      "/%5Cevil.com",
      "/%73ign-in",
      "/SIGN-IN",
      "/%E0%A4%A",
    ]) {
      expect(afterSignInPath(captain, away)).toBe("/profile/captain");
    }
  });

  it("matches the sign-in pages by whole path segment only", () => {
    expect(afterSignInPath(guest, "/sign-in-help")).toBe("/sign-in-help");
    expect(afterSignInPath(guest, "/news/how-to-sign-in")).toBe("/news/how-to-sign-in");
  });
});

describe("a guest whose account lacks a name or a phone number", () => {
  const booking = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";
  const noPhone = who({ phoneNumber: null });
  const noName = who({ firstName: null, lastName: null });
  const noLastName = who({ lastName: " " });

  it("gives them first, keeping the page asked for", () => {
    for (const lacking of [noPhone, noName, noLastName]) {
      expect(mustCompleteAccount(lacking)).toBe(true);
      expect(afterSignInPath(lacking, null)).toBe("/complete-account");
      expect(afterSignInPath(lacking, booking)).toBe(
        `/complete-account?callbackUrl=${encodeURIComponent(booking)}`
      );
    }
    // Never a loop: the step is no page to come back to.
    expect(afterSignInPath(noPhone, "/complete-account?callbackUrl=%2Fprofile")).toBe(
      "/complete-account"
    );
  });

  it("goes straight on once they have both", () => {
    expect(mustCompleteAccount(guest)).toBe(false);
    expect(afterSignInPath(guest, null)).toBe("/profile");
    expect(afterSignInPath(guest, booking)).toBe(booking);
  });

  it("is never asked of people who work with KOS: the team sets them up", () => {
    for (const flags of [
      { isStaff: true },
      { isBroker: true },
      { isOwner: true },
      { isCaptain: true },
      { isCrew: true },
    ]) {
      const works = who({ ...flags, firstName: null, lastName: null, phoneNumber: null });
      expect(mustCompleteAccount(works), JSON.stringify(flags)).toBe(false);
      expect(afterSignInPath(works, booking)).toBe(booking);
    }
  });
});

describe("wrongDoorPath", () => {
  it("sends someone at another area's door to their own area", () => {
    expect(wrongDoorPath(owner, "/brokers")).toBe("/owner");
    expect(wrongDoorPath(admin, "/owner")).toBe("/admin");
    expect(wrongDoorPath(broker, "/profile/captain")).toBe("/brokers");
    expect(wrongDoorPath(guest, "/owner")).toBe("/profile");
    expect(wrongDoorPath(crew, "/profile/captain")).toBe("/profile/crew");
    expect(wrongDoorPath(captain, "/profile/crew")).toBe("/profile/captain");
  });

  it("never sends them back to the same door", () => {
    expect(wrongDoorPath(broker, "/brokers")).toBe("/profile");
    expect(wrongDoorPath(captain, "/profile/captain")).toBe("/profile");
    expect(wrongDoorPath(crew, "/profile/crew")).toBe("/profile");
  });
});

it('has no "use client" line, nor has anything it imports: the server would get a client reference', () => {
  const reached = modulesReachedFrom("features/auth/landing.ts");
  expect(reached).toEqual(
    expect.arrayContaining([
      "features/auth/client/safe-redirect.ts",
      "shared/lib/constants/navigation-data.ts",
    ])
  );
  expect(reached.filter(isClientModule)).toEqual([]);
});
