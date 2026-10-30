import { describe, expect, it } from "vitest";

import { safeRedirectPath } from "./safe-redirect";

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
