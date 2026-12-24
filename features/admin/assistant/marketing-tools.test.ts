import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { getCampaignsPage } from "@/features/marketing/marketing.data";
import type { OfferListItem } from "@/features/offers/offer.types";
import { getOffersPage } from "@/features/offers/offers.data";
import type { Bps, Cents } from "@/shared/money/types";
import { marketingTools } from "./marketing-tools";

/** The two marketing tools give exactly these fields: no money taken, and nobody's name. */

vi.mock("@/features/marketing/marketing.data", () => ({ getCampaignsPage: vi.fn() }));
vi.mock("@/features/offers/offers.data", () => ({ getOffersPage: vi.fn() }));

const CALL = { toolCallId: "c", messages: [], context: {} } as never;

const campaign = (over: Partial<CampaignListItem> = {}): CampaignListItem => ({
  id: "c1",
  name: "New Year week",
  subject: "Out on the water",
  audience: "ALL",
  status: "SENT",
  imageUrl: null,
  offerCode: "HOLIDAY",
  plannedFor: null,
  scheduledAt: null,
  sentAt: new Date("2026-12-20T15:00:00Z"),
  failedSend: null,
  recipientCount: 1000,
  resendBroadcastId: "b1",
  results: {
    delivered: 990,
    opened: 430,
    clicked: 80,
    bounced: 10,
    complained: 0,
    unsubscribed: 4,
    at: new Date("2026-12-21T15:00:00Z"),
  },
  updatedAt: new Date("2026-12-20T15:00:00Z"),
  ...over,
});

const offer = (over: Partial<OfferListItem> = {}): OfferListItem => ({
  id: "o1",
  name: "For Dana",
  code: "HOLIDAY",
  percentBps: 1000 as Bps,
  amountCents: null,
  minCharterCents: 200_000 as Cents,
  openTo: "ANYONE",
  pickedCount: 0,
  startsAt: new Date("2026-12-20T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  maxUses: 50,
  showOnSite: true,
  status: "LIVE",
  used: 7,
  booked: 5,
  ...over,
});

const campaigns = (...list: CampaignListItem[]) =>
  vi.mocked(getCampaignsPage).mockResolvedValue({
    campaigns: list,
    mailingAddress: null,
    canEditAddress: false,
    from: "x",
  });

describe("the agent's marketing tools", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-24T17:00:00Z") }));

  it("gives a campaign's results in people and rates", async () => {
    campaigns(campaign());
    const result = await marketingTools.campaign_results.execute!({ limit: 10 }, CALL);
    expect(result).toEqual({
      totalMatching: 1,
      campaigns: [
        {
          campaign: "New Year week",
          link: "/admin/marketing/campaigns/c1",
          status: "Sent",
          date: "Sun, Dec 20, 10:00 AM ET",
          audience: "All subscribers",
          offerCode: "HOLIDAY",
          recipients: 1000,
          delivered: 990,
          openRate: "43%",
          clickRate: "8%",
          unsubscribed: 4,
        },
      ],
    });
  });

  it("gives no rate where nobody counts opens and clicks", async () => {
    campaigns(campaign({ results: { ...campaign().results!, opened: 0, clicked: 0 } }));
    expect(await marketingTools.campaign_results.execute!({ limit: 10 }, CALL)).toMatchObject({
      campaigns: [{ delivered: 990, openRate: null, clickRate: null }],
    });
  });

  it("finds campaigns by status, and says how many there are past the limit", async () => {
    campaigns(campaign(), campaign({ id: "c2" }), campaign({ id: "c3", status: "DRAFT" }));
    const sent = { status: "SENT", limit: 1 } as const;
    expect(await marketingTools.campaign_results.execute!(sent, CALL)).toMatchObject({
      totalMatching: 2,
      campaigns: [{ link: "/admin/marketing/campaigns/c1" }],
    });
  });

  it("gives an offer with its bookings, and not its private name", async () => {
    vi.mocked(getOffersPage).mockResolvedValue({
      offers: [offer(), offer({ id: "o2", status: "ENDED" })],
      canEdit: true,
    });
    const live = { activeOnly: true, limit: 20 };
    expect(await marketingTools.list_offers.execute!(live, CALL)).toEqual({
      totalMatching: 1,
      offers: [
        {
          code: "HOLIDAY",
          link: "/admin/marketing/offers/o1",
          gives: "10% off a charter of $2,000 or more",
          whoMayUseIt: "All customers",
          status: "Active",
          starts: "Dec 20",
          bookBy: "Jan 4",
          redemptions: 7,
          redemptionLimit: 50,
          bookings: 5,
        },
      ],
    });
  });
});
