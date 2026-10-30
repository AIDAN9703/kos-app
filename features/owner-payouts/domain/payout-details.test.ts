import { describe, expect, it } from "vitest";

import {
  changedAtWords,
  changeWords,
  payoutDetailChanges,
  payoutDetailsSummary,
  type PayoutDetails,
} from "./payout-details";

const zelle = (zelleContact: string | null, payoutMethod: PayoutDetails["payoutMethod"]) => ({
  zelleContact,
  payoutMethod,
});

describe("payoutDetailChanges", () => {
  it("is empty when nothing changed", () => {
    const same = zelle("sam@example.com", "ZELLE");
    expect(payoutDetailChanges(same, { ...same })).toEqual([]);
    expect(payoutDetailsSummary(same, { ...same })).toBe("");
  });

  it("names a new Zelle contact with the old one", () => {
    const changes = payoutDetailChanges(
      zelle("sam@example.com", "ZELLE"),
      zelle("+13055550100", "ZELLE")
    );
    expect(changes).toEqual([
      { label: "Zelle contact", was: "sam@example.com", now: "+13055550100" },
    ]);
    expect(changeWords(changes[0])).toBe("sam@example.com → +13055550100");
  });

  it("lists the contact first, then how they're paid", () => {
    expect(payoutDetailChanges(zelle(null, null), zelle("sam@example.com", "ZELLE"))).toEqual([
      { label: "Zelle contact", was: "None", now: "sam@example.com" },
      { label: "Paid by", was: "None", now: "Zelle" },
    ]);
    expect(payoutDetailChanges(zelle("sam@example.com", "ZELLE"), zelle(null, "STRIPE"))).toEqual([
      { label: "Zelle contact", was: "sam@example.com", now: "None" },
      { label: "Paid by", was: "Zelle", now: "Direct deposit" },
    ]);
  });
});

describe("payoutDetailsSummary", () => {
  it("says what changed, for the owner's timeline", () => {
    expect(
      payoutDetailsSummary(zelle("sam@example.com", "ZELLE"), zelle("sam.r@example.com", "ZELLE"))
    ).toBe("Zelle contact changed from sam@example.com to sam.r@example.com");
    expect(payoutDetailsSummary(zelle(null, null), zelle("sam@example.com", "ZELLE"))).toBe(
      "Zelle contact added: sam@example.com; now paid by Zelle"
    );
    expect(payoutDetailsSummary(zelle("sam@example.com", "ZELLE"), zelle(null, null))).toBe(
      "Zelle contact removed (was sam@example.com); no payout method chosen (was Zelle)"
    );
    expect(
      payoutDetailsSummary(zelle("sam@example.com", "STRIPE"), zelle("sam@example.com", "ZELLE"))
    ).toBe("Now paid by Zelle (was direct deposit)");
  });
});

describe("changedAtWords", () => {
  it("reads on the team's clock", () => {
    expect(changedAtWords(new Date("2026-10-30T22:05:00Z"))).toBe("Fri, Oct 30 at 6:05 PM EDT");
    expect(changedAtWords(new Date("2026-12-01T15:00:00Z"))).toBe("Tue, Dec 1 at 10:00 AM EST");
  });
});
