import { describe, expect, it } from "vitest";
import type { CampaignBookings, CampaignResults } from "@/features/marketing/marketing.types";
import {
  bookingsWords,
  deliverabilityRows,
  deliverabilityWarning,
  outcomeFigures,
  outcomeNotes,
  scheduledFigures,
  scheduleSentence,
  type Outcome,
} from "./campaign-outcome";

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

const HOLIDAY: Outcome["offer"] = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "HOLIDAY",
  name: "Holiday 2026",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00Z"),
  endsAt: null,
  status: "LIVE",
};

const sent = (o: Partial<Outcome> = {}): Outcome => ({
  sentAt: new Date("2026-12-21T15:00:00Z"),
  recipientCount: 1204,
  results: results(),
  offer: HOLIDAY,
  ...o,
});

const booked = (o: Partial<CampaignBookings> = {}): CampaignBookings => ({
  trips: 9,
  bookedCents: 3_840_000 as CampaignBookings["bookedCents"],
  campaigns: 1,
  ...o,
});

describe("outcomeFigures", () => {
  const figures = (c: Partial<Outcome>, b: CampaignBookings | null = null) =>
    outcomeFigures(sent(c), b, NOW);
  const words = (c: Partial<Outcome>, b: CampaignBookings | null = null) =>
    figures(c, b).map(({ label, value, line }) => [label, value, line]);

  it("counts the delivered of the recipients, and the rates of the delivered", () => {
    expect(words({}, booked())).toEqual([
      ["Delivered", "1,188", "of 1,204 recipients"],
      ["Open rate", "35%", "412 opened"],
      ["Click rate", "8%", "96 clicked"],
      ["Bookings", "9", "$38,400 with HOLIDAY"],
    ]);
    const [delivered, opened] = figures({}, booked());
    expect(delivered.percent).toBeCloseTo((1188 / 1204) * 100);
    expect(opened.percent).toBeCloseTo((412 / 1188) * 100);
  });

  it("has no bar for bookings, which are no share of the emails", () => {
    const bars = (c: Partial<Outcome>, b: CampaignBookings | null) =>
      figures(c, b).map((f) => f.percent !== undefined);
    expect(bars({}, booked())).toEqual([true, true, true, false]);
    expect(bars({ offer: null }, null)).toEqual([true, true, true, false]);
    expect(bars({ results: null }, booked())).toEqual([true, true, true, false]);
  });

  it("gives the bookings' worth only to whoever may see it, and says when there's no offer", () => {
    expect(words({}, booked({ bookedCents: null }))[3]).toEqual(["Bookings", "9", "with HOLIDAY"]);
    expect(words({}, booked({ trips: 0 }))[3]).toEqual(["Bookings", "0", "with HOLIDAY"]);
    expect(words({ offer: null })[3]).toEqual(["Bookings", null, "No offer"]);
  });

  it("never says 0% for what nobody counts", () => {
    const uncounted = { results: results({ opened: 0, clicked: 0 }) };
    expect(words(uncounted).slice(1, 3)).toEqual([
      ["Open rate", null, "Tracking is off"],
      ["Click rate", null, "Tracking is off"],
    ]);
    expect(outcomeNotes(sent(uncounted), null, NOW)).toEqual([
      "Open and click tracking is off for the sending domain. Turn it on in Resend, the email service, to track future campaigns.",
    ]);
  });

  it("keeps every figure while the results are on their way, so nothing jumps", () => {
    expect(words({ results: null }, booked({ trips: 0 }))).toEqual([
      ["Delivered", null, "Pending"],
      ["Open rate", null, "Pending"],
      ["Click rate", null, "Pending"],
      ["Bookings", "0", "with HOLIDAY"],
    ]);
    expect(outcomeNotes(sent({ results: null }), null, NOW)).toEqual([
      "Results arrive within the hour.",
    ]);
  });

  it("stops promising results a month after it went", () => {
    const longAgo = sent({ results: null, sentAt: new Date("2026-10-28T13:00:00Z") });
    expect(outcomeFigures(longAgo, null, NOW)[0]).toMatchObject({
      value: null,
      line: "No results",
    });
    expect(outcomeNotes(longAgo, null, NOW)).toEqual([]);
  });

  it("says a few out of many as under 1%, and never fills past the bar", () => {
    expect(words({ results: results({ clicked: 2 }) })[2]).toEqual([
      "Click rate",
      "under 1%",
      "2 clicked",
    ]);
    // More delivered than were counted at the send: someone joined the list in between.
    const [delivered] = figures({ recipientCount: 1000 });
    expect(delivered).toMatchObject({ value: "1,188", line: "recipients", percent: 100 });
  });
});

