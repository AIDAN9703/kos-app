import { describe, expect, it } from "vitest";
import type { CalendarCampaign, SocialPost } from "@/features/marketing/marketing.types";
import type { SocialShareStatus } from "@/shared/domain/values";
import {
  canMove,
  canMoveTo,
  itemLabel,
  itemLine,
  itemLook,
  itemsOn,
  moved,
  type CalendarItem,
} from "./calendar-items";

const TODAY = "2026-12-23";
const TEN = new Date("2026-12-26T15:00:00Z"); // 10 in the morning in Miami

const campaign = (c: Partial<CalendarCampaign> = {}): CalendarItem => ({
  kind: "campaign",
  of: {
    id: "c1",
    label: "Holiday offer",
    status: "DRAFT",
    day: "2026-12-26",
    at: null,
    notSent: false,
    ...c,
  },
});
const post = (p: Partial<SocialPost> = {}): CalendarItem => ({
  kind: "post",
  of: {
    id: "p1",
    title: "Sunset reel",
    channels: ["INSTAGRAM", "TIKTOK"],
    day: "2026-12-26",
    minutes: 600,
    format: null,
    visual: "",
    caption: "",
    imageUrl: null,
    campaign: null,
    publishedAt: null,
    buffer: null,
    ...p,
  },
});

const inBuffer = (status: SocialShareStatus): CalendarItem =>
  post({
    buffer: {
      shares: [{ id: "s1", postId: "p1", channel: "INSTAGRAM", status, dueAt: TEN, error: null }],
      hold: "This post is scheduled in Buffer. Change it in Buffer first.",
    },
  });

const draft = campaign();
const scheduled = campaign({ status: "SCHEDULED", at: TEN });
const sent = campaign({ status: "SENT", day: "2026-12-20", at: TEN });
const notSent = campaign({ notSent: true });
const planned = post();
const overdue = post({ day: "2026-12-22" });
const published = post({ day: "2026-12-22", publishedAt: TEN });

describe("a day's items", () => {
  it("puts its campaigns first, then its posts, each by time and what has none first", () => {
    const at = (iso: string) => new Date(iso);
    const calendar = {
      campaigns: [
        campaign({ id: "draft" }),
        campaign({ id: "ten", status: "SCHEDULED", at: TEN }),
        campaign({ id: "other day", day: "2026-12-27" }),
        campaign({ id: "nine at night", status: "SCHEDULED", at: at("2026-12-27T02:00:00Z") }),
      ].flatMap((i) => (i.kind === "campaign" ? [i.of] : [])),
      posts: [
        post({ id: "no time", minutes: null }),
        post({ id: "eight", minutes: 480 }),
        post({ id: "noon", minutes: 720 }),
      ].flatMap((i) => (i.kind === "post" ? [i.of] : [])),
    };
    expect(itemsOn(calendar, "2026-12-26").map((i) => i.of.id)).toEqual([
      "draft",
      "ten",
      "nine at night",
      "no time",
      "eight",
      "noon",
    ]);
  });
});

describe("a block", () => {
  it("has the color of its status, amber for what needs someone", () => {
    const looks = [draft, scheduled, sent, notSent, planned, overdue, published].map((item) =>
      itemLook(item, TODAY)
    );
    expect(looks).toEqual(["DRAFT", "SCHEDULED", "DONE", "ATTENTION", "POST", "ATTENTION", "DONE"]);
  });

  it("says its time, or what's wrong, and nothing for a post with no time", () => {
    const lines = [draft, scheduled, notSent, planned, overdue, published].map((item) =>
      itemLine(item, TODAY)
    );
    expect(lines).toEqual(["Draft", "10:00 AM", "Not sent", "10:00 AM", "Overdue", "10:00 AM"]);
    expect(itemLine(post({ minutes: null }), TODAY)).toBeNull();
  });

  it("shows a post that Buffer has as scheduled, or in words what it still needs", () => {
    const items = (["SCHEDULED", "NEEDS_APPROVAL", "UNKNOWN"] as const).map(inBuffer);
    expect(items.map((item) => itemLook(item, TODAY))).toEqual([
      "SCHEDULED",
      "ATTENTION",
      "ATTENTION",
    ]);
    expect(items.map((item) => itemLine(item, TODAY))).toEqual([
      "10:00 AM",
      "Needs approval",
      "Check Buffer",
    ]);
    expect(itemLabel(items[1], TODAY)).toBe(
      "Sunset reel, needs approval, 10:00 AM, Instagram, TikTok"
    );
  });

  it("says all of it to a screen reader", () => {
    expect(itemLabel(scheduled, TODAY)).toBe("Holiday offer, scheduled, 10:00 AM");
    expect(itemLabel(notSent, TODAY)).toBe("Holiday offer, not sent");
    expect(itemLabel(planned, TODAY)).toBe("Sunset reel, planned, 10:00 AM, Instagram, TikTok");
    expect(itemLabel(post({ day: "2026-12-22", minutes: null }), TODAY)).toBe(
      "Sunset reel, overdue, Instagram, TikTok"
    );
  });
});

describe("dragging", () => {
  it("moves a draft and an unpublished post, and nothing that's scheduled or out", () => {
    expect([draft, notSent, planned, overdue].map(canMove)).toEqual([true, true, true, true]);
    expect([scheduled, sent, published].map(canMove)).toEqual([false, false, false]);
  });

  it("leaves a post where it is while Buffer has it", () => {
    const hold = "This post is scheduled in Buffer. Change it in Buffer first.";
    expect(canMove(post({ buffer: { shares: [], hold } }))).toBe(false);
    expect(canMove(post({ buffer: { shares: [], hold: null } }))).toBe(true);
  });

  it("puts a draft on today or later, a post on any day, and neither where it is", () => {
    const days = ["2026-12-22", TODAY, "2026-12-26", "2027-01-02"];
    const to = (item: CalendarItem) => days.filter((day) => canMoveTo(item, day, TODAY));
    expect(to(draft)).toEqual([TODAY, "2027-01-02"]);
    expect(to(planned)).toEqual(["2026-12-22", TODAY, "2027-01-02"]);
    expect(to(sent)).toEqual([]);
  });

  it("shows it on its new day at once, and only it", () => {
    const calendar = {
      month: "2026-12",
      campaigns: draft.kind === "campaign" ? [draft.of] : [],
      posts: planned.kind === "post" ? [planned.of] : [],
      offers: [],
    };
    const day = "2026-12-28";
    expect(moved(calendar, { item: planned, day }).posts[0]).toMatchObject({ id: "p1", day });
    expect(moved(calendar, { item: planned, day }).campaigns).toBe(calendar.campaigns);
    expect(moved(calendar, { item: draft, day }).campaigns[0]).toMatchObject({ id: "c1", day });
  });
});
