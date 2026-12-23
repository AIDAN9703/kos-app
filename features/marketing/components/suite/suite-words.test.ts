import { describe, expect, it } from "vitest";
import type { CampaignResults } from "@/features/marketing/marketing.types";
import {
  campaignFact,
  newCampaignPath,
  offerFact,
  overviewFigures,
  resultsWords,
  whenWords,
  whoGetsIt,
} from "./suite-words";

const NOW = new Date("2026-12-23T17:00:00Z"); // noon in Miami
const TODAY = "2026-12-23";
const AT = new Date("2026-12-26T15:00:00Z"); // 10 in the morning

const results = (r: Partial<CampaignResults> = {}): CampaignResults => ({
  delivered: 1180,
  opened: 400,
  clicked: 96,
  bounced: 4,
  complained: 0,
  unsubscribed: 9,
  at: NOW,
  ...r,
});

describe("a campaign's row", () => {
  const draft = { status: "DRAFT", plannedFor: null, scheduledAt: null, sentAt: null } as const;

  it("says when it went, when it goes, or the day it's planned for", () => {
    expect(whenWords({ ...draft, status: "SENT", scheduledAt: NOW, sentAt: AT }, NOW)).toBe(
      "Sat, Dec 26"
    );
    expect(whenWords({ ...draft, status: "SCHEDULED", scheduledAt: AT }, NOW)).toBe(
      "Sat, Dec 26, 10:00 AM ET"
    );
    expect(whenWords({ ...draft, plannedFor: "2027-01-02" }, NOW)).toBe(
      "Planned for Sat, Jan 2, 2027"
    );
    expect(whenWords(draft, NOW)).toBe("No day yet");
  });

  it("says who gets it, and how many once that's known", () => {
    expect(whoGetsIt({ audience: "ALL", recipientCount: null })).toBe("Everyone");
    expect(whoGetsIt({ audience: "import:Boat show", recipientCount: 1204 })).toBe(
      "Boat show · 1,204 people"
    );
  });

  it("never says 0 clicked while nobody is counting clicks", () => {
    expect(resultsWords(results())).toBe("1,180 delivered · 96 clicked");
    expect(resultsWords(results({ opened: 0, clicked: 0 }))).toBe("1,180 delivered");
  });
});

describe("the four numbers", () => {
  const overview = {
    people: 1204,
    joined30: 38,
    delivered30: 3510,
    clicked30: 240,
    campaigns30: 3,
    bookedWithCodes30: 9,
    bookedCents30: 3_840_000,
  };
  const read = (o: Partial<typeof overview> | Record<string, number | null>) =>
    overviewFigures({ ...overview, ...o }).map((f) => [f.value, f.line]);

  it("says each with what it's about", () => {
    expect(read({})).toEqual([
      ["1,204", "38 joined in 30 days"],
      ["3,510", "From 3 campaigns in 30 days"],
      ["240", "In 30 days"],
      ["9 trips", "$38,400 in 30 days"],
    ]);
  });

  it("leaves the dollars out for someone the door gave none", () => {
    expect(read({ bookedCents30: null })[3]).toEqual(["9 trips", "In 30 days"]);
  });

  it("says why there's no number yet, never 0", () => {
    const [, delivered, clicked] = read({ delivered30: null, clicked30: null });
    expect(delivered).toEqual([null, "It shows within the hour"]);
    expect(clicked).toEqual([null, "It shows within the hour"]);
    expect(read({ clicked30: null })[2]).toEqual([
      null,
      "Our email service isn't counting clicks yet",
    ]);
  });

  it("is a plain 0 when nothing was sent", () => {
    const quiet = read({ campaigns30: 0, delivered30: null, clicked30: null });
    expect(quiet[1]).toEqual(["0", "Nothing sent in 30 days"]);
    expect(quiet[2]).toEqual(["0", "Nothing sent in 30 days"]);
  });
});

describe("the calendar's facts", () => {
  it("says a draft is only a plan, and when the others go", () => {
    expect(campaignFact({ status: "DRAFT", at: null })).toMatch(/only a plan/i);
    expect(campaignFact({ status: "SCHEDULED", at: AT })).toBe("Goes out at 10:00 AM ET");
    expect(campaignFact({ status: "SENT", at: AT })).toBe("Went out at 10:00 AM ET");
  });

  it("says which days an offer works", () => {
    const offer = { id: "o", code: "HOLIDAY", from: "2026-12-18", to: "2026-12-30", live: true };
    expect(offerFact(offer, TODAY, NOW)).toBe("Works from Fri, Dec 18 to Wed, Dec 30");
    expect(offerFact({ ...offer, to: null }, TODAY, NOW)).toBe(
      "Works from Fri, Dec 18, with no last day"
    );
    expect(offerFact({ ...offer, to: "2026-12-20", live: false }, TODAY, NOW)).toBe(
      "Worked from Fri, Dec 18 to Sun, Dec 20"
    );
    expect(offerFact({ ...offer, live: false }, TODAY, NOW)).toBe("Used up");
    // Not started yet isn't used up.
    expect(offerFact({ ...offer, from: "2026-12-26", live: false }, TODAY, NOW)).toMatch(/^Works/);
  });
});

describe("newCampaignPath", () => {
  it("carries the day or the offer it was pressed for", () => {
    expect(newCampaignPath()).toBe("/admin/marketing/campaigns/new");
    expect(newCampaignPath({ day: "2026-12-26" })).toBe(
      "/admin/marketing/campaigns/new?day=2026-12-26"
    );
    expect(newCampaignPath({ offer: "o1" })).toBe("/admin/marketing/campaigns/new?offer=o1");
  });
});