describe("outcomeNotes", () => {
  it("says open rates are approximate, and whose the bookings are", () => {
    const notes = outcomeNotes(sent(), booked(), NOW);
    expect(notes[0]).toMatch(/^Open rates are approximate/);
    expect(notes[1]).toBe("Bookings include every trip booked with HOLIDAY.");
    expect(outcomeNotes(sent(), booked({ campaigns: 3 }), NOW)[1]).toBe(
      "HOLIDAY is in 3 campaigns, and its bookings count toward each."
    );
  });
});

describe("bookingsWords", () => {
  it("counts them, with their worth for whoever may see it", () => {
    expect(bookingsWords(booked())).toBe("9 bookings, $38,400");
    expect(bookingsWords(booked({ trips: 1, bookedCents: null }))).toBe("1 booking");
  });
});

describe("deliverability", () => {
  it("gives each count, its share and how it stands", () => {
    const rows = deliverabilityRows(results({ delivered: 820, bounced: 70, complained: 6 }));
    expect(rows).toEqual([
      { label: "Bounced", count: "70", share: "7.9%", high: true },
      { label: "Spam complaints", count: "6", share: "0.7%", high: true },
      { label: "Unsubscribed", count: "3", share: "0.4%", high: false },
    ]);
  });

  it("says what to do about spam complaints and bounces, and nothing while they're normal", () => {
    expect(deliverabilityWarning(results())).toBeNull();
    // A high unsubscribe rate shows in its row, and stops nothing.
    expect(deliverabilityWarning(results({ unsubscribed: 100 }))).toBeNull();

    const spam = deliverabilityWarning(results({ delivered: 820, complained: 6 }));
    expect(spam?.title).toBe("High spam complaints");
    expect(spam?.lines).toHaveLength(1);
    expect(spam?.lines[0]).toMatch(/^6 of 820 recipients marked this email as spam/);
    // Resend can count the complaints before the deliveries.
    const early = deliverabilityWarning(results({ delivered: 0, complained: 3 }));
    expect(early?.lines[0]).toMatch(/^3 recipients marked this email as spam/);

    const bounced = deliverabilityWarning(results({ bounced: 90 }));
    expect(bounced?.title).toBe("High bounce rate");
    // Only a permanent bounce unsubscribes an address.
    expect(bounced?.lines).toEqual([
      "90 emails bounced. Addresses that bounced permanently are unsubscribed. Exclude older lists from the next campaign.",
    ]);

    const both = deliverabilityWarning(results({ delivered: 820, bounced: 70, complained: 6 }));
    expect(both?.title).toBe("High spam complaints and bounces");
    expect(both?.lines).toHaveLength(2);
  });
});

describe("a scheduled campaign", () => {
  const scheduledAt = new Date("2026-12-26T15:00:00Z");
  const words = (at: Date) =>
    scheduledFigures({ scheduledAt: at, recipientCount: 1204 }, NOW).map(
      ({ label, value, line }) => [label, value, line]
    );

  it("shows when it goes and to about how many", () => {
    expect(words(scheduledAt)).toEqual([
      ["Scheduled for", "Sat, Dec 26", "10:00 AM ET"],
      ["Estimated recipients", "1,204", "Counted when scheduled"],
    ]);
    const [when] = words(new Date("2026-12-22T16:59:00Z"));
    expect(when).toEqual(["Scheduled for", "Tue, Dec 22", "11:59 AM ET, sending now"]);
  });

  it("says when it goes on the Overview, or that it's going, or that nobody knows", () => {
    const says = (c: Partial<Parameters<typeof scheduleSentence>[0]>) =>
      scheduleSentence({ scheduledAt, recipientCount: 1204, resendBroadcastId: "b_1", ...c }, NOW);
    expect(says({})).toBe("Scheduled for Sat, Dec 26, 10:00 AM ET. About 1,204 recipients.");
    expect(says({ scheduledAt: new Date("2026-12-22T16:59:00Z") })).toMatch(
      /^Sending now to 1,204 recipients\./
    );
    expect(says({ resendBroadcastId: null })).toMatch(/isn't confirmed/);
  });
});
