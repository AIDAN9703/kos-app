import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  CampaignListItem,
  MarketingCalendar,
  MarketingOverview,
} from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({
  createCampaign: vi.fn(),
  duplicateCampaign: vi.fn(),
  planCampaign: vi.fn(),
  syncContacts: vi.fn(),
  updateMailingAddress: vi.fn(),
}));

const { CampaignsTable } = await import("../CampaignsTable");
const { CampaignCalendar } = await import("./CampaignCalendar");
const { FirstCampaignPanel, LastCampaignsPanel, NextOutPanel, NumbersPanel, OverviewProblems } =
  await import("./overview-panels");
const { StartCampaign } = await import("./StartCampaign");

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
const gold = (markup: string) => markup.match(/<(a|button)[^>]*\bbg-primary\b[^>]*>[^<]*/g) ?? [];

describe("the Overview's problems", () => {
  const address = { kind: "address", message: "No email can go out yet." } as const;

  it("gives each its fix, in one block", () => {
    const out = html(
      <OverviewProblems
        canAddAddress
        problems={[
          address,
          { kind: "spam", message: "Too many marked it as spam.", campaignId: "c1" },
          { kind: "sync", message: "3 changes haven't reached our email service.", waiting: 3 },
        ]}
      />
    );
    expect(out.match(/data-tone="warning"/g)).toHaveLength(1);
    expect(out).toContain("Add the address");
    expect(out).toContain("/admin/marketing/campaigns/c1");
    expect(out).toContain("Sync now");
  });

  it("offers the address only to whoever may set it, and is gone with nothing wrong", () => {
    expect(html(<OverviewProblems canAddAddress={false} problems={[address]} />)).not.toContain(
      "<button"
    );
    expect(html(<OverviewProblems canAddAddress problems={[]} />)).toBe("");
  });
});

describe("the first campaign", () => {
  const steps = (p: { peopleCount: number; hasOffer: boolean; canMakeOffer: boolean }) =>
    html(<FirstCampaignPanel {...p} />);

  it("has one gold button: the next step", () => {
    const next = (p: Parameters<typeof steps>[0]) => {
      const found = gold(steps(p));
      expect(found).toHaveLength(1);
      return found[0];
    };
    expect(next({ peopleCount: 9, hasOffer: false, canMakeOffer: true })).toMatch(/New offer$/);
    expect(next({ peopleCount: 9, hasOffer: true, canMakeOffer: true })).toMatch(/New campaign$/);
    expect(next({ peopleCount: 0, hasOffer: true, canMakeOffer: true })).toMatch(/Add people$/);
    // Someone who can't make an offer isn't held up by there being none.
    expect(next({ peopleCount: 9, hasOffer: false, canMakeOffer: false })).toMatch(/New campaign$/);
  });

  it("doesn't send someone who can't make an offer to the page that makes them", () => {
    const out = steps({ peopleCount: 9, hasOffer: false, canMakeOffer: false });
    expect(out).not.toContain("/admin/marketing/offers/new");
    expect(out).toContain("An admin makes them");
  });
});

describe("the Overview's panels", () => {
  it("says what goes out next, or where to plan it", () => {
    const next = campaign({
      status: "SCHEDULED",
      sentAt: null,
      results: null,
      scheduledAt: new Date("2026-12-26T15:00:00Z"),
    });
    expect(html(<NextOutPanel next={next} now={NOW} />)).toContain(
      "Sat, Dec 26, 10:00 AM ET to about 1,204 people"
    );
    expect(html(<NextOutPanel next={null} now={NOW} />)).toContain("/admin/marketing/calendar");
    // Its time has passed, and the hourly job hasn't marked it sent yet.
    const going = { ...next, scheduledAt: new Date("2026-12-23T16:55:00Z") };
    expect(html(<NextOutPanel next={going} now={NOW} />)).toContain(
      "Going out now to 1,204 people."
    );
  });

  it("shows no dollar sign to someone the door gave none", () => {
    const overview = {
      people: 1204,
      joined30: 38,
      delivered30: null,
      clicked30: null,
      campaigns30: 1,
      bookedWithCodes30: 9,
      bookedCents30: null,
    } as MarketingOverview;
    const out = html(<NumbersPanel overview={overview} />);
    expect(out).toContain("9 trips");
    expect(out).toContain("Not counted yet");
    expect(out).not.toContain("$");
  });

  it("lists the last campaigns with their results, and is gone with none", () => {
    const out = html(
      <LastCampaignsPanel recent={[campaign(), campaign({ id: "c2", results: null })]} now={NOW} />
    );
    expect(out).toContain("1,180 delivered · 96 clicked");
    expect(out).toContain("No results yet");
    expect(html(<LastCampaignsPanel recent={[]} now={NOW} />)).toBe("");
  });
});

