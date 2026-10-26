import { describe, expect, it } from "vitest";
import { HIDDEN_OWNER, KOS_FLEET, ownerNameFor, ownerShortName } from "./owner-name";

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

describe("ownerNameFor", () => {
  it("shows the owner to those who may know them, and KOS fleet to everyone", () => {
    expect(ownerNameFor("Bayview Marine LLC", false, true)).toBe("Bayview Marine LLC");
    expect(ownerNameFor("Bayview Marine LLC", false, false)).toBe(HIDDEN_OWNER);
    expect(ownerShortName(ownerNameFor("Bayview Marine LLC", false, false))).toBe("the owner");
    expect(ownerNameFor("Kings of the Sea", true, false)).toBe("Kings of the Sea");
  });
});
