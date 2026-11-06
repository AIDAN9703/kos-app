import { describe, expect, it } from "vitest";

import { afterSignInHref, explicitCallback, safeRedirectPath, withCallback } from "./safe-redirect";

describe("safeRedirectPath", () => {
  it("keeps a same-site path with its query and hash", () => {
    expect(safeRedirectPath("/profile")).toBe("/profile");
    expect(safeRedirectPath("/trips/KOS-1042?tab=pay&x=1#balance")).toBe(
      "/trips/KOS-1042?tab=pay&x=1#balance"
    );
    expect(safeRedirectPath("/admin")).toBe("/admin");
  });

  it("falls back when there's nothing to go to", () => {
    expect(safeRedirectPath(null)).toBe("/");
    expect(safeRedirectPath(undefined)).toBe("/");
    expect(safeRedirectPath("")).toBe("/");
    expect(safeRedirectPath(null, "/profile")).toBe("/profile");
  });

  it("refuses another site", () => {
    expect(safeRedirectPath("https://evil.com")).toBe("/");
    expect(safeRedirectPath("http://evil.com/sign-in")).toBe("/");
    expect(safeRedirectPath("//evil.com")).toBe("/");
    expect(safeRedirectPath("//evil.com/path?x=1", "/profile")).toBe("/profile");
    expect(safeRedirectPath("javascript:alert(1)")).toBe("/");
    expect(safeRedirectPath("profile")).toBe("/");
  });

  it("refuses a backslash the browser reads as a slash", () => {
    expect(safeRedirectPath("/\\evil.com")).toBe("/");
    expect(safeRedirectPath("/\\/evil.com")).toBe("/");
    expect(safeRedirectPath("\\\\evil.com")).toBe("/");
  });

  it("refuses a tab, newline or carriage return the browser drops", () => {
    expect(safeRedirectPath("/\t/evil.com")).toBe("/");
    expect(safeRedirectPath("/\n/evil.com")).toBe("/");
    expect(safeRedirectPath("/\r/evil.com")).toBe("/");
    expect(safeRedirectPath("/\r\n/evil.com/trip")).toBe("/");
    // As a ?callbackUrl=%2F%09%2Fevil.com arrives once URLSearchParams decodes it.
    expect(
      safeRedirectPath(new URLSearchParams("callbackUrl=%2F%09%2Fevil.com").get("callbackUrl"))
    ).toBe("/");
  });

  it("refuses dot segments that clean up to another site's address", () => {
    expect(safeRedirectPath("/..//evil.com")).toBe("/");
    expect(safeRedirectPath("/.//evil.com")).toBe("/");
    expect(safeRedirectPath("/./\\evil.com")).toBe("/");
    expect(safeRedirectPath("/profile/../..//evil.com/trip?x=1", "/profile")).toBe("/profile");
    // Encoded slashes stay a path on this site.
    expect(safeRedirectPath("/%2F%2Fevil.com")).toBe("/%2F%2Fevil.com");
  });

  it("returns the cleaned path when the stray characters stay on this site", () => {
    expect(safeRedirectPath("/pro\tfile")).toBe("/profile");
  });
});

describe("explicitCallback", () => {
  it("keeps a page on this site that someone asked to come back to", () => {
    const booking = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";
    expect(explicitCallback(booking)).toBe(booking);
    expect(explicitCallback("/owner-invite/tok")).toBe("/owner-invite/tok");
    expect(explicitCallback("/profile/trips/KOS-1")).toBe("/profile/trips/KOS-1");
    expect(explicitCallback("/sign-in-help")).toBe("/sign-in-help");
  });

  it("is null when nothing was asked: none, the home page, or a sign-in page", () => {
    for (const none of [
      undefined,
      null,
      "",
      "/",
      "/?ref=nav",
      "/sign-in?callbackUrl=x",
      "/sign-in/",
      "/sign-up",
      "/forgot-password",
      "/reset-password?token=t",
      "/after-sign-in?callbackUrl=%2F",
      "/%73ign-in",
    ]) {
      expect(explicitCallback(none), String(none)).toBeNull();
    }
  });

  it("is null for somewhere off the site, also once decoded", () => {
    for (const away of ["https://evil.com", "//evil.com", "/%2F%2Fevil.com", "/%5Cevil.com"]) {
      expect(explicitCallback(away), away).toBeNull();
    }
  });
});

describe("afterSignInHref and withCallback", () => {
  it("carry the page asked for, encoded into the query", () => {
    expect(afterSignInHref("/bookings/b1/details?start=10:00&guests=6")).toBe(
      "/after-sign-in?callbackUrl=%2Fbookings%2Fb1%2Fdetails%3Fstart%3D10%3A00%26guests%3D6"
    );
    expect(withCallback("/sign-in", "/owner-invite/tok")).toBe(
      "/sign-in?callbackUrl=%2Fowner-invite%2Ftok"
    );
  });

  it("carry nothing when nothing was asked", () => {
    expect(afterSignInHref()).toBe("/after-sign-in");
    expect(afterSignInHref("/")).toBe("/after-sign-in");
    expect(afterSignInHref("/sign-in?callbackUrl=%2Fadmin")).toBe("/after-sign-in");
    expect(withCallback("/sign-up", "https://evil.com")).toBe("/sign-up");
  });
});
