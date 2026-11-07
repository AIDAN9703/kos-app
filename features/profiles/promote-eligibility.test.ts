import { describe, expect, it } from "vitest";
import { canPromoteToCaptain, canPromoteToCrew } from "./promote-eligibility";

/** When the ⋯ menu offers Make a captain or Make crew: after Stop it comes back. */

describe("canPromoteToCaptain", () => {
  it("offers it to someone with no profile, or one that's inactive or waiting", () => {
    for (const status of [null, undefined, "INACTIVE", "PENDING"] as const) {
      expect(canPromoteToCaptain(status), String(status)).toBe(true);
      expect(canPromoteToCaptain(status, true), String(status)).toBe(true);
    }
  });

  it("doesn't offer it to an active, on-leave or suspended captain who holds the role", () => {
    for (const status of ["ACTIVE", "ON_LEAVE", "SUSPENDED"] as const) {
      expect(canPromoteToCaptain(status), status).toBe(false);
      expect(canPromoteToCaptain(status, true), status).toBe(false);
    }
  });

  it("always offers it to someone without the role, whatever their profile says", () => {
    for (const status of [null, "ACTIVE", "INACTIVE", "ON_LEAVE", "SUSPENDED"] as const) {
      expect(canPromoteToCaptain(status, false), String(status)).toBe(true);
    }
  });
});

describe("canPromoteToCrew", () => {
  it("follows the same rule", () => {
    expect(canPromoteToCrew(null)).toBe(true);
    expect(canPromoteToCrew("INACTIVE")).toBe(true);
    expect(canPromoteToCrew("PENDING")).toBe(true);
    expect(canPromoteToCrew("ACTIVE")).toBe(false);
    expect(canPromoteToCrew("ACTIVE", true)).toBe(false);
    expect(canPromoteToCrew("ACTIVE", false)).toBe(true);
    expect(canPromoteToCrew("SUSPENDED", false)).toBe(true);
  });
});
