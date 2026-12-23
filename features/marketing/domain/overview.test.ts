import { describe, expect, it } from "vitest";
import type { OfferStatus } from "@/features/offers/offer.types";
import type { CampaignListItem, CampaignResults } from "../marketing.types";
import { calendarOf } from "./calendar";
import { campaignHealth, clicksCounted, smallShareWords } from "./campaign-results";
import { addressProblem, campaignsOverview, syncProblem } from "./overview";

/** Marketing's Overview and calendar, and how results read. Days are the team's: Eastern. */

const now = new Date("2026-12-23T15:00:00.000Z");
const since = new Date("2026-11-23T15:00:00.000Z");

const results = (r: Partial<CampaignResults> = {}): CampaignResults => ({
  delivered: 100,
  opened: 40,
  clicked: 10,
  bounced: 1,
  complained: 0,
  unsubscribed: 0,
  at: now,
  ...r,
});
const campaign = (id: string, c: Partial<CampaignListItem> = {}): CampaignListItem => ({
  id,
  name: id,
  subject: "",
  audience: "ALL",
  status: "DRAFT",
  imageUrl: null,
  offerCode: null,
  plannedFor: null,
  scheduledAt: null,
  sentAt: null,
  failedSend: null,
  recipientCount: null,
  resendBroadcastId: null,
  results: null,
  updatedAt: now,
  ...c,
});
const sent = (id: string, sentAt: string, r: CampaignResults | null = null) =>
  campaign(id, { status: "SENT", sentAt: new Date(sentAt), results: r });
const scheduled = (id: string, at: string, resendBroadcastId: string | null = "b_1") =>
  campaign(id, { status: "SCHEDULED", scheduledAt: new Date(at), resendBroadcastId });

describe("how results read", () => {
  it("doesn't take 0 opened and 0 clicked for an answer from 20 delivered on", () => {
    expect(clicksCounted(results({ delivered: 20, opened: 0, clicked: 0 }))).toBe(false);
    expect(clicksCounted(results({ delivered: 19, opened: 0, clicked: 0 }))).toBe(true);
    expect(clicksCounted(results({ delivered: 500, opened: 0, clicked: 1 }))).toBe(true);
  });

  it("calls up to 4% bounced and 0.08% spam healthy", () => {
    expect(campaignHealth(results({ delivered: 96, bounced: 4 })).bounced).toBe("FINE");
    expect(campaignHealth(results({ delivered: 95, bounced: 5 })).bounced).toBe("TOO_MANY");
    expect(campaignHealth(results({ delivered: 3750, complained: 3 })).spam).toBe("FINE");
    expect(campaignHealth(results({ delivered: 3749, complained: 3 })).spam).toBe("TOO_MANY");
    // Two reports in a small send are past the rate, but too few to say.
    expect(campaignHealth(results({ delivered: 50, complained: 2 })).spam).toBe("FINE");
    expect(campaignHealth(results({ delivered: 0, bounced: 0 }))).toEqual({
      bounced: "FINE",
      spam: "FINE",
      unsubscribed: "FINE",
    });
  });

  it("calls over 1% unsubscribed high, once there are more than two", () => {
    const { unsubscribed: at } = campaignHealth(results({ delivered: 900, unsubscribed: 9 }));
    expect(at).toBe("FINE");
    const { unsubscribed: over } = campaignHealth(results({ delivered: 899, unsubscribed: 9 }));
    expect(over).toBe("TOO_MANY");
    const { unsubscribed: few } = campaignHealth(results({ delivered: 50, unsubscribed: 2 }));
    expect(few).toBe("FINE");
  });

  it("keeps the digits of a share that matters below 1%", () => {
    expect(smallShareWords(1, 1180)).toBe("0.08%");
    expect(smallShareWords(6, 820)).toBe("0.7%");
    expect(smallShareWords(70, 890)).toBe("7.9%");
    expect(smallShareWords(0, 1180)).toBe("0%");
    expect(smallShareWords(0, 0)).toBe("0%");
  });
});

