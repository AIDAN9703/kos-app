import { describe, expect, it } from "vitest";
import { socialPostSchema } from "../marketing.validation";
import { byDayThenTime, channelWords, postStatus } from "./social-posts";

describe("social posts", () => {
  it("names its channels in one order, however they were picked", () => {
    expect(channelWords(["YOUTUBE", "INSTAGRAM"])).toBe("Instagram, YouTube");
    expect(channelWords([])).toBe("");
  });

  it("is overdue once its day has passed and nobody marked it", () => {
    const status = (day: string, publishedAt: Date | null = null) =>
      postStatus({ day, publishedAt }, "2026-12-23");
    expect(status("2026-12-23")).toBe("PLANNED");
    expect(status("2026-12-22")).toBe("OVERDUE");
    expect(status("2026-12-22", new Date())).toBe("PUBLISHED");
  });

  it("comes by day, then time, with no time first", () => {
    const post = (day: string, minutes: number | null) => ({ day, minutes });
    const sorted = [post("2026-12-24", 600), post("2026-12-23", 1080), post("2026-12-24", null)];
    expect(sorted.sort(byDayThenTime).map((p) => [p.day, p.minutes])).toEqual([
      ["2026-12-23", 1080],
      ["2026-12-24", null],
      ["2026-12-24", 600],
    ]);
  });

  it("needs a title, a channel and a day", () => {
    const parsed = socialPostSchema.safeParse({ title: " ", channels: [], day: "soon" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.flatten().fieldErrors).toEqual({
      title: ["Enter a title."],
      channels: ["Select at least one channel."],
      day: ["Select a date."],
    });
    expect(
      socialPostSchema.parse({
        title: " Reel ",
        channels: ["TIKTOK", "INSTAGRAM", "TIKTOK"],
        day: "2026-12-24",
        imageUrl: "",
      })
    ).toEqual({
      title: "Reel",
      channels: ["INSTAGRAM", "TIKTOK"],
      day: "2026-12-24",
      minutes: null,
      caption: "",
      imageUrl: null,
      campaignId: null,
    });
  });
});
