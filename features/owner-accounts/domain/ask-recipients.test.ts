import { describe, expect, it } from "vitest";
import { pickOwnerRecipients } from "./ask-recipients";

const account = {
  contactEmail: "Office@Bayview.test",
  contactPhone: "(305) 555-0101",
  smsConsentAt: null as Date | null,
  smsOptedOutAt: null as Date | null,
};

describe("who an owner's ask goes to (PORTALS 7.3, 4.3)", () => {
  it("emails the Owner and Manager members and the contact email; only Owners see the pay", () => {
    const r = pickOwnerRecipients(
      [
        { email: "mgr@bayview.test", firstName: null, fullName: "Kim Lee", role: "MANAGER" },
        { email: "Sam@Bayview.test", firstName: "Sam", fullName: "Sam Rivera", role: "OWNER" },
      ],
      account
    );
    expect(r.emails).toEqual([
      { address: "mgr@bayview.test", name: "Kim", role: "MANAGER", seesPay: false },
      { address: "office@bayview.test", name: null, role: "CONTACT", seesPay: false },
      { address: "sam@bayview.test", name: "Sam", role: "OWNER", seesPay: true },
    ]);
  });

  it("shows the contact email the pay only while nobody has joined", () => {
    expect(pickOwnerRecipients([], account).emails).toEqual([
      { address: "office@bayview.test", name: null, role: "CONTACT", seesPay: true },
    ]);
  });

  it("emails a member who is also the contact once, as the member", () => {
    const r = pickOwnerRecipients(
      [{ email: "office@bayview.test", firstName: "Ana", fullName: "Ana Diaz", role: "MANAGER" }],
      account
    );
    expect(r.emails).toEqual([
      { address: "office@bayview.test", name: "Ana", role: "MANAGER", seesPay: false },
    ]);
  });

  it("emails only the members when there's no contact email", () => {
    const r = pickOwnerRecipients(
      [{ email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "OWNER" }],
      { ...account, contactEmail: null }
    );
    expect(r.emails.map((e) => e.address)).toEqual(["sam@bayview.test"]);
  });

  it("keeps the Owner role for a person listed twice", () => {
    const r = pickOwnerRecipients(
      [
        { email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "MANAGER" },
        { email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "OWNER" },
      ],
      account
    );
    expect(r.emails).toContainEqual({ address: "sam@bayview.test", name: "Sam", role: "OWNER", seesPay: true });
    expect(r.emails.filter((e) => e.address === "sam@bayview.test")).toHaveLength(1);
  });

  it("texts the contact phone only with consent and no STOP; staff can always call it", () => {
    expect(pickOwnerRecipients([], account)).toMatchObject({ textTo: null, callPhone: "+13055550101" });
    const agreed = { ...account, smsConsentAt: new Date("2026-10-01") };
    expect(pickOwnerRecipients([], agreed).textTo).toBe("+13055550101");
    expect(pickOwnerRecipients([], { ...agreed, smsOptedOutAt: new Date("2026-10-02") }).textTo).toBeNull();
  });

  it("shows the contact phone's text the pay only while nobody has joined", () => {
    const agreed = { ...account, smsConsentAt: new Date("2026-10-01") };
    expect(pickOwnerRecipients([], agreed).textSeesPay).toBe(true);
    const joined = pickOwnerRecipients(
      [{ email: "sam@bayview.test", firstName: "Sam", fullName: "Sam", role: "OWNER" }],
      agreed
    );
    expect(joined).toMatchObject({ textTo: "+13055550101", textSeesPay: false });
  });
});
