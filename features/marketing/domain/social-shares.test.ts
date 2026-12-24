import { describe, expect, it } from "vitest";
import type { BufferPost } from "@/shared/lib/services/buffer.client";
import type { BufferAccount, SharedPost, ShareRow } from "../social-shares.types";
import {
  accountProblem,
  channelsToSend,
  connectionWords,
  findLost,
  goneWords,
  holdProblem,
  imageForBuffer,
  isAsShown,
  isPublishedEverywhere,
  outcomeOf,
  plannedWith,
  postProblem,
  statusNow,
} from "./social-shares";

const NOW = new Date("2026-12-24T17:00:00Z"); // noon in Florida
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const ahead = (minutes: number) => ago(-minutes);

const post = (over: Partial<SharedPost> = {}): SharedPost => ({
  day: "2026-12-30",
  minutes: 18 * 60,
  channels: ["INSTAGRAM", "FACEBOOK"],
  format: "PHOTO",
  caption: "Golden hour",
  imageUrl: "https://ik.imagekit.io/example/bow.jpg",
  publishedAt: null,
  ...over,
});
const share = (over: Partial<ShareRow> = {}): ShareRow => ({
  id: "s1",
  postId: "p1",
  channel: "INSTAGRAM",
  bufferChannelId: "ig-1",
  status: "SCHEDULED",
  dueAt: ahead(60),
  bufferPostId: "b1",
  error: null,
  caption: "Golden hour",
  createdAt: ago(30),
  updatedAt: ago(30),
  ...over,
});
const inBuffer = (over: Partial<BufferPost> = {}): BufferPost => ({
  id: "b1",
  channelId: "ig-1",
  text: "Golden hour",
  status: "scheduled",
  dueAt: ahead(60),
  sentAt: null,
  error: null,
  ...over,
});

describe("statusNow", () => {
  it("counts one still sending after 10 minutes as unknown", () => {
    expect(statusNow({ status: "SENDING", updatedAt: ago(9) }, NOW)).toBe("SENDING");
    expect(statusNow({ status: "SENDING", updatedAt: ago(10) }, NOW)).toBe("UNKNOWN");
    expect(statusNow({ status: "SCHEDULED", updatedAt: ago(999) }, NOW)).toBe("SCHEDULED");
  });
});

describe("holdProblem", () => {
  it("holds a post Buffer has or may have", () => {
    const scheduled = "This post is scheduled in Buffer. Change it in Buffer first.";
    expect(holdProblem([share()], NOW)).toBe(scheduled);
    expect(holdProblem([share({ status: "NEEDS_APPROVAL" })], NOW)).toBe(scheduled);
    expect(holdProblem([share({ status: "SENDING", updatedAt: ago(1) })], NOW)).toBe(scheduled);
    expect(holdProblem([share({ status: "FAILED" }), share()], NOW)).toBe(scheduled);
    expect(holdProblem([share(), share({ status: "UNKNOWN" })], NOW)).toBe(
      "This post may be in Buffer. Check its status first."
    );
  });

  it("frees one that's published, failed, or a day past its time", () => {
    expect(holdProblem([], NOW)).toBeNull();
    expect(holdProblem([share({ status: "PUBLISHED" })], NOW)).toBeNull();
    expect(holdProblem([share({ status: "FAILED" })], NOW)).toBeNull();
    expect(holdProblem([share({ status: "UNKNOWN", dueAt: ago(23 * 60) })], NOW)).not.toBeNull();
    expect(holdProblem([share({ status: "UNKNOWN", dueAt: ago(24 * 60) })], NOW)).toBeNull();
  });
});

