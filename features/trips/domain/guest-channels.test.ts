import { describe, expect, it } from "vitest";
import { canTextGuest, guestChannelProblems, type GuestReach } from "./guest-channels";

const AGREED = new Date("2026-11-01T15:00:00Z");

function guest(over: Partial<GuestReach> = {}): GuestReach {
  return {
    name: "Maya Lopez",
    email: "maya@example.com",
    phone: "+13055550100",
    smsConsentAt: null,
    smsOptedOutAt: null,
    ...over,
  };
}

describe("canTextGuest", () => {
  it("needs a phone, their agreement and no STOP", () => {
    expect(canTextGuest(guest({ smsConsentAt: AGREED }))).toBe(true);
    expect(canTextGuest(guest())).toBe(false);
    expect(canTextGuest(guest({ smsConsentAt: AGREED, phone: null }))).toBe(false);
    expect(canTextGuest(guest({ smsConsentAt: AGREED, smsOptedOutAt: AGREED }))).toBe(false);
  });
});

describe("guestChannelProblems", () => {
  it("lets an email go to a guest who never agreed to texts", () => {
    expect(guestChannelProblems({ email: true, sms: false }, guest())).toEqual([]);
  });

  it("lets an email and a text go to a guest who agreed", () => {
    expect(guestChannelProblems({ email: true, sms: true }, guest({ smsConsentAt: AGREED }))).toEqual([]);
    expect(guestChannelProblems({ email: false, sms: true }, guest({ smsConsentAt: AGREED }))).toEqual([]);
  });

  it("refuses a text to a guest who hasn't agreed, alone or with an email", () => {
    for (const email of [false, true]) {
      expect(guestChannelProblems({ email, sms: true }, guest())).toEqual([
        {
          code: "NO_SMS_CONSENT",
          message: "Maya hasn't agreed to texts, so a text won't reach them. Send it by email instead.",
          hard: true,
        },
      ]);
    }
  });

  it("doesn't point to email when there's no address", () => {
    expect(guestChannelProblems({ email: false, sms: true }, guest({ email: null }))).toEqual([
      {
        code: "NO_SMS_CONSENT",
        message: "Maya hasn't agreed to texts, so a text won't reach them.",
        hard: true,
      },
    ]);
  });

  it("refuses a text after a STOP, whatever they agreed to before", () => {
    const stopped = guest({ smsConsentAt: AGREED, smsOptedOutAt: new Date("2026-11-05T15:00:00Z") });
    expect(guestChannelProblems({ email: true, sms: true }, stopped)).toEqual([
      {
        code: "SMS_OPTED_OUT",
        message: "Maya replied STOP, so a text won't reach them. Send it by email instead.",
        hard: true,
      },
    ]);
  });

  it("names the guest for a missing email or phone too", () => {
    expect(guestChannelProblems({ email: true, sms: true }, guest({ email: null, phone: null }))).toEqual([
      { code: "NO_EMAIL", message: "Maya has no email address.", hard: true },
      { code: "NO_PHONE", message: "Maya has no phone number.", hard: true },
    ]);
    expect(
      guestChannelProblems({ email: true, sms: false }, guest({ name: " ", email: null }))[0].message
    ).toBe("The guest has no email address.");
  });

  it("names nobody when the record has no name", () => {
    expect(guestChannelProblems({ email: false, sms: true }, guest({ name: " " }))[0].message).toMatch(
      /^The guest hasn't agreed to texts/
    );
  });
});
