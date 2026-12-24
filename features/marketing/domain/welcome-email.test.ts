import { describe, expect, it } from "vitest";
import type { CampaignOffer } from "../marketing.types";
import {
  sameWords,
  WELCOME_WORDS,
  welcomeEmailContent,
  welcomeOfferProblem,
  welcomeProblem,
  welcomeWordsProblem,
} from "./welcome-email";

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
    expect(welcomeEmailContent(WELCOME_WORDS, null)).toMatchObject({
      buttonLabel: "See the boats",
      buttonUrl: "https://www.kosyachts.com/boats/search",
      offer: null,
    });
    const code = { code: "HOLIDAY", gives: "10% off the charter", bookBy: null };
    expect(welcomeEmailContent(WELCOME_WORDS, code)).toMatchObject({
      buttonLabel: null,
      offer: code,
    });
  });

  it("keeps the button the team typed, with a code or without", () => {
    const button = { buttonLabel: "Book a day", buttonUrl: "https://www.kosyachts.com/news" };
    const code = { code: "HOLIDAY", gives: "10% off the charter", bookBy: null };
    for (const offer of [code, null]) {
      expect(welcomeEmailContent({ ...WELCOME_WORDS, ...button }, offer)).toMatchObject(button);
    }
  });

  it("can't go out with something blank, but never needs a button", () => {
    const problem = (over: object) => welcomeWordsProblem({ ...WELCOME_WORDS, ...over });
    expect(problem({})).toBeNull();
    expect(problem({ body: "Hello.", buttonLabel: "" })).toBeNull();
    expect(problem({ subject: " " })).toBe("Enter a subject line.");
    expect(problem({ heading: "", body: " " })).toBe("Enter a headline or body.");
    expect(problem({ buttonLabel: "Book" })).toBe("Enter a button link.");
    expect(problem({ buttonUrl: "https://www.kosyachts.com" })).toBe("Enter button text.");
  });

  it("knows its words again, whether a cleared field is empty or null", () => {
    expect(sameWords(WELCOME_WORDS, { ...WELCOME_WORDS, imageUrl: "", buttonUrl: "" })).toBe(true);
    expect(sameWords(WELCOME_WORDS, { ...WELCOME_WORDS, subject: "Welcome aboard" })).toBe(false);
  });

  it("needs the company's mailing address, and nothing else", () => {
    expect(welcomeProblem(WELCOME_WORDS, null)).toMatch(/^Add a mailing address\./);
    expect(welcomeProblem(WELCOME_WORDS, "  ")).toMatch(/mailing address/);
    expect(welcomeProblem(WELCOME_WORDS, "1 Test Dock, Miami, FL 33101")).toBeNull();
  });

  it("says why its code isn't in it, and what to do", () => {
    expect(welcomeOfferProblem(offer(), now)).toBeNull();
    expect(welcomeOfferProblem(offer({ openTo: "FIRST_BOOKING" }), now)).toBeNull();
    expect(
      welcomeOfferProblem(
        offer({ status: "COMING_UP", startsAt: new Date("2026-12-26T05:00:00Z") }),
        now
      )
    ).toBe("HOLIDAY starts on Dec 26. Until then, the welcome email is sent without it.");
    for (const over of [
      { status: "TURNED_OFF" },
      { status: "ENDED", endsAt: new Date("2026-12-20T04:59:59Z") },
      { status: "USED_UP" },
      { openTo: "PICKED" },
    ] as const) {
      expect(welcomeOfferProblem(offer(over), now)).toMatch(/^HOLIDAY .+ Select another offer/);
    }
  });
});
