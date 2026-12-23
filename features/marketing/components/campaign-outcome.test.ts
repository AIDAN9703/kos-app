import { describe, expect, it } from "vitest";
import type { CampaignBookings, CampaignResults } from "@/features/marketing/marketing.types";
import { outcomeBars, outcomeNotes, outcomeSentence, type Outcome } from "./campaign-outcome";

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");

const results = (o: Partial<CampaignResults> = {}): CampaignResults => ({
  delivered: 1188,
  opened: 412,
  clicked: 96,
  bounced: 16,
  complained: 0,
  unsubscribed: 3,
  at: NOW,
  ...o,
});

const sent = (o: Partial<Outcome> = {}): Outcome => ({
  status: "SENT",
  scheduledAt: null,
  sentAt: new Date("2026-12-21T15:00:00Z"),
  recipientCount: 1204,
  results: results(),
  offer: {
    id: "00000000-0000-4000-8000-000000000001",
    code: "HOLIDAY",
    name: "Holiday 2026",
    gives: "10% off the charter",
    openTo: "ANYONE",
    startsAt: new Date("2026-12-20T05:00:00Z"),
    endsAt: null,
    status: "LIVE",
  },
  resendBroadcastId: "b_1",
  ...o,
});

const booked = (o: Partial<CampaignBookings> = {}): CampaignBookings => ({
  trips: 9,
  bookedCents: 3_840_000 as CampaignBookings["bookedCents"],
  campaigns: 1,
  ...o,
});

const says = (c: Partial<Outcome>, b: CampaignBookings | null = null) =>
  outcomeSentence(sent(c), b, NOW);

describe("outcomeSentence", () => {
  it("leads with the trips, and their worth only for who may see it", () => {
    expect(says({}, booked())).toBe("9 trips booked with HOLIDAY, worth $38,400.");
    expect(says({}, booked({ trips: 1, bookedCents: null }))).toBe("1 trip booked with HOLIDAY.");
  });

  it("then the clicks, then who it reached", () => {
    expect(says({}, booked({ trips: 0 }))).toBe(
      "No trips booked with HOLIDAY yet. 96 people clicked."
    );
    expect(says({ offer: null })).toBe("96 people clicked.");
    expect(says({ offer: null, results: results({ clicked: 0 }) })).toBe(
      "Delivered to 1,188 people."
    );
    expect(says({ offer: null, results: results({ opened: 0, clicked: 0 }) })).toBe(
      "Delivered to 1,188 people."
    );
  });

  it("promises results only while they may still come", () => {
    const none = { offer: null, results: null };
    expect(says(none)).toBe("Sent to 1,204 people. The results come in within the hour.");
    expect(says({ ...none, sentAt: new Date("2026-10-28T13:00:00Z") })).toBe(
      "Sent to 1,204 people."
    );
  });

  it("doesn't say one went out when Resend never answered", () => {
    const unanswered = { results: null, resendBroadcastId: null };
    expect(says(unanswered, booked())).toBe("We don't know if this went out.");
    expect(outcomeBars(sent(unanswered), null, NOW)).toEqual([]);
    expect(outcomeBars(sent(unanswered), booked(), NOW).map((b) => b.label)).toEqual([
      "Booked with HOLIDAY",
    ]);
  });

  it("says when a schedule goes, or that it's going, or that nobody knows", () => {
    const scheduled = { status: "SCHEDULED" as const, sentAt: null, results: null };
    const scheduledAt = new Date("2026-12-26T15:00:00Z");
    expect(says({ ...scheduled, scheduledAt })).toBe(
      "Goes out Sat, Dec 26, 10:00 AM ET to about 1,204 people."
    );
    expect(says({ ...scheduled, scheduledAt: new Date("2026-12-22T16:59:00Z") })).toMatch(
      /^Going out now to 1,204 people\./
    );
    expect(says({ ...scheduled, scheduledAt, resendBroadcastId: null })).toMatch(/don't know/);
  });
});

describe("outcomeBars", () => {
  const bars = (c: Partial<Outcome>, b: CampaignBookings | null = null) =>
    outcomeBars(sent(c), b, NOW);
  const words = (c: Partial<Outcome>, b: CampaignBookings | null = null) =>
    bars(c, b).map((bar) => [bar.label, bar.words]);

  it("measures every row against the people it went to", () => {
    expect(words({}, booked())).toEqual([
      ["Delivered", "1,188 of 1,204 people"],
      ["Opened", "About 412 (35%)"],
      ["Clicked", "96 (8%)"],
      ["Booked with HOLIDAY", "9 trips"],
    ]);
    const [delivered, , , trips] = bars({}, booked());
    expect(delivered.percent).toBeCloseTo((1188 / 1204) * 100);
    expect(trips).toMatchObject({ tone: "booked" });
    expect(trips.percent).toBeLessThan(1);
  });

  it("never says 0% for what nobody counts", () => {
    const uncounted = { offer: null, results: results({ opened: 0, clicked: 0 }) };
    expect(words(uncounted).slice(1)).toEqual([
      ["Opened", "Not counted yet"],
      ["Clicked", "Not counted yet"],
    ]);
    expect(outcomeNotes(sent(uncounted), null).join(" ")).toMatch(/Switch it on in Resend/);
  });

  it("keeps every row while the results are on their way, so nothing jumps", () => {
    expect(words({ results: null }, booked({ trips: 0 }))).toEqual([
      ["Delivered", "Not in yet"],
      ["Opened", "Not in yet"],
      ["Clicked", "Not in yet"],
      ["Booked with HOLIDAY", "0 trips"],
    ]);
    const longAgo = new Date("2026-10-28T13:00:00Z");
    expect(words({ results: null, sentAt: longAgo, offer: null })[0][1]).toBe("No results");
  });

  it("says a few out of many as under 1%, and never fills past the row", () => {
    expect(words({ results: results({ clicked: 2 }) })[2][1]).toBe("2 (under 1%)");
    // More delivered than were counted at the send: someone joined the list in between.
    const [delivered] = bars({ recipientCount: 1000 });
    expect(delivered).toMatchObject({ words: "1,188 people", percent: 100 });
  });
});

describe("outcomeNotes", () => {
  it("says so when the code went out in more than one campaign", () => {
    expect(outcomeNotes(sent(), booked({ campaigns: 3 })).join(" ")).toContain(
      "HOLIDAY went out in 3 campaigns, so its trips count for all of them."
    );
    expect(outcomeNotes(sent(), booked()).join(" ")).toContain("however the guest got the code");
  });
});
