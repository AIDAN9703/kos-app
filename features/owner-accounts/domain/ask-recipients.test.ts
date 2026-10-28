import { describe, expect, it } from "vitest";
import { pickOwnerRecipients } from "./ask-recipients";

const account = {
  contactEmail: "Office@Bayview.test",
  contactPhone: "(305) 555-0101",
  smsConsentAt: null as Date | null,
  smsOptedOutAt: null as Date | null,
};

describe("who an owner's ask goes to (PORTALS 7.3, 4.3)", () => {
  it("emails the Owner and Manager members, and only Owners see the pay", () => {
    const r = pickOwnerRecipients(
      [
        { email: "mgr@bayview.test", firstName: null, fullName: "Kim Lee", role: "MANAGER" },
        { email: "Sam@Bayview.test", firstName: "Sam", fullName: "Sam Rivera", role: "OWNER" },
      ],
      account
    );
    expect(r.emails).toEqual([
      { address: "mgr@bayview.test", name: "Kim", role: "MANAGER", seesPay: false },
      { address: "sam@bayview.test", name: "Sam", role: "OWNER", seesPay: true },
    ]);
  });

  it("falls back to the contact email when the account has no members", () => {
    expect(pickOwnerRecipients([], account).emails).toEqual([
      { address: "office@bayview.test", name: null, role: "CONTACT", seesPay: true },
    ]);
  });

  it("keeps the Owner role for a person listed twice", () => {
    const r = pickOwnerRecipients(
      [
        { email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "MANAGER" },
        { email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "OWNER" },
      ],
      account
    );
    expect(r.emails).toEqual([{ address: "sam@bayview.test", name: "Sam", role: "OWNER", seesPay: true }]);
  });

  it("texts the contact phone only with consent and no STOP; staff can always call it", () => {
    expect(pickOwnerRecipients([], account)).toMatchObject({ textTo: null, callPhone: "+13055550101" });
    const agreed = { ...account, smsConsentAt: new Date("2026-10-01") };
    expect(pickOwnerRecipients([], agreed).textTo).toBe("+13055550101");
    expect(pickOwnerRecipients([], { ...agreed, smsOptedOutAt: new Date("2026-10-02") }).textTo).toBeNull();
  });
});
