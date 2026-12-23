import { describe, expect, it } from "vitest";
import type { CampaignOffer } from "../marketing.types";
import { welcomeEmailContent, welcomeOfferProblem, welcomeProblem } from "./welcome-email";

const now = new Date("2026-12-23T15:00:00Z");
const offer = (over: Partial<CampaignOffer> = {}): CampaignOffer => ({
  id: "offer-1",
  code: "HOLIDAY",
  name: "Holidays",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-01T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  status: "LIVE",
  ...over,
});

describe("the welcome email (rule 14.6)", () => {
  it("opens the boats, or the offer's own link when there's a code", () => {
    expect(welcomeEmailContent(null)).toMatchObject({
      buttonLabel: "See the boats",
      buttonUrl: "https://www.kosyachts.com/boats/search",
      offer: null,
    });
    const code = { code: "HOLIDAY", gives: "10% off the charter", bookBy: null };
    expect(welcomeEmailContent(code)).toMatchObject({ buttonLabel: null, offer: code });
  });

  it("needs the company's mailing address, and nothing else", () => {
    expect(welcomeProblem(null)).toMatch(/^Add the company's mailing address first\./);
    expect(welcomeProblem("  ")).toMatch(/mailing address/);
    expect(welcomeProblem("1 Test Dock, Miami, FL 33101")).toBeNull();
  });

  it("says why its code isn't in it, and what to do", () => {
    expect(welcomeOfferProblem(offer(), now)).toBeNull();
    expect(welcomeOfferProblem(offer({ openTo: "FIRST_BOOKING" }), now)).toBeNull();
    expect(
      welcomeOfferProblem(
        offer({ status: "COMING_UP", startsAt: new Date("2026-12-26T05:00:00Z") }),
        now
      )
    ).toBe("HOLIDAY doesn't start until Dec 26. Until then the welcome email goes without it.");
    for (const over of [
      { status: "TURNED_OFF" },
      { status: "ENDED", endsAt: new Date("2026-12-20T04:59:59Z") },
      { status: "USED_UP" },
      { openTo: "PICKED" },
    ] as const) {
      expect(welcomeOfferProblem(offer(over), now)).toMatch(/^HOLIDAY .+ Pick another offer/);
    }
  });
});
