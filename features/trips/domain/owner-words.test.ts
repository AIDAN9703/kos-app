import { describe, expect, it } from "vitest";
import { ownerWordsFor } from "./owner-words";

/**
 * An owner's own words as a viewer reads them (BUSINESS-RULES 13.7): as they
 * are with KOS's economics (admins, super admins, Finance), with every dollar
 * figure read as "an amount" without (Operations, brokers), and a no for the
 * price not at all.
 */
describe("an owner's own words", () => {
  const seesMoney = { economics: true, declinedForPrice: false };
  const noMoney = { economics: false, declinedForPrice: false };

  it("are as they are for a viewer who sees the economics, a no for the price too", () => {
    expect(ownerWordsFor("Yes if it's $1,500 net", seesMoney)).toBe("Yes if it's $1,500 net");
    expect(
      ownerWordsFor("Needs $2,400 net for a Saturday", { economics: true, declinedForPrice: true })
    ).toBe("Needs $2,400 net for a Saturday");
  });

  it("read every figure as an amount without the economics", () => {
    expect(ownerWordsFor("Yes if it's $1,500 net", noMoney)).toBe("Yes if it's an amount net");
    expect(ownerWordsFor("Fine, but $80 fuel and $1,200.50 for the day", noMoney)).toBe(
      "Fine, but an amount fuel and an amount for the day"
    );
    expect(ownerWordsFor("Happy to, the dock is on the left", noMoney)).toBe(
      "Happy to, the dock is on the left"
    );
  });

  it("drop a no for the price entirely without the economics: it's what they want paid", () => {
    expect(
      ownerWordsFor("Needs $2,400 net for a Saturday", { economics: false, declinedForPrice: true })
    ).toBeNull();
    expect(
      ownerWordsFor("Not for that, too low", { economics: false, declinedForPrice: true })
    ).toBeNull();
  });

  it("leave no note as none", () => {
    expect(ownerWordsFor(null, noMoney)).toBeNull();
    expect(ownerWordsFor(null, seesMoney)).toBeNull();
  });
});
