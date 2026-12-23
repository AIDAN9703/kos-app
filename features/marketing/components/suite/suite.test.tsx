import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";
import type {
  CampaignListItem,
  MarketingCalendar,
  MarketingOverview,
} from "@/features/marketing/marketing.types";
import type { OfferListItem } from "@/features/offers/offer.types";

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
const { DayAgenda } = await import("./DayDialog");
const {
  ActiveOffersPanel,
  GetStartedPanel,
  NextScheduledPanel,
  NumbersPanel,
  OverviewProblems,
  RecentCampaignsPanel,
} = await import("./overview-panels");
const { StartCampaign } = await import("./StartCampaign");
const { openRateWords, resultsWords } = await import("./suite-words");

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
    expect(out).toContain("Add mailing address");
    expect(out).toContain("/admin/marketing/campaigns/c1");
    expect(out).toContain("Sync contacts");
  });

  it("takes a campaign that wasn't sent to its page", () => {
    const problem = { kind: "not-sent", message: "It wasn't sent.", campaignId: "c1" } as const;
    const out = html(<OverviewProblems canAddAddress={false} problems={[problem]} />);
    expect(out).toContain("/admin/marketing/campaigns/c1");
    expect(out).toContain("View campaign");
  });

  it("offers the address only to whoever may set it, and is gone with nothing wrong", () => {
    expect(html(<OverviewProblems canAddAddress={false} problems={[address]} />)).not.toContain(
      "<button"
    );
    expect(html(<OverviewProblems canAddAddress problems={[]} />)).toBe("");
  });
});

describe("Get started", () => {
  const steps = (p: { peopleCount: number; hasOffer: boolean; canMakeOffer: boolean }) =>
    html(<GetStartedPanel {...p} />);

  it("has one gold button: the next step", () => {
    const next = (p: Parameters<typeof steps>[0]) => {
      const found = gold(steps(p));
      expect(found).toHaveLength(1);
      return found[0];
    };
    expect(next({ peopleCount: 9, hasOffer: false, canMakeOffer: true })).toMatch(/New offer$/);
    expect(next({ peopleCount: 9, hasOffer: true, canMakeOffer: true })).toMatch(/New campaign$/);
    expect(next({ peopleCount: 0, hasOffer: true, canMakeOffer: true })).toMatch(/Add contacts$/);
    // Someone who can't make an offer isn't held up by there being none.
    expect(next({ peopleCount: 9, hasOffer: false, canMakeOffer: false })).toMatch(/New campaign$/);
  });

  it("doesn't send someone who can't make an offer to the page that makes them", () => {
    const out = steps({ peopleCount: 9, hasOffer: false, canMakeOffer: false });
    expect(out).not.toContain("/admin/marketing/offers/new");
    expect(out).toContain("created by an admin");
  });
});

