import { describe, expect, it } from "vitest";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { canGoInEmail, offerForEmail, offerSendProblem, toCampaignOffer } from "./campaign-offer";

/** An offer in a marketing email. Days are the team's: Eastern. */

const offer = (o: Partial<CampaignOffer> = {}): CampaignOffer => ({
  id: "offer-1",
  code: "HOLIDAY",
  name: "Holiday offer",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00.000Z"),
  endsAt: new Date("2027-01-05T04:59:59.999Z"), // the end of January 4
  status: "LIVE",
  ...o,
});
const christmasEve = new Date("2026-12-24T15:00:00.000Z");

describe("what the email shows", () => {
  it("says what it gives, with what it asks for", () => {
    const row = {
      ...offer(),
      percentBps: null,
      amountCents: 20_000,
      minCharterCents: 200_000,
      openTo: "FIRST_BOOKING" as const,
    };
    expect(toCampaignOffer(row).gives).toBe(
      "$200 off a charter of $2,000 or more, on a first booking"
    );
    expect(
      toCampaignOffer({
        ...row,
        percentBps: 1000,
        amountCents: null,
        minCharterCents: null,
        openTo: "ANYONE",
      }).gives
    ).toBe("10% off the charter");
  });

  it("names the last day to book, on the team's clock", () => {
    expect(offerForEmail(offer(), christmasEve)).toEqual({
      code: "HOLIDAY",
      gives: "10% off the charter",
      bookBy: "Mon, Jan 4",
    });
    expect(offerForEmail(offer({ endsAt: null }), christmasEve).bookBy).toBeNull();
  });
});

describe("offerSendProblem", () => {
  const problem = (o: Partial<CampaignOffer>, goesAt = christmasEve) =>
    offerSendProblem(offer(o), goesAt);

  it("lets one through that works the day the email goes", () => {
    expect(problem({})).toBeNull();
    expect(problem({ endsAt: null, openTo: "FIRST_BOOKING" })).toBeNull();
    expect(problem({ status: "COMING_UP", startsAt: christmasEve })).toBeNull();
    expect(problem({ endsAt: christmasEve })).toBeNull();
  });

  it("says why not, with the fix", () => {
    const other = "Select another offer, or remove it.";
    expect(problem({ status: "TURNED_OFF" })).toBe(`HOLIDAY is deactivated. ${other}`);
    expect(problem({ status: "USED_UP" })).toBe(`HOLIDAY has reached its usage limit. ${other}`);
    expect(problem({ status: "ENDED", endsAt: new Date("2026-12-24T04:59:59.999Z") })).toBe(
      `HOLIDAY expired on Dec 23. ${other}`
    );
    expect(problem({ openTo: "PICKED" })).toBe(
      `HOLIDAY is limited to specific customers. ${other}`
    );
    expect(problem({ status: "COMING_UP", startsAt: new Date("2026-12-28T05:00:00.000Z") })).toBe(
      "HOLIDAY starts on Dec 28. Schedule the email for that date or later, or select another offer."
    );
    expect(problem({}, new Date("2027-01-05T05:00:00.000Z"))).toBe(
      "HOLIDAY ends on Jan 4, before the email is sent. Select an earlier date or another offer."
    );
  });
});

describe("canGoInEmail", () => {
  it("takes one that's on or coming up, for everyone who gets the email", () => {
    expect(canGoInEmail(offer())).toBe(true);
    expect(canGoInEmail(offer({ status: "COMING_UP", openTo: "FIRST_BOOKING" }))).toBe(true);
    expect(canGoInEmail(offer({ openTo: "PICKED" }))).toBe(false);
    for (const status of ["ENDED", "TURNED_OFF", "USED_UP"] as const) {
      expect(canGoInEmail(offer({ status }))).toBe(false);
    }
  });
});
