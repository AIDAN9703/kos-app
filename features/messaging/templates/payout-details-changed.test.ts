import { describe, expect, it } from "vitest";

import { draftToText } from "./draft";
import { draftToHtml } from "./layout";
import { payoutDetailsChangedEmail, type OwnerPayoutDetailsChanged } from "./owner";

const notice: OwnerPayoutDetailsChanged = {
  ownerName: "Sam",
  accountName: "Bayview Yachts",
  changes: [
    { label: "Zelle contact", was: "sam@example.com", now: "sam.r@example.com" },
    { label: "Paid by", was: "Direct deposit", now: "Zelle" },
  ],
  when: "Fri, Oct 30 at 6:05 PM EDT",
  changedBy: "Sam Rivera",
  earningsUrl: "https://kosyachts.com/owner/earnings",
};

describe("payoutDetailsChangedEmail", () => {
  it("says what changed, when, by whom, and to call KOS if it wasn't them", () => {
    const { email, sms } = payoutDetailsChangedEmail(notice);
    expect(email.subject).toBe("Payout details changed: Bayview Yachts");
    expect(email.layout).toBe("brand");
    const text = draftToText(email);
    expect(text).toContain("Hi Sam,");
    expect(text).toContain(
      "How Bayview Yachts is paid was changed on Fri, Oct 30 at 6:05 PM EDT by Sam Rivera."
    );
    expect(text).toContain("sam.r@example.com (was sam@example.com)");
    expect(text).toContain("Zelle (was Direct deposit)");
    expect(text).toContain("If this wasn't you, call KOS Yachts right away.");
    // Nothing is paid to a new Zelle or bank until KOS approves it (B39).
    expect(text).toContain(
      "KOS Yachts checks a new Zelle or bank before paying it, so payouts wait until then."
    );
    // The number is in the footer, once.
    expect(text.match(/\(305\) 521-8877/g)).toHaveLength(1);
    expect(text).toContain("https://kosyachts.com/owner/earnings");
    expect(draftToHtml(email)).toContain("Bayview Yachts");
    expect(sms).toContain("If this wasn't you, call us at (305) 521-8877.");
  });

  it("leaves out who when it isn't known", () => {
    const text = draftToText(payoutDetailsChangedEmail({ ...notice, changedBy: null }).email);
    expect(text).toContain("was changed on Fri, Oct 30 at 6:05 PM EDT.");
  });
});