describe("what goes", () => {
  it("is every channel not in Buffer yet, YouTube aside", () => {
    expect(channelsToSend(["YOUTUBE", "FACEBOOK", "INSTAGRAM"], [])).toEqual([
      "INSTAGRAM",
      "FACEBOOK",
    ]);
    for (const status of [
      "SENDING",
      "SCHEDULED",
      "NEEDS_APPROVAL",
      "PUBLISHED",
      "UNKNOWN",
    ] as const) {
      expect(channelsToSend(["INSTAGRAM"], [share({ status })])).toEqual([]);
    }
    expect(channelsToSend(["INSTAGRAM"], [share({ status: "FAILED" })])).toEqual(["INSTAGRAM"]);
  });

  it.each<[string, Partial<SharedPost>, string | null]>([
    ["a photo post", {}, null],
    ["one with no format", { format: null }, null],
    ["a published one", { publishedAt: NOW }, "This post is already published."],
    ["a reel", { format: "REEL" }, "Only photo posts can be scheduled in Buffer."],
    ["no image", { imageUrl: null }, "Add an image."],
    [
      "a placeholder",
      { caption: "We leave at [add the departure time]" },
      "Replace the placeholder [add the departure time].",
    ],
    ["no time", { minutes: null }, "Select a time."],
    [
      "14 minutes from now",
      { day: "2026-12-24", minutes: 12 * 60 + 14 },
      "Select a time at least 15 minutes from now.",
    ],
    ["15 minutes from now", { day: "2026-12-24", minutes: 12 * 60 + 15 }, null],
    [
      "a caption too long for Instagram",
      { caption: "a".repeat(2_201) },
      "Shorten the caption to 2,200 characters for Instagram.",
    ],
    [
      "line breaks, which Instagram counts twice",
      { caption: `${"a".repeat(2_198)}\nb` },
      "Shorten the caption to 2,200 characters for Instagram.",
    ],
    ["a caption that just fits", { caption: `${"a".repeat(2_197)}\nb` }, null],
  ])("checks %s", (_, over, problem) => {
    expect(postProblem(post(over), ["INSTAGRAM", "FACEBOOK"], NOW)).toBe(problem);
  });

  it("counts a caption for the channels it goes to only", () => {
    const long = post({ caption: "a".repeat(3_000) });
    expect(postProblem(long, ["FACEBOOK"], NOW)).toBeNull();
    expect(postProblem(long, ["TIKTOK"], NOW)).toBeNull();
  });

  it("says when there's nothing to send", () => {
    expect(postProblem(post({ channels: ["YOUTUBE"] }), [], NOW)).toBe(
      "YouTube needs a video. Publish it in YouTube."
    );
    expect(postProblem(post(), [], NOW)).toBe("This post is already in Buffer.");
  });

  it("is what the confirmation showed, to the letter", () => {
    expect(isAsShown(post(), post())).toBe(true);
    for (const over of [
      { day: "2026-12-31" },
      { minutes: 0 },
      { caption: "Golden hour." },
      { imageUrl: null },
    ]) {
      expect(isAsShown(post(over), post())).toBe(false);
    }
  });
});

describe("accountProblem", () => {
  const account = (over: Partial<BufferAccount> = {}): BufferAccount => ({
    id: "ig-1",
    channel: "INSTAGRAM",
    name: "exampleyachts",
    problem: null,
    paused: false,
    ...over,
  });

  it("wants the very account that was picked, able to post", () => {
    const two = [account(), account({ id: "ig-2" })];
    expect(accountProblem("INSTAGRAM", "ig-2", two)).toBeNull();
    expect(accountProblem("INSTAGRAM", null, two)).toBe("Select the Instagram account.");
    expect(accountProblem("INSTAGRAM", "ig-3", two)).toBe(
      "The Instagram account changed in Buffer. Review the post again."
    );
    // Facebook's account is no place for the Instagram post.
    expect(
      accountProblem("INSTAGRAM", "fb-1", [account(), account({ id: "fb-1", channel: "FACEBOOK" })])
    ).toBe("The Instagram account changed in Buffer. Review the post again.");
    expect(accountProblem("FACEBOOK", null, two)).toBe(
      "Connect Facebook in Buffer, or remove it from this post."
    );
    expect(accountProblem("INSTAGRAM", "ig-1", [account({ problem: "DISCONNECTED" })])).toBe(
      "Reconnect Instagram in Buffer."
    );
    expect(accountProblem("INSTAGRAM", "ig-1", [account({ problem: "LOCKED" })])).toBe(
      "Unlock Instagram in Buffer."
    );
  });
});

describe("imageForBuffer", () => {
  it("asks our host for a JPEG, after any crop it has", () => {
    const { url, filename } = imageForBuffer("https://ik.imagekit.io/example/bow.webp?v=2");
    expect(filename).toBe("post.jpg");
    expect(new URL(url).searchParams.get("tr")).toBe("w-2160,h-2160,c-at_max,f-jpg,q-90");
    expect(new URL(url).searchParams.get("v")).toBe("2");
    const cropped = imageForBuffer("https://ik.imagekit.io/example/bow.webp?tr=w-1080,h-1080");
    expect(new URL(cropped.url).searchParams.get("tr")).toBe(
      "w-1080,h-1080:w-2160,h-2160,c-at_max,f-jpg,q-90"
    );
  });

  it("leaves another host's as it is, named by its kind", () => {
    expect(imageForBuffer("https://example.com/bow.PNG?x=1")).toEqual({
      url: "https://example.com/bow.PNG?x=1",
      filename: "post.png",
    });
    expect(imageForBuffer("https://example.com/photo").filename).toBe("post.jpg");
  });
});

