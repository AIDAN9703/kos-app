import { describe, expect, it } from "vitest";
import { postDate, postDay, postHeadline, saveStateWords } from "./blog-words";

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

describe("postDate", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  const post = {
    createdAt: new Date("2026-10-01T15:00:00Z"),
    publishedAt: new Date("2026-10-28T15:00:00Z"),
  };

  it("is the day a published post went up, and the day any other was made", () => {
    expect(postDate({ ...post, status: "PUBLISHED" }, now)).toBe("Wed, Oct 28");
    expect(postDate({ ...post, status: "PUBLISHED", publishedAt: null }, now)).toBe("Thu, Oct 1");
    expect(postDate({ ...post, status: "ARCHIVED" }, now)).toBe("Thu, Oct 1");
  });
});

describe("saveStateWords", () => {
  const post = {
    title: "Five sandbars",
    slug: "five-sandbars",
    excerpt: "Where to anchor.",
    content: "Start early.",
    author: "Robin",
  };
  const edited = { isNew: false, changed: true };

  it("lists what's missing first, in the form's order", () => {
    expect(saveStateWords({ ...post, content: "", title: "" }, edited)).toBe(
      "Missing: title, content"
    );
    expect(saveStateWords({ ...post, slug: "" }, { isNew: true, changed: true })).toBe(
      "Missing: URL slug"
    );
  });

  it("then whether there's anything to save", () => {
    expect(saveStateWords(post, edited)).toBe("Unsaved changes");
    expect(saveStateWords(post, { isNew: false, changed: false })).toBe("No changes");
    expect(saveStateWords(post, { isNew: true, changed: true })).toBe("All sections complete");
  });
});
