import { describe, expect, it } from "vitest";
import type { CampaignResults } from "@/features/marketing/marketing.types";
import {
  campaignFact,
  newCampaignPath,
  offerFact,
  overviewFigures,
  resultsWords,
  whenWords,
} from "./suite-words";

const NOW = new Date("2026-12-23T17:00:00Z"); // noon in Miami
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
    expect(whenWords(draft, NOW)).toBe("Not scheduled");
  });

  it("leads with the rates on a phone, and never says 0% while nobody is counting", () => {
    // Each rate holds together: a narrow row breaks between them.
    expect(resultsWords(results())).toBe("34%\u00a0open\u00a0rate · 8%\u00a0click\u00a0rate");
    expect(resultsWords(results({ opened: 0, clicked: 0 }))).toBe("1,180 delivered");
    expect(resultsWords(null)).toBe("No results yet");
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
      ["1,204", "38 new in 30 days"],
      ["3,510", "3 campaigns in 30 days"],
      ["240", "7% click rate"],
      ["9", "$38,400 in 30 days"],
    ]);
  });

  it("leaves the dollars out for someone the door gave none", () => {
    expect(read({ bookedCents30: null })[3]).toEqual(["9", "Last 30 days"]);
  });

  it("says why there's no number yet, never 0", () => {
    const [, delivered, clicked] = read({ delivered30: null, clicked30: null });
    expect(delivered).toEqual([null, "Results arrive within the hour"]);
    expect(clicked).toEqual([null, "Results arrive within the hour"]);
    expect(read({ clicked30: null })[2]).toEqual([null, "Click tracking is off in Resend"]);
  });

  it("is a plain 0 when nothing was sent", () => {
    const quiet = read({ campaigns30: 0, delivered30: null, clicked30: null });
    expect(quiet[1]).toEqual(["0", "No campaigns in 30 days"]);
    expect(quiet[2]).toEqual(["0", "No campaigns in 30 days"]);
  });
});

describe("the calendar's facts", () => {
  it("says when a campaign goes, and that a planned draft won't by itself", () => {
    expect(campaignFact({ at: AT })).toBe("10:00 AM ET");
    expect(campaignFact({ at: null })).toBe("Planned, not scheduled");
  });

  it("says an offer's dates as the Offers list does", () => {
    const dates = (from: string, to: string | null) => offerFact({ from, to }, NOW);
    expect(dates("2026-12-18", "2026-12-30")).toBe("Dec 18–Dec 30");
    expect(dates("2026-12-18", "2027-01-04")).toBe("Dec 18–Jan 4");
    expect(dates("2026-12-18", null)).toBe("From Dec 18");
    // Its first and last day are the team's, in summer time too.
    expect(dates("2026-10-01", "2026-10-31")).toBe("Oct 1–Oct 31");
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
