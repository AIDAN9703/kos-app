import { describe, expect, it } from "vitest";
import { greetingAt } from "./greeting";

describe("greetingAt", () => {
  it.each([
    ["2026-12-24T05:00:00Z", "Good morning"],
    ["2026-12-24T16:59:00Z", "Good morning"],
    ["2026-12-24T17:00:00Z", "Good afternoon"],
    ["2026-12-24T21:59:00Z", "Good afternoon"],
    ["2026-12-24T22:00:00Z", "Good evening"],
    ["2026-12-25T04:59:00Z", "Good evening"],
    // Summer time: an hour earlier by the server's clock.
    ["2026-07-04T16:00:00Z", "Good afternoon"],
  ])("at %s says %s", (at, words) => {
    expect(greetingAt(new Date(at))).toBe(words);
  });
});
