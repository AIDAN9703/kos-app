import { describe, expect, it } from "vitest";
import { KOS_FLEET, ownerShortName } from "./owner-name";

describe("ownerShortName", () => {
  it("leaves the business words at the end off", () => {
    expect(ownerShortName("Harbor Line Charters")).toBe("Harbor Line");
    expect(ownerShortName("Bayview Marine LLC")).toBe("Bayview");
    expect(ownerShortName("Harbor Line Charters, LLC")).toBe("Harbor Line");
    expect(ownerShortName("  Sea Ray Yachts Inc. ")).toBe("Sea Ray");
  });

  it("keeps a person's name and a one-word name whole", () => {
    expect(ownerShortName("Rob Alvarez")).toBe("Rob Alvarez");
    expect(ownerShortName("Charters")).toBe("Charters");
    expect(ownerShortName("Marine Group")).toBe("Marine");
  });

  it("always calls KOS's own record KOS fleet", () => {
    expect(ownerShortName("Kings of the Sea Management LLC", true)).toBe(KOS_FLEET);
    expect(ownerShortName("KOS fleet", true)).toBe("KOS fleet");
  });
});