describe("outcomeOf", () => {
  it.each([
    ["draft", "NEEDS_APPROVAL"],
    ["needs_approval", "NEEDS_APPROVAL"],
    ["scheduled", "SCHEDULED"],
    ["sending", "SCHEDULED"],
    ["sent", "PUBLISHED"],
    ["error", "FAILED"],
    // One Buffer adds later still keeps the post held.
    ["paused", "SCHEDULED"],
  ])("reads %s as %s", (status, becomes) => {
    expect(outcomeOf(inBuffer({ status }), share()).status).toBe(becomes);
  });

  it("follows a new time, and says why it failed", () => {
    expect(outcomeOf(inBuffer({ dueAt: ahead(90) }), share()).dueAt).toEqual(ahead(90));
    expect(outcomeOf(inBuffer({ dueAt: null }), share()).dueAt).toEqual(ahead(60));
    expect(outcomeOf(inBuffer({ status: "error", error: "Token expired" }), share())).toMatchObject(
      {
        error: "Token expired",
        bufferPostId: "b1",
      }
    );
  });

  it("says a deleted one may be published once its time has passed", () => {
    expect(goneWords({ dueAt: ahead(1) }, NOW)).toBe("Deleted in Buffer.");
    expect(goneWords({ dueAt: ago(1) }, NOW)).toMatch("Check the account");
  });
});

describe("findLost", () => {
  const lost = share({ status: "UNKNOWN", bufferPostId: null });
  const none = new Set<string>();
  const other = { text: "Another one", dueAt: ahead(500) };

  it("finds it by its words, shortened links and spacing aside", () => {
    const linked = { ...lost, caption: "Book now\n\nhttps://example.com/offers?x=1" };
    const found = inBuffer({ text: "Book now https://buff.ly/abc", dueAt: ahead(75) });
    expect(findLost([inBuffer({ id: "b0", ...other }), found], linked, none)).toBe(found);
  });

  it("finds it by its time when the words changed", () => {
    const found = inBuffer({ text: "Golden hour, edited" });
    expect(findLost([found], lost, none)).toBe(found);
  });

  it("prefers the one with both", () => {
    const both = inBuffer({ id: "b2" });
    const posts = [inBuffer({ dueAt: ahead(500) }), inBuffer({ id: "b3", text: "Else" }), both];
    expect(findLost(posts, lost, none)).toBe(both);
  });

  it("never takes another account's, or another share's", () => {
    expect(findLost([inBuffer({ channelId: "ig-2" })], lost, none)).toBeNull();
    expect(findLost([inBuffer()], lost, new Set(["b1"]))).toBeNull();
    expect(findLost([inBuffer(other)], lost, none)).toBeNull();
  });

  it("doesn't take a blank caption for a match", () => {
    const blank = { ...lost, caption: "" };
    expect(findLost([inBuffer({ text: "", dueAt: ahead(500) })], blank, none)).toBeNull();
    expect(findLost([inBuffer({ text: "" })], blank, none)).not.toBeNull();
  });
});

describe("plannedWith", () => {
  const moved = share({ dueAt: new Date("2027-01-05T15:07:00Z") }); // 10:07 AM
  const other = (over: Partial<ShareRow>) => share({ id: "s2", channel: "FACEBOOK", ...over });
  const with_ = (...others: ShareRow[]) => plannedWith(post(), moved, [share(), ...others]);
  const itsOwn = { day: "2027-01-05", minutes: 10 * 60 + 7 };
  const planned = new Date("2026-12-30T23:00:00Z");

  it("goes to the new time, or stays for a channel that's earlier", () => {
    expect(with_()).toEqual(itsOwn);
    const stays = { day: "2026-12-30", minutes: 18 * 60 };
    expect(with_(other({ dueAt: planned }))).toEqual(stays);
    expect(with_(other({ dueAt: planned, status: "PUBLISHED" }))).toEqual(stays);
    expect(with_(other({ dueAt: new Date("2027-01-06T15:00:00Z") }))).toEqual(itsOwn);
  });

  it("doesn't count a channel that isn't going, or an earlier try's", () => {
    expect(with_(other({ dueAt: planned, status: "FAILED" }))).toEqual(itsOwn);
    const before = new Date("2026-12-20T23:00:00Z");
    expect(with_(other({ dueAt: before, status: "PUBLISHED" }))).toEqual(itsOwn);
  });
});

describe("isPublishedEverywhere", () => {
  it("waits for every channel, YouTube too", () => {
    const published = [share({ status: "PUBLISHED" })];
    expect(isPublishedEverywhere(["INSTAGRAM"], published)).toBe(true);
    expect(isPublishedEverywhere(["INSTAGRAM", "YOUTUBE"], published)).toBe(false);
    expect(isPublishedEverywhere(["INSTAGRAM"], [share()])).toBe(false);
  });
});

describe("connectionWords", () => {
  it("names each channel once", () => {
    expect(connectionWords(["FACEBOOK", "INSTAGRAM", "INSTAGRAM"])).toBe(
      "Connected: Instagram, Facebook"
    );
    expect(connectionWords([])).toBe("Not connected");
    expect(connectionWords(null)).toBe("Not responding");
  });
});
