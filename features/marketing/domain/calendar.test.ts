import { describe, expect, it } from "vitest";
import type { CampaignListItem, SocialPost } from "../marketing.types";
import { calendarDays, calendarOf } from "./calendar";

const campaign = (over: Partial<CampaignListItem>) => ({
  id: "c",
  name: "Holiday",
  subject: "",
  status: "DRAFT" as const,
  plannedFor: null,
  scheduledAt: null,
  sentAt: null,
  failedSend: null,
  ...over,
});
const on = (over: Partial<CampaignListItem>) =>
  calendarOf("2026-12", [campaign(over)], [], []).campaigns.map((c) => [c.day, c.notSent]);

describe("the month's page", () => {
  it("is whole weeks, Sunday first, over the end of the year", () => {
    const days = calendarDays("2026-12");
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-11-29", "2027-01-02", 35]);
    // Six weeks: it starts on a Saturday.
    expect(calendarDays("2027-05")).toHaveLength(42);
  });

  it("puts a campaign on the day it goes in Miami, and a draft on its planned day", () => {
    // 2:00 AM UTC on the 27th is still the 26th in Miami.
    const late = new Date("2026-12-27T02:00:00Z");
    expect(on({ status: "SENT", sentAt: late })).toEqual([["2026-12-26", false]]);
    expect(on({ status: "SCHEDULED", scheduledAt: late })).toEqual([["2026-12-26", false]]);
    expect(on({ plannedFor: "2026-12-31" })).toEqual([["2026-12-31", false]]);
    expect(on({})).toEqual([]);
  });

  it("keeps one that wasn't sent, on its planned day or the day it should have gone", () => {
    const failedSend = new Date("2026-12-23T15:00:00Z");
    expect(on({ failedSend })).toEqual([["2026-12-23", true]]);
    expect(on({ failedSend, plannedFor: "2026-12-28" })).toEqual([["2026-12-28", true]]);
  });

  it("orders posts by day, then time, one with no time first", () => {
    const post = (id: string, day: string, minutes: number | null) =>
      ({ id, day, minutes }) as SocialPost;
    const posts = [post("late", "2026-12-24", 900), post("next", "2026-12-25", 0)];
    const calendar = calendarOf("2026-12", [], [...posts, post("any", "2026-12-24", null)], []);
    expect(calendar.posts.map((p) => p.id)).toEqual(["any", "late", "next"]);
  });
});
