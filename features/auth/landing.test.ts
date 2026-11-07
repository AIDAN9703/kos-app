import { describe, expect, it } from "vitest";

import { isClientModule, modulesReachedFrom } from "@/test/module-graph";
import { afterSignInPath, landingFor, wrongDoorPath } from "./landing";

/** Where signing in takes each person: the plan's table, two-role logins, and the callback rule. */

type Flags = {
  isAdmin: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
};

const NOBODY: Flags = {
  isAdmin: false,
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
};
const who = (flags: Partial<Flags>): Flags => ({ ...NOBODY, ...flags });

const superAdmin = who({ isAdmin: true });
const admin = who({ isAdmin: true });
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

  it("sends guests to their profile", () => {
    expect(landingFor(guest)).toEqual({ href: "/profile", label: "Your profile" });
  });

  it("takes admin first, then broker, then owner, then the captain dashboard, then the crew page", () => {
    expect(landingFor(who({ isAdmin: true, isBroker: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isAdmin: true, isOwner: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isAdmin: true, isCaptain: true }))).toMatchObject({ href: "/admin" });
    expect(landingFor(who({ isBroker: true, isOwner: true }))).toMatchObject({ href: "/brokers" });
    expect(landingFor(who({ isBroker: true, isCaptain: true }))).toMatchObject({
      href: "/brokers",
    });
    expect(landingFor(who({ isOwner: true, isCaptain: true }))).toMatchObject({ href: "/owner" });
    expect(
      landingFor({ isAdmin: true, isBroker: true, isOwner: true, isCaptain: true, isCrew: true })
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
