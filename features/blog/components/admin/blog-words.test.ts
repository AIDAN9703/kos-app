import { describe, expect, it } from "vitest";
import { postDay, postHeadline } from "./blog-words";

describe("postHeadline", () => {
  it("drops the site name a title carries for search engines", () => {
    expect(postHeadline("Five sandbars worth the trip | KOS Yachts")).toBe(
      "Five sandbars worth the trip"
    );
    expect(postHeadline("Hurricane season - KOS Yachts")).toBe("Hurricane season");
  });

  it("leaves any other title alone", () => {
    expect(postHeadline("KOS Yachts joins the Miami boat show")).toBe(
      "KOS Yachts joins the Miami boat show"
    );
    expect(postHeadline("KOS Yachts")).toBe("KOS Yachts");
  });
});

describe("postDay", () => {
  const now = new Date("2026-10-30T12:00:00Z");

  it("names the day, with the year only when it isn't this one", () => {
    expect(postDay(new Date("2026-10-28T15:00:00Z"), now)).toBe("Wed, Oct 28");
    expect(postDay("2025-07-04T16:00:00Z", now)).toBe("Fri, Jul 4, 2025");
  });

  it("reads the day on the team's clock", () => {
    // 2:00 AM UTC on the 29th is still the 28th in Miami.
    expect(postDay(new Date("2026-10-29T02:00:00Z"), now)).toBe("Wed, Oct 28");
  });
});
