import { describe, expect, it } from "vitest";
import { safeAnswerLink } from "./answer-links";

describe("safeAnswerLink", () => {
  it.each([
    "/admin",
    "/admin/trips/7f0c",
    "/admin/trips?search=robin&lane=booked#money",
    "/admin/trips?search=robin%20lane",
    "https://www.kosyachts.com/boats/sea-breeze",
    "https://kosyachts.com/",
  ])("keeps %s", (href) => {
    expect(safeAnswerLink(href)).toBe(href);
  });

  it.each([
    ["another site", "https://example.com/admin/trips"],
    ["an address without a scheme", "//example.com/admin"],
    ["our own address without a scheme", "//www.kosyachts.com/admin"],
    ["a backslash the browser reads as a slash", "/\\example.com"],
    ["the same one, encoded", "/%5Cexample.com"],
    ["two backslashes", "\\\\example.com"],
    ["a tab the browser drops", "/\t/example.com"],
    ["a route that does something", "/api/auth/sign-out"],
    ["the same one on the full address", "https://www.kosyachts.com/api/auth/sign-out"],
    ["the same one after two slashes", "https://www.kosyachts.com//api/auth/sign-out"],
    ["the same one with a letter encoded", "https://www.kosyachts.com/%61pi/auth/sign-out"],
    ["a way out of the admin", "/admin/../api/auth/sign-out"],
    ["the same one, encoded", "/admin/%2e%2e/api/auth/sign-out"],
    ["the same one on the full address", "https://www.kosyachts.com/boats/../api/x"],
    ["a page that only starts like the admin", "/administrator"],
    ["a page outside the admin, without the address", "/boats"],
    ["a relative page", "trips/7f0c"],
    ["a host that only ends like ours", "https://notkosyachts.com/"],
    ["a host that only starts like ours", "https://kosyachts.com.example.com/"],
    ["another host of ours", "https://dev.kosyachts.com/"],
    ["our name before the @", "https://www.kosyachts.com@example.com/"],
    ["another port", "https://www.kosyachts.com:8443/"],
    ["an unencrypted page", "http://www.kosyachts.com/"],
    ["a script", "javascript:alert(1)"],
    ["a script in capitals", "JaVaScRiPt:alert(1)"],
    ["a page of data", "data:text/html,hello"],
    ["an email", "mailto:robin@example.com"],
    ["a phone number", "tel:+13055550100"],
    ["an empty link", ""],
    ["no link", undefined],
  ])("refuses %s (%s)", (_, href) => {
    expect(safeAnswerLink(href)).toBeNull();
  });
});
