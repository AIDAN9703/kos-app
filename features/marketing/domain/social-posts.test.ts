import { describe, expect, it } from "vitest";
import type { SocialShareStatus } from "@/shared/domain/values";
import { socialPostSchema } from "../marketing.validation";
import { byDayThenTime, channelWords, postStatus } from "./social-posts";

describe("social posts", () => {
  it("names its channels in one order, however they were picked", () => {
    expect(channelWords(["YOUTUBE", "INSTAGRAM"])).toBe("Instagram, YouTube");
    expect(channelWords([])).toBe("");
  });

  it("is overdue once its day has passed and nobody marked it", () => {
    const status = (day: string, publishedAt: Date | null = null) =>
      postStatus({ day, publishedAt, buffer: null }, "2026-12-23");
    expect(status("2026-12-23")).toBe("PLANNED");
    expect(status("2026-12-22")).toBe("OVERDUE");
    expect(status("2026-12-22", new Date())).toBe("PUBLISHED");
  });

  it("never reads planned or overdue while Buffer has it, and says what needs someone first", () => {
    const status = (shares: SocialShareStatus[], hold: string | null = "Held", published = false) =>
      postStatus(
        {
          day: "2026-12-22",
          publishedAt: published ? new Date() : null,
          buffer: {
            shares: shares.map((s, i) => ({
              id: `s${i}`,
              postId: "p1",
              channel: "INSTAGRAM",
              status: s,
              dueAt: new Date(),
              error: null,
            })),
            hold,
          },
        },
        "2026-12-23"
      );
    expect(status(["SCHEDULED"])).toBe("SCHEDULED");
    expect(status(["SENDING", "FAILED"])).toBe("SCHEDULED");
    expect(status(["SCHEDULED", "NEEDS_APPROVAL"])).toBe("NEEDS_APPROVAL");
    expect(status(["NEEDS_APPROVAL", "UNKNOWN"])).toBe("UNKNOWN");
    // Free again: it's for someone to publish by hand, or is published.
    expect(status(["SCHEDULED"], null)).toBe("OVERDUE");
    expect(status(["SCHEDULED"], "Held", true)).toBe("PUBLISHED");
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
      format: null,
      visual: "",
      caption: "",
      imageUrl: null,
      campaignId: null,
    });
  });
});