describe("campaignsOverview", () => {
  const overview = (...campaigns: CampaignListItem[]) =>
    campaignsOverview(campaigns, { since, now });

  it("adds up the last 30 days, clicks only where they're counted", () => {
    const o = overview(
      sent("old", "2026-11-01T15:00:00Z", results({ delivered: 900 })),
      sent("counted", "2026-12-01T15:00:00Z", results()),
      sent("uncounted", "2026-12-10T15:00:00Z", results({ delivered: 50, opened: 0, clicked: 0 })),
      sent("unanswered", "2026-12-20T15:00:00Z")
    );
    expect(o).toMatchObject({ delivered30: 150, clicked30: 10, campaigns30: 3, sent: true });
    expect(o.recent.map((c) => c.id)).toEqual(["unanswered", "uncounted", "counted", "old"]);
  });

  it("says nothing of numbers nobody has yet", () => {
    expect(overview(sent("a", "2026-12-20T15:00:00Z"))).toMatchObject({
      delivered30: null,
      clicked30: null,
      campaigns30: 1,
    });
    expect(overview()).toMatchObject({ campaigns30: 0, next: null, recent: [], sent: false });
  });

  it("doesn't take one small campaign for counting clicks when the 30 days have none", () => {
    const none = { opened: 0, clicked: 0 };
    const big = sent("big", "2026-12-01T15:00:00Z", results({ delivered: 1188, ...none }));
    const small = (r: Partial<CampaignResults>) =>
      sent("small", "2026-12-10T15:00:00Z", results({ delivered: 8, ...r }));
    expect(overview(big, small(none))).toMatchObject({ delivered30: 1196, clicked30: null });
    expect(overview(big, small({ opened: 2, clicked: 0 }))).toMatchObject({ clicked30: 0 });
  });

  it("names the next to go out, or the one going out until it's marked sent", () => {
    const next = scheduled("next", "2026-12-24T15:00:00Z");
    const later = scheduled("later", "2026-12-28T15:00:00Z");
    expect(overview(later, next).next?.id).toBe("next");
    expect(overview(later, next).sent).toBe(true);
    const passed = "2026-12-23T14:59:00Z";
    expect(overview(later, next, scheduled("going out", passed)).next?.id).toBe("going out");
    // Nobody will ever mark this one sent.
    expect(overview(later, next, scheduled("unanswered", passed, null)).next?.id).toBe("next");
  });

  it("names a draft Resend sent to nobody, until it's sent again or deleted", () => {
    const failedSend = new Date("2026-12-23T15:00:00Z");
    const [problem, ...more] = overview(campaign("Holiday offer", { failedSend })).notSent;
    expect(more).toEqual([]);
    expect(problem).toMatchObject({ kind: "not-sent", campaignId: "Holiday offer" });
    expect(problem.message).toMatch(
      /^“Holiday offer” wasn't sent\. Resend, the email service, couldn't send it on .*10:00/
    );
    expect(overview(campaign("Holiday offer")).notSent).toEqual([]);
  });

  it("warns of a campaign too many marked as spam", () => {
    const bad = sent(
      "Holiday offer",
      "2026-12-20T15:00:00Z",
      results({ delivered: 1200, complained: 4 })
    );
    expect(overview(bad).spam).toEqual([
      {
        kind: "spam",
        message:
          "“Holiday offer” has a high spam rate: 4 of 1,200 recipients (0.3%) marked it as spam. Review its audience before sending another campaign.",
        campaignId: "Holiday offer",
      },
    ]);
  });

  it("gives the spam rate as the campaign's own page does, and one with nothing delivered yet", () => {
    const spam = (delivered: number) =>
      overview(sent("a", "2026-12-20T15:00:00Z", results({ delivered, complained: 3 }))).spam[0]
        .message;
    expect(spam(3500)).toContain("3 of 3,500 recipients (0.09%)");
    expect(spam(0)).toContain("high spam rate: 3 recipients marked it as spam.");
  });
});

describe("the other problems", () => {
  it("asks for the mailing address, or says who can add it", () => {
    expect(addressProblem("1 Harbor Way", true)).toEqual([]);
    expect(addressProblem(" ", true)[0].message).toMatch(
      /^Add a mailing address to send campaigns\./
    );
    expect(addressProblem(null, false)[0].message).toMatch(/A super admin can add it\.$/);
  });

  it("mentions the sync only when it failed with changes waiting", () => {
    expect(syncProblem(5, false)).toEqual([]);
    expect(syncProblem(0, true)).toEqual([]);
    expect(syncProblem(1, true)[0].message).toBe(
      "1 mailing list change hasn't synced with Resend, the email service."
    );
    expect(syncProblem(1200, true)[0].message).toMatch(/^1,200 mailing list changes haven't/);
  });
});

describe("calendarOf", () => {
  const day = (from: string, to: string | null, o: { status?: OfferStatus } = {}) => ({
    id: from,
    code: "HOLIDAY",
    percentBps: 1000,
    amountCents: null,
    startsAt: new Date(from),
    endsAt: to === null ? null : new Date(to),
    status: "LIVE" as const,
    ...o,
  });

  it("puts each campaign on its day, on the team's clock", () => {
    const { campaigns } = calendarOf(
      "2026-12",
      [
        // 9:30 PM on December 31 in New York, already January in UTC.
        scheduled("new year's eve", "2027-01-01T02:30:00Z"),
        sent("sent", "2026-12-10T15:00:00Z"),
        campaign("planned", { plannedFor: "2026-12-10" }),
        campaign("last week", { plannedFor: "2027-01-02" }), // the Saturday of December's last week
        campaign("next month", { plannedFor: "2027-01-03" }),
        campaign("no day"),
      ],
      []
    );
    expect(campaigns.map((c) => [c.label, c.day, c.at === null])).toEqual([
      ["planned", "2026-12-10", true],
      ["sent", "2026-12-10", false],
      ["new year's eve", "2026-12-31", false],
      ["last week", "2027-01-02", true],
    ]);
  });

  it("shows an offer on every page it has a day on, and never one that's off", () => {
    const offers = [
      day("2026-12-20T05:00:00Z", "2027-01-05T04:59:59.999Z"),
      day("2026-11-01T04:00:00Z", null),
      day("2026-12-01T05:00:00Z", null, { status: "TURNED_OFF" }),
      day("2026-10-01T04:00:00Z", "2026-11-29T04:59:59.999Z"), // ended the day before the page
    ];
    const shown = { code: "HOLIDAY", discount: "10% off", status: "LIVE" };
    expect(calendarOf("2026-12", [], offers).offers).toEqual([
      { ...shown, id: offers[1].id, from: "2026-11-01", to: null },
      { ...shown, id: offers[0].id, from: "2026-12-20", to: "2027-01-04" },
    ]);
    expect(calendarOf("2027-01", [], offers).offers).toHaveLength(2);
    expect(calendarOf("2027-02", [], offers).offers).toHaveLength(1);
  });
});