describe("the Campaigns list", () => {
  it("shows a campaign's code, people, day and results, its name a link", () => {
    const out = html(<CampaignsTable campaigns={[campaign({ name: LONG })]} now={NOW} />);
    for (const words of [LONG, "HOLIDAY", "Everyone · 1,204 people", "Sun, Dec 20", "96 clicked"]) {
      expect(out).toContain(words);
    }
    expect(out).toContain('href="/admin/marketing/campaigns/c1"');
  });

  it("has no Results column before there are any, and names one with no name", () => {
    const draft = campaign({
      name: " ",
      subject: "",
      status: "DRAFT",
      sentAt: null,
      results: null,
    });
    const out = html(<CampaignsTable campaigns={[draft]} now={NOW} />);
    expect(out).not.toContain("Results");
    expect(out).toContain("Untitled campaign");
  });

  it("shows a picture from any address", () => {
    const pictures = [
      "https://ik.imagekit.io/demo/boat.jpg",
      "https://images.example.com/boat.jpg",
    ];
    for (const imageUrl of pictures) {
      expect(html(<CampaignsTable campaigns={[campaign({ imageUrl })]} now={NOW} />)).toContain(
        "<img"
      );
    }
  });
});

describe("the calendar", () => {
  const december: MarketingCalendar = {
    month: "2026-12",
    campaigns: [
      { id: "c1", label: "Holiday offer", status: "DRAFT", day: "2026-12-23", at: null },
      { id: "c2", label: "New boat", status: "SENT", day: "2026-12-02", at: NOW },
    ],
    offers: [{ id: "o1", code: "HOLIDAY", from: "2026-12-18", to: null, live: true }],
    unplanned: [{ id: "c3", label: "Spring dates" }],
  };
  const page = (calendar: MarketingCalendar, readAt = NOW) =>
    html(<CampaignCalendar calendar={calendar} readAt={readAt} />);

  it("opens on today: what's on it, its buttons and the way to start one", () => {
    const out = page(december);
    expect(out).toContain("Today, Wed, Dec 23");
    expect(out).toContain("Change the day");
    expect(out).toContain("/admin/marketing/offers/o1");
    expect(gold(out)).toHaveLength(1);
    expect(out).toContain("/admin/marketing/campaigns/new?day=2026-12-23");
    expect(out).toContain("Drafts with no day yet");
    expect(out.match(/aria-pressed/g)).toHaveLength(31);
    expect(out).toContain('aria-label="Wed, Dec 2: New boat, sent"');
  });

  it("starts nothing on a day that has passed", () => {
    const out = page(
      { ...december, campaigns: [], offers: [], unplanned: [] },
      new Date("2027-01-05T17:00:00Z")
    );
    expect(out).toContain("Nothing went out in December.");
    expect(out).not.toContain("campaigns/new");
    expect(out).not.toContain("Drafts with no day yet");
  });
});

describe("New campaign", () => {
  const start = { day: null, offerId: null, holidayOfferId: null, sent: [], problem: null };

  it("offers the starters and the welcome email, and something to copy once one was sent", () => {
    const out = html(<StartCampaign {...start} />);
    for (const title of ["Holiday offer", "New boat", "Start from scratch", "Welcome email"]) {
      expect(out).toContain(title);
    }
    expect(out).toContain('href="/admin/marketing/welcome"');
    expect(out).not.toContain("copy one");
    const sent = [{ id: "c1", label: LONG, line: "Sent Sun, Dec 20" }];
    expect(html(<StartCampaign {...start} sent={sent} />)).toContain(`aria-label="Copy ${LONG}"`);
  });

  it("says what's wrong at once when the offer it was opened for can't go in an email", () => {
    const out = html(<StartCampaign {...start} problem="That offer can't go in an email now." />);
    expect(out).toContain('role="alert"');
  });
});
