import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";
import type {
  CampaignListItem,
  MarketingCalendar,
  SocialPost,
} from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({
  createCampaign: vi.fn(),
  duplicateCampaign: vi.fn(),
  planCampaign: vi.fn(),
}));
vi.mock("@/features/marketing/social-posts.actions", () => ({
  createSocialPost: vi.fn(),
  saveSocialPost: vi.fn(),
  moveSocialPost: vi.fn(),
  markSocialPost: vi.fn(),
  deleteSocialPost: vi.fn(),
}));
vi.mock("@/features/marketing/studio.actions", () => ({}));
vi.mock("@/features/marketing/social-shares.actions", () => ({}));

const { CampaignsTable } = await import("../CampaignsTable");
const { CampaignCalendar } = await import("./CampaignCalendar");
const { DayAgenda } = await import("./DayDialog");
const { StartCampaign } = await import("./StartCampaign");
const { openRateWords } = await import("./suite-words");

const NOW = new Date("2026-12-23T17:00:00Z");
const LONG = "Holiday charters for everyone who came out with us this year ".repeat(3).trim();

const campaign = (c: Partial<CampaignListItem> = {}): CampaignListItem => ({
  id: "c1",
  name: "Holiday offer",
  subject: "Your holiday charter",
  audience: "ALL",
  status: "SENT",
  imageUrl: null,
  offerCode: "HOLIDAY",
  plannedFor: null,
  scheduledAt: null,
  sentAt: new Date("2026-12-20T15:00:00Z"),
  failedSend: null,
  recipientCount: 1204,
  resendBroadcastId: "b_1",
  results: {
    delivered: 1180,
    opened: 400,
    clicked: 96,
    bounced: 4,
    complained: 0,
    unsubscribed: 9,
    at: NOW,
  },
  updatedAt: NOW,
  ...c,
});

const html = (element: ReactElement) => renderToStaticMarkup(element);
/** The gold buttons on a screen: one, or none (UI-GUIDE). */
const gold = (markup: string) =>
  markup.match(/<(a|button)[^>]*\bbg-primary(?![-/])[^>]*>[^<]*/g) ?? [];

describe("the Campaigns list", () => {
  const list = (campaigns: CampaignListItem[], searchParams = "") =>
    html(
      <NuqsTestingAdapter searchParams={searchParams}>
        <CampaignsTable campaigns={campaigns} now={NOW} />
      </NuqsTestingAdapter>
    );
  const draft = campaign({
    id: "c2",
    name: " ",
    subject: "",
    status: "DRAFT",
    sentAt: null,
    recipientCount: null,
    offerCode: null,
    results: null,
  });

  it("shows a campaign's code, date, recipients and rates, its name a link", () => {
    const out = list([campaign({ name: LONG })]);
    for (const words of [LONG, "HOLIDAY", "Sent", "Sun, Dec 20", "1,204", "1,180", "34%", "8%"]) {
      expect(out).toContain(words);
    }
    expect(out).toContain('href="/admin/marketing/campaigns/c1"');
  });

  it("marks a draft that wasn't sent", () => {
    expect(list([draft])).not.toContain("Not sent");
    // On the status column, and under the name on a phone.
    expect(list([{ ...draft, failedSend: NOW }]).match(/>Not sent</g)).toHaveLength(2);
  });

  it("has a dash where there's no number yet, and names one with no name", () => {
    const out = list([draft]);
    expect(out).toContain("Untitled campaign");
    expect(out).toContain("Not scheduled");
    // Recipients, delivered, open rate and click rate.
    expect(out.match(/>—</g)).toHaveLength(4);
  });

  it("keeps every column's place under each pill, and leaves empty what a status has no numbers for", () => {
    const next = campaign({ id: "c3", status: "SCHEDULED", sentAt: null, results: null });
    const columns = (searchParams: string) => {
      const out = list([campaign(), draft, next], searchParams);
      const heads = [...out.matchAll(/<th class="([^"]*)">([^<]*)</g)];
      return { out, words: heads.map((h) => h[2]), classes: heads.map((h) => h[1]) };
    };
    const all = columns("");
    expect(all.words).toEqual([
      "Campaign",
      "Status",
      "Date",
      "Recipients",
      "Delivered",
      "Open rate",
      "Click rate",
    ]);
    const drafts = columns("?show=drafts");
    expect(drafts.words).toEqual(["Campaign", "Status", "Date", "", "", "", ""]);
    expect(drafts.out).not.toContain("—");
    const scheduled = columns("?show=scheduled");
    expect(scheduled.words).toEqual(["Campaign", "Status", "Date", "Recipients", "", "", ""]);
    expect(scheduled.out).toContain("1,204");
    for (const view of [drafts, scheduled, columns("?show=sent")]) {
      expect(view.classes).toEqual(all.classes);
    }
  });

  it("counts each status in its pill, and shows the picked one", () => {
    const pills = (out: string) =>
      [...out.matchAll(/role="tab"[^>]*>(.*?)<\/button>/g)].map((m) =>
        m[1].replace(/<[^>]+>/g, " ")
      );
    const all = list([campaign(), draft]);
    expect(pills(all)).toEqual(["All 2 ", "Drafts 1 ", "Scheduled 0 ", "Sent 1 "]);
    expect(list([campaign(), draft], "?show=drafts")).not.toContain("Holiday offer");
    expect(list([campaign(), draft], "?show=scheduled")).toContain("No scheduled campaigns");
  });

  it("shows a picture from any address", () => {
    const pictures = [
      "https://ik.imagekit.io/demo/boat.jpg",
      "https://images.example.com/boat.jpg",
    ];
    for (const imageUrl of pictures) {
      expect(list([campaign({ imageUrl })])).toContain("<img");
    }
  });
});

