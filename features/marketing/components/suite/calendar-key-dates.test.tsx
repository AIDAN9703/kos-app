import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MarketingCalendar, SocialPost } from "@/features/marketing/marketing.types";
import { MonthGrid } from "./MonthGrid";
import { MonthList } from "./MonthList";

const NOW = new Date("2027-02-01T17:00:00Z");
const TODAY = "2027-02-01";
const nothing = () => {};

const post = (day: string) =>
  ({
    id: `post-${day}`,
    title: "Dock tour",
    channels: ["INSTAGRAM"],
    day,
    minutes: 600,
    format: null,
    visual: "",
    caption: "",
    imageUrl: null,
    campaign: null,
    publishedAt: null,
  }) as SocialPost;
const calendar = (month: string, posts: SocialPost[] = []): MarketingCalendar => ({
  month,
  campaigns: [],
  posts,
  offers: [],
});

const grid = (of: MarketingCalendar) =>
  renderToStaticMarkup(
    <MonthGrid
      calendar={of}
      now={NOW}
      today={TODAY}
      onOpen={nothing}
      onOpenPost={nothing}
      onMove={nothing}
    />
  );
const list = (of: MarketingCalendar) =>
  renderToStaticMarkup(<MonthList calendar={of} now={NOW} today={TODAY} onOpenPost={nothing} />);
/** The list's days: each title, with what's beside it. */
const days = (markup: string) =>
  [...markup.matchAll(/<h3[^>]*>([^<]*)<\/h3>(?:<p[^>]*>([^<]*)<\/p>)?/g)].map(([, day, note]) => [
    day,
    note?.replaceAll("&#x27;", "'"),
  ]);

describe("key dates on the calendar", () => {
  it("are one muted line on their day, never pressed, colored or on a phone's grid", () => {
    const lines = [
      ...grid(calendar("2027-02")).matchAll(
        /<span aria-hidden="true" class="([^"]*truncate[^"]*)">([^<]*)</g
      ),
    ];
    expect(lines.map(([, , words]) => words.replaceAll("&#x27;", "'"))).toEqual([
      "Miami Boat Show",
      "Miami Boat Show",
      "Miami Boat Show",
      "Miami Boat Show",
      "Valentine's Day · Miami Boat Show",
      "Presidents' Day",
    ]);
    for (const [, look] of lines) {
      expect(look).toContain("pointer-events-none");
      expect(look).toContain("text-muted-foreground");
      expect(look).toContain("max-md:hidden");
      expect(look).not.toMatch(/\bbg-|\bring-|text-primary/);
    }
  });

  it("are read out with their day", () => {
    const label = (day: string) =>
      new RegExp(`id="calendar-${day}" aria-label="([^"]*)"`)
        .exec(grid(calendar("2027-02", [post("2027-02-15")])))?.[1]
        .replaceAll("&#x27;", "'");
    expect(label("2027-02-15")).toBe(
      "Mon, Feb 15: Dock tour, planned, 10:00 AM, Instagram; Presidents' Day"
    );
    expect(label("2027-02-16")).toBe("Tue, Feb 16: nothing scheduled");
  });

  it("are beside their day in a phone's list, an event only once until something is planned on it", () => {
    expect(days(list(calendar("2027-02")))).toEqual([
      ["Wed, Feb 10", "Miami Boat Show"],
      ["Sun, Feb 14", "Valentine's Day"],
      ["Mon, Feb 15", "Presidents' Day"],
    ]);
    expect(days(list(calendar("2027-02", [post("2027-02-12"), post("2027-02-20")])))).toEqual([
      ["Wed, Feb 10", "Miami Boat Show"],
      ["Fri, Feb 12", "Miami Boat Show"],
      ["Sun, Feb 14", "Valentine's Day"],
      ["Mon, Feb 15", "Presidents' Day"],
      ["Sat, Feb 20", undefined],
    ]);
  });

  it("list an event that began the month before on the first", () => {
    expect(days(list(calendar("2027-05")))[0]).toEqual(["Sat, May 1", "Miami Grand Prix"]);
    expect(days(list(calendar("2027-04")))).toEqual([["Fri, Apr 30", "Miami Grand Prix"]]);
  });

  it("don't count as something planned", () => {
    expect(list(calendar("2027-02"))).toContain("No campaigns or posts in February.");
    expect(list(calendar("2027-02", [post("2027-02-12")]))).not.toContain("No campaigns or posts");
  });
});