describe("the Overview's panels", () => {
  it("shows what's scheduled next, or where to plan it", () => {
    const next = campaign({
      status: "SCHEDULED",
      sentAt: null,
      results: null,
      scheduledAt: new Date("2026-12-26T15:00:00Z"),
    });
    expect(html(<NextScheduledPanel next={next} now={NOW} />)).toContain(
      "Scheduled for Sat, Dec 26, 10:00 AM ET. About 1,204 recipients."
    );
    expect(html(<NextScheduledPanel next={null} now={NOW} />)).toMatch(
      /href="\/admin\/marketing\/calendar"[^>]*>View calendar</
    );
    // Its time has passed, and the hourly job hasn't marked it sent yet.
    const going = { ...next, scheduledAt: new Date("2026-12-23T16:55:00Z") };
    expect(html(<NextScheduledPanel next={going} now={NOW} />)).toContain(
      "Sending now to 1,204 recipients."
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
    expect(out).toMatch(/Bookings with a code<.*>9</);
    expect(out).toContain("Not available");
    expect(out).not.toContain("$");
  });

  it("lists recent campaigns with their results, and is gone with none", () => {
    const out = html(
      <RecentCampaignsPanel
        recent={[campaign(), campaign({ id: "c2", results: null })]}
        now={NOW}
      />
    );
    expect(out).toContain(resultsWords(campaign().results));
    expect(out).toContain("No results yet");
    expect(html(<RecentCampaignsPanel recent={[]} now={NOW} />)).toBe("");
  });

  it("says a rate isn't tracked where nobody counts it, never 0%", () => {
    const results = { ...campaign().results!, opened: 0, clicked: 0 };
    const out = html(<RecentCampaignsPanel recent={[campaign({ results })]} now={NOW} />);
    expect(out.match(/>Not tracked</g)).toHaveLength(2);
    expect(out).not.toContain("0%");
  });

  it("says what an active offer's number counts", () => {
    const offer: OfferListItem = {
      id: "o1",
      code: "FIRST10",
      name: "First charter",
      openTo: "FIRST_BOOKING",
      pickedCount: 0,
      percentBps: 1000 as OfferListItem["percentBps"],
      amountCents: null,
      minCharterCents: null,
      startsAt: new Date("2026-12-01T05:00:00Z"),
      endsAt: null,
      maxUses: 50,
      showOnSite: false,
      status: "LIVE",
      used: 0,
      booked: 0,
    };
    const text = (o: OfferListItem) =>
      html(<ActiveOffersPanel offers={[o]} now={NOW} />)
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ");
    expect(text(offer)).toContain("0 of 50 redeemed");
    expect(text({ ...offer, maxUses: null, used: 9 })).toContain("9 redeemed");
  });
});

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
  const december: MarketingCalendar = {
    month: "2026-12",
    campaigns: [
      { id: "c2", label: "New boat", status: "SENT", day: "2026-12-02", at: NOW },
      { id: "c1", label: "Holiday offer", status: "DRAFT", day: "2026-12-23", at: null },
    ],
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
    html(<CampaignCalendar calendar={calendar} readAt={NOW} />);
  const day = (on: string, calendar = december) =>
    html(
      <DayAgenda
        calendar={calendar}
        day={on}
        today="2026-12-23"
        now={NOW}
        onReschedule={() => {}}
      />
    );

  it("has a button for every day, saying what's on it, and one tab stop: today", () => {
    const out = page(december);
    expect(out.match(/role="gridcell"/g)).toHaveLength(35);
    expect(out).toContain('aria-label="Wed, Dec 2: New boat, sent"');
    expect(out.match(/<button[^>]*tabindex="0"[^>]*>/gi)).toEqual([
      expect.stringContaining('aria-label="Wed, Dec 23: Holiday offer, draft; offer HOLIDAY"'),
    ]);
    expect(out.match(/aria-current="date"/g)).toHaveLength(1);
  });

  it("opens a campaign from its block, which says its status", () => {
    const out = page(december);
    expect(out).toContain('aria-label="New boat, sent, 12:00 PM ET"');
    expect(out).toContain('href="/admin/marketing/campaigns/c2"');
    // New campaign is the page's gold button, over the panel.
    expect(gold(out)).toHaveLength(0);
  });

  it("has an offer's code in every week it works, its discount once, and one tab stop", () => {
    const out = page(december);
    const strips = out.match(/<a [^>]*title="HOLIDAY[^>]*>/g) ?? [];
    expect(strips).toHaveLength(3);
    for (const strip of strips) {
      expect(strip).toContain('title="HOLIDAY · 10% off · From Dec 18"');
      expect(strip).toContain('aria-label="Offer HOLIDAY, 10% off, From Dec 18"');
      expect(strip).toContain('href="/admin/marketing/offers/o1"');
    }
    expect(strips.filter((strip) => strip.includes('tabindex="-1"'))).toHaveLength(2);
    const [grid] = out.split("Offers</h3>");
    expect(grid.match(/>HOLIDAY</g)).toHaveLength(3);
    expect(grid.match(/>10% off</g)).toHaveLength(1);
  });

  it("says when an offer has ended", () => {
    const ended = { ...december.offers[0], to: "2026-12-20", status: "ENDED" } as const;
    expect(page({ ...december, offers: [ended] })).toContain(
      'aria-label="Offer HOLIDAY, 10% off, Dec 18–Dec 20, Expired"'
    );
  });

  it("lists the month for a phone, and says so when there's nothing in it", () => {
    expect(page(december)).toContain("Wed, Dec 2</h3>");
    expect(page({ ...december, campaigns: [] })).toContain("No campaigns in December.");
  });

  it("opens a day with what's on it, a draft to move, and a new campaign for it", () => {
    const out = day("2026-12-23");
    for (const words of ["Holiday offer", "Planned, not scheduled", "Reschedule", "10% off"]) {
      expect(out).toContain(words);
    }
    expect(out).toContain('href="/admin/marketing/offers/o1"');
    expect(gold(out)).toEqual([
      expect.stringMatching(/campaigns\/new\?day=2026-12-23.*New campaign$/),
    ]);
  });

  it("starts nothing on a day that has passed, and moves nothing that was sent", () => {
    const out = day("2026-12-02");
    expect(out).toContain("View campaign");
    expect(out).not.toContain("Reschedule");
    expect(out).not.toContain("campaigns/new");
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