describe("the calendar", () => {
  const reel: SocialPost = {
    id: "p1",
    title: "Sunset reel",
    channels: ["INSTAGRAM", "TIKTOK"],
    day: "2026-12-23",
    minutes: 600,
    format: null,
    visual: "",
    caption: "",
    imageUrl: null,
    campaign: { id: "c1", label: "Holiday offer" },
    publishedAt: null,
    buffer: null,
  };
  const december: MarketingCalendar = {
    month: "2026-12",
    campaigns: [
      { id: "c2", label: "New boat", status: "SENT", day: "2026-12-02", at: NOW, notSent: false },
      {
        id: "c1",
        label: "Holiday offer",
        status: "DRAFT",
        day: "2026-12-23",
        at: null,
        notSent: false,
      },
    ],
    posts: [reel],
    offers: [
      {
        id: "o1",
        code: "HOLIDAY",
        discount: "10% off",
        from: "2026-12-18",
        to: null,
        status: "LIVE",
      },
    ],
  };
  const page = (calendar: MarketingCalendar) =>
    html(<CampaignCalendar calendar={calendar} campaigns={[]} readAt={NOW} />);
  const day = (on: string, calendar = december) =>
    html(
      <DayAgenda
        calendar={calendar}
        day={on}
        today="2026-12-23"
        now={NOW}
        onReschedule={() => {}}
        onEditPost={() => {}}
        onNewPost={() => {}}
      />
    );

  it("has a button for every day, saying what's on it, and one tab stop: today", () => {
    const out = page(december);
    expect(out.match(/role="gridcell"/g)).toHaveLength(35);
    expect(out).toContain('aria-label="Wed, Dec 2: New boat, sent, 12:00 PM"');
    expect(out.match(/<button[^>]*tabindex="0"[^>]*>/gi)).toEqual([
      expect.stringContaining(
        'aria-label="Wed, Dec 23: Holiday offer, draft; Sunset reel, planned, 10:00 AM, Instagram, TikTok"'
      ),
    ]);
    expect(out.match(/aria-current="date"/g)).toHaveLength(1);
  });

  it("opens a campaign from its block with a link, and a post with a button", () => {
    const out = page(december);
    expect(out).toMatch(/<a [^>]*aria-label="New boat, sent, 12:00 PM"[^>]*campaigns\/c2"/);
    expect(out).toMatch(/<button [^>]*aria-label="Sunset reel, planned, 10:00 AM, /);
    // New campaign is the page's gold button, over the panel.
    expect(gold(out)).toHaveLength(0);
  });

  it("only lets a draft and an unpublished post be dragged", () => {
    const out = page({
      ...december,
      posts: [reel, { ...reel, id: "p2", title: "Dock tour", publishedAt: NOW }],
    });
    const dragged = [...out.matchAll(/<(?:a|button) [^>]*draggable="true"[^>]*>/g)].map(
      ([tag]) => /title="([^"]*)"/.exec(tag)?.[1]
    );
    expect(dragged).toEqual(["Holiday offer", "Sunset reel"]);
  });

  it("shows three on a day, and counts the rest", () => {
    const posts = ["a", "b", "c", "d"].map((id) => ({ ...reel, id }));
    expect(page({ ...december, posts: posts.slice(0, 2) })).not.toContain(" more<");
    expect(page({ ...december, posts })).toContain("+2 more");
  });

  it("has the month's offers over the grid, and marks the day one starts", () => {
    const out = page(december);
    const chip = /<section aria-label="Offers".*?<\/section>/.exec(out)?.[0];
    expect(chip).toContain('href="/admin/marketing/offers/o1"');
    expect(chip).toContain("10% off · From Dec 18");
    expect(out.match(/title="HOLIDAY starts: 10% off"/g)).toHaveLength(1);
    expect(page({ ...december, offers: [] })).not.toContain('aria-label="Offers"');
  });

  it("says when an offer has ended", () => {
    const ended = { ...december.offers[0], to: "2026-12-20", status: "ENDED" } as const;
    expect(page({ ...december, offers: [ended] })).toContain("10% off · Dec 18–Dec 20 · Expired");
  });

  it("lists the month for a phone, and says so when there's nothing in it", () => {
    const out = page(december);
    expect(out).toContain("Wed, Dec 2</h3>");
    expect(out).toContain("10:00 AM ET · Instagram, TikTok");
    expect(page({ ...december, campaigns: [], posts: [] })).toContain(
      "No campaigns or posts in December."
    );
  });

  it("opens a day with what's on it, what can be done to it, and what can be added", () => {
    const out = day("2026-12-23");
    for (const words of [
      "Planned, not scheduled",
      "Reschedule",
      "Campaign: Holiday offer",
      "Mark as published",
      "New post",
      "10% off",
    ]) {
      expect(out).toContain(words);
    }
    expect(out).toContain('href="/admin/marketing/offers/o1"');
    expect(gold(out)).toEqual([
      expect.stringMatching(/campaigns\/new\?day=2026-12-23.*New campaign$/),
    ]);
  });

  it("takes a post on a day that has passed, but no campaign, and moves nothing that was sent", () => {
    const out = day("2026-12-02");
    expect(out).toContain("View campaign");
    expect(out).toContain("New post");
    expect(out).not.toContain("Reschedule");
    expect(out).not.toContain("campaigns/new");
  });

  it("doesn't ask to mark a published post again", () => {
    const out = day("2026-12-23", { ...december, posts: [{ ...reel, publishedAt: NOW }] });
    expect(out).toContain("Published");
    expect(out).not.toContain("Mark as published");
  });

  it("doesn't ask to publish one by hand that Buffer has, and says it's scheduled", () => {
    expect(day("2026-12-23")).toContain("Mark as published");
    const buffer = { shares: [], hold: "This post is scheduled in Buffer." };
    const out = day("2026-12-23", { ...december, posts: [{ ...reel, buffer }] });
    expect(out).toContain("Scheduled");
    expect(out).not.toContain("Mark as published");
  });
});

describe("New campaign", () => {
  const start = {
    day: null,
    offerId: null,
    holidayOfferId: null,
    sent: [],
    problem: null,
    now: NOW,
  };

  it("offers the templates and the welcome email, and past campaigns once there are any", () => {
    const out = html(<StartCampaign {...start} />);
    for (const title of ["Holiday offer", "New boat", "Blank email", "Welcome email"]) {
      expect(out).toContain(title);
    }
    expect(out).toContain('href="/admin/marketing/welcome"');
    expect(out).not.toContain("Duplicate a past campaign");
    const past = html(<StartCampaign {...start} sent={[campaign({ name: LONG })]} />);
    expect(past).toContain(`aria-label="Duplicate ${LONG}"`);
    expect(past).toContain("Sun, Dec 20");
    expect(past).toContain(openRateWords(campaign().results));
  });

  it("says what's wrong at once when the offer it was opened for can't go in an email", () => {
    const out = html(<StartCampaign {...start} problem="That offer can't go in an email now." />);
    expect(out).toContain('role="alert"');
  });
});
